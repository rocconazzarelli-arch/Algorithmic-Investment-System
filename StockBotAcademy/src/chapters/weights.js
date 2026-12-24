import { Chapter, col, mix, BLOCK, GREY, NO, ASK, OK, INK } from './base.js';
import { C, SHADES } from '../engine/colors.js';
import { P, sizeTargets, portfolioVol } from '../model/bot.js';
import { slider, segment, table, num, tnum, pct, tpct } from '../ui.js';

const STAGES = ['inverso della volatilità', 'tetto del 35%', 'minimo del 5%', 'controllo della covarianza'], W = 13.6, X0 = -6.8;

export class Weights extends Chapter {
  build() {
    this.regime = 'RISK_ON'; this.ks = [1, 0.6, 1]; this.scene = 0; // step 2 starts with calmer titles, so that the 35% cap has work to do
    this.rho = 'reale';
    this.makeTowers(); this.makeBars(); this.makeCity();
    const vol = (i) => slider('Moltiplicatore della volatilità simulata', { min: 0.4, max: 2.5, step: 0.05, value: this.ks[i], format: (v) => '×' + num(v, 2) }, (v) => { this.ks[i] = v; this.redraw(); });
    const reg = () => segment('Regime', [['RISK_ON', 'RISK_ON'], ['RISK_OFF', 'RISK_OFF']], this.regime, (v) => { this.regime = v; this.redraw(0.6); });
    this.steps = [
      {
        body: '<p>La dimensione iniziale delle posizioni è inversamente proporzionale alla <span class="no">volatilità</span>: chi oscilla di più riceve meno.</p><p>Davanti la volatilità di ogni titolo scelto, dietro il suo inverso. L’altezza della fila dietro decide il peso.</p>',
        controls: () => [reg(), this.slot('inverse')],
        enter: () => { this.scene = 0; this.show(['towers']); this.frame({ box: [[-6.6, -3, -2.4], [6.6, 3.7, 1.4]], az: -26, el: 17, dur: 1.5 }); this.setTowers(1); },
      },
      {
        title: 'Dal peso ideale al peso permesso',
        body: '<p>Massimo <span class="ask">35%</span> per posizione, 4 posizioni, 2 per gruppo e almeno 10% in liquidità. Pesi inferiori al <span class="ask">5%</span> vengono scartati.</p><p>Il capitale investito parte dal 90% (80% in RISK_OFF) e viene ridotto se la volatilità media supera il target del 15%. Il resto resta liquido.</p>',
        controls: () => [reg(), vol(1), this.slot('bars')],
        enter: () => { this.scene = 1; this.show(['bars']); this.frame({ box: [[-7.3, -3.9, 0], [7.3, 4.2, 0.6]], az: -13, el: 9, dur: 1.5 }); this.setBars(1); },
      },
      {
        title: 'I titoli si muovono insieme',
        body: '<p>Il rischio del portafoglio non è la somma dei rischi. Ogni torre è il contributo di una <b>coppia</b> di titoli, calcolato su 252 rendimenti allineati.</p><p>Se tutti si muovono insieme le torri fuori dalla diagonale crescono. Se il totale supera il target, i pesi scendono.</p>',
        controls: () => [segment('Correlazione tra titoli', [['0', 'Zero'], ['reale', 'Simulata'], ['1', 'Totale']], this.rho, (v) => { this.rho = v; this.redraw(0.6); }), vol(2), this.slot('city')],
        enter: () => { this.scene = 2; this.show(['city']); this.frame({ box: [[-4.6, -2.6, -4.2], [4.6, 3.4, 4.2]], az: -34, el: 28, dur: 1.5 }); this.setCity(1); },
      },
    ];
    this.finish(1);
  }

  get k() { return this.ks[this.scene]; }
  get plan() {
    const p = this.app.planFor(this.regime), vols = p.chosen.map((c) => c.vol * this.k), rho = this.scene === 2 ? this.rho : 'reale';
    const sd = p.cov.map((r, i) => Math.sqrt(r[i])), cov = p.cov.map((r, i) => r.map((v, j) => (rho === 'reale' || i === j ? v : sd[i] * sd[j] * +rho) * this.k ** 2));
    return { names: p.chosen.map((c) => c.symbol), vols, cov, ...sizeTargets(vols, cov, this.regime) };
  }
  redraw(dur = 0) { [() => this.setTowers(dur), () => this.setBars(dur), () => this.setCity(dur)][this.scene](); }

  // ---- step 1
  makeTowers() {
    const g = this.part('towers');
    this.lines(g, [-6.4, -2.4, 0.6, 6.4, -2.4, 0.6, -6.4, -2.4, -1.4, 6.4, -2.4, -1.4]);
    this.towers = this.cells(g, 8);
    this.tn = Array.from({ length: 4 }, () => this.text(g, ' ', 0, -2.8, 1.1, { size: 0.4 })); this.tv = Array.from({ length: 4 }, () => this.text(g, ' ', 0, 0, 1.0, { size: 0.34, color: C.ink })); this.ti = Array.from({ length: 4 }, () => this.text(g, ' ', 0, 0, -1.0, { size: 0.42 }));
  }
  setTowers(dur) {
    const p = this.plan, n = p.names.length, x = (i) => (i - (n - 1) / 2) * 3, floor = Math.max(...p.vols.map((v) => 1 / Math.max(v, 0.05))), top = Math.max(...p.vols);
    const hv = (i) => 0.06 + (p.vols[i] / top) * 1.7, hi = (i) => 0.06 + (1 / Math.max(p.vols[i], 0.05) / floor) * 5;
    this.towers.to((k, put) => { const i = k % 4, back = k > 3; if (i >= n) return put(0, -2.4, 0, 0.001, 0.001, 0.001, BLOCK); const h = back ? hi(i) : hv(i); put(x(i), -2.4 + h / 2, back ? -1.4 : 0.6, 0.95, h, 0.95, back ? col(SHADES[i]) : NO); }, { dur, stagger: dur > 0.7 ? (k) => (k > 3 ? 0.9 : 0) + (k % 4) * 0.1 : null, owner: this });
    for (let i = 0; i < 4; i++) { const on = i < n; this.tn[i].setText(on ? p.names[i] : ' ').at(on ? x(i) : 0, -2.8, 1.1); this.tv[i].setText(on ? pct(p.vols[i], p.vols[i] < 0.02 ? 1 : 0) : ' ').at(on ? x(i) : 0, -2.4 + (on ? (hv(i) > 0.55 ? hv(i) - 0.28 : hv(i) + 0.25) : 0), 1.1); this.ti[i].setText(on ? pct(p.raw[i]) : ' ').at(on ? x(i) : 0, -2.4 + (on ? hi(i) : 0) + 0.62, -0.9); }
    this.tell('inverse', `Capitale da dividere: ${pct(p.invested)}. ${p.vols.some((v) => v < 0.05) ? 'Sotto il 5% la volatilità conta come 5%: nessuno riceve un peso infinito.' : ''}`);
    this.math(`w_i = \\frac{1/\\n{\\sigma_i}}{\\sum_j 1/\\n{\\sigma_j}} \\times ${tpct(p.invested, 1)} \\qquad w_{\\text{${p.names[0]}}} = ${tpct(p.raw[0], 1)}`, 'In alto dietro, il peso prima dei limiti');
  }

  // ---- step 2: one bar for each rule
  makeBars() {
    const g = this.part('bars');
    this.rowY = (r) => 2.75 - r * 1.75;
    this.segs = this.cells(g, 20);
    STAGES.forEach((s, r) => this.text(g, `${r + 1}. ${s}`, X0, this.rowY(r) + 0.62, 0, { size: 0.3, color: r === 3 ? C.ink : C.dim, align: 'left' }));
    this.segText = Array.from({ length: 20 }, () => this.text(g, ' ', 0, 0, 0.62, { size: 0.3 }));
    [0, 0.25, 0.5, 0.75, 1].forEach((v) => this.text(g, pct(v), X0 + v * W, -3.55, 0, { size: 0.28, color: C.dim }));
  }
  setBars(dur) {
    const p = this.plan, n = p.names.length, stage = [p.raw, p.capped, p.kept, p.weights];
    const spot = (k) => { const r = Math.floor(k / 5), i = k % 5, w = stage[r]; let a = 0; for (let j = 0; j < Math.min(i, n); j++) a += w[j]; return { r, i, a, w: i === 4 ? 1 - w.reduce((s, v) => s + v, 0) : i < n ? w[i] : 0, a4: w.reduce((s, v) => s + v, 0) }; };
    this.segs.to((k, put) => { const { r, i, a, w, a4 } = spot(k), from = i === 4 ? a4 : a, l = Math.max(0.001, w * W - 0.04); put(X0 + from * W + l / 2, this.rowY(r), 0.25, l, w > 0 ? 0.72 : 0.001, r === 3 ? 0.55 : 0.3, i === 4 ? BLOCK : r === 0 && w > P.cap + 1e-9 ? NO : r === 1 && w > 0 && w < P.minWeight ? NO : col(SHADES[i])); }, { dur, stagger: dur > 0.7 ? (k) => Math.floor(k / 5) * 0.45 : null, owner: this });
    this.segText.forEach((t, k) => { const { r, i, a, w, a4 } = spot(k), from = i === 4 ? a4 : a, room = w * W, name = i === 4 ? 'liquidità ' : p.names[i] + ' '; t.setText(room > 1.95 ? name + pct(w) : room > 0.62 ? pct(w) : ' ', i === 4 ? C.dim : i > 2 ? C.ink : '#111').at(X0 + (from + w / 2) * W, this.rowY(r), 0.6); });
    this.tell('bars', table([['volatilità media', pct(p.avg)], ['capitale investibile', pct(p.invested)], ['volatilità del portafoglio', pct(p.vol, 1)], ['liquidità finale', pct(p.cash)]]));
    this.math(`\\text{investito} = ${tnum(p.base)} \\times \\min\\!\\Big(1,\\, \\frac{\\q{0{,}15}}{${tnum(p.avg)}}\\Big) = ${tpct(p.invested, 1)} \\;\\to\\; ${tpct(1 - p.cash, 1)}`, p.cash > 0.101 ? `La strategia non forza l’esposizione: ${pct(p.cash)} resta in liquidità` : 'Resta liquido solo il minimo del 10%');
  }

  // ---- step 3: the variance, pair by pair
  makeCity() {
    const g = this.part('city');
    this.city = this.cells(g, 16); this.ca = Array.from({ length: 4 }, () => this.text(g, ' ', 0, 0, 0, { size: 0.4 })); this.cb = Array.from({ length: 4 }, () => this.text(g, ' ', 0, 0, 0, { size: 0.4 }));
    for (const t of [...this.ca, ...this.cb]) t.rotation.x = -Math.PI / 2;
    this.ctext = Array.from({ length: 16 }, () => this.text(g, ' ', 0, 0, 0, { size: 0.3, billboard: true }));
  }
  setCity(dur) {
    const p = this.plan, n = p.names.length, w = p.kept, S = 1.7, at = (i) => (i - (n - 1) / 2) * S, part = (i, j) => w[i] * w[j] * p.cov[i][j], total = p.vol ** 2, big = Math.max(1e-9, ...w.map((_, i) => part(i, i))), ref = Math.max(big, 0.0035 * this.k ** 2);
    const h = (i, j) => 0.05 + (part(i, j) / ref) * 4.2;
    this.city.to((k, put) => { const i = k % 4, j = Math.floor(k / 4); if (i >= n || j >= n) return put(0, -2.4, 0, 0.001, 0.001, 0.001, BLOCK); const y = h(i, j); put(at(i), -2.4 + y / 2, at(j), S - 0.12, y, S - 0.12, i === j ? NO : mix(BLOCK, NO, 0.55)); }, { dur, stagger: dur > 0.7 ? (k) => (k % 5 ? 0.6 : 0) + (k % 4) * 0.05 : null, owner: this });
    this.ctext.forEach((t, k) => { const i = k % 4, j = Math.floor(k / 4), on = i < n && j < n; t.setText(on ? pct(part(i, j) / (total || 1)) : ' ').at(on ? at(i) : 0, on ? -2.4 + h(i, j) + 0.3 : 0, on ? at(j) : 0); });
    for (let i = 0; i < 4; i++) { const on = i < n; this.ca[i].setText(on ? p.names[i] : ' ').at(on ? at(i) : 0, -2.38, ((n - 1) / 2) * S + 1.35); this.cb[i].setText(on ? p.names[i] : ' ').at(-((n - 1) / 2) * S - 1.75, -2.38, on ? at(i) : 0); }
    const over = p.vol > P.targetVol, solo = w.reduce((s, v, i) => s + v * Math.sqrt(p.cov[i][i]), 0);
    this.tell('city', `Da soli i rischi sommerebbero ${pct(solo, 1)}. Insieme fanno ${pct(p.vol, 1)}: ${solo - p.vol > 0.0005 ? 'la differenza è la diversificazione' : 'nessuna diversificazione'}.`);
    this.math(`\\sigma_{\\text{portafoglio}} = \\sqrt{w^{\\mathsf T}\\,\\Sigma\\,w} = ${over ? '\\n' : '\\k'}{${tpct(p.vol, 1)}} ${over ? '>' : '\\le'} \\q{15\\%}`, over ? `I pesi vengono moltiplicati per ${num(p.reduction)}` : 'Sotto il target: nessuna riduzione. Le percentuali sulle torri sono quote della varianza.');
  }
}
