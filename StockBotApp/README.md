# Stock Bot for macOS

A native macOS dashboard for the bot's live Alpaca account.

## What it shows

- value, cash, buying power and invested capital;
- an interactive chart of the capital, by week or month, with the value under the pointer and the period's low and high;
- the allocation, and each position with its profit and loss;
- open orders and the state of the market;
- optionally, whether the server's SSH port answers (not whether the bot process is running).

It refreshes every 60 seconds. The chart shows the value of the account in USD: deposits and withdrawals are not
removed, so it is not a measure of the return.

## Build

Requires a Mac with the Apple Command Line Tools and macOS 14 or later.

```zsh
chmod +x StockBotApp/build.sh
StockBotApp/build.sh
```

The app is copied to `~/Desktop/Stock Bot.app`. If an app with the same name is already there, the previous build is
kept in `~/Library/Application Support/Stock Bot/previous-build.*`.

## Setup

Keep the credentials outside the repository and the app bundle:

```zsh
mkdir -p "$HOME/Library/Application Support/Stock Bot"
cp .env.example "$HOME/Library/Application Support/Stock Bot/.env"
chmod 600 "$HOME/Library/Application Support/Stock Bot/.env"
```

Fill in `ALPACA_LIVE_API_KEY` and `ALPACA_LIVE_API_SECRET` in that private file. Do not share it or add it to version
control.

The app's settings can change the path of the `.env` file and the IP address of the server without a new build. The IP
is empty by default and is not needed to read the account. The dashboard only makes read requests and never sends
orders.
