"""Offline tests for the LIVE-only long-term strategy."""

from datetime import datetime, timezone
from types import SimpleNamespace as NS
from unittest.mock import MagicMock

import numpy as np
import pandas as pd
import pytest

import investment_bot as m


def bot_without_network() -> m.LongTermInvestmentBot:
    bot = m.LongTermInvestmentBot.__new__(m.LongTermInvestmentBot)
    bot.paper = False
    bot.state = bot._default_state()
    bot.trading_client = MagicMock()
    bot.data_client = MagicMock()
    bot.feed = m.DataFeed.IEX
    return bot


def daily_frame(days: int = 900, slope: float = 0.08, noise: float = 0.3) -> pd.DataFrame:
    rng = np.random.default_rng(7)
    index = pd.date_range("2022-01-03", periods=days, freq="B", tz="UTC")
    close = 100.0 + slope * np.arange(days) + rng.normal(0.0, noise, days)
    close = np.maximum(close, 10.0)
    return pd.DataFrame({
        "open": close * 0.999,
        "high": close * 1.006,
        "low": close * 0.994,
        "close": close,
        "volume": np.full(days, 2_000_000.0),
    }, index=index)


def candidate(symbol: str, score: float, volatility: float = 0.20, eligible: bool = True) -> m.Candidate:
    return m.Candidate(
        symbol=symbol,
        close=100.0,
        ret_63=0.08,
        ret_126=0.15,
        ret_252_skip=0.20,
        volatility=volatility,
        drawdown=-0.05,
        sma_50=105.0,
        sma_200=95.0,
        dollar_volume=20_000_000.0,
        trend_ok=eligible,
        eligible=eligible,
        prediction=m.Prediction(0.62, True, 0.56, 0.22, 0.24, 700),
        score=score,
        group=m.LongTermInvestmentBot._group(symbol),
    )


def test_startup_rejects_paper(monkeypatch):
    monkeypatch.setenv("ALPACA_PAPER", "true")
    monkeypatch.setenv("ENABLE_LIVE_TRADING", "true")
    monkeypatch.setenv("ALPACA_LIVE_API_KEY", "AKLIVE")
    monkeypatch.setenv("ALPACA_LIVE_API_SECRET", "secret")
    with pytest.raises(RuntimeError, match="LIVE-only"):
        m.LongTermInvestmentBot()


def test_startup_requires_explicit_live_enable(monkeypatch):
    monkeypatch.setenv("ALPACA_PAPER", "false")
    monkeypatch.setenv("ENABLE_LIVE_TRADING", "false")
    monkeypatch.setenv("ALPACA_LIVE_API_KEY", "AKLIVE")
    monkeypatch.setenv("ALPACA_LIVE_API_SECRET", "secret")
    with pytest.raises(RuntimeError, match="ENABLE_LIVE_TRADING"):
        m.LongTermInvestmentBot()


def test_candidate_uses_long_term_daily_trend():
    bot = bot_without_network()
    result = bot._candidate("SPY", daily_frame())
    assert result is not None
    assert result.trend_ok
    assert result.eligible
    assert result.sma_50 > result.sma_200
    assert result.ret_126 > 0


def test_prediction_refuses_short_history():
    bot = bot_without_network()
    result = bot._long_horizon_prediction(daily_frame(days=400))
    assert not result.valid
    assert result.probability == 0.5


def test_discovery_rejects_leveraged_and_non_fractional_assets():
    ordinary = NS(
        symbol="ACME", name="Acme Corporation Common Stock", exchange="NASDAQ",
        tradable=True, fractionable=True, marginable=True, attributes=[],
    )
    leveraged = NS(
        symbol="FAST", name="Example Daily Bull 3X ETF", exchange="NYSEARCA",
        tradable=True, fractionable=True, marginable=True, attributes=[],
    )
    non_fractional = NS(
        symbol="LARGE", name="Large Corporation", exchange="NYSE",
        tradable=True, fractionable=False, marginable=True, attributes=[],
    )
    assert m.LongTermInvestmentBot._asset_is_discovery_candidate(ordinary)
    assert not m.LongTermInvestmentBot._asset_is_discovery_candidate(leveraged)
    assert not m.LongTermInvestmentBot._asset_is_discovery_candidate(non_fractional)


def test_dynamic_symbol_can_enter_satellite_targets():
    bot = bot_without_network()
    bot.current_satellite_universe = ["ACME"]
    values = {
        "VTI": candidate("VTI", 70, 0.15),
        "ACME": candidate("ACME", 99, 0.20),
    }
    targets = bot.build_targets(values, "RISK_ON")
    assert "VTI" in targets
    assert "ACME" in targets


def test_discovery_builds_rotating_watchlist_from_both_activity_lists():
    bot = bot_without_network()
    bot.screener_client = MagicMock()
    bot._save_state = MagicMock()
    bot.now_utc = MagicMock(return_value=datetime(2026, 11, 6, 16, 0, tzinfo=timezone.utc))
    volume_result = NS(most_actives=[NS(symbol="ACME"), NS(symbol="FAST")])
    trades_result = NS(most_actives=[NS(symbol="OTHER"), NS(symbol="ACME")])
    bot.screener_client.get_most_actives.side_effect = [volume_result, trades_result]
    bot.trading_client.get_all_assets.return_value = [
        NS(symbol="ACME", name="Acme Corporation", exchange="NASDAQ", tradable=True, fractionable=True, marginable=True, attributes=[]),
        NS(symbol="OTHER", name="Other Incorporated", exchange="NYSE", tradable=True, fractionable=True, marginable=True, attributes=[]),
        NS(symbol="FAST", name="Fast Daily Bull 3X ETF", exchange="NYSEARCA", tradable=True, fractionable=True, marginable=True, attributes=[]),
    ]
    selected = bot._refresh_dynamic_watchlist()
    assert "ACME" in selected
    assert "OTHER" in selected
    assert "FAST" not in selected
    assert bot.state["last_discovery_date"] == "2026-11-06"


def test_cross_sectional_score_rewards_stronger_momentum():
    bot = bot_without_network()
    strong = candidate("AAPL", 0.0)
    weak = candidate("V", 0.0)
    strong.ret_63, strong.ret_126, strong.ret_252_skip = 0.30, 0.45, 0.55
    weak.ret_63, weak.ret_126, weak.ret_252_skip = 0.01, 0.02, 0.03
    values = {"AAPL": strong, "V": weak}
    bot._score_candidates(values)
    assert values["AAPL"].score > values["V"].score


def test_risk_on_targets_include_core_and_respect_caps():
    bot = bot_without_network()
    values = {
        "VTI": candidate("VTI", 80, 0.15),
        "AAPL": candidate("AAPL", 95, 0.25),
        "V": candidate("V", 85, 0.18),
        "COST": candidate("COST", 75, 0.20),
    }
    targets = bot.build_targets(values, "RISK_ON")
    assert "VTI" in targets
    assert sum(targets.values()) <= 0.900001
    assert max(targets.values()) <= m.P["maximum_position_weight"] + 1e-9
    assert len(targets) <= m.P["maximum_positions"]


def test_core_counts_toward_group_diversification_limit():
    bot = bot_without_network()
    values = {
        "QQQ": candidate("QQQ", 99, 0.20),
        "AAPL": candidate("AAPL", 98, 0.22),
        "MSFT": candidate("MSFT", 97, 0.21),
        "V": candidate("V", 80, 0.18),
        "COST": candidate("COST", 75, 0.20),
    }
    targets = bot.build_targets(values, "RISK_ON")
    technology_count = len(set(targets) & m.GROUPS["technology"])
    assert technology_count <= m.P["maximum_group_positions"]


def test_risk_off_uses_only_defensive_assets():
    bot = bot_without_network()
    values = {
        "VTI": candidate("VTI", 99, 0.17),
        "SGOV": candidate("SGOV", 75, 0.02),
        "GLD": candidate("GLD", 80, 0.15),
        "IEF": candidate("IEF", 70, 0.08),
    }
    targets = bot.build_targets(values, "RISK_OFF")
    assert set(targets) <= set(m.DEFENSIVE_UNIVERSE)
    assert "VTI" not in targets
    assert sum(targets.values()) <= 0.800001


def test_weakness_requires_three_completed_daily_evaluations():
    bot = bot_without_network()
    bot.state["managed_symbols"] = ["AAPL"]
    values = {"AAPL": candidate("AAPL", 0, eligible=False)}
    assert not bot._weakness_event(values)
    assert not bot._weakness_event(values)
    assert bot._weakness_event(values)


def test_trading_window_waits_after_open_and_avoids_close():
    bot = bot_without_network()
    clock = NS(is_open=True, next_close=datetime(2026, 11, 6, 21, 0, tzinfo=timezone.utc))
    bot.now_utc = MagicMock(return_value=datetime(2026, 11, 6, 14, 45, tzinfo=timezone.utc))
    allowed, reason = bot._trading_window(clock)
    assert not allowed
    assert "30 minutes" in reason
    bot.now_utc = MagicMock(return_value=datetime(2026, 11, 6, 16, 0, tzinfo=timezone.utc))
    assert bot._trading_window(clock)[0]
    bot.now_utc = MagicMock(return_value=datetime(2026, 11, 6, 20, 30, tzinfo=timezone.utc))
    assert not bot._trading_window(clock)[0]


def test_execute_plan_does_not_sell_manual_position():
    bot = bot_without_network()
    bot._save_state = MagicMock()
    bot.now_utc = MagicMock(return_value=datetime(2026, 11, 6, 16, 0, tzinfo=timezone.utc))
    bot.trading_client.get_account.return_value = NS(equity="1000", cash="1000", trading_blocked=False)
    manual = NS(symbol="MANUAL", market_value="500", qty="5", current_price="100")
    bot.trading_client.get_all_positions.return_value = [manual]
    bot.trading_client.get_orders.return_value = []
    bot.trading_client.get_asset.return_value = NS(tradable=True, fractionable=True)
    bot.trading_client.get_order_by_client_id.side_effect = Exception("not found")
    bot.trading_client.submit_order.return_value = NS(id="1", status="new")
    plan = m.RebalancePlan("abc123", "2026-11-06T16:00:00+00:00", "RISK_ON", "test", {"VTI": 0.35}, [])
    assert bot.execute_plan(plan)
    requests = [call.kwargs["order_data"] for call in bot.trading_client.submit_order.call_args_list]
    assert all(request.symbol != "MANUAL" for request in requests)
    assert any(request.symbol == "VTI" and request.side == m.OrderSide.BUY for request in requests)


def test_plan_ids_and_client_ids_are_deterministic():
    bot = bot_without_network()
    bot.now_utc = MagicMock(return_value=datetime(2026, 11, 6, 16, 0, tzinfo=timezone.utc))
    first = bot.create_plan({}, "RISK_OFF", "test", {"SGOV": 0.35})
    second = bot.create_plan({}, "RISK_OFF", "test", {"SGOV": 0.35})
    assert first.plan_id == second.plan_id
    assert bot._client_id(first.plan_id, "buy", "SGOV") == bot._client_id(first.plan_id, "buy", "SGOV")


def test_strategy_has_no_intraday_force_flat_logic():
    source = open(m.__file__, encoding="utf-8").read()
    assert "FORCE_FLAT_BEFORE_CLOSE" not in source
    assert "TimeFrame.Minute" not in source
    assert "TimeFrame.Day" in source
