# Stock Bot for macOS

Dashboard macOS nativa per il conto Alpaca LIVE del bot finanziario.

## Funzioni

- valore, liquidità, potere d'acquisto e capitale investito;
- grafico interattivo del capitale, con selettore settimana/mese;
- linea sfumata azzurro/viola, lettura al passaggio del mouse e minimo/massimo;
- allocazione e dettaglio delle posizioni con P/L;
- ordini aperti e stato del mercato;
- controllo opzionale della porta SSH del server (non del processo del bot);
- aggiornamento automatico ogni 60 secondi;
- credenziali lette dal file `.env` in `~/Library/Application Support/Stock Bot/.env`, mai incluse nel bundle.

Il grafico rappresenta il valore del conto in USD, non una misura di rendimento
depurata da versamenti o prelievi.

## Build

Richiede un Mac con Apple Command Line Tools e macOS 14 o successivo.

```zsh
chmod +x StockBotApp/build.sh
StockBotApp/build.sh
```

Il bundle finale viene copiato in `~/Desktop/Stock Bot.app`.
Se un'app con lo stesso nome è già presente, la build precedente viene conservata
in `~/Library/Application Support/Stock Bot/previous-build.*`.

## Configurazione

Preparare il file delle credenziali fuori dal repository e dal bundle:

```zsh
mkdir -p "$HOME/Library/Application Support/Stock Bot"
cp .env.example "$HOME/Library/Application Support/Stock Bot/.env"
chmod 600 "$HOME/Library/Application Support/Stock Bot/.env"
```

Compilare `ALPACA_LIVE_API_KEY` e `ALPACA_LIVE_API_SECRET` nel file privato.
Non condividere il file né inserirlo nel controllo di versione.

Le impostazioni dell'app permettono di cambiare il percorso del file `.env` e l'IP del server senza ricompilare.
L'IP è vuoto per impostazione predefinita; non è necessario per leggere il conto.
La dashboard esegue solo richieste di lettura e non invia ordini.
