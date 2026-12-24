import SwiftUI
import AppKit

private let ink = Color(red: 0.035, green: 0.055, blue: 0.09)
private let panel = Color(red: 0.065, green: 0.09, blue: 0.14)
private let blue = Color(red: 0.27, green: 0.65, blue: 0.96)
private let gold = Color(red: 1, green: 0.79, blue: 0.31)
private let teal = Color(red: 0.30, green: 0.79, blue: 0.76)
private let violet = Color(red: 0.69, green: 0.55, blue: 0.98)
private let coral = Color(red: 0.98, green: 0.47, blue: 0.37)
private let palette = [blue, teal, gold, violet, coral, Color.gray]

struct Chapter: Identifiable {
    let id: Int
    let title: String
    let subtitle: String
    let idea: String
    let steps: [String]
    let formula: String
    let code: String
    let source: String
    let question: String
    let choices: [String]
    let correct: Int
    let answer: String
    let control: String
    let scenarios: [String]
}

private let chapters: [Chapter] = [
    Chapter(id: 0, title: "Una macchina di decisioni", subtitle: "Dai dati a un piano. Un filtro alla volta.",
        idea: "Stock Bot è un allocatore di lungo periodo. Legge barre giornaliere completate, cerca trend e momentum, stima il rischio e costruisce un piano. Un punteggio alto, da solo, non produce un ordine.",
        steps: ["Scoperta → dati → filtri: prima si stabilisce quali titoli sono valutabili.", "Regime, ranking, modello e rischio producono pesi obiettivo. La ricerca sulle notizie può soltanto bloccare nuovi acquisti.", "Il broker riceve ordini soltanto quando il ribilanciamento è dovuto; il piano termina dopo la verifica delle esecuzioni e delle posizioni."],
        formula: "dati → segnali → pesi → verifiche → esecuzioni",
        code: "candidates, regime, reason = bot.analyze()\ntargets = bot.build_targets(candidates, regime)\n# Research può ridurre le aggiunte\nplan = bot.create_plan(..., targets)\ncompleted = bot.execute_plan(plan)", source: "run_once · analyze · execute_plan",
        question: "Un titolo in cima al ranking viene comprato subito?", choices: ["Sì, automaticamente", "Solo se passano anche gli altri controlli", "Solo perché è molto scambiato"], correct: 1,
        answer: "Il ranking non supera calendario, ammissibilità, limiti di rischio, veto della ricerca, saldo o controllo degli ordini.", control: "Segui il flusso", scenarios: []),
    Chapter(id: 1, title: "Una watchlist che si rinnova", subtitle: "Scoprire un titolo non significa sceglierlo.",
        idea: "Il bot unisce i 100 titoli più attivi per volume e i 100 per numero di scambi. Filtra gli strumenti e conserva fino a 40 società nella watchlist dinamica, con una permanenza massima dall’ultima scoperta di 30 giorni.",
        steps: ["Attivo, negoziabile, frazionabile e marginabile; esclusi OTC, strumenti esclusi dalla logica e offerte troppo recenti.", "Per essere candidato servono almeno 550 barre, prezzo ≥ $10, volume medio in dollari ≥ $5 milioni e controlli di trend/rischio.", "La watchlist dinamica si aggiunge agli universi configurati e ai titoli già gestiti. La breadth usa l’universo primario stabile, non il roster più attivo del giorno."],
        formula: "universo analizzato = base ∪ satelliti ∪ scoperta ∪ gestiti",
        code: "MostActivesRequest(top=100, by=volume)\nMostActivesRequest(top=100, by=trades)\n# deduplica + controlli strumenti\n# fino a 40 società, scadenza 30 giorni",
        source: "_refresh_dynamic_watchlist · _candidate", question: "Essere molto scambiato prova che un titolo salirà?", choices: ["No: è soltanto un criterio di scoperta", "Sì, se supera il prezzo minimo", "Sì, dopo 30 giorni"], correct: 0,
        answer: "Volume e frequenza degli scambi fanno emergere nomi da analizzare; non sono una previsione di rendimento.", control: "Società che passano il filtro illustrativo", scenarios: []),
    Chapter(id: 2, title: "Leggere il trend", subtitle: "Rendi visibile la memoria di una media mobile.",
        idea: "Le medie a 50 e 200 sedute descrivono il trend. Il bot richiede prezzo sopra SMA200, SMA50 sopra SMA200 e momentum positivo a sei mesi e a dodici mesi escludendo l’ultimo mese.",
        steps: ["Una barra ancora aperta può cambiare: vengono usate soltanto sedute completate.", "La media lenta reagisce meno al rumore; quella veloce si muove prima. Nessuna delle due conosce il futuro.", "Altri filtri: volatilità annualizzata ≤ 65%, drawdown dal massimo a 252 sedute ≥ −45% e sufficiente liquidità."],
        formula: "SMAₙ(t) = (pₜ + … + pₜ₋ₙ₊₁) / n",
        code: "trend_ok = (price > sma200\n            and sma50 > sma200\n            and momentum_126 > 0\n            and momentum_252_skip > 0)", source: "_daily_bars · _candidate",
        question: "Una media mobile è una previsione certa?", choices: ["Sì: elimina tutte le perdite", "No: riassume prezzi già osservati", "Sì, se usa 200 sedute"], correct: 1,
        answer: "Una media è una trasformazione del passato. Può reagire in ritardo e produrre segnali errati.", control: "Pendenza del mercato simulato", scenarios: []),
    Chapter(id: 3, title: "Il regime del mercato", subtitle: "Il titolo si muove dentro un ecosistema.",
        idea: "Il regime è RISK_ON quando il benchmark supera i propri controlli di trend e almeno il 40% dei titoli dell’universo primario ha trend favorevole. Altrimenti è RISK_OFF.",
        steps: ["La breadth è la quota dei candidati primari con trend_ok, non il numero di titoli verdi nella watchlist dinamica.", "RISK_ON seleziona un core ETF e fino a tre satelliti. RISK_OFF cerca fino a tre strumenti difensivi eleggibili oppure mantiene liquidità.", "Un regime favorevole permette di valutare il rischio; non garantisce un mercato in crescita."],
        formula: "RISK_ON ⇔ benchmark.trend_ok ∧ breadth ≥ 0,40",
        code: "breadth = trend_ok_primary / available_primary\nrisk_on = benchmark.trend_ok and breadth >= 0.40",
        source: "analyze", question: "La breadth della strategia dipende dai titoli più attivi del giorno?", choices: ["Sì, solo dai 40 dinamici", "No, usa l’universo primario stabile", "È il saldo del conto"], correct: 1,
        answer: "Usare un insieme stabile evita che eventi estemporanei nello screener distorcano il regime.", control: "Breadth dell’universo primario", scenarios: ["Benchmark favorevole", "Benchmark debole"]),
    Chapter(id: 4, title: "Il ranking", subtitle: "Confrontare caratteristiche, non prezzi assoluti.",
        idea: "I titoli eleggibili sono confrontati attraverso percentili. Il momentum pesa complessivamente il 70%, il rendimento corretto per volatilità il 15%, il drawdown il 5% e il modello validato il 10%.",
        steps: ["Momentum: 20% a 63 sedute, 25% a 126 sedute, 25% a 252 sedute saltando l’ultimo mese.", "Ogni caratteristica diventa un rango percentile nell’insieme eleggibile. Un ranking cambia anche quando cambiano i concorrenti.", "Se il modello non supera la validazione, la sua probabilità viene sostituita da 0,5 prima di calcolare i percentili. Non può salvare un titolo escluso dai filtri."],
        formula: "score = 100 × (0,20q₃ + 0,25q₆ + 0,25q₁₂ + 0,15qᵣ + 0,05q𝒹 + 0,10qₘₗ)",
        code: "score = (.20*q_m3 + .25*q_m6 + .25*q_m12\n         + .15*q_risk_adjusted + .05*q_drawdown\n         + .10*q_ml) * 100", source: "_score_candidates",
        question: "Il punteggio 80 significa 80% di probabilità di guadagno?", choices: ["Sì", "Solo in RISK_ON", "No: è un punteggio relativo"], correct: 2,
        answer: "Il punteggio aggrega ranghi. Non è una probabilità e non misura un rendimento futuro garantito.", control: "Percentile ML dell’esempio", scenarios: []),
    Chapter(id: 5, title: "La previsione logistica", subtitle: "Una curva che trasforma un punteggio in probabilità.",
        idea: "Per ogni titolo il modello stima P(rendimento nelle prossime 63 sedute > 2%). Usa momentum, distanza dalle medie, volatilità, drawdown e volume relativo; è una regressione logistica regolarizzata.",
        steps: ["Le caratteristiche sono standardizzate con media e deviazione calcolate soltanto sul training.", "La combinazione lineare z = b + w·x passa nella sigmoide. I coefficienti sono stimati sui dati storici del singolo titolo.", "La curva del laboratorio è un esempio matematico: sposta z e osserva la probabilità. Non sono coefficienti addestrati né una previsione reale."],
        formula: "P(y = 1 | x) = 1 / (1 + e⁻ᶻ)     z = b + w·x",
        code: "future_return = close.shift(-63) / close - 1\ny = (future_return > 0.02)\np = sigmoid(bias + standardized_features @ weights)",
        source: "_feature_frame · _fit_logistic · _long_horizon_prediction", question: "Che cosa stima questa probabilità?", choices: ["Il prezzo esatto di domani", "Un rendimento > 2% in 63 sedute", "La probabilità di non perdere mai"], correct: 1,
        answer: "Il target è un evento specifico a 63 sedute. La probabilità può essere imprecisa o cambiare quando cambia il mercato.", control: "Punteggio lineare z", scenarios: []),
    Chapter(id: 6, title: "Validare senza sbirciare", subtitle: "Il futuro deve restare fuori dal training.",
        idea: "Tre finestre walk-forward addestrano su un passato crescente e valutano sul periodo successivo. Il target guarda avanti di 63 sedute: bisogna eliminare dal training le etichette che sconfinano nella validazione e aggiungere un gap di 5 sedute.",
        steps: ["Nell’esempio di 1.200 righe complete, ogni finestra di validazione contiene 200 osservazioni. La dimensione reale dipende dai dati.", "Media e deviazione dello scaler e probabilità della baseline vengono stimate sul solo training di ciascuna finestra.", "Servono 3 fold validi, AUC media ≥ 0,52 e Brier non peggiore della baseline; ogni fold deve avere AUC ≥ 0,5 e Brier ≤ baseline. Questo non è un backtest di redditività."],
        formula: "t_train + 63 + 5 < t_validation",
        code: "train = where(position + 63 + 5 < validation_start)\nscaler.fit(X_train)\nmodel.fit(scaler(X_train), y_train)\nmetrics = evaluate(model, scaler(X_validation))",
        source: "_purged_folds · _long_horizon_prediction", question: "Perché eliminare le etichette che sconfinano?", choices: ["Per aumentare artificialmente l’AUC", "Per evitare informazioni sul periodo di validazione", "Per scegliere più azioni"], correct: 1,
        answer: "Un target del training può incorporare prezzi futuri della validazione. Il purge interrompe questa contaminazione; i target della validazione restano comunque sovrapposti e dipendenti.", control: "Esplora la separazione temporale", scenarios: ["Fold 1", "Fold 2", "Fold 3"]),
    Chapter(id: 7, title: "Quanto investire", subtitle: "Un buon titolo non basta: conta il peso.",
        idea: "La dimensione iniziale delle posizioni è inversamente proporzionale alla volatilità. Il capitale investito viene ridotto se la volatilità media supera il target del 15%; segue un controllo della covarianza su almeno 126 rendimenti allineati.",
        steps: ["Massimo 35% per posizione, 4 posizioni, 2 per gruppo e almeno 10% in liquidità. In RISK_ON la frazione di partenza è 90%; in RISK_OFF 80%.", "Pesi inferiori al 5% vengono scartati nella prima allocazione; un’ulteriore riduzione per covarianza può abbassarli ancora. Il capitale residuo resta liquido.", "Questo laboratorio applica i pesi inversi, i cap e un controllo di covarianza a volatilità e correlazioni inventate. Non usa il tuo conto."],
        formula: "wᵢ ∝ 1/σᵢ       σ_portafoglio = √(wᵀΣw)",
        code: "invested = base * min(1, .15 / average_vol)\nweights = capped_inverse_vol(selected, invested)\nvol = sqrt(weights @ covariance @ weights)\nweights *= min(1, .15 / max(vol, 1e-9))",
        source: "build_targets · _capped_inverse_vol_weights", question: "Dove finisce il capitale bloccato dai cap o dalla ricerca?", choices: ["Viene forzato sul titolo migliore", "Resta in liquidità", "Viene preso a prestito"], correct: 1,
        answer: "La strategia non forza l’esposizione. Cap, rischio e veti possono lasciare molto più del 10% in contanti.", control: "Moltiplicatore della volatilità simulata", scenarios: ["RISK_ON", "RISK_OFF"]),
    Chapter(id: 8, title: "LLM + RAG: il revisore", subtitle: "Recuperare prove prima di generare una risposta.",
        idea: "Il RAG recupera notizie Alpaca degli ultimi 14 giorni, controlla ticker e date, crea chunk e li indicizza in SQLite FTS5. BM25 seleziona fino a 6 articoli con URL distinti. L’LLM legge soltanto quel contesto pubblico.",
        steps: ["Non ci sono embeddings semantici, bilanci SEC o una valutazione del prezzo equo. BM25 è ricerca lessicale e gli articoli possono essere poco pertinenti o dipendere dalla stessa fonte.", "Responses e Structured Outputs richiedono decision, reason e citations. Gli ID delle citazioni sono verificati; non viene dimostrato che le fonti sostengano semanticamente la motivazione.", "allow non predice profitto; avoid richiede un rischio materiale documentato; abstain indica prove/configurazione insufficienti. Errori 429, citazioni sconosciute o meno di due articoli bloccano nuove aggiunte. Il modello non può inviare ordini."],
        formula: "notizie → chunk → BM25 → evidenze → JSON → veto",
        code: "if len(documents) < 2: return abstain\nanswer = responses(strict_json_schema, evidence)\nvalidate_citation_ids(answer, documents)\nif decision != 'allow': block_new_buying()",
        source: "research_rag.py · run_once", question: "allow autorizza l’LLM a comprare?", choices: ["Sì, senza altri controlli", "No: rimuove soltanto un veto sulle nuove aggiunte", "Sì, se cita almeno due articoli"], correct: 1,
        answer: "L’LLM è un revisore con potere di veto. Gli ordini rimangono nella logica quantitativa e nel broker. In produzione: 4 tentativi/giorno di default, cache di 6 ore e output di 650 token; il limite non è un tetto in dollari.", control: "Scegli una situazione illustrativa", scenarios: ["Prove adeguate", "Fonti mancanti", "Rischio materiale", "Credito API esaurito"]),
    Chapter(id: 9, title: "Un ordine non è un eseguito", subtitle: "Salvare l’intenzione. Verificare la realtà.",
        idea: "Prima di trasmettere, il bot salva un’intenzione con client_order_id deterministico. Dopo un timeout o un riavvio cerca lo stesso ID; non ripete ciecamente l’ordine. Le vendite devono essere eseguite prima di preparare gli acquisti.",
        steps: ["accepted e partially_filled non completano il piano. Servono stato filled, quantità e prezzo eseguiti positivi.", "Anche dopo filled, le posizioni effettive devono corrispondere ai target entro max($1, 4% dell’equity). Un conflitto con ordini o posizioni manuali sospende il piano.", "Un piano ambiguo resta pendente. Il blocco del processo evita due scrittori sulla stessa directory; uno stato corrotto impedisce l’avvio. Nessun test educativo invia ordini."],
        formula: "completo = esecuzioni confermate ∧ posizioni riconciliate",
        code: "save_intent(attempted=True)  # prima della rete\norder = submit_once(client_order_id)\n# dopo un errore: query dello stesso ID\nassert all_orders_filled_before_buy_phase\nassert actual_holdings_match_targets",
        source: "_submit_market · _confirm_order · execute_plan", question: "Un ordine accepted permette di segnare il piano completato?", choices: ["No: deve essere eseguito e riconciliato", "Sì: il broker l’ha ricevuto", "Solo se è frazionario"], correct: 0,
        answer: "Ricezione, esecuzione e riconciliazione sono stati diversi. Un errore di rete non prova che l’ordine non sia arrivato al broker.", control: "Stato simulato dell’ordine", scenarios: ["accepted", "partially_filled", "filled", "riconciliato", "timeout"]),
    Chapter(id: 10, title: "Tempo, limiti e manutenzione", subtitle: "Come leggere il comportamento del sistema online.",
        idea: "Il processo si sveglia ogni 300 secondi ma valuta i segnali una volta per seduta. Ribilancia al cambio mese, al passaggio da RISK_ON a RISK_OFF o dopo tre sedute di debolezza confermata di un titolo gestito.",
        steps: ["Il clock Alpaca decide se il mercato è aperto. Il bot attende 30 minuti dall’apertura e smette di valutare negli ultimi 60 minuti prima della chiusura, anche nelle sedute abbreviate.", "Un piano pendente viene riconciliato prima del gate giornaliero. Server, dati o credito LLM mancanti possono interrompere parti del sistema: Running su AWS non prova che il codice stia lavorando bene.", "Limiti attuali: nessuno stop-loss residente al broker, rischio di gap, stime di covarianza instabili, notizie non necessariamente indipendenti e nessun backtest completo di redditività. I test verificano comportamenti, non profitti futuri."],
        formula: "processo attivo ≠ strategia redditizia ≠ ordine eseguito",
        code: "if not trading_window(clock): return\nif pending_plan: reconcile(); return\nif evaluated_today: return\ndue = new_month or risk_on_to_off or weakness_3_days",
        source: "run · run_once · _trading_window", question: "Perché il bot può essere acceso e non comprare?", choices: ["È sempre un guasto", "Calendario, regime, rischio o ricerca possono bloccarlo", "Perché funziona in paper"], correct: 1,
        answer: "Il bot di produzione è LIVE-only. Restare liquido o non intervenire può essere una decisione prevista; bisogna distinguere un veto da un errore operativo.", control: "Avanza nella seduta ordinaria USA", scenarios: [])
]

@main struct AcademyApp: App {
    var body: some Scene {
        WindowGroup("Stock Bot Academy") { AcademyView().preferredColorScheme(.dark) }
            .defaultSize(width: 1320, height: 900)
        Settings { Text("Lezioni offline · nessuna credenziale · nessun ordine") .padding(30) }
    }
}

struct AcademyView: View {
    @State private var selected = 0
    @State private var mode = 0
    @State private var choice: Int? = nil
    @State private var note = ""
    @AppStorage("academy.completed") private var completed = ""
    var lesson: Chapter { chapters[selected] }
    var studied: Set<Int> { Set(completed.split(separator: ",").compactMap { Int($0) }) }
    var body: some View {
        HStack(spacing: 0) {
            VStack(alignment: .leading, spacing: 22) {
                HStack { Image(systemName: "point.3.connected.trianglepath.dotted").font(.title).foregroundStyle(gold); Text("STOCK BOT\nACADEMY").font(.system(size: 17, weight: .bold, design: .rounded)).tracking(2) }.padding(.top, 26)
                VStack(alignment: .leading, spacing: 9) {
                    Text("IL TUO PERCORSO").font(.system(size: 10, weight: .bold)).tracking(2).foregroundStyle(.secondary)
                    ProgressView(value: Double(studied.count), total: Double(chapters.count)).tint(teal)
                    Text("\(studied.count) di \(chapters.count) capitoli studiati").font(.caption).foregroundStyle(.secondary)
                }
                ScrollView { VStack(spacing: 6) { ForEach(chapters) { c in
                    Button { select(c.id) } label: {
                        HStack(alignment: .top, spacing: 12) {
                            Text(String(format: "%02d", c.id + 1)).font(.system(size: 13, weight: .medium, design: .monospaced)).foregroundStyle(selected == c.id ? gold : Color.gray)
                            Text(c.title).font(.system(size: 12.5, weight: selected == c.id ? .semibold : .regular)).multilineTextAlignment(.leading).frame(maxWidth: .infinity, alignment: .leading)
                            if studied.contains(c.id) { Image(systemName: "checkmark.circle.fill").foregroundStyle(teal).font(.caption) }
                        }.padding(11).background(selected == c.id ? Color.white.opacity(0.075) : Color.clear, in: RoundedRectangle(cornerRadius: 9))
                    }.buttonStyle(.plain).foregroundStyle(selected == c.id ? .white : Color.white.opacity(0.65))
                } } }
                Spacer(minLength: 0)
                Text("EDIZIONE v6.2 · DIC 2026\nEsempi inventati. Studio offline.").font(.system(size: 10, design: .monospaced)).foregroundStyle(.secondary).lineSpacing(5)
                Button("Esporta i miei appunti", systemImage: "square.and.arrow.up", action: exportNotes).font(.caption).buttonStyle(.plain).foregroundStyle(blue).padding(.bottom, 24)
            }.padding(.horizontal, 22).frame(width: 260).background(panel)
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    HStack {
                        Text("LABORATORIO INTERATTIVO").font(.system(size: 10, weight: .bold, design: .monospaced)).tracking(2).foregroundStyle(teal)
                        Spacer()
                        Text("\(selected + 1) / \(chapters.count)").font(.system(size: 12, design: .monospaced)).foregroundStyle(.secondary)
                        Button { select(max(0, selected-1)) } label: { Image(systemName: "arrow.left") }.disabled(selected == 0)
                        Button { select(min(chapters.count-1, selected+1)) } label: { Image(systemName: "arrow.right") }.disabled(selected == chapters.count-1)
                    }.buttonStyle(.borderless)
                    VStack(alignment: .leading, spacing: 8) {
                        Text(lesson.title).font(.system(size: 36, weight: .semibold, design: .serif))
                        Text(lesson.subtitle).font(.system(size: 16)).foregroundStyle(.secondary)
                    }
                    Laboratory(chapter: lesson).id(lesson.id)
                    Text(lesson.formula).font(.system(size: 16, weight: .medium, design: .monospaced)).foregroundStyle(gold).textSelection(.enabled).padding(20).frame(maxWidth: .infinity, alignment: .leading).background(gold.opacity(0.055), in: RoundedRectangle(cornerRadius: 12))
                    Picker("Modalità di studio", selection: $mode) { Text("Capire").tag(0); Text("Nel codice").tag(1); Text("Mettiti alla prova").tag(2) }.pickerStyle(.segmented).frame(maxWidth: 470)
                    if mode == 0 {
                        Text(lesson.idea).font(.system(size: 16)).lineSpacing(6).textSelection(.enabled)
                        ForEach(Array(lesson.steps.enumerated()), id: \.offset) { i, step in
                            HStack(alignment: .top, spacing: 16) { Text("\(i+1)").font(.system(size: 14, weight: .bold, design: .monospaced)).foregroundStyle(teal).frame(width: 24, height: 25).background(teal.opacity(0.1), in: Circle()); Text(step).font(.system(size: 14)).foregroundStyle(.white.opacity(0.77)).lineSpacing(5) }
                        }
                    } else if mode == 1 {
                        Text(lesson.source).font(.system(size: 12, design: .monospaced)).foregroundStyle(teal)
                        Text(lesson.code).font(.system(size: 14, design: .monospaced)).lineSpacing(7).textSelection(.enabled).padding(22).frame(maxWidth: .infinity, alignment: .leading).background(panel, in: RoundedRectangle(cornerRadius: 12))
                        Text("Estratto didattico abbreviato: non è codice eseguibile nell’app. Le formule e i limiti descrivono la versione v6.2; modifiche future del bot richiedono di aggiornare queste lezioni.").font(.caption).foregroundStyle(.secondary)
                        Link("Apri il repository del sistema ↗", destination: URL(string: "https://github.com/rocconazzarelli-arch/Algorithmic-Investment-System")!).foregroundStyle(blue)
                    } else {
                        Text(lesson.question).font(.title3.bold())
                        ForEach(lesson.choices.indices, id: \.self) { i in
                            Button { choice = i } label: { HStack { Image(systemName: choice == i ? (i == lesson.correct ? "checkmark.circle.fill" : "xmark.circle.fill") : "circle").foregroundStyle(choice == i ? (i == lesson.correct ? teal : coral) : Color.gray); Text(lesson.choices[i]); Spacer() }.padding(15).background(choice == i ? Color.white.opacity(0.08) : panel, in: RoundedRectangle(cornerRadius: 10)) }.buttonStyle(.plain)
                        }
                        if let choice { Text(choice == lesson.correct ? "Esatto. " + lesson.answer : "Riprova. " + lesson.answer).font(.system(size: 14)).foregroundStyle(choice == lesson.correct ? teal : gold).lineSpacing(5) }
                    }
                    Divider().overlay(Color.white.opacity(0.06))
                    HStack { Label("Il mio quaderno", systemImage: "pencil.line").font(.headline); Spacer(); Text("Salvato su questo Mac").font(.caption).foregroundStyle(.secondary) }
                    TextEditor(text: $note).font(.system(size: 14)).scrollContentBackground(.hidden).padding(10).frame(height: 110).background(panel, in: RoundedRectangle(cornerRadius: 10)).overlay(alignment: .topLeading) { if note.isEmpty { Text("Spiega questo concetto con parole tue…").font(.system(size: 14)).foregroundStyle(.tertiary).padding(15).allowsHitTesting(false) } }.onChange(of: note) { _, value in UserDefaults.standard.set(value, forKey: "academy.note.\(selected)") }
                    HStack {
                        Button { var ids = studied; if ids.contains(selected) { ids.remove(selected) } else { ids.insert(selected) }; completed = ids.sorted().map(String.init).joined(separator: ",") } label: { Label(studied.contains(selected) ? "Capitolo studiato" : "Segna come studiato", systemImage: studied.contains(selected) ? "checkmark.circle.fill" : "circle") }.buttonStyle(.bordered).tint(teal)
                        Spacer()
                        if selected < chapters.count-1 { Button("Prossimo capitolo →") { select(selected+1) }.buttonStyle(.borderedProminent).tint(blue) }
                    }
                    Text("Materiale educativo sul codice: non è un consiglio d’investimento. Nessuna connessione ad Alpaca o OpenAI, nessun accesso alle credenziali, nessun invio di ordini.").font(.system(size: 10)).foregroundStyle(.secondary).padding(.top, 12)
                }.padding(38).frame(maxWidth: 1160, alignment: .leading).frame(maxWidth: .infinity)
            }.background(ink)
        }.frame(minWidth: 1060, minHeight: 740).onAppear { note = UserDefaults.standard.string(forKey: "academy.note.0") ?? "" }
    }
    func select(_ id: Int) {
        UserDefaults.standard.set(note, forKey: "academy.note.\(selected)")
        selected = id; choice = nil; note = UserDefaults.standard.string(forKey: "academy.note.\(id)") ?? ""
    }
    func exportNotes() {
        let save = NSSavePanel(); save.nameFieldStringValue = "Il mio quaderno Stock Bot.txt"
        if save.runModal() == .OK, let url = save.url {
            let text = chapters.map { "\($0.id+1). \($0.title)\n\(UserDefaults.standard.string(forKey: "academy.note.\($0.id)") ?? "")" }.joined(separator: "\n\n")
            do { try text.write(to: url, atomically: true, encoding: .utf8) } catch { let alert = NSAlert(error: error); alert.runModal() }
        }
    }
}

struct Laboratory: View {
    let chapter: Chapter
    @State private var knob = 0.65
    @State private var scenario = 0
    @State private var playing = true
    var body: some View {
        VStack(spacing: 0) {
            HStack { Label("LAVAGNA", systemImage: "sparkle").font(.system(size: 10, weight: .bold, design: .monospaced)).tracking(2).foregroundStyle(.secondary); Spacer(); Text("DATI SIMULATI").font(.system(size: 9, design: .monospaced)).foregroundStyle(gold); Button { playing.toggle() } label: { Image(systemName: playing ? "pause.circle" : "play.circle").font(.title3) }.buttonStyle(.plain).foregroundStyle(blue) }.padding(18)
            TimelineView(.animation(minimumInterval: 1/24, paused: !playing)) { timeline in
                let phase = timeline.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 8) / 8
                Canvas { context, size in Board(context: context, size: size, phase: phase, knob: knob, scenario: scenario).draw(chapter.id) }.accessibilityLabel("Illustrazione interattiva: " + chapter.title)
            }.frame(height: 310)
            VStack(alignment: .leading, spacing: 12) {
                if !chapter.scenarios.isEmpty { Picker(chapter.control, selection: $scenario) { ForEach(chapter.scenarios.indices, id: \.self) { Text(chapter.scenarios[$0]).tag($0) } }.pickerStyle(.segmented) }
                if ![6,8,9].contains(chapter.id) { HStack(spacing: 18) { Text(chapter.control).font(.caption).foregroundStyle(.secondary).frame(width: 240, alignment: .leading); Slider(value: $knob, in: 0...1).tint(blue) } }
            }.padding(18).background(Color.white.opacity(0.018))
        }.background(Color.black.opacity(0.29), in: RoundedRectangle(cornerRadius: 16)).overlay(RoundedRectangle(cornerRadius: 16).stroke(Color.white.opacity(0.07)))
    }
}

struct Board {
    var context: GraphicsContext
    let size: CGSize
    let phase: Double
    let knob: Double
    let scenario: Int
    func p(_ x: Double, _ y: Double) -> CGPoint { CGPoint(x: 45 + x*(size.width-90), y: 30 + y*(size.height-60)) }
    func text(_ s: String, _ x: Double, _ y: Double, _ color: Color = .white, _ fontSize: CGFloat = 13) {
        context.draw(Text(s).font(.system(size: fontSize, weight: .medium, design: .monospaced)).foregroundColor(color), at: p(x,y))
    }
    func line(_ a: CGPoint, _ b: CGPoint, _ color: Color, _ width: CGFloat = 2) { var path = Path();path.move(to: a);path.addLine(to: b);context.stroke(path, with: .color(color), lineWidth: width) }
    func rect(_ x: Double, _ y: Double, _ w: Double, _ h: Double, _ color: Color) { let a = p(x,y);let b = p(x+w,y+h);context.fill(Path(roundedRect: CGRect(x:a.x,y:a.y,width:b.x-a.x,height:b.y-a.y), cornerRadius: 7), with: .color(color)) }
    func dot(_ x: Double, _ y: Double, _ r: Double, _ color: Color) { let a=p(x,y);context.fill(Path(ellipseIn:CGRect(x:a.x-r,y:a.y-r,width:r*2,height:r*2)),with:.color(color)) }
    func trace(_ values: [Double], _ color: Color, _ minValue: Double, _ maxValue: Double, reveal: Double = 1) {
        var path = Path();let count=max(2,Int(Double(values.count)*reveal))
        for i in 0..<min(values.count,count) { let point = p(Double(i)/Double(values.count-1),0.84 - 0.68*(values[i]-minValue)/max(maxValue-minValue,0.001));if i==0 { path.move(to:point) } else { path.addLine(to:point) } }
        context.stroke(path,with:.color(color),style:StrokeStyle(lineWidth:2.5,lineCap:.round,lineJoin:.round))
    }
    func draw(_ id: Int) {
        for i in 0...10 { line(p(Double(i)/10,0.04),p(Double(i)/10,0.96),.white.opacity(0.025),1) }
        for i in 1...4 { line(p(0,Double(i)/5),p(1,Double(i)/5),.white.opacity(0.035),1) }
        switch id {
        case 0: pipeline()
        case 1: discovery()
        case 2: trend()
        case 3: regime()
        case 4: ranking()
        case 5: sigmoid()
        case 6: validation()
        case 7: allocation()
        case 8: rag()
        case 9: orders()
        default: schedule()
        }
    }
    func pipeline() {
        let labels=["SCOPERTA","DATI + TREND","REGIME","RANKING + ML","PESI + RAG","BROKER + STATO"]
        let current=min(5,Int(knob*5.99))
        for i in labels.indices { let x=0.16+Double(i%3)*0.34;let y=i<3 ? 0.29 : 0.71
            rect(x-0.135,y-0.13,0.27,0.26,palette[i].opacity(i==current ? 0.19 : 0.06));dot(x,y-0.055,6,i==current ? gold : palette[i]);text(labels[i],x,y+0.055,i==current ? .white : .gray,11)
            if i%3<2 { line(p(x+0.14,y),p(x+0.195,y),palette[i].opacity(0.5));text("›",x+0.18,y,palette[i],20) }
        }
        text("\(current+1) / 6     Ogni passaggio può fermare il piano",0.5,0.98,gold,12)
    }
    func discovery() {
        let accepted=min(40,Int(knob*80))
        for i in 0..<80 { let x=0.06+Double(i%10)*0.06;let y=0.13+Double(i/10)*0.10;dot(x,y,4.5,i<accepted ? teal : .white.opacity(0.12)) }
        text("CANDIDATI",0.31,0.0,.gray,11);text("\(accepted)",0.83,0.37,gold,60);text("/ 40 dinamici",0.83,0.59,.white,13);text("Scadenza: 30 giorni",0.82,0.72,.gray,11);text("Poi: 550 barre · prezzo · liquidità · rischio",0.50,0.99,blue,12)
    }
    func trend() {
        let slope=(knob-0.5)*0.4
        let prices=(0..<600).map { i in 110 + slope*Double(i) + 7*sin(Double(i)*0.055) + 2*sin(Double(i)*0.26) }
        var sums=[0.0];for value in prices { sums.append(sums.last!+value) }
        let visible=Array(prices[350..<600]);let fast=(350..<600).map { (sums[$0+1]-sums[$0-49])/50 };let slow=(350..<600).map { (sums[$0+1]-sums[$0-199])/200 }
        let all=visible+fast+slow;let lo=all.min()!-3;let hi=all.max()!+3
        trace(slow,violet,lo,hi);trace(fast,gold,lo,hi);trace(visible,blue,lo,hi,reveal:0.75+0.25*phase)
        text("PREZZO",0.12,0.02,blue,11);text("SMA50",0.39,0.02,gold,11);text("SMA200",0.70,0.02,violet,11)
        text(slope>0 ? "Trend illustrativo crescente" : "Trend illustrativo debole",0.5,0.99,slope>0 ? teal : coral,12)
    }
    func regime() {
        let breadth=knob;let benchmark=scenario==0;let risk=benchmark && breadth>=0.4
        text("BREADTH",0.13,0.16,.gray,12);rect(0.02,0.32,0.64,0.13,.white.opacity(0.05));rect(0.02,0.32,max(0.001,0.64*breadth),0.13,blue)
        line(p(0.02+0.64*0.4,0.25),p(0.02+0.64*0.4,0.55),gold,2);text("40%",0.02+0.64*0.4,0.63,gold,12)
        text(String(format:"%.0f%%",breadth*100),0.83,0.37,.white,36)
        text(benchmark ? "benchmark.trend_ok = true" : "benchmark.trend_ok = false",0.5,0.76,benchmark ? teal : coral,14)
        text(risk ? "RISK_ON" : "RISK_OFF",0.5,0.96,risk ? teal : gold,24)
    }
    func ranking() {
        let weights=[0.20,0.25,0.25,0.15,0.05,0.10];let q=[0.70,0.82,0.64,0.65,0.58,knob];let names=["3 mesi  20%","6 mesi  25%","12m−1m  25%","r / vol 15%","drawdown 5%","ML      10%"]
        for i in 0..<6 { let y=0.09+Double(i)*0.14;text(names[i],0.13,y,palette[i],11);rect(0.31,y-0.035,0.43*q[i],0.065,palette[i].opacity(0.8));text(String(format:"+%.1f",weights[i]*q[i]*100),0.81,y,palette[i],12) }
        let score=zip(weights,q).reduce(0.0){$0+$1.0*$1.1}*100
        text(String(format:"score relativo = %.1f / 100",score),0.5,0.99,gold,15)
    }
    func sigmoid() {
        let values=(0...200).map { i in 1/(1+exp(-(-6+Double(i)*12/200))) }
        trace(values,blue,-0.05,1.05);line(p(0,0.5),p(1,0.5),.white.opacity(0.12),1)
        let z=knob*12-6;let probability=1/(1+exp(-z));let y=0.84-0.68*(probability+0.05)/1.1
        line(p(knob,0.88),p(knob,y),gold.opacity(0.5),1);dot(knob,y,7,gold)
        text(String(format:"z = %.2f      P = %.1f%%",z,probability*100),0.5,0.02,gold,17)
        text("−6",0,0.98,.gray,12);text("0",0.5,0.98,.gray,12);text("+6",1,0.98,.gray,12)
    }
    func validation() {
        for i in 0..<3 { let begin=600+i*200;let trainEnd=begin-69;let y=0.16+Double(i)*0.26;let active=i==scenario
            text("F\(i+1)",0,y + 0.045,active ? gold : .gray,13)
            let x0=0.065;let width=0.91
            rect(x0,y,width*Double(trainEnd+1)/1200,0.09,blue.opacity(active ? 0.85 : 0.3));rect(x0+width*Double(trainEnd+1)/1200,y,width*68/1200,0.09,coral.opacity(active ? 0.8 : 0.3));rect(x0+width*Double(begin)/1200,y,width*200/1200,0.09,teal.opacity(active ? 0.85 : 0.3))
        }
        text("training crescente",0.22,0.03,blue,11);text("purge + gap",0.53,0.03,coral,11);text("validazione",0.82,0.03,teal,11)
        text("t_train + 63 + 5 < t_validation",0.5,0.98,gold,15)
    }
    func allocation() {
        let vol=(scenario==0 ? [0.15,0.25,0.35,0.45] : [0.07,0.12,0.16]).map{$0*(0.5+knob*1.5)}
        let average=vol.reduce(0,+)/Double(vol.count);let invested=(scenario==0 ? 0.9 : 0.8)*min(1,0.15/average)
        let inverse=vol.map{1/max($0,0.05)};let sum=inverse.reduce(0,+);var w=inverse.map{$0/sum*invested}
        for _ in 0..<10 { let over=w.indices.filter{w[$0]>0.35+1e-10};if over.isEmpty {break};let excess=over.reduce(0){$0+w[$1]-0.35};for i in over {w[i]=0.35};let under=w.indices.filter{!over.contains($0)};let capacity=under.reduce(0){$0+max(0.35-w[$1],0)};if capacity<=1e-12 {break};for i in under {w[i]+=excess*max(0.35-w[i],0)/capacity} }
        w=w.map{$0>=0.05 ? $0 : 0};var variance=0.0
        for i in w.indices {for j in w.indices { variance+=w[i]*w[j]*vol[i]*vol[j]*(i==j ? 1 : 0.25) }}
        let scale=min(1,0.15/max(sqrt(variance),1e-9));w=w.map{$0*scale};let cash=max(0,1-w.reduce(0,+));let all=w+[cash]
        let center=p(0.3,0.49);let radius=min(size.height*0.33,size.width*0.20);var start = -90.0
        for i in all.indices {let degrees=all[i]*360;var arc=Path();arc.addArc(center:center,radius:radius,startAngle:.degrees(start+0.7),endAngle:.degrees(start+max(degrees-0.7,0.7)),clockwise:false);context.stroke(arc,with:.color(i==all.count-1 ? Color.white.opacity(0.13) : palette[i]),style:StrokeStyle(lineWidth:30,lineCap:.butt));start+=degrees}
        text(String(format:"%.0f%%",cash*100),0.3,0.47,.white,28);text("LIQUIDITÀ",0.3,0.61,.gray,10)
        for i in w.indices {text(String(format:"Titolo %@     %.1f%%",String(UnicodeScalar(65+i)!),w[i]*100),0.75,0.23+Double(i)*0.17,palette[i],14)}
        text("Cap 35% · target vol 15% · correlazione demo 0,25",0.5,0.99,gold,11)
    }
    func rag() {
        let labels=["NOTIZIE","SQLITE + BM25","6 EVIDENZE","LLM → JSON"]
        for i in 0..<4 {let x=0.11+Double(i)*0.26;rect(x-0.105,0.18,0.21,0.25,palette[i].opacity(0.12));text(labels[i],x,0.30,palette[i],10);if i<3 {text("→",x+0.13,0.30,.gray,17)} }
        let decisions=["allow","abstain","avoid","abstain"];let reasons=["Nessun veto materiale nell’esempio; altri controlli restano.","Prove insufficienti: non aggiungere esposizione.","Rischio materiale documentato: veto ai nuovi acquisti.","HTTP 429: saldo API esaurito, nessuna generazione utile."]
        text("{ decision: \"\(decisions[scenario])\" }",0.5,0.67,scenario==2 ? coral : gold,23);text(reasons[scenario],0.5,0.90,.white.opacity(0.7),11)
    }
    func orders() {
        let labels=["INTENTO","INVIATO","VERIFICA ID","FILLED","POSIZIONI"]
        let active=[2,3,4,5,2][scenario]
        for i in labels.indices {let x=0.06+Double(i)*0.22;let on=i<active;dot(x,0.4,20,on ? (scenario==4 ? coral : teal).opacity(0.20) : .white.opacity(0.05));dot(x,0.4,5,on ? (scenario==4 ? coral : teal) : .gray);text(labels[i],x,0.63,on ? .white : .gray,10);if i<4 {line(p(x+0.04,0.4),p(x+0.18,0.4),on ? blue.opacity(0.7) : .white.opacity(0.1))} }
        text(scenario==3 ? "PIANO COMPLETATO: eseguiti + posizioni verificati" : "PIANO PENDENTE: niente nuovo piano, niente reinvio cieco",0.5,0.92,scenario==3 ? teal : gold,12)
    }
    func schedule() {
        let hour=9.5+knob*6.5;let allowed=hour>=10 && hour<=15
        let x=(hour-9.5)/6.5;rect(0,0.36,1,0.14,.white.opacity(0.055));rect(0.5/6.5,0.36,5/6.5,0.14,teal.opacity(0.2));line(p(x,0.25),p(x,0.6),gold,3)
        for (h,label) in [(9.5,"09:30"),(10.0,"10:00"),(15.0,"15:00"),(16.0,"16:00")] {text(label,(h-9.5)/6.5,0.74,.gray,11)}
        text(allowed ? "FINESTRA AMMESSA" : "FUORI FINESTRA",0.5,0.12,allowed ? teal : gold,23)
        text("Clock ogni 300 s · analisi una volta al giorno · ribilanciamento se dovuto",0.5,0.97,blue,11)
    }
}
