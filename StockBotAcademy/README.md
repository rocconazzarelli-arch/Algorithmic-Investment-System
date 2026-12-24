<picture><source media="(prefers-color-scheme: dark)" srcset="docs/cover-dark.svg"><img src="docs/cover-light.svg" alt="1,200 days of an invented stock spread along a logistic curve while the model learns to tell the days before a rise from the others" width="100%"></picture>

# Stock Bot + RAG + LLM

An offline macOS app that explains Stock Bot v6.2 with moving mathematics. Eleven chapters in Italian follow one
decision from the first list of companies to the confirmed order: discovery, trend, market regime, ranking, logistic
regression, purged walk-forward validation, position sizing, news retrieval (RAG) with an LLM reviewer, order
reconciliation and running time.

The picture above comes from the chapter on prediction. Each dot is a day of an invented stock, green if the price rose
by more than 2% in the next 63 sessions. The model starts by giving every day the same chance, then separates them in
500 steps.

It replaces Stock Bot Academy 1.0. The lessons, code excerpts, questions, notebook and saved progress are the same;
the drawings are new.

## What it shows

<img src="docs/app.webp" alt="The app moving through four lessons: the choice of the stocks, the training windows, the ranking of the news and the training of the model" width="100%">

Each chapter has three parts: **Capire** (3 or 4 steps, each with one idea and something to move), **Nel codice** (a
short excerpt of the strategy) and **Mettiti alla prova** (one question). Colours keep one meaning everywhere: blue is
observed data, green passes, red is stopped or at risk, gold is a threshold or what you are moving, violet is an
average or an estimate.

<img src="../docs/screenshots/academy-ranking.jpg" alt="The actual ranking lesson: weighted blue, white and violet contributions form the score for each synthetic candidate" width="100%">

*Move a model percentile to see the ranking change. Every instrument and value in this preview is synthetic.*

Nothing on screen is drawn by hand to look right. The app contains one invented market, 61 instruments over 1,515
sessions from a fixed seed, and a JavaScript port of the strategy that runs on it: the averages, the 500 steps of
gradient descent, the folds, the inverse-volatility weights, the BM25 scores and the SHA-256 plan identifier are all
computed. `test_academy_math.py` compares the port with the real `investment_bot` functions, SQLite FTS5 and `hashlib`.

The LLM answers in the RAG chapter are examples written by hand. The app has no network access, reads no credentials,
contacts no broker or model and sends no orders. The repository link opens in the browser only when clicked.
Teaching material, not investment advice.

## Build

Requires macOS 14 or later and the Apple Command Line Tools.

```sh
zsh StockBotAcademy/build.sh
```

This installs `~/Desktop/Stock Bot + RAG + LLM.app`. An app already there, or the old Stock Bot Academy, is moved to
`~/Library/Application Support/Stock Bot Academy/sostituite` and never deleted. Add `--local` to build only in `build/`.

`web/app.js` is included, so Node is needed only to change the lessons: run `npm ci` in this folder, then build.
`package-lock.json` pins the dependency versions used to generate the bundle.

Keys: arrows or space to move, 1–9 and 0 for the first ten chapters, A to replay a step, R to reset the camera, Q for the notebook.

| Path | Contents |
| --- | --- |
| `src/model/` | The invented market and the port of the strategy |
| `src/chapters/` | One file for each chapter |
| `src/engine/` | Camera, clock and the shapes that glide from one step to the next |
| `src/content.js` | Titles, code excerpts, questions and answers |
| `app/` | The macOS window, its menus and the icon |

Notes and progress stay in the macOS preferences domain `local.rocco.stockbot.academy`, as in version 1.0.

## Checks

```sh
python -m pytest StockBotAcademy/test_academy_math.py
```

The app can photograph every step in a window that stays in the background, with its own test preferences:

```sh
"build/StockBotRAGLLM/Stock Bot + RAG + LLM.app/Contents/MacOS/StockBotRAGLLM" --tour /tmp/tour --defaults test.stockbot --size 1120x700
```

## Credits

The visual language is inspired by the mathematics videos of 3Blue1Brown. This project is not affiliated with that
channel and uses none of its material. Drawings use [three.js](https://threejs.org) and formulas
[KaTeX](https://katex.org), both under the MIT licence. `StockBotSerif` is a renamed subset of Latin Modern Roman by
GUST, under the [GUST Font License](https://www.gust.org.pl/projects/e-foundry/licenses).
Full texts: [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
