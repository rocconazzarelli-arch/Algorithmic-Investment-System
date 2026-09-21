# Algorithmic Investment System

A Python-based research project for systematic market analysis, risk-aware position sizing, automated order management, and portfolio monitoring through the Alpaca API.

> **Important:** Paper trading is the default. Live trading is explicitly gated behind an environment variable and should only be enabled after independent validation. This repository is for educational and research purposes and does not constitute financial advice.

## Overview

The system implements an intraday, long-oriented trading workflow built around:

- trend confirmation and continuation / pullback logic;
- volatility-aware signals using ATR and other technical indicators;
- market-regime filtering;
- equity- and stop-distance-based position sizing;
- portfolio and correlated-exposure limits;
- broker-side bracket protection;
- stop-loss, take-profit, trailing-stop, and break-even logic;
- daily, weekly, and per-symbol loss controls;
- automated reconciliation, logging, and monitoring;
- dynamic discovery/watchlist logic for stocks, ETFs, and selected crypto assets;
- an experimental ML layer that is disabled for trading by default.

## Architecture

```text
Market Data
    ↓
Signal & Feature Analysis
    ↓
Market-Regime / Risk Filters
    ↓
Position Sizing
    ↓
Order & Protection Logic
    ↓
Broker Execution
    ↓
Reconciliation, Logging & Monitoring
```

## Tech Stack

- Python
- NumPy
- pandas
- Alpaca-py
- python-dotenv
- Alpaca Trading & Market Data APIs

## Safety by Default

The application defaults to paper trading through `ALPACA_PAPER=true`.

Live mode requires both:

```text
ALPACA_PAPER=false
ENABLE_LIVE_TRADING=true
```

This double opt-in is intentional to reduce the risk of accidental live execution.

## Setup

### 1. Clone the repository

```bash
git clone https://github.com/rocconazzarelli-arch/algorithmic-investment-system.git
cd algorithmic-investment-system
```

### 2. Create a virtual environment

```bash
python3 -m venv .venv
source .venv/bin/activate
```

### 3. Install dependencies

```bash
pip install -r requirements.txt
```

### 4. Configure environment variables

Copy the example file:

```bash
cp .env.example .env
```

Then add your own Alpaca credentials to `.env`.

Never commit `.env` or real API credentials.

### 5. Run in paper mode

```bash
python investment_bot.py
```

## Runtime Data

The application creates runtime state, logs, trade records, signals, and equity history in its data directory. These files are intentionally excluded from version control through `.gitignore`.

## Configuration

Most strategy parameters are defined in `investment_bot.py`. Additional runtime settings can be configured through environment variables documented in `.env.example`.

The default symbol universe includes broad-market ETFs and large-cap equities, while optional discovery pools can be configured through environment variables.

## Project Status

This is an independently developed research and portfolio project. Strategy thresholds and risk parameters are hypotheses that require validation and are not guarantees of future performance.

## Disclaimer

This software is provided for educational, research, and portfolio purposes only. It is not financial, investment, legal, or tax advice. Trading involves risk, including possible loss of capital. Historical or simulated behavior does not guarantee future results.
