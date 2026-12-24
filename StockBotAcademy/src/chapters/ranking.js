import { Chapter, col, mix, BLOCK, GREY, DATA, ASK, INK, MODEL } from './base.js';
import { unitSphere } from '../engine/actors.js';
import { C } from '../engine/colors.js';
import { WEIGHTS, percentile } from '../model/bot.js';
import { slider, segment, button, row, num, tnum, pct, sign } from '../ui.js';

const PARTS = [['3 mesi', '#8CC7EE'], ['6 mesi', C.data], ['12 mesi − 1', '#2A6E9F'], ['rendimento / volatilità', C.ink], ['drawdown', '#97979A'], ['modello', C.model]];
const fmt = (j, v) => (j === 3 ? num(v, 2) : j === 5 ? pct(v) : sign(v, pct, 1));

export class Ranking extends Chapter {
  build() {
    this.all = this.market.ranking; this.hero = this.all[0]; this.gone = 0; this.trust = true; this.ml = null; this.dimn = 1;
    this.makeDots(); this.makeBars();
    this.steps = [
      {
        body: `<p>I titoli eleggibili sono confrontati attraverso <b>percentili</b>. In alto i valori veri, in basso il posto in fila: conta solo l’ordine, non la distanza.</p><p>Così un valore eccezionale non schiaccia tutti gli altri. In <span class="ask">oro</span> ${this.hero.symbol}.</p>`,
        controls: () => [segment('Caratteristica', PARTS.map((p, i) => [String(i), p[0]]), String(this.dimn), (v) => { this.dimn = +v; this.dropDots(); })],
        enter: () => { this.show(['dots']); this.frame({ box: [[-7.8, -3.7, -0.6], [7.8, 3.9, 0.6]], az: -12, el: 8, dur: 1.5 }); this.dropDots(0.7); },
      },
      {
        title: 'Sei ranghi, un punteggio',
        body: '<p>Il <span class="data">momentum</span> pesa complessivamente il 70%, il rendimento corretto per volatilità il 15%, il drawdown il 5% e il <span class="model">modello</span> validato il 10%.</p><p>Ogni colonna è un titolo. Sposta il percentile del modello di <span class="ask">' + this.hero.symbol + '</span> e guarda la classifica riordinarsi.</p>',
        controls: () => [this.mlCtl = slider('Percentile ML dell’esempio', { min: 0, max: 1, step: 0.01, value: this.ml ?? this.hero.q[5], format: (v) => pct(v) }, (v) => { this.ml = v; this.setBars(0.3); }), this.slot('hero')],
        enter: () => { this.gone = 0; this.trust = true; this.show(['bars']); this.view(); this.setBars(0.9, true); },
      },
      {
        title: 'Un ranking cambia anche quando cambiano i concorrenti',
        body: '<p>Togli il primo: nessun prezzo si muove, eppure i punteggi cambiano, perché ogni caratteristica è un rango nell’insieme eleggibile.</p><p>Se il modello non supera la validazione, la sua probabilità diventa 0,5 prima di calcolare i percentili. Non può salvare un titolo escluso dai filtri.</p>',
        controls: () => [
          row(button('Togli il primo', () => { this.gone = Math.min(this.all.length - 3, this.gone + 1); this.setBars(0.7); }, true), button('Rimetti tutti', () => { this.gone = 0; this.setBars(0.7); })),
          segment('Modello', [['1', 'Validato'], ['0', 'Non validato']], this.trust ? '1' : '0', (v) => { this.trust = v === '1'; this.setBars(0.7); }), this.slot('rivals')],
        enter: () => { this.ml = null; this.show(['bars']); this.view(-9); this.setBars(0.9); },
      },
    ];
    this.finish(1);
  }

  view(az = -18) { this.frame({ box: [[-8.2, -4.3, 0], [8.2, 4.5, 0.6]], az, el: 10, dur: 1.5 }); }

  // ---- step 1: from values to ranks
  makeDots() {
    const g = this.part('dots'), n = this.all.length;
    this.lines(g, [-7, 1.9, 0, 7, 1.9, 0, -7, -2.2, 0, 7, -2.2, 0]);
    this.title = this.text(g, ' ', -7, 3.65, 0, { size: 0.42, align: 'left' });
    this.text(g, 'percentile', -7, -3.45, 0, { size: 0.42, align: 'left' });
    [0, 0.25, 0.5, 0.75, 1].forEach((v) => this.text(g, pct(v), -7 + v * 14, -2.75, 0, { size: 0.28, color: C.dim }));
    this.ends = [this.text(g, ' ', -7, 2.4, 0, { size: 0.28, color: C.dim }), this.text(g, ' ', 7, 2.4, 0, { size: 0.28, color: C.dim })];
    this.ties = this.all.map((c) => this.curve(g, Array.from({ length: 13 }, (_, i) => [0, i, 0]), { color: c === this.hero ? C.ask : '#3A3D44', width: c === this.hero ? 2.4 : 1.2 }));
    this.top = this.cells(g, n, { geometry: unitSphere }); this.dots = this.cells(g, n, { geometry: unitSphere });
    this.tag = this.text(g, this.hero.symbol, 0, 2.55, 0, { size: 0.34, color: C.ask });
  }
  dropDots(delay = 0.1) {
    const j = this.dimn, raw = this.all.map((c) => c.raw[j]), q = percentile(raw), lo = Math.min(...raw), hi = Math.max(...raw), x = (v) => -7 + ((v - lo) / (hi - lo || 1)) * 14, h = this.all.indexOf(this.hero);
    this.title.setText(PARTS[j][0] + ', valore vero'); this.ends[0].setText(fmt(j, lo)); this.ends[1].setText(fmt(j, hi));
    const put = (y, at) => (i, p) => { const s = i === h ? 0.2 : 0.13; p(at(i), y, 0, s, s, s, i === h ? ASK : j === 5 ? MODEL : j > 2 ? INK : DATA); };
    this.top.to(put(1.9, (i) => x(raw[i])), { dur: 0.6, owner: this });
    this.dots.to(put(1.9, (i) => x(raw[i])), { dur: 0.6, owner: this, done: () => this.dots.to(put(-2.2, (i) => -7 + q[i] * 14), { dur: 1.1, delay, stagger: (i) => q[i] * 0.8, owner: this }) });
    this.tag.at(x(raw[h]), Math.abs(x(raw[h])) > 5.6 ? 2.9 : 2.45, 0);
    this.ties.forEach((c, i) => { const a = x(raw[i]), b = -7 + q[i] * 14; c.set(Array.from({ length: 13 }, (_, k) => { const t = k / 12, e = t * t * (3 - 2 * t); return [a + (b - a) * e, 1.9 - 4.1 * t, -0.05]; })); c.cut(0); this.play({ dur: 1.1, delay: 0.6 + delay + q[i] * 0.8, run: (k) => c.cut(k) }); });
    const n = raw.length, r = Math.round(q[h] * n);
    this.math(`q = \\frac{\\text{posto in fila}}{\\text{titoli}} = \\frac{${tnum(q[h] * n, q[h] * n === r ? 0 : 1)}}{${n}} = \\q{${tnum(q[h])}}`, j === 5 ? `Solo ${this.all.filter((c) => c.prediction.valid).length} titoli su ${n} hanno un modello validato: gli altri valgono tutti 0,5 e si dividono lo stesso posto` : `${this.hero.symbol} vale ${fmt(j, raw[h])}`);
  }

  // ---- step 2 and 3: stacked scores
  makeBars() {
    const g = this.part('bars'), n = this.all.length;
    this.lines(g, [-7.9, -3, 0, 7.9, -3, 0]);
    this.stack = this.cells(g, n * 6);
    this.tags = this.all.map((c) => { const t = this.text(g, c.symbol, 0, -3.2, 0, { size: 0.27, align: 'right', color: c === this.hero ? C.ask : C.ink }); t.rotation.z = 1.05; return t; });
    this.marks = this.all.map(() => this.text(g, ' ', 0, 0, 0.3, { size: 0.24, color: C.dim }));
    let x = -7.7, y = 4.35;
    PARTS.forEach(([s, c], i) => { if (i === 3) { x = -7.7; y = 3.85; } const t = this.text(g, `${s} ${pct(WEIGHTS[i])}`, x, y, 0, { size: 0.29, align: 'left', color: c === '#2A6E9F' ? '#4A93C6' : c }); x += t.width + 0.4; });
  }
  setBars(dur, rise) {
    const live = this.all.slice(this.gone), raw = live.map((c) => c.raw.map((v, j) => (j === 5 && !this.trust ? 0.5 : v))), qs = WEIGHTS.map((_, j) => percentile(raw.map((r) => r[j])));
    const list = live.map((c, i) => { const q = qs.map((k) => k[i]); if (c === this.hero && this.ml !== null) q[5] = this.ml; return { c, q, score: 100 * WEIGHTS.reduce((s, w, j) => s + w * q[j], 0) }; }).sort((a, b) => b.score - a.score);
    const place = new Map(list.map((o, i) => [o.c, i])), n = this.all.length, X = (i) => -7.55 + i * 0.63, K = 0.066;
    if (rise) this.stack.to((k, put) => { const i = place.get(this.all[Math.floor(k / 6)]) ?? 0; put(X(i), -3, 0.2, 0.44, 0.001, 0.4, BLOCK); }, { dur: 0 });
    this.stack.to((k, put) => {
      const c = this.all[Math.floor(k / 6)], j = k % 6, i = place.get(c);
      if (i === undefined) return put(8.5, 6, -3, 0.001, 0.001, 0.001, BLOCK);
      let y = -3; for (let a = 0; a < j; a++) y += WEIGHTS[a] * list[i].q[a] * 100 * K;
      const h = Math.max(0.001, WEIGHTS[j] * list[i].q[j] * 100 * K);
      put(X(i), y + h / 2, 0.2, 0.44, Math.max(0.001, h - 0.025), 0.4, col(PARTS[j][1]));
    }, { dur, stagger: rise ? (k) => (k % 6) * 0.22 + (place.get(this.all[Math.floor(k / 6)]) ?? 0) * 0.02 : null, owner: this });
    this.all.forEach((c, i) => { const p = place.get(c); this.tags[i].visible = this.marks[i].visible = p !== undefined; if (p === undefined) return; this.tags[i].at(X(p) + 0.1, -3.2, 0); this.marks[i].setText(num(list[p].score, 0), c === this.hero ? C.ask : C.dim).at(X(p), -3 + list[p].score * 100 * K / 100 + 0.24, 0.4); });
    const h = list[place.get(this.hero)];
    if (this.app.s === 2) {
      const now = list[0], before = now.c.score;
      this.tell('rivals', `In testa c’è ${now.c.symbol}: ${num(now.score, 1)} punti, con tutti i concorrenti ne aveva ${num(before, 1)}.`);
      return this.math(this.lesson.tex, `${list.length} titoli in gara${this.trust ? '' : ', tutti con probabilità 0,5'}`);
    }
    if (h) {
      this.tell('hero', `${this.hero.symbol} è ${place.get(this.hero) + 1}º su ${list.length}. Un punteggio di ${num(h.score, 0)} non è una probabilità del ${num(h.score, 0)}%.`);
      this.math(`\\text{score} = 100\\,\\big(${WEIGHTS.map((w, j) => `${tnum(w)}\\cdot${['\\d', '\\d', '\\d', '', '', '\\v'][j]}{${tnum(h.q[j])}}`).join(' + ')}\\big) = \\q{${tnum(h.score, 1)}}`, 'Pesi fissi, percentili calcolati sul mercato simulato');
    }
  }

  targets() { return this.app.s === 0 ? [this.top, this.dots] : this.app.s === 3 ? [] : [this.stack]; }
  hover(hit) {
    if (hit.object !== this.stack) { const c = this.all[hit.instanceId]; return `<div class="w">${c.symbol}</div>${PARTS[this.dimn][0]}: ${fmt(this.dimn, c.raw[this.dimn])}<br>percentile ${pct(c.q[this.dimn])}`; }
    const c = this.all[Math.floor(hit.instanceId / 6)], j = hit.instanceId % 6;
    return `<div class="w">${c.symbol}</div>${PARTS[j][0]}: ${fmt(j, c.raw[j])}<br>${pct(WEIGHTS[j])} del punteggio${j === 5 && !c.prediction.valid ? '<br>modello non validato: vale 0,5' : ''}`;
  }
}
