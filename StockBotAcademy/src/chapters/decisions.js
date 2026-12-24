import { Chapter, col, mix, BLOCK, GREY, DATA, NO, ASK, OK } from './base.js';
import { unitSphere } from '../engine/actors.js';
import { C } from '../engine/colors.js';
import { slider, segment, int } from '../ui.js';

// Six gates in a row. Every ball is an instrument of the invented market, and stops where the bot's rules stop it.
const GATES = ['Scoperta', 'Dati e trend', 'Regime', 'Ranking', 'Pesi e ricerca', 'Broker e stato'], GAP = 3, gx = (i) => (i - 2.5) * GAP;
const LABELS = ['Scoperta', 'Dati\ne trend', 'Regime', 'Ranking', 'Pesi e\nricerca', 'Broker\ne stato'];
const SLOTS = [];
for (let y = -7; y <= 7; y++) for (let z = -7; z <= 7; z++) SLOTS.push([y * 0.36, z * 0.36]);
SLOTS.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
const STORY = [
  'I titoli più attivi del giorno passano i controlli sugli strumenti. Al massimo 40 entrano nella watchlist, accanto agli universi configurati.',
  'Servono 550 barre, prezzo, liquidità, trend favorevole, volatilità e drawdown entro i limiti.',
  'Il mercato simulato è in RISK_ON: restano core e satelliti, i difensivi aspettano.',
  'Un core e fino a tre satelliti, i primi in classifica. Mai più di due titoli dello stesso gruppo.',
  'Il rischio decide quanto pesano. La ricerca sulle notizie può soltanto bloccare nuovi acquisti.',
  'Si trasmette solo se il ribilanciamento è dovuto. Il piano termina dopo la verifica di esecuzioni e posizioni.',
];

export class Decisions extends Chapter {
  build() {
    const m = this.market, plan = m.plan, inWatch = new Set(m.found.watch.map((e) => e.id)), chosen = new Set(plan.chosen.filter((_, i) => plan.weights[i] > 0).map((c) => c.symbol));
    const stop = (s) => { // the gate where a symbol stops, 6 if none does
      const c = m.byName.get(s);
      return !c || !c.eligible ? 1 : m.universe.defensive.includes(s) ? 2 : !chosen.has(s) ? 3 : 6;
    };
    this.hero = m.ranking[0].symbol;
    this.items = [
      ...m.found.list.filter((a) => a.rank && !inWatch.has(a.id)).map((a) => ({ name: a.reject || 'società fuori dai primi 40', stop: 0 })),
      ...m.symbols.map((s) => ({ name: s, stop: stop(s) })),
    ].sort((a, b) => b.stop - a.stop || (b.name === this.hero) - (a.name === this.hero));
    this.left = GATES.map((_, g) => this.items.filter((i) => i.stop > g).length);
    const fallen = {};
    for (const i of this.items) if (i.stop < 6) { i.floor = fallen[i.stop] = (fallen[i.stop] ?? -1) + 1; }

    const g = this.part('flow');
    this.frames = GATES.map((_, i) => {
      const x = gx(i);
      const line = this.lines(g, [x, -2.8, -2.8, x, 2.8, -2.8, x, 2.8, -2.8, x, 2.8, 2.8, x, 2.8, 2.8, x, -2.8, 2.8, x, -2.8, 2.8, x, -2.8, -2.8], { color: '#5A5D64', width: 1.4 });
      this.text(g, LABELS[i], x, LABELS[i].includes('\n') ? 3.85 : 3.6, 0, { size: 0.42, billboard: true });
      return line;
    });
    this.counts = GATES.map((_, i) => this.text(g, ' ', gx(i), -4.35, 0, { size: 0.5, billboard: true }));
    this.balls = this.cells(g, this.items.length, { geometry: unitSphere });
    this.place(0, { dur: 0 });

    this.steps = [
      {
        body: '<p>Stock Bot è un allocatore di lungo periodo. Legge barre giornaliere completate, cerca trend e momentum, stima il rischio e costruisce un piano.</p><p>Un punteggio alto, da solo, non produce un ordine. Ogni pallina è un titolo inventato: quasi tutte si fermano prima della fine.</p>',
        controls: () => [this.slot('legend')],
        enter: () => {
          this.show(['flow']); this.mode = 'all'; this.run(0.8);
          this.tell('legend', 'I colori hanno sempre lo stesso significato: <span class="data">azzurro</span> i dati osservati, <span class="ok">verde</span> ciò che passa, <span class="no">rosso</span> ciò che si ferma, <span class="ask">oro</span> soglie e scelte, <span class="model">viola</span> medie e stime.');
          this.view(-32, 15);
          this.math(this.lesson.tex, `${int(this.items.length)} strumenti entrano, ${this.left[5]} arrivano in fondo`);
        },
      },
      {
        title: 'Un filtro alla volta',
        body: '<p>Scoperta, dati, filtri: prima si stabilisce quali titoli sono valutabili. Poi regime, ranking, modello e rischio producono i pesi obiettivo.</p><p>La ricerca sulle notizie può soltanto bloccare nuovi acquisti.</p>',
        controls: () => [slider('Segui il flusso', { min: 1, max: 6, value: this.gate ?? 4, format: (v) => GATES[v - 1] }, (v) => this.setGate(v)), this.slot('gate')],
        enter: () => { this.show(['flow']); this.mode = 'all'; this.view(-40, 13); this.setGate(this.gate ?? 4); },
      },
      {
        title: 'Un punteggio alto non basta',
        body: `<p>Segui solo <span class="ask">${this.hero}</span>, il primo in classifica. Un controllo qualsiasi può fermarlo.</p><p>Il broker riceve ordini soltanto quando il ribilanciamento è dovuto; il piano termina dopo la verifica delle esecuzioni e delle posizioni.</p>`,
        controls: () => [segment('Che cosa lo ferma?', [['6', 'Niente'], ['1', 'Dati'], ['2', 'Regime'], ['4', 'Ricerca'], ['5', 'Broker']], String(this.block ?? 4), (v) => this.setBlock(+v)), this.slot('block')],
        enter: () => { this.show(['flow']); this.mode = 'hero'; this.view(-24, 11); this.setBlock(this.block ?? 4); },
      },
    ];
    this.finish(2);
  }

  view(az, el) { this.frame({ box: [[-9.4, -4.6, -2.8], [9, 4.4, 2.8]], az, el, dur: 1.6 }); }

  // Where everything is after `k` gates.
  place(k, o) {
    this.at = k;
    const n = {};
    this.balls.to((i, put) => {
      const it = this.items[i], hero = it.name === this.hero, stop = this.mode === 'hero' && hero ? this.block : it.stop;
      if (this.mode === 'hero' && !hero) return put(gx(it.stop) - 0.8, -2.7, 0, 0.001, 0.001, 0.001, BLOCK);
      if (stop < k) {
        const j = hero && this.mode === 'hero' ? 0 : it.floor;
        return put(gx(stop) - 0.45 - (j % 7) * 0.3, -2.72, (Math.floor(j / 7) - Math.floor((this.items.length - this.left[0]) / 14)) * 0.32 * (stop ? 0.9 : 1), ...(this.mode === 'hero' ? [0.32, 0.32, 0.32, NO] : [0.11, 0.11, 0.11, mix(GREY, NO, stop === k - 1 ? 0.75 : 0.25)]));
      }
      const s = SLOTS[(n.a = (n.a ?? -1) + 1)] || SLOTS.at(-1), r = this.mode === 'hero' ? 0.34 : it.stop > 3 && k > 3 ? 0.24 : 0.14;
      put(gx(k) - GAP / 2, s[0] * (k > 3 ? 1.7 : 1), s[1] * (k > 3 ? 1.7 : 1), r, r, r, hero && k > 0 ? ASK : k === 6 ? OK : DATA);
    }, { dur: 0.75, stagger: (i) => (i % 40) * 0.006, owner: this, ...o });
    this.frames.forEach((f, i) => f.material.color.set(i === k - 1 ? C.ink : '#4A4D54'));
  }

  labels(k) { this.counts.forEach((t, i) => t.setText(i < k ? (this.mode === 'hero' ? (i < this.block ? '✓' : i === this.block ? '✗' : ' ') : int(this.left[i])) : ' ', this.mode === 'hero' ? (i < this.block ? C.ok : C.no) : i === k - 1 ? C.ink : C.dim)); }

  run(delay, to = 6) {
    this.place(0, { dur: 0 }); this.labels(0);
    for (let k = 1; k <= to; k++) this.after(delay + (k - 1) * 0.95, () => { this.place(k); this.labels(k); });
  }

  setGate(v) {
    this.gate = v;
    this.place(v); this.labels(v);
    this.tell('gate', STORY[v - 1]);
    const before = v > 1 ? this.left[v - 2] : this.items.length;
    this.math(`\\text{${GATES[v - 1]}}: \\quad ${before} \\;\\to\\; \\k{${this.left[v - 1]}}`, before === this.left[v - 1] ? 'In questo esempio nessuno si ferma qui' : `${before - this.left[v - 1]} titoli si fermano a questo passaggio`);
  }

  setBlock(b) {
    this.block = b;
    this.run(0.2, Math.min(6, b + 1));
    this.tell('block', { 6: 'Tutti i controlli passano: l’ordine viene inviato, eseguito e verificato.', 1: 'Per esempio una barra mancante o un trend rotto: il titolo non entra nemmeno in classifica.', 2: 'In RISK_OFF il bot guarda solo gli strumenti difensivi: il primo satellite resta fuori.', 4: 'Le notizie documentano un rischio materiale: niente nuovi acquisti, il capitale resta liquido.', 5: 'Mercato chiuso, saldo insufficiente o ordine non confermato: il piano resta in attesa.' }[b]);
    this.math(b === 6 ? `\\text{primo in classifica} \\;\\wedge\\; \\k{\\text{tutti i controlli}} \\;\\to\\; \\text{ordine}` : `\\text{primo in classifica} \\;\\wedge\\; \\n{\\text{un veto}} \\;\\to\\; \\text{nessun acquisto}`, 'Il ranking è solo uno dei sei passaggi');
  }

  targets() { return [this.balls]; }
  hover(hit) { const i = this.items[hit.instanceId]; return `<div class="w">${i.name}</div>${i.stop === 6 ? 'arriva in fondo' : 'si ferma a: ' + GATES[i.stop]}`; }
}
