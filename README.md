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

Manual holdings outside the managed universe are left untouched. A manual position on a target ticker blocks the plan.

### A watchlist that renews itself

Every session the bot merges Alpaca's 100 most traded stocks by volume with the 100 most traded by number of trades.
It drops inactive or non-fractionable assets, OTC, recent IPOs, warrants, preferred shares, funds and leveraged or
inverse ETFs, and keeps up to 40 companies for 30 days. A candidate still needs a price of at least 10 dollars,
550 sessions of history, enough liquidity, and to pass every trend and risk filter. Daily activity is only used to
discover names: it never triggers a purchase by itself.

### The predictive model

For each symbol, a logistic model estimates the probability of a return above 2% over the next 63 sessions, from
momentum, distance from the averages, volatility, drawdown and relative volume. Training and validation use three expanding walk-forward folds, purging overlapping 63-session labels and adding a five-session gap. Scalers and baselines are fit on each training fold only, and the model is ignored when its AUC or Brier score misses the minimum. Even when valid, it counts for 10%
of the ranking and cannot rescue a stock that fails the trend and risk filters.

## Stock Bot for macOS

<img src="StockBotApp/Assets/StockBotIcon.png" alt="Stock Bot icon" width="96" align="right">

A SwiftUI dashboard with an interactive chart of the capital, the positions with their profit and loss, open orders,
and the next market opening or closing. It reads the account every 60 seconds with GET requests only, and never
sends orders. Build and setup: [StockBotApp/README.md](StockBotApp/README.md).

### Learn the system

[Stock Bot + RAG + LLM](StockBotAcademy/README.md) is a separate offline macOS app with eleven Italian lessons,
animated mathematical illustrations, quizzes, saved progress and a personal notebook. It explains the actual
v6.2 strategy and its limits using synthetic examples; it never accesses credentials or sends orders.
Build with `zsh StockBotAcademy/build.sh` to install it on the Desktop.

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

The offline tests use synthetic data and a simulated broker, and send no orders. They cover the live-only configuration,
the choice of candidates, the predictive model, the allocation, the watchlist and order handling.

## Version 6.2: reconciliation and news research

Order intents are saved before transmission. An accepted order is not a fill: the plan completes only after
every intended order is filled with positive execution quantity/price and actual broker holdings reconcile to
the target tolerance. Sells must fill before buys are prepared. Partial fills, timeouts, canceled, expired
and rejected orders leave the same plan pending, including across restarts. An uncertain submission is never
blindly retried: the original client order ID is queried instead. Failed or ambiguous plans require manual
reconciliation; new plans remain suspended. State corruption blocks startup, and a process lock prevents
concurrent writers in the same data directory. Manual positions on target tickers block execution.

Portfolio sizing now also checks covariance from at least 126 aligned daily returns, reducing exposure further
when estimated portfolio volatility exceeds the target. There are still no broker-side stop-loss orders:
daily exits depend on the process running. Statistical validation is not a profitability backtest; overlapping
validation labels remain dependent, so the scores are not confidence intervals.

### LLM + RAG

`research_rag.py` retrieves Alpaca news from the last 14 days, filters ticker and publication/update timestamps,
chunks the evidence and indexes it in local SQLite FTS5. BM25 retrieval selects up to six distinct article URLs.
OpenAI Responses receives public news/ticker context only, with strict structured output and no trading tools.

The model may allow, veto or abstain on NEW buying; it cannot change risk limits, force a sale or place orders.
Missing configuration, insufficient recent evidence, invalid citations, provider errors or budget exhaustion
mean abstention: no new purchases/increases. Quantitative reductions remain possible. Blocked capital stays
in cash. Citation IDs are checked, but this does not prove factual correctness or source independence.
This is news research, not a financial-statements valuation model; SEC filings and semantic embeddings are
not implemented.

Configure the PRIVATE environment file before enabling:

```text
RESEARCH_ENABLED=true
OPENAI_API_KEY=...
OPENAI_RESEARCH_MODEL=...
OPENAI_RESEARCH_REASONING_EFFORT=
RESEARCH_MAX_CALLS_PER_DAY=4
```

Choose a model supporting Responses and structured outputs. No paid request occurs until all three settings
are present. The persisted budget counts attempts including timeouts: four calls/day by default, not a dollar
spending cap. Output is bounded to 650 tokens and reports are cached for six hours. Reports preserve evidence,
timestamps, citations, model/response IDs and provider token usage in ignored runtime data. Optional reasoning
effort must be supported by the selected model; for `gpt-6-luna`, `none` reserves the small output budget for
the JSON answer. Changing the effort invalidates cached reports. An exhausted API credit balance is a provider
failure and does not permit new buying. Test responses are mocked; live LLM integration
requires valid credentials and a separate read-only smoke check.

References: [Alpaca order lifecycle](https://docs.alpaca.markets/us/docs/orders-at-alpaca),
[Alpaca news](https://docs.alpaca.markets/us/reference/news-3),
[OpenAI Responses](https://platform.openai.com/docs/api-reference/responses).

## Disclaimer

An independent project for research and personal portfolio management. It is not financial, tax or legal advice. Past
returns and tests do not guarantee future results.
