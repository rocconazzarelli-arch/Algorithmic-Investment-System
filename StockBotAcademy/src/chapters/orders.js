import { Chapter, col, mix, BLOCK, GREY, DATA, NO, ASK, OK, INK } from './base.js';
import { unitSphere } from '../engine/actors.js';
import { C } from '../engine/colors.js';
import { sha256 } from '../model/sha256.js';
import { P } from '../model/bot.js';
import { slider, segment, button, row, table, num, tnum, pct, int } from '../ui.js';

const STATES = ['accepted', 'partially_filled', 'filled', 'riconciliato', 'timeout'], NODES = ['intenzione', 'inviato', 'verifica ID', 'filled', 'posizioni'], EQUITY = 1000;

export class Orders extends Chapter {
  build() {
    const plan = this.market.plan;
    this.targets_ = Object.fromEntries(plan.chosen.map((c, i) => [c.symbol, Math.round(plan.weights[i] * 1e4) / 1e4])); this.extra = 0; this.state = 0; this.phase = 0; this.miss = 0;
    this.makeHash(); this.makeStates(); this.makeBook();
    this.steps = [
      {
        body: '<p>Prima di trasmettere, il bot salva un’intenzione con un <b>client_order_id</b> deterministico: lo ricava dal piano. Stesso piano, stesso ID.</p><p>Dopo un timeout o un riavvio cerca quell’ID; non ripete ciecamente l’ordine.</p>',
        controls: () => [row(button('Ricalcola lo stesso piano', () => this.setHash(0.7, true), true), button('Cambia un peso dello 0,01%', () => { this.extra++; this.setHash(0.7); })), this.slot('hash')],
        enter: () => { this.show(['hash']); this.frame({ box: [[-7.6, -3.9, 0], [7.4, 4.2, 1.6]], az: -19, el: 14, dur: 1.5 }); this.setHash(1, true); },
      },
      {
        title: 'Cinque stati diversi',
        body: '<p><b>accepted</b> e <b>partially_filled</b> non completano il piano. Servono stato filled, quantità e prezzo eseguiti positivi.</p><p>Un piano ambiguo resta pendente. Il blocco del processo evita due scrittori sulla stessa directory; uno stato corrotto impedisce l’avvio. Nessun test educativo invia ordini.</p>',
        controls: () => [segment('Stato simulato dell’ordine', STATES.map((s, i) => [String(i), s]), String(this.state), (v) => this.setState(+v)), this.slot('state')],
        enter: () => { this.show(['states']); this.frame({ box: [[-7.6, -2.9, -0.5], [7.6, 3.1, 0.8]], az: -14, el: 10, dur: 1.5 }); this.setState(this.state); },
      },
      {
        title: 'Prima le vendite, poi gli acquisti',
        body: '<p>Le vendite devono essere eseguite prima di preparare gli acquisti. Poi le posizioni effettive devono corrispondere ai target entro max(1 $, <span class="ask">4%</span> dell’equity).</p><p>Un conflitto con ordini o posizioni manuali sospende il piano.</p>',
        controls: () => [segment('Fase del piano', [['0', 'Prima'], ['1', 'Vendite'], ['2', 'Acquisti']], String(this.phase), (v) => { this.phase = +v; this.setBook(0.8); }), slider('Errore su una posizione', { min: -0.08, max: 0.08, step: 0.005, value: this.miss, format: (v) => pct(v, 1) }, (v) => { this.miss = v; this.setBook(); }), this.slot('book')],
        enter: () => { this.show(['book']); this.frame({ box: [[-7.6, -3.6, 0], [7.4, 4.1, 0.6]], az: -15, el: 9, dur: 1.5 }); this.setBook(0.9); },
      },
    ];
    this.finish(1);
  }

  // ---- step 1: the identifier comes from the plan
  makeHash() {
    const g = this.part('hash');
    this.text(g, 'piano', -7.3, 3.75, 0, { size: 0.36, color: C.dim, align: 'left' });
    this.plines = Array.from({ length: 6 }, (_, i) => this.text(g, ' ', -7.3, 3.1 - i * 0.55, 0, { size: 0.36, align: 'left', mono: true }));
    this.text(g, 'SHA-256', 0.1, 3.75, 0, { size: 0.36, color: C.dim, align: 'left' });
    this.hex = this.cells(g, 64); this.htext = Array.from({ length: 64 }, (_, i) => this.text(g, ' ', ...this.hat(i), 0, { size: 0.34, mono: true, overlay: true }));
    this.text(g, 'plan_id: i primi 16 simboli', -7.3, -1.15, 0, { size: 0.36, color: C.dim, align: 'left' }); this.pid = this.text(g, ' ', -7.3, -1.8, 0, { size: 0.62, align: 'left', mono: true, color: C.ask });
    this.text(g, 'client_order_id: piano, lato, titolo', -7.3, -2.75, 0, { size: 0.36, color: C.dim, align: 'left' }); this.cid = this.text(g, ' ', -7.3, -3.4, 0, { size: 0.62, align: 'left', mono: true });
  }
  hat(i) { return [0.45 + (i % 8) * 0.88, 2.95 - Math.floor(i / 8) * 0.56 * 0.95]; }
  setHash(dur, replay) {
    const t = Object.entries(this.targets_).map(([s, w], i) => [s, i ? w : Math.round((w + this.extra / 1e4) * 1e4) / 1e4]);
    const text = `{"regime": "RISK_ON", "stamp": "2026-12-01T15:00:00+00:00", "targets": {${t.slice().sort(([a], [b]) => (a < b ? -1 : 1)).map(([s, w]) => `"${s}": ${w}`).join(', ')}}}`, h = sha256(text), old = this.hash;
    this.hash = h;
    ['regime  RISK_ON', 'ora     2026-12-01 15:00', ...t.map(([s, w]) => `${s.padEnd(8)}${num(w * 100)}%`)].forEach((s, i) => this.plines[i].setText(s, i === 2 && this.extra ? C.ask : C.ink));
    const lay = (grow) => (i, put) => { const [x, y] = this.hat(i), v = parseInt(h[i], 16), z = 0.05 + (v / 15) * 1.1 * grow; put(x, y, z / 2, 0.8, 0.46, z, i < 16 ? mix(col('#4A3A0E'), ASK, v / 15) : mix(BLOCK, INK, (v / 15) * 0.55)); };
    if (replay) this.hex.to(lay(0), { dur: 0 });
    this.hex.to(lay(1), { dur, stagger: (i) => i * 0.012, owner: this });
    this.htext.forEach((o, i) => { const [x, y] = this.hat(i), z = 0.05 + (parseInt(h[i], 16) / 15) * 1.1; o.setText(h[i], i < 16 ? '#111' : C.dim).at(x, y, z + 0.02); });
    this.pid.setText(h.slice(0, 16)); this.cid.setText(`lt-${h.slice(0, 10)}-b-${t[0][0].toLowerCase()}`);
    const diff = old ? [...h].filter((c, i) => c !== old[i]).length : 0;
    this.tell('hash', !old || diff === 0 ? 'Ricalcolando lo stesso piano non cambia nemmeno un simbolo.' : `Un peso è cambiato di un soffio e ${diff} simboli su 64 sono diversi: è un altro piano, quindi un altro ordine.`);
    this.math('\\text{salva l’intenzione} \\;\\to\\; \\text{invia} \\;\\to\\; \\text{verifica l’}\\q{\\text{ID}}', 'L’impronta è calcolata qui, dai pesi del portafoglio simulato');
  }

  // ---- step 2: where an order can be
  makeStates() {
    const g = this.part('states'), X = this.nx = (i) => (i - 2) * 3.3;
    this.rail = [0, 1, 2, 3].map((i) => this.curve(g, [[X(i) + 0.62, 1.2, 0], [X(i + 1) - 0.62, 1.2, 0]], { width: 2.4 }));
    this.nodes = this.cells(g, 5, { geometry: unitSphere }); this.ntext = NODES.map((s, i) => this.text(g, s, X(i), 0.2, 0, { size: 0.4 }));
    this.text(g, 'quantità eseguita', -6.6, -1.35, 0, { size: 0.32, color: C.dim, align: 'left' });
    this.fill = this.cells(g, 20); this.ftext = this.text(g, ' ', 6.6, -1.35, 0, { size: 0.36, align: 'right' });
    this.verdict = this.text(g, ' ', 0, 2.75, 0, { size: 0.5 });
  }
  setState(s) {
    this.state = s;
    const reach = [2, 3, 4, 5, 2][s], late = s === 4, q = [0, 0.45, 1, 1, null][s], tone = late ? C.no : C.ok;
    this.nodes.to((i, put) => { const on = i < reach, r = on ? 0.42 : 0.26; put(this.nx(i), 1.2, 0, r, r, r, on ? col(late && i === 1 ? C.no : C.ok) : BLOCK); }, { dur: 0.4, stagger: (i) => i * 0.18, owner: this });
    this.rail.forEach((l, i) => { l.material.color.set(i < reach - 1 ? tone : '#2A2C31'); if (i < reach - 1) l.draw({ dur: 0.35, delay: 0.1 + i * 0.18, owner: this }); else l.cut(1); });
    this.ntext.forEach((t, i) => t.setText(NODES[i], i < reach ? C.ink : C.faint));
    this.fill.to((i, put) => put(-6.6 + (i + 0.5) * 0.66, -2.2, 0.2, 0.58, 0.62, 0.4, q === null ? col('#3A2220') : i < q * 20 ? (s > 1 ? OK : ASK) : BLOCK), { dur: 0.3, delay: 0.5, stagger: (i) => i * 0.03, owner: this });
    this.ftext.setText(q === null ? 'sconosciuta' : pct(q));
    this.verdict.setText(s === 3 ? 'piano completato' : 'piano pendente', s === 3 ? C.ok : C.ask);
    this.tell('state', ['Il broker ha ricevuto l’ordine. Nulla è stato comprato: niente nuovo piano, niente reinvio cieco.', 'Una parte è stata eseguita. Il piano aspetta il resto.', 'Tutto eseguito, ma manca ancora il confronto con le posizioni reali.', 'Eseguiti e posizioni verificati: solo ora il piano è completato.', 'La rete è caduta dopo l’invio. L’ordine potrebbe essere arrivato: il bot cerca lo stesso ID, non ne manda un altro.'][s]);
    this.math(`\\text{completo} = ${s > 1 && s < 4 ? '\\k' : '\\n'}{\\text{esecuzioni confermate}} \\;\\wedge\\; ${s === 3 ? '\\k' : '\\n'}{\\text{posizioni riconciliate}}`, 'Ricezione, esecuzione e riconciliazione sono fatti diversi');
  }

  // ---- step 3: sells, buys, tolerance
  makeBook() {
    const g = this.part('book'), have = { 'CORE-B': 0.17, 'SAT-H': 0.2, 'SAT-E': 0.1 };
    this.book = ['SAT-H', ...Object.keys(this.targets_)].map((s) => ({ s, now: have[s] || 0, goal: this.targets_[s] || 0 }));
    this.bx = (i) => (i - 2) * 2.7; this.K = 17;
    this.lines(g, [-7.2, -2.7, 0, 7.2, -2.7, 0]);
    this.tol = this.cells(g, 5, { opacity: 0.35, lit: false }); this.hold = this.cells(g, 5); this.goal = this.cells(g, 5, { lit: false });
    this.names = this.book.map((b, i) => this.text(g, b.s, this.bx(i), -3.1, 0, { size: 0.36 })); this.acts = this.book.map((b, i) => this.text(g, ' ', this.bx(i), 0, 0.4, { size: 0.3 }));
    this.text(g, 'linea e fascia in oro: obiettivo e tolleranza', -7.2, 4.0, 0, { size: 0.3, color: C.ask, align: 'left' });
    this.cashText = this.text(g, ' ', 7.2, 4.0, 0, { size: 0.36, align: 'right' });
  }
  setBook(dur = 0) {
    const ph = this.phase, D = P.drift, held = this.book.map((b, i) => { const d = b.now - b.goal, sell = d > D, buy = -d > D; let v = b.now; if (sell && ph > 0) v = b.goal; if (buy && ph > 1) v = b.goal; if (ph > 1 && i === 1) v = Math.max(0, v + this.miss); return { v, sell, buy }; });
    const Y = (w) => -2.7 + w * this.K;
    this.tol.to((i, put) => { const g = this.book[i].goal, lo = Math.max(0, g - D), hi = g + D; put(this.bx(i), (Y(lo) + Y(hi)) / 2, 0, 1.75, Y(hi) - Y(lo), 0.04, mix(BLOCK, ASK, 0.5)); }, { dur: 0 });
    this.goal.to((i, put) => put(this.bx(i), Y(this.book[i].goal), 0.45, 1.75, 0.05, 0.05, ASK), { dur: 0 });
    const ok = held.map((h, i) => Math.abs(h.v - this.book[i].goal) <= Math.max(1 / EQUITY, D) + 1e-12), all = ok.every(Boolean);
    this.hold.to((i, put) => { const h = Math.max(0.02, held[i].v * this.K); put(this.bx(i), -2.7 + h / 2, 0.22, 1.15, h, 0.4, ph < 2 ? (held[i].sell && ph === 0 ? mix(GREY, NO, 0.7) : GREY) : ok[i] ? OK : NO); }, { dur, stagger: dur ? (i) => i * 0.12 : null, owner: this });
    this.acts.forEach((t, i) => { const h = held[i], usd = Math.abs(this.book[i].now - this.book[i].goal) * EQUITY; t.setText(ph === 0 ? (h.sell ? `vendere ${int(usd)} $` : h.buy ? `comprare ${int(usd)} $` : 'entro il 4%') : `${int(h.v * EQUITY)} $`, ph === 0 && h.sell ? C.no : ph === 2 && !ok[i] ? C.no : C.ink).at(this.bx(i), Y(Math.max(h.v, this.book[i].goal + D)) + 0.32, 0.4); });
    const cash = 1 - held.reduce((s, h) => s + h.v, 0); this.cashText.setText(`liquidità ${int(cash * EQUITY)} $`);
    this.tell('book', ph < 2 ? (ph ? 'Vendite eseguite: solo ora il bot conta la liquidità e prepara gli acquisti.' : `Conto inventato da ${int(EQUITY)} $. Differenze sotto il 4% non generano ordini.`) : all ? 'Ogni posizione è dentro la fascia: piano riconciliato.' : '<span class="no">CORE-B</span> è fuori tolleranza: il piano resta pendente.');
    const b = this.book[1], gap = Math.abs(held[1].v - b.goal);
    this.math(ph < 2 ? this.lesson.tex : `|${tnum(held[1].v * EQUITY, 0)} - ${tnum(b.goal * EQUITY, 0)}| = ${tnum(gap * EQUITY, 0)} ${ok[1] ? '\\le' : '>'} \\max(1,\\ \\q{4\\%} \\cdot ${tnum(EQUITY, 0)}) = \\q{40}`, ph < 2 ? '' : 'Il controllo su CORE-B, in dollari');
  }
}
