import { Chapter, scale, range, col, mix, BLOCK, GREY, DATA, NO, ASK, OK, INK, MODEL } from './base.js';
import { unitSphere, heat, FatLines, polyline } from '../engine/actors.js';
import { C, diverge } from '../engine/colors.js';
import { FEATURES, P, sigmoid, linear, fitAll, mean } from '../model/bot.js';
import { slider, button, num, tnum, pct, tpct, sign, int } from '../ui.js';

const NAME = 'SCR-27', clip = (v, a, b) => Math.max(a, Math.min(b, v));

export class Prediction extends Chapter {
  build() {
    const s = this.app.study(NAME); // features, outcomes and the model of one title, trained here on its invented prices
    this.data = s; this.close = this.market.frames.get(NAME).close;
    this.path = []; this.model = fitAll(s, this.path);
    this.x = s.rows.map(this.model.scaler.apply); this.now = this.model.scaler.apply(s.last);
    this.w = this.model.weights; this.base = mean(s.y);
    this.makeCurve(); this.makeTarget(); this.makeProduct(); this.makeLoss();
    this.steps = [
      {
        body: '<p>For each stock the model estimates the probability that the return over the next 63 sessions will be above 2%. It is a regularised <b>logistic regression</b>.</p><p>Each dot is a day of the past: <span class="ok">green</span> if the price then rose by more than 2%, grey if it did not.</p>',
        controls: () => [slider('Linear score z', { min: -6, max: 6, step: 0.05, value: this.z ?? 1.5, format: (v) => num(v) }, (v) => this.setZ(v)), this.slot('z')],
        enter: () => { this.show(['curve']); this.placeDots(this.w, 0); this.view(); this.setZ(this.z ?? 1.5); this.sig.draw({ dur: 1.4, delay: 0.3, owner: this }); },
      },
      {
        title: 'What it has to guess',
        body: '<p>Not tomorrow’s price. There is only one question: in <b>63 sessions</b>, will the price be more than <span class="ask">2%</span> higher?</p><p>In the past the answer is already known. Each day becomes an example labelled 1 or 0: that is the strip at the bottom.</p>',
        controls: () => [slider('Observed day', { min: 0, max: s.y.length - 1, value: this.day ?? 700, format: (v) => int(v + 1) }, (v) => this.setDay(v)), this.slot('day')],
        enter: () => { this.show(['target']); this.frame({ box: [[-7.6, -4.3, 0], [7.6, 4.1, 0]], az: -11, el: 6, dur: 1.5 }); this.setDay(this.day ?? 700); },
      },
      {
        title: 'Ten numbers, ten weights',
        body: '<p>The model looks at momentum, distance from the averages, volatility, drawdown and relative volume. The features are <b>standardised</b> with a mean and a deviation computed on the training data only.</p><p>Each number is multiplied by its weight. The sum, plus a constant <i>b</i>, is the score z.</p>',
        controls: () => [slider('Day', { min: 0, max: s.y.length, value: this.pday ?? s.y.length, format: (v) => (v === s.y.length ? 'today' : int(v + 1)) }, (v) => this.setProduct(v, 0.25)), this.slot('product')],
        enter: () => { this.show(['product']); this.frame({ box: [[-7.9, -4.2, 0], [7.4, 4.5, 0.4]], az: -14, el: 5, dur: 1.5 }); this.setProduct(this.pday ?? s.y.length, 0.9); },
      },
      {
        title: 'How it finds the weights',
        body: '<p>It starts with every weight at zero: each day gets the same probability. Then it corrects the weights a little, 500 times, always in the direction that reduces the <span class="no">error</span>.</p><p>The dots separate along the curve: the <span class="ok">green</span> ones climb, the grey ones go down.</p>',
        controls: () => [this.itCtl = slider('Corrections made', { min: 0, max: this.path.length - 1, value: this.it ?? 0 }, (v) => this.setIteration(v)), this.slot('loss')],
        enter: () => { this.show(['curve', 'loss']); this.view(); this.probeOff(); this.play({ dur: 5, delay: 0.9, ease: (t) => t * t, run: (k) => { const i = Math.round(k * (this.path.length - 1)); this.itCtl?.set(i); this.setIteration(i); } }); },
      },
    ];
    this.finish(0);
  }

  view() { this.frame({ box: [[-7.2, -3.6, -1.6], [7.2, 4.1, 1.6]], az: -22, el: 11, dur: 1.5 }); }
  at(z) { return [clip(z, -6, 6) * 1.12, sigmoid(z) * 6 - 2.7]; }

  // ---- the curve and 1,200 days
  makeCurve() {
    const g = this.part('curve');
    this.lines(g, [-7, -2.7, 0, 7, -2.7, 0, 0, -2.7, 0, 0, 3.6, 0]); this.lines(g, [-7, 0.3, 0, 7, 0.3, 0], { color: '#2A2C31' });
    this.sig = this.curve(g, Array.from({ length: 121 }, (_, i) => [...this.at(-6 + i / 10), 0]), { color: C.ink, width: 3 });
    for (const v of [-6, -3, 3, 6]) this.text(g, num(v, 0), v * 1.12, -3.15, 1.6, { size: 0.3, color: C.dim });
    this.text(g, '100%', -0.15, 3.5, 0, { size: 0.28, color: C.dim, align: 'right' }); this.text(g, '50%', -6.9, 0.55, 0, { size: 0.28, color: C.dim, align: 'left' });
    this.text(g, 'score z', 6.9, -2.35, 0, { size: 0.28, color: C.dim, align: 'right' });
    this.dots = this.cells(g, this.x.length, { geometry: unitSphere, lit: false, opacity: 0.85 });
    this.probe = this.dot(g, C.ask, 0.16); this.plumb = this.curve(g, [[0, 0, 0], [0, 1, 0]], { color: C.ask, width: 1.6 }); this.ptext = this.text(g, ' ', 0, 0, 0, { size: 0.5, color: C.ask, overlay: true, align: 'right' });
  }
  placeDots(w, dur) { this.dots.to((i, put) => { const v = linear(w, this.x[i]), [x, y] = this.at(v), z = ((i * 0.61803) % 1 - 0.5) * 3.2, r = Math.abs(v) < 6 ? 0.042 : 0.001; put(x, y, z, r, r, r, this.data.y[i] ? OK : GREY); }, { dur, owner: this }); }
  probeOff() { for (const o of [this.probe, this.plumb, this.ptext]) this.dim(o, 0); }
  setZ(z) {
    this.z = z;
    const [x, y] = this.at(z), p = sigmoid(z);
    for (const o of [this.probe, this.plumb, this.ptext]) this.dim(o, 1, { dur: 0 });
    this.probe.position.set(x, y, 0.05); this.plumb.set([[x, -2.7, 0.05], [x, y, 0.05]]); this.ptext.setText(pct(p, 1)).at(x - 0.3, y + 0.42, 0.05);
    this.tell('z', `The curve is mathematics; the dots are simulated days of ${NAME}, with weights trained on invented prices. It is not a real forecast.`);
    this.math(`\\v{P}(y = 1 \\mid x) = \\frac{1}{1 + e^{-z}} = \\frac{1}{1 + e^{${tnum(-z)}}} = \\q{${tpct(p, 1)}}`, 'z can be any number, the probability always stays between 0 and 100%');
  }

  // ---- the question
  makeTarget() {
    const g = this.part('target'), { positions, y } = this.data, p0 = positions[0], n = y.length + P.horizon, vis = this.close.slice(p0, p0 + n), [lo, hi] = range(vis);
    this.ts = scale(-7.2, -2.2, 14.4, 5.9, n, lo, hi); this.tp = vis;
    this.curve(g, this.ts.line(vis), { color: C.data, width: 1.8 });
    const strip = heat(this.stage, y.length, 1, (x, _, c) => { c.copy(y[x] ? OK : col('#33363C')); }, { width: this.ts.X(y.length - 1) + 7.2, height: 0.5 });
    strip.position.set((this.ts.X(y.length - 1) - 7.2) / 2, -3.35, 0); g.add(strip);
    this.text(g, 'label of each day: 1 or 0', -7.2, -3.95, 0, { size: 0.28, color: C.dim, align: 'left' });
    this.span = this.curve(g, [[0, 0, 0], [1, 0, 0]], { color: C.ask, width: 2.2 }); this.rise = this.curve(g, [[0, 0, 0], [0, 1, 0]], { color: C.ink, width: 4 });
    this.d0 = this.dot(g, C.ask, 0.12); this.d1 = this.dot(g, C.ok, 0.12); this.tick = this.curve(g, [[0, -3.6, 0.02], [0, -3.1, 0.02]], { color: C.ask, width: 2.5 });
    this.rtext = this.text(g, ' ', 0, 0, 0.1, { size: 0.42, overlay: true });
  }
  setDay(d) {
    this.day = d;
    const s = this.ts, a = this.tp[d], b = this.tp[d + P.horizon], r = b / a - 1, yes = r > 0.02, x0 = s.X(d), x1 = s.X(d + P.horizon), t = s.Y(a * 1.02), color = yes ? C.ok : C.no;
    this.span.set([[x0, t, 0.05], [x1, t, 0.05]]); this.rise.set([[x1, t, 0.05], [x1, s.Y(b), 0.05]]); this.rise.material.color.set(color);
    this.d0.position.set(x0, s.Y(a), 0.05); this.d1.position.set(x1, s.Y(b), 0.05); this.d1.material.color.set(color); this.tick.set([[x0, -3.65, 0.02], [x0, -3.05, 0.02]]);
    const n = this.tp.length, reach = Math.round((n * 0.9) / 14.4); let high = t; for (let i = Math.max(0, d + P.horizon - reach); i < Math.min(n, d + P.horizon + reach); i++) high = Math.max(high, s.Y(this.tp[i]));
    this.rtext.setText(sign(r, pct, 1), color).at(Math.min(6.7, x1), high + 0.45, 0.1); // above the line
    this.tell('day', `${pct(this.base)} of the ${int(this.data.y.length)} examples are labelled 1.`);
    this.math(`\\frac{\\d{p_{t+63}}}{\\d{p_t}} - 1 = \\frac{${tnum(b, 1)}}{${tnum(a, 1)}} - 1 = ${tpct(r, 1)} ${yes ? '>' : '\\le'} \\q{2\\%} \\;\\Rightarrow\\; y = ${yes ? '\\k{1}' : '\\n{0}'}`, 'The 2% threshold is the gold line, 63 sessions long');
  }

  // ---- the dot product
  makeProduct() {
    const g = this.part('product'), Y = this.py = (i) => 3.0 - i * 0.68;
    FEATURES.forEach((f, i) => this.text(g, f, -4.55, Y(i), 0, { size: 0.31, align: 'right', color: C.dim, max: 3.3 }));
    [['x', -3.9], ['w', -2.1], ['x · w', 1.2], ['sum', 5.4]].forEach(([s, x]) => this.text(g, s, x, 3.95, 0, { size: 0.42 }));
    this.text(g, '×', -3.0, -0.05, 0, { size: 0.5, color: C.dim }); this.text(g, '=', -1.15, -0.05, 0, { size: 0.5, color: C.dim });
    this.lines(g, [1.2, 3.45, 0, 1.2, -3.5, 0, 5.4, 3.45, 0, 5.4, -3.5, 0]);
    this.boxes = this.cells(g, 30, { lit: false });
    this.nums = Array.from({ length: 20 }, (_, i) => this.text(g, ' ', i < 10 ? -3.9 : -2.1, Y(i % 10), 0.15, { size: 0.28 }));
    this.sum = this.curve(g, Array.from({ length: 12 }, (_, i) => [5.4, 3.4 - i * 0.62, 0]), { color: C.ink, width: 2.6 });
    this.sumDot = this.dot(g, C.ask, 0.13); this.sumText = this.text(g, ' ', 0, -4.05, 0, { size: 0.5, color: C.ask });
  }
  setProduct(d, dur) {
    this.pday = d;
    const x = d === this.data.y.length ? this.now : this.x[d], w = this.w, prod = Array.from(x, (v, i) => v * w[i + 1]), z = linear(w, x), K = 0.95, big = Math.max(1, ...prod.map(Math.abs));
    this.boxes.to((k, put) => {
      const i = k % 10, y = this.py(i);
      if (k < 10) return put(-3.9, y, 0, 1.25, 0.6, 0.1, diverge(x[i], 3));
      if (k < 20) return put(-2.1, y, 0, 1.25, 0.6, 0.1, diverge(w[i + 1], 1.4));
      const v = (prod[i] / big) * 1.9; put(1.2 + v / 2, y, 0, Math.max(0.02, Math.abs(v)), 0.42, 0.1, v < 0 ? NO : DATA);
    }, { dur, stagger: dur > 0.5 ? (k) => (k % 10) * 0.07 + (k >= 20 ? 0.7 : 0) : null, owner: this });
    this.nums.forEach((t, k) => { const v = k < 10 ? x[k] : w[k - 9]; t.setText(num(v, 2), Math.abs(v) / (k < 10 ? 3 : 1.4) > 0.72 ? '#0B0C0E' : C.ink); });
    let s = w[0]; const X = (v) => 5.4 + clip(v * K * 0.45, -1.9, 1.9), pts = [[X(s), 3.42, 0.05]];
    prod.forEach((v, i) => { s += v; pts.push([X(s), this.py(i) - 0.1, 0.05]); }); pts.push([X(s), -3.55, 0.05]);
    dur > 0.5 ? (this.sum.set(pts), this.sum.draw({ dur: 1.3, delay: 1.1, owner: this })) : this.sum.to(pts, { dur, owner: this });
    this.sumDot.position.set(X(z), -3.55, 0.05); this.sumText.setText('z = ' + num(z)).at(X(z), -4.05, 0);
    this.tell('product', `Today the score of ${NAME} is ${num(linear(w, this.now))}, that is ${pct(sigmoid(linear(w, this.now)))}. <span class="data">Blue</span> pushes up, <span class="no">red</span> pushes down.`);
    this.math(`z = b + w \\cdot x = ${tnum(w[0])} + ${prod.slice(0, 2).map((v) => `(${tnum(v)})`).join(' + ')} + \\cdots + (${tnum(prod[9])}) = \\q{${tnum(z)}} \\;\\to\\; \\v{${tpct(sigmoid(z))}}`, 'The weights are estimated on the simulated history of this one stock');
  }

  // ---- gradient descent
  makeLoss() {
    const g = this.part('loss'), { y } = this.data;
    this.losses = this.path.map((w, i) => (i % 5 && i < this.path.length - 1 ? null : -mean(this.x.map((x, k) => Math.log(clip(y[k] ? sigmoid(linear(w, x)) : 1 - sigmoid(linear(w, x)), 1e-9, 1))))));
    for (let i = 0; i < this.losses.length; i++) if (this.losses[i] === null) { const a = i - (i % 5), b = Math.min(this.losses.length - 1, a + 5); this.losses[i] = this.losses[a] + ((this.losses[b] - this.losses[a]) * (i - a)) / (b - a); }
    const every = this.losses.filter((_, i) => i % 5 === 0), s = this.ls = scale(-6.7, 1.5, 4.2, 1.9, this.losses.length, 0, this.losses[0]);
    this.lines(g, [-6.8, 1.5, 0, -2.3, 1.5, 0, -6.8, 1.5, 0, -6.8, 3.6, 0]);
    this.curve(g, every.map((v, i) => s.pt(i * 5, v)), { color: C.no, width: 2.4 }); this.lossDot = this.dot(g, C.no, 0.12);
    this.text(g, 'average error', -6.75, 3.85, 0, { size: 0.3, color: C.no, align: 'left' });
  }
  setIteration(i) {
    this.it = i;
    const w = this.path[i]; this.placeDots(w, 0); this.lossDot.position.set(...this.ls.pt(i, this.losses[i]));
    const right = this.x.reduce((s, x, k) => s + ((linear(w, x) > 0) === !!this.data.y[k]), 0) / this.x.length;
    this.tell('loss', `After ${i} corrections ${pct(right)} of the days already seen are on the right side. Guessing the past is easy: the chapter on validation checks the rest.`);
    this.math(`w \\leftarrow w - \\q{0.12}\\,\\nabla \\n{\\text{error}} \\qquad \\n{\\text{error}} = ${tnum(this.losses[i], 3)}`, 'A penalty discourages weights that are too large: this is regularisation');
  }
}
