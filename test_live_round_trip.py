"""Offline safety checks. All broker writes and notifications are simulated."""
from datetime import datetime, timezone
from decimal import Decimal as D
import hashlib
import json
from types import SimpleNamespace as NS
from unittest.mock import MagicMock

import pytest
import investment_bot as production
import live_round_trip as t
from test_long_term_strategy import bot_without_network
from test_safety_research import missing_order


@pytest.fixture(autouse=True)
def no_network(monkeypatch):
    import socket
    monkeypatch.setattr(socket.socket, "connect", lambda *a, **k: (_ for _ in ()).throw(AssertionError("Network forbidden in tests")))
    monkeypatch.setattr(t, "send_notice", lambda *a, **k: False)


def approval():
    return {"id": "offline-example", "approved": True, "symbol": "SPY", "buy_notional_usd": "1.25",
            "start_utc": "2018-01-03T15:05:00+00:00", "expires_utc": "2018-01-03T15:20:00+00:00",
            "protected_positions": {"SGOV": "0.10"}}


def request(**changes):
    return NS(**({"symbol": "SPY", "side": "buy", "type": "market", "time_in_force": "day",
                  "client_order_id": "test-b", "notional": 1.25, "qty": None} | changes))


def guard(tmp_path):
    raw = MagicMock()
    return raw, t.GuardedClient(raw, "SPY", "1.25", {"buy": "test-b", "sell": "test-s"}, tmp_path / "ledger.json")


@pytest.mark.parametrize("when", ["2018-01-02T17:00:00+00:00", "2018-01-03T15:04:59+00:00", "2018-01-03T15:20:00+00:00", "2018-01-04T15:05:00+00:00"])
def test_wrong_day_or_late_start_never_builds_client(tmp_path, monkeypatch, when):
    monkeypatch.setattr(t, "utcnow", lambda: datetime.fromisoformat(when))
    runner = t.RoundTrip(tmp_path, approval())
    runner.setup = MagicMock()
    with pytest.raises(t.SkipTest): runner.run()
    runner.setup.assert_not_called()
    assert not (runner.directory / "started.json").exists()


def test_approval_is_pinned_and_private(tmp_path):
    path = tmp_path / "approved.json"
    path.write_text(json.dumps(approval()));path.chmod(0o600)
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    assert t.load_spec(path, digest)["symbol"] == "SPY"
    changed = approval();changed["buy_notional_usd"] = "12.50";path.write_text(json.dumps(changed))
    with pytest.raises(ValueError, match="hash"):t.load_spec(path, digest)
    path.chmod(0o644)
    with pytest.raises(ValueError, match="private"):t.load_spec(path, hashlib.sha256(path.read_bytes()).hexdigest())


@pytest.mark.parametrize("changes", [{"symbol": "SGOV"}, {"notional": 1.26}, {"client_order_id": "different"}, {"time_in_force": "gtc"}, {"qty": 1}, {"type": "limit"}])
def test_guard_blocks_any_change_to_authorized_buy(tmp_path, changes):
    raw, client = guard(tmp_path)
    with pytest.raises(RuntimeError):client.submit_order(order_data=request(**changes))
    raw.submit_order.assert_not_called()
    assert not client.ledger_path.exists()


def test_timeout_persists_intent_and_never_resubmits(tmp_path):
    raw, client = guard(tmp_path)
    def timeout(**kwargs):
        assert json.loads(client.ledger_path.read_text())["submissions"]["buy"]["client_order_id"] == "test-b"
        raise TimeoutError()
    raw.submit_order.side_effect = timeout
    with pytest.raises(TimeoutError):client.submit_order(order_data=request())
    reloaded = t.GuardedClient(raw, "SPY", "1.25", client.client_ids, client.ledger_path)
    with pytest.raises(RuntimeError, match="already attempted"):reloaded.submit_order(order_data=request())
    assert raw.submit_order.call_count == 1


def test_sale_requires_exact_confirmed_fill_not_total_account_holding(tmp_path):
    raw, client = guard(tmp_path);client.phase = "sell"
    sell = request(side="sell", client_order_id="test-s", notional=None, qty=0.01)
    with pytest.raises(RuntimeError):client.submit_order(order_data=sell)
    client.confirmed_buy_qty = D("0.001")
    with pytest.raises(RuntimeError):client.submit_order(order_data=sell)
    raw.submit_order.assert_not_called()
    sell.qty = 0.001
    client.submit_order(order_data=sell)
    assert raw.submit_order.call_count == 1


def test_cannot_cancel_other_orders(tmp_path):
    raw, client = guard(tmp_path)
    with pytest.raises(RuntimeError):client.cancel_owned(NS(id="other",symbol="SGOV",client_order_id="unrelated"))
    raw.cancel_order_by_id.assert_not_called()


def test_protected_quantity_comparison_is_not_a_dollar_tolerance():
    before={"SGOV":D("0.10")}
    assert t.unchanged_others(before,dict(before, SPY=D("0.001")),"SPY")
    assert not t.unchanged_others(before,{"SGOV":D("0.07")},"SPY")


def test_failed_initialization_still_restores_original_service(tmp_path):
    runner=t.RoundTrip(tmp_path,approval());runner.stopped=True;runner.bot=NS()
    runner.systemctl=MagicMock(return_value=NS(returncode=0))
    runner.cleanup()
    runner.systemctl.assert_called_once_with("start","trading-bot")
    assert runner.result["production_resumed"]


def test_residual_position_keeps_production_paused(tmp_path):
    runner=t.RoundTrip(tmp_path,approval());runner.stopped=True
    raw,runner.client=guard(tmp_path)
    runner.client.ledger["submissions"]={"buy":{"attempted":True}}
    runner.bot=NS(_open_orders=lambda:[],_positions=lambda:{"SPY":NS(qty="0.0001"),"SGOV":NS(qty="0.10")})
    runner.before={"SGOV":D("0.10")};runner.systemctl=MagicMock()
    runner.cleanup()
    runner.systemctl.assert_not_called()
    assert runner.result["status"]=="MANUAL_ATTENTION"


@pytest.mark.parametrize("initial_status", ["filled", "accepted"])
def test_original_execution_engine_roundtrip_preserves_sgov(tmp_path, monkeypatch, initial_status):
    """Actual production execute_plan, guard, and strict reconciliation; fake broker only."""
    monkeypatch.setattr(t,"utcnow",lambda:datetime(2018,1,3,15,5,tzinfo=timezone.utc))
    monkeypatch.setattr(t.time,"sleep",lambda _:None)
    runner=t.RoundTrip(tmp_path,approval());runner.module=production
    runner.bot=bot_without_network();runner.bot._save_state=MagicMock();runner.window=MagicMock()
    main_state=tmp_path/'bot_data_live/long_term_state.json';main_state.parent.mkdir(exist_ok=True);main_state.write_text('{}')
    runner.state_digest=hashlib.sha256(main_state.read_bytes()).hexdigest()
    runner.before={"SGOV":D("0.10")}
    positions={"SGOV":NS(symbol="SGOV",qty="0.10",market_value="8",current_price="80")}
    orders={};raw=MagicMock();raw.get_account.return_value=NS(equity="25",cash="17",trading_blocked=False)
    raw.get_all_positions.side_effect=lambda:list(positions.values());raw.get_orders.return_value=[]
    raw.get_asset.return_value=NS(tradable=True,fractionable=True)
    def apply_fill(order):
        order.status="filled"
        if order.id=="buy":positions['SPY']=NS(symbol="SPY",qty="0.0025",market_value="1.25",current_price="500")
        else:del positions['SPY']
    def lookup(cid):
        if cid not in orders:raise missing_order()
        if orders[cid].status=="accepted":apply_fill(orders[cid])
        return orders[cid]
    def submit(*,order_data):
        side=t.enum_value(order_data.side)
        qty="0.0025"
        order=NS(id=side,client_order_id=order_data.client_order_id,status=initial_status,filled_qty=qty,filled_avg_price="500",symbol="SPY")
        if initial_status=="filled":apply_fill(order)
        orders[order_data.client_order_id]=order
        return order
    raw.get_order_by_client_id.side_effect=lookup;raw.submit_order.side_effect=submit
    runner.plan_ids={"buy":"1234567890abcdef","sell":"9876543210fedcba"}
    ids={s:runner.bot._client_id(runner.plan_ids[s],s,"SPY") for s in runner.plan_ids}
    runner.client=t.GuardedClient(raw,'SPY','1.25',ids,tmp_path/'ledger.json');runner.bot.trading_client=runner.client
    runner.trade(1.25/25)
    assert runner.result['status']=='PASS'
    assert raw.submit_order.call_count==2
    assert positions['SGOV'].qty=='0.10' and 'SPY' not in positions


def prepared_preflight(tmp_path):
    import pandas as pd
    import numpy as np
    runner=t.RoundTrip(tmp_path,approval());runner.module=production;runner.window=MagicMock()
    bot=bot_without_network();runner.bot=bot;runner.client=bot.trading_client
    runner.client.get_account.return_value=NS(equity="25",cash="17",trading_blocked=False,account_blocked=False,status="ACTIVE",currency="USD")
    runner.client.get_all_positions.return_value=[NS(symbol="SGOV",qty="0.10",market_value="8",current_price="80")]
    runner.client.get_orders.return_value=[]
    runner.client.get_asset.return_value=NS(tradable=True,fractionable=True)
    bot.analyze=MagicMock(return_value=({'SPY':NS(eligible=True)},'RISK_ON','synthetic'))
    bot.daily_returns={s:pd.Series(np.sin(np.arange(150))*.001) for s in ('SPY','SGOV')}
    bot.research=MagicMock();bot.research.evaluate.return_value={'decision':'abstain','reason':'synthetic missing evidence','citations':[]}
    return runner


def test_research_abstention_prevents_any_order(tmp_path):
    runner=prepared_preflight(tmp_path)
    with pytest.raises(t.SkipTest,match="Research"):runner.preflight()
    runner.bot.research.evaluate.assert_called_once_with('SPY')
    runner.client.submit_order.assert_not_called()


def test_approved_amount_is_not_increased_when_equity_changes(tmp_path):
    runner=prepared_preflight(tmp_path);runner.client.get_account.return_value.equity="100"
    with pytest.raises(t.SkipTest,match="weight"):runner.preflight()
    runner.bot.research.evaluate.assert_not_called()
    runner.client.submit_order.assert_not_called()


def test_missing_covariance_refuses_to_relax_risk_checks(tmp_path):
    runner=prepared_preflight(tmp_path);runner.bot.daily_returns={}
    with pytest.raises(t.SkipTest,match="covariance"):runner.preflight()
    runner.client.submit_order.assert_not_called()


def test_nonfinite_covariance_is_not_treated_as_low_risk(tmp_path, monkeypatch):
    import pandas as pd
    import numpy as np
    runner=prepared_preflight(tmp_path)
    monkeypatch.setattr(pd.DataFrame,'cov',lambda *a,**k:pd.DataFrame(np.full((2,2),np.nan)))
    with pytest.raises(t.SkipTest,match="volatility"):runner.preflight()
    runner.bot.research.evaluate.assert_not_called()
    runner.client.submit_order.assert_not_called()


def test_changed_production_source_blocks_before_any_trading(tmp_path):
    (tmp_path/'investment_bot.py').write_text('changed')
    with pytest.raises(t.SkipTest):t.verify_sources(tmp_path,{'source_hashes':{'investment_bot.py':'0'*64}})
