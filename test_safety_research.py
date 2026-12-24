from datetime import datetime, timezone
from types import SimpleNamespace as NS
from unittest.mock import MagicMock

import numpy as np
import pytest
from alpaca.common.exceptions import APIError

import investment_bot as m
import research_rag as rag
from test_long_term_strategy import bot_without_network, daily_frame


def configured_bot():
    bot = bot_without_network()
    bot._save_state = MagicMock()
    bot.now_utc = MagicMock(return_value=datetime(2026, 11, 6, 16, tzinfo=timezone.utc))
    bot.trading_client.get_account.return_value = NS(equity="1000", cash="1000", trading_blocked=False)
    bot.trading_client.get_all_positions.return_value = []
    bot.trading_client.get_orders.return_value = []
    bot.trading_client.get_asset.return_value = NS(tradable=True, fractionable=True)
    return bot


def plan(targets=None):
    return m.RebalancePlan("abcdef123456", "2026-11-06T16:00:00+00:00", "RISK_ON", "test", targets or {"VTI": .35}, [])


def missing_order():
    return APIError('{"message":"not found","code":40410000}', NS(response=NS(status_code=404)))


def test_purged_walk_forward_excludes_all_overlapping_labels():
    positions = np.arange(1200)
    folds = m.LongTermInvestmentBot._purged_folds(positions, 63)
    assert len(folds) == 3
    previous_end = -1
    for train, validation in folds:
        assert (positions[train] + 63 + 5 < positions[validation[0]]).all()
        assert validation[0] > previous_end
        previous_end = validation[-1]


def test_purge_respects_missing_feature_rows():
    positions = np.arange(2000)[::2]
    for train, validation in m.LongTermInvestmentBot._purged_folds(positions, 63):
        assert positions[train[-1]] + 68 < positions[validation[0]]


def test_auc_ties_are_neutral():
    assert m.LongTermInvestmentBot._auc(np.array([1, 0, 1, 0]), np.full(4, .5)) == .5


def test_validation_never_trains_on_future_observations(monkeypatch):
    bot = configured_bot()
    fits = []
    original = bot._fit_logistic
    def fit(x, y):
        fits.append(len(x))
        return original(x, y)
    monkeypatch.setattr(bot, "_fit_logistic", fit)
    bot._long_horizon_prediction(daily_frame(days=1400, noise=2))
    assert len(fits) >= 3
    assert fits[0] < fits[1] < fits[2]


@pytest.mark.parametrize("status", ["new", "accepted", "partially_filled", "canceled", "expired", "rejected"])
def test_non_filled_order_never_completes_plan(status):
    bot = configured_bot()
    bot.trading_client.get_order_by_client_id.return_value = NS(id="o1", status=status, filled_qty="1", filled_avg_price="100")
    assert not bot.execute_plan(plan())
    assert not bot.state["completed_plan_ids"]
    bot.trading_client.submit_order.assert_not_called()


def test_submission_is_persisted_before_network_and_not_repeated():
    bot = configured_bot()
    bot.trading_client.get_order_by_client_id.side_effect = missing_order()
    def timeout(**kwargs):
        assert next(iter(bot.state["order_journal"].values()))["attempted"]
        raise TimeoutError()
    bot.trading_client.submit_order.side_effect = timeout
    assert not bot.execute_plan(plan())
    assert not bot.execute_plan(plan())
    assert bot.trading_client.submit_order.call_count == 1


def test_network_lookup_failure_does_not_send_order():
    bot = configured_bot()
    bot.trading_client.get_order_by_client_id.side_effect = ConnectionError()
    assert not bot.execute_plan(plan())
    bot.trading_client.submit_order.assert_not_called()


def test_sells_must_fill_before_buys():
    bot = configured_bot()
    bot.state["managed_symbols"] = ["AAPL"]
    bot.trading_client.get_all_positions.return_value = [NS(symbol="AAPL", market_value="400", qty="4", current_price="100")]
    bot.trading_client.get_order_by_client_id.return_value = NS(id="o1", status="partially_filled", filled_qty="1", filled_avg_price="100")
    assert not bot.execute_plan(plan())
    assert bot.trading_client.get_order_by_client_id.call_count == 1


def test_manual_position_on_target_ticker_blocks_trading():
    bot = configured_bot()
    bot.trading_client.get_all_positions.return_value = [NS(symbol="VTI", market_value="100")]
    with pytest.raises(RuntimeError, match="manuali"):
        bot.execute_plan(plan())
    bot.trading_client.submit_order.assert_not_called()


def test_filled_order_requires_positions_to_reconcile():
    bot = configured_bot()
    bot.trading_client.get_order_by_client_id.return_value = NS(id="o1", status="filled", filled_qty="3.5", filled_avg_price="100")
    assert not bot.execute_plan(plan())
    assert not bot.state["completed_plan_ids"]


def test_pending_plan_recovered_before_daily_gate():
    bot = configured_bot()
    bot.state["pending_plan"] = m.asdict(plan())
    bot.state["last_daily_evaluation_date"] = "2026-11-06"
    bot._trading_window = MagicMock(return_value=(True, "ok"))
    bot.execute_plan = MagicMock(return_value=False)
    bot._record_decision = MagicMock()
    bot.run_once()
    bot.execute_plan.assert_called_once()


def test_restart_reuses_exact_original_notional_without_rebuy():
    bot = configured_bot()
    bot.trading_client.get_order_by_client_id.return_value = NS(id="o1", status="new", filled_qty="0", filled_avg_price=None)
    assert not bot.execute_plan(plan())
    import json
    restarted = configured_bot()
    restarted.state = json.loads(json.dumps(bot.state))
    restarted.trading_client.get_all_positions.return_value = [NS(symbol="VTI", market_value="350")]
    restarted.trading_client.get_order_by_client_id.return_value = NS(id="o1", status="filled", filled_qty="3.5", filled_avg_price="100")
    # Existing order was seen before the restart; mark intent as attempted as real placement would.
    next(iter(restarted.state["order_journal"].values()))["attempted"] = True
    assert restarted.execute_plan(plan())
    restarted.trading_client.submit_order.assert_not_called()


def test_rag_disabled_abstains_without_network(tmp_path, monkeypatch):
    monkeypatch.setenv("RESEARCH_ENABLED", "false")
    monkeypatch.setattr(rag, "get_json", MagicMock(side_effect=AssertionError("network")))
    assert rag.ResearchGate(tmp_path).evaluate("AAPL")["decision"] == "abstain"


@pytest.mark.parametrize("answer", [
    {"decision": "allow", "reason": "ok", "citations": []},
    {"decision": "allow", "reason": "ok", "citations": ["invented"]},
    {"decision": "buy", "reason": "ok", "citations": ["known"]},
])
def test_rag_rejects_uncited_or_unknown_decisions(answer):
    with pytest.raises(ValueError):
        rag.ResearchGate.validate(answer, [{"id": "known"}])


def test_rag_retrieval_rejects_future_stale_and_wrong_ticker(tmp_path, monkeypatch):
    now = datetime(2026, 11, 6, tzinfo=timezone.utc)
    article = {"created_at": "2026-11-05T00:00:00Z", "headline": "Revenue guidance earnings " * 8,
               "url": "https://example.com/report", "symbols": ["AAPL"]}
    articles = [article, {**article, "created_at": "2026-11-07T00:00:00Z"},
                {**article, "created_at": "2020-01-01T00:00:00Z"}, {**article, "symbols": ["MSFT"]},
                {**article, "updated_at": "2026-11-07T00:00:00Z"}]
    monkeypatch.setattr(rag, "get_json", lambda *a, **k: {"news": articles})
    docs = rag.ResearchGate(tmp_path).retrieve("AAPL", now)
    assert len(docs) == 1


def test_rag_structured_review_and_cache(tmp_path, monkeypatch):
    import json
    gate = rag.ResearchGate(tmp_path)
    monkeypatch.setenv("RESEARCH_ENABLED", "true")
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    monkeypatch.setenv("OPENAI_RESEARCH_MODEL", "test-model")
    docs = [{"id": "one", "url": "https://example.com/1"}, {"id": "two", "url": "https://example.com/2"}]
    monkeypatch.setattr(gate, "retrieve", lambda *a: docs)
    api = MagicMock(return_value={"status": "completed", "output": [{"content": [{"type": "output_text", "text": json.dumps({"decision": "allow", "reason": "Evidence reviewed", "citations": ["one", "two"]})}]}]})
    monkeypatch.setattr(rag, "get_json", api)
    assert gate.evaluate("AAPL")["decision"] == "allow"
    assert gate.evaluate("AAPL")["decision"] == "allow"
    assert api.call_count == 1
    assert api.call_args.args[2]["store"] is False
    assert api.call_args.args[2]["text"]["format"]["strict"] is True


def test_rag_budget_blocks_calls_and_provider_errors_abstain(tmp_path, monkeypatch):
    import json
    gate = rag.ResearchGate(tmp_path)
    monkeypatch.setenv("RESEARCH_ENABLED", "true")
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    monkeypatch.setenv("OPENAI_RESEARCH_MODEL", "test-model")
    monkeypatch.setenv("RESEARCH_MAX_CALLS_PER_DAY", "1")
    monkeypatch.setattr(gate, "retrieve", lambda *a: [{"id": "one"}, {"id": "two"}])
    api = MagicMock(side_effect=TimeoutError())
    monkeypatch.setattr(rag, "get_json", api)
    assert gate.evaluate("AAPL")["decision"] == "abstain"
    assert gate.evaluate("MSFT")["decision"] == "abstain"
    assert api.call_count == 1
    assert json.loads((tmp_path / "budget.json").read_text())["calls"] == 1


def test_corrupt_state_blocks_startup(tmp_path, monkeypatch):
    state_file = tmp_path / "state.json"
    state_file.write_text("invalid json")
    monkeypatch.setattr(m, "STATE_FILE", state_file)
    with pytest.raises(RuntimeError, match="State illeggibile"):
        configured_bot()._load_state()


def test_rag_abstention_vetoes_new_buy_in_bot():
    from test_long_term_strategy import candidate
    bot = configured_bot()
    bot._trading_window = MagicMock(return_value=(True, "ok"))
    bot.analyze = MagicMock(return_value=({"SPY": candidate("SPY", 90)}, "RISK_ON", "test"))
    bot.build_targets = MagicMock(return_value={"VTI": .35})
    bot.research = MagicMock()
    bot.research.evaluate.return_value = {"decision": "abstain", "reason": "no news"}
    bot.execute_plan = MagicMock(return_value=True)
    bot._record_decision = MagicMock()
    bot.run_once()
    assert bot.execute_plan.call_args.args[0].targets == {}


def test_covariance_risk_limit_accounts_for_correlated_assets(monkeypatch):
    import pandas as pd
    from test_long_term_strategy import candidate
    bot = configured_bot()
    values = {"VTI": candidate("VTI", 90, .10), "V": candidate("V", 85, .10)}
    bot.current_satellite_universe = ["V"]
    # Actual recent returns are much more volatile than candidate estimates.
    returns = pd.Series(np.tile([-.05, .05], 126))
    bot.daily_returns = {"VTI": returns, "V": returns}
    targets = bot.build_targets(values, "RISK_ON")
    covariance = pd.DataFrame(bot.daily_returns).cov().to_numpy() * 252
    w = np.array([targets[s] for s in bot.daily_returns])
    assert np.sqrt(w @ covariance @ w) <= .150001
