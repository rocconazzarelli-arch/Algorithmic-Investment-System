# Documentation visuals

The root README uses GitHub's native Mermaid rendering for the system pipeline, purged model validation,
order lifecycle and LLM + RAG review. Diagram sources live beside their explanations in `../README.md`.

`cover-dark.svg` and `cover-light.svg` illustrate the strategy on an invented market with simulated execution.
They are not real account results, a historical performance backtest or a forecast.

## Educational app screenshots

`screenshots/academy-ranking.jpg` and `screenshots/academy-research.jpg` are actual WKWebView snapshots of the
offline Stock Bot + RAG + LLM app. They show its fixed-seed synthetic market and a hand-written example of an
LLM response. No account data, credentials, personal notes or live model responses are included.

To reproduce the captures on macOS, build locally and use isolated test preferences:

```sh
zsh StockBotAcademy/build.sh --local
"build/StockBotRAGLLM/Stock Bot + RAG + LLM.app/Contents/MacOS/StockBotRAGLLM" --tour /tmp/stockbot-docs-ranking --defaults test.stockbot.docs.ranking --size 1280x820 --only 4
"build/StockBotRAGLLM/Stock Bot + RAG + LLM.app/Contents/MacOS/StockBotRAGLLM" --tour /tmp/stockbot-docs-research --defaults test.stockbot.docs.research --size 1280x820 --only 8
```

The selected frames are `4-1.jpg` and `8-2.jpg`. The capture process prints JavaScript errors, if any, then exits.
