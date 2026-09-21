"""ResearchLiveBot v4.2 — profilo intraday dinamico e prudente.

Ingressi long su trend confermato e ripresa/continuazione, rischio dimensionato
sull'equity e sulla distanza dallo stop, protezioni broker e riconciliazione
eseguiti. PAPER e LIVE condividono la strategia; PAPER è il default.
Le soglie sono ipotesi da validare, non una garanzia di rendimento.
"""

from __future__ import annotations

import json
import logging
import logging.handlers
import math
import os
import csv
import http.client
import signal
import socket
import sys
import time
import urllib.parse
from dataclasses import dataclass, asdict, field
from datetime import datetime, timedelta, timezone, date
from pathlib import Path
from zoneinfo import ZoneInfo
from typing import Optional

import numpy as np
import pandas as pd
from dotenv import load_dotenv

load_dotenv()

from alpaca.trading.client import TradingClient
from alpaca.trading.requests import (
    GetOrdersRequest,
    MarketOrderRequest,
    StopLossRequest,
    TakeProfitRequest,
)
from alpaca.trading.enums import OrderClass, OrderSide, OrderType, QueryOrderStatus, TimeInForce
from alpaca.data.historical.stock import StockHistoricalDataClient
from alpaca.data.requests import StockBarsRequest
from alpaca.data.timeframe import TimeFrame
from alpaca.data.enums import DataFeed, Adjustment
from alpaca.common.enums import Sort

try:
    from alpaca.data.historical.crypto import CryptoHistoricalDataClient
    from alpaca.data.requests import CryptoBarsRequest
except Exception:
    CryptoHistoricalDataClient = None
    CryptoBarsRequest = None


# ============================================================
# SYMBOLS
# ============================================================

SYMBOLS: list[str] = [
    "VTI",
    "SPY",
    "QQQ",
    "MSFT",
    "GOOGL",
    "AMZN",
    "V",
    "ASML",
    "NVDA",
    "NEE",
]
MARKET_REGIME_SYMBOLS: list[str] = ["SPY", "QQQ"]
DISCOVERY_POOL_SYMBOLS: list[str] = [
    symbol.strip().upper()
    for symbol in os.getenv(
        "ALPACA_DISCOVERY_POOL",
        "AAPL,AVGO,AMD,META,TSM,LLY,COST,CRM,ORCL,ADBE,CRWD,PLTR,TSLA,SMH,XLK",
    ).split(",")
    if symbol.strip()
]
ETF_DISCOVERY_POOL_SYMBOLS: list[str] = [
    symbol.strip().upper()
    for symbol in os.getenv(
        "ALPACA_ETF_DISCOVERY_POOL",
        "VOO,IWM,DIA,SOXX,XLV,XLE,XLF,IBIT,GBTC,GLD,TLT",
    ).split(",")
    if symbol.strip()
]
CRYPTO_DISCOVERY_POOL_SYMBOLS: list[str] = [
    symbol.strip().upper()
    for symbol in os.getenv(
        "ALPACA_CRYPTO_DISCOVERY_POOL",
        "BTC/USD,ETH/USD,SOL/USD",
    ).split(",")
    if symbol.strip()
]
PUSHOVER_TOKEN = os.getenv("PUSHOVER_TOKEN", "")
PUSHOVER_USER = os.getenv("PUSHOVER_USER", "")
BOT_DISPLAY_NAME = "STOCKBOT"
BOT_VERSION = "v4.2"

# Profilo condiviso: la simulazione deve provare le stesse regole del LIVE.
PAPER = dict(
    FAST_WINDOW=10, SLOW_WINDOW=30, TREND_WINDOW=120,
    ATR_WINDOW=14, RSI_WINDOW=14, MACD_FAST=12, MACD_SLOW=26,
    MACD_SIGNAL=9, BB_WINDOW=20, BB_STD=2.0, VWAP_ENABLED=True,
    BAR_LOOKBACK=800, HISTORY_DAYS=5,
    SHORTS_ENABLED=False, BROKER_BRACKET_ORDERS=True,
    REQUIRE_BROKER_PROTECTION=True, WHOLE_SHARES_ONLY=True,
    MARKET_REGIME_FILTER_ENABLED=True, MIN_MARKET_REGIME_AGREE=2,
    BUY_SCORE_THRESHOLD=65, SHORT_SCORE_THRESHOLD=80,
    DYNAMIC_LONG_ENTRIES=True, ENTRY_PULLBACK_LOOKBACK=5,
    MAX_ENTRY_EXTENSION_ATR=1.25, ACTIVE_EXIT_ON_WEAKNESS=True,
    BAR_FINALIZATION_GRACE_SECONDS=2, MAX_SIGNAL_BAR_AGE_SECONDS=180,
    # Modello sperimentale: nessuna influenza sugli ordini per default.
    ML_ENABLED=False, ML_TRADING_ENABLED=False, ML_SCORE_BONUS=0,
    ML_MIN_TRAIN_ROWS=320, ML_FORWARD_BARS=8, ML_TARGET_RETURN_PCT=0.001,
    ML_BUY_PROB_MIN=0.65, ML_EXIT_PROB_MAX=0.35,
    ML_MIN_VALIDATION_ACC=0.58, ML_MIN_VALIDATION_ADVANTAGE=0.05, ML_MIN_EDGE=0.05,
    MAX_BAR_VOLATILITY_PCT=0.006, MIN_TREND_STRENGTH_PCT=0.0002,
    MIN_AVG_DOLLAR_VOLUME=100_000.0, MIN_VOLUME_RATIO=0.65,
    RSI_OVERBOUGHT=68.0, RSI_OVERSOLD=32.0, MOMENTUM_BARS=8,
    LONG_BREADTH_MIN=0.50, SHORT_BREADTH_MAX=0.35,
    MIN_ATR_PCT=0.0004, MAX_ATR_PCT=0.008,
    LONG_RSI_MIN=45.0, LONG_RSI_MAX=67.0,
    SHORT_RSI_MIN=38.0, SHORT_RSI_MAX=55.0,
    LONG_BB_MIN=0.30, LONG_BB_MAX=0.90,
    SHORT_BB_MIN=0.25, SHORT_BB_MAX=0.80,
    LONG_MOMENTUM_MIN=0.0, LONG_MOMENTUM_MAX=0.008,
    SHORT_MOMENTUM_MIN=-0.005, SHORT_MOMENTUM_MAX=-0.0002,
    NO_NEW_ENTRIES_MINUTES_AFTER_OPEN=15,
    NO_NEW_ENTRIES_MINUTES_BEFORE_CLOSE=30,
    FORCE_FLAT_MINUTES_BEFORE_CLOSE=10,
    STOP_LOSS_ATR_MULT=2.0, TAKE_PROFIT_ATR_MULT=5.0,
    TRAILING_STOP_ATR_MULT=2.5, TRAILING_ACTIVATION_R=1.0,
    BREAKEVEN_ATR_TRIGGER=2.5,
    PARTIAL_TP_ENABLED=False, PARTIAL_TP_FRACTION=0.5,
    MAX_HOLD_BARS=180,
    ALLOCATION_PCT=0.08, MAX_POSITION_PCT=0.08,
    RISK_PER_TRADE_PCT=0.0025, MAX_PORTFOLIO_RISK_PCT=0.0075,
    MAX_SIMULTANEOUS_POSITIONS=4, MAX_TOTAL_EXPOSURE_PCT=0.30,
    MAX_CORRELATED_EXPOSURE_PCT=0.16, CASH_RESERVE_PCT=0.20,
    ESTIMATED_COST_BPS_PER_SIDE=5.0, MIN_NET_REWARD_RISK=1.5,
    MIN_NOTIONAL=50.0, BREADTH_REDUCTION_PCT=0.65,
    MAX_DAILY_LOSS_PCT=0.01, MAX_WEEKLY_LOSS_PCT=0.025,
    MAX_SYMBOL_DAILY_LOSS_USD=25.0,
    COOLDOWN_MINUTES_AFTER_EXIT=15, COOLDOWN_LOSS_MULTIPLIER=3,
    MAX_CONSECUTIVE_LOSSES=2,
    ORDER_STATUS_POLLS=3, ORDER_STATUS_POLL_SECONDS=0.25,
    ENTRY_ORDER_TIMEOUT_SECONDS=30,
)
LIVE = PAPER.copy()

# Limiti di concentrazione per gruppi sovrapposti; prudenzialmente ogni titolo
# non classificato rientra nel gruppo "other".
EXPOSURE_GROUPS = {
    "broad_market": {"VTI", "SPY", "VOO", "DIA", "IWM"},
    "growth_tech": {"QQQ", "MSFT", "GOOGL", "AMZN", "ASML", "NVDA", "AAPL",
                    "AVGO", "AMD", "META", "TSM", "CRM", "ORCL", "ADBE", "CRWD",
                    "PLTR", "TSLA", "SMH", "SOXX", "XLK"},
}

# ============================================================
# PARAMETRI FISSI
# ============================================================

SLEEP_SECONDS             = 10
SO_FAR_REPORT_INTERVAL_SEC = 8 * 60 * 60
STARTUP_REPORT_MIN_INTERVAL_SEC = int(os.getenv("STARTUP_REPORT_MIN_INTERVAL_SEC", str(2 * 60 * 60)))
MARKET_CLOSED_NOTICE_INTERVAL_SEC = int(os.getenv("MARKET_CLOSED_NOTICE_INTERVAL_SEC", str(2 * 60 * 60)))
HEALTH_LOG_EVERY_N        = 10
MARKET_WAIT_POLL_SECONDS  = 10
MARKET_WAIT_LOG_EVERY_N   = 10
CONNECTIVITY_CHECK_TIMEOUT_SEC = 3
CONNECTIVITY_WAIT_POLL_SEC = 10
CONNECTIVITY_CONFIRM_ATTEMPTS = int(os.getenv("CONNECTIVITY_CONFIRM_ATTEMPTS", "3"))
CONNECTIVITY_CONFIRM_DELAY_SEC = float(os.getenv("CONNECTIVITY_CONFIRM_DELAY_SEC", "2.0"))
MAX_BAR_AGE_SESSION       = int(os.getenv("MAX_BAR_AGE_SESSION_MIN", "5"))
MAX_BAR_AGE_EXTENDED      = 60 * 80  # guardrail estremo: copre weekend + holiday (80h)
BAR_CACHE_TTL_SECONDS     = 55    # riutilizza cache se più recente di 55s
MIN_FRESH_SYMBOL_COVERAGE = float(os.getenv("MIN_FRESH_SYMBOL_COVERAGE", "0.70"))
ALPACA_DATA_FEED          = os.getenv("ALPACA_DATA_FEED", "").strip().lower()
ALPACA_DISCOVERY_SCAN_INTERVAL_SEC = int(os.getenv("ALPACA_DISCOVERY_SCAN_INTERVAL_SEC", "5400"))
ALPACA_DISCOVERY_SCAN_LIMIT = int(os.getenv("ALPACA_DISCOVERY_SCAN_LIMIT", "8"))
DISCOVERY_AUTO_ADD_ENABLED = os.getenv("DISCOVERY_AUTO_ADD_ENABLED", "false").lower() == "true"
DISCOVERY_MIN_UP_PROB = float(os.getenv("DISCOVERY_MIN_UP_PROB", "0.66"))
DISCOVERY_MIN_VALIDATION_ACC = float(os.getenv("DISCOVERY_MIN_VALIDATION_ACC", "0.58"))
DISCOVERY_MAX_DYNAMIC_SYMBOLS = int(os.getenv("DISCOVERY_MAX_DYNAMIC_SYMBOLS", "6"))
DYNAMIC_WATCHLIST_BAD_EVAL_LIMIT = int(os.getenv("DYNAMIC_WATCHLIST_BAD_EVAL_LIMIT", "3"))
DYNAMIC_WATCHLIST_STALE_LIMIT = int(os.getenv("DYNAMIC_WATCHLIST_STALE_LIMIT", "3"))
DYNAMIC_WATCHLIST_MAX_IDLE_DAYS = int(os.getenv("DYNAMIC_WATCHLIST_MAX_IDLE_DAYS", "7"))
LOSS_REENTRY_COOLDOWN_MINUTES = int(os.getenv("LOSS_REENTRY_COOLDOWN_MINUTES", "45"))
EXIT_IGNORE_MINOR_LOSS_ATR_MULT = float(os.getenv("EXIT_IGNORE_MINOR_LOSS_ATR_MULT", "0.50"))
GOOD_GAIN_ALERT_THRESHOLD_PCT = 1.5
GOOD_GAIN_ALERT_STEP_PCT = 0.5

# Alert movimenti importanti: notificano guadagni/perdite su equity e posizioni.
IMPORTANT_PORTFOLIO_MOVE_THRESHOLD_PCT = 1.5
IMPORTANT_PORTFOLIO_MOVE_STEP_PCT = 0.5
IMPORTANT_PORTFOLIO_MOVE_ABS_USD = 100.0
IMPORTANT_POSITION_MOVE_THRESHOLD_PCT = 5.0
IMPORTANT_POSITION_MOVE_STEP_PCT = 2.5
IMPORTANT_POSITION_MOVE_ABS_USD = 50.0
TRADE_PUSH_NOTIFICATIONS = True

API_MAX_RETRIES           = 4
API_RETRY_BASE_DELAY      = 1.5

DATA_DIR = Path(os.getenv("BOT_DATA_DIR", "bot_data_paper" if
    os.getenv("ALPACA_PAPER", "true").lower() == "true" else "bot_data_live"))
STATE_FILE      = DATA_DIR / "state.json"
TRADE_LOG_FILE  = DATA_DIR / "trades.csv"
SIGNAL_LOG_FILE = DATA_DIR / "signals.csv"
EQUITY_LOG_FILE = DATA_DIR / "equity.csv"
REPORT_FILE     = DATA_DIR / "session_report.txt"
LOG_FILE        = DATA_DIR / "bot.log"
AUDIT_LOG_FILE  = DATA_DIR / "audit.log"
PID_FILE        = DATA_DIR / "bot.pid"

LOG_LEVEL = logging.INFO


# ============================================================
# LOGGING
# ============================================================

def _setup_logging() -> logging.Logger:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    fmt  = "%(asctime)s | %(levelname)-8s | %(message)s"
    root = logging.getLogger()
    root.setLevel(LOG_LEVEL)

    ch = logging.StreamHandler(sys.stdout)
    ch.setFormatter(logging.Formatter(fmt))
    root.addHandler(ch)

    fh = logging.handlers.RotatingFileHandler(
        LOG_FILE, maxBytes=10 * 1024 * 1024, backupCount=5, encoding="utf-8"
    )
    fh.setFormatter(logging.Formatter(fmt))
    root.addHandler(fh)

    ah = logging.handlers.RotatingFileHandler(
        AUDIT_LOG_FILE, maxBytes=5 * 1024 * 1024, backupCount=10, encoding="utf-8"
    )
    ah.setLevel(logging.CRITICAL)
    ah.setFormatter(logging.Formatter(fmt))
    root.addHandler(ah)

    return logging.getLogger("research_live_bot")


logger = logging.getLogger("research_live_bot")


def pushover_send(
    message: str,
    title: str = "BOT",
    priority: int = 0,
    sound: str | None = None,
    html: bool = False,
) -> bool:
    if not PUSHOVER_TOKEN or not PUSHOVER_USER:
        logger.warning("Pushover non configurato: mancano PUSHOVER_TOKEN o PUSHOVER_USER.")
        return False

    title = str(title or "Alert")
    if BOT_DISPLAY_NAME not in title:
        title = f"{BOT_DISPLAY_NAME} · {title}"

    message = str(message)
    if BOT_DISPLAY_NAME not in message.splitlines()[0:1]:
        message = f"{BOT_DISPLAY_NAME}\n{message}"

    payload = {
        "token": PUSHOVER_TOKEN,
        "user": PUSHOVER_USER,
        "title": title,
        "message": message,
        "priority": str(priority),
    }
    if sound:
        payload["sound"] = sound
    if html:
        payload["html"] = "1"

    body = urllib.parse.urlencode(payload)
    headers = {"Content-type": "application/x-www-form-urlencoded"}

    conn = http.client.HTTPSConnection(
        "api.pushover.net",
        443,
        timeout=float(os.getenv("PUSHOVER_TIMEOUT_SEC", "12")),
    )
    try:
        conn.request("POST", "/1/messages.json", body=body, headers=headers)
        response = conn.getresponse()
        response_body = response.read().decode("utf-8", errors="replace")
        try:
            response_json = json.loads(response_body)
        except json.JSONDecodeError:
            response_json = {}

        request_id = response_json.get("request", "n/d")
        accepted = 200 <= response.status < 300 and int(response_json.get("status", 0)) == 1
        if accepted:
            logger.info("Pushover OK | request=%s | title=%s", request_id, title)
            return True

        errors = response_json.get("errors") or response_body
        logger.warning(
            "Pushover NON inviato | http=%s | request=%s | title=%s | errors=%s",
            response.status,
            request_id,
            title,
            errors,
        )
        return False
    except Exception as exc:
        logger.warning("Invio Pushover fallito: %s", exc)
        return False
    finally:
        conn.close()


def send_pushover(message: str, title: str = "BOT", priority: int = 0) -> bool:
    return pushover_send(message, title=title, priority=priority)


def systemd_notify(status: str) -> bool:
    notify_socket = os.getenv("NOTIFY_SOCKET")
    if not notify_socket:
        return False

    address = "\0" + notify_socket[1:] if notify_socket.startswith("@") else notify_socket
    try:
        with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as sock:
            sock.connect(address)
            sock.sendall(status.encode("utf-8"))
        return True
    except OSError as exc:
        logger.debug("systemd notify non inviato: %s", exc)
        return False


def _money(value: float) -> str:
    return f"${value:,.2f}"


def _signed_money(value: float) -> str:
    sign = "+" if value >= 0 else "-"
    return f"{sign}${abs(value):,.2f}"


def _signed_pct(value: float) -> str:
    return f"{value:+.2f}%"


def _status_dot(value: float) -> str:
    if value > 0:
        return "🟢"
    if value < 0:
        return "🔴"
    return "⚪️"


def _compact_duration(seconds: float) -> str:
    seconds = max(float(seconds), 0.0)
    minutes = int(seconds // 60)
    hours, mins = divmod(minutes, 60)
    days, hours = divmod(hours, 24)
    if days:
        return f"{days}d {hours}h {mins}m"
    if hours:
        return f"{hours}h {mins}m"
    return f"{mins}m"


def _push_section(title: str, rows: list[tuple[str, str]]) -> list[str]:
    clean_rows = [(str(label), str(value)) for label, value in rows]
    width = min(max((len(label) for label, _ in clean_rows), default=8), 12)
    lines = [f"◆ {title}"]
    for label, value in clean_rows:
        lines.append(f"  {label:<{width}}  {value}")
    return lines


def _push_rule() -> str:
    return "━━━━━━━━━━━━━━━━━━━━"


def _signal_badge(value: str) -> str:
    value = str(value).upper()
    if value in {"BUY", "COMPRA"}:
        return "🟢 COMPRA"
    if value in {"SELL", "EXIT", "RIDUCI/ESCI", "SHORT"}:
        return "🔴 VENDI"
    if value in {"HOLD", "ATTENDI"}:
        return "🟡 ATTENDI"
    return f"⚪️ {value}"


def pushover_send_report(
    report: str,
    title: str = "BOT",
    chunk_size: int = 900,
    priority: int = 0,
    sound: str | None = None,
) -> bool:
    clean_report = "\n".join(line.rstrip() for line in str(report).splitlines()).strip()
    if not clean_report:
        return False

    if len(clean_report) <= chunk_size:
        return pushover_send(clean_report, title=title, priority=priority, sound=sound)

    lines = clean_report.splitlines()
    chunks: list[str] = []
    current = ""

    for line in lines:
        candidate = f"{current}\n{line}".strip() if current else line
        if len(candidate) <= chunk_size:
            current = candidate
            continue

        if current:
            chunks.append(current)
            current = ""

        while len(line) > chunk_size:
            chunks.append(line[:chunk_size])
            line = line[chunk_size:]
        current = line

    if current:
        chunks.append(current)

    total = len(chunks)
    ok = True
    for idx, chunk in enumerate(chunks, start=1):
        sent = pushover_send(chunk, title=f"{title} ({idx}/{total})", priority=priority, sound=sound)
        ok = ok and sent
    return ok


# ============================================================
# DATA STRUCTURES
# ============================================================

@dataclass
class StrategyState:
    symbol:              str
    timestamp:           str
    last_price:          float
    fast_ma:             float
    slow_ma:             float
    trend_ma:            float
    vwap:                float
    atr:                 float
    atr_pct:             float
    rsi:                 float
    macd_line:           float
    macd_signal:         float
    macd_hist:           float
    bb_upper:            float
    bb_lower:            float
    bb_pct:              float        # (price - lower) / (upper - lower)
    momentum_5:          float        # (price / price_5_bars_ago) - 1
    signal:              str
    score:               int          # 0-100: quanti indicatori concordano
    score_details:       str          # dettaglio score per il log
    last_bar_volatility: float
    trend_strength_pct:  float
    avg_dollar_volume:   float
    volume_ratio:        float
    regime_ok:           bool
    entry_ok:            bool
    ml_up_prob:          float = float("nan")
    ml_suggestion:       str = "WAIT"
    ml_validation_acc:   float = float("nan")
    ml_samples:          int = 0


@dataclass
class MlPrediction:
    symbol:              str
    as_of:               str
    up_probability:      float
    suggestion:          str
    validation_accuracy: float
    samples:             int
    feature_edge:        float


@dataclass
class PositionMeta:
    """Metadati aggiuntivi sulla posizione, salvati in state.json"""
    side:            str           # "long" oppure "short"
    entry_price:     float
    entry_time:      str           # ISO UTC
    atr_at_entry:    float
    stop_price:      float
    take_price:      float
    trail_price:     float
    breakeven_set:   bool = False
    partial_done:    bool = False   # partial take profit già eseguito
    qty_original:    float = 0.0   # qty originale pre-partial


# ============================================================
# RETRY
# ============================================================

CONNECTIVITY_ERROR_PATTERNS = (
    "connection aborted",
    "connection refused",
    "connection reset",
    "connection timed out",
    "dns",
    "failed to resolve",
    "httpsconnectionpool",
    "max retries exceeded",
    "nameresolutionerror",
    "network is unreachable",
    "nodename nor servname provided",
    "newconnectionerror",
    "read timed out",
    "remote disconnected",
    "remote end closed connection without response",
    "temporary failure in name resolution",
)


class ConnectivityError(RuntimeError):
    """Errore di rete temporaneo: il bot deve attendere e riprovare."""


def is_connectivity_error(exc: Exception) -> bool:
    text = f"{type(exc).__name__} {repr(exc)} {str(exc)}".lower()
    if "40110000" in text or "not authorized" in text or "unauthorized" in text:
        return False
    return any(pattern in text for pattern in CONNECTIVITY_ERROR_PATTERNS)


def is_market_data_subscription_error(exc: Exception) -> bool:
    text = f"{type(exc).__name__} {repr(exc)} {str(exc)}".lower()
    return (
        "subscription does not permit" in text
        or "sip data" in text and "not permit" in text
        or "market data subscription" in text
    )


def resolve_data_feed(prefer_sip: bool = False) -> DataFeed:
    requested_feed = ALPACA_DATA_FEED or "iex"
    allow_sip = os.getenv("ALPACA_ALLOW_SIP", "false").lower() == "true"
    if requested_feed == "sip" and not allow_sip:
        logger.warning("SIP richiesto ma non autorizzato da ALPACA_ALLOW_SIP=true: uso IEX.")
        requested_feed = "iex"
    feeds = {
        "iex": DataFeed.IEX,
        "sip": DataFeed.SIP,
    }
    otc_feed = getattr(DataFeed, "OTC", None)
    if otc_feed is not None:
        feeds["otc"] = otc_feed
    if requested_feed not in feeds:
        logger.warning("ALPACA_DATA_FEED=%s non valido, uso IEX.", requested_feed)
    return feeds.get(requested_feed, DataFeed.IEX)


def with_retry(fn, *args, max_retries=API_MAX_RETRIES,
               base_delay=API_RETRY_BASE_DELAY, label="", **kwargs):
    last_exc = None
    for attempt in range(1, max_retries + 1):
        try:
            return fn(*args, **kwargs)
        except KeyboardInterrupt:
            raise
        except Exception as exc:
            if is_market_data_subscription_error(exc):
                logger.warning("Errore permessi market data su '%s': %s", label or fn.__name__, exc)
                raise
            last_exc = exc
            wait = base_delay * (2 ** (attempt - 1))
            logger.warning("Retry %d/%d '%s' %.1fs — %s",
                           attempt, max_retries, label or fn.__name__, wait, exc)
            time.sleep(wait)
    if last_exc is not None and is_connectivity_error(last_exc):
        raise ConnectivityError(f"{label or fn.__name__}: {last_exc}") from last_exc
    raise last_exc


# ============================================================
# BOT
# ============================================================

class ResearchLiveBot:

    def __init__(self):
        load_dotenv()
        DATA_DIR.mkdir(parents=True, exist_ok=True)

        _setup_logging()
        self.paper = os.getenv("ALPACA_PAPER", "true").lower() == "true"
        self.api_key, self.api_secret = self._select_alpaca_credentials(self.paper)

        if not self.api_key or not self.api_secret:
            if self.paper:
                raise ValueError(
                    "Mancano le credenziali Alpaca PAPER. Imposta ALPACA_PAPER_API_KEY/"
                    "ALPACA_PAPER_API_SECRET oppure ALPACA_API_KEY/ALPACA_API_SECRET."
                )
            raise ValueError(
                "Mancano le credenziali Alpaca LIVE. Imposta ALPACA_LIVE_API_KEY e "
                "ALPACA_LIVE_API_SECRET nel .env."
            )

        self.P = (PAPER if self.paper else LIVE).copy()
        mode_str = "PAPER" if self.paper else "LIVE"
        logger.info("Modalità: %s", mode_str)
        if not self.paper:
            live_enabled = os.getenv("ENABLE_LIVE_TRADING", "false").lower() == "true"
            if not live_enabled:
                raise RuntimeError(
                    "Modalità LIVE bloccata: imposta ENABLE_LIVE_TRADING=true nel .env "
                    "solo quando vuoi usare denaro reale."
                )
            if self.api_key.upper().startswith("PK"):
                raise RuntimeError(
                    "Modalità LIVE bloccata: la chiave Alpaca configurata sembra una chiave PAPER "
                    "(prefisso PK...). Crea una API key LIVE nel dashboard Alpaca e impostala come "
                    "ALPACA_LIVE_API_KEY / ALPACA_LIVE_API_SECRET nel .env. In alternativa usa "
                    "ALPACA_PAPER=true per tornare al paper trading."
                )
            logger.info("=" * 60)
            logger.warning("MODALITÀ LIVE ATTIVA: ordini reali abilitati.")
            logger.info("=" * 60)
        if self.paper:
            logger.info("Simulazione PAPER: stesso profilo prudente della modalità LIVE.")

        self.trading_client = TradingClient(
            api_key=self.api_key, secret_key=self.api_secret, paper=self.paper
        )
        self.data_client = StockHistoricalDataClient(
            api_key=self.api_key, secret_key=self.api_secret
        )
        self.crypto_data_client = (
            CryptoHistoricalDataClient(api_key=self.api_key, secret_key=self.api_secret)
            if CryptoHistoricalDataClient is not None
            else None
        )
        self.data_feed = resolve_data_feed(prefer_sip=not self.paper)
        self._market_data_feed_warning_sent = False
        logger.info(
            "Market data feed: %s | max_age=%dmin | min_fresh_coverage=%.0f%%",
            self.data_feed.value if hasattr(self.data_feed, "value") else self.data_feed,
            MAX_BAR_AGE_SESSION,
            MIN_FRESH_SYMBOL_COVERAGE * 100,
        )

        self._check_single_instance()
        self.state = self._load_and_validate_state()
        self._ensure_csv_files()

        self._running         = True
        self._cycle_count     = 0
        self._start_time      = self.now_utc()
        self._session_trades: list[dict] = []

        # Cache barre per simbolo: {symbol: (df, fetched_at)}
        self._bar_cache: dict[str, tuple[pd.DataFrame, datetime]] = {}
        # Cache ML per simbolo: un modello per ultima barra osservata.
        self._ml_prediction_cache: dict[str, tuple[str, MlPrediction]] = {}
        self._pending_prediction_reports: dict[str, str] = {}

        signal.signal(signal.SIGTERM, self._handle_sigterm)

    def _select_alpaca_credentials(self, paper: bool) -> tuple[str | None, str | None]:
        if paper:
            key = os.getenv("ALPACA_PAPER_API_KEY") or os.getenv("ALPACA_API_KEY")
            secret = os.getenv("ALPACA_PAPER_API_SECRET") or os.getenv("ALPACA_API_SECRET")
            return key, secret

        key = os.getenv("ALPACA_LIVE_API_KEY") or os.getenv("ALPACA_API_KEY")
        secret = os.getenv("ALPACA_LIVE_API_SECRET") or os.getenv("ALPACA_API_SECRET")
        return key, secret

    # --------------------------------------------------------
    # Single instance guard
    # --------------------------------------------------------

    def _check_single_instance(self):
        if PID_FILE.exists():
            old_pid = PID_FILE.read_text().strip()
            try:
                pid = int(old_pid)
                os.kill(pid, 0)
            except ValueError:
                logger.warning("PID file non valido (%s). Lo sostituisco.", old_pid)
            except ProcessLookupError:
                logger.warning("PID file stale (PID %s non attivo). Lo sostituisco.", old_pid)
            except PermissionError:
                raise RuntimeError(
                    f"Esiste gia un processo del bot con PID {old_pid}. "
                    f"Fermo l'avvio per evitare ordini/notifiche duplicati."
                )
            else:
                raise RuntimeError(
                    f"Esiste gia un processo del bot con PID {old_pid}. "
                    f"Fermo l'avvio per evitare ordini/notifiche duplicati. "
                    f"Se non e vero, elimina {PID_FILE}."
                )
        PID_FILE.write_text(str(os.getpid()))

    def _cleanup_pid(self):
        try:
            if PID_FILE.exists() and PID_FILE.read_text().strip() == str(os.getpid()):
                PID_FILE.unlink()
        except OSError as exc:
            logger.warning("Cleanup PID file fallito: %s", exc)

    # --------------------------------------------------------
    # Shutdown
    # --------------------------------------------------------

    def _handle_sigterm(self, signum, frame):
        logger.warning("SIGTERM — uscita al prossimo ciclo.")
        self._running = False

    # --------------------------------------------------------
    # State
    # --------------------------------------------------------

    def _default_state(self) -> dict:
        return {
            "pending_executions": {},
            "execution_fills": {},
            "daily_risk_halts": {},
            "weekly_risk_halts": {},
            "cooldowns":            {},   # symbol -> ISO timestamp
            "daily_realized_pnl":   {},   # YYYY-MM-DD -> float
            "weekly_realized_pnl":  {},   # YYYY-WW    -> float
            "symbol_daily_realized_pnl": {}, # YYYY-MM-DD -> {symbol -> float}
            "positions_meta":       {},   # symbol -> PositionMeta dict
            "equity_at_day_open":   {},
            "equity_at_week_open":  {},
            "last_date":            "",
            "symbol_losses":        {},   # symbol -> consecutive loss count
            "symbol_last_pnl":      {},   # symbol -> last trade pnl
            "last_session_report_date": "",
            "last_market_close_report_date": "",
            "last_market_open_report_date": "",
            "last_market_close_push_date": "",
            "last_market_close_push_failed_date": "",
            "last_startup_report_at": "",
            "last_startup_push_at": "",
            "last_market_closed_notice_at": "",
            "market_open_seen_date": "",
            "last_so_far_report_at": "",
            "good_gain_alerts":      {},   # YYYY-MM-DD -> highest bucket notified
            "important_move_alerts": {},   # YYYY-MM-DD -> buckets notificati per equity/posizioni
            "investment_started_at": "",
            "investment_start_equity": None,
            "investment_start_cash": None,
            "investment_start_market_value": None,
            "connection_status": "online",
            "last_connection_loss_at": "",
            "last_connection_restore_at": "",
            "last_alpaca_discovery_scan_at": "",
            "alpaca_discovery_candidates": [],
            "dynamic_symbols": [],
            "dynamic_symbol_meta": {},
        }

    def _validate_state(self, s: dict) -> dict:
        if not isinstance(s, dict):
            raise ValueError("Formato stato non valido")
        for key in ("pending_executions", "execution_fills", "positions_meta", "daily_risk_halts", "weekly_risk_halts"):
            if key in s and not isinstance(s[key], dict):
                raise ValueError(f"Formato stato non valido: {key}")
        changed = False
        for k, v in self._default_state().items():
            if k not in s:
                logger.warning("Stato: chiave '%s' mancante, ripristinata.", k)
                s[k] = v
                changed = True
        dynamic = []
        for symbol in s.get("dynamic_symbols", []):
            symbol = str(symbol).strip().upper()
            if symbol and symbol not in SYMBOLS and symbol not in dynamic:
                dynamic.append(symbol)
        if dynamic != s.get("dynamic_symbols", []):
            s["dynamic_symbols"] = dynamic[:DISCOVERY_MAX_DYNAMIC_SYMBOLS]
            changed = True
        meta = s.setdefault("dynamic_symbol_meta", {})
        if not isinstance(meta, dict):
            meta = {}
            s["dynamic_symbol_meta"] = meta
            changed = True
        for symbol in list(meta.keys()):
            if str(symbol).strip().upper() not in s["dynamic_symbols"]:
                meta.pop(symbol, None)
                changed = True
        for symbol in s["dynamic_symbols"]:
            if symbol not in meta:
                meta[symbol] = self._new_dynamic_symbol_meta(symbol)
                changed = True
        s["_state_changed_during_validation"] = changed
        return s

    def _active_symbols(self) -> list[str]:
        dynamic = []
        for symbol in self.state.get("dynamic_symbols", []):
            symbol = str(symbol).strip().upper()
            if symbol and symbol not in SYMBOLS and symbol not in dynamic:
                dynamic.append(symbol)
        return [*SYMBOLS, *dynamic[:DISCOVERY_MAX_DYNAMIC_SYMBOLS]]

    @staticmethod
    def _is_crypto_symbol(symbol: str) -> bool:
        symbol = str(symbol).strip().upper()
        return "/" in symbol or symbol.endswith("USD") and symbol not in SYMBOLS

    @staticmethod
    def _asset_kind_label(symbol: str, asset_type: str | None = None) -> str:
        asset_type = str(asset_type or "").strip().upper()
        if asset_type:
            return asset_type
        return "CRYPTO" if ResearchLiveBot._is_crypto_symbol(symbol) else "EQUITY/ETF"

    def _load_and_validate_state(self) -> dict:
        if not STATE_FILE.exists():
            s = self._default_state()
            self._save_state(s)
            return s
        try:
            with open(STATE_FILE, "r", encoding="utf-8") as f:
                s = json.load(f)
            s = self._validate_state(s)
            if s.pop("_state_changed_during_validation", False):
                self._save_state(s)
            return s
        except (json.JSONDecodeError, OSError) as exc:
            raise RuntimeError("Stato non leggibile: avvio bloccato per preservare ordini e limiti di rischio") from exc

    def _save_state(self, state: dict | None = None):
        if state is None:
            state = self.state
        tmp = STATE_FILE.with_suffix(".tmp")
        try:
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(state, f, indent=2)
                f.flush()
                os.fsync(f.fileno())
            tmp.replace(STATE_FILE)
        except OSError as exc:
            logger.error("Salvataggio stato fallito: %s", exc)
            raise

    def _ensure_csv_files(self):
        specs = {
            TRADE_LOG_FILE: [
                "timestamp", "mode", "symbol", "action", "qty", "price", "notional",
                "reason", "pnl_realized", "score",
                "atr", "atr_pct", "rsi", "macd_hist", "bb_pct", "vwap",
                "momentum_5", "fast_ma", "slow_ma", "trend_ma",
                "trend_strength_pct", "bar_volatility",
                "volume_ratio", "avg_dollar_volume",
            ],
            SIGNAL_LOG_FILE: [
                "timestamp", "mode", "symbol", "last_price", "signal", "score",
                "fast_ma", "slow_ma", "trend_ma", "vwap",
                "atr", "atr_pct", "rsi", "macd_line", "macd_signal",
                "macd_hist", "bb_upper", "bb_lower", "bb_pct", "momentum_5",
                "score_details",
                "trend_strength_pct", "bar_volatility",
                "volume_ratio", "avg_dollar_volume", "regime_ok", "entry_ok",
                "ml_up_prob", "ml_suggestion", "ml_validation_acc", "ml_samples",
            ],
            EQUITY_LOG_FILE: [
                "timestamp", "mode", "cash", "portfolio_value", "equity",
                "daily_pnl", "weekly_pnl", "open_positions", "market_breadth",
            ],
        }
        for path, cols in specs.items():
            if not path.exists():
                pd.DataFrame(columns=cols).to_csv(path, index=False)

    def append_csv_row(self, path: Path, row: dict):
        row["mode"] = "PAPER" if self.paper else "LIVE"
        columns = list(row.keys())
        if path.exists() and path.stat().st_size > 0:
            try:
                with open(path, "r", encoding="utf-8", newline="") as f:
                    header = next(csv.reader(f), [])
                if header:
                    extras = [c for c in columns if c not in header]
                    columns = header + extras
                    if extras:
                        self._rewrite_csv_header(path, columns)
            except Exception as exc:
                logger.warning("Header CSV non leggibile per %s: %s", path.name, exc)

        pd.DataFrame([row]).reindex(columns=columns).to_csv(
            path, mode="a",
            header=not path.exists() or path.stat().st_size == 0,
            index=False
        )

    def _rewrite_csv_header(self, path: Path, columns: list[str]):
        if not path.exists() or path.stat().st_size == 0:
            return

        try:
            with open(path, "r", encoding="utf-8", newline="") as f:
                rows = list(csv.reader(f))
        except Exception as exc:
            logger.warning("Aggiornamento header CSV fallito per %s: %s", path.name, exc)
            return

        if not rows:
            return

        repaired_rows = []
        width = len(columns)
        for row in rows[1:]:
            if len(row) < width:
                row = row + [""] * (width - len(row))
            elif len(row) > width:
                row = row[:width - 1] + [",".join(row[width - 1:])]
            repaired_rows.append(row)

        tmp = path.with_suffix(path.suffix + ".tmp")
        try:
            with open(tmp, "w", encoding="utf-8", newline="") as f:
                writer = csv.writer(f)
                writer.writerow(columns)
                writer.writerows(repaired_rows)
            tmp.replace(path)
            logger.info("Header CSV aggiornato per %s: %d colonne.", path.name, len(columns))
        except Exception as exc:
            logger.warning("Scrittura header CSV aggiornata fallita per %s: %s", path.name, exc)
            tmp.unlink(missing_ok=True)

    # --------------------------------------------------------
    # Time
    # --------------------------------------------------------

    def now_utc(self) -> datetime:
        return datetime.now(timezone.utc)

    def today_str(self) -> str:
        return self.now_utc().astimezone(ZoneInfo("America/New_York")).date().isoformat()

    def week_str(self) -> str:
        t = self.now_utc().astimezone(ZoneInfo("America/New_York")).date().isocalendar()
        return f"{t.year}-W{t.week:02d}"

    def _auto_reset_daily_pnl(self):
        today = self.today_str()
        if self.state.get("last_date") != today:
            logger.info("Nuovo giorno (%s). Reset daily PnL e consecutive losses.", today)
            self.state["daily_realized_pnl"].setdefault(today, 0.0)
            self.state.setdefault("symbol_daily_realized_pnl", {}).setdefault(today, {})
            self.state["last_date"] = today
            # Reset consecutive losses ogni giorno
            self.state["symbol_losses"] = {s: 0 for s in self._active_symbols()}
            self.state.setdefault("good_gain_alerts", {})
            self.state.setdefault("important_move_alerts", {})
            self._save_state()

    def _connectivity_check_once(self) -> bool:
        alpaca_targets = [("api.alpaca.markets", 443), ("data.alpaca.markets", 443)]

        def can_reach(host: str, port: int) -> bool:
            try:
                with socket.create_connection((host, port), timeout=CONNECTIVITY_CHECK_TIMEOUT_SEC):
                    return True
            except OSError:
                return False

        return all(can_reach(host, port) for host, port in alpaca_targets)

    def has_internet_connection(self) -> bool:
        for attempt in range(1, max(CONNECTIVITY_CONFIRM_ATTEMPTS, 1) + 1):
            if self._connectivity_check_once():
                return True
            if attempt < CONNECTIVITY_CONFIRM_ATTEMPTS:
                time.sleep(CONNECTIVITY_CONFIRM_DELAY_SEC)
        return False

    def _handle_connectivity_exception(self, exc: Exception, context: str) -> bool:
        if not is_connectivity_error(exc):
            return False

        logger.warning(
            "%s: connessione Alpaca/rete non disponibile (%s). Il bot entra in attesa.",
            context,
            exc,
        )
        self.wait_until_connection_restored()
        return True

    def _notify_connection_lost_if_needed(self):
        if self.state.get("connection_status") == "offline":
            return

        now = self.now_utc().isoformat()
        self.state["connection_status"] = "offline"
        self.state["last_connection_loss_at"] = now
        self._save_state()

        mode_label = "PAPER" if self.paper else "LIVE"
        body = "\n".join([
            f"🔴 STOCKBOT · {mode_label} · Connection lost",
            _push_rule(),
            *_push_section("Status", [
                ("State", "Offline"),
                ("Time", now[:19] + " UTC"),
                ("Action", "Trading paused"),
            ]),
        ])
        try:
            pushover_send(body, title="STOCKBOT · Connection lost", priority=1, sound="siren")
        except Exception as exc:
            logger.warning("Notifica perdita connessione non inviata: %s", exc)

    def _notify_connection_restored_if_needed(self):
        if self.state.get("connection_status") != "offline":
            return

        now = self.now_utc().isoformat()
        loss_raw = self.state.get("last_connection_loss_at", "")
        offline_for = "n/d"
        try:
            if loss_raw:
                loss_dt = datetime.fromisoformat(loss_raw)
                offline_for = str(self.now_utc() - loss_dt).split(".")[0]
        except Exception:
            pass

        self.state["connection_status"] = "online"
        self.state["last_connection_restore_at"] = now
        self._save_state()

        mode_label = "PAPER" if self.paper else "LIVE"
        body = "\n".join([
            f"🟢 STOCKBOT · {mode_label} · Connection restored",
            _push_rule(),
            *_push_section("Status", [
                ("State", "Online"),
                ("Time", now[:19] + " UTC"),
                ("Offline", offline_for),
                ("Action", "Bot resumed"),
            ]),
        ])
        try:
            pushover_send(body, title="STOCKBOT · Connection restored", priority=0, sound="magic")
        except Exception as exc:
            logger.warning("Notifica ripristino connessione non inviata: %s", exc)

    def wait_until_connection_restored(self):
        logger.warning("Connessione assente. Il bot entra in attesa finché la rete non torna disponibile.")
        if self.has_internet_connection():
            logger.warning("Errore di rete transitorio: controllo Alpaca riuscito, nessuna notifica offline.")
            return

        self._notify_connection_lost_if_needed()
        notified = False

        while self._running:
            if self.has_internet_connection():
                logger.info("Connessione ripristinata. Il bot riprende automaticamente.")
                self._notify_connection_restored_if_needed()
                return

            if not notified:
                logger.warning("Connessione ancora assente. Nuovo controllo tra %ds.", CONNECTIVITY_WAIT_POLL_SEC)
                notified = True

            deadline = time.monotonic() + CONNECTIVITY_WAIT_POLL_SEC
            while self._running and time.monotonic() < deadline:
                time.sleep(1)

    def _read_csv_safe(self, path: Path) -> pd.DataFrame:
        if path.name in {"equity.csv", "live_equity.csv"}:
            return self._read_equity_csv_safe(path)
        if path.name in {"signals.csv", "live_signals.csv"}:
            repaired = self._read_repaired_csv(path)
            if not repaired.empty:
                return repaired
        try:
            if path.exists() and path.stat().st_size > 0:
                return pd.read_csv(path)
        except Exception as exc:
            logger.warning("Lettura %s fallita: %s", path.name, exc)
            repaired = self._read_repaired_csv(path)
            if not repaired.empty:
                logger.warning("Lettura %s recuperata con parser riparatore.", path.name)
                return repaired
        return pd.DataFrame()

    def _read_repaired_csv(self, path: Path) -> pd.DataFrame:
        if not path.exists() or path.stat().st_size == 0:
            return pd.DataFrame()

        try:
            with open(path, "r", encoding="utf-8", newline="") as f:
                rows = list(csv.reader(f))
        except Exception as exc:
            logger.warning("Parser riparatore %s fallito: %s", path.name, exc)
            return pd.DataFrame()

        if not rows:
            return pd.DataFrame()

        header = rows[0]
        repaired_rows: list[list[str]] = []
        for row in rows[1:]:
            if not row:
                continue
            if len(row) < len(header):
                row = row + [""] * (len(header) - len(row))
            elif len(row) > len(header):
                row = row[:len(header) - 1] + [",".join(row[len(header) - 1:])]
            repaired_rows.append(row)

        try:
            return pd.DataFrame(repaired_rows, columns=header)
        except Exception as exc:
            logger.warning("Ricostruzione generica %s fallita: %s", path.name, exc)
            return pd.DataFrame()

    def _read_equity_csv_safe(self, path: Path) -> pd.DataFrame:
        if not path.exists() or path.stat().st_size == 0:
            return pd.DataFrame()

        try:
            with open(path, "r", encoding="utf-8", newline="") as f:
                rows = list(csv.reader(f))
        except Exception as exc:
            logger.warning("Lettura %s fallita: %s", path.name, exc)
            return pd.DataFrame()

        if not rows:
            return pd.DataFrame()

        header = rows[0]
        data_rows = rows[1:]
        repaired_rows: list[list[str]] = []

        for row in data_rows:
            if not row:
                continue

            if row[-1] in {"PAPER", "LIVE"} and len(row) >= 2 and row[1] not in {"PAPER", "LIVE"}:
                row = [row[0], row[-1], *row[1:-1]]

            if len(row) < len(header):
                row = row + [""] * (len(header) - len(row))
            elif len(row) > len(header):
                row = row[:len(header)]

            repaired_rows.append(row)

        try:
            return pd.DataFrame(repaired_rows, columns=header)
        except Exception as exc:
            logger.warning("Ricostruzione %s fallita: %s", path.name, exc)
            return pd.DataFrame()

    def _filter_day_mode_rows(self, df: pd.DataFrame, day_str: str) -> pd.DataFrame:
        if df.empty or "timestamp" not in df.columns:
            return pd.DataFrame()
        out = df.copy()
        out["timestamp"] = out["timestamp"].astype(str)
        out = out[out["timestamp"].str.startswith(day_str)]
        if "mode" in out.columns:
            out = out[out["mode"] == ("PAPER" if self.paper else "LIVE")]
        return out

    def _mark_investment_started_if_needed(self, account=None):
        if self.state.get("investment_started_at"):
            return

        try:
            account = account or self.get_account()
            self.state["investment_started_at"] = self.now_utc().isoformat()
            self.state["investment_start_equity"] = float(account.equity)
            self.state["investment_start_cash"] = float(account.cash)
            self.state["investment_start_market_value"] = float(account.long_market_value)
            self._save_state()
            logger.info(
                "Baseline investimento salvata: equity=%.2f cash=%.2f mkt=%.2f",
                self.state["investment_start_equity"],
                self.state["investment_start_cash"],
                self.state["investment_start_market_value"],
            )
        except Exception as exc:
            logger.warning("Baseline investimento non salvata: %s", exc)

    def _ensure_today_equity_baselines(self, account=None):
        try:
            account = account or self.get_account()
            self._snapshot_equity_open(float(account.equity))
        except Exception as exc:
            logger.warning("Baseline equity giornaliera non aggiornata: %s", exc)

    def _get_mode_equity_history(self) -> pd.DataFrame:
        equity_df = self._read_csv_safe(EQUITY_LOG_FILE)
        if equity_df.empty or "timestamp" not in equity_df.columns:
            return pd.DataFrame()

        df = equity_df.copy()
        df["timestamp"] = df["timestamp"].astype(str)
        if "mode" in df.columns:
            df = df[df["mode"] == ("PAPER" if self.paper else "LIVE")]
        return df.sort_values("timestamp")

    def _get_first_historical_equity_snapshot(self) -> tuple[str, float] | None:
        df = self._get_mode_equity_history()
        if df.empty or "equity" not in df.columns:
            return None

        vals = pd.to_numeric(df["equity"], errors="coerce")
        valid = df[vals.notna()].copy()
        if valid.empty:
            return None

        first_idx = valid.index[0]
        return str(valid.loc[first_idx, "timestamp"]), float(vals.loc[first_idx])

    def _get_last_historical_equity_snapshot(self) -> tuple[str, float] | None:
        df = self._get_mode_equity_history()
        if df.empty or "equity" not in df.columns:
            return None

        vals = pd.to_numeric(df["equity"], errors="coerce")
        valid = df[vals.notna()].copy()
        if valid.empty:
            return None

        last_idx = valid.index[-1]
        return str(valid.loc[last_idx, "timestamp"]), float(vals.loc[last_idx])

    def _get_day_equity_bounds(self, day_str: str) -> tuple[tuple[str, float], tuple[str, float]] | None:
        df = self._get_mode_equity_history()
        if df.empty or "equity" not in df.columns:
            return None

        df = df[df["timestamp"].str.startswith(day_str)]
        if df.empty:
            return None

        vals = pd.to_numeric(df["equity"], errors="coerce")
        valid = df[vals.notna()].copy()
        if valid.empty:
            return None

        first_idx = valid.index[0]
        last_idx = valid.index[-1]
        first = (str(valid.loc[first_idx, "timestamp"]), float(vals.loc[first_idx]))
        last = (str(valid.loc[last_idx, "timestamp"]), float(vals.loc[last_idx]))
        return first, last

    def _get_previous_day_equity_bounds(self, day_str: str) -> tuple[tuple[str, float], tuple[str, float]] | None:
        df = self._get_mode_equity_history()
        if df.empty or "equity" not in df.columns:
            return None

        previous_days = sorted({ts[:10] for ts in df["timestamp"].astype(str) if ts[:10] < day_str})
        if not previous_days:
            return None
        return self._get_day_equity_bounds(previous_days[-1])

    def _initial_equity_context(self, current_equity: float | None = None) -> dict | None:
        """
        Ritorna il riferimento più utile per capire il guadagno/perdita
        rispetto al capitale iniziale monitorato dal bot.
        """
        first_snapshot = self._get_first_historical_equity_snapshot()
        if first_snapshot:
            started_at, start_equity = first_snapshot
            source = "history"
        else:
            start_equity = self.state.get("investment_start_equity")
            started_at = self.state.get("investment_started_at")
            source = "state"
            if not start_equity:
                return None

        try:
            start_equity = float(start_equity)
            if start_equity <= 0:
                return None
            if current_equity is None:
                current_equity = float(self.get_account().equity)
            delta = float(current_equity) - start_equity
            pct = delta / start_equity * 100.0
            return {
                "started_at": str(started_at or ""),
                "source": source,
                "start_equity": start_equity,
                "current_equity": float(current_equity),
                "delta": delta,
                "pct": pct,
            }
        except Exception as exc:
            logger.debug("Contesto equity iniziale non disponibile: %s", exc)
            return None

    def _investment_comparison_lines(self) -> list[str]:
        first_snapshot = self._get_first_historical_equity_snapshot()
        if not first_snapshot:
            return [
                "Confronto da inizio investimento:",
                "  Non disponibile: nessun valore equity ancora registrato nello storico.",
            ]

        try:
            account = self.get_account()
            current_equity = float(account.equity)
            current_cash = float(account.cash)
            current_mkt = float(account.long_market_value)
            initial_ctx = self._initial_equity_context(current_equity)
            started_at, start_equity = first_snapshot
            reference_label = "Prima equity storica"
            if initial_ctx:
                started_at = initial_ctx["started_at"] or started_at
                start_equity = initial_ctx["start_equity"]
                reference_label = "Prima equity log" if initial_ctx["source"] == "history" else "Equity iniziale bot"
            delta_equity = current_equity - start_equity
            delta_pct = (delta_equity / start_equity * 100.0) if start_equity else 0.0
            last_hist = self._get_last_historical_equity_snapshot()
            return [
                "Confronto da inizio investimento:",
                f"  Riferimento         : {str(started_at)[:19]} UTC",
                f"  {reference_label:21s}: {start_equity:.2f}$",
                (
                    f"  Ultimo storico      : {str(last_hist[0])[:19]} UTC | {last_hist[1]:.2f}$"
                    if last_hist else
                    "  Ultimo storico      : non disponibile"
                ),
                f"  Broker equity ora   : {current_equity:.2f}$",
                f"  Broker ora vs start : {delta_equity:+.2f}$ ({delta_pct:+.2f}%)",
                f"  Broker cash ora     : {current_cash:.2f}$",
                f"  Broker market value : {current_mkt:.2f}$",
            ]
        except Exception as exc:
            return [
                "Confronto da inizio investimento:",
                f"  Non disponibile: errore lettura account ({exc})",
            ]

    def _economic_snapshot_lines(self, day_str: str) -> list[str]:
        try:
            account = self.get_account()
            snapshot_ts = self.now_utc().isoformat()
            current_equity = float(account.equity)
            current_cash = float(account.cash)
            current_mkt = float(account.long_market_value)
            open_positions = self.get_open_positions_count()
        except Exception as exc:
            return [
                "Snapshot broker corrente:",
                f"  Non disponibile: errore lettura account ({exc})",
            ]

        lines = [
            "Snapshot broker corrente:",
            f"  Timestamp broker read : {snapshot_ts[:19]} UTC",
            f"  Broker equity ora     : {current_equity:.2f}$",
            f"  Broker cash ora       : {current_cash:.2f}$",
            f"  Broker market value   : {current_mkt:.2f}$",
            f"  Posizioni aperte ora  : {open_positions}",
        ]

        day_bounds = self._get_day_equity_bounds(day_str)
        if day_bounds:
            (first_ts, day_first), (last_ts, day_last) = day_bounds
            day_delta = day_last - day_first
            day_pct = (day_delta / day_first * 100.0) if day_first else 0.0
            lines.append("")
            lines.append("Data log equity:")
            lines.append(f"  Primo valore log giorno : {day_first:.2f}$ ({str(first_ts)[11:19]} UTC)")
            lines.append(f"  Ultimo valore log giorno: {day_last:.2f}$ ({str(last_ts)[11:19]} UTC)")
            lines.append(f"  Delta log giornata      : {day_delta:+.2f}$ ({day_pct:+.2f}%)")
            if abs(current_equity - day_last) > 0.01:
                diff = current_equity - day_last
                lines.append(f"  Broker ora vs ultimo log: {diff:+.2f}$")

        prev_day_bounds = self._get_previous_day_equity_bounds(day_str)
        if day_bounds and prev_day_bounds:
            (_, _), (prev_last_ts, prev_last) = prev_day_bounds
            (_, _), (_, day_last) = day_bounds
            vs_prev_delta = day_last - prev_last
            vs_prev_pct = (vs_prev_delta / prev_last * 100.0) if prev_last else 0.0
            lines.append(f"  Ultimo log ieri         : {prev_last:.2f}$ ({str(prev_last_ts)[:10]})")
            lines.append(f"  Log oggi vs ieri        : {vs_prev_delta:+.2f}$ ({vs_prev_pct:+.2f}%)")

        return lines

    def _build_market_close_push_message(
        self,
        day_str: str,
        include_ml: bool = True,
        refresh_ml: bool = True,
    ) -> str:
        trades_df = self._filter_day_mode_rows(self._read_csv_safe(TRADE_LOG_FILE), day_str)
        sells_df = trades_df[trades_df["action"].isin(["SELL", "SELL_PARTIAL", "COVER", "COVER_PARTIAL"])] if not trades_df.empty and "action" in trades_df.columns else pd.DataFrame()

        pnl_series = pd.to_numeric(sells_df["pnl_realized"], errors="coerce").dropna() if not sells_df.empty and "pnl_realized" in sells_df.columns else pd.Series(dtype=float)
        closed_trades = len(pnl_series)
        total_pnl = float(pnl_series.sum()) if not pnl_series.empty else 0.0
        wins = int((pnl_series > 0).sum()) if not pnl_series.empty else 0
        win_rate = (wins / closed_trades * 100.0) if closed_trades else 0.0

        first_hist = self._get_first_historical_equity_snapshot()
        last_hist = self._get_last_historical_equity_snapshot()
        total_line = "Delta totale n/d"
        if first_hist and last_hist:
            total_delta = last_hist[1] - first_hist[1]
            total_pct = (total_delta / first_hist[1] * 100.0) if first_hist[1] else 0.0
            total_line = f"Delta totale {total_delta:+.2f}$ ({total_pct:+.2f}%)"

        day_bounds = self._get_day_equity_bounds(day_str)
        day_line = "Delta giornata n/d"
        if day_bounds:
            (_, day_first), (_, day_last) = day_bounds
            day_delta = day_last - day_first
            day_pct = (day_delta / day_first * 100.0) if day_first else 0.0
            day_line = f"Delta giornata {day_delta:+.2f}$ ({day_pct:+.2f}%)"

        vs_yesterday_line = "Oggi vs ieri n/d"
        prev_day_bounds = self._get_previous_day_equity_bounds(day_str)
        if day_bounds and prev_day_bounds:
            (_, _), (_, day_last) = day_bounds
            (_, _), (_, prev_last) = prev_day_bounds
            prev_delta = day_last - prev_last
            prev_pct = (prev_delta / prev_last * 100.0) if prev_last else 0.0
            vs_yesterday_line = f"Oggi vs ieri {prev_delta:+.2f}$ ({prev_pct:+.2f}%)"

        equity_line = "Broker equity n/d"
        last_log_line = "Last log n/d"
        if last_hist:
            last_log_line = f"Last log {last_hist[1]:.2f}$"

        cash_line = "Cash    n/d"
        exposure_line = "Exposure n/d"
        positions_line = "Open pos n/d"
        breadth_line = "Breadth n/d"
        initial_rows = [("Initial", "n/d"), ("P/L", "n/d")]
        try:
            account = self.get_account()
            equity = float(account.equity)
            cash = float(account.cash)
            market_value = float(account.long_market_value)
            exposure_pct = self.get_total_exposure_pct() * 100.0
            positions_count = self.get_open_positions_count()
            breadth = self.compute_market_breadth() * 100.0 if include_ml and refresh_ml else None
            equity_line = f"Broker equity {_money(equity)}"
            cash_line = f"Cash {_money(cash)}"
            exposure_line = f"Exposure {exposure_pct:.1f}% · MV {_money(market_value)}"
            positions_line = f"Open positions {positions_count}/{self.P['MAX_SIMULTANEOUS_POSITIONS']}"
            if breadth is not None:
                breadth_line = f"Market breadth {breadth:.0f}%"
            initial_ctx = self._initial_equity_context(equity)
            if initial_ctx:
                initial_rows = [
                    ("Start", _money(initial_ctx["start_equity"])),
                    ("Now", _money(initial_ctx["current_equity"])),
                    ("P/L", f"{_signed_money(initial_ctx['delta'])} ({_signed_pct(initial_ctx['pct'])})"),
                    ("Since", str(initial_ctx["started_at"])[:10] or "n/d"),
                ]
        except Exception as exc:
            logger.debug("Push summary: account context non disponibile: %s", exc)

        mode_label = "PAPER" if self.paper else "LIVE"
        status_value = total_pnl
        if day_bounds:
            (_, day_first), (_, day_last) = day_bounds
            status_value = day_last - day_first
        lines = [
            f"{_status_dot(status_value)} STOCKBOT · {mode_label} · {day_str}",
            _push_rule(),
            *_push_section("Portfolio", [
                ("Broker", equity_line.replace("Broker equity", "").strip()),
                ("Cash", cash_line.replace("Cash", "").strip()),
                ("Expo", exposure_line.replace("Exposure", "").strip()),
                ("Pos", positions_line.replace("Open positions", "").strip()),
            ]),
            "",
            *_push_section("Initial Equity", initial_rows),
            "",
            *_push_section("Performance", [
                ("Log day", day_line.replace("Delta giornata", "").strip()),
                ("Log prev", vs_yesterday_line.replace("Oggi vs ieri", "").strip()),
                ("Log start", total_line.replace("Delta totale", "").strip()),
                ("Last log", last_log_line.replace("Last log", "").strip()),
                ("Realized", _signed_money(total_pnl)),
            ]),
            "",
            *_push_section("Activity", [
                ("Trades", str(closed_trades)),
                ("Win rate", f"{win_rate:.1f}%"),
                ("Breadth", breadth_line.replace("Market breadth", "").strip()),
            ]),
        ]
        if include_ml:
            lines.extend([
                "",
                *self._ml_outlook_push_lines(refresh=refresh_ml),
                "",
                *self._dynamic_watchlist_push_lines(),
                "",
                *self._ml_discovery_push_lines(),
            ])
        return "\n".join(lines)

    def _build_fast_startup_push_message(self) -> str:
        mode_label = "PAPER" if self.paper else "LIVE"
        day_str = self.today_str()
        last_hist = self._get_last_historical_equity_snapshot()
        first_hist = self._get_first_historical_equity_snapshot()

        equity_df = self._get_mode_equity_history()
        latest_row = None
        if not equity_df.empty:
            latest_row = equity_df.iloc[-1]

        equity = float(last_hist[1]) if last_hist else 0.0
        cash = "n/d"
        market_value = "n/d"
        positions = "n/d"
        if latest_row is not None:
            try:
                cash = _money(float(latest_row.get("cash", 0.0)))
                market_value = _money(float(latest_row.get("market_value", 0.0)))
                positions = str(int(float(latest_row.get("open_positions", 0))))
            except Exception:
                pass

        market_rows = [
            ("Market", "n/d"),
            ("Trading", "In attesa dati Alpaca"),
        ]
        try:
            clock = self.trading_client.get_clock()
            now = self.now_utc()
            if bool(clock.is_open):
                seconds_to_close = max((clock.next_close - now).total_seconds(), 0.0)
                market_rows = [
                    ("Market", "APERTO"),
                    ("Next", f"chiusura {clock.next_close.strftime('%Y-%m-%d %H:%M UTC')}"),
                    ("Remain", _compact_duration(seconds_to_close)),
                    ("Trading", "attivo"),
                ]
            else:
                seconds_to_open = max((clock.next_open - now).total_seconds(), 0.0)
                market_rows = [
                    ("Market", "CHIUSO"),
                    ("Next", f"apertura {clock.next_open.strftime('%Y-%m-%d %H:%M UTC')}"),
                    ("Wait", _compact_duration(seconds_to_open)),
                    ("Trading", "in pausa fino all'apertura"),
                ]
        except Exception as exc:
            logger.warning("Stato mercato non disponibile nel report avvio: %s", exc)

        initial_rows = [("Start", "n/d"), ("Now", _money(equity) if last_hist else "n/d"), ("P/L", "n/d")]
        if first_hist and last_hist:
            delta = last_hist[1] - first_hist[1]
            pct = delta / first_hist[1] * 100.0 if first_hist[1] else 0.0
            initial_rows = [
                ("Start", _money(first_hist[1])),
                ("Now", _money(last_hist[1])),
                ("P/L", f"{_signed_money(delta)} ({_signed_pct(pct)})"),
                ("Since", str(first_hist[0])[:10]),
            ]

        lines = [
            f"🟢 STOCKBOT · {mode_label} · Bot online",
            _push_rule(),
            *_push_section("Portfolio", [
                ("Equity", _money(equity) if last_hist else "n/d"),
                ("Cash", cash),
                ("MV", market_value),
                ("Pos", f"{positions}/{self.P['MAX_SIMULTANEOUS_POSITIONS']}"),
            ]),
            "",
            *_push_section("Initial", initial_rows),
            "",
            *_push_section("Market", market_rows),
            "",
            *_push_section("Status", [
                ("Time", self.now_utc().strftime("%H:%M UTC")),
                ("Action", "Main loop starting"),
                ("ML", "outlook dopo primo ciclo"),
            ]),
            "",
            *self._ml_outlook_push_lines(refresh=False),
            "",
            *self._dynamic_watchlist_push_lines(),
            "",
            *self._ml_discovery_push_lines(),
        ]
        return "\n".join(lines)

    def _build_market_closed_push_message(self) -> str:
        mode_label = "PAPER" if self.paper else "LIVE"
        rows = [
            ("Market", "CHIUSO"),
            ("Next", "n/d"),
            ("Wait", "n/d"),
            ("Trading", "in pausa"),
        ]
        try:
            clock = self.trading_client.get_clock()
            now = self.now_utc()
            seconds_to_open = max((clock.next_open - now).total_seconds(), 0.0)
            rows = [
                ("Market", "CHIUSO"),
                ("Next", f"apertura {clock.next_open.strftime('%Y-%m-%d %H:%M UTC')}"),
                ("Wait", _compact_duration(seconds_to_open)),
                ("Trading", "nessun ordine fino all'apertura"),
            ]
        except Exception as exc:
            logger.warning("Stato mercato chiuso non disponibile: %s", exc)

        return "\n".join([
            f"⚪️ STOCKBOT · {mode_label} · Market closed",
            _push_rule(),
            *_push_section("Status", rows),
        ])

    def _emit_good_gain_alert_if_due(self):
        day_str = self.today_str()
        day_bounds = self._get_day_equity_bounds(day_str)
        if not day_bounds:
            return

        (_, day_first), (_, day_last) = day_bounds
        if not day_first:
            return

        day_pct = (day_last - day_first) / day_first * 100.0
        if day_pct < GOOD_GAIN_ALERT_THRESHOLD_PCT:
            return

        bucket = int((day_pct - GOOD_GAIN_ALERT_THRESHOLD_PCT) // GOOD_GAIN_ALERT_STEP_PCT)
        alerts = self.state.setdefault("good_gain_alerts", {})
        last_bucket = alerts.get(day_str, -1)
        if bucket <= last_bucket:
            return

        alerts[day_str] = bucket
        self._save_state()

        logger.info(
            "Buon guadagno rilevato: giorno=%s delta=%+.2f%% bucket=%d",
            day_str, day_pct, bucket,
        )

        (_, day_first), (_, day_last) = day_bounds
        delta = day_last - day_first
        mode_label = "PAPER" if self.paper else "LIVE"
        report = "\n".join([
            f"{_status_dot(delta)} {mode_label} · {day_str}",
            f"Equity  {_money(day_last)}",
            f"Day     {_signed_money(delta)} ({_signed_pct(day_pct)})",
        ])

        try:
            pushover_send_report(report, title="Gain alert", priority=1, sound="cashregister")
        except Exception as exc:
            logger.warning("Notifica buon guadagno non inviata: %s", exc)

    def _movement_bucket(self, abs_pct: float, threshold_pct: float, step_pct: float) -> int | None:
        if abs_pct < threshold_pct:
            return None
        return int((abs_pct - threshold_pct) // step_pct)

    def _emit_important_movement_alerts_if_due(self, account=None):
        """Invia alert su movimenti importanti di portafoglio o singole posizioni."""
        day_str = self.today_str()
        account = account or self.get_account()
        current_equity = float(account.equity)
        day_open_equity = float(self.state.get("equity_at_day_open", {}).get(day_str, current_equity) or current_equity)

        day_alerts = self.state.setdefault("important_move_alerts", {}).setdefault(day_str, {})
        messages: list[str] = []

        if day_open_equity > 0:
            equity_delta = current_equity - day_open_equity
            equity_pct = equity_delta / day_open_equity * 100.0
            equity_bucket = self._movement_bucket(
                abs(equity_pct),
                IMPORTANT_PORTFOLIO_MOVE_THRESHOLD_PCT,
                IMPORTANT_PORTFOLIO_MOVE_STEP_PCT,
            )

            if equity_bucket is not None and abs(equity_delta) >= IMPORTANT_PORTFOLIO_MOVE_ABS_USD:
                direction = "gain" if equity_delta > 0 else "loss"
                key = f"portfolio_{direction}_bucket"
                if equity_bucket > int(day_alerts.get(key, -1)):
                    day_alerts[key] = equity_bucket
                    label = "Portfolio"
                    messages.append(
                        f"{_status_dot(equity_delta)} {label}\n"
                        f"Equity  {_money(current_equity)}\n"
                        f"Move    {_signed_money(equity_delta)} ({_signed_pct(equity_pct)})"
                    )

        position_alerts = day_alerts.setdefault("positions", {})
        for pos in self.get_all_positions():
            symbol = str(getattr(pos, "symbol", "") or "UNKNOWN")
            try:
                unrealized_pl = float(getattr(pos, "unrealized_pl", 0.0) or 0.0)
                raw_plpc = getattr(pos, "unrealized_plpc", 0.0) or 0.0
                unrealized_pct = float(raw_plpc) * 100.0
                qty = float(getattr(pos, "qty", 0.0) or 0.0)
                market_value = float(getattr(pos, "market_value", 0.0) or 0.0)
            except (TypeError, ValueError):
                continue

            pos_bucket = self._movement_bucket(
                abs(unrealized_pct),
                IMPORTANT_POSITION_MOVE_THRESHOLD_PCT,
                IMPORTANT_POSITION_MOVE_STEP_PCT,
            )
            if pos_bucket is None or abs(unrealized_pl) < IMPORTANT_POSITION_MOVE_ABS_USD:
                continue

            direction = "gain" if unrealized_pl > 0 else "loss"
            per_symbol = position_alerts.setdefault(symbol, {})
            key = f"{direction}_bucket"
            if pos_bucket <= int(per_symbol.get(key, -1)):
                continue

            per_symbol[key] = pos_bucket
            label = symbol
            messages.append(
                f"{_status_dot(unrealized_pl)} {label}\n"
                f"PnL     {_signed_money(unrealized_pl)} ({_signed_pct(unrealized_pct)})\n"
                f"Size    {qty:.3f} · {_money(market_value)}"
            )

        if not messages:
            return

        self._save_state()
        mode_label = "PAPER" if self.paper else "LIVE"
        body = f"{mode_label} · {day_str}\n\n" + "\n\n".join(messages)
        logger.warning("\n%s", body)

        try:
            priority = 1 if any("🔴" in msg for msg in messages) else 0
            sound = "siren" if priority == 1 else "cashregister"
            pushover_send_report(body, title="Move alert", priority=priority, sound=sound)
        except Exception as exc:
            logger.warning("Notifica movimento importante non inviata: %s", exc)

    def _build_market_close_report(
        self,
        day_str: str | None = None,
        title: str = "RESOCONTO FINE MERCATO",
        include_investment_comparison: bool = True,
        include_predictions: bool = True,
        refresh_predictions: bool = True,
    ) -> str | None:
        day_str = day_str or self.today_str()
        mode_label = "PAPER" if self.paper else "LIVE"

        trades_df = self._filter_day_mode_rows(self._read_csv_safe(TRADE_LOG_FILE), day_str)
        equity_df = self._filter_day_mode_rows(self._read_csv_safe(EQUITY_LOG_FILE), day_str)
        signals_df = self._filter_day_mode_rows(self._read_csv_safe(SIGNAL_LOG_FILE), day_str)

        buys_df = trades_df[trades_df["action"].isin(["BUY", "SHORT"])] if not trades_df.empty and "action" in trades_df.columns else pd.DataFrame()
        sells_df = trades_df[trades_df["action"].isin(["SELL", "SELL_PARTIAL", "COVER", "COVER_PARTIAL"])] if not trades_df.empty and "action" in trades_df.columns else pd.DataFrame()

        def _num(df: pd.DataFrame, col: str) -> pd.Series:
            if df.empty or col not in df.columns:
                return pd.Series(dtype=float)
            return pd.to_numeric(df[col], errors="coerce").dropna()

        pnl_series = _num(sells_df, "pnl_realized")
        pnls = pnl_series.tolist()
        wins = [p for p in pnls if p > 0]
        losses = [p for p in pnls if p <= 0]
        total_pnl = float(sum(pnls)) if pnls else 0.0
        closed_trades = len(pnls)
        win_rate = (len(wins) / closed_trades * 100.0) if closed_trades else 0.0
        avg_win = (sum(wins) / len(wins)) if wins else 0.0
        avg_loss = (sum(losses) / len(losses)) if losses else 0.0

        equity_log_open = None
        equity_log_close = None
        daily_pnl_snapshot = None
        open_positions_close = None
        if not equity_df.empty:
            eq_vals = _num(equity_df, "equity")
            if not eq_vals.empty:
                equity_log_open = float(eq_vals.iloc[0])
                equity_log_close = float(eq_vals.iloc[-1])
            daily_vals = _num(equity_df, "daily_pnl")
            if not daily_vals.empty:
                daily_pnl_snapshot = float(daily_vals.iloc[-1])
            pos_vals = _num(equity_df, "open_positions")
            if not pos_vals.empty:
                open_positions_close = int(round(float(pos_vals.iloc[-1])))

        signals_count = len(signals_df) if not signals_df.empty else 0
        buy_signals = 0
        sell_signals = 0
        hold_signals = 0
        if not signals_df.empty and "signal" in signals_df.columns:
            sig = signals_df["signal"].astype(str)
            buy_signals = int((sig == "BUY").sum())
            sell_signals = int((sig == "SELL").sum())
            hold_signals = int((sig == "HOLD").sum())

        traded_symbols = []
        if not trades_df.empty and "symbol" in trades_df.columns:
            traded_symbols = sorted(set(trades_df["symbol"].astype(str)))

        lines = [
            "=" * 60,
            f"{title} — {day_str} [{mode_label}]",
            "=" * 60,
            f"Ingressi eseguiti      : {len(buys_df)}",
            f"Trade chiusi           : {closed_trades} ({len(wins)}W / {len(losses)}L)",
            f"Win rate               : {win_rate:.1f}%",
            f"PnL realizzato         : {total_pnl:+.2f}$",
            f"Avg win                : {avg_win:+.2f}$",
            f"Avg loss               : {avg_loss:+.2f}$",
            f"Segnali elaborati      : {signals_count} (BUY={buy_signals} SELL={sell_signals} HOLD={hold_signals})",
            f"Simboli tradati        : {', '.join(traded_symbols) if traded_symbols else 'nessuno'}",
        ]

        lines.append("")
        lines.extend(self._economic_snapshot_lines(day_str))
        if include_predictions:
            lines.append("")
            lines.append("Outlook ML sui simboli del bot:")
            try:
                for label, value in self._prediction_report_rows(refresh=refresh_predictions):
                    lines.append(f"  {label:6s} {value}")
            except Exception as exc:
                logger.warning("Outlook ML non disponibile nel report: %s", exc)
                lines.append("  n/d    predizioni temporaneamente non disponibili")
            lines.append("Watchlist dinamica attuale:")
            try:
                for label, value in self._dynamic_watchlist_report_rows():
                    lines.append(f"  {label:10s} {value}")
            except Exception as exc:
                logger.warning("Watchlist dinamica non disponibile nel report: %s", exc)
                lines.append("  n/d        watchlist dinamica temporaneamente non disponibile")
            lines.append("Scansione candidati Alpaca:")
            try:
                for label, value in self._discovery_report_rows():
                    lines.append(f"  {label:6s} {value}")
            except Exception as exc:
                logger.warning("Scansione candidati non disponibile nel report: %s", exc)
                lines.append("  n/d    candidati temporaneamente non disponibili")

        if equity_log_open is not None and equity_log_close is not None:
            lines.append(f"Equity log open/close  : {equity_log_open:.2f}$ -> {equity_log_close:.2f}$")
            equity_delta = equity_log_close - equity_log_open
            equity_delta_pct = (equity_delta / equity_log_open * 100.0) if equity_log_open else 0.0
            lines.append(f"Variazione equity log  : {equity_delta:+.2f}$ ({equity_delta_pct:+.2f}%)")
        if daily_pnl_snapshot is not None:
            lines.append(f"Daily PnL realizzato   : {daily_pnl_snapshot:+.2f}$")
        if open_positions_close is not None:
            lines.append(f"Posizioni aperte log   : {open_positions_close}")

        if include_investment_comparison:
            lines.append("")
            lines.extend(self._investment_comparison_lines())

        if not sells_df.empty:
            lines.append("")
            lines.append("Breakdown per lato:")

            side_frames = {
                "LONG": sells_df[sells_df["action"].isin(["SELL", "SELL_PARTIAL"])].copy(),
                "SHORT": sells_df[sells_df["action"].isin(["COVER", "COVER_PARTIAL"])].copy(),
            }

            for side_name, side_df in side_frames.items():
                if side_df.empty:
                    lines.append(f"  {side_name:5s} trades=0 pnl=+0.00$ win_rate=0.0%")
                    continue
                side_pnls = _num(side_df, "pnl_realized")
                side_vals = side_pnls.tolist()
                side_wins = sum(1 for p in side_vals if p > 0)
                side_total = float(sum(side_vals)) if side_vals else 0.0
                side_wr = (side_wins / len(side_vals) * 100.0) if side_vals else 0.0
                lines.append(
                    f"  {side_name:5s} trades={len(side_vals):3d} "
                    f"pnl={side_total:+.2f}$ win_rate={side_wr:.1f}%"
                )

            if "symbol" in sells_df.columns and "pnl_realized" in sells_df.columns:
                lines.append("")
                lines.append("Breakdown per simbolo:")
                symbol_df = sells_df.copy()
                symbol_df["pnl_realized"] = pd.to_numeric(symbol_df["pnl_realized"], errors="coerce")
                for symbol, grp in symbol_df.groupby("symbol"):
                    vals = grp["pnl_realized"].dropna().tolist()
                    if not vals:
                        continue
                    wins_n = sum(1 for p in vals if p > 0)
                    wr = wins_n / len(vals) * 100.0
                    lines.append(
                        f"  {str(symbol):6s} trades={len(vals):3d} "
                        f"pnl={sum(vals):+8.2f}$ win_rate={wr:5.1f}%"
                    )

            if "reason" in sells_df.columns and "pnl_realized" in sells_df.columns:
                lines.append("")
                lines.append("Breakdown per exit reason:")
                reason_df = sells_df.copy()
                reason_df["pnl_realized"] = pd.to_numeric(reason_df["pnl_realized"], errors="coerce")
                reason_stats = []
                for reason, grp in reason_df.groupby("reason"):
                    vals = grp["pnl_realized"].dropna().tolist()
                    if not vals:
                        continue
                    reason_stats.append((sum(vals), str(reason), len(vals), sum(1 for p in vals if p > 0)))

                for total_reason_pnl, reason, n_reason, wins_reason in sorted(reason_stats, key=lambda x: x[0]):
                    wr = wins_reason / n_reason * 100.0 if n_reason else 0.0
                    lines.append(
                        f"  {reason:20s} trades={n_reason:3d} "
                        f"pnl={total_reason_pnl:+8.2f}$ win_rate={wr:5.1f}%"
                    )

            lines.append("")
            lines.append("Ultime chiusure:")
            tail = sells_df.tail(5)
            for _, row in tail.iterrows():
                qty = float(row["qty"]) if "qty" in row and pd.notna(row["qty"]) else 0.0
                price = float(row["price"]) if "price" in row and pd.notna(row["price"]) else 0.0
                pnl = float(row["pnl_realized"]) if "pnl_realized" in row and pd.notna(row["pnl_realized"]) else 0.0
                lines.append(
                    f"  {str(row.get('timestamp', ''))[:19]} "
                    f"{str(row.get('symbol', '')):6s} "
                    f"{str(row.get('action', '')):12s} "
                    f"{str(row.get('reason', '')):20s} "
                    f"qty={qty:.3f} @ {price:.2f} pnl={pnl:+.2f}$"
                )

        lines.append("=" * 60)
        return "\n".join(lines)

    def _day_has_reportable_activity(self, day_str: str) -> bool:
        if self.state.get("market_open_seen_date") == day_str:
            return True
        # Uno snapshot equity può essere scritto anche a bot appena avviato
        # mentre il mercato è già chiuso; non basta per generare un report
        # di fine giornata. Servono mercato visto aperto, trade o segnali.
        for path in (TRADE_LOG_FILE, SIGNAL_LOG_FILE):
            df = self._filter_day_mode_rows(self._read_csv_safe(path), day_str)
            if not df.empty:
                return True
        return False

    def _send_market_close_push(self, report_day: str) -> bool:
        try:
            push_report = self._build_market_close_push_message(report_day)
            sent = pushover_send_report(push_report, title="Market close", sound="pushover")
            if not sent:
                raise RuntimeError("Pushover non ha confermato l'invio del report Market close.")
            self.state["last_market_close_push_date"] = report_day
            self.state["last_market_close_push_failed_date"] = ""
            self._save_state()
            return True
        except Exception as exc:
            self.state["last_market_close_push_failed_date"] = report_day
            self._save_state()
            logger.warning("Notifica fine mercato non inviata: %s", exc)
            return False

    def _emit_market_close_report_once(self):
        report_day = self.today_str()
        if self.state.get("last_market_close_report_date") == report_day:
            self._emit_market_closed_notice()
            return
        if not self._day_has_reportable_activity(report_day):
            logger.info("Mercato chiuso: nessun report di chiusura per %s perché oggi non ci sono attività.", report_day)
            return
        self._append_report_equity_snapshot()
        try:
            report = self._build_market_close_report(report_day)
        except Exception as exc:
            logger.exception("Report di fine mercato non costruito: %s", exc)
            return
        if not report:
            logger.info("Fine mercato %s: nessuna attività registrata oggi.", report_day)
            return

        logger.info("\n%s", report)
        try:
            with open(REPORT_FILE, "a", encoding="utf-8") as f:
                f.write(report + "\n\n")
        except OSError as exc:
            logger.error("Report di fine mercato non salvato: %s", exc)

        self._emit_market_closed_notice(force=True)
        self.state["last_market_close_report_date"] = report_day
        self.state["last_session_report_date"] = report_day
        self.state["last_market_close_push_date"] = report_day
        self._save_state()

    def _emit_market_open_report_once(self):
        report_day = self.today_str()
        if self.state.get("last_market_open_report_date") == report_day:
            return

        self.state["last_market_open_report_date"] = report_day
        self.state["market_open_seen_date"] = report_day
        self.state["last_so_far_report_at"] = self.now_utc().isoformat()
        self._save_state()

        self._append_report_equity_snapshot()
        report = self._build_market_close_report(
            report_day,
            title="REPORT INIZIO GIORNATA",
            include_investment_comparison=True,
            include_predictions=True,
            refresh_predictions=False,
        )

        if not report:
            logger.info("Inizio giornata %s: nessuna attività registrata oggi.", report_day)
            return

        logger.info("\n%s", report)
        try:
            with open(REPORT_FILE, "a", encoding="utf-8") as f:
                f.write(report + "\n\n")
        except OSError as exc:
            logger.error("Report di inizio giornata non salvato: %s", exc)

        try:
            push_report = self._build_market_close_push_message(
                report_day,
                include_ml=True,
                refresh_ml=False,
            )
            pushover_send_report(push_report, title="Market open", sound="pushover")
            self._pending_prediction_reports["Market open outlook"] = report_day
        except Exception as exc:
            logger.warning("Notifica inizio mercato non inviata: %s", exc)

    def _emit_startup_report(self):
        now = self.now_utc()
        last_push_raw = self.state.get("last_startup_push_at", "")
        if last_push_raw:
            try:
                last_push_dt = datetime.fromisoformat(last_push_raw)
                age = (now - last_push_dt).total_seconds()
                if age < STARTUP_REPORT_MIN_INTERVAL_SEC:
                    logger.info(
                        "Report avvio saltato: già inviato %.1f minuti fa.",
                        age / 60.0,
                    )
                    self.state["last_startup_report_at"] = now.isoformat()
                    self._save_state()
                    return
            except Exception:
                pass

        self.state["last_startup_report_at"] = now.isoformat()
        self.state["last_so_far_report_at"] = now.isoformat()
        self._save_state()

        try:
            try:
                clock = self.trading_client.get_clock()
                if not bool(clock.is_open):
                    self._emit_market_closed_notice(now=now)
                    return
            except Exception as exc:
                logger.warning("Controllo mercato in avvio non disponibile: %s", exc)

            report = self._build_fast_startup_push_message()
            logger.info("\n%s", report)
            try:
                with open(REPORT_FILE, "a", encoding="utf-8") as f:
                    f.write(report + "\n\n")
            except OSError as exc:
                logger.error("Report di avvio non salvato: %s", exc)
            sent = pushover_send_report(report, title="Bot online", sound="pushover")
            if sent:
                self.state["last_startup_push_at"] = now.isoformat()
                self._pending_prediction_reports["Bot online outlook"] = self.today_str()
            else:
                logger.warning("Report avvio non confermato da Pushover.")
            self._save_state()
        except OSError as exc:
            logger.error("Report avvio bot non salvato: %s", exc)
        except Exception as exc:
            logger.warning("Notifica avvio bot non inviata: %s", exc)

    def _emit_market_closed_notice(self, now: datetime | None = None, force: bool = False):
        now = now or self.now_utc()
        last_raw = self.state.get("last_market_closed_notice_at", "")
        if last_raw and not force:
            try:
                last_dt = datetime.fromisoformat(last_raw)
                age = (now - last_dt).total_seconds()
                if age < MARKET_CLOSED_NOTICE_INTERVAL_SEC:
                    logger.info(
                        "Avviso mercato chiuso saltato: già inviato %.1f minuti fa.",
                        age / 60.0,
                    )
                    return
            except Exception:
                pass

        report = self._build_market_closed_push_message()
        logger.info("\n%s", report)
        sent = pushover_send_report(report, title="Market closed", sound="pushover")
        if sent:
            self.state["last_market_closed_notice_at"] = now.isoformat()
        else:
            logger.warning("Avviso mercato chiuso non confermato da Pushover.")
        self._save_state()

    def _emit_pending_prediction_reports_if_ready(self):
        if not self._pending_prediction_reports:
            return

        if not self._cached_prediction_rows(limit=1):
            return

        for title, report_day in list(self._pending_prediction_reports.items()):
            try:
                push_report = self._build_market_close_push_message(
                    report_day,
                    include_ml=True,
                    refresh_ml=False,
                )
                pushover_send_report(push_report, title=title, sound="pushover")
                self._pending_prediction_reports.pop(title, None)
            except Exception as exc:
                logger.warning("Notifica outlook differita non inviata: %s", exc)

    def _emit_so_far_report_if_due(self, force: bool = False):
        now = self.now_utc()
        last_raw = self.state.get("last_so_far_report_at")

        if last_raw and not force:
            try:
                last_dt = datetime.fromisoformat(last_raw)
                if (now - last_dt).total_seconds() < SO_FAR_REPORT_INTERVAL_SEC:
                    return
            except Exception:
                pass

        self._append_report_equity_snapshot()
        report = self._build_market_close_report(
            self.today_str(),
            title="REPORT 8 ORE SITUAZIONE ECONOMICA",
            include_investment_comparison=True,
        )
        self.state["last_so_far_report_at"] = now.isoformat()
        self._save_state()

        if not report:
            logger.info("Report 8 ore: nessuna attività registrata oggi.")
            return

        logger.info("\n%s", report)
        try:
            with open(REPORT_FILE, "a", encoding="utf-8") as f:
                f.write(report + "\n\n")
        except OSError as exc:
            logger.error("Report 8 ore non salvato: %s", exc)

        try:
            push_report = self._build_market_close_push_message(self.today_str())
            pushover_send_report(push_report, title="8h report", sound="pushover")
        except Exception as exc:
            logger.warning("Notifica report 8 ore non inviata: %s", exc)

    # --------------------------------------------------------
    # Account / market
    # --------------------------------------------------------

    def _call_alpaca_wait(self, fn, *args, label: str = "", **kwargs):
        while self._running:
            try:
                return with_retry(fn, *args, label=label, **kwargs)
            except Exception as exc:
                if self._handle_connectivity_exception(exc, label or getattr(fn, "__name__", "alpaca_call")):
                    continue
                raise
        raise RuntimeError("Bot fermato durante una chiamata Alpaca.")

    def get_account(self):
        return self._call_alpaca_wait(self.trading_client.get_account, label="get_account")

    def is_regular_session(self) -> bool:
        if not self.has_internet_connection():
            logger.warning("is_regular_session(): connessione assente.")
            return False
        try:
            clock = with_retry(self.trading_client.get_clock, label="get_clock")
            return bool(clock.is_open)
        except Exception as exc:
            logger.warning("is_regular_session() errore: %s", exc)
            return False

    def _seconds_until_next_open(self) -> float:
        if not self.has_internet_connection():
            return 60.0
        try:
            clock = with_retry(self.trading_client.get_clock, label="next_open")
            return max((clock.next_open - self.now_utc()).total_seconds(), 0.0)
        except Exception:
            return 60.0

    def _minutes_until_market_close(self) -> float | None:
        try:
            clock = with_retry(self.trading_client.get_clock, label="next_close")
            if not bool(clock.is_open):
                return None
            return max((clock.next_close - self.now_utc()).total_seconds() / 60.0, 0.0)
        except Exception as exc:
            logger.warning("Minuti alla chiusura non disponibili: %s", exc)
            return None

    def _minutes_since_market_open(self) -> float | None:
        # L'apertura regolare USA è 09:30 NY anche nelle sedute ridotte.
        now = self.now_utc().astimezone(ZoneInfo("America/New_York"))
        opening = now.replace(hour=9, minute=30, second=0, microsecond=0)
        return max((now - opening).total_seconds() / 60.0, 0.0)

    def _entry_time_window_ok(self) -> tuple[bool, str]:
        P = self.P
        minutes_since_open = self._minutes_since_market_open()
        minutes_to_close = self._minutes_until_market_close()

        if minutes_since_open is None or minutes_to_close is None:
            return False, "orario di mercato non verificabile"
        if minutes_since_open < P.get("NO_NEW_ENTRIES_MINUTES_AFTER_OPEN", 0):
            return False, f"primi {P['NO_NEW_ENTRIES_MINUTES_AFTER_OPEN']} minuti di mercato"
        if minutes_to_close is not None and minutes_to_close <= P.get("NO_NEW_ENTRIES_MINUTES_BEFORE_CLOSE", 0):
            return False, f"mancano {minutes_to_close:.1f} min alla chiusura"
        return True, "ok"

    def _force_flat_before_close(self) -> bool:
        minutes_to_close = self._minutes_until_market_close()
        return (
            minutes_to_close is not None
            and minutes_to_close <= self.P.get("FORCE_FLAT_MINUTES_BEFORE_CLOSE", 0)
        )

    def _has_fresh_bars(self, symbol: str) -> tuple[bool, float]:
        if not self.has_internet_connection():
            return False, 999.0
        try:
            end   = self.now_utc()
            start = end - timedelta(minutes=10)
            raw = self._request_bars(
                symbol=symbol,
                start=start,
                end=end,
                limit=20,
                label=f"fresh({symbol})",
            )
            if symbol not in raw.data or not raw.data[symbol]:
                return False, 999.0
            last_ts = pd.Timestamp(raw.data[symbol][-1].timestamp)
            if last_ts.tzinfo is None:
                last_ts = last_ts.tz_localize("UTC")
            age = (self.now_utc() - last_ts).total_seconds() / 60
            return 0 <= age <= MAX_BAR_AGE_SESSION, age
        except Exception as exc:
            logger.warning("_has_fresh_bars(%s): %s", symbol, exc)
            return False, 999.0

    def _wait_for_market_open(self):
        """
        Aspetta l\'apertura del mercato NYSE.
        Quando il mercato riapre, invalida la cache delle barre
        per evitare di calcolare indicatori su dati del giorno precedente.
        """
        poll = 0
        was_closed = True
        while self._running:
            if not self.has_internet_connection():
                self.wait_until_connection_restored()
                if not self._running:
                    return
            if self.is_regular_session():
                if was_closed:
                    # Il mercato ha appena riaperto: barre vecchie → invalida cache
                    self.invalidate_bar_cache()
                logger.info("Sessione aperta.")
                return
            was_closed = True
            secs = self._seconds_until_next_open()
            poll += 1
            if poll == 1 or poll % MARKET_WAIT_LOG_EVERY_N == 0:
                h, m = divmod(int(secs) // 60, 60)
                logger.info("Mercato chiuso — apertura tra %dh %02dm.", h, m)
            deadline = time.monotonic() + min(secs, MARKET_WAIT_POLL_SECONDS)
            while self._running and time.monotonic() < deadline:
                time.sleep(1)

    def _wait_for_fresh_bars(self):
        """
        Aspetta barre IEX fresche MA controlla ogni poll se il mercato
        si è chiuso nel frattempo (es. weekend, holiday).
        Se il mercato si chiude, esce subito e cede il controllo a
        _wait_for_market_open() nel ciclo principale.
        """
        poll = 0
        while self._running:
            if not self.has_internet_connection():
                self.wait_until_connection_restored()
                if not self._running:
                    return

            # Priorità: se il mercato si è chiuso, smetti di aspettare barre
            if not self.is_regular_session():
                logger.info("Mercato chiuso durante attesa barre IEX. Torno all\'attesa mercato.")
                return

            fresh, age = self._has_fresh_bars(self._active_symbols()[0])
            if fresh:
                logger.info("Barre IEX fresche (%.1f min). Avvio.", age)
                return

            poll += 1
            if poll == 1 or poll % MARKET_WAIT_LOG_EVERY_N == 0:
                logger.info(
                    "Barre IEX non fresche (%.1f min). "
                    "Riprovo tra %ds (poll %d).",
                    age, MARKET_WAIT_POLL_SECONDS, poll,
                )

            deadline = time.monotonic() + MARKET_WAIT_POLL_SECONDS
            while self._running and time.monotonic() < deadline:
                time.sleep(1)

    # --------------------------------------------------------
    # Positions
    # --------------------------------------------------------

    def get_position(self, symbol: str):
        try:
            return self.trading_client.get_open_position(symbol)
        except Exception as exc:
            if "position does not exist" in str(exc).lower() or "40410000" in str(exc):
                return None
            # An unavailable account is not a flat account: never buy on a failed read.
            logger.error("Impossibile verificare posizione %s: %s", symbol, exc)
            raise

    def get_position_qty(self, symbol: str) -> float:
        pos = self.get_position(symbol)
        if not pos:
            return 0.0
        qty = abs(float(pos.qty))
        side_value = getattr(pos, "side", "long")
        side = str(getattr(side_value, "value", side_value)).lower()
        return -qty if side == "short" else qty

    def get_position_avg_entry(self, symbol: str) -> float | None:
        pos = self.get_position(symbol)
        return float(pos.avg_entry_price) if pos else None

    def get_all_positions(self) -> list:
        return self._call_alpaca_wait(self.trading_client.get_all_positions, label="all_positions")

    def get_open_positions_count(self) -> int:
        return len(self.get_all_positions())

    def get_total_exposure_pct(self) -> float:
        account = self.get_account()
        equity  = float(account.equity)
        long_mkt  = abs(float(getattr(account, "long_market_value", 0.0) or 0.0))
        short_mkt = abs(float(getattr(account, "short_market_value", 0.0) or 0.0))
        gross_exposure = long_mkt + short_mkt
        return gross_exposure / equity if equity > 0 else 0.0

    def has_open_orders(self, symbol: str) -> bool:
        if self.has_pending_execution(symbol):
            return True
        try:
            return bool(self._open_symbol_orders(symbol))
        except Exception as exc:
            logger.warning("Verifica ordini %s fallita, nuovi ordini bloccati: %s", symbol, exc)
            return True

    def has_pending_execution(self, symbol: str | None = None) -> bool:
        pending = self.state.get("pending_executions", {})
        return symbol in pending if symbol is not None else bool(pending)

    @staticmethod
    def _order_value(value) -> str:
        return str(getattr(value, "value", value)).lower()

    @classmethod
    def _order_terminal(cls, order) -> bool:
        return cls._order_value(getattr(order, "status", "")) in {
            "filled", "canceled", "expired", "rejected"
        }

    def _open_symbol_orders(self, symbol: str) -> list:
        return self.trading_client.get_orders(filter=GetOrdersRequest(
            status=QueryOrderStatus.OPEN, symbols=[symbol], limit=500, nested=False,
        ))

    def _read_execution_order(self, order_id: str):
        from alpaca.trading.requests import GetOrderByIdRequest
        return self.trading_client.get_order_by_id(order_id, filter=GetOrderByIdRequest(nested=True))

    def _latest_price_best_effort(self, symbol: str) -> float | None:
        df = self._get_bars_cached(symbol)
        if df is not None and not df.empty and "close" in df.columns:
            try:
                return float(df["close"].iloc[-1])
            except Exception:
                return None
        return None

    def _notify_broker_closed_position(self, symbol: str, meta: dict):
        # Broker fills are read even while a position remains open (partial take fills).
        entry_id = meta.get("entry_order_id")
        if entry_id:
            parent = self._read_execution_order(entry_id)
            legs = getattr(parent, "legs", None) or []
            for leg in legs:
                self._apply_execution_fill(leg, {
                    "symbol": symbol, "action": "COVER" if meta.get("side") == "short" else "SELL",
                    "reason": "BROKER_PROTECTIVE_EXIT", "entry_price": meta.get("entry_price", 0.0),
                })
            remaining = float(meta.get("qty_original", 0)) - float(meta.get("closed_qty", 0))
            stop_live = any(
                self._order_value(getattr(leg, "type", "")) in {"stop", "stop_limit"}
                and not self._order_terminal(leg)
                and self._order_value(getattr(leg, "status", "")) not in {"pending_cancel", "replaced"}
                for leg in legs
            )
            meta["broker_protected"] = self._order_value(parent.status) == "filled" and stop_live
            if self._order_value(parent.status) == "filled" and remaining > 1e-6 and not stop_live:
                meta.update(broker_protected=False, exit_required=True, exit_reason="MISSING_BROKER_STOP")
        else:
            # Old bot metadata does not prove that an actual protective order exists.
            meta.update(broker_protected=False, exit_required=True, exit_reason="LEGACY_UNPROTECTED_POSITION")
        # Missing positions alone never imply a fill price or a profit.
        accounted = float(meta.get("closed_qty", 0.0))
        expected = float(meta.get("qty_original", 0.0))
        return expected > 0 and accounted + 1e-6 >= expected

    def _finish_closed_position(self, symbol: str, meta: dict):
        pnl = float(meta.get("realized_pnl", 0.0))
        complete = float(meta.get("closed_qty", 0.0)) + 1e-6 >= float(meta.get("qty_original", 0.0)) > 0
        if complete:
            losses = self.state.setdefault("symbol_losses", {})
            losses[symbol] = losses.get(symbol, 0) + 1 if pnl < 0 else 0
            self.state.setdefault("symbol_last_pnl", {})[symbol] = pnl
        else:
            logger.error("%s chiusa senza storico fill completo: PnL sconosciuto, nessuna stima registrata.", symbol)
        self.set_cooldown(symbol, after_loss=(pnl < 0 or not complete))
        self.clear_pos_meta(symbol)
        self._save_state()

    def _sync_positions_meta(self):
        self._reconcile_execution_orders()
        self._execution_sync_failed = False
        open_positions = {p.symbol: p for p in self.get_all_positions()}
        for symbol, meta in list(self.state["positions_meta"].items()):
            try:
                self._notify_broker_closed_position(symbol, meta)
                if symbol not in open_positions and not self.has_pending_execution(symbol):
                    self._finish_closed_position(symbol, meta)
                elif meta.get("exit_required") and not self.has_pending_execution(symbol):
                    self._close_position(symbol, meta.get("exit_reason", "EXECUTION_RECOVERY"))
            except Exception:
                self._execution_sync_failed = True
                logger.exception("Riconciliazione posizione %s fallita; nuovi ingressi sospesi", symbol)
        self._save_state()

    def get_pos_meta(self, symbol: str) -> dict | None:
        return self.state["positions_meta"].get(symbol)

    def set_pos_meta(self, symbol: str, meta: PositionMeta):
        self.state["positions_meta"][symbol] = asdict(meta)

    def clear_pos_meta(self, symbol: str):
        self.state["positions_meta"].pop(symbol, None)

    # --------------------------------------------------------
    # Market breadth (quanti simboli sono in uptrend)
    # --------------------------------------------------------

    def _market_data_ready(self) -> tuple[bool, int, int]:
        fresh_symbols = []
        fresh_core_symbols = []
        stale_symbols = []
        active_symbols = self._active_symbols()

        for symbol in active_symbols:
            df = self._get_bars_cached(symbol)
            fresh, age = self._bars_are_fresh(df)
            if fresh:
                fresh_symbols.append(symbol)
                if symbol in SYMBOLS:
                    fresh_core_symbols.append(symbol)
            else:
                stale_symbols.append(f"{symbol}({age:.1f}m)")

        # I simboli dinamici non devono bloccare tutto il bot se il loro feed
        # è temporaneamente meno fresco. La copertura minima resta calibrata
        # sulla watchlist principale, mentre i dinamici vengono skippati per
        # simbolo se non hanno barre valide.
        required = max(1, math.ceil(len(SYMBOLS) * MIN_FRESH_SYMBOL_COVERAGE))
        ready = len(fresh_core_symbols) >= required

        if not ready:
            logger.warning(
                "Dati mercato non freschi: core %d/%d ok, richiesti %d. Totale ok %d/%d. Stale: %s",
                len(fresh_core_symbols),
                len(SYMBOLS),
                required,
                len(fresh_symbols),
                len(active_symbols),
                ", ".join(stale_symbols[:8]) + ("..." if len(stale_symbols) > 8 else ""),
            )
        else:
            logger.info(
                "Dati mercato freschi: core %d/%d, totale %d/%d simboli ok (%s).",
                len(fresh_core_symbols),
                len(SYMBOLS),
                len(fresh_symbols),
                len(active_symbols),
                ", ".join(fresh_symbols),
            )

        return ready, len(fresh_symbols), required

    def compute_market_breadth(self) -> float:
        """
        Ritorna frazione [0,1] di SYMBOLS in uptrend (prezzo > trend_ma).
        Se nessun simbolo ha barre valide (mercato chiuso / barre vecchie)
        ritorna 0.0 e logga un warning invece di fallire silenziosamente.
        """
        uptrend   = 0
        ok_count  = 0
        for sym in SYMBOLS:
            if self._is_crypto_symbol(sym):
                continue
            try:
                df = self._get_bars_cached(sym)
                if df is None or len(df) < self.P["TREND_WINDOW"]:
                    continue
                trend_ma = df["close"].rolling(self.P["TREND_WINDOW"]).mean().iloc[-1]
                ok_count += 1
                if df["close"].iloc[-1] > trend_ma:
                    uptrend += 1
            except Exception as exc:
                logger.debug("Breadth skip %s: %s", sym, exc)
        if ok_count == 0:
            logger.warning("Breadth: nessun simbolo con barre valide — mercato probabilmente chiuso.")
            return 0.0
        return uptrend / len(SYMBOLS)

    def market_regime_allows(self, direction: str) -> bool:
        """
        Filtro macro molto semplice: in LIVE entra long solo se SPY/QQQ sono
        coerenti con un regime rialzista. Per gli short usa il caso opposto.
        """
        if not self.P.get("MARKET_REGIME_FILTER_ENABLED", False):
            return True

        required = int(self.P.get("MIN_MARKET_REGIME_AGREE", 1))
        agree = 0
        checked = 0

        for sym in MARKET_REGIME_SYMBOLS:
            try:
                df = self._get_bars_cached(sym)
                if df is None or len(df) < self.P["TREND_WINDOW"]:
                    continue

                last_close = float(df["close"].iloc[-1])
                trend_ma = float(df["close"].rolling(self.P["TREND_WINDOW"]).mean().iloc[-1])
                vwap = float(self._calc_vwap(df).iloc[-1])

                bullish = last_close > trend_ma and last_close >= vwap
                bearish = last_close < trend_ma and last_close <= vwap

                checked += 1
                if direction == "long" and bullish:
                    agree += 1
                elif direction == "short" and bearish:
                    agree += 1
            except Exception as exc:
                logger.debug("Regime market skip %s: %s", sym, exc)

        if checked == 0:
            logger.warning("Filtro regime: nessun dato valido su %s.", MARKET_REGIME_SYMBOLS)
            return False

        allowed = agree >= required
        if not allowed:
            logger.info(
                "Ingresso %s bloccato dal filtro di regime: %d/%d conferme, richieste %d.",
                direction, agree, checked, required
            )
        return allowed

    # --------------------------------------------------------
    # Data retrieval — multi-giorno con cache
    # --------------------------------------------------------

    def _feed_name(self, feed: DataFeed | None = None) -> str:
        feed = feed or self.data_feed
        return str(feed.value if hasattr(feed, "value") else feed).upper()

    def _switch_market_data_feed_to_iex(self, reason: str) -> None:
        if self.data_feed == DataFeed.IEX:
            return

        old_feed = self._feed_name()
        self.data_feed = DataFeed.IEX
        self.invalidate_bar_cache()
        logger.warning(
            "Feed market data cambiato automaticamente: %s -> IEX. Motivo: %s",
            old_feed,
            reason,
        )

        if not self._market_data_feed_warning_sent:
            self._market_data_feed_warning_sent = True
            try:
                pushover_send(
                    "\n".join([
                        "⚠️ STOCKBOT · Market data",
                        _push_rule(),
                        *_push_section("Feed", [
                            ("Before", old_feed),
                            ("Now", "IEX"),
                            ("Why", "SIP non disponibile"),
                            ("Action", "Trading solo con barre fresche"),
                        ]),
                    ]),
                    title="STOCKBOT · Market data",
                    priority=0,
                )
            except Exception as exc:
                logger.debug("Notifica cambio feed non inviata: %s", exc)

    def _request_stock_bars(
        self,
        symbol: str,
        start: datetime,
        end: datetime,
        limit: int,
        label: str,
    ):
        def make_request(feed: DataFeed) -> StockBarsRequest:
            return StockBarsRequest(
                symbol_or_symbols=[symbol],
                timeframe=TimeFrame.Minute,
                start=start,
                end=end,
                limit=limit,
                sort=Sort.DESC,  # Il limite deve selezionare le barre PIÙ RECENTI.
                adjustment=Adjustment.SPLIT,
                feed=feed,
            )

        req = make_request(self.data_feed)
        try:
            return with_retry(self.data_client.get_stock_bars, req, label=label)
        except Exception as exc:
            if is_market_data_subscription_error(exc) and self.data_feed != DataFeed.IEX:
                self._switch_market_data_feed_to_iex(str(exc))
                req = make_request(self.data_feed)
                return with_retry(self.data_client.get_stock_bars, req, label=f"{label}:iex")
            raise

    def _request_crypto_bars(
        self,
        symbol: str,
        start: datetime,
        end: datetime,
        limit: int,
        label: str,
    ):
        if self.crypto_data_client is None or CryptoBarsRequest is None:
            raise RuntimeError("Client Alpaca crypto non disponibile in questa installazione.")

        req = CryptoBarsRequest(
            symbol_or_symbols=[symbol],
            timeframe=TimeFrame.Minute,
            start=start,
            end=end,
            limit=limit,
        )
        return with_retry(self.crypto_data_client.get_crypto_bars, req, label=label)

    def _request_bars(
        self,
        symbol: str,
        start: datetime,
        end: datetime,
        limit: int,
        label: str,
    ):
        if self._is_crypto_symbol(symbol):
            return self._request_crypto_bars(symbol, start, end, limit, label)
        return self._request_stock_bars(symbol, start, end, limit, label)

    def _last_bar_age_minutes(self, df: pd.DataFrame | None) -> float | None:
        if df is None or df.empty or "timestamp" not in df.columns:
            return None
        try:
            last_ts = pd.Timestamp(df.iloc[-1]["timestamp"])
            if last_ts.tzinfo is None:
                last_ts = last_ts.tz_localize("UTC")
            else:
                last_ts = last_ts.tz_convert("UTC")
            return (self.now_utc() - last_ts.to_pydatetime()).total_seconds() / 60.0
        except Exception:
            return None

    def _bars_are_fresh(self, df: pd.DataFrame | None) -> tuple[bool, float]:
        age = self._last_bar_age_minutes(df)
        if age is None:
            return False, 999.0
        return 0 <= age <= MAX_BAR_AGE_SESSION, age

    def _log_stale_bars(self, symbol: str, df: pd.DataFrame | None, context: str) -> None:
        fresh, age = self._bars_are_fresh(df)
        if fresh:
            return
        logger.warning(
            "%s %s: ultima barra non fresca (%.1f min), ciclo operativo bloccato per il simbolo.",
            context,
            symbol,
            age,
        )

    def _prepare_market_bars(self, df: pd.DataFrame) -> pd.DataFrame:
        if df.empty:
            return df.copy()
        data = df.copy()
        data["timestamp"] = pd.to_datetime(data["timestamp"], utc=True, errors="coerce")
        local = data["timestamp"].dt.tz_convert("America/New_York")
        minute = local.dt.hour * 60 + local.dt.minute
        complete_before = pd.Timestamp(self.now_utc()) - pd.Timedelta(
            seconds=60 + self.P.get("BAR_FINALIZATION_GRACE_SECONDS", 2))
        mask = ((data["timestamp"] <= complete_before) & local.dt.dayofweek.lt(5)
                & minute.ge(9 * 60 + 30) & minute.lt(16 * 60))
        return (data.loc[mask].drop_duplicates("timestamp", keep="last")
                .sort_values("timestamp").tail(self.P["BAR_LOOKBACK"]).reset_index(drop=True))

    def _fetch_bars_multiday(self, symbol: str) -> pd.DataFrame:
        """
        Scarica N giorni di barre minuto concatenando giorni multipli.
        Questo garantisce che gli indicatori abbiano sempre abbastanza storia
        anche al primo minuto di sessione.
        """
        P       = self.P
        end     = self.now_utc()
        # Richiedi HISTORY_DAYS giorni + un buffer per weekend/festivi
        start   = end - timedelta(days=P["HISTORY_DAYS"] + 2)

        raw = self._request_bars(
            symbol=symbol,
            start=start,
            end=end,
            limit=max(P["BAR_LOOKBACK"] * 5, 2500),
            label=f"bars_multi({symbol})",
        )

        if symbol not in raw.data or not raw.data[symbol]:
            raise RuntimeError(f"Nessuna barra per {symbol}")

        rows = [{
            "timestamp": b.timestamp,
            "open":   float(b.open),
            "high":   float(b.high),
            "low":    float(b.low),
            "close":  float(b.close),
            "volume": float(b.volume),
        } for b in raw.data[symbol]]

        df = pd.DataFrame(rows).sort_values("timestamp").reset_index(drop=True)
        df = self._prepare_market_bars(df)

        # Guardrail: barre estremamente vecchie
        age = self._last_bar_age_minutes(df) or 999.0
        if age > MAX_BAR_AGE_EXTENDED:
            raise RuntimeError(f"Barre {symbol} troppo vecchie: {age:.0f} min")

        return df

    def _get_bars_cached(self, symbol: str) -> pd.DataFrame | None:
        """
        Ritorna il DataFrame cached se fresco (< BAR_CACHE_TTL_SECONDS),
        altrimenti rifetch. Aggiornamento incrementale: se la cache esiste,
        scarica solo le ultime 30 barre e le appende.
        """
        now    = self.now_utc()
        cached = self._bar_cache.get(symbol)
        if cached is not None:
            last_age = self._last_bar_age_minutes(cached[0])
            if last_age is None or last_age > 30:
                cached = None  # Ricarica la storia dopo un'interruzione lunga.

        if cached is not None:
            df_old, fetched_at = cached
            age_secs = (now - fetched_at).total_seconds()
            if age_secs < BAR_CACHE_TTL_SECONDS:
                fresh, bar_age = self._bars_are_fresh(df_old)
                if fresh:
                    return df_old
                logger.warning(
                    "Cache %s aggiornata %.0fs fa ma ultima barra vecchia %.1f min: rifetch.",
                    symbol, age_secs, bar_age,
                )

            # Aggiornamento incrementale: solo ultime 30 barre
            try:
                end   = now
                start = end - timedelta(minutes=35)
                raw = self._request_bars(
                    symbol=symbol,
                    start=start,
                    end=end,
                    limit=100,
                    label=f"bars_delta({symbol})",
                )
                if symbol in raw.data and raw.data[symbol]:
                    new_rows = [{
                        "timestamp": b.timestamp,
                        "open": float(b.open), "high": float(b.high),
                        "low":  float(b.low),  "close": float(b.close),
                        "volume": float(b.volume),
                    } for b in raw.data[symbol]]
                    df_new  = pd.DataFrame(new_rows)
                    df_full = pd.concat([df_old, df_new], ignore_index=True)
                    df_full = df_full.drop_duplicates(subset=["timestamp"], keep="last")
                    df_full = df_full.sort_values("timestamp").reset_index(drop=True)
                    # Tieni solo le ultime BAR_LOOKBACK barre
                    df_full = self._prepare_market_bars(df_full)
                    fresh, bar_age = self._bars_are_fresh(df_full)
                    if not fresh:
                        logger.warning("Delta update %s ricevuto ma ultima barra vecchia %.1f min.", symbol, bar_age)
                        return None
                    self._bar_cache[symbol] = (df_full, now)
                    return df_full
            except Exception as exc:
                if self._handle_connectivity_exception(exc, f"bars_delta({symbol})"):
                    return None
                logger.warning("Delta update %s fallito (%s), provo fetch storico completo.", symbol, exc)

        # Prima volta: fetch completo multi-giorno
        try:
            df = self._fetch_bars_multiday(symbol)
            fresh, bar_age = self._bars_are_fresh(df)
            if not fresh:
                logger.error("Fetch barre %s fallito: ultima barra troppo vecchia %.1f min", symbol, bar_age)
                return None
            self._bar_cache[symbol] = (df, now)
            return df
        except Exception as exc:
            if self._handle_connectivity_exception(exc, f"bars_fetch({symbol})"):
                return None
            logger.error("Fetch barre %s fallito: %s", symbol, exc)
            return None

    def invalidate_bar_cache(self):
        """Svuota la cache barre. Chiamato quando il mercato riapre dopo
        una chiusura (weekend/holiday) per evitare di usare dati stantii."""
        if self._bar_cache:
            logger.info("Cache barre invalidata (%d simboli).", len(self._bar_cache))
            self._bar_cache.clear()

    # --------------------------------------------------------
    # Indicatori
    # --------------------------------------------------------

    @staticmethod
    def _ema(series: pd.Series, span: int) -> pd.Series:
        return series.ewm(span=span, adjust=False).mean()

    @staticmethod
    def _calc_rsi(series: pd.Series, window: int) -> pd.Series:
        """RSI causale: salita senza perdite=100, discesa=0, prezzo piatto=50."""
        delta = series.diff()
        gain = delta.clip(lower=0).rolling(window).mean()
        loss = (-delta.clip(upper=0)).rolling(window).mean()
        rs = gain / loss.replace(0, np.nan)
        rsi = 100.0 - 100.0 / (1.0 + rs)
        rsi = rsi.mask((loss == 0) & (gain > 0), 100.0)
        return rsi.mask((loss == 0) & (gain == 0), 50.0)

    def _closed_signal_bars(self, df: pd.DataFrame | None) -> pd.DataFrame | None:
        """Valida OHLCV e usa solo minute-bar terminate, senza mutare la cache."""
        columns = ["timestamp", "open", "high", "low", "close", "volume"]
        if df is None or df.empty or not set(columns).issubset(df.columns):
            return None
        bars = df[columns].copy()
        bars["timestamp"] = pd.to_datetime(bars["timestamp"], utc=True, errors="coerce")
        if bars["timestamp"].isna().any():
            return None
        now = pd.Timestamp(self.now_utc())
        grace = max(float(self.P.get("BAR_FINALIZATION_GRACE_SECONDS", 2.0)), 0.0)
        # Alpaca identifica una barra con l'inizio del minuto, non con la chiusura.
        cutoff = now - pd.Timedelta(seconds=60.0 + grace)
        bars = bars.loc[bars["timestamp"] <= cutoff]
        bars = bars.drop_duplicates("timestamp", keep="last").sort_values("timestamp").reset_index(drop=True)
        if bars.empty:
            return None
        max_age = float(self.P.get("MAX_SIGNAL_BAR_AGE_SECONDS", 180.0))
        if (now - bars["timestamp"].iloc[-1]).total_seconds() > max_age:
            return None
        numeric = columns[1:]
        bars[numeric] = bars[numeric].apply(pd.to_numeric, errors="coerce")
        if not np.isfinite(bars[numeric].to_numpy(dtype=float)).all():
            return None
        valid = (
            (bars[["open", "high", "low", "close"]] > 0).all(axis=1)
            & (bars["volume"] >= 0)
            & (bars["high"] >= bars[["open", "close", "low"]].max(axis=1))
            & (bars["low"] <= bars[["open", "close", "high"]].min(axis=1))
        )
        if not valid.all():
            return None
        return bars

    def _calc_macd(self, series: pd.Series) -> tuple[pd.Series, pd.Series, pd.Series]:
        P          = self.P
        fast_ema   = self._ema(series, P["MACD_FAST"])
        slow_ema   = self._ema(series, P["MACD_SLOW"])
        macd_line  = fast_ema - slow_ema
        signal_line = self._ema(macd_line, P["MACD_SIGNAL"])
        hist       = macd_line - signal_line
        return macd_line, signal_line, hist

    def _calc_bollinger(self, series: pd.Series) -> tuple[pd.Series, pd.Series, pd.Series]:
        P     = self.P
        mid   = series.rolling(P["BB_WINDOW"]).mean()
        std   = series.rolling(P["BB_WINDOW"]).std()
        upper = mid + P["BB_STD"] * std
        lower = mid - P["BB_STD"] * std
        return upper, mid, lower

    @staticmethod
    def _calc_vwap(df: pd.DataFrame) -> pd.Series:
        """
        VWAP di sessione: si resetta ogni giorno.
        Usa la data della barra per raggruppare.
        """
        df   = df.copy()
        df["date"] = pd.to_datetime(df["timestamp"], utc=True).dt.tz_convert("America/New_York").dt.date
        df["tp"]   = (df["high"] + df["low"] + df["close"]) / 3
        df["tpv"]  = df["tp"] * df["volume"]
        df["cum_tpv"] = df.groupby("date")["tpv"].cumsum()
        df["cum_vol"] = df.groupby("date")["volume"].cumsum()
        vwap = df["cum_tpv"] / df["cum_vol"].replace(0, float("nan"))
        return vwap

    # --------------------------------------------------------
    # Predittore ML leggero sulle barre storiche
    # --------------------------------------------------------

    def _ml_feature_frame(self, df: pd.DataFrame) -> tuple[pd.DataFrame, list[str]]:
        """
        Feature causali minute-bar: ogni riga usa solo dati noti in quel minuto.
        Il target viene creato separatamente con un rendimento futuro.
        """
        frame = df[["timestamp", "open", "high", "low", "close", "volume"]].copy()
        frame["ret_1"] = frame["close"].pct_change()
        frame["ret_3"] = frame["close"].pct_change(3)
        frame["ret_8"] = frame["close"].pct_change(8)
        frame["range_pct"] = (frame["high"] - frame["low"]) / frame["close"].replace(0, np.nan)
        frame["vol_ratio"] = frame["volume"] / frame["volume"].rolling(20).mean().replace(0, np.nan)
        frame["ma_gap"] = (
            frame["close"].rolling(self.P["FAST_WINDOW"]).mean()
            / frame["close"].rolling(self.P["SLOW_WINDOW"]).mean().replace(0, np.nan)
            - 1.0
        )
        frame["trend_gap"] = (
            frame["close"] / frame["close"].rolling(self.P["TREND_WINDOW"]).mean().replace(0, np.nan) - 1.0
        )
        rolling_std = frame["close"].pct_change().rolling(20).std().replace(0, np.nan)
        frame["ret_z"] = frame["ret_1"] / rolling_std
        feature_cols = [
            "ret_1",
            "ret_3",
            "ret_8",
            "range_pct",
            "vol_ratio",
            "ma_gap",
            "trend_gap",
            "ret_z",
        ]
        return frame, feature_cols

    def _ml_prediction_from_bars(self, symbol: str, df: pd.DataFrame | None) -> MlPrediction | None:
        """
        Addestra una regressione logistica ridge in-memory sulle barre storiche
        del simbolo e predice la probabilità di salita nelle prossime barre.
        """
        if not self.P.get("ML_ENABLED", False):
            return None
        df = self._closed_signal_bars(df)
        if df is None:
            return None

        last_bar_key = str(df.iloc[-1].get("timestamp", ""))
        cached = self._ml_prediction_cache.get(symbol)
        if cached and cached[0] == last_bar_key:
            return cached[1]

        frame, feature_cols = self._ml_feature_frame(df)
        horizon = max(int(self.P.get("ML_FORWARD_BARS", 8)), 1)
        target_return = frame["close"].shift(-horizon) / frame["close"].replace(0, np.nan) - 1.0
        frame["target_up"] = (target_return >= float(self.P.get("ML_TARGET_RETURN_PCT", 0.0))).astype(float)

        frame[feature_cols] = frame[feature_cols].replace([np.inf, -np.inf], np.nan)
        candidate = frame.dropna(subset=feature_cols).copy()
        # Non sostituire una riga corrente invalida con un vecchio segnale valido.
        latest_features = frame.tail(1).dropna(subset=feature_cols)
        training = candidate[target_return.loc[candidate.index].notna()].copy()
        min_rows = int(self.P.get("ML_MIN_TRAIN_ROWS", 220))
        if len(training) < min_rows or latest_features.empty:
            return None

        x_all = training[feature_cols].to_numpy(dtype=float)
        y_all = training["target_up"].to_numpy(dtype=float)
        if len(np.unique(y_all)) < 2:
            return None

        split = max(int(len(training) * 0.80), min_rows // 2)
        split = min(split, len(training) - 25)
        if split <= 25:
            return None

        # Purge: nessuna etichetta di training può usare prezzi della validazione.
        validation_start = int(training.index[split])
        train_mask = training.index.to_numpy() + horizon < validation_start
        x_train = x_all[train_mask]
        y_train = y_all[train_mask]
        x_valid = x_all[split:]
        y_valid = y_all[split:]
        if len(y_train) < 25:
            return None
        if len(np.unique(y_train)) < 2:
            return None
        if len(np.unique(y_valid)) < 2:
            return None

        mean = x_train.mean(axis=0)
        std = x_train.std(axis=0)
        std[std < 1e-9] = 1.0

        def normalize(values: np.ndarray) -> np.ndarray:
            values = np.nan_to_num((values - mean) / std, nan=0.0, posinf=0.0, neginf=0.0)
            return np.clip(values, -8.0, 8.0)

        x_train_n = normalize(x_train)
        x_valid_n = normalize(x_valid)
        x_latest_n = normalize(latest_features[feature_cols].to_numpy(dtype=float))
        x_train_b = np.c_[np.ones(len(x_train_n)), x_train_n]
        x_valid_b = np.c_[np.ones(len(x_valid_n)), x_valid_n]
        x_latest_b = np.c_[np.ones(len(x_latest_n)), x_latest_n]

        weights = np.zeros(x_train_b.shape[1], dtype=float)
        # Frequenze reali: pesare le classi altera la probabilità stimata e l'edge.
        ridge = 0.04

        for _ in range(140):
            logits = np.clip(x_train_b @ weights, -30.0, 30.0)
            probs = 1.0 / (1.0 + np.exp(-logits))
            grad = (x_train_b.T @ (probs - y_train)) / len(y_train)
            grad[1:] += ridge * weights[1:]
            weights -= 0.08 * grad

        valid_probs = 1.0 / (1.0 + np.exp(-np.clip(x_valid_b @ weights, -30.0, 30.0)))
        valid_acc = float(np.mean((valid_probs >= 0.5) == (y_valid >= 0.5))) if len(y_valid) else float("nan")
        valid_base_acc = float(max(np.mean(y_valid), 1.0 - np.mean(y_valid))) if len(y_valid) else 1.0
        up_prob = float(1.0 / (1.0 + np.exp(-np.clip(x_latest_b @ weights, -30.0, 30.0)))[0])
        base_rate = float(y_train.mean())
        edge = up_prob - base_rate

        min_acc = float(self.P.get("ML_MIN_VALIDATION_ACC", 0.50))
        min_advantage = float(self.P.get("ML_MIN_VALIDATION_ADVANTAGE", 0.0))
        min_edge = float(self.P.get("ML_MIN_EDGE", 0.0))
        required_acc = max(min_acc, valid_base_acc + min_advantage)
        if valid_acc < required_acc or abs(edge) < min_edge:
            suggestion = "LOW_CONF"
        elif edge > 0 and up_prob >= float(self.P.get("ML_BUY_PROB_MIN", 0.60)):
            suggestion = "BUY"
        elif edge < 0 and up_prob <= float(self.P.get("ML_EXIT_PROB_MAX", 0.40)):
            suggestion = "EXIT"
        else:
            suggestion = "HOLD"

        prediction = MlPrediction(
            symbol=symbol,
            as_of=last_bar_key,
            up_probability=up_prob,
            suggestion=suggestion,
            validation_accuracy=valid_acc,
            samples=len(training),
            feature_edge=edge,
        )
        self._ml_prediction_cache[symbol] = (last_bar_key, prediction)
        return prediction

    def _ml_prediction_for_symbol(self, symbol: str) -> MlPrediction | None:
        return self._ml_prediction_from_bars(symbol, self._get_bars_cached(symbol))

    def _cached_prediction_rows(self, limit: int = 10) -> list[tuple[str, str]]:
        active_symbols = set(self._active_symbols())
        predictions = [entry[1] for entry in self._ml_prediction_cache.values()]
        predictions = [p for p in predictions if p.symbol in active_symbols]
        predictions.sort(key=lambda p: p.up_probability, reverse=True)
        rows: list[tuple[str, str]] = []
        for pred in predictions[:limit]:
            rows.append((
                pred.symbol,
                (
                    f"{self._ml_suggestion_label(pred.suggestion)} | "
                    f"crescita {pred.up_probability * 100:.0f}% | "
                    f"qualita {pred.validation_accuracy * 100:.0f}%"
                ),
            ))
        return rows

    def _prediction_report_rows(self, refresh: bool = False, limit: int = 10) -> list[tuple[str, str]]:
        if refresh:
            for symbol in self._active_symbols():
                try:
                    self._ml_prediction_for_symbol(symbol)
                except Exception as exc:
                    logger.debug("Predizione report skip %s: %s", symbol, exc)
        return self._cached_prediction_rows(limit=limit) or [("ML", "in attesa di barre valide")]

    @staticmethod
    def _ml_suggestion_label(suggestion: str) -> str:
        return {
            "BUY": "COMPRA",
            "EXIT": "RIDUCI/ESCI",
            "HOLD": "ATTENDI",
            "LOW_CONF": "CONFIDENZA BASSA",
            "WAIT": "IN ATTESA",
        }.get(str(suggestion), str(suggestion))

    @staticmethod
    def _ml_suggestion_icon(suggestion: str) -> str:
        return {
            "BUY": "🟢",
            "EXIT": "🔴",
            "HOLD": "🟡",
            "LOW_CONF": "⚪️",
            "WAIT": "⚪️",
        }.get(str(suggestion), "⚪️")

    def _ml_prediction_push_lines(self, pred: MlPrediction, title: str | None = None) -> list[str]:
        horizon = int(self.P.get("ML_FORWARD_BARS", 8))
        lines = []
        if title:
            lines.append(title)
        badge = _signal_badge(self._ml_suggestion_label(pred.suggestion))
        lines.extend([
            f"  {badge} · {pred.symbol}",
            f"     ↑ {pred.up_probability * 100:.0f}% crescita · q {pred.validation_accuracy * 100:.0f}% · {pred.samples} esempi",
            f"     Orizzonte: prossime {horizon} barre",
        ])
        return lines

    def _ml_outlook_push_lines(self, refresh: bool = False, limit: int = 10) -> list[str]:
        if refresh:
            for symbol in self._active_symbols():
                try:
                    self._ml_prediction_for_symbol(symbol)
                except Exception as exc:
                    logger.debug("Predizione push skip %s: %s", symbol, exc)

        active_symbols = set(self._active_symbols())
        predictions = [entry[1] for entry in self._ml_prediction_cache.values()]
        predictions = [p for p in predictions if p.symbol in active_symbols]
        predictions.sort(key=lambda p: p.up_probability, reverse=True)
        lines = [
            "◆ ML outlook",
            f"  Titoli ordinati per probabilita di crescita",
        ]
        if not predictions:
            return [*lines, "  Predizioni in attesa di storico valido"]

        for pred in predictions[:limit]:
            lines.extend(self._ml_prediction_push_lines(pred))
        return lines

    def _dynamic_watchlist_report_rows(self, limit: int = 10) -> list[tuple[str, str]]:
        dynamic = [
            str(symbol).strip().upper()
            for symbol in self.state.get("dynamic_symbols", [])
            if str(symbol).strip()
        ]
        if not dynamic:
            return [("Watchlist", "nessun titolo dinamico aggiunto")]

        candidates = {
            str(item.get("symbol", "")).strip().upper(): item
            for item in self.state.get("alpaca_discovery_candidates", [])
            if str(item.get("symbol", "")).strip()
        }
        rows: list[tuple[str, str]] = []
        for symbol in dynamic[:limit]:
            item = candidates.get(symbol)
            if item:
                rows.append((
                    symbol,
                    (
                        f"{self._asset_kind_label(symbol, str(item.get('asset_type', '')))} | "
                        f"ENTRATO | {self._ml_suggestion_label(str(item.get('suggestion', 'BUY')))} | "
                        f"crescita {float(item.get('up_probability', 0.0)) * 100:.0f}% | "
                        f"qualita {float(item.get('validation_accuracy', 0.0)) * 100:.0f}%"
                    ),
                ))
            else:
                meta = self._dynamic_meta_for(symbol)
                suggestion = str(meta.get("last_suggestion") or "WAIT")
                up = meta.get("last_up_probability")
                acc = meta.get("last_validation_accuracy")
                bad = int(meta.get("bad_count") or 0)
                stale = int(meta.get("stale_count") or 0)
                age = self._dynamic_symbol_age_days(meta)
                details = [
                    str(meta.get("asset_type") or self._asset_kind_label(symbol)),
                    f"eta {age:.0f}g",
                    self._ml_suggestion_label(suggestion),
                ]
                if up is not None and acc is not None:
                    details.append(f"crescita {float(up) * 100:.0f}%")
                    details.append(f"qualita {float(acc) * 100:.0f}%")
                if bad or stale:
                    details.append(f"debole {bad}/{DYNAMIC_WATCHLIST_BAD_EVAL_LIMIT}")
                    details.append(f"stale {stale}/{DYNAMIC_WATCHLIST_STALE_LIMIT}")
                rows.append((symbol, " | ".join(details)))
        return rows

    def _dynamic_watchlist_push_lines(self, limit: int = 10) -> list[str]:
        lines = [
            "◆ Watchlist dinamica",
            "  Titoli extra valutati dal bot",
        ]
        rows = self._dynamic_watchlist_report_rows(limit=limit)
        if len(rows) == 1 and rows[0][0] == "Watchlist":
            return [*lines, f"  {rows[0][1]}"]

        for symbol, value in rows:
            lines.append(f"  ⭐ {symbol}")
            lines.append(f"     {value}")
        return lines

    def _ml_state_push_lines(self, state: StrategyState) -> list[str]:
        if not math.isfinite(state.ml_up_prob):
            return [
                "◆ Predizione ML",
                "  Stato    non disponibile",
                "  Motivo   storico o qualita dati insufficiente",
            ]

        horizon = int(self.P.get("ML_FORWARD_BARS", 8))
        return [
            "◆ Predizione ML",
            f"  Azione   {_signal_badge(self._ml_suggestion_label(state.ml_suggestion))}",
            f"  Crescita {state.ml_up_prob * 100:.0f}% nelle prossime {horizon} barre",
            (
                f"  Qualita  {state.ml_validation_acc * 100:.0f}% validazione"
                if math.isfinite(state.ml_validation_acc)
                else "  Qualita  non disponibile"
            ),
            f"  Storico  {state.ml_samples} esempi",
        ]

    def _asset_can_be_discovered(self, asset) -> bool:
        status = str(getattr(asset, "status", "")).lower()
        asset_class = str(getattr(asset, "asset_class", "")).lower()
        is_crypto = "crypto" in asset_class
        is_equity_like = "us_equity" in asset_class or "equity" in asset_class or asset_class == ""
        return (
            bool(getattr(asset, "tradable", False))
            and ("active" in status or status == "")
            and (is_crypto or is_equity_like)
            and (is_crypto or bool(getattr(asset, "fractionable", True)))
        )

    def _discovery_report_rows(self, limit: int = 3) -> list[tuple[str, str]]:
        rows: list[tuple[str, str]] = []
        for item in self.state.get("alpaca_discovery_candidates", [])[:limit]:
            try:
                rows.append((
                    str(item["symbol"]),
                    (
                        f"{self._ml_suggestion_label(str(item['suggestion']))} | "
                        f"crescita {float(item['up_probability']) * 100:.0f}% | "
                        f"qualita {float(item['validation_accuracy']) * 100:.0f}%"
                    ),
                ))
            except Exception:
                continue
        return rows or [("Scan", "nessun candidato validato")]

    def _ml_discovery_push_lines(self, limit: int = 3) -> list[str]:
        lines = [
            "◆ Candidati Alpaca",
            "  Azioni, ETF e crypto da monitorare",
        ]
        candidates = self.state.get("alpaca_discovery_candidates", [])[:limit]
        if not candidates:
            return [*lines, "  Nessun candidato validato"]

        for item in candidates:
            try:
                suggestion = str(item["suggestion"])
                badge = _signal_badge(self._ml_suggestion_label(suggestion))
                lines.extend([
                    f"  {badge} · {item['symbol']} · {self._asset_kind_label(str(item['symbol']), str(item.get('asset_type', '')))}",
                    f"     ↑ {float(item['up_probability']) * 100:.0f}% crescita · q {float(item['validation_accuracy']) * 100:.0f}%",
                    f"     Watchlist: {'ENTRATO' if bool(item.get('auto_added', False)) else 'osservato'}",
                ])
            except Exception:
                continue
        return lines

    def _discovery_candidate_is_good(self, pred: MlPrediction) -> bool:
        return (
            DISCOVERY_AUTO_ADD_ENABLED
            and pred.suggestion == "BUY"
            and math.isfinite(pred.up_probability)
            and math.isfinite(pred.validation_accuracy)
            and pred.up_probability >= DISCOVERY_MIN_UP_PROB
            and pred.validation_accuracy >= DISCOVERY_MIN_VALIDATION_ACC
        )

    def _discovery_universe(self) -> list[tuple[str, str]]:
        rows: list[tuple[str, str]] = []
        seen: set[str] = set()
        for asset_type, symbols in (
            ("STOCK", DISCOVERY_POOL_SYMBOLS),
            ("ETF", ETF_DISCOVERY_POOL_SYMBOLS),
            ("CRYPTO", CRYPTO_DISCOVERY_POOL_SYMBOLS),
        ):
            for symbol in symbols:
                symbol = str(symbol).strip().upper()
                if not symbol or symbol in seen:
                    continue
                rows.append((symbol, asset_type))
                seen.add(symbol)
        return rows

    def _new_dynamic_symbol_meta(self, symbol: str, asset_type: str = "") -> dict:
        return {
            "added_at": self.now_utc().isoformat(),
            "asset_type": self._asset_kind_label(symbol, asset_type),
            "bad_count": 0,
            "stale_count": 0,
            "last_eval_at": "",
            "last_signal_at": "",
            "last_suggestion": "",
            "last_up_probability": None,
            "last_validation_accuracy": None,
            "last_removal_reason": "",
        }

    def _dynamic_meta_for(self, symbol: str, asset_type: str = "") -> dict:
        symbol = str(symbol).strip().upper()
        meta = self.state.setdefault("dynamic_symbol_meta", {})
        item = meta.setdefault(symbol, self._new_dynamic_symbol_meta(symbol, asset_type))
        if asset_type and not item.get("asset_type"):
            item["asset_type"] = self._asset_kind_label(symbol, asset_type)
        return item

    def _dynamic_symbol_age_days(self, meta: dict) -> float:
        try:
            added_at = datetime.fromisoformat(str(meta.get("added_at", "")))
            return max(0.0, (self.now_utc() - added_at).total_seconds() / 86400.0)
        except Exception:
            return 0.0

    def _dynamic_days_since_signal(self, meta: dict) -> float | None:
        last_signal = str(meta.get("last_signal_at") or "").strip()
        if not last_signal:
            return None
        try:
            return max(0.0, (self.now_utc() - datetime.fromisoformat(last_signal)).total_seconds() / 86400.0)
        except Exception:
            return None

    def _dynamic_symbol_has_open_position(self, symbol: str) -> bool:
        try:
            return abs(float(self.get_position_qty(symbol))) > 0
        except Exception as exc:
            logger.debug("Watchlist prune: posizione %s non leggibile: %s", symbol, exc)
            return True

    def _dynamic_candidate_score(self, pred: MlPrediction | None = None, meta: dict | None = None) -> float:
        if pred is not None:
            return float(pred.up_probability) + float(pred.validation_accuracy) + max(0.0, float(pred.feature_edge))
        meta = meta or {}
        up = float(meta.get("last_up_probability") or 0.0)
        acc = float(meta.get("last_validation_accuracy") or 0.0)
        bad = float(meta.get("bad_count") or 0)
        stale = float(meta.get("stale_count") or 0)
        return up + acc - 0.20 * bad - 0.25 * stale

    def _remove_dynamic_symbol(self, symbol: str, reason: str):
        symbol = str(symbol).strip().upper()
        dynamic = [
            str(s).strip().upper()
            for s in self.state.setdefault("dynamic_symbols", [])
            if str(s).strip().upper() != symbol
        ]
        self.state["dynamic_symbols"] = dynamic
        self.state.setdefault("dynamic_symbol_meta", {}).pop(symbol, None)
        logger.warning("Watchlist dinamica: %s rimosso (%s).", symbol, reason)

    def _prune_dynamic_watchlist(self):
        dynamic = [
            str(s).strip().upper()
            for s in self.state.get("dynamic_symbols", [])
            if str(s).strip()
        ]
        if not dynamic:
            return

        removed: list[tuple[str, str]] = []
        for symbol in dynamic:
            meta = self._dynamic_meta_for(symbol)

            if self._dynamic_symbol_has_open_position(symbol):
                meta["last_eval_at"] = self.now_utc().isoformat()
                continue

            reason = ""
            try:
                pred = self._ml_prediction_for_symbol(symbol)
            except Exception as exc:
                if self._handle_connectivity_exception(exc, f"watchlist prune {symbol}"):
                    return
                logger.debug("Watchlist prune: ML %s non disponibile: %s", symbol, exc)
                pred = None

            now_iso = self.now_utc().isoformat()
            meta["last_eval_at"] = now_iso

            if pred is None:
                meta["stale_count"] = int(meta.get("stale_count") or 0) + 1
                if int(meta["stale_count"]) >= DYNAMIC_WATCHLIST_STALE_LIMIT:
                    reason = f"dati non affidabili per {meta['stale_count']} controlli"
            else:
                meta["stale_count"] = 0
                meta["last_suggestion"] = pred.suggestion
                meta["last_up_probability"] = float(pred.up_probability)
                meta["last_validation_accuracy"] = float(pred.validation_accuracy)

                if pred.suggestion in {"LOW_CONF", "EXIT"}:
                    meta["bad_count"] = int(meta.get("bad_count") or 0) + 1
                else:
                    meta["bad_count"] = 0

                if self._discovery_candidate_is_good(pred):
                    meta["last_signal_at"] = now_iso

                if int(meta["bad_count"]) >= DYNAMIC_WATCHLIST_BAD_EVAL_LIMIT:
                    reason = f"ML debole per {meta['bad_count']} controlli"

            age_days = self._dynamic_symbol_age_days(meta)
            days_since_signal = self._dynamic_days_since_signal(meta)
            if not reason and age_days >= DYNAMIC_WATCHLIST_MAX_IDLE_DAYS:
                if days_since_signal is None:
                    reason = f"nessun segnale utile da {age_days:.0f} giorni"
                elif days_since_signal >= DYNAMIC_WATCHLIST_MAX_IDLE_DAYS:
                    reason = f"ultimo segnale utile {days_since_signal:.0f} giorni fa"

            loss_count = int(self.state.get("symbol_losses", {}).get(symbol, 0) or 0)
            if not reason and loss_count >= int(self.P.get("MAX_CONSECUTIVE_LOSSES", 2)):
                reason = f"{loss_count} perdite consecutive"

            if reason:
                self._remove_dynamic_symbol(symbol, reason)
                removed.append((symbol, reason))

        if removed:
            self._save_state()
            try:
                lines = ["▸ Watchlist dinamica", "  Pulizia automatica"]
                for symbol, reason in removed:
                    lines.append(f"  ⛔ {symbol} · rimosso · {reason}")
                pushover_send_report("\n".join(lines), title="Watchlist cleanup", sound="pushover")
            except Exception as exc:
                logger.warning("Notifica pulizia watchlist non inviata: %s", exc)

    def _replace_weak_dynamic_symbol(self, symbol: str, pred: MlPrediction, asset_type: str = "") -> bool:
        candidate_score = self._dynamic_candidate_score(pred=pred)
        dynamic = [
            str(s).strip().upper()
            for s in self.state.setdefault("dynamic_symbols", [])
            if str(s).strip()
        ]
        removable = [s for s in dynamic if not self._dynamic_symbol_has_open_position(s)]
        if not removable:
            logger.info("Discovery: %s valido ma nessun titolo dinamico sostituibile.", symbol)
            return False

        worst = min(removable, key=lambda s: self._dynamic_candidate_score(meta=self._dynamic_meta_for(s)))
        worst_score = self._dynamic_candidate_score(meta=self._dynamic_meta_for(worst))
        if candidate_score <= worst_score + 0.05:
            logger.info(
                "Discovery: %s valido ma non abbastanza migliore di %s (%.2f <= %.2f).",
                symbol,
                worst,
                candidate_score,
                worst_score,
            )
            return False

        self._remove_dynamic_symbol(worst, f"sostituito da candidato migliore {symbol}")
        dynamic = [
            str(s).strip().upper()
            for s in self.state.setdefault("dynamic_symbols", [])
            if str(s).strip()
        ]
        dynamic.append(symbol)
        self.state["dynamic_symbols"] = dynamic[:DISCOVERY_MAX_DYNAMIC_SYMBOLS]
        self.state.setdefault("dynamic_symbol_meta", {})[symbol] = self._new_dynamic_symbol_meta(symbol, asset_type)
        meta = self._dynamic_meta_for(symbol, asset_type)
        meta["last_suggestion"] = pred.suggestion
        meta["last_up_probability"] = float(pred.up_probability)
        meta["last_validation_accuracy"] = float(pred.validation_accuracy)
        meta["last_signal_at"] = self.now_utc().isoformat()
        logger.warning("Discovery: %s sostituisce %s nella watchlist dinamica.", symbol, worst)
        return True

    def _add_dynamic_symbol(self, symbol: str, pred: MlPrediction | None = None, asset_type: str = "") -> bool:
        symbol = str(symbol).strip().upper()
        if not symbol or symbol in SYMBOLS:
            return False

        dynamic = [
            str(s).strip().upper()
            for s in self.state.setdefault("dynamic_symbols", [])
            if str(s).strip()
        ]
        dynamic = [s for idx, s in enumerate(dynamic) if s not in SYMBOLS and s not in dynamic[:idx]]
        if symbol in dynamic:
            meta = self._dynamic_meta_for(symbol, asset_type)
            if pred is not None:
                meta["last_suggestion"] = pred.suggestion
                meta["last_up_probability"] = float(pred.up_probability)
                meta["last_validation_accuracy"] = float(pred.validation_accuracy)
                if self._discovery_candidate_is_good(pred):
                    meta["last_signal_at"] = self.now_utc().isoformat()
            return False
        if len(dynamic) >= DISCOVERY_MAX_DYNAMIC_SYMBOLS:
            if pred is not None:
                return self._replace_weak_dynamic_symbol(symbol, pred, asset_type)
            logger.info(
                "Discovery: %s valido ma watchlist dinamica piena (%d/%d).",
                symbol,
                len(dynamic),
                DISCOVERY_MAX_DYNAMIC_SYMBOLS,
            )
            return False

        dynamic.append(symbol)
        self.state["dynamic_symbols"] = dynamic
        self.state.setdefault("dynamic_symbol_meta", {})[symbol] = self._new_dynamic_symbol_meta(symbol, asset_type)
        if pred is not None:
            meta = self._dynamic_meta_for(symbol, asset_type)
            meta["last_suggestion"] = pred.suggestion
            meta["last_up_probability"] = float(pred.up_probability)
            meta["last_validation_accuracy"] = float(pred.validation_accuracy)
            if self._discovery_candidate_is_good(pred):
                meta["last_signal_at"] = self.now_utc().isoformat()
        logger.warning("Discovery: %s aggiunto alla watchlist dinamica.", symbol)
        return True

    def _scan_alpaca_candidates_if_due(self, force: bool = False):
        """
        Valida un pool limitato tramite Alpaca e lo ordina con lo stesso
        predittore storico. I candidati BUY con qualita sufficiente entrano
        nella watchlist dinamica e vengono valutati dalla logica di trading.
        """
        if not self.P.get("ML_ENABLED", False):
            return
        discovery_universe = self._discovery_universe()
        if not discovery_universe:
            return

        now = self.now_utc()
        last_raw = self.state.get("last_alpaca_discovery_scan_at", "")
        if last_raw and not force:
            try:
                if (now - datetime.fromisoformat(last_raw)).total_seconds() < ALPACA_DISCOVERY_SCAN_INTERVAL_SEC:
                    return
            except Exception:
                pass

        self._prune_dynamic_watchlist()
        active_symbols = set(self._active_symbols())
        ranked: list[dict] = []
        added_symbols: list[str] = []
        scanned = 0
        for symbol, asset_type in discovery_universe:
            if symbol in active_symbols or scanned >= ALPACA_DISCOVERY_SCAN_LIMIT:
                continue
            scanned += 1
            try:
                if asset_type == "CRYPTO" and self.crypto_data_client is None:
                    logger.debug("Discovery crypto skip %s: client crypto Alpaca non disponibile.", symbol)
                    continue
                if asset_type != "CRYPTO":
                    asset = with_retry(self.trading_client.get_asset, symbol, label=f"asset({symbol})")
                    if not self._asset_can_be_discovered(asset):
                        continue
                pred = self._ml_prediction_for_symbol(symbol)
                if pred is None:
                    continue
                auto_added = False
                if self._discovery_candidate_is_good(pred):
                    auto_added = self._add_dynamic_symbol(pred.symbol, pred, asset_type)
                    if auto_added:
                        added_symbols.append(pred.symbol)
                        active_symbols.add(pred.symbol)
                ranked.append({
                    "symbol": pred.symbol,
                    "asset_type": asset_type,
                    "up_probability": round(pred.up_probability, 6),
                    "suggestion": pred.suggestion,
                    "validation_accuracy": round(pred.validation_accuracy, 6),
                    "samples": pred.samples,
                    "as_of": pred.as_of,
                    "auto_added": auto_added,
                })
            except Exception as exc:
                if self._handle_connectivity_exception(exc, f"alpaca discovery {symbol}"):
                    return
                logger.debug("Discovery skip %s: %s", symbol, exc)

        ranked.sort(key=lambda item: float(item["up_probability"]), reverse=True)
        self.state["last_alpaca_discovery_scan_at"] = now.isoformat()
        self.state["alpaca_discovery_candidates"] = ranked[:5]
        self._save_state()
        logger.info(
            "Alpaca discovery: %d candidati ML salvati da %d simboli controllati: %s | aggiunti=%s",
            len(ranked),
            scanned,
            ", ".join(item["symbol"] for item in ranked[:5]) or "nessuno",
            ", ".join(added_symbols) or "nessuno",
        )
        if added_symbols:
            try:
                lines = [
                    "▸ Watchlist dinamica",
                    "  Nuovi titoli validati da Alpaca",
                ]
                for item in ranked:
                    if item["symbol"] not in added_symbols:
                        continue
                    lines.extend([
                        f"  ⭐ {item['symbol']} · {self._asset_kind_label(str(item['symbol']), str(item.get('asset_type', '')))} · ENTRATO IN WATCHLIST",
                        f"     ML       {self._ml_suggestion_label(str(item['suggestion']))}",
                        f"     Crescita  {float(item['up_probability']) * 100:.0f}%",
                        f"     Qualita   {float(item['validation_accuracy']) * 100:.0f}%",
                    ])
                lines.extend([
                    "",
                    *self._dynamic_watchlist_push_lines(),
                    "",
                    "▸ Azione",
                    "  Da ora il bot lo valuta per eventuale BUY",
                    "  con gli stessi guardrail degli altri titoli",
                ])
                pushover_send_report("\n".join(lines), title="Watchlist update", sound="pushover")
            except Exception as exc:
                logger.warning("Notifica watchlist dinamica non inviata: %s", exc)

    # --------------------------------------------------------
    # Score system
    # --------------------------------------------------------

    def _compute_score(
        self,
        direction: str,
        price: float, fast_now: float, slow_now: float,
        fast_prev: float, slow_prev: float,
        trend_now: float, vwap: float,
        rsi_now: float, macd_hist: float, macd_prev_hist: float,
        bb_pct: float, momentum_5: float,
        regime_ok: bool,
    ) -> tuple[int, str]:
        """Conferme 0-100; l'allineamento MA vale anche dopo il crossover."""
        P = self.P
        if direction == "long":
            scores = {
                "ma_alignment": 20 if fast_now > slow_now else 0,
                "trend": 15 if price > trend_now else 0,
                "vwap": 15 if price > vwap > 0 else 0,
                "macd": 15 if macd_hist > 0 and macd_hist >= macd_prev_hist else (7 if macd_hist > 0 else 0),
                "rsi": 15 if 45 <= rsi_now <= 62 else (8 if 40 <= rsi_now < P["RSI_OVERBOUGHT"] else 0),
                "bb": 10 if 0.20 <= bb_pct <= 0.85 else 0,
                "momentum": 10 if momentum_5 > 0 else 0,
            }
        else:
            scores = {
                "ma_alignment": 20 if fast_now < slow_now else 0,
                "trend": 15 if price < trend_now else 0,
                "vwap": 15 if 0 < price < vwap else 0,
                "macd": 15 if macd_hist < 0 and macd_hist <= macd_prev_hist else (7 if macd_hist < 0 else 0),
                "rsi": 15 if 38 <= rsi_now <= 55 else (8 if P["RSI_OVERSOLD"] < rsi_now <= 60 else 0),
                "bb": 10 if 0.15 <= bb_pct <= 0.80 else 0,
                "momentum": 10 if momentum_5 < 0 else 0,
            }
        return sum(scores.values()), " ".join(f"{k}={v}" for k, v in scores.items())

    # --------------------------------------------------------
    # Compute signal (tutti gli indicatori)
    # --------------------------------------------------------

    def compute_signal(self, symbol: str) -> StrategyState | None:
        P  = self.P
        df = self._closed_signal_bars(self._get_bars_cached(symbol))

        if df is None:
            return None

        min_needed = max(P["TREND_WINDOW"], P["SLOW_WINDOW"],
                         P["ATR_WINDOW"], P["RSI_WINDOW"],
                         P["MACD_SLOW"] + P["MACD_SIGNAL"],
                         P["BB_WINDOW"]) + 10

        if len(df) < min_needed:
            logger.warning("%s: barre insufficienti %d < %d (uso storia multi-giorno, attendere).",
                           symbol, len(df), min_needed)
            return None

        # Moving averages
        df["fast_ma"]  = df["close"].rolling(P["FAST_WINDOW"]).mean()
        df["slow_ma"]  = df["close"].rolling(P["SLOW_WINDOW"]).mean()
        df["trend_ma"] = df["close"].rolling(P["TREND_WINDOW"]).mean()

        # ATR
        pc  = df["close"].shift(1)
        tr  = pd.concat([
            df["high"] - df["low"],
            (df["high"] - pc).abs(),
            (df["low"]  - pc).abs(),
        ], axis=1).max(axis=1)
        df["atr"] = tr.rolling(P["ATR_WINDOW"]).mean()

        # RSI
        df["rsi"] = self._calc_rsi(df["close"], P["RSI_WINDOW"])

        # MACD
        df["macd_line"], df["macd_signal"], df["macd_hist"] = self._calc_macd(df["close"])

        # Bollinger
        df["bb_upper"], df["bb_mid"], df["bb_lower"] = self._calc_bollinger(df["close"])

        # VWAP (di sessione)
        df["vwap"] = self._calc_vwap(df)

        # Dollar volume
        df["dollar_volume"]     = df["close"] * df["volume"]
        df["avg_dollar_volume"] = df["dollar_volume"].rolling(20).mean()
        df["avg_volume"]        = df["volume"].shift(1).rolling(20).mean()

        # Il limite è un tetto rigido: un mercato turbolento non può alzarlo.
        df["bar_range_pct"] = (df["high"] - df["low"]) / df["close"]
        effective_vol_threshold = P["MAX_BAR_VOLATILITY_PCT"]

        last = df.iloc[-1]
        prev = df.iloc[-2]

        price       = float(last["close"])
        fast_now    = float(last["fast_ma"])
        slow_now    = float(last["slow_ma"])
        trend_now   = float(last["trend_ma"])
        fast_prev   = float(prev["fast_ma"])
        slow_prev   = float(prev["slow_ma"])
        atr_now     = float(last["atr"])
        rsi_now     = float(last["rsi"])
        macd_hist   = float(last["macd_hist"])
        macd_prev   = float(prev["macd_hist"])
        macd_line   = float(last["macd_line"])
        macd_sig    = float(last["macd_signal"])
        bb_upper    = float(last["bb_upper"])
        bb_lower    = float(last["bb_lower"])
        vwap        = float(last["vwap"]) if not pd.isna(last["vwap"]) else 0.0
        avg_vol     = max(float(last["avg_volume"]), 1.0)
        avg_dv      = float(last["avg_dollar_volume"])
        vol_ratio   = float(last["volume"]) / avg_vol
        bar_vol     = float(last["bar_range_pct"])
        trend_str   = abs(fast_now - slow_now) / price if price > 0 else 0.0
        atr_pct     = atr_now / price if price > 0 else 0.0

        # Bollinger %B: posizione del prezzo all'interno delle bande
        bb_range = bb_upper - bb_lower
        bb_pct   = (price - bb_lower) / bb_range if bb_range > 0 else 0.5

        # Momentum 5 barre
        if len(df) >= P["MOMENTUM_BARS"] + 1:
            price_n_ago = float(df["close"].iloc[-(P["MOMENTUM_BARS"] + 1)])
            momentum_5  = (price / price_n_ago) - 1 if price_n_ago > 0 else 0.0
        else:
            momentum_5 = 0.0

        # Non convertire NaN/inf in conferme implicite di entrata.
        indicators = [price, fast_now, slow_now, trend_now, fast_prev, slow_prev,
                      atr_now, atr_pct, rsi_now, macd_hist, macd_prev, macd_line,
                      macd_sig, bb_upper, bb_lower, vwap, avg_dv, avg_vol,
                      vol_ratio, bar_vol, trend_str, bb_pct, momentum_5]
        if not all(math.isfinite(value) for value in indicators) or atr_now <= 0 or vwap <= 0:
            logger.warning("%s: indicatori non validi — skip.", symbol)
            return None

        bullish_cross = fast_prev <= slow_prev and fast_now > slow_now
        bearish_cross = fast_prev >= slow_prev and fast_now < slow_now

        long_regime_ok = (
            price > trend_now
            and fast_now > slow_now
            and trend_now >= float(df["trend_ma"].iloc[-6])
            and price > vwap
            and trend_str >= P["MIN_TREND_STRENGTH_PCT"]
            and bar_vol <= effective_vol_threshold
            and avg_dv >= P["MIN_AVG_DOLLAR_VOLUME"]
            and macd_line >= macd_sig
        )
        short_regime_ok = (
            P.get("SHORTS_ENABLED", False)
            and price < trend_now
            and fast_now < slow_now
            and trend_now <= float(df["trend_ma"].iloc[-6])
            and price < vwap
            and trend_str >= P["MIN_TREND_STRENGTH_PCT"]
            and bar_vol <= effective_vol_threshold
            and avg_dv >= P["MIN_AVG_DOLLAR_VOLUME"]
            and macd_line <= macd_sig
        )

        long_score, long_score_detail = self._compute_score(
            "long",
            price, fast_now, slow_now, fast_prev, slow_prev,
            trend_now, vwap, rsi_now, macd_hist, macd_prev,
            bb_pct, momentum_5, long_regime_ok,
        )
        short_score, short_score_detail = self._compute_score(
            "short",
            price, fast_now, slow_now, fast_prev, slow_prev,
            trend_now, vwap, rsi_now, macd_hist, macd_prev,
            bb_pct, momentum_5, short_regime_ok,
        )
        ml_prediction = self._ml_prediction_from_bars(symbol, df)
        ml_bonus = 0
        ml_suggestion = "WAIT"
        ml_up_prob = float("nan")
        ml_validation_acc = float("nan")
        ml_samples = 0
        if ml_prediction:
            ml_suggestion = ml_prediction.suggestion
            ml_up_prob = ml_prediction.up_probability
            ml_validation_acc = ml_prediction.validation_accuracy
            ml_samples = ml_prediction.samples
            if P.get("ML_TRADING_ENABLED", False) and ml_prediction.suggestion == "BUY":
                ml_bonus = int(P.get("ML_SCORE_BONUS", 0))

        long_entry_ok = (
            long_regime_ok
            and P.get("LONG_RSI_MIN", 0.0) <= rsi_now <= P.get("LONG_RSI_MAX", P["RSI_OVERBOUGHT"])
            and vol_ratio >= P["MIN_VOLUME_RATIO"]
            and P.get("LONG_BB_MIN", 0.0) <= bb_pct <= P.get("LONG_BB_MAX", 0.95)
            and P.get("LONG_MOMENTUM_MIN", -1.0) <= momentum_5 <= P.get("LONG_MOMENTUM_MAX", 1.0)
            and P.get("MIN_ATR_PCT", 0.0) <= atr_pct <= P.get("MAX_ATR_PCT", 1.0)
            and 0.0 <= (price - fast_now) / atr_now <= P.get("MAX_ENTRY_EXTENSION_ATR", 1.25)
            and min(100, long_score + ml_bonus) >= P["BUY_SCORE_THRESHOLD"]
        )
        short_entry_ok = (
            short_regime_ok
            and P.get("SHORT_RSI_MIN", P["RSI_OVERSOLD"]) <= rsi_now <= P.get("SHORT_RSI_MAX", 100.0)
            and vol_ratio >= max(P["MIN_VOLUME_RATIO"], 1.0)
            and P.get("SHORT_BB_MIN", 0.05) <= bb_pct <= P.get("SHORT_BB_MAX", 1.0)
            and P.get("SHORT_MOMENTUM_MIN", -1.0) <= momentum_5 <= P.get("SHORT_MOMENTUM_MAX", 1.0)
            and P.get("MIN_ATR_PCT", 0.0) <= atr_pct <= P.get("MAX_ATR_PCT", 1.0)
            and short_score >= P.get("SHORT_SCORE_THRESHOLD", P["BUY_SCORE_THRESHOLD"])
        )

        # Due opportunità causali anche senza un nuovo incrocio delle medie:
        # recupero della media dopo un pullback, oppure continuazione confermata.
        lookback = max(int(P.get("ENTRY_PULLBACK_LOOKBACK", 5)), 2)
        recent = df.iloc[-(lookback + 1):-1]
        touched_fast = bool((recent["low"] <= recent["fast_ma"] + 0.25 * recent["atr"]).any())
        resuming = (
            price > float(prev["close"])
            and price >= fast_now
            and macd_hist > 0
            and macd_hist >= macd_prev
        )
        pullback_buy_signal = (
            P.get("DYNAMIC_LONG_ENTRIES", True)
            and long_entry_ok and touched_fast and resuming
            and (float(prev["close"]) <= fast_prev or price > float(prev["high"]))
        )
        continuation_buy_signal = (
            P.get("DYNAMIC_LONG_ENTRIES", True)
            and long_entry_ok and resuming and momentum_5 > 0
        )
        ml_buy_signal = (
            P.get("ML_TRADING_ENABLED", False)
            and ml_suggestion == "BUY" and long_entry_ok and resuming
        )
        active_exit_signal = (
            P.get("ACTIVE_EXIT_ON_WEAKNESS", False)
            and price < fast_now
            and macd_hist < 0
            and momentum_5 < 0
            and rsi_now < 48.0
        )
        ml_exit_signal = (
            P.get("ML_TRADING_ENABLED", False)
            and ml_suggestion == "EXIT"
            and price < fast_now
            and momentum_5 < 0
        )

        if long_entry_ok and (bullish_cross or pullback_buy_signal or continuation_buy_signal or ml_buy_signal):
            signal = "BUY"
            score = min(100, long_score + ml_bonus)
            signal_source = ("CROSSOVER" if bullish_cross else "PULLBACK" if pullback_buy_signal
                             else "CONTINUATION" if continuation_buy_signal else "ML")
            score_detail = (
                f"LONG {signal_source} raw={long_score} ml_bonus={ml_bonus} "
                f"ml={ml_suggestion}:{ml_up_prob:.3f} {long_score_detail}"
            )
            regime_ok = long_regime_ok
            entry_ok = long_entry_ok
        elif bearish_cross or active_exit_signal or ml_exit_signal:
            signal = "SELL"
            score = short_score
            signal_source = "CROSSOVER" if bearish_cross else ("ML" if ml_exit_signal else "WEAKNESS")
            score_detail = f"SHORT {signal_source} ml={ml_suggestion}:{ml_up_prob:.3f} {short_score_detail}"
            regime_ok = short_regime_ok
            entry_ok = short_entry_ok
        else:
            signal = "HOLD"
            score = max(long_score, short_score)
            score_detail = (
                f"ML[{ml_suggestion}:{ml_up_prob:.3f}] "
                f"LONG[{long_score_detail}] SHORT[{short_score_detail}]"
            )
            regime_ok = long_regime_ok or short_regime_ok
            entry_ok = False

        state = StrategyState(
            symbol=symbol, timestamp=str(last["timestamp"]),
            last_price=price, fast_ma=fast_now, slow_ma=slow_now,
            trend_ma=trend_now, vwap=vwap,
            atr=atr_now, atr_pct=atr_pct, rsi=rsi_now,
            macd_line=macd_line, macd_signal=macd_sig, macd_hist=macd_hist,
            bb_upper=bb_upper, bb_lower=bb_lower, bb_pct=bb_pct,
            momentum_5=momentum_5, signal=signal,
            score=score, score_details=score_detail,
            last_bar_volatility=bar_vol, trend_strength_pct=trend_str,
            avg_dollar_volume=avg_dv, volume_ratio=vol_ratio,
            regime_ok=regime_ok, entry_ok=entry_ok,
            ml_up_prob=ml_up_prob, ml_suggestion=ml_suggestion,
            ml_validation_acc=ml_validation_acc, ml_samples=ml_samples,
        )
        self.append_csv_row(SIGNAL_LOG_FILE, {
            **asdict(state), "score_details": score_detail
        })
        return state

    # --------------------------------------------------------
    # Position meta management
    # --------------------------------------------------------

    def _store_pos_meta(self, symbol: str, entry: float, atr: float, qty: float, side: str):
        P = self.P
        if side == "short":
            meta = PositionMeta(
                side=side,
                entry_price=entry,
                entry_time=self.now_utc().isoformat(),
                atr_at_entry=atr,
                stop_price=entry + P["STOP_LOSS_ATR_MULT"] * atr,
                take_price=entry - P["TAKE_PROFIT_ATR_MULT"] * atr,
                trail_price=entry + P["TRAILING_STOP_ATR_MULT"] * atr,
                breakeven_set=False,
                partial_done=False,
                qty_original=qty,
            )
        else:
            meta = PositionMeta(
                side=side,
                entry_price=entry,
                entry_time=self.now_utc().isoformat(),
                atr_at_entry=atr,
                stop_price=entry - P["STOP_LOSS_ATR_MULT"] * atr,
                take_price=entry + P["TAKE_PROFIT_ATR_MULT"] * atr,
                trail_price=entry - P["TRAILING_STOP_ATR_MULT"] * atr,
                breakeven_set=False,
                partial_done=False,
                qty_original=qty,
            )
        self.set_pos_meta(symbol, meta)

    def _update_position_levels(self, symbol: str, price: float, atr: float):
        d = self.get_pos_meta(symbol)
        if not d or not all(math.isfinite(v) and v > 0 for v in (price, atr)):
            return
        P = self.P
        entry = d["entry_price"]
        initial_atr = d["atr_at_entry"]
        initial_risk = P["STOP_LOSS_ATR_MULT"] * initial_atr
        direction = -1 if d.get("side") == "short" else 1
        favorable = (price - entry) * direction
        # Soglie ancorate all'ingresso: ATR in calo non attiva prematuramente il trailing.
        if favorable >= initial_risk * P.get("TRAILING_ACTIVATION_R", 1.0):
            d["trailing_active"] = True
        if d.get("trailing_active", False):
            trail = price - direction * P["TRAILING_STOP_ATR_MULT"] * max(atr, initial_atr * 0.75)
            d["trail_price"] = max(d["trail_price"], trail) if direction > 0 else min(d["trail_price"], trail)
        if not d["breakeven_set"] and favorable >= P["BREAKEVEN_ATR_TRIGGER"] * initial_atr:
            cost_buffer = entry * 2 * P["ESTIMATED_COST_BPS_PER_SIDE"] / 10000
            stop = entry + direction * cost_buffer
            d["stop_price"] = max(d["stop_price"], stop) if direction > 0 else min(d["stop_price"], stop)
            d["breakeven_set"] = True
        self.state["positions_meta"][symbol] = d

    def _check_exit(self, symbol: str, price: float) -> str | None:
        d = self.get_pos_meta(symbol)
        if not d or not math.isfinite(price) or price <= 0:
            return None
        direction = -1 if d.get("side") == "short" else 1
        if (price - d["stop_price"]) * direction <= 0:
            return "STOP_LOSS"
        if not d.get("partial_done", False) and (price - d["take_price"]) * direction >= 0:
            return "TAKE_PROFIT"
        if d.get("trailing_active", False) and (price - d["trail_price"]) * direction <= 0:
            return "TRAILING_STOP"
        return None

    def _check_time_exit(self, symbol: str) -> bool:
        """Esce se la posizione è aperta da troppo tempo senza profitto."""
        d = self.get_pos_meta(symbol)
        if not d:
            return False
        entry_time = datetime.fromisoformat(d["entry_time"])
        hold_minutes = (self.now_utc() - entry_time).total_seconds() / 60
        return hold_minutes > self.P["MAX_HOLD_BARS"]

    # --------------------------------------------------------
    # Risk
    # --------------------------------------------------------

    def get_daily_pnl(self) -> float:
        return float(self.state["daily_realized_pnl"].get(self.today_str(), 0.0))

    def get_weekly_pnl(self) -> float:
        return float(self.state["weekly_realized_pnl"].get(self.week_str(), 0.0))

    def record_pnl(self, symbol: str, pnl: float):
        today = self.today_str()
        week  = self.week_str()
        self.state["daily_realized_pnl"][today]  = self.get_daily_pnl()  + pnl
        self.state["weekly_realized_pnl"][week]  = self.get_weekly_pnl() + pnl
        symbol_daily = self.state.setdefault("symbol_daily_realized_pnl", {}).setdefault(today, {})
        symbol_daily[symbol] = float(symbol_daily.get(symbol, 0.0)) + pnl
        self.state["symbol_last_pnl"][symbol]    = pnl

        # Aggiorna consecutive losses per simbolo
        losses = self.state.setdefault("symbol_losses", {})
        if pnl < 0:
            losses[symbol] = losses.get(symbol, 0) + 1
        else:
            losses[symbol] = 0

    def _snapshot_equity_open(self, equity: float):
        self.state["equity_at_day_open"].setdefault(self.today_str(), equity)
        self.state["equity_at_week_open"].setdefault(self.week_str(), equity)

    def daily_loss_triggered(self, equity: float) -> bool:
        day = self.today_str()
        halted = self.state.setdefault("daily_risk_halts", {})
        ref = float(self.state["equity_at_day_open"].get(day, equity))
        if not math.isfinite(equity) or equity <= 0 or (ref > 0 and equity <= ref * (1 - self.P["MAX_DAILY_LOSS_PCT"])):
            halted[day] = True
        return bool(halted.get(day, False))

    def weekly_loss_triggered(self, equity: float) -> bool:
        week = self.week_str()
        halted = self.state.setdefault("weekly_risk_halts", {})
        ref = float(self.state["equity_at_week_open"].get(week, equity))
        if not math.isfinite(equity) or equity <= 0 or (ref > 0 and equity <= ref * (1 - self.P["MAX_WEEKLY_LOSS_PCT"])):
            halted[week] = True
        return bool(halted.get(week, False))

    def symbol_daily_loss_triggered(self, symbol: str) -> bool:
        symbol_daily = self.state.setdefault("symbol_daily_realized_pnl", {}).setdefault(self.today_str(), {})
        pnl = float(symbol_daily.get(symbol, 0.0))
        limit = float(self.P.get("MAX_SYMBOL_DAILY_LOSS_USD", 0.0) or 0.0)
        return limit > 0 and pnl <= -limit

    def is_in_cooldown(self, symbol: str) -> bool:
        ts = self.state["cooldowns"].get(symbol)
        return bool(ts) and self.now_utc() < datetime.fromisoformat(ts)

    def set_cooldown(self, symbol: str, after_loss: bool = False):
        """Cooldown adattivo: raddoppia dopo una perdita."""
        minutes = self.P["COOLDOWN_MINUTES_AFTER_EXIT"]
        if after_loss:
            minutes = max(minutes * self.P["COOLDOWN_LOSS_MULTIPLIER"], LOSS_REENTRY_COOLDOWN_MINUTES)
        until = self.now_utc() + timedelta(minutes=minutes)
        self.state["cooldowns"][symbol] = until.isoformat()

    def consecutive_losses_exceeded(self, symbol: str) -> bool:
        n = self.state.get("symbol_losses", {}).get(symbol, 0)
        return n >= self.P["MAX_CONSECUTIVE_LOSSES"]

    # --------------------------------------------------------
    # Position sizing con breadth adjustment
    # --------------------------------------------------------

    def calculate_qty(
        self, price: float, atr: float, equity: float, breadth: float,
        signal_score: int | None = None, ml_up_prob: float | None = None,
        ml_validation_acc: float | None = None, symbol: str | None = None,
    ) -> float:
        """Budget senza leva; stop e costi stimati limitano il rischio pianificato.

        Ogni tetto include l'acquisto proposto e gli ordini buy già pendenti.
        Gli stop non garantiscono il prezzo di esecuzione in caso di gap.
        """
        P = self.P
        if self.state.get("pending_executions") or any(
            meta.get("exit_required") for meta in self.state.get("positions_meta", {}).values()
        ):
            return 0.0
        if not all(math.isfinite(v) for v in (price, atr, equity, breadth)) or min(price, atr, equity) <= 0:
            return 0.0
        if not P["MIN_ATR_PCT"] <= atr / price <= P["MAX_ATR_PCT"]:
            return 0.0
        if breadth < P["LONG_BREADTH_MIN"] or breadth > 1:
            return 0.0
        account = self.get_account()
        cash = float(account.cash)
        buying_power = float(account.buying_power)
        account_equity = float(account.equity)
        if not all(math.isfinite(v) for v in (cash, buying_power, account_equity)):
            return 0.0
        equity = min(equity, account_equity)
        if equity <= 0 or self.daily_loss_triggered(equity) or self.weekly_loss_triggered(equity):
            return 0.0
        if bool(getattr(account, "trading_blocked", False)) or bool(getattr(account, "account_blocked", False)):
            return 0.0
        costs = price * (2 * P["ESTIMATED_COST_BPS_PER_SIDE"] / 10000)
        risk_per_share = P["STOP_LOSS_ATR_MULT"] * atr + costs
        reward = P["TAKE_PROFIT_ATR_MULT"] * atr - costs
        if reward / risk_per_share < P["MIN_NET_REWARD_RISK"]:
            logger.info("Sizing nullo: rendimento/rischio netto stimato insufficiente.")
            return 0.0

        positions = self.get_all_positions()
        def group(ticker):
            return next((k for k, members in EXPOSURE_GROUPS.items() if ticker in members), "other")
        candidate_group = group(symbol)
        gross = group_value = open_risk = pending_value = 0.0
        held = set()
        for position in positions:
            ticker = str(position.symbol)
            held.add(ticker)
            market_value = abs(float(position.market_value))
            if not math.isfinite(market_value):
                return 0.0
            gross += market_value
            if group(ticker) == candidate_group:
                group_value += market_value
            meta = self.get_pos_meta(ticker)
            if not meta:
                # Posizione esterna senza stop verificato: nessuna nuova assunzione di rischio.
                open_risk += market_value
                continue
            # Per prudenza il budget considera lo stop iniziale del broker,
            # non il trailing locale che potrebbe non essere stato eseguito.
            entry_atr = float(meta.get("atr_at_entry", 0.0))
            entry_price = float(meta.get("entry_price", 0.0))
            if entry_atr <= 0 or entry_price <= 0 or not math.isfinite(entry_atr + entry_price):
                return 0.0
            open_risk += abs(float(position.qty)) * (P["STOP_LOSS_ATR_MULT"] * entry_atr + entry_price * 2 * P["ESTIMATED_COST_BPS_PER_SIDE"] / 10000)
        orders = self.trading_client.get_orders(filter=GetOrdersRequest(status=QueryOrderStatus.OPEN, limit=500))
        pending_symbols = set()
        for order in orders:
            side = getattr(order.side, "value", order.side)
            if str(side).lower() != "buy":
                continue
            ticker = str(order.symbol)
            if float(getattr(order, "notional", None) or 0) > 0 and not getattr(order, "qty", None):
                return 0.0
            remaining = max(float(order.qty or 0) - float(order.filled_qty or 0), 0.0)
            if remaining <= 0:
                continue
            pending_symbols.add(ticker)
            pending_price = float(getattr(order, "limit_price", None) or 0)
            if pending_price <= 0:
                # Un market order pendente non ha un prezzo massimo verificabile.
                return 0.0
            value = remaining * pending_price
            if not math.isfinite(value):
                return 0.0
            pending_value += value
            gross += value
            open_risk += value  # Riserva prudente finché l'eseguito non è riconciliato.
            if group(ticker) == candidate_group:
                group_value += value
        if len(held | pending_symbols) >= P["MAX_SIMULTANEOUS_POSITIONS"]:
            return 0.0
        if symbol and symbol in held | pending_symbols:
            return 0.0
        notional_budget = min(
            equity * min(P["ALLOCATION_PCT"], P["MAX_POSITION_PCT"]),
            equity * P["MAX_TOTAL_EXPOSURE_PCT"] - gross,
            equity * P["MAX_CORRELATED_EXPOSURE_PCT"] - group_value,
            cash - equity * P["CASH_RESERVE_PCT"] - pending_value,
            buying_power - pending_value,
        )
        risk_budget = min(equity * P["RISK_PER_TRADE_PCT"],
                          equity * P["MAX_PORTFOLIO_RISK_PCT"] - open_risk)
        if notional_budget <= 0 or risk_budget <= 0:
            return 0.0
        # Il buffer costi assorbe anche un piccolo scostamento dell'eseguito.
        qty = min(notional_budget / (price + costs), risk_budget / risk_per_share)
        precision = 1 if P.get("WHOLE_SHARES_ONLY", True) else 1000
        qty = max(math.floor(qty * precision) / precision, 0.0)
        return qty if qty * price >= P["MIN_NOTIONAL"] else 0.0

    def _submit(self, order: MarketOrderRequest, context: dict | None = None):
        """Write intent before the only submit attempt; recover ambiguous results by ID."""
        import uuid
        symbol = order.symbol
        pending = self.state.setdefault("pending_executions", {})
        if symbol in pending:
            raise RuntimeError(f"Ordine {symbol} ancora da riconciliare: invio duplicato bloccato")
        order.client_order_id = f"rlb-{uuid.uuid4().hex}"
        intent = dict(context or {})
        intent.update(symbol=symbol, client_order_id=order.client_order_id,
                      order_id=None, created_at=self.now_utc().isoformat())
        pending[symbol] = intent
        self._save_state()  # Must raise on failure: no durable journal means no trade.
        try:
            result = self.trading_client.submit_order(order_data=order)
        except Exception as exc:
            # A timeout may happen AFTER Alpaca accepted the order. Never resubmit.
            try:
                result = self.trading_client.get_order_by_client_id(order.client_order_id)
            except Exception as recovery_exc:
                status = getattr(exc, "status_code", None)
                if isinstance(status, int) and 400 <= status < 500 and status not in (408, 409, 429):
                    pending.pop(symbol, None)  # Explicit broker rejection, no accepted order.
                    self._save_state()
                logger.error("Esito invio %s non confermato; verifica client_order_id=%s: %s",
                             symbol, order.client_order_id, exc)
                raise exc from recovery_exc
        intent["order_id"] = str(result.id)
        self._save_state()
        self._apply_execution_fill(result, intent)
        if self._order_terminal(result):
            self._complete_execution_intent(symbol, intent, result)
        return result

    def _apply_execution_fill(self, order, context: dict):
        qty = float(getattr(order, "filled_qty", 0) or 0)
        avg = float(getattr(order, "filled_avg_price", 0) or 0)
        if qty <= 0 or avg <= 0 or not math.isfinite(qty * avg):
            return
        ledger = self.state.setdefault("execution_fills", {})
        key = str(order.id)
        previous = ledger.get(key, {"qty": 0.0, "notional": 0.0})
        delta = qty - float(previous["qty"])
        if delta <= 1e-8:
            return
        notional = qty * avg - float(previous["notional"])
        price = notional / delta
        symbol, action = context["symbol"], context.get("action", "UNKNOWN")
        meta = self.get_pos_meta(symbol)
        pnl = None
        if action == "BUY":
            if meta is None:
                meta = dict(context["plan"])
                self.state["positions_meta"][symbol] = meta
            meta.update(entry_price=avg, qty_original=qty, entry_order_id=key,
                        broker_protected=(self._order_value(getattr(order, "status", "")) == "filled"))
        elif action in ("SELL", "COVER"):
            entry = float(context.get("entry_price", 0) or (meta or {}).get("entry_price", 0))
            if entry > 0:
                pnl = delta * ((entry - price) if action == "COVER" else (price - entry))
                # Book cash PnL per fill, but count a losing trade only once at full closure.
                losses = self.state.setdefault("symbol_losses", {}).get(symbol, 0)
                last = self.state.setdefault("symbol_last_pnl", {}).get(symbol)
                self.record_pnl(symbol, pnl)
                self.state["symbol_losses"][symbol] = losses
                if last is None:
                    self.state["symbol_last_pnl"].pop(symbol, None)
                else:
                    self.state["symbol_last_pnl"][symbol] = last
            if meta:
                meta["closed_qty"] = float(meta.get("closed_qty", 0)) + delta
                meta["realized_pnl"] = float(meta.get("realized_pnl", 0)) + (pnl or 0)
        ledger[key] = {"qty": qty, "notional": qty * avg}
        row = dict(timestamp=str(getattr(order, "filled_at", None) or self.now_utc().isoformat()),
                   symbol=symbol, action=action, qty=delta, price=price, notional=notional,
                   reason=context.get("reason", "BROKER_FILL"), pnl_realized=pnl,
                   score=context.get("score", 0))
        self._save_state()  # Ledger/PnL committed together; duplicate broker updates are harmless.
        self.append_csv_row(TRADE_LOG_FILE, row)
        self._session_trades.append(row)
        self._notify_trade(action, symbol, delta, price, row["reason"], pnl=pnl)
        logger.info("FILL %s %s qty=%.4f price=%.4f pnl=%s", action, symbol, delta, price, pnl)

    def _complete_execution_intent(self, symbol: str, intent: dict, order):
        self.state.setdefault("pending_executions", {}).pop(symbol, None)
        meta = self.get_pos_meta(symbol)
        if intent.get("action") == "BUY" and meta and self._order_value(order.status) != "filled":
            # Alpaca bracket exits activate only once the entry is FULLY filled.
            meta.update(exit_required=True, exit_reason="INCOMPLETE_BRACKET_ENTRY")
        self._save_state()

    def _reconcile_execution_orders(self):
        for symbol, intent in list(self.state.get("pending_executions", {}).items()):
            try:
                order = (self._read_execution_order(intent["order_id"]) if intent.get("order_id")
                         else self.trading_client.get_order_by_client_id(intent["client_order_id"]))
                intent["order_id"] = str(order.id)
                self._apply_execution_fill(order, intent)
                if self._order_terminal(order):
                    self._complete_execution_intent(symbol, intent, order)
                    continue
                age = (self.now_utc() - datetime.fromisoformat(intent["created_at"])).total_seconds()
                if intent.get("action") == "BUY" and age >= self.P.get("ENTRY_ORDER_TIMEOUT_SECONDS", 30):
                    # Cancel only once, then continue observing until the broker confirms.
                    if self._order_value(order.status) != "pending_cancel":
                        intent["cancel_requested"] = True
                        self._save_state()
                        self.trading_client.cancel_order_by_id(str(order.id))
            except Exception as exc:
                logger.error("Riconciliazione %s non riuscita; nuovi ingressi bloccati: %s", symbol, exc)
        self._save_state()

    def place_buy(self, symbol: str, qty: float):
        raise RuntimeError("Ingresso senza protezione broker disabilitato; usare place_buy_bracket")

    def place_buy_bracket(self, symbol: str, qty: float,
                          take_profit_price: float, stop_loss_price: float,
                          context: dict | None = None):
        if not math.isfinite(qty) or qty < 1 or qty != math.floor(qty):
            raise ValueError("Bracket conservativo: quantità intere positive obbligatorie")
        if not 0 < round(stop_loss_price, 2) < round(take_profit_price, 2):
            raise ValueError("Livelli bracket non validi")
        order = MarketOrderRequest(
            symbol=symbol, qty=int(qty), side=OrderSide.BUY, type=OrderType.MARKET,
            time_in_force=TimeInForce.GTC, order_class=OrderClass.BRACKET,
            take_profit=TakeProfitRequest(limit_price=round(take_profit_price, 2)),
            stop_loss=StopLossRequest(stop_price=round(stop_loss_price, 2)),
        )
        return self._submit(order, context=context)

    def place_sell(self, symbol: str, qty: float, context: dict | None = None):
        if qty <= 0 or not math.isfinite(qty):
            return None
        return self._submit(MarketOrderRequest(
            symbol=symbol, qty=qty, side=OrderSide.SELL, type=OrderType.MARKET,
            time_in_force=TimeInForce.DAY,
        ), context=context)

    def place_short(self, symbol: str, qty: float):
        raise RuntimeError("Nuove posizioni short disabilitate nel profilo conservativo")

    def place_cover(self, symbol: str, qty: float, context: dict | None = None):
        if qty <= 0 or not math.isfinite(qty):
            return None
        return self._submit(MarketOrderRequest(
            symbol=symbol, qty=qty, side=OrderSide.BUY, type=OrderType.MARKET,
            time_in_force=TimeInForce.DAY,
        ), context=context)

    def _close_position(self, symbol: str, reason: str, expected_side: str | None = None) -> bool:
        """Cancel owned protection, confirm cancellation/fills, then close the fresh remainder."""
        self._reconcile_execution_orders()
        if self.has_pending_execution(symbol):
            return False
        position = self.get_position(symbol)
        if position is None:
            return False
        side = self._order_value(getattr(position, "side", "long"))
        if expected_side is not None and side != expected_side:
            return False
        meta = self.get_pos_meta(symbol)
        if not meta:
            # Allows conservative liquidation of an inherited position, with broker cost basis.
            meta = dict(side=side, entry_price=float(position.avg_entry_price),
                        qty_original=abs(float(position.qty)), entry_time=self.now_utc().isoformat())
            self.state["positions_meta"][symbol] = meta
        meta.update(exit_required=True, exit_reason=reason)
        self._save_state()
        orders = self._open_symbol_orders(symbol)
        owned = set()
        if meta.get("entry_order_id"):
            parent = self._read_execution_order(meta["entry_order_id"])
            owned.add(str(parent.id))
            owned.update(str(leg.id) for leg in getattr(parent, "legs", None) or [])
        if any(str(o.id) not in owned for o in orders):
            logger.error("Chiusura %s rinviata: ordini non gestiti dal bot presenti", symbol)
            return False
        for order in orders:
            try:
                self.trading_client.cancel_order_by_id(str(order.id))
            except Exception as exc:
                logger.warning("Cancellazione %s da verificare: %s", order.id, exc)
        for _ in range(int(self.P.get("ORDER_STATUS_POLLS", 3))):
            # Poll EVERY formerly open order: accepted cancellation is not terminal cancellation.
            confirmed = [self._read_execution_order(str(o.id)) for o in orders]
            for order in confirmed:
                self._apply_execution_fill(order, dict(symbol=symbol, action="COVER" if side == "short" else "SELL",
                                                      reason="BROKER_PROTECTIVE_EXIT", entry_price=meta["entry_price"]))
            if all(self._order_terminal(o) for o in confirmed) and not self._open_symbol_orders(symbol):
                break
            time.sleep(float(self.P.get("ORDER_STATUS_POLL_SECONDS", 0.25)))
        else:
            logger.warning("Chiusura %s in attesa di cancellazione confermata", symbol)
            return False
        position = self.get_position(symbol)  # A protective leg may have filled during cancellation.
        if position is None:
            self._finish_closed_position(symbol, meta)
            return True
        if self._order_value(getattr(position, "side", "long")) != side:
            logger.error("Lato posizione %s cambiato durante cancellazione; intervento richiesto", symbol)
            return False
        qty = abs(float(position.qty))
        context = dict(symbol=symbol, action="COVER" if side == "short" else "SELL", reason=reason,
                       entry_price=float(position.avg_entry_price))
        result = self.place_cover(symbol, qty, context) if side == "short" else self.place_sell(symbol, qty, context)
        if result is not None and self._order_terminal(result) and self.get_position(symbol) is None:
            self._finish_closed_position(symbol, meta)
        return result is not None

    @staticmethod
    def _trade_reason_text(reason: str) -> str:
        labels = {
            "STARTUP_AUTO_BUY_ONCE": "Acquisto iniziale una tantum: miglior candidato confermato all'avvio.",
            "BUY_SCORE_OK": "Ingresso long: score tecnico sopra soglia.",
            "SELL_CROSSOVER": "Uscita: segnale tecnico ribassista/crossover.",
            "STOP_LOSS": "Uscita difensiva: stop loss raggiunto.",
            "TAKE_PROFIT": "Uscita profit: target raggiunto.",
            "TRAILING_STOP": "Uscita: trailing stop raggiunto.",
            "PARTIAL_TAKE_PROFIT": "Presa parziale di profitto.",
            "TIME_EXIT": "Uscita per tempo massimo in posizione.",
            "FORCE_FLAT_BEFORE_CLOSE": "Uscita forzata prima della chiusura mercato.",
            "SHORT_SCORE_OK": "Ingresso short: score ribassista sopra soglia.",
            "BUY_CROSSOVER": "Chiusura short: segnale rialzista/crossover.",
        }
        return labels.get(str(reason), str(reason))

    def _notify_trade(
        self,
        action: str,
        symbol: str,
        qty: float,
        price: float,
        reason: str,
        pnl: float | None = None,
        extra: list[str] | None = None,
    ):
        if not TRADE_PUSH_NOTIFICATIONS:
            return

        mode_label = "PAPER" if self.paper else "LIVE"
        icon = {
            "BUY": "🟢",
            "SELL": "⚪️",
            "SHORT": "🔴",
            "COVER": "⚪️",
            "SELL_PARTIAL": "⚪️",
            "COVER_PARTIAL": "⚪️",
        }.get(action, "⚪️")
        action_label = {
            "BUY": "BUY",
            "SELL": "SELL",
            "SHORT": "SHORT",
            "COVER": "COVER",
            "SELL_PARTIAL": "SELL parziale",
            "COVER_PARTIAL": "COVER parziale",
        }.get(action, action)

        value = qty * price
        context_lines: list[str] = []
        try:
            account = self.get_account()
            equity = float(account.equity)
            day_open = float(self.state.get("equity_at_day_open", {}).get(self.today_str(), equity) or equity)
            day_delta = equity - day_open
            day_pct = (day_delta / day_open * 100.0) if day_open else 0.0
            exposure_pct = self.get_total_exposure_pct() * 100.0
            open_positions = self.get_open_positions_count()
            impact_pct = (value / equity * 100.0) if equity else 0.0
            initial_ctx = self._initial_equity_context(equity)
            context_lines = [
                "",
                *_push_section("Portfolio", [
                    ("Equity", _money(equity)),
                    ("Day", f"{_signed_money(day_delta)} ({_signed_pct(day_pct)})"),
                    ("Impact", f"{impact_pct:.2f}% equity"),
                    ("Expo", f"{exposure_pct:.1f}% · Pos {open_positions}/{self.P['MAX_SIMULTANEOUS_POSITIONS']}"),
                ]),
            ]
            if initial_ctx:
                context_lines.extend([
                    "",
                    *_push_section("Initial Equity", [
                        ("Start", _money(initial_ctx["start_equity"])),
                        ("Now", _money(initial_ctx["current_equity"])),
                        ("P/L", f"{_signed_money(initial_ctx['delta'])} ({_signed_pct(initial_ctx['pct'])})"),
                        ("Since", str(initial_ctx["started_at"])[:10] or "n/d"),
                    ]),
                ])
        except Exception as exc:
            logger.debug("Contesto notifica trade non disponibile: %s", exc)

        lines = [
            f"{icon} STOCKBOT · {mode_label} trade",
            f"{icon} {action_label} · {symbol}",
            _push_rule(),
            *_push_section("Order", [
                ("Time", self.now_utc().strftime("%H:%M UTC")),
                ("Qty", f"{qty:.4f}"),
                ("Price", _money(price)),
                ("Value", _money(value)),
            ]),
        ]
        if pnl is not None:
            lines.extend(["", *_push_section("PnL", [("Realized", _signed_money(pnl))])])
        lines.extend(context_lines)
        if extra:
            lines.append("")
            lines.extend(extra)
        lines.extend(["", *_push_section("Decision", [
            ("Signal", reason),
            ("Why", self._trade_reason_text(reason)),
        ])])

        priority = 1 if pnl is not None and pnl < 0 else 0
        sound = "siren" if priority == 1 else "pushover"
        try:
            pushover_send("\n".join(lines), title=f"STOCKBOT · {mode_label} trade", priority=priority, sound=sound)
        except Exception as exc:
            logger.warning("Notifica trade non inviata: %s", exc)

    # --------------------------------------------------------
    # Execute buy
    # --------------------------------------------------------

    def execute_buy(self, state: StrategyState, reason: str, breadth: float, qty_override: float | None = None) -> bool:
        symbol, P = state.symbol, self.P
        if not P.get("BROKER_BRACKET_ORDERS", True):
            logger.error("BUY %s bloccato: protezione broker obbligatoria", symbol)
            return False
        if not state.entry_ok or not self.is_regular_session() or not self._entry_time_window_ok()[0]:
            return False
        try:
            stamp = datetime.fromisoformat(str(state.timestamp).replace("Z", "+00:00"))
            age = (self.now_utc() - stamp).total_seconds()
        except (ValueError, TypeError):
            return False
        if age < 0 or age > P.get("MAX_SIGNAL_BAR_AGE_SECONDS", 180):
            logger.warning("BUY %s bloccato: segnale non fresco", symbol)
            return False
        if self.has_pending_execution() or self.has_open_orders(symbol) or self.get_position(symbol) is not None:
            return False
        account = self.get_account()
        equity = float(account.equity)
        self._snapshot_equity_open(equity)
        if (self.get_open_positions_count() >= P["MAX_SIMULTANEOUS_POSITIONS"]
                or self.get_total_exposure_pct() >= P["MAX_TOTAL_EXPOSURE_PCT"]
                or self.daily_loss_triggered(equity) or self.weekly_loss_triggered(equity)
                or self.is_in_cooldown(symbol) or self.consecutive_losses_exceeded(symbol)
                or self.symbol_daily_loss_triggered(symbol)
                or breadth < P.get("LONG_BREADTH_MIN", 0.0)
                or not self.market_regime_allows("long")):
            return False
        qty = self.calculate_qty(state.last_price, state.atr, equity, breadth,
                                 signal_score=state.score, ml_up_prob=state.ml_up_prob,
                                 ml_validation_acc=state.ml_validation_acc, symbol=symbol)
        if qty_override is not None:
            if not math.isfinite(float(qty_override)) or qty_override <= 0:
                return False
            qty = min(qty, float(qty_override))  # A requested amount can only REDUCE risk sizing.
        qty = math.floor(qty)
        if qty < 1:
            logger.info("BUY %s bloccato: budget insufficiente per una quota protetta", symbol)
            return False
        stop = round(state.last_price - P["STOP_LOSS_ATR_MULT"] * state.atr, 2)
        take = round(state.last_price + P["TAKE_PROFIT_ATR_MULT"] * state.atr, 2)
        if not 0 < stop < state.last_price < take:
            return False
        plan = asdict(PositionMeta(
            side="long", entry_price=state.last_price, entry_time=self.now_utc().isoformat(),
            atr_at_entry=state.atr, stop_price=stop, take_price=take,
            trail_price=state.last_price - P["TRAILING_STOP_ATR_MULT"] * state.atr,
            qty_original=qty,
        ))
        context = dict(action="BUY", reason=reason, score=state.score, plan=plan)
        order = self.place_buy_bracket(symbol, qty, take, stop, context=context)
        if order is None or self._order_value(order.status) in {"rejected", "canceled", "expired"}:
            return False
        self._mark_investment_started_if_needed(account)
        logger.info("BUY %s inviato qty=%d, stato=%s; contabilità solo su fill confermati", symbol, qty, order.status)
        return True

    def execute_short(self, state: StrategyState, reason: str, breadth: float):
        logger.info("SHORT %s disabilitato nel profilo conservativo", state.symbol)
        return False

    def execute_sell(self, state: StrategyState, reason: str, partial: bool = False):
        if partial:
            logger.info("Presa parziale %s disabilitata: conservare la protezione bracket", state.symbol)
            return False
        return self._close_position(state.symbol, reason, expected_side="long")

    def execute_cover(self, state: StrategyState, reason: str, partial: bool = False):
        if partial:
            return False
        return self._close_position(state.symbol, reason, expected_side="short")

    # --------------------------------------------------------
    # Per-symbol logic
    # --------------------------------------------------------

    def run_for_symbol(self, symbol: str, breadth: float, precomputed_state: StrategyState | None = None):
        if self.has_pending_execution(symbol):
            return
        qty = self.get_position_qty(symbol)
        meta = self.get_pos_meta(symbol)
        if qty != 0:
            if not meta:
                # Non vendere posizioni esterne alla strategia.
                return
            # Le uscite per orario e rischio non dipendono dal feed degli indicatori.
            if self._force_flat_before_close():
                self._close_position(symbol, "FORCE_FLAT_BEFORE_CLOSE")
                return
            if meta.get("exit_required") or self._check_time_exit(symbol):
                self._close_position(symbol, meta.get("exit_reason", "TIME_EXIT"))
                return
            state = precomputed_state or self.compute_signal(symbol)
            if state is None:
                return  # Lo stop iniziale rimane presso il broker.
            self._update_position_levels(symbol, state.last_price, state.atr)
            reason = self._check_exit(symbol, state.last_price)
            if reason:
                self._close_position(symbol, reason)
            elif (qty > 0 and state.signal == "SELL") or (qty < 0 and state.signal == "BUY"):
                # Nessuna eccezione che mantenga una perdita solo perché ancora piccola.
                self._close_position(symbol, "SELL_CROSSOVER" if qty > 0 else "BUY_CROSSOVER")
            return
        if self.has_open_orders(symbol) or not self._entry_time_window_ok()[0]:
            return
        state = precomputed_state or self.compute_signal(symbol)
        if state is not None and state.signal == "BUY" and state.entry_ok:
            self.execute_buy(state, "BUY_SCORE_OK", breadth)

    def _manage_open_positions(self, risk_halt: bool = False) -> set[str]:
        managed = set(self.state.get("positions_meta", {}))
        for symbol in sorted(managed):
            try:
                if risk_halt:
                    self._close_position(symbol, "PORTFOLIO_RISK_HALT")
                else:
                    self.run_for_symbol(symbol, 0.0)
            except Exception:
                # Un errore su un titolo non deve saltare le protezioni degli altri.
                logger.exception("Gestione posizione %s fallita; ritento al prossimo ciclo", symbol)
        self._save_state()
        return managed

    def _append_equity_snapshot(self, account=None, breadth: float | None = None, label: str = "snapshot"):
        account = account or self.get_account()
        cash    = float(account.cash)
        mkt     = float(account.long_market_value)
        equity  = float(account.equity)
        n_pos   = self.get_open_positions_count()
        breadth_value = "" if breadth is None else round(float(breadth), 2)
        self.append_csv_row(EQUITY_LOG_FILE, {
            "timestamp": self.now_utc().isoformat(),
            "cash": cash,
            "portfolio_value": mkt,
            "equity": equity,
            "daily_pnl": self.get_daily_pnl(),
            "weekly_pnl": self.get_weekly_pnl(),
            "open_positions": n_pos,
            "market_breadth": breadth_value,
        })
        logger.info(
            "EQUITY %s cash=%.2f mkt=%.2f eq=%.2f | "
            "daily=%+.2f weekly=%+.2f | pos=%d breadth=%s",
            label, cash, mkt, equity,
            self.get_daily_pnl(), self.get_weekly_pnl(),
            n_pos, "n/d" if breadth is None else f"{breadth * 100:.0f}%",
        )

    def _append_report_equity_snapshot(self):
        try:
            self._append_equity_snapshot(label="report_sync")
        except Exception as exc:
            logger.warning("Snapshot equity pre-report non salvato: %s", exc)

    def log_equity_snapshot(self, breadth: float):
        self._append_equity_snapshot(breadth=breadth, label="cycle")

    # --------------------------------------------------------
    # Health
    # --------------------------------------------------------

    def log_health(self):
        try:
            import resource
            mem_mb = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024
        except Exception:
            mem_mb = 0.0
        uptime = self.now_utc() - self._start_time
        losses = self.state.get("symbol_losses", {})
        logger.info(
            "HEALTH uptime=%s cycles=%d mem=%.1fMB mode=%s | losses=%s",
            str(uptime).split(".")[0], self._cycle_count, mem_mb,
            "PAPER" if self.paper else "LIVE", losses,
        )

    # --------------------------------------------------------
    # Session report
    # --------------------------------------------------------

    def _write_session_report(self):
        self._append_report_equity_snapshot()
        report = self._build_market_close_report(self.today_str())
        if not report:
            logger.info("Nessun trade completato in questa sessione.")
            return

        logger.info("\n%s", report)
        try:
            with open(REPORT_FILE, "a", encoding="utf-8") as f:
                f.write(report + "\n\n")
        except OSError as exc:
            logger.error("Report non salvato: %s", exc)

    # --------------------------------------------------------
    # Main loop
    # --------------------------------------------------------

    def run_once(self):
        self._cycle_count += 1
        self._auto_reset_daily_pnl()
        if not self.has_internet_connection():
            self.wait_until_connection_restored()
            return
        self._notify_connection_restored_if_needed()
        if not self.is_regular_session():
            return
        self._sync_positions_meta()
        try:
            account = self.get_account()
            self._ensure_today_equity_baselines(account)
            equity = float(account.equity)
            risk_halt = self.daily_loss_triggered(equity) or self.weekly_loss_triggered(equity)
        except Exception:
            self._manage_open_positions()
            raise  # Nessun nuovo ingresso se saldo o guardrail non sono verificabili.
        self._save_state()  # Conserva il blocco anche dopo un riavvio.
        managed = self._manage_open_positions(risk_halt=risk_halt)
        if risk_halt:
            logger.warning("Limite perdita raggiunto: liquidazione gestita e nuovi ingressi sospesi.")
            return
        # Prima le posizioni aperte, poi la ricerca delle nuove opportunità.
        data_ready, _, _ = self._market_data_ready()
        unresolved_position = any(meta.get("exit_required") for meta in self.state.get("positions_meta", {}).values())
        if (not data_ready or self.has_pending_execution() or unresolved_position
                or getattr(self, "_execution_sync_failed", False) or not self._entry_time_window_ok()[0]):
            return
        breadth = self.compute_market_breadth()
        if breadth >= self.P["LONG_BREADTH_MIN"] and self.market_regime_allows("long"):
            candidates = []
            for symbol in self._active_symbols():
                if symbol in managed or self._is_crypto_symbol(symbol):
                    continue
                try:
                    state = self.compute_signal(symbol)
                    if state and state.signal == "BUY" and state.entry_ok:
                        candidates.append(state)
                except Exception:
                    logger.exception("Valutazione candidato %s fallita", symbol)
            # Selezione per qualità, non per posizione nella lista SYMBOLS.
            candidates.sort(key=lambda item: (-item.score, item.atr_pct, item.symbol))
            for state in candidates:
                if not self._running or self.has_pending_execution():
                    break
                try:
                    self.run_for_symbol(state.symbol, breadth, precomputed_state=state)
                except Exception:
                    logger.exception("Ingresso %s fallito", state.symbol)
        for operation in (
            self._emit_market_open_report_once,
            self._scan_alpaca_candidates_if_due,
            lambda: self.log_equity_snapshot(breadth),
            self._emit_pending_prediction_reports_if_ready,
            self._emit_important_movement_alerts_if_due,
            self._emit_so_far_report_if_due,
        ):
            try:
                operation()
            except Exception:
                logger.exception("Report/scansione non completato")
        if self._cycle_count % HEALTH_LOG_EVERY_N == 0:
            self.log_health()
        self._save_state()

    def run_forever(self):
        P = self.P
        active_symbols = self._active_symbols()
        logger.info(
            "Avvio ResearchLiveBot %s | symbols=%s | mode=%s",
            BOT_VERSION, active_symbols, "PAPER" if self.paper else "LIVE",
        )
        logger.info(
            "PARAMS | fast=%d slow=%d trend=%d | macd=%d/%d/%d | bb=%d×%.1fσ | "
            "score_thr=%d | stop=%.1fx take=%.1fx trail=%.1fx | "
            "alloc=%.0f%% risk/trade=%.2f%% | max_pos=%d exp=%.0f%% | "
            "daily=%.0f%% weekly=%.0f%% cooldown=%dmin",
            P["FAST_WINDOW"], P["SLOW_WINDOW"], P["TREND_WINDOW"],
            P["MACD_FAST"], P["MACD_SLOW"], P["MACD_SIGNAL"],
            P["BB_WINDOW"], P["BB_STD"],
            P["BUY_SCORE_THRESHOLD"],
            P["STOP_LOSS_ATR_MULT"], P["TAKE_PROFIT_ATR_MULT"], P["TRAILING_STOP_ATR_MULT"],
            P["ALLOCATION_PCT"] * 100, P["RISK_PER_TRADE_PCT"] * 100,
            P["MAX_SIMULTANEOUS_POSITIONS"], P["MAX_TOTAL_EXPOSURE_PCT"] * 100,
            P["MAX_DAILY_LOSS_PCT"] * 100, P["MAX_WEEKLY_LOSS_PCT"] * 100,
            P["COOLDOWN_MINUTES_AFTER_EXIT"],
        )

        try:
            self._emit_startup_report()
        except Exception as exc:
            logger.error("Report avvio: %s", exc)

        systemd_notify("READY=1\nSTATUS=ResearchLiveBot avviato")

        try:
            while self._running:
                systemd_notify("WATCHDOG=1\nSTATUS=ResearchLiveBot ciclo principale attivo")
                try:
                    if not self.has_internet_connection():
                        self.wait_until_connection_restored()
                        if not self._running:
                            break

                    if not self.is_regular_session():
                        secs = self._seconds_until_next_open()
                        logger.info(
                            "Mercato chiuso: bot in attesa della prossima apertura tra %s.",
                            _compact_duration(secs),
                        )
                        self._emit_market_close_report_once()
                        self._wait_for_market_open()
                        if not self._running:
                            break
                        try:
                            self._ensure_today_equity_baselines()
                            self._emit_market_open_report_once()
                        except Exception as exc:
                            logger.error("Report riapertura mercato: %s", exc)

                    cycle_start = time.monotonic()
                    self.run_once()

                    elapsed  = time.monotonic() - cycle_start

                    # Se il mercato si è chiuso durante il ciclo, non dormire:
                    # torna subito al loop principale che gestirà _wait_for_market_open
                    if not self.is_regular_session():
                        logger.info("Mercato chiuso al termine del ciclo. Attendo riapertura.")
                        self._emit_market_close_report_once()
                        continue

                    sleep    = max(0.0, SLEEP_SECONDS - elapsed)
                    deadline = time.monotonic() + sleep
                    while self._running and time.monotonic() < deadline:
                        time.sleep(1)
                except KeyboardInterrupt:
                    break
                except Exception as exc:
                    logger.exception("Errore nel loop principale, il bot resta attivo: %s", exc)
                    self._save_state()
                    deadline = time.monotonic() + 30.0
                    while self._running and time.monotonic() < deadline:
                        time.sleep(1)

        finally:
            logger.info("Bot in chiusura...")
            if not self.is_regular_session():
                self._emit_market_close_report_once()
            else:
                self._write_session_report()
            self._save_state()
            self._cleanup_pid()
            logger.info("Bot fermato.")


# ============================================================
# ENTRYPOINT
# ============================================================

if __name__ == "__main__":
    if "--test-pushover" in sys.argv:
        logger.info(
            "Test Pushover | token=%s | user=%s",
            "configurato" if PUSHOVER_TOKEN else "mancante",
            "configurato" if PUSHOVER_USER else "mancante",
        )
        ok = pushover_send(
            "Canale notifiche attivo.\nSe ricevi questo messaggio, Pushover funziona.",
            title="Pushover test",
            sound="pushover",
        )
        raise SystemExit(0 if ok else 2)

    bot = ResearchLiveBot()
    bot.run_forever()
