# Documentation visuals

Every picture is one dark SVG that moves on its own, without scripts. `film`, `gates`, `folds` and `evidence` are drawn from the numbers that the educational app computes on its invented market (`StockBotAcademy/src/model`).
`orders` shows the life of an order and contains no data.

`film.svg` explains the size of each position and `cover.svg` illustrates the strategy, both on an invented market with simulated execution.
They are not real account results, a historical performance backtest or a forecast.

## Educational app

`../StockBotAcademy/docs/app.webp` records four lessons of the app frame by frame, with a pointer drawn on top; `../StockBotAcademy/docs/cover.svg`
redraws the training of the model, with the 1,200 days and the weights of the lesson.

`screenshots/academy-ranking.jpg` and `screenshots/academy-research.jpg` are actual WKWebView snapshots of the
offline Stock Bot + RAG + LLM app. They show its fixed-seed synthetic market and what the bot does when the
LLM does not answer. No account data, credentials, personal notes or live model responses are included.

To reproduce the captures on macOS, build locally and use isolated test preferences:

```sh
zsh StockBotAcademy/build.sh --local
"build/StockBotRAGLLM/Stock Bot + RAG + LLM.app/Contents/MacOS/StockBotRAGLLM" --tour /tmp/stockbot-docs-ranking --defaults test.stockbot.docs.ranking --size 1280x820 --only 4
"build/StockBotRAGLLM/Stock Bot + RAG + LLM.app/Contents/MacOS/StockBotRAGLLM" --tour /tmp/stockbot-docs-research --defaults test.stockbot.docs.research --size 1280x820 --only 8
```

The selected frames are `4-1.jpg` and `8-4b.jpg` (`b` means after the reader's answer). The capture process prints JavaScript errors, if any, then exits.
