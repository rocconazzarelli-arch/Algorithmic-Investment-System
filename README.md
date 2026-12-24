# Algorithmic Investment System

Sistema LIVE per investimenti sistematici di medio-lungo periodo tramite Alpaca.

Include **Stock Bot**, un'app macOS nativa per visualizzare il portafoglio LIVE,
la sua allocazione e l'andamento del capitale.

<img src="StockBotApp/Assets/StockBotIcon.png" alt="Icona Stock Bot" width="120">

> Il software può inviare ordini reali. Nessuna strategia garantisce profitto:
> trend, momentum e modelli statistici possono fallire e il capitale può diminuire.

## Strategia v6.2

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
usano tre finestre walk-forward con training crescente, rimozione dei campioni
con target sovrapposto alla validazione e ulteriori cinque sedute di separazione.
Normalizzazione e baseline vengono stimate sul solo training di ciascuna finestra.
Il modello viene ignorato se AUC e Brier score non
superano le soglie minime. Anche quando valido pesa soltanto il 10% del ranking e
non può rendere acquistabile un titolo che non supera i filtri di trend e rischio.

Le label a 63 sedute nella validazione restano correlate: le metriche non sono
intervalli di confidenza, un backtest economico o una dimostrazione di profitto.
L'AUC gestisce correttamente le probabilità a pari merito. Nessuna ricerca di
iperparametri sulla validazione è eseguita.

## Ordini riconciliati e recupero dei piani

Un journal persistente registra gli intenti PRIMA della trasmissione al broker.
Il piano viene completato solo con ordini `filled`, quantità/prezzo eseguiti
positivi e posizioni effettive entro la tolleranza del target. Le vendite devono
essere completamente eseguite prima di preparare gli acquisti. Un ordine accettato,
parziale, rifiutato, cancellato o scaduto non completa il piano.

Ogni ciclo successivo riprende lo stesso piano, anche dopo un riavvio e prima
del blocco della valutazione giornaliera. Un timeout ambiguo non causa un nuovo
invio: viene cercato lo stesso `client_order_id`. Solo un 404 prima del PRIMO
tentativo consente una nuova trasmissione. Piani rifiutati/scaduti o intenti rimasti
ambigui richiedono riconciliazione manuale, senza nuovi piani automatici.
Il completamento è registrato nel mese della riconciliazione.

Le collisioni con posizioni manuali sullo stesso ticker bloccano il piano.
Uno state illeggibile blocca l'avvio; un file lock evita processi concorrenti
sulla stessa directory. Il dimensionamento applica anche la covarianza su almeno
126 rendimenti giornalieri comuni per ridurre ulteriormente il rischio stimato.
Non sono stati introdotti stop-loss broker: le uscite restano giornaliere e
dipendono dal funzionamento del processo.

## Research: LLM + RAG sulle notizie

`research_rag.py` recupera notizie Alpaca degli ultimi 14 giorni, filtra ticker e
date (incluse revisioni future), suddivide i documenti e li indicizza in SQLite
FTS5. Retrieval BM25, deduplicazione per URL e massimo sei fonti compongono il
contesto di una richiesta OpenAI Responses con output JSON strutturato.

Il modello restituisce `allow`, `avoid` o `abstain`, con motivazione e ID delle
fonti. Non dispone di tool di trading e non può cambiare pesi, filtri o ordini.
L'output può soltanto impedire nuovi acquisti/incrementi: non genera vendite e
non redistribuisce automaticamente il peso bloccato sugli altri strumenti.
L'esistenza delle citazioni viene verificata; questo non garantisce che ogni
affermazione sia vera o che le fonti siano indipendenti. Le notizie non sostituiscono
un'analisi dei bilanci; non sono inclusi SEC filings o embedding semantici.

Configurazione nel `.env` PRIVATO:

```text
RESEARCH_ENABLED=true
OPENAI_API_KEY=...
OPENAI_RESEARCH_MODEL=...
RESEARCH_MAX_CALLS_PER_DAY=4
```

Il modello deve supportare Responses e structured outputs. Senza configurazione,
con meno di due articoli pertinenti, errore del provider, output incompleto o
citazioni inventate, il filtro si astiene e blocca nuovi acquisti. Le riduzioni
quantitative restano possibili. Nessuna chiamata a pagamento parte finché
chiave, modello e attivazione non sono configurati. Limite giornaliero persistente
di quattro richieste (non è un limite di spesa in dollari), massimo 650 token di
output e cache locale per sei ore. Il limite viene consumato anche dai timeout.
Vengono inviati solo ticker e notizie pubbliche, non saldi/posizioni/credenziali.
Fonti e report restano nei dati runtime esclusi da Git.

Fonti API: [ordini Alpaca](https://docs.alpaca.markets/us/docs/orders-at-alpaca),
[notizie Alpaca](https://docs.alpaca.markets/us/reference/news-3),
[OpenAI Responses](https://platform.openai.com/docs/api-reference/responses).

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
