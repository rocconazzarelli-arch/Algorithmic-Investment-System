<div align="center">

<img src="StockBotApp/Assets/StockBotIcon.png" alt="Stock Bot — portfolio app icon" width="100">

# Algorithmic Investment System

**Invest with a process. Understand every decision.**

Long-term quantitative investing · Evidence-based news research · Native macOS apps

[The strategy](#strategy) &nbsp; / &nbsp; [LLM + RAG](#llm--rag) &nbsp; / &nbsp; [Desktop apps](#desktop-apps) &nbsp; / &nbsp; [Get started](#get-started)

</div>

---

A long-term investment bot for a real Alpaca account, a portfolio dashboard, and an interactive app to learn how
the system works. The strategy evaluates completed daily bars, holds a few strong stocks around a core fund
while the trend is up, and moves to bonds, gold and cash when it is not.

| Invest | Investigate | Understand |
| :--- | :--- | :--- |
| **Quantitative strategy** | **LLM + RAG reviewer** | **Two macOS apps** |
| Trend, momentum, validated predictions and portfolio risk limits. | Recent news, retrieved evidence, structured decisions and checked citation IDs. | A read-only portfolio dashboard and eleven animated lessons in Italian. |
| [Explore the logic ↓](#strategy) | [Follow the evidence ↓](#llm--rag) | [See the apps ↓](#desktop-apps) |

> [!WARNING]
> This software can send real orders. No strategy guarantees a profit: trend, momentum and statistical models can
> fail, and the capital can shrink.

## From market data to a reconciled position

```mermaid
flowchart LR
    A["Discover<br/>Refresh the watchlist"] --> B["Evaluate<br/>Trend · momentum · model"]
    B --> C["Allocate<br/>Regime · cash · volatility"]
    C --> D["Review<br/>News evidence + LLM"]
    D --> E["Execute<br/>Save intent · submit once"]
    E --> F["Reconcile<br/>Fills + actual holdings"]
    classDef data fill:#13283e,stroke:#599ed7,color:#e7f2ff
    classDef model fill:#29213c,stroke:#aa8bd9,color:#f0e8ff
    classDef check fill:#30291b,stroke:#c6a657,color:#fff1cf
    class A,B data
    class D model
    class C,E,F check
```

The model contributes to a ranking; the news reviewer can block new buying. An order is complete only after
the broker confirms its execution and the holdings match the intended target.

## Strategy

### See how it reacts

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/cover-dark.svg"><img src="docs/cover-light.svg" alt="Two and a half years of an invented market: price above, allocation to core fund, strongest stocks, bonds, gold and cash below" width="100%"></picture>

*Synthetic market · Simulated execution · An illustration of behaviour, not a return forecast.*

The animation runs the real bot, unchanged, on an **invented market** with a simulated broker. It shows how the
strategy behaves, not what it would earn. No account and no network are needed:

```bash
pip install -r requirements.txt
python simulate.py              # the animation above
python simulate.py --seed 4     # another market
```

### Portfolio rules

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

```mermaid
flowchart LR
    A["Daily features<br/>Momentum · trend · risk"] --> C["Construct each fold<br/>Purge overlapping targets + gap"]
    C --> B["Training only<br/>Fit scaler + logistic model"]
    B --> D["Future validation<br/>Three expanding folds"]
    D --> E{"AUC + Brier<br/>acceptable?"}
    E -->|Yes| F["Use prediction<br/>10% of ranking"]
    E -->|No| G["Ignore prediction"]
```

*Validation scores do not establish profitability.*

## Desktop apps

### Stock Bot · Follow the portfolio

<img src="StockBotApp/Assets/StockBotIcon.png" alt="Stock Bot icon" width="96" align="right">

A SwiftUI dashboard with an interactive chart of the capital, the positions with their profit and loss, open orders,
and the next market opening or closing. It reads the account every 60 seconds with GET requests only, and never
sends orders. Build and setup: [StockBotApp/README.md](StockBotApp/README.md).

### Stock Bot + RAG + LLM · Learn the system

[Stock Bot + RAG + LLM](StockBotAcademy/README.md) is a separate offline macOS app with eleven Italian lessons,
animated mathematical illustrations, quizzes, saved progress and a personal notebook. It explains the actual
v6.2 strategy and its limits using synthetic examples; it never accesses credentials or sends orders.
Build with `zsh StockBotAcademy/build.sh` to install it on the Desktop.

<a href="docs/screenshots/academy-ranking.jpg"><img src="docs/screenshots/academy-ranking.jpg" alt="Actual educational app: blue momentum contributions, white risk contributions and violet model contributions build each candidate's ranking" width="100%"></a>

*A working lesson on ranking: change a model percentile and watch the candidates reorder. All data are synthetic.*

| Follow the portfolio | Learn the algorithm |
| :--- | :--- |
| SwiftUI + Swift Charts | AppKit + Three.js + KaTeX |
| Live account value, allocation, positions and orders | 11 Italian chapters, moving mathematics, quizzes and a notebook |
| GET requests only; refreshes every 60 seconds | Offline; no credentials, broker or model calls |
| [Dashboard setup](StockBotApp/README.md) | [Lessons, build and credits](StockBotAcademy/README.md) |

## Get started

### Explore without a real account

Run the [synthetic simulation](#see-how-it-reacts), or build the offline educational app on macOS 14+ with the
Apple Command Line Tools:

```sh
zsh StockBotAcademy/build.sh
```

The bundled lessons work without Node. To edit them, run `npm ci` in `StockBotAcademy/`, then rebuild.

### Run on a real account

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

## Verification

```bash
pip install -r requirements-dev.txt
pytest -q
```

The offline tests use synthetic data and a simulated broker, and send no orders. They cover the live-only configuration,
the choice of candidates, the predictive model, the allocation, the watchlist and order handling. The educational
app's calculations are compared with the Python strategy, SQLite FTS5 and `hashlib`.

Latest local verification: **73 tests passed**, and both macOS apps compiled. These checks cover implementation
behaviour; they are not a performance backtest or a guarantee of successful real execution.

## Execution and reconciliation

```mermaid
stateDiagram-v2
    [*] --> IntentSaved
    IntentSaved --> Submitted: deterministic client order ID
    Submitted --> Pending: accepted or partial fill
    Pending --> Filled: positive quantity and price
    Filled --> Reconciled: actual holdings match target
    Reconciled --> [*]
    Submitted --> NeedsReview: uncertain transmission
    Pending --> NeedsReview: timeout or terminal failure
    Filled --> NeedsReview: holdings mismatch
    NeedsReview --> Pending: query original order and reconcile
```

*Simplified lifecycle. Uncertain or failed plans suspend new plans and require reconciliation; they are not blindly resubmitted.*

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

## LLM + RAG

The quantitative strategy proposes an allocation. A separate reviewer checks recent evidence before new buying.

```mermaid
flowchart TD
    A["Alpaca news<br/>Last 14 days"] --> B["Filter timestamps + ticker<br/>Chunk and index in SQLite FTS5"]
    B --> C["BM25 retrieval<br/>Up to six distinct article URLs"]
    C --> D["OpenAI Responses<br/>Evidence in · strict JSON out"]
    D --> E{"Validate structure<br/>and citation IDs"}
    E -->|allow| F["Remove research veto<br/>All quantitative checks still apply"]
    E -->|avoid or abstain| G["Block new buying<br/>Keep blocked capital in cash"]
    E -->|Error or insufficient evidence| G
    classDef evidence fill:#13283e,stroke:#599ed7,color:#e7f2ff
    classDef model fill:#29213c,stroke:#aa8bd9,color:#f0e8ff
    class A,B,C evidence
    class D model
```

<details>
<summary><strong>See the research lesson inside the educational app</strong></summary>

<img src="docs/screenshots/academy-research.jpg" alt="Actual offline app: evidence passes through an illustrative LLM to a structured decision and constrained portfolio weight" width="100%">

The LLM response shown here is a hand-written teaching example. The offline app makes no model calls.

</details>

`research_rag.py` retrieves Alpaca news from the last 14 days, filters ticker and publication/update timestamps,
chunks the evidence and indexes it in local SQLite FTS5. BM25 retrieval selects up to six distinct article URLs.
OpenAI Responses receives public news/ticker context only, with strict structured output and no trading tools.

The model may allow, veto or abstain on NEW buying; it cannot change risk limits, force a sale or place orders.
Missing configuration, insufficient recent evidence, invalid citations, provider errors or budget exhaustion
mean abstention: no new purchases/increases. Quantitative reductions remain possible. Blocked capital stays
in cash. Citation IDs are checked, but this does not prove factual correctness or source independence.
This is news research, not a financial-statements valuation model; SEC filings and semantic embeddings are
not implemented.

<details>
<summary><strong>Configuration, usage budget and failure behaviour</strong></summary>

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

</details>

## Explicitly approved execution smoke tests

`live_round_trip.py` coordinates a single time-bounded real buy/sell test using the production order engine
and isolated test state. Its default mode only verifies a private approval file and pinned source hashes.
Execution requires `--execute`, the exact approved window, an active production service and exclusive locking.
It checks the complete portfolio, current quantitative eligibility/regime, research approval and all position,
cash and volatility limits. It never raises the approved notional to meet a minimum.

A durable independent ledger restricts writes to the approved symbol, two deterministic intents and the exact
filled buy quantity. Final verification requires zero residual test shares and unchanged other positions,
in addition to the production engine's fill/target checks. Unresolved exposure or orders keep production paused
and notify the owner. Production research budget/cache are shared; private approvals/results belong outside Git.
One-off server timers are installed only after explicit approval and do not replay missed activations.

## Navigate the source

| Component | Purpose |
| :--- | :--- |
| [`investment_bot.py`](investment_bot.py) | Daily analysis, prediction, risk limits, allocation and order reconciliation |
| [`research_rag.py`](research_rag.py) | News retrieval, evidence selection, structured LLM review and cached research budget |
| [`live_round_trip.py`](live_round_trip.py) | Explicitly approved, time-bounded execution checks with an isolated ledger |
| [`simulate.py`](simulate.py) | Offline invented market and simulated broker |
| [`StockBotApp/`](StockBotApp/README.md) | Read-only native portfolio dashboard |
| [`StockBotAcademy/`](StockBotAcademy/README.md) | Offline interactive explanation of the actual strategy |

References: [Alpaca order lifecycle](https://docs.alpaca.markets/us/docs/orders-at-alpaca),
[Alpaca news](https://docs.alpaca.markets/us/reference/news-3),
[OpenAI Responses](https://platform.openai.com/docs/api-reference/responses).

## Disclaimer

An independent project for research and personal portfolio management. It is not financial, tax or legal advice. Past
returns and tests do not guarantee future results.
