"""Runs the real bot, unchanged, on an invented market with a simulated broker.

Every decision goes through ``LongTermInvestmentBot.run_once``: regime, ranking, weights, orders.
Prices, tickers and fills are made up. There is no network access and no account, so the output
shows how the strategy *behaves*, not what it would earn.

    python simulate.py
    python simulate.py --seed 4 --save simulation.json
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import tempfile
from datetime import datetime, time, timedelta
from pathlib import Path
from types import SimpleNamespace as Record

# Invented tickers, set before the bot reads its configuration.
CORE = ["CORE-A", "CORE-B", "CORE-C", "CORE-D"]
SATELLITES = [f"SAT-{letter}" for letter in "ABCDEFGHIJ"]
DEFENSIVE = ["BILLS", "BONDS", "LONGBONDS", "GOLD"]
os.environ.update({
    "BOT_DATA_DIR": tempfile.mkdtemp(prefix="simulated-bot-"),
    "LONG_TERM_BENCHMARK": CORE[0],
    "LONG_TERM_CORE_UNIVERSE": ",".join(CORE),
    "LONG_TERM_SATELLITE_UNIVERSE": ",".join(SATELLITES),
    "LONG_TERM_DEFENSIVE_UNIVERSE": ",".join(DEFENSIVE),
    "PUSHOVER_TOKEN": "", "PUSHOVER_USER": "",
})

import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402

import investment_bot as m  # noqa: E402

m.GROUPS.clear()
m.GROUPS.update({"core": set(CORE), "satellites_1": set(SATELLITES[:5]), "satellites_2": set(SATELLITES[5:]),
                 "bonds": set(DEFENSIVE[:3]), "real_assets": {"GOLD"}})

WARM_UP = 780
#: Phases of the invented market: trading days, yearly drift, yearly volatility.
PHASES = [(WARM_UP, 0.13, 0.12), (230, 0.15, 0.11), (150, -0.42, 0.26), (250, 0.26, 0.16), (70, -0.34, 0.28), (230, 0.20, 0.12)]


def invent_market(seed: int) -> dict[str, pd.DataFrame]:
    rng = np.random.default_rng(seed)
    market = np.concatenate([rng.normal(drift / 252, vol / 252**0.5, days) for days, drift, vol in PHASES])
    dates = pd.bdate_range("2019-01-02", periods=len(market), tz="UTC")
    assets = {symbol: (beta, 0.01, 0.03) for symbol, beta in zip(CORE, (1.0, 0.92, 1.12, 0.85))}
    assets |= {symbol: (rng.uniform(0.8, 1.4), rng.uniform(-0.08, 0.14), rng.uniform(0.13, 0.22)) for symbol in SATELLITES}
    assets |= {"BILLS": (0.0, 0.03, 0.004), "BONDS": (-0.10, 0.05, 0.045), "LONGBONDS": (-0.22, 0.07, 0.10), "GOLD": (-0.05, 0.08, 0.13)}
    frames = {}
    for symbol, (beta, drift, own_volatility) in assets.items():
        returns = beta * market + rng.normal(drift / 252, own_volatility / 252**0.5, len(market))
        close = 100 * np.exp(np.cumsum(returns))
        frames[symbol] = pd.DataFrame({"open": close, "high": close * 1.004, "low": close * 0.996, "close": close,
                                       "volume": rng.uniform(2e6, 6e6, len(close))}, index=dates)
        frames[symbol].attrs["symbol"] = symbol
    return frames


class SimulatedBroker:
    """Fills every order at the day's closing price, with a small cost."""

    COST = 0.0005

    def __init__(self, frames: dict[str, pd.DataFrame], cash: float) -> None:
        self.frames, self.cash, self.day = frames, cash, WARM_UP
        self.shares: dict[str, float] = {}
        self.orders = 0
        self.orders_by_client_id = {}

    def price(self, symbol: str) -> float:
        return float(self.frames[symbol]["close"].iloc[self.day])

    @property
    def equity(self) -> float:
        return self.cash + sum(quantity * self.price(symbol) for symbol, quantity in self.shares.items())

    def get_account(self) -> Record:
        return Record(equity=self.equity, cash=self.cash, trading_blocked=False)

    def get_clock(self) -> Record:
        return Record(is_open=True, next_close=self.now().replace(hour=16, minute=0))

    def now(self) -> datetime:
        return datetime.combine(self.frames[CORE[0]].index[self.day].date(), time(11, 0), tzinfo=m.NEW_YORK)

    def get_all_positions(self) -> list[Record]:
        return [Record(symbol=s, qty=q, market_value=q * self.price(s), current_price=self.price(s)) for s, q in self.shares.items()]

    def get_orders(self, *_, **__) -> list:
        return []

    def get_asset(self, _symbol: str) -> Record:
        return Record(tradable=True, fractionable=True)

    def get_order_by_client_id(self, client_id: str):
        return self.orders_by_client_id.get(client_id)

    def submit_order(self, order_data) -> Record:
        price, buying = self.price(order_data.symbol), order_data.side == m.OrderSide.BUY
        quantity = order_data.qty if order_data.qty is not None else order_data.notional / price
        self.cash += (-1 if buying else 1) * quantity * price - quantity * price * self.COST
        self.shares[order_data.symbol] = self.shares.get(order_data.symbol, 0.0) + (quantity if buying else -quantity)
        if self.shares[order_data.symbol] < 1e-6:
            del self.shares[order_data.symbol]
        self.orders += 1
        result = Record(id=str(self.orders), status="filled", filled_qty=quantity,
                        filled_avg_price=price, client_order_id=order_data.client_order_id)
        self.orders_by_client_id[order_data.client_order_id] = result
        return result


class SimulatedBot(m.LongTermInvestmentBot):
    """The production bot with its connections replaced. The strategy code is inherited as it is."""

    def __init__(self, broker: SimulatedBroker) -> None:
        self.paper, self.running = False, True
        self.trading_client, self.state = broker, self._default_state()
        self.current_satellite_universe = list(SATELLITES)
        self._predictions: dict[tuple[str, str], m.Prediction] = {}

    def now_utc(self) -> datetime:
        return self.trading_client.now().astimezone(m.timezone.utc)

    def _refresh_dynamic_watchlist(self) -> list[str]:
        return []

    def _daily_bars(self, symbol: str) -> pd.DataFrame | None:
        frame = self.trading_client.frames[symbol].iloc[: self.trading_client.day]  # completed days only
        frame.attrs["symbol"] = symbol
        return frame

    def _long_horizon_prediction(self, frame: pd.DataFrame) -> m.Prediction:
        """Same model, refitted once a month instead of every day to keep the simulation quick."""
        key = (frame.attrs["symbol"], self.now_utc().strftime("%Y-%m"))
        if key not in self._predictions:
            self._predictions[key] = super()._long_horizon_prediction(frame)
        return self._predictions[key]


def simulate(seed: int) -> list[dict]:
    broker = SimulatedBroker(invent_market(seed), cash=100_000.0)
    bot = SimulatedBot(broker)
    days = []
    for day in range(WARM_UP, len(broker.frames[CORE[0]])):
        broker.day = day
        orders = broker.orders
        bot.run_once()
        share = lambda symbols: sum(broker.shares.get(s, 0.0) * broker.price(s) for s in symbols) / broker.equity  # noqa: E731
        days.append({"date": broker.now().date().isoformat(), "market": broker.price(CORE[0]), "regime": bot.state["last_regime"],
                     "core": share(CORE), "satellites": share(SATELLITES), "defensive": share(DEFENSIVE),
                     "cash": broker.cash / broker.equity, "orders": broker.orders - orders,
                     "holdings": {s: q * broker.price(s) / broker.equity for s, q in broker.shares.items()}})
    return days


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--seed", type=int, default=9)
    parser.add_argument("--save", type=Path, help="write every simulated day to a JSON file")
    options = parser.parse_args()
    m.logger.setLevel(logging.WARNING)
    days = simulate(options.seed)
    print(f"{len(days)} simulated sessions, {sum(d['orders'] for d in days)} orders on {sum(d['orders'] > 0 for d in days)} days\n")
    print(f"{'from':<12}{'to':<12}{'regime':<10}{'core':>7}{'satellites':>12}{'defensive':>11}{'cash':>7}")
    start = 0
    for i in range(1, len(days) + 1):
        if i == len(days) or days[i]["regime"] != days[start]["regime"]:
            part = days[start:i]
            mean = lambda key: f"{np.mean([d[key] for d in part]):.0%}"  # noqa: E731
            print(f"{part[0]['date']:<12}{part[-1]['date']:<12}{part[0]['regime']:<10}{mean('core'):>7}{mean('satellites'):>12}{mean('defensive'):>11}{mean('cash'):>7}")
            start = i
    print("\nInvented prices: this shows how the strategy reacts, not a return to expect.")
    if options.save:
        options.save.write_text(json.dumps(days))


if __name__ == "__main__":
    main()
