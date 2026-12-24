"""LongTermInvestmentBot v6.1 — investimento sistematico LIVE di lungo periodo.

Usa esclusivamente barre giornaliere completate, momentum relativo, trend
assoluto, volatilita' e un modello logistico walk-forward a 63 sedute. Il
portafoglio viene ribilanciato mensilmente e riduce il rischio quando il regime
si deteriora. Non fa intraday e nessuna logica garantisce rendimenti futuri.
"""

from __future__ import annotations

import csv
import fcntl
import hashlib
import http.client
import json
import logging
import logging.handlers
import math
import os
import re
import signal
import sys
import time
import urllib.parse
from dataclasses import asdict, dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterable
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd
from dotenv import load_dotenv

load_dotenv()

from alpaca.common.enums import Sort
from alpaca.common.exceptions import APIError
from research_rag import ResearchGate
from alpaca.data.enums import Adjustment, DataFeed
from alpaca.data.enums import MostActivesBy
from alpaca.data.historical.screener import ScreenerClient
from alpaca.data.historical.stock import StockHistoricalDataClient
from alpaca.data.requests import MostActivesRequest, StockBarsRequest
from alpaca.data.timeframe import TimeFrame
from alpaca.trading.client import TradingClient
from alpaca.trading.enums import AssetClass, AssetStatus, OrderSide, QueryOrderStatus, TimeInForce
from alpaca.trading.requests import GetAssetsRequest, GetOrdersRequest, MarketOrderRequest


BOT_DISPLAY_NAME = "LONGTERM BOT"
BOT_VERSION = "v6.2-purged-validation-reconciled-orders-rag"
NEW_YORK = ZoneInfo("America/New_York")


def _require_live_configuration() -> tuple[str, str]:
    if os.getenv("ALPACA_PAPER", "").strip().lower() != "false":
        raise RuntimeError("Bot LIVE-only: ALPACA_PAPER deve essere esplicitamente false.")
    if os.getenv("ENABLE_LIVE_TRADING", "").strip().lower() != "true":
        raise RuntimeError("Bot LIVE-only: ENABLE_LIVE_TRADING deve essere esplicitamente true.")
    key = os.getenv("ALPACA_LIVE_API_KEY", "").strip()
    secret = os.getenv("ALPACA_LIVE_API_SECRET", "").strip()
    if not key or not secret:
        raise RuntimeError("Mancano ALPACA_LIVE_API_KEY / ALPACA_LIVE_API_SECRET.")
    if key.upper().startswith("PK"):
        raise RuntimeError("La chiave sembra PAPER; sono accettate solo credenziali LIVE.")
    return key, secret


def _symbols_env(name: str, default: str) -> list[str]:
    values: list[str] = []
    for raw in os.getenv(name, default).split(","):
        symbol = raw.strip().upper()
        if symbol and symbol not in values:
            values.append(symbol)
    return values


CORE_UNIVERSE = _symbols_env("LONG_TERM_CORE_UNIVERSE", "VTI,SPY,QQQ,VEA,VWO,IWM")
SATELLITE_UNIVERSE = _symbols_env(
    "LONG_TERM_SATELLITE_UNIVERSE",
    "AAPL,MSFT,GOOGL,AMZN,META,NVDA,AVGO,V,COST,ASML,NEE",
)
DEFENSIVE_UNIVERSE = _symbols_env("LONG_TERM_DEFENSIVE_UNIVERSE", "SGOV,IEF,TLT,GLD")
BENCHMARK = os.getenv("LONG_TERM_BENCHMARK", "SPY").strip().upper() or "SPY"
BASE_SYMBOLS = list(dict.fromkeys(CORE_UNIVERSE + DEFENSIVE_UNIVERSE + [BENCHMARK]))

GROUPS: dict[str, set[str]] = {
    "broad_us": {"VTI", "SPY", "VOO", "IWM", "DIA"},
    "international": {"VEA", "VWO", "EFA", "EEM"},
    "technology": {"QQQ", "AAPL", "MSFT", "GOOGL", "AMZN", "META", "NVDA", "AVGO", "ASML"},
    "defensive_bonds": {"SGOV", "IEF", "TLT", "BND", "AGG"},
    "real_assets": {"GLD", "IAU"},
}

P: dict[str, Any] = {
    "history_calendar_days": int(os.getenv("LONG_TERM_HISTORY_DAYS", "3000")),
    "minimum_daily_bars": 550,
    "sma_fast": 50,
    "sma_slow": 200,
    "volatility_window": 63,
    "drawdown_window": 252,
    "minimum_average_dollar_volume": 5_000_000.0,
    "maximum_annualized_volatility": 0.65,
    "maximum_drawdown": -0.45,
    "maximum_positions": 4,
    "maximum_group_positions": 2,
    "maximum_position_weight": 0.35,
    "risk_on_invested_fraction": 0.90,
    "risk_off_invested_fraction": 0.80,
    "cash_reserve_fraction": 0.10,
    "target_portfolio_volatility": 0.15,
    "rebalance_drift_fraction": 0.04,
    "minimum_order_notional": 1.00,
    "minimum_target_weight": 0.05,
    "open_delay_minutes": 30,
    "close_buffer_minutes": 60,
    "weakness_confirmation_days": 3,
    "ml_forward_days": 63,
    "ml_minimum_rows": 500,
    "ml_validation_fraction": 0.20,
    "ml_minimum_auc": 0.52,
    "ml_minimum_brier_gain": 0.0,
    "discovery_top_per_metric": int(os.getenv("LONG_TERM_DISCOVERY_TOP", "100")),
    "discovery_max_symbols": int(os.getenv("LONG_TERM_DISCOVERY_MAX_SYMBOLS", "40")),
    "discovery_stale_days": int(os.getenv("LONG_TERM_DISCOVERY_STALE_DAYS", "30")),
    "minimum_share_price": float(os.getenv("LONG_TERM_MIN_SHARE_PRICE", "10")),
    "loop_seconds": int(os.getenv("LONG_TERM_LOOP_SECONDS", "300")),
}

DATA_DIR = Path(os.getenv("BOT_DATA_DIR", "bot_data_live"))
STATE_FILE = DATA_DIR / "long_term_state.json"
LOG_FILE = DATA_DIR / "long_term_bot.log"
DECISION_FILE = DATA_DIR / "long_term_decisions.csv"
PUSHOVER_TOKEN = os.getenv("PUSHOVER_TOKEN", "")
PUSHOVER_USER = os.getenv("PUSHOVER_USER", "")
PUSHOVER_DEVICE = os.getenv("PUSHOVER_DEVICE", "").strip()
PUSHOVER_TIMEOUT = float(os.getenv("PUSHOVER_TIMEOUT_SEC", "12"))
DATA_FEED_NAME = os.getenv("ALPACA_DATA_FEED", "iex").strip().lower() or "iex"

DATA_DIR.mkdir(parents=True, exist_ok=True)
logger = logging.getLogger("long_term_bot")
logger.setLevel(logging.INFO)
logger.propagate = False
if not logger.handlers:
    formatter = logging.Formatter("%(asctime)s | %(levelname)-8s | %(message)s")
    console = logging.StreamHandler(sys.stdout)
    console.setFormatter(formatter)
    logger.addHandler(console)
    rotating = logging.handlers.RotatingFileHandler(LOG_FILE, maxBytes=5_000_000, backupCount=5)
    rotating.setFormatter(formatter)
    logger.addHandler(rotating)


def pushover_send(message: str, title: str, sound: str = "pushover") -> bool:
    if not PUSHOVER_TOKEN or not PUSHOVER_USER:
        logger.info("Pushover non configurato | %s", title)
        return False
    payload = {
        "token": PUSHOVER_TOKEN,
        "user": PUSHOVER_USER,
        "title": title,
        "message": message,
        "sound": sound,
    }
    if PUSHOVER_DEVICE:
        payload["device"] = PUSHOVER_DEVICE
    try:
        conn = http.client.HTTPSConnection("api.pushover.net", 443, timeout=PUSHOVER_TIMEOUT)
        conn.request(
            "POST",
            "/1/messages.json",
            urllib.parse.urlencode(payload),
            {"Content-type": "application/x-www-form-urlencoded"},
        )
        response = conn.getresponse()
        body = response.read().decode("utf-8", "replace")
        conn.close()
        if response.status == 200:
            logger.info("Pushover OK | title=%s", title)
            return True
        logger.warning("Pushover HTTP %s | %s", response.status, body[:300])
    except Exception as exc:
        logger.warning("Pushover non inviato: %s", exc)
    return False


@dataclass
class Prediction:
    probability: float = 0.5
    valid: bool = False
    auc: float = float("nan")
    brier: float = float("nan")
    baseline_brier: float = float("nan")
    samples: int = 0


@dataclass
class Candidate:
    symbol: str
    close: float
    ret_63: float
    ret_126: float
    ret_252_skip: float
    volatility: float
    drawdown: float
    sma_50: float
    sma_200: float
    dollar_volume: float
    trend_ok: bool
    eligible: bool
    prediction: Prediction
    score: float = 0.0
    group: str = "other"


@dataclass
class RebalancePlan:
    plan_id: str
    created_at: str
    regime: str
    reason: str
    targets: dict[str, float]
    ranking: list[dict[str, Any]]


class LongTermInvestmentBot:
    """Allocatore LIVE mensile con controllo giornaliero di regime e debolezza."""

    def __init__(self) -> None:
        key, secret = _require_live_configuration()
        self.paper = False
        self.trading_client = TradingClient(key, secret, paper=False)
        self.data_client = StockHistoricalDataClient(key, secret)
        self.screener_client = ScreenerClient(key, secret)
        self.feed = self._feed()
        self.state = self._load_state()
        self.research = ResearchGate(DATA_DIR / "research")
        self.daily_returns = {}
        self.current_satellite_universe = list(SATELLITE_UNIVERSE)
        self.running = True
        logger.info(
            "%s %s | LIVE-ONLY | daily bars | dynamic discovery | rebalance=monthly",
            BOT_DISPLAY_NAME, BOT_VERSION,
        )

    @staticmethod
    def now_utc() -> datetime:
        return datetime.now(timezone.utc)

    @staticmethod
    def _feed() -> DataFeed:
        if DATA_FEED_NAME == "sip" and os.getenv("ALPACA_ALLOW_SIP", "false").lower() == "true":
            return DataFeed.SIP
        if DATA_FEED_NAME not in {"", "iex", "sip"}:
            logger.warning("Feed %s non supportato: uso IEX.", DATA_FEED_NAME)
        return DataFeed.IEX

    @staticmethod
    def _default_state() -> dict[str, Any]:
        return {
            "schema_version": 1,
            "strategy_version": BOT_VERSION,
            "last_daily_evaluation_date": "",
            "last_rebalance_month": "",
            "last_rebalance_at": "",
            "last_regime": "UNKNOWN",
            "last_regime_reason": "",
            "last_startup_notice_date": "",
            "managed_symbols": [],
            "weakness_counts": {},
            "dynamic_watchlist": {},
            "last_discovery_date": "",
            "pending_plan": None,
            "order_journal": {},
            "plan_execution": None,
            "completed_plan_ids": [],
            "last_error_notice_at": "",
        }

    def _load_state(self) -> dict[str, Any]:
        state = self._default_state()
        if not STATE_FILE.exists():
            # Migrazione prudente: importa soltanto i simboli che il precedente
            # bot aveva esplicitamente registrato come propri. Non adotta tutte
            # le posizioni del conto, che potrebbero essere manuali.
            legacy_file = DATA_DIR / "state.json"
            if legacy_file.exists():
                try:
                    legacy = json.loads(legacy_file.read_text(encoding="utf-8"))
                    symbols: set[str] = set()
                    for key in ("positions", "managed_positions", "position_meta"):
                        value = legacy.get(key, {}) if isinstance(legacy, dict) else {}
                        if isinstance(value, dict):
                            symbols.update(str(symbol).upper() for symbol in value)
                        elif isinstance(value, list):
                            symbols.update(
                                str(item.get("symbol", "")).upper()
                                for item in value if isinstance(item, dict) and item.get("symbol")
                            )
                    state["managed_symbols"] = sorted(symbol for symbol in symbols if symbol)
                    if symbols:
                        logger.info("Migrazione state intraday: %s", ", ".join(sorted(symbols)))
                except Exception as exc:
                    logger.warning("State intraday non importato: %s", exc)
            return state
        try:
            raw = json.loads(STATE_FILE.read_text(encoding="utf-8"))
            if not isinstance(raw, dict):
                raise ValueError("state non valido")
            state.update({key: raw[key] for key in state if key in raw})
        except Exception as exc:
            raise RuntimeError("State illeggibile: avvio bloccato per non perdere ordini o proprieta delle posizioni") from exc
        return state

    def _save_state(self) -> None:
        self.state["strategy_version"] = BOT_VERSION
        tmp = STATE_FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.state, indent=2, sort_keys=True), encoding="utf-8")
        tmp.replace(STATE_FILE)

    @staticmethod
    def _group(symbol: str) -> str:
        for name, members in GROUPS.items():
            if symbol in members:
                return name
        return "other"

    @staticmethod
    def _float(value: Any, default: float = 0.0) -> float:
        try:
            number = float(value)
            return number if math.isfinite(number) else default
        except (TypeError, ValueError):
            return default

    def _daily_bars(self, symbol: str) -> pd.DataFrame | None:
        end = self.now_utc()
        request = StockBarsRequest(
            symbol_or_symbols=symbol,
            timeframe=TimeFrame.Day,
            start=end - timedelta(days=int(P["history_calendar_days"])),
            end=end,
            feed=self.feed,
            adjustment=Adjustment.ALL,
            sort=Sort.ASC,
            limit=10_000,
        )
        try:
            frame = self.data_client.get_stock_bars(request).df.copy()
        except Exception as exc:
            logger.warning("%s: dati giornalieri non disponibili: %s", symbol, exc)
            return None
        if frame.empty:
            return None
        if isinstance(frame.index, pd.MultiIndex):
            try:
                frame = frame.xs(symbol, level=0)
            except Exception:
                frame = frame.reset_index()
                frame = frame[frame["symbol"] == symbol].set_index("timestamp")
        elif "timestamp" in frame.columns:
            frame = frame.set_index("timestamp")
        frame.index = pd.to_datetime(frame.index, utc=True)
        frame = frame.sort_index()
        today_ny = self.now_utc().astimezone(NEW_YORK).date()
        completed = pd.Index([stamp.tz_convert(NEW_YORK).date() < today_ny for stamp in frame.index])
        frame = frame[completed]
        needed = ["open", "high", "low", "close", "volume"]
        if not set(needed).issubset(frame.columns):
            return None
        return frame[needed].replace([np.inf, -np.inf], np.nan).dropna()

    @staticmethod
    def _asset_is_discovery_candidate(asset: Any) -> bool:
        """Exclude non-tradable, non-fractional and structurally risky products."""
        if not bool(
            getattr(asset, "tradable", False)
            and getattr(asset, "fractionable", False)
            and getattr(asset, "marginable", False)
        ):
            return False
        symbol = str(getattr(asset, "symbol", "")).upper().strip()
        if not re.fullmatch(r"[A-Z]{1,5}", symbol):
            return False
        exchange = str(getattr(asset, "exchange", "")).upper().split(".")[-1]
        if exchange not in {"NASDAQ", "NYSE", "AMEX", "ARCA", "BATS", "NYSEARCA"}:
            return False
        attributes = {str(item).lower() for item in (getattr(asset, "attributes", None) or [])}
        if any("ptp_" in item or item.endswith("ipo") for item in attributes):
            return False
        name = str(getattr(asset, "name", "")).upper()
        excluded = (
            " ETF", " FUND", " TRUST", " ETN", " WARRANT", " RIGHTS", " UNIT",
            " PREFERRED", " 2X", " 3X", " BULL", " BEAR", " ULTRA", " INVERSE",
            " LEVERAGED", " SHORT ",
        )
        return not any(token in f" {name} " for token in excluded)

    def _refresh_dynamic_watchlist(self) -> list[str]:
        """Build a stable rotating stock pool from Alpaca's two activity rankings."""
        today = self.now_utc().astimezone(NEW_YORK).date()
        registry = dict(self.state.get("dynamic_watchlist") or {})
        if self.state.get("last_discovery_date") == today.isoformat() and registry:
            selected = sorted(
                registry,
                key=lambda symbol: (
                    float(registry[symbol].get("activity_score", 0)),
                    int(registry[symbol].get("appearance_days", 0)),
                    str(registry[symbol].get("last_seen", "")),
                ),
                reverse=True,
            )[: int(P["discovery_max_symbols"])]
            return selected

        top = min(max(int(P["discovery_top_per_metric"]), 10), 100)
        activity: dict[str, dict[str, Any]] = {}
        try:
            for metric in (MostActivesBy.VOLUME, MostActivesBy.TRADES):
                result = self.screener_client.get_most_actives(MostActivesRequest(top=top, by=metric))
                for rank, item in enumerate(result.most_actives, start=1):
                    symbol = str(item.symbol).upper()
                    entry = activity.setdefault(symbol, {"volume_rank": None, "trades_rank": None})
                    entry["volume_rank" if metric == MostActivesBy.VOLUME else "trades_rank"] = rank
            assets = self.trading_client.get_all_assets(
                filter=GetAssetsRequest(status=AssetStatus.ACTIVE, asset_class=AssetClass.US_EQUITY)
            )
            asset_map = {str(asset.symbol).upper(): asset for asset in assets}
            for symbol, ranks in activity.items():
                asset = asset_map.get(symbol)
                if asset is None or not self._asset_is_discovery_candidate(asset):
                    continue
                score = sum(
                    top + 1 - int(rank)
                    for rank in (ranks.get("volume_rank"), ranks.get("trades_rank"))
                    if rank is not None
                )
                previous = dict(registry.get(symbol) or {})
                if previous.get("last_seen") != today.isoformat():
                    previous["appearance_days"] = int(previous.get("appearance_days", 0)) + 1
                previous.update({
                    "last_seen": today.isoformat(),
                    "activity_score": score,
                    "volume_rank": ranks.get("volume_rank"),
                    "trades_rank": ranks.get("trades_rank"),
                    "name": str(getattr(asset, "name", ""))[:120],
                    "exchange": str(getattr(asset, "exchange", "")).split(".")[-1],
                })
                registry[symbol] = previous
        except Exception as exc:
            logger.warning("Discovery Alpaca non disponibile, mantengo watchlist precedente: %s", exc)

        stale_before = today - timedelta(days=int(P["discovery_stale_days"]))
        managed = set(self.state.get("managed_symbols") or [])
        registry = {
            symbol: metadata
            for symbol, metadata in registry.items()
            if symbol in managed
            or symbol in SATELLITE_UNIVERSE
            or str(metadata.get("last_seen", "")) >= stale_before.isoformat()
        }
        selected = sorted(
            registry,
            key=lambda symbol: (
                float(registry[symbol].get("activity_score", 0)),
                int(registry[symbol].get("appearance_days", 0)),
                str(registry[symbol].get("last_seen", "")),
            ),
            reverse=True,
        )[: int(P["discovery_max_symbols"])]
        self.state["dynamic_watchlist"] = registry
        self.state["last_discovery_date"] = today.isoformat()
        self._save_state()
        logger.info(
            "Discovery dinamica: %d titoli attivi validi, monitorati=%d | %s",
            len(registry), len(selected), ", ".join(selected[:15]),
        )
        return selected

    @staticmethod
    def _feature_frame(frame: pd.DataFrame) -> pd.DataFrame:
        close = frame["close"].astype(float)
        volume = frame["volume"].astype(float)
        returns = close.pct_change()
        out = pd.DataFrame(index=frame.index)
        out["ret_21"] = close.pct_change(21)
        out["ret_63"] = close.pct_change(63)
        out["ret_126"] = close.pct_change(126)
        out["ret_252_skip"] = close.shift(21) / close.shift(252) - 1.0
        out["dist_sma_50"] = close / close.rolling(50).mean() - 1.0
        out["dist_sma_200"] = close / close.rolling(200).mean() - 1.0
        out["vol_21"] = returns.rolling(21).std() * math.sqrt(252)
        out["vol_63"] = returns.rolling(63).std() * math.sqrt(252)
        out["drawdown_252"] = close / close.rolling(252).max() - 1.0
        out["volume_ratio"] = volume / volume.rolling(63).median().replace(0, np.nan)
        return out.replace([np.inf, -np.inf], np.nan)

    @staticmethod
    def _sigmoid(values: np.ndarray) -> np.ndarray:
        return 1.0 / (1.0 + np.exp(-np.clip(values, -30.0, 30.0)))

    @classmethod
    def _fit_logistic(cls, x: np.ndarray, y: np.ndarray) -> np.ndarray:
        x_aug = np.column_stack([np.ones(len(x)), x])
        weights = np.zeros(x_aug.shape[1], dtype=float)
        base = float(np.clip(y.mean(), 0.05, 0.95))
        weights[0] = math.log(base / (1.0 - base))
        for _ in range(500):
            probabilities = cls._sigmoid(x_aug @ weights)
            gradient = (x_aug.T @ (probabilities - y)) / len(y)
            regularization = np.r_[0.0, 0.35 * weights[1:]] / len(y)
            step = 0.12 * (gradient + regularization)
            weights -= step
            if float(np.linalg.norm(step)) < 1e-7:
                break
        return weights

    @staticmethod
    def _auc(y: np.ndarray, probabilities: np.ndarray) -> float:
        positives = int(y.sum())
        negatives = len(y) - positives
        if positives == 0 or negatives == 0:
            return float("nan")
        ranks = pd.Series(probabilities).rank(method="average").to_numpy()
        return float((ranks[y == 1].sum() - positives * (positives + 1) / 2) / (positives * negatives))

    def _long_horizon_prediction(self, frame: pd.DataFrame) -> Prediction:
        features = self._feature_frame(frame)
        horizon = int(P["ml_forward_days"])
        future_return = frame["close"].shift(-horizon) / frame["close"] - 1.0
        labeled = features.copy()
        labeled["target"] = (future_return > 0.02).astype(float)
        labeled = labeled[future_return.notna()].dropna()
        minimum = int(P["ml_minimum_rows"])
        if len(labeled) < minimum or features.iloc[-1].isna().any():
            return Prediction(samples=len(labeled))
        x_all = labeled.drop(columns="target").to_numpy(dtype=float)
        y_all = labeled["target"].to_numpy(dtype=float)
        positions = frame.index.get_indexer(labeled.index)
        folds = self._purged_folds(positions, horizon)
        metrics = []
        for train, validation in folds:
            x_train, x_valid = x_all[train], x_all[validation]
            y_train, y_valid = y_all[train], y_all[validation]
            if len(np.unique(y_train)) < 2 or len(np.unique(y_valid)) < 2:
                continue
            mean, std = x_train.mean(axis=0), x_train.std(axis=0)
            std[std < 1e-9] = 1.0
            weights = self._fit_logistic((x_train - mean) / std, y_train)
            probabilities = self._sigmoid(np.column_stack([np.ones(len(x_valid)), (x_valid - mean) / std]) @ weights)
            base_probability = float(np.clip(y_train.mean(), 0.01, 0.99))
            metrics.append((self._auc(y_valid.astype(int), probabilities),
                            float(np.mean((probabilities - y_valid) ** 2)),
                            float(np.mean((base_probability - y_valid) ** 2))))
        if len(metrics) != 3:
            return Prediction(samples=len(labeled))
        auc, brier, baseline_brier = np.mean(metrics, axis=0).tolist()
        valid = (
            math.isfinite(auc)
            and auc >= float(P["ml_minimum_auc"])
            and baseline_brier - brier >= float(P["ml_minimum_brier_gain"])
            and all(a >= 0.5 and b <= baseline for a, b, baseline in metrics)
        )
        if not valid:
            return Prediction(0.5, False, auc, brier, baseline_brier, len(labeled))
        full_mean, full_std = x_all.mean(axis=0), x_all.std(axis=0)
        full_std[full_std < 1e-9] = 1.0
        full_weights = self._fit_logistic((x_all - full_mean) / full_std, y_all)
        current = features.iloc[-1].to_numpy(dtype=float)
        current_aug = np.r_[1.0, (current - full_mean) / full_std]
        probability = float(self._sigmoid(np.array([current_aug @ full_weights]))[0])
        return Prediction(probability, True, auc, brier, baseline_brier, len(labeled))

    @staticmethod
    def _purged_folds(positions: np.ndarray, horizon: int) -> list[tuple[np.ndarray, np.ndarray]]:
        """Expanding training; purge labels crossing validation, plus 5-session gap.

        Each validation window is untouched by its own model/scaler. Overlapping
        validation labels remain dependent: metrics are not confidence intervals.
        """
        width = max(80, len(positions) // 6)
        start = len(positions) - 3 * width
        folds = []
        for begin in range(start, len(positions), width):
            if begin < 0:
                return []
            train = np.flatnonzero(positions + horizon + 5 < positions[begin])
            validation = np.arange(begin, min(begin + width, len(positions)))
            if len(train) < 250 or len(validation) < 80:
                return []
            folds.append((train, validation))
        return folds

    def _candidate(self, symbol: str, frame: pd.DataFrame) -> Candidate | None:
        if len(frame) < int(P["minimum_daily_bars"]):
            logger.info("%s: storico insufficiente (%d barre).", symbol, len(frame))
            return None
        close = frame["close"].astype(float)
        returns = close.pct_change()
        sma_50 = float(close.rolling(50).mean().iloc[-1])
        sma_200 = float(close.rolling(200).mean().iloc[-1])
        last = float(close.iloc[-1])
        ret_63 = float(last / close.iloc[-64] - 1.0)
        ret_126 = float(last / close.iloc[-127] - 1.0)
        ret_252_skip = float(close.iloc[-22] / close.iloc[-253] - 1.0)
        volatility = float(returns.tail(63).std() * math.sqrt(252))
        drawdown = float(last / close.tail(252).max() - 1.0)
        dollar_volume = float((frame["close"] * frame["volume"]).tail(20).mean())
        values = [last, sma_50, sma_200, ret_63, ret_126, ret_252_skip, volatility, drawdown, dollar_volume]
        if not all(math.isfinite(value) for value in values) or last <= 0 or volatility <= 0:
            return None
        trend_ok = last > sma_200 and sma_50 > sma_200 and ret_126 > 0 and ret_252_skip > 0
        eligible = (
            trend_ok
            and last >= float(P["minimum_share_price"])
            and dollar_volume >= float(P["minimum_average_dollar_volume"])
            and volatility <= float(P["maximum_annualized_volatility"])
            and drawdown >= float(P["maximum_drawdown"])
        )
        return Candidate(
            symbol, last, ret_63, ret_126, ret_252_skip, volatility, drawdown,
            sma_50, sma_200, dollar_volume, trend_ok, eligible,
            self._long_horizon_prediction(frame), 0.0, self._group(symbol),
        )

    @staticmethod
    def _percentile(values: pd.Series) -> pd.Series:
        if len(values) <= 1:
            return pd.Series(0.5, index=values.index)
        return values.rank(pct=True, method="average")

    def _score_candidates(self, candidates: dict[str, Candidate]) -> None:
        usable = [candidate for candidate in candidates.values() if candidate.eligible]
        if not usable:
            return
        frame = pd.DataFrame({
            "symbol": [c.symbol for c in usable],
            "m3": [c.ret_63 for c in usable],
            "m6": [c.ret_126 for c in usable],
            "m12": [c.ret_252_skip for c in usable],
            "risk_adjusted": [c.ret_126 / c.volatility for c in usable],
            "drawdown": [c.drawdown for c in usable],
            "ml": [c.prediction.probability if c.prediction.valid else 0.5 for c in usable],
        }).set_index("symbol")
        score = (
            0.20 * self._percentile(frame["m3"])
            + 0.25 * self._percentile(frame["m6"])
            + 0.25 * self._percentile(frame["m12"])
            + 0.15 * self._percentile(frame["risk_adjusted"])
            + 0.05 * self._percentile(frame["drawdown"])
            + 0.10 * self._percentile(frame["ml"])
        ) * 100.0
        for symbol, value in score.items():
            candidates[symbol].score = float(value)

    def analyze(self) -> tuple[dict[str, Candidate], str, str]:
        discovered = self._refresh_dynamic_watchlist()
        managed = list(self.state.get("managed_symbols") or [])
        self.current_satellite_universe = list(dict.fromkeys(SATELLITE_UNIVERSE + discovered + managed))
        symbols = list(dict.fromkeys(BASE_SYMBOLS + self.current_satellite_universe))
        candidates: dict[str, Candidate] = {}
        for symbol in symbols:
            frame = self._daily_bars(symbol)
            if frame is None:
                continue
            if not hasattr(self, "daily_returns"):
                self.daily_returns = {}
            self.daily_returns[symbol] = frame["close"].pct_change().tail(252)
            candidate = self._candidate(symbol, frame)
            if candidate is not None:
                candidates[symbol] = candidate
        self._score_candidates(candidates)
        benchmark = candidates.get(BENCHMARK)
        # Il regime deve rappresentare il mercato stabile, non il bacino degli
        # strumenti piu' attivi del giorno (spesso dominato da eventi speciali).
        primary_symbols = set(CORE_UNIVERSE + SATELLITE_UNIVERSE)
        primary = [c for c in candidates.values() if c.symbol in primary_symbols]
        breadth = sum(1 for c in primary if c.trend_ok) / len(primary) if primary else 0.0
        if benchmark is None:
            return candidates, "RISK_OFF", "benchmark non disponibile"
        risk_on = benchmark.trend_ok and breadth >= 0.40
        reason = (
            f"{BENCHMARK} sopra SMA200, SMA50>SMA200, breadth={breadth:.0%}"
            if risk_on else f"regime difensivo: {BENCHMARK} trend_ok={benchmark.trend_ok}, breadth={breadth:.0%}"
        )
        return candidates, ("RISK_ON" if risk_on else "RISK_OFF"), reason

    def _select(self, candidates: dict[str, Candidate], universe: Iterable[str], count: int) -> list[Candidate]:
        ranked = sorted(
            (candidates[symbol] for symbol in universe if symbol in candidates and candidates[symbol].eligible),
            key=lambda item: item.score,
            reverse=True,
        )
        selected: list[Candidate] = []
        group_counts: dict[str, int] = {}
        for candidate in ranked:
            if group_counts.get(candidate.group, 0) >= int(P["maximum_group_positions"]):
                continue
            selected.append(candidate)
            group_counts[candidate.group] = group_counts.get(candidate.group, 0) + 1
            if len(selected) >= count:
                break
        return selected

    @staticmethod
    def _capped_inverse_vol_weights(selected: list[Candidate], invested_fraction: float) -> dict[str, float]:
        if not selected or invested_fraction <= 0:
            return {}
        inverse = np.array([1.0 / max(candidate.volatility, 0.05) for candidate in selected], dtype=float)
        weights = inverse / inverse.sum() * invested_fraction
        cap = float(P["maximum_position_weight"])
        for _ in range(10):
            over = weights > cap + 1e-10
            if not over.any():
                break
            excess = float((weights[over] - cap).sum())
            weights[over] = cap
            under = ~over
            capacity = np.maximum(cap - weights[under], 0.0)
            if not under.any() or excess <= 1e-12 or capacity.sum() <= 1e-12:
                break
            weights[under] += excess * capacity / capacity.sum()
        return {
            candidate.symbol: float(weight)
            for candidate, weight in zip(selected, weights)
            if weight >= float(P["minimum_target_weight"])
        }

    def build_targets(self, candidates: dict[str, Candidate], regime: str) -> dict[str, float]:
        if regime == "RISK_ON":
            core = self._select(candidates, CORE_UNIVERSE, 1)
            satellite_universe = getattr(self, "current_satellite_universe", SATELLITE_UNIVERSE)
            ranked_satellites = self._select(candidates, satellite_universe, len(satellite_universe))
            selected = list(core)
            group_counts: dict[str, int] = {}
            for item in selected:
                group_counts[item.group] = group_counts.get(item.group, 0) + 1
            for item in ranked_satellites:
                if item.symbol in {existing.symbol for existing in selected}:
                    continue
                if group_counts.get(item.group, 0) >= int(P["maximum_group_positions"]):
                    continue
                selected.append(item)
                group_counts[item.group] = group_counts.get(item.group, 0) + 1
                if len(selected) >= int(P["maximum_positions"]):
                    break
            base_fraction = float(P["risk_on_invested_fraction"])
        else:
            selected = self._select(candidates, DEFENSIVE_UNIVERSE, min(3, int(P["maximum_positions"])))
            base_fraction = float(P["risk_off_invested_fraction"])
        if not selected:
            return {}
        average_volatility = float(np.mean([candidate.volatility for candidate in selected]))
        scale = min(1.0, float(P["target_portfolio_volatility"]) / max(average_volatility, 0.01))
        invested = min(base_fraction * scale, 1.0 - float(P["cash_reserve_fraction"]))
        targets = self._capped_inverse_vol_weights(selected, invested)
        returns = getattr(self, "daily_returns", {})
        if targets and all(symbol in returns for symbol in targets):
            aligned = pd.DataFrame({s: returns[s] for s in targets}).dropna()
            if len(aligned) >= 126:
                w = np.array(list(targets.values()))
                covariance = aligned.cov().to_numpy() * 252
                portfolio_volatility = math.sqrt(max(float(w @ covariance @ w), 0))
                reduction = min(1.0, float(P["target_portfolio_volatility"]) / max(portfolio_volatility, 1e-9))
                targets = {s: w * reduction for s, w in targets.items()}
        return targets

    def _weakness_event(self, candidates: dict[str, Candidate]) -> bool:
        counts = dict(self.state.get("weakness_counts") or {})
        event = False
        for symbol in list(self.state.get("managed_symbols") or []):
            candidate = candidates.get(symbol)
            weak = candidate is None or not candidate.trend_ok
            counts[symbol] = int(counts.get(symbol, 0)) + 1 if weak else 0
            event = event or counts[symbol] >= int(P["weakness_confirmation_days"])
        self.state["weakness_counts"] = counts
        return event

    def _ranking_payload(self, candidates: dict[str, Candidate]) -> list[dict[str, Any]]:
        ranked = sorted(candidates.values(), key=lambda item: item.score, reverse=True)
        return [{
            "symbol": c.symbol,
            "score": round(c.score, 2),
            "eligible": c.eligible,
            "ret_126": round(c.ret_126, 6),
            "ret_252_skip": round(c.ret_252_skip, 6),
            "volatility": round(c.volatility, 6),
            "prediction": round(c.prediction.probability, 6),
            "ml_valid": c.prediction.valid,
            "ml_auc": round(c.prediction.auc, 6) if math.isfinite(c.prediction.auc) else None,
        } for c in ranked]

    def create_plan(self, candidates: dict[str, Candidate], regime: str, reason: str, targets: dict[str, float]) -> RebalancePlan:
        stamp = self.now_utc().replace(microsecond=0).isoformat()
        material = json.dumps({"stamp": stamp, "regime": regime, "targets": targets}, sort_keys=True)
        plan_id = hashlib.sha256(material.encode("utf-8")).hexdigest()[:16]
        return RebalancePlan(plan_id, stamp, regime, reason, targets, self._ranking_payload(candidates))

    def _positions(self) -> dict[str, Any]:
        return {position.symbol: position for position in self.trading_client.get_all_positions()}

    def _open_orders(self) -> list[Any]:
        return list(self.trading_client.get_orders(filter=GetOrdersRequest(status=QueryOrderStatus.OPEN)))

    def _tradable_fractionable(self, symbol: str) -> bool:
        try:
            asset = self.trading_client.get_asset(symbol)
            return bool(getattr(asset, "tradable", False) and getattr(asset, "fractionable", False))
        except Exception as exc:
            logger.warning("%s: asset check fallito: %s", symbol, exc)
            return False

    @staticmethod
    def _client_id(plan_id: str, side: str, symbol: str) -> str:
        safe = symbol.replace("/", "").lower()[:8]
        return f"lt-{plan_id[:10]}-{side[0]}-{safe}"[:48]

    def _submit_market(self, symbol: str, side: OrderSide, *, plan_id: str, qty: float | None = None, notional: float | None = None) -> bool:
        client_id = self._client_id(plan_id, side.value, symbol)
        journal = self.state.setdefault("order_journal", {})
        entry = journal.setdefault(client_id, {"symbol": symbol, "side": side.value, "qty": qty, "notional": notional, "attempted": False})
        try:
            existing = self.trading_client.get_order_by_client_id(client_id)
            if existing is not None:
                return self._confirm_order(existing, entry)
        except APIError as exc:
            if exc.status_code != 404 or entry["attempted"]:
                logger.error("Ordine non riconciliato %s: %s", client_id, exc)
                return False
        except Exception as exc:
            logger.error("Lookup ordine fallito %s: %s", client_id, exc)
            return False
        if entry["attempted"]:
            return False
        request = MarketOrderRequest(
            symbol=symbol,
            side=side,
            time_in_force=TimeInForce.DAY,
            qty=round(qty, 9) if qty is not None else None,
            notional=round(notional, 2) if notional is not None else None,
            client_order_id=client_id,
        )
        try:
            # Persist BEFORE sending: a timeout/restart must never trigger a blind resend.
            entry["attempted"] = True
            self._save_state()
            order = self.trading_client.submit_order(order_data=request)
            logger.info(
                "ORDER %s %s | qty=%s notional=%s | id=%s status=%s",
                side.value.upper(), symbol, qty, notional,
                getattr(order, "id", ""), getattr(order, "status", ""),
            )
            return self._confirm_order(order, entry)
        except Exception as exc:
            logger.error("%s %s non inviato: %s", side.value, symbol, exc)
            return False

    def _confirm_order(self, order: Any, entry: dict[str, Any]) -> bool:
        status = str(getattr(order.status, "value", order.status))
        entry.update({"attempted": True, "order_id": str(order.id), "status": status,
                      "filled_qty": str(getattr(order, "filled_qty", "0")),
                      "filled_avg_price": str(getattr(order, "filled_avg_price", ""))})
        self._save_state()
        return (status == "filled" and self._float(getattr(order, "filled_qty", 0)) > 0
                and self._float(getattr(order, "filled_avg_price", 0)) > 0)

    def execute_plan(self, plan: RebalancePlan) -> bool:
        if plan.plan_id in self.state.get("completed_plan_ids", []):
            return True
        account = self.trading_client.get_account()
        if bool(getattr(account, "trading_blocked", False)):
            raise RuntimeError("Account Alpaca trading_blocked=True")
        equity = self._float(getattr(account, "equity", 0))
        if equity <= 0:
            raise RuntimeError("Equity non valida")
        if not all(math.isfinite(w) and 0 <= w <= float(P["maximum_position_weight"]) + 1e-9 for w in plan.targets.values()):
            raise RuntimeError("Pesi piano non validi")
        if sum(plan.targets.values()) > 1 - float(P["cash_reserve_fraction"]) + 1e-9:
            raise RuntimeError("Riserva liquidita non rispettata nel piano")
        positions = self._positions()
        managed = set(self.state.get("managed_symbols") or [])
        targets = dict(plan.targets)
        scope = managed | set(targets)
        known_buys = {v["symbol"] for k, v in self.state.get("order_journal", {}).items()
                      if k.startswith(f"lt-{plan.plan_id[:10]}-") and v.get("side") == "buy" and v.get("attempted")}
        collisions = (set(positions) & set(targets)) - managed - known_buys
        if collisions:
            raise RuntimeError(f"Posizioni manuali sullo stesso ticker: {sorted(collisions)}; piano sospeso")

        execution = self.state.get("plan_execution") or {}
        if execution.get("plan_id") != plan.plan_id:
            execution = {"plan_id": plan.plan_id, "equity": equity, "sells": [], "buys": None}
            self.state["plan_execution"] = execution
            for symbol in sorted(scope):
                position = positions.get(symbol)
                if position and self._float(getattr(position, "qty", 0)) < 0:
                    raise RuntimeError("Posizione short nel perimetro del piano; richiesta revisione")
                current = self._float(getattr(position, "market_value", 0)) if position else 0
                target = equity * float(targets.get(symbol, 0))
                difference = current - target
                if difference > max(float(P["minimum_order_notional"]), equity * float(P["rebalance_drift_fraction"])):
                    price = self._float(getattr(position, "current_price", 0))
                    qty = self._float(getattr(position, "qty", 0))
                    if price <= 0:
                        raise RuntimeError("Prezzo posizione non valido")
                    execution["sells"].append({"symbol": symbol, "qty": qty if target <= 1 else min(qty, difference / price)})
            self._save_state()
        equity = execution["equity"]

        open_orders = self._open_orders()
        own_ids = set(self.state.get("order_journal", {}))
        conflicts = sorted({str(getattr(o, "symbol", "")) for o in open_orders
                            if str(getattr(o, "symbol", "")) in scope
                            and str(getattr(o, "client_order_id", "")) not in own_ids})
        if conflicts:
            raise RuntimeError(f"ordini aperti in conflitto per {conflicts}; nessun ribilanciamento")

        all_ok = True
        drift = float(P["rebalance_drift_fraction"])
        minimum = float(P["minimum_order_notional"])
        for action in execution["sells"]:
            all_ok = self._submit_market(action["symbol"], OrderSide.SELL, qty=action["qty"], plan_id=plan.plan_id) and all_ok
        if not all_ok:
            return False
        # All sells must be fully filled before calculating any buys.
        account = self.trading_client.get_account()
        positions = self._positions()
        if execution["buys"] is None:
            available = max(0.0, self._float(getattr(account, "cash", 0)) - equity * float(P["cash_reserve_fraction"]))
            execution["buys"] = []
            for symbol, weight in sorted(targets.items(), key=lambda item: item[1], reverse=True):
                current = self._float(getattr(positions.get(symbol), "market_value", 0))
                difference = equity * weight - current
                if difference > max(minimum, equity * drift):
                    amount = min(difference, available)
                    if amount < minimum:
                        execution["blocked"] = "Liquidita insufficiente per completare il piano"
                        self._save_state()
                        return False
                    execution["buys"].append({"symbol": symbol, "notional": amount})
                    available -= amount
            self._save_state()
        if execution.get("blocked"):
            return False
        for action in execution["buys"]:
            if not self._tradable_fractionable(action["symbol"]):
                return False
            all_ok = self._submit_market(action["symbol"], OrderSide.BUY, notional=action["notional"], plan_id=plan.plan_id) and all_ok
        if not all_ok:
            return False
        # Confirm actual broker holdings, not just order acknowledgements.
        positions = self._positions()
        for symbol in scope:
            current_value = self._float(getattr(positions.get(symbol), "market_value", 0))
            if abs(current_value - equity * targets.get(symbol, 0)) > max(minimum, equity * drift):
                return False
        self.state["managed_symbols"] = sorted(s for s in scope if s in positions)
        self.state["last_rebalance_month"] = self.now_utc().astimezone(NEW_YORK).strftime("%Y-%m")
        self.state["last_rebalance_at"] = self.now_utc().isoformat()
        self.state["completed_plan_ids"] = (self.state.get("completed_plan_ids", []) + [plan.plan_id])[-50:]
        self.state["pending_plan"] = None
        self.state["plan_execution"] = None
        self._save_state()
        return True

    def _record_decision(self, plan: RebalancePlan, executed: bool) -> None:
        new_file = not DECISION_FILE.exists()
        with DECISION_FILE.open("a", newline="", encoding="utf-8") as handle:
            writer = csv.DictWriter(handle, fieldnames=["timestamp", "plan_id", "regime", "reason", "targets", "executed"])
            if new_file:
                writer.writeheader()
            writer.writerow({
                "timestamp": plan.created_at,
                "plan_id": plan.plan_id,
                "regime": plan.regime,
                "reason": plan.reason,
                "targets": json.dumps(plan.targets, sort_keys=True),
                "executed": executed,
            })

    def _trading_window(self, clock: Any) -> tuple[bool, str]:
        if not bool(getattr(clock, "is_open", False)):
            return False, "mercato chiuso"
        now_ny = self.now_utc().astimezone(NEW_YORK)
        close = getattr(clock, "next_close", None)
        close_ny = close.astimezone(NEW_YORK) if close else now_ny.replace(hour=16, minute=0)
        session_open = close_ny.replace(hour=9, minute=30, second=0, microsecond=0)
        if now_ny < session_open + timedelta(minutes=int(P["open_delay_minutes"])):
            return False, "attesa 30 minuti dall'apertura"
        if now_ny > close_ny - timedelta(minutes=int(P["close_buffer_minutes"])):
            return False, "troppo vicino alla chiusura"
        return True, "ok"

    def _startup_notice(self) -> None:
        today = self.now_utc().astimezone(NEW_YORK).date().isoformat()
        if self.state.get("last_startup_notice_date") == today:
            return
        pushover_send(
            "Modalita': LIVE lungo termine\nDati: barre giornaliere completate\n"
            "Ribilanciamento: mensile + de-risking\nIntraday: disattivato",
            f"{BOT_DISPLAY_NAME} avviato",
        )
        self.state["last_startup_notice_date"] = today
        self._save_state()

    def run_once(self) -> None:
        account = self.trading_client.get_account()
        if bool(getattr(account, "trading_blocked", False)):
            raise RuntimeError("Account LIVE bloccato dal broker")
        clock = self.trading_client.get_clock()
        allowed, window_reason = self._trading_window(clock)
        if not allowed:
            logger.info("Nessuna valutazione: %s.", window_reason)
            return
        if self.state.get("pending_plan"):
            plan = RebalancePlan(**self.state["pending_plan"])
            completed = self.execute_plan(plan)
            self._record_decision(plan, completed)
            if not completed:
                logger.warning("Piano %s ancora non riconciliato; nuovi piani sospesi", plan.plan_id)
            return
        today_ny = self.now_utc().astimezone(NEW_YORK).date().isoformat()
        if self.state.get("last_daily_evaluation_date") == today_ny:
            return

        candidates, regime, regime_reason = self.analyze()
        if BENCHMARK not in candidates:
            raise RuntimeError("Dati benchmark insufficienti: nessun ordine")
        weakness_event = self._weakness_event(candidates)
        monthly_due = self.state.get("last_rebalance_month") != today_ny[:7]
        regime_break = self.state.get("last_regime") == "RISK_ON" and regime == "RISK_OFF"
        due = monthly_due or regime_break or weakness_event
        reason = ", ".join(
            label for label, enabled in [
                ("ribilanciamento mensile", monthly_due),
                ("passaggio risk-off", regime_break),
                ("debolezza confermata", weakness_event),
            ] if enabled
        ) or "monitoraggio giornaliero"
        self.state["last_daily_evaluation_date"] = today_ny
        self.state["last_regime"] = regime
        self.state["last_regime_reason"] = regime_reason
        self._save_state()
        logger.info("Analisi %s | %s | %s | due=%s (%s)", today_ny, regime, regime_reason, due, reason)
        if not due:
            return

        targets = self.build_targets(candidates, regime)
        # Research can veto additions, never override quantitative limits or force a sale.
        positions = self._positions()
        equity = self._float(getattr(account, "equity", 0))
        research = getattr(self, "research", None)
        for symbol in list(targets):
            current_weight = self._float(getattr(positions.get(symbol), "market_value", 0)) / max(equity, 1e-9)
            if targets[symbol] > current_weight and research is not None:
                report = research.evaluate(symbol)
                logger.info("Research %s: %s (%s)", symbol, report["decision"], report["reason"])
                if report["decision"] != "allow":
                    targets[symbol] = min(current_weight, targets[symbol])
        targets = {s: w for s, w in targets.items() if w > 0}
        plan = self.create_plan(candidates, regime, reason, targets)
        self.state["pending_plan"] = asdict(plan)
        self._save_state()
        executed = self.execute_plan(plan)
        self._record_decision(plan, executed)
        target_text = ", ".join(f"{symbol} {weight:.0%}" for symbol, weight in plan.targets.items()) or "100% liquidita'"
        pushover_send(
            f"Regime: {regime}\nMotivo: {reason}\nTarget: {target_text}\nEseguito: {'SI' if executed else 'PARZIALE/NO'}",
            f"{BOT_DISPLAY_NAME} ribilanciamento",
            "cashregister" if executed else "falling",
        )

    def run(self) -> None:
        self._startup_notice()
        while self.running:
            try:
                self.run_once()
            except Exception as exc:
                logger.exception("Ciclo fallito: %s", exc)
                now = self.now_utc()
                try:
                    last = datetime.fromisoformat(self.state.get("last_error_notice_at", ""))
                except (TypeError, ValueError):
                    last = None
                if last is None or now - last >= timedelta(hours=6):
                    pushover_send(f"Errore: {str(exc)[:300]}\nNessun ordine forzato.", f"{BOT_DISPLAY_NAME} errore", "falling")
                    self.state["last_error_notice_at"] = now.isoformat()
                    self._save_state()
            time.sleep(int(P["loop_seconds"]))

    def stop(self, *_: Any) -> None:
        self.running = False


ResearchLiveBot = LongTermInvestmentBot


def main() -> None:
    # One writer per runtime directory. The descriptor stays alive for the process.
    lock = (DATA_DIR / "bot.lock").open("a")
    try:
        fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError as exc:
        raise RuntimeError("Un altro bot usa gia questa directory di stato") from exc
    bot = LongTermInvestmentBot()
    signal.signal(signal.SIGTERM, bot.stop)
    signal.signal(signal.SIGINT, bot.stop)
    bot.run()


if __name__ == "__main__":
    main()
