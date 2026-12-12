<picture><source media="(prefers-color-scheme: dark)" srcset="docs/cover-dark.svg"><img src="docs/cover-light.svg" alt="Two and a half years of an invented market: the price line above, and below it how the strategy splits the portfolio between a core fund, strong stocks, bonds and gold, and cash" width="100%"></picture>

# Algorithmic Investment System

A long-term investment bot for a real Alpaca account, and a native macOS app to follow it. It looks at the market
once a day, holds a few strong stocks around a core fund while the trend is up, and moves to bonds, gold
and cash when it is not.

> [!WARNING]
> This software can send real orders. No strategy guarantees a profit: trend, momentum and statistical models can
> fail, and the capital can shrink.

## See how it reacts

The animation runs the real bot, unchanged, on an **invented market** with a simulated broker. It shows how the
strategy behaves, not what it would earn. No account and no network are needed:

```bash
pip install -r requirements.txt
python simulate.py              # the run above
python simulate.py --seed 4     # another market
```

## Strategy

The bot does not trade within the day. It uses only completed daily bars, with a core-satellite approach.

| | |
|---|---|
| **Is the market calm?** | A regime filter reads the benchmark against its 50- and 200-day averages, and how many stocks are rising |
| **When it is** (`RISK_ON`) | One core ETF and up to three satellites, ranked by momentum over 3, 6 and 12 months |
| **When it is not** (`RISK_OFF`) | Bond ETFs, gold or cash |
| **What is left out** | Anything below its 200-day average or with negative momentum; high volatility and deep drawdowns are penalised |
| **Size of each position** | Inversely proportional to volatility, 35% at most, aiming at 15% volatility for the portfolio |
| **Always** | At least 10% in cash, four positions at most, a monthly rebalance, or earlier if the decline is confirmed |

Positions opened by hand are never touched. The bot only changes the symbols it recorded itself or that are part of
the new target.

### A watchlist that renews itself

Every session the bot merges Alpaca's 100 most traded stocks by volume with the 100 most traded by number of trades.
It drops inactive or non-fractionable assets, OTC, recent IPOs, warrants, preferred shares, funds and leveraged or
inverse ETFs, and keeps up to 40 companies for 30 days. A candidate still needs a price of at least 10 dollars,
550 sessions of history, enough liquidity, and to pass every trend and risk filter. Daily activity is only used to
discover names: it never triggers a purchase by itself.

### The predictive model

For each symbol, a logistic model estimates the probability of a return above 2% over the next 63 sessions, from
momentum, distance from the averages, volatility, drawdown and relative volume. Training and validation are separated
in time, and the model is ignored when its AUC or Brier score misses the minimum. Even when valid, it counts for 10%
of the ranking and cannot rescue a stock that fails the trend and risk filters.

## Stock Bot for macOS

<img src="StockBotApp/Assets/StockBotIcon.png" alt="Stock Bot icon" width="96" align="right">

A SwiftUI dashboard with an interactive chart of the capital, the positions with their profit and loss, open orders,
and the next market opening or closing. It reads the account every 60 seconds with GET requests only, and never
sends orders. Build and setup: [StockBotApp/README.md](StockBotApp/README.md).

## Run it on a real account

The bot refuses paper accounts and generic credentials. Both switches and the live keys are required in `.env`:

```text
ALPACA_PAPER=false
ENABLE_LIVE_TRADING=true
ALPACA_LIVE_API_KEY=...
ALPACA_LIVE_API_SECRET=...
```

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
python investment_bot.py
```

It writes three files in `BOT_DATA_DIR`: `long_term_state.json` (regime, managed positions, protection against
duplicate orders), `long_term_decisions.csv` (history of the rebalancing plans) and `long_term_bot.log`.

Keys, `.env` files, runtime data and built apps are kept out of the repository.

## Tests

```bash
pip install -r requirements-dev.txt
pytest -q
```

The 16 tests use synthetic data and a simulated broker, and send no orders. They cover the live-only configuration,
the choice of candidates, the predictive model, the allocation, the watchlist and order handling.

## Disclaimer

An independent project for research and personal portfolio management. It is not financial, tax or legal advice. Past
returns and tests do not guarantee future results.
