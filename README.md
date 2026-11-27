# Algorithmic Investment System

Sistema LIVE per investimenti sistematici di medio-lungo periodo tramite Alpaca.

Include **Stock Bot**, un'app macOS nativa per visualizzare il portafoglio LIVE,
la sua allocazione e l'andamento del capitale.

<img src="StockBotApp/Assets/StockBotIcon.png" alt="Icona Stock Bot" width="120">

> Il software può inviare ordini reali. Nessuna strategia garantisce profitto:
> trend, momentum e modelli statistici possono fallire e il capitale può diminuire.

## Strategia v6.1

La versione corrente non effettua trading intraday. Utilizza esclusivamente
barre giornaliere completate e applica un processo core-satellite:

- filtro di regime su SPY, SMA50/SMA200 e ampiezza del mercato;
- selezione relativa mediante momentum a 3, 6 e 12 mesi;
- esclusione dei titoli sotto SMA200 o con momentum assoluto negativo;
- penalizzazione di volatilità e drawdown;
- modello logistico a 63 sedute, validato cronologicamente e usato soltanto
  come componente minoritaria del ranking;
- un ETF core e fino a tre satelliti durante `RISK_ON`;
- ETF obbligazionari/oro o liquidità durante `RISK_OFF`;
- pesi inversamente proporzionali alla volatilità, massimo 35% per posizione;
- obiettivo di volatilità del portafoglio del 15%;
- almeno 10% di liquidità e massimo quattro posizioni;
- ribilanciamento mensile, oppure anticipato dopo deterioramento confermato;
- nessuna chiusura automatica a fine giornata e nessuno stop intraday stretto.

### Universo dinamico

Ogni seduta il bot combina i primi 100 titoli Alpaca per volume con i primi 100
per numero di scambi. Scarta strumenti non attivi, non frazionabili, OTC, IPO,
PTP, warrant, preferred, fondi, trust, ETN ed ETF a leva/inversi. Mantiene una
watchlist rotante fino a 40 società per 30 giorni e la integra con la lista seed
e con le posizioni già gestite. I candidati dinamici devono comunque avere
prezzo almeno 10 dollari, 550 sedute di storico, liquidità sufficiente e superare
tutti i filtri di trend/rischio. L'attività giornaliera serve solo a scoprire il
bacino: non genera direttamente acquisti.

Le posizioni manuali sono lasciate intatte. Il bot modifica soltanto i simboli
registrati nel proprio state o inclusi nel nuovo target.

## Modello predittivo

Per ciascun simbolo il modello stima la probabilità di un rendimento superiore
al 2% nelle successive 63 sedute. Le feature comprendono momentum, distanza
dalle medie, volatilità, drawdown e volume relativo. Il training e la validazione
sono separati temporalmente; il modello viene ignorato se AUC e Brier score non
superano le soglie minime. Anche quando valido pesa soltanto il 10% del ranking e
non può rendere acquistabile un titolo che non supera i filtri di trend e rischio.

## Modalità LIVE-only

Il processo rifiuta PAPER e credenziali generiche. Sono necessari:

```text
ALPACA_PAPER=false
ENABLE_LIVE_TRADING=true
ALPACA_LIVE_API_KEY=...
ALPACA_LIVE_API_SECRET=...
```

## Installazione

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
python investment_bot.py
```

## Dati runtime

Il bot salva in `BOT_DATA_DIR`:

- `long_term_state.json`: regime, posizioni gestite e idempotenza;
- `long_term_decisions.csv`: storico dei piani di ribilanciamento;
- `long_term_bot.log`: log operativo.

Lo state intraday precedente non viene sovrascritto. Al primo avvio vengono
importati soltanto i simboli che il vecchio state identificava come gestiti.

## Test

```bash
pip install -r requirements-dev.txt
pytest -q
```

I test della strategia utilizzano dati sintetici e client broker simulati e non
inviano ordini. Verificano configurazione LIVE-only, selezione dei candidati,
modello predittivo, allocazione, watchlist dinamica e gestione degli ordini.

## App macOS Stock Bot

Dashboard SwiftUI con grafico interattivo settimana/mese, linea sfumata,
lettura del capitale al passaggio del mouse e minimo/massimo del periodo.
Mostra liquidità, potere d'acquisto, posizioni, P/L, numero di ordini aperti e
prossima apertura o chiusura del mercato. Aggiorna i dati ogni 60 secondi.

Legge il conto direttamente da Alpaca LIVE tramite richieste GET. Il controllo
opzionale del server verifica solo la raggiungibilità della porta SSH: non
certifica che il processo del bot sia in esecuzione.

Per build e configurazione, vedere [StockBotApp/README.md](StockBotApp/README.md).
Le credenziali sono esterne al bundle; file `.env`, chiavi, dati operativi e
app compilate sono esclusi dal repository.

## Disclaimer

Progetto indipendente per ricerca e gestione personale del portafoglio. Non è
consulenza finanziaria, fiscale o legale. I rendimenti passati e i test non
garantiscono risultati futuri.
