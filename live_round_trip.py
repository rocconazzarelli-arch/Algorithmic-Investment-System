"""One approved, time-bounded LIVE round trip. Default mode verifies files only.

Uses the production execution/reconciliation methods with isolated test state.
Approval, journals and results are private runtime files, never repository data.
"""
from __future__ import annotations

import argparse
from collections import Counter
from datetime import datetime, timedelta, timezone
from decimal import Decimal
import fcntl
import hashlib
import importlib
import json
import math
import os
from pathlib import Path
import re
import subprocess
import sys
import time

D = Decimal
QTY_EPSILON = D("0.000000001")


class SkipTest(Exception):
    pass


def utcnow():
    return datetime.now(timezone.utc)


def atomic_json(path: Path, value):
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    temporary = path.with_suffix(path.suffix + ".tmp")
    with temporary.open("w") as handle:
        os.fchmod(handle.fileno(), 0o600)
        json.dump(value, handle, indent=2, default=str)
        handle.flush()
        os.fsync(handle.fileno())
    temporary.replace(path)
    fd = os.open(path.parent, os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def value(item, name, default="0"):
    return D(str(getattr(item, name, default)))


def enum_value(item):
    return str(getattr(item, "value", item))


def load_spec(path: Path, expected_digest: str):
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != expected_digest:
        raise ValueError("Approval file hash mismatch")
    if path.stat().st_mode & 0o077:
        raise ValueError("Approval must be private (0600)")
    spec = json.loads(raw)
    if spec.get("approved") is not True:
        raise ValueError("Approval missing")
    if not re.fullmatch(r"[a-z0-9-]{1,80}", spec["id"]):
        raise ValueError("Invalid run identity")
    if not spec["symbol"].isalpha() or not spec["symbol"].isupper() or len(spec["symbol"]) > 5:
        raise ValueError("Invalid approved symbol")
    if D(spec["buy_notional_usd"]) <= 0 or D(spec["buy_notional_usd"]).as_tuple().exponent < -2:
        raise ValueError("Invalid approved amount")
    start = datetime.fromisoformat(spec["start_utc"])
    expiry = datetime.fromisoformat(spec["expires_utc"])
    if start.tzinfo is None or expiry.tzinfo is None or not start < expiry <= start + timedelta(minutes=15):
        raise ValueError("Invalid approval window")
    return spec


def require_schedule(spec, now):
    if not datetime.fromisoformat(spec["start_utc"]) <= now < datetime.fromisoformat(spec["expires_utc"]):
        raise SkipTest("Outside the specifically approved date/time window")


def verify_sources(root, spec):
    for name, digest in spec["source_hashes"].items():
        if (name not in {"investment_bot.py", "research_rag.py", "live_round_trip.py"}
                or hashlib.sha256((Path(root) / name).read_bytes()).hexdigest() != digest):
            raise SkipTest("Production source changed since approval")


def position_quantities(positions):
    return {s: value(p, "qty") for s, p in positions.items() if value(p, "qty") != 0}


def unchanged_others(before, after, symbol):
    symbols = (set(before) | set(after)) - {symbol}
    return all(abs(before.get(s, D(0)) - after.get(s, D(0))) <= QTY_EPSILON for s in symbols)


def send_notice(root, message):
    """Existing owner's notification channel; never exposes tokens in logs."""
    try:
        from dotenv import dotenv_values
        import urllib.parse
        import urllib.request
        config = dotenv_values(Path(root) / ".env")
        if not config.get("PUSHOVER_TOKEN") or not config.get("PUSHOVER_USER"):
            return False
        payload = {"token": config["PUSHOVER_TOKEN"], "user": config["PUSHOVER_USER"],
                   "title": "Stock Bot: prova LIVE", "message": message}
        if config.get("PUSHOVER_DEVICE"):
            payload["device"] = config["PUSHOVER_DEVICE"]
        request = urllib.request.Request("https://api.pushover.net/1/messages.json",
            data=urllib.parse.urlencode(payload).encode())
        with urllib.request.urlopen(request, timeout=12) as response:
            return response.status == 200
    except Exception:
        return False


class GuardedClient:
    """Only the two approved intents may reach the broker's write endpoint."""

    READS = {"get_account", "get_clock", "get_all_positions", "get_orders", "get_asset",
             "get_all_assets", "get_order_by_client_id"}

    def __init__(self, raw, symbol, maximum, client_ids, ledger_path):
        self.raw, self.symbol, self.maximum = raw, symbol, D(maximum)
        self.client_ids, self.ledger_path = client_ids, Path(ledger_path)
        self.ledger = json.loads(self.ledger_path.read_text()) if self.ledger_path.exists() else {"submissions": {}, "cancellations": {}}
        self.confirmed_buy_qty = D(0)
        self.phase = "buy"

    def __getattr__(self, name):
        if name not in self.READS:
            raise AttributeError("Unapproved broker operation")
        return getattr(self.raw, name)

    def submit_order(self, *, order_data):
        request = order_data
        side = enum_value(request.side)
        if (request.symbol != self.symbol or side != self.phase
                or request.client_order_id != self.client_ids[side]
                or enum_value(request.type) != "market" or enum_value(request.time_in_force) != "day"):
            raise RuntimeError("Order differs from approved intent")
        if side == "buy":
            if request.qty is not None or request.notional is None or not D(0) < D(str(request.notional)) <= self.maximum:
                raise RuntimeError("Buy exceeds approved cash amount")
        elif side == "sell":
            if (request.notional is not None or request.qty is None or self.confirmed_buy_qty <= 0
                    or abs(D(str(request.qty)) - self.confirmed_buy_qty) > QTY_EPSILON):
                raise RuntimeError("Sale differs from the quantity actually acquired")
        else:
            raise RuntimeError("Unsupported order side")
        if side in self.ledger["submissions"]:
            raise RuntimeError("Submission already attempted; query original ID instead")
        self.ledger["submissions"][side] = {"client_order_id": request.client_order_id,
            "symbol": self.symbol, "attempted_at": utcnow().isoformat(),
            "notional": str(request.notional), "qty": str(request.qty)}
        atomic_json(self.ledger_path, self.ledger)  # fsync before network transmission
        return self.raw.submit_order(order_data=request)

    def cancel_owned(self, order):
        if order.symbol != self.symbol or order.client_order_id not in self.client_ids.values():
            raise RuntimeError("Cannot cancel another order")
        identity = str(order.id)
        if identity not in self.ledger["cancellations"]:
            self.ledger["cancellations"][identity] = utcnow().isoformat()
            atomic_json(self.ledger_path, self.ledger)
            self.raw.cancel_order_by_id(order.id)


class RoundTrip:
    def __init__(self, root, spec):
        self.root, self.spec = Path(root), spec
        self.symbol, self.notional = spec["symbol"], D(spec["buy_notional_usd"])
        self.directory = self.root / "bot_data_live" / "execution_tests" / spec["id"]
        self.directory.mkdir(mode=0o700, parents=True, exist_ok=True)
        self.result = {"id": spec["id"], "symbol": self.symbol, "approved_notional": str(self.notional),
                       "status": "STARTING", "started_at": utcnow().isoformat()}
        self.bot = None
        self.client = None
        self.lock = None
        self.stopped = False
        self.before = {}
        self.state_digest = None

    def systemctl(self, *args):
        return subprocess.run(["sudo", "-n", "systemctl", *args], capture_output=True, text=True, timeout=85)

    def setup(self):
        from dotenv import load_dotenv
        verify_sources(self.root, self.spec)
        if subprocess.run(["systemctl", "is-active", "--quiet", "trading-bot"]).returncode:
            raise SkipTest("Production bot was not active; leave its state unchanged")
        self.stopped = True  # finally also restores service if stop itself fails
        self.systemctl("stop", "trading-bot")
        pid = subprocess.check_output(["systemctl", "show", "trading-bot", "--property=MainPID", "--value"], text=True).strip()
        if pid != "0":
            raise SkipTest("Production bot has not stopped")
        self.lock = (self.root / "bot_data_live" / "bot.lock").open("a")
        fcntl.flock(self.lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        state_file = self.root / "bot_data_live" / "long_term_state.json"
        state = json.loads(state_file.read_text())
        if state.get("pending_plan") or state.get("plan_execution"):
            raise SkipTest("Production plan pending; do not interfere")
        self.state_digest = hashlib.sha256(state_file.read_bytes()).hexdigest()
        load_dotenv(self.root / ".env", override=True)
        os.environ["BOT_DATA_DIR"] = str(self.directory / "isolated_strategy_state")
        sys.path.insert(0, str(self.root))
        self.module = importlib.import_module("investment_bot")
        self.bot = self.module.LongTermInvestmentBot()  # constructors only; never run()/run_once()
        self.plan_ids = {side: hashlib.sha256((self.spec["id"] + ":" + side).encode()).hexdigest()[:16] for side in ("buy", "sell")}
        client_ids = {side: self.bot._client_id(self.plan_ids[side], side, self.symbol) for side in self.plan_ids}
        self.client = GuardedClient(self.bot.trading_client, self.symbol, self.notional, client_ids, self.directory / "write_ledger.json")
        self.bot.trading_client = self.client
        # Share real research cache/budget with production; production is stopped and locked.
        self.bot.research = self.module.ResearchGate(self.root / "bot_data_live" / "research")

    def window(self):
        require_schedule(self.spec, utcnow())
        allowed, reason = self.bot._trading_window(self.client.get_clock())
        if not allowed:
            raise SkipTest("Production trading window: " + reason)

    def preflight(self):
        self.window()
        account = self.client.get_account()
        if (getattr(account, "trading_blocked", True) or getattr(account, "account_blocked", True)
                or enum_value(account.status) != "ACTIVE" or str(account.currency) != "USD"):
            raise SkipTest("LIVE account not fully available")
        if self.bot._open_orders():
            raise SkipTest("Open orders exist; no overlapping test")
        positions = self.bot._positions()
        self.before = position_quantities(positions)
        if self.before.get(self.symbol, D(0)) != 0 or any(q < 0 for q in self.before.values()):
            raise SkipTest("Conflicting position or existing short")
        for symbol, qty in self.spec["protected_positions"].items():
            if abs(self.before.get(symbol, D(0)) - D(qty)) > QTY_EPSILON:
                raise SkipTest("Protected position changed before test")
        if not self.bot._tradable_fractionable(self.symbol):
            raise SkipTest("Asset not tradable/fractionable")
        candidates, regime, reason = self.bot.analyze()
        candidate = candidates.get(self.symbol)
        if regime != "RISK_ON" or candidate is None or not candidate.eligible:
            raise SkipTest("Current regime or quantitative eligibility fails")
        account = self.client.get_account()
        equity, cash = value(account, "equity"), value(account, "cash")
        rules = self.module.P
        if equity <= 0 or self.notional < D(str(rules["minimum_order_notional"])):
            raise SkipTest("Invalid equity or order below minimum")
        weight = self.notional / equity
        if not D(str(rules["minimum_target_weight"])) <= weight <= D(str(rules["maximum_position_weight"])):
            raise SkipTest("Approved amount outside position-weight limits")
        if self.notional <= max(D(str(rules["minimum_order_notional"])), equity * D(str(rules["rebalance_drift_fraction"]))):
            raise SkipTest("Approved amount does not pass execution drift threshold")
        if cash - self.notional < equity * D(str(rules["cash_reserve_fraction"])):
            raise SkipTest("Insufficient cash after reserve; leverage forbidden")
        weights = {s: float(value(p, "market_value") / equity) for s, p in positions.items() if s in self.before}
        weights[self.symbol] = float(weight)
        if len(weights) > rules["maximum_positions"] or any(not math.isfinite(w) or w > rules["maximum_position_weight"] + 1e-9 or w < 0 for w in weights.values()):
            raise SkipTest("Position count/weight limit")
        if sum(weights.values()) > 1 - rules["cash_reserve_fraction"] + 1e-9:
            raise SkipTest("Aggregate exposure limit")
        groups = Counter(self.bot._group(s) for s in weights)
        if any(n > rules["maximum_group_positions"] for n in groups.values()):
            raise SkipTest("Group concentration limit")
        import numpy as np
        import pandas as pd
        if not all(s in self.bot.daily_returns for s in weights):
            raise SkipTest("Cannot validate full-portfolio covariance")
        aligned = pd.DataFrame({s: self.bot.daily_returns[s] for s in weights}).dropna()
        if len(aligned) < 126:
            raise SkipTest("Insufficient aligned returns")
        w = np.array(list(weights.values()))
        portfolio_volatility = float(np.sqrt(max(float(w @ (aligned.cov().to_numpy() * 252) @ w), 0)))
        if not math.isfinite(portfolio_volatility) or portfolio_volatility > rules["target_portfolio_volatility"] + 1e-9:
            raise SkipTest("Portfolio volatility limit")
        review = self.bot.research.evaluate(self.symbol)
        self.result["research"] = review
        self.result["preflight"] = {"regime": regime, "reason": reason, "equity": str(equity),
            "cash": str(cash), "weight": str(weight), "portfolio_volatility": portfolio_volatility,
            "positions": {s: str(q) for s, q in self.before.items()}}
        if review["decision"] != "allow":
            raise SkipTest("Research did not return allow")
        # Re-read holdings after analysis/research, rather than relying on an old snapshot.
        if position_quantities(self.bot._positions()) != self.before or self.bot._open_orders():
            raise SkipTest("Holdings/orders changed during preflight")
        self.window()
        return float(self.notional / value(self.client.get_account(), "equity"))

    def await_plan(self, plan, seconds=120):
        self.bot.state["pending_plan"] = self.module.asdict(plan)
        self.bot._save_state()
        deadline = min(time.monotonic() + seconds, time.monotonic() + max(0, (datetime.fromisoformat(self.spec["expires_utc"]) - utcnow()).total_seconds()))
        while time.monotonic() < deadline:
            self.window()
            if self.bot.execute_plan(plan):
                return
            time.sleep(2)
        raise RuntimeError("Plan not fully executed/reconciled before deadline")

    def order_summary(self, side):
        order = self.client.get_order_by_client_id(self.client.client_ids[side])
        if enum_value(order.status) != "filled" or value(order, "filled_qty") <= 0 or value(order, "filled_avg_price") <= 0:
            raise RuntimeError("Order not fully filled with positive quantity/price")
        summary = {"id": str(order.id), "client_order_id": str(order.client_order_id),
            "status": enum_value(order.status), "filled_qty": str(order.filled_qty), "filled_avg_price": str(order.filled_avg_price)}
        self.result[side] = summary
        atomic_json(self.directory / "result.json", self.result)
        return order

    def trade(self, weight):
        self.result["status"] = "BUYING"
        buy_plan = self.module.RebalancePlan(self.plan_ids["buy"], utcnow().isoformat(), "RISK_ON", "explicitly approved execution test", {self.symbol: weight}, [])
        self.await_plan(buy_plan)
        buy = self.order_summary("buy")
        qty = value(buy, "filled_qty")
        requested = D(self.client.ledger["submissions"]["buy"]["notional"])
        if abs(qty * value(buy, "filled_avg_price") - requested) > D("0.005"):
            raise RuntimeError("Executed buy differs from requested notional beyond rounding")
        after_buy = position_quantities(self.bot._positions())
        if abs(after_buy.get(self.symbol, D(0)) - qty) > QTY_EPSILON or not unchanged_others(self.before, after_buy, self.symbol):
            raise RuntimeError("Buy holdings do not strictly match the fill")
        self.client.confirmed_buy_qty = qty
        self.client.phase = "sell"
        self.result["status"] = "SELLING"
        self.window()
        sell_plan = self.module.RebalancePlan(self.plan_ids["sell"], utcnow().isoformat(), "RISK_ON", "close only approved test lot", {}, [])
        self.await_plan(sell_plan)
        sell = self.order_summary("sell")
        after = position_quantities(self.bot._positions())
        if abs(value(sell, "filled_qty") - qty) > QTY_EPSILON or after.get(self.symbol, D(0)) != 0:
            raise RuntimeError("Test lot not completely closed")
        if not unchanged_others(self.before, after, self.symbol) or self.bot._open_orders():
            raise RuntimeError("Final positions/orders differ from baseline")
        if hashlib.sha256((self.root / "bot_data_live" / "long_term_state.json").read_bytes()).hexdigest() != self.state_digest:
            raise RuntimeError("Production state changed unexpectedly")
        self.result["positions_after"] = {s: str(q) for s, q in after.items()}
        self.result["trade_pnl_before_fees"] = str(qty * (value(sell, "filled_avg_price") - value(buy, "filled_avg_price")))
        self.result["cash_after"] = str(self.client.get_account().cash)
        self.result["status"] = "PASS"

    def cleanup(self):
        safe = True
        attempted = bool(self.client and self.client.ledger["submissions"])
        if attempted:
            try:
                for order in self.bot._open_orders():
                    if order.client_order_id in self.client.client_ids.values():
                        self.client.cancel_owned(order)
                # Cancellation acknowledgements are not enough: query actual open orders and holdings.
                for _ in range(10):
                    open_orders = self.bot._open_orders()
                    ours = [o for o in open_orders if o.client_order_id in self.client.client_ids.values()]
                    if not ours:
                        break
                    time.sleep(1)
                after = position_quantities(self.bot._positions())
                safe = not ours and after.get(self.symbol, D(0)) == 0 and unchanged_others(self.before, after, self.symbol)
                self.result["remaining_test_qty"] = str(after.get(self.symbol, D(0)))
                self.result["open_test_order_ids"] = [str(o.id) for o in ours]
            except Exception as error:
                safe = False
                self.result["cleanup_error_type"] = type(error).__name__
        if self.lock:
            fcntl.flock(self.lock.fileno(), fcntl.LOCK_UN)
            self.lock.close()
        if self.stopped and safe:
            restarted = self.systemctl("start", "trading-bot")
            self.result["production_resumed"] = restarted.returncode == 0
        elif self.stopped:
            self.result["production_resumed"] = False
            self.result["status"] = "MANUAL_ATTENTION"
        self.result["finished_at"] = utcnow().isoformat()
        atomic_json(self.directory / "result.json", self.result)
        message = (f"Test LIVE {self.symbol}: {self.result['status']}\n"
                   f"Acquisto massimo ${self.notional}\n"
                   f"Bot ripreso: {self.result.get('production_resumed', 'invariato')}\n"
                   f"Residuo test: {self.result.get('remaining_test_qty', '0')}\n"
                   "Controlla il report se la prova non e PASS.")
        self.result["notified"] = send_notice(self.root, message)
        atomic_json(self.directory / "result.json", self.result)

    def run(self):
        require_schedule(self.spec, utcnow())  # before clients, service changes, LLM or broker requests
        marker = self.directory / "started.json"
        fd = os.open(marker, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as handle:
            json.dump({"started_at": utcnow().isoformat()}, handle)
            handle.flush(); os.fsync(handle.fileno())
        try:
            self.setup()
            self.trade(self.preflight())
        except SkipTest as error:
            self.result.update(status="SKIPPED", reason=str(error))
        except Exception as error:
            # Do not log provider exceptions, HTTP headers, credentials, or raw request bodies.
            self.result.update(status="FAILED", error_type=type(error).__name__)
        finally:
            self.cleanup()
        return self.result


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--spec", type=Path, required=True)
    parser.add_argument("--spec-sha256", required=True)
    parser.add_argument("--execute", action="store_true", help="requires the approved future window")
    parser.add_argument("--alert-only", action="store_true")
    args = parser.parse_args()
    spec = load_spec(args.spec, args.spec_sha256)
    if args.alert_only:
        directory = args.root / "bot_data_live" / "execution_tests" / spec["id"]
        result = json.loads((directory / "result.json").read_text()) if (directory / "result.json").exists() else {}
        if not result.get("notified"):
            send_notice(args.root, "Il servizio della prova LIVE richiede verifica. Controllare report, ordini e stato del bot; non ripetere ciecamente il test.")
        return
    if not args.execute:
        verify_sources(args.root, spec)
        print(json.dumps({"mode": "VERIFY_ONLY", "approved": True, "start_utc": spec["start_utc"],
                          "expires_utc": spec["expires_utc"], "symbol": spec["symbol"],
                          "maximum_notional": spec["buy_notional_usd"], "order_submission_requests": 0}))
        return
    try:
        result = RoundTrip(args.root, spec).run()
    except SkipTest as error:
        print(json.dumps({"status": "SKIPPED", "reason": str(error), "order_submission_requests": 0}))
        return
    print(json.dumps(result, default=str))
    if result["status"] not in {"PASS", "SKIPPED"}:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
