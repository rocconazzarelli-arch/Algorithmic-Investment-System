"""Checks that the lessons compute what the bot computes.

The app rewrites the strategy in JavaScript. Here the same invented market goes through the real
``investment_bot`` functions, and every number must match. No network, no account, no keys.
"""
import json
import math
import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile
from pathlib import Path

for name in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS"):
    os.environ.setdefault(name, "1")  # tiny matrices: more threads only get in each other's way

import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
import pytest  # noqa: E402

HERE = Path(__file__).resolve().parent
os.environ.setdefault("BOT_DATA_DIR", tempfile.mkdtemp(prefix="academy-test-"))
sys.path.insert(0, str(HERE.parent))

import investment_bot as m  # noqa: E402

pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")


@pytest.fixture(scope="module")
def academy():
    return json.loads(subprocess.run(["node", str(HERE / "tools" / "dump.mjs")], check=True, capture_output=True, text=True).stdout)


@pytest.fixture(scope="module")
def original(academy):
    """The real bot, on the invented prices."""
    saved = {k: getattr(m, k) for k in ("CORE_UNIVERSE", "SATELLITE_UNIVERSE", "DEFENSIVE_UNIVERSE")}
    groups = dict(m.GROUPS)
    m.CORE_UNIVERSE, m.DEFENSIVE_UNIVERSE = academy["universe"]["core"], academy["universe"]["defensive"]
    m.SATELLITE_UNIVERSE = [s for s in academy["primary"] if s.startswith("SAT")]
    m.GROUPS.clear()
    for symbol, group in academy["groups"].items():
        if group != "other":
            m.GROUPS.setdefault(group, set()).add(symbol)
    bot = m.LongTermInvestmentBot.__new__(m.LongTermInvestmentBot)
    bot.current_satellite_universe = academy["universe"]["satellites"]
    bot.daily_returns, candidates, frames = {}, {}, {}
    for symbol, f in academy["frames"].items():
        frame = pd.DataFrame(f, index=pd.bdate_range("2020-01-02", periods=len(f["close"]), tz="UTC"))
        frames[symbol] = frame
        bot.daily_returns[symbol] = frame["close"].pct_change().tail(252)
        c = bot._candidate(symbol, frame)
        if c is not None:
            candidates[symbol] = c
    bot._score_candidates(candidates)
    targets = bot.build_targets(candidates, academy["regime"])
    yield bot, candidates, frames, targets
    for k, v in saved.items():
        setattr(m, k, v)
    m.GROUPS.clear()
    m.GROUPS.update(groups)


def test_candidates_scores_and_predictions_match(academy, original):
    _, candidates, _, _ = original
    assert [c["symbol"] for c in academy["candidates"]] == list(candidates) or {c["symbol"] for c in academy["candidates"]} == set(candidates)
    for mine in academy["candidates"]:
        theirs = candidates[mine["symbol"]]
        for a, b in [("close", "close"), ("ret63", "ret_63"), ("ret126", "ret_126"), ("retSkip", "ret_252_skip"), ("vol", "volatility"),
                     ("drawdown", "drawdown"), ("sma50", "sma_50"), ("sma200", "sma_200"), ("dollarVolume", "dollar_volume"), ("score", "score")]:
            assert mine[a] == pytest.approx(getattr(theirs, b), rel=1e-7, abs=1e-9), (mine["symbol"], a)
        assert (mine["trendOk"], mine["eligible"]) == (theirs.trend_ok, theirs.eligible)
        p, q = mine["prediction"], theirs.prediction
        assert p["valid"] == q.valid
        for a, b in [("probability", q.probability), ("auc", q.auc), ("brier", q.brier), ("baseline", q.baseline_brier)]:
            assert (p[a] is None and math.isnan(b)) or p[a] == pytest.approx(b, rel=1e-6, abs=1e-9), (mine["symbol"], a)


def test_features_match(academy, original):
    bot, _, frames, _ = original
    np.testing.assert_allclose(academy["features"], bot._feature_frame(frames["SAT-A"]).tail(3).to_numpy(), rtol=1e-7)


def test_regime_and_target_weights_match(academy, original):
    _, candidates, _, targets = original
    primary = [candidates[s] for s in academy["primary"]]
    breadth = sum(c.trend_ok for c in primary) / len(primary)
    assert academy["breadth"] == pytest.approx(breadth)
    assert academy["regime"] == ("RISK_ON" if candidates["CORE-B"].trend_ok and breadth >= 0.4 else "RISK_OFF")
    assert academy["targets"] == pytest.approx(targets, rel=1e-7)


def test_folds_match(academy):
    folds = m.LongTermInvestmentBot._purged_folds(np.arange(1200), 63)
    assert academy["folds"] == [[len(t), int(v[0]), int(v[-1]) + 1] for t, v in folds]


def test_bm25_matches_sqlite(academy):
    db = sqlite3.connect(":memory:")
    db.execute("CREATE VIRTUAL TABLE documents USING fts5(id UNINDEXED, text)")
    scores = dict(academy["news"]["scores"])
    for d in academy["news"]["documents"]:
        if d["id"] in scores:
            db.execute("INSERT INTO documents VALUES (?, ?)", (d["id"], d["text"]))
    query = "earnings OR revenue OR guidance OR debt OR liquidity OR lawsuit OR bankruptcy OR dividend OR risk"
    theirs = {i: -s for i, s in db.execute("SELECT id, bm25(documents) FROM documents WHERE documents MATCH ?", (query,))}
    assert theirs == pytest.approx({i: s for i, s in scores.items() if s > 0}, rel=1e-6)


def test_the_case_to_follow_ends_like_the_bot(academy, original):
    """The chapter that follows one stock must reach the same scores and weights as the whole plan."""
    _, candidates, _, targets = original
    for symbol, mine in academy["journeys"].items():
        assert mine["weight"] == pytest.approx(targets.get(symbol, 0), rel=1e-7), symbol
        assert (mine["stop"] == 8) == (symbol in targets), symbol
        if candidates[symbol].eligible:
            assert mine["score"] == pytest.approx(candidates[symbol].score, rel=1e-7), symbol
        else:
            assert mine["score"] is None and mine["stop"] == 1


def test_reviewer_rules_match(academy):
    """The lessons apply the same checks to an LLM answer as research_rag.ResearchGate."""
    from research_rag import ResearchGate
    docs = academy["news"]["documents"]
    for decision, citations, accepted in academy["reviews"]:
        try:
            ok = ResearchGate.validate({"decision": decision, "reason": "x", "citations": citations}, docs)["decision"] == decision
        except ValueError:
            ok = False
        assert ok == accepted, (decision, citations)


def test_sha256_matches(academy):
    import hashlib
    assert academy["sha"] == hashlib.sha256(b"Stock Bot").hexdigest()
