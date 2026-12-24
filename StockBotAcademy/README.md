# Stock Bot Academy

Native offline macOS study companion for Stock Bot v6.2. Eleven Italian chapters explain discovery, daily data,
regime detection, ranking, logistic regression, purged walk-forward validation, allocation, news RAG, order
reconciliation and runtime limits. Each includes a manipulable mathematical illustration, abbreviated code,
a knowledge check, completion tracking and a private notebook with text export.

The vector illustrations are original: dark mathematical boards, geometric diagrams and colored curves.
No third-party video, artwork, audio or assets are included. All market examples are synthetic.
The app never reads environment files, makes broker/LLM requests, or sends orders. The repository link opens
only when the user clicks it. Educational content is versioned, not a live operational dashboard.

Requires macOS 14+ and Apple Command Line Tools. Build with:

```sh
zsh StockBotAcademy/build.sh
```

Installs `~/Desktop/Stock Bot Academy.app` and preserves an existing app in a private backup folder.
The existing Stock Bot portfolio dashboard is untouched. Notes and progress are stored in the macOS preferences
domain `local.rocco.stockbot.academy` and persist between launches.
