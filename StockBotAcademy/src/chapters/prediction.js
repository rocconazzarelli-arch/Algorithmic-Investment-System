import { Chapter, scale, range, col, mix, BLOCK, GREY, DATA, NO, ASK, OK, INK, MODEL } from './base.js';
import { unitSphere, heat, FatLines, polyline } from '../engine/actors.js';
import { C, diverge } from '../engine/colors.js';
import { FEATURES, P, sigmoid, linear, fitAll, mean } from '../model/bot.js';
import { random } from '../model/market.js';
import { slider, button, row, fold, segment, num, tnum, pct, tpct, sign, int } from '../ui.js';
const PLAIN = ['gain in one month', 'gain in three months', 'gain in six months', 'gain without the last month', 'above the fast average', 'above the slow average', 'swings in one month', 'swings in three months', 'below the last top', 'busier than usual']; // the ten features, in the order of FEATURES

const NAME = 'SCR-27', clip = (v, a, b) => Math.max(a, Math.min(b, v));

export class Prediction extends Chapter {
  build() {
    const s = this.app.study(NAME); // features, outcomes and the model of one title, trained here on its invented prices
    this.data = s; this.close = this.market.frames.get(NAME).close;
    this.path = []; this.model = fitAll(s, this.path);
    this.x = s.rows.map(this.model.scaler.apply); this.now = this.model.scaler.apply(s.last);
    this.w = this.model.weights; this.base = mean(s.y);
    this.fix = null; this.pick = 1; this.duel = { n: 0, you: 0, it: 0, seen: new Set() };
    this.makeCurve(); this.makeTarget(); this.makeDuel(); this.makeProduct(); this.makeLoss();
    this.steps = [
      {
        body: '<p>The [[model]] gives every day a mark, called z. High: things look good. Low: things look bad. This curve turns the mark into a [[probability]].</p>',
        more: '<p>For each stock the model estimates the probability that the return over the next 63 sessions will be above 2%. It is a regularised [[logistic regression]]. Each dot is a day of the past: <span class="ok">green</span> if the price then rose by more than 2%, grey if it did not. The weights were trained on invented prices: it is not a real forecast.</p>',
        guess: {
          ask: 'A day gets mark 0: nothing for, nothing against. What probability should come out?', options: ['0%', '50%', '100%'], right: 1,
          why: 'No evidence means a coin toss. The curve starts from 50% and moves only when there is a reason.',
          before: () => { this.show(['curve']); this.placeDots(this.w, 0); this.view(); this.probeOff(); this.math(''); },
          after: () => { this.show(['curve']); this.view(); this.zCtl?.set(0); this.setZ(0); },
        },
        controls: () => [this.zCtl = slider('Mark z', { min: -6, max: 6, step: 0.05, value: this.z ?? 0, format: (v) => num(v) }, (v) => this.setZ(v)), this.slot('z')],
        enter: () => { this.show(['curve']); this.placeDots(this.w, 0); this.view(); this.setZ(this.z ?? 0); this.sig.draw({ dur: 1.4, delay: 0.3, owner: this }); },
      },
      {
        title: 'What it has to guess',
        body: '<p>Not tomorrow’s price. Only one question: in <b>63 days</b>, will the price be more than <span class="ask">2%</span> higher?</p><p>For the past we already know. Drag the <span class="ask">gold point</span> and read the answers.</p>',
        more: '<p>Each day becomes an example with a [[label]], 1 or 0: that is the strip at the bottom. The model learns from these.</p>',
        controls: () => [this.dayCtl = slider('Day', { min: 0, max: s.y.length - 1, value: this.day ?? 700, format: (v) => int(v + 1) }, (v) => this.setDay(v)), this.slot('day')],
        enter: () => { this.show(['target']); this.frame({ box: [[-7.6, -4.3, 0], [7.6, 4.1, 0]], az: -11, el: 6, dur: 1.5 }); this.setDay(this.day ?? 700); },
      },
      {
        title: 'Your turn against the model',
        body: '<p>Same question for you. The curve stops at a day the model has <b>never studied</b>. What happens in the next 63 days?</p>',
        more: '<p>The days come from the exam periods of the next chapter: the model’s answers were computed without seeing them. A probability above 50% counts as “yes”.</p>',
        controls: () => [this.slot('duel'), this.duelRow = row(), this.slot('tally')],
        enter: () => { this.show(['duel']); this.frame({ box: [[-7.6, -3.6, 0], [8.3, 4.1, 0]], az: -9, el: 5, dur: 1.5 }); this.duel.d === undefined || this.duel.done ? this.nextDuel() : this.askDuel(); },
      },
      {
        title: 'Ten numbers, ten weights',
        body: '<p>The model looks at ten numbers. Each one is multiplied by its [[weight]]: <span class="data">blue</span> pushes the mark up, <span class="no">red</span> pushes it down.</p><p>Click a row, change its number, and watch the sum.</p>',
        more: '<p>The numbers are momentum, distance from the averages, volatility, drawdown and relative volume. They are first [[standardise|standardised]], with a mean and a deviation computed on the training data only. The sum, plus a constant <i>b</i>, is the mark z.</p>',
        controls: () => {
          const box = this.fixBox = Object.assign(document.createElement('div'), { className: 'ctl' }); this.fixSlider();
          return [box, row(button('Previous', () => this.choose((this.pick + 9) % 10)), button('Next number', () => this.choose((this.pick + 1) % 10)), button('Undo', () => { this.fix = null; this.fixSlider(); this.setProduct(this.pday, 0.25); })), this.slot('product'),
            fold('Try another day', slider('Day', { min: 0, max: s.y.length, value: this.pday ?? s.y.length, format: (v) => (v === s.y.length ? 'today' : int(v + 1)) }, (v) => { this.fix = null; this.pday = v; this.fixSlider(); this.setProduct(v, 0.25); }))];
        },
        enter: () => { this.show(['product']); this.frame({ box: [[-7.9, -4.2, 0], [7.4, 4.5, 0.4]], az: -14, el: 5, dur: 1.5 }); this.setProduct(this.pday ?? s.y.length, 0.9); },
      },
      {
        title: 'How it finds the weights',
        body: '<p>Nobody writes the weights. The model starts with all of them at zero and corrects itself, a little at a time.</p>',
        more: '<p>500 corrections, always in the direction that reduces the <span class="no">error</span>. The dots separate along the curve: the <span class="ok">green</span> ones climb, the grey ones go down. A penalty discourages weights that are too large: this is called regularisation.</p>',
        guess: {
          ask: 'All the weights are zero. What does the model say about a good day and a bad day?', options: ['The good day gets more', 'The same for both'], right: 1,
          why: 'Zero times anything is zero, so all the days sit on the same spot. Now teach it: every press is a correction.',
          before: () => { this.view5(); this.placeDots(this.path[0], 0, true); this.lossDot.visible = false; this.math(''); },
          after: () => { this.view5(); this.itCtl?.set(0); this.setIteration(0); },
        },
        controls: () => [row(button('Correct once', () => this.learn(1), true), button('10 times', () => this.learn(10)), button('To the end', () => this.learn(500))), this.itCtl = slider('Corrections made', { min: 0, max: this.path.length - 1, value: this.it ?? 0 }, (v) => { this.stage.clock.cancelOwner(this); this.setIteration(v); }), this.slot('loss')],
        enter: () => { this.view5(); this.setIteration(this.it ?? 0); },
      },
    ];
    this.finish(0);
  }
  view5() { this.show(['curve', 'loss']); this.view(); this.probeOff(); }
  learn(n) { const a = this.it, b = Math.min(this.path.length - 1, a + n); if (a !== b) this.play({ dur: n > 99 ? 3.5 : n > 1 ? 0.6 : 0.01, ease: (t) => t * t, run: (k) => { const i = Math.round(a + (b - a) * k); this.itCtl?.set(i); this.setIteration(i); } }); }

  view() { this.frame({ box: [[-7.2, -3.6, -1.6], [7.2, 4.1, 1.6]], az: -22, el: 11, dur: 1.5 }); }
  at(z) { return [clip(z, -6, 6) * 1.12, sigmoid(z) * 6 - 2.7]; }

  // ---- the curve and 1,200 days
  makeCurve() {
    const g = this.part('curve');
    this.lines(g, [-7, -2.7, 0, 7, -2.7, 0, 0, -2.7, 0, 0, 3.6, 0]); this.lines(g, [-7, 0.3, 0, 7, 0.3, 0], { color: '#2A2C31' });
    this.sig = this.curve(g, Array.from({ length: 121 }, (_, i) => [...this.at(-6 + i / 10), 0]), { color: C.ink, width: 3 });
    for (const v of [-6, -3, 3, 6]) this.text(g, num(v, 0), v * 1.12, -3.15, 1.6, { size: 0.3, color: C.dim });
    this.text(g, '100%', -0.15, 3.5, 0, { size: 0.28, color: C.dim, align: 'right' }); this.text(g, '50%', -6.9, 0.55, 0, { size: 0.28, color: C.dim, align: 'left' });
    this.text(g, 'mark z', 6.9, -2.35, 0, { size: 0.28, color: C.dim, align: 'right' });
    this.dots = this.cells(g, this.x.length, { geometry: unitSphere, lit: false, opacity: 0.85 });
    this.probe = this.handle(g, { axis: 'x', move: (x) => { const z = clip(Math.round((x / 1.12) * 20) / 20, -6, 6); this.zCtl?.set(z); this.setZ(z); } }); this.plumb = this.curve(g, [[0, 0, 0], [0, 1, 0]], { color: C.ask, width: 1.6 }); this.ptext = this.text(g, ' ', 0, 0, 0, { size: 0.5, color: C.ask, overlay: true, align: 'right' });
  }
  placeDots(w, dur, hide) { this.dots.to((i, put) => { const v = linear(w, this.x[i]), [x, y] = this.at(v), z = ((i * 0.61803) % 1 - 0.5) * 3.2, r = Math.abs(v) < 6 && !hide ? 0.042 : 0.001; put(x, y, z, r, r, r, this.data.y[i] ? OK : GREY); }, { dur, owner: this }); }
  probeOff() { this.probe.on = this.probe.visible = false; for (const o of [this.plumb, this.ptext]) this.dim(o, 0, { dur: 0 }); }
  setZ(z) {
    this.z = z;
    const [x, y] = this.at(z), p = sigmoid(z);
    this.probe.on = this.probe.visible = true; for (const o of [this.plumb, this.ptext]) this.dim(o, 1, { dur: 0 });
    this.probe.put(x, y, 0.1); this.plumb.set([[x, -2.7, 0.05], [x, y, 0.05]]); this.ptext.setText(pct(p, 1)).at(x - 0.45, y + 0.42, 0.05);
    this.tell('z', `Slide the <span class="ask">gold point</span>. The dots are past days of ${NAME}: ${p > 0.75 ? 'up here almost all of them are <span class="ok">green</span>, they did rise' : p < 0.25 ? 'down here most of them are grey, they did not rise' : 'here in the middle the two colours are mixed'}.`);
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
    this.d0 = this.handle(g, { axis: 'x', move: (x) => { const d = clip(Math.round(((x + 7.2) / 14.4) * (n - 1)), 0, y.length - 1); this.dayCtl?.set(d); this.setDay(d); } }); this.d1 = this.dot(g, C.ok, 0.12); this.tick = this.curve(g, [[0, -3.6, 0.02], [0, -3.1, 0.02]], { color: C.ask, width: 2.5 });
    this.rtext = this.text(g, ' ', 0, 0, 0.1, { size: 0.42, overlay: true });
  }
  setDay(d) {
    this.day = d;
    const s = this.ts, a = this.tp[d], b = this.tp[d + P.horizon], r = b / a - 1, yes = r > 0.02, x0 = s.X(d), x1 = s.X(d + P.horizon), t = s.Y(a * 1.02), color = yes ? C.ok : C.no;
    this.span.set([[x0, t, 0.05], [x1, t, 0.05]]); this.rise.set([[x1, t, 0.05], [x1, s.Y(b), 0.05]]); this.rise.material.color.set(color);
    this.d0.put(x0, s.Y(a), 0.1); this.d1.position.set(x1, s.Y(b), 0.05); this.d1.material.color.set(color); this.tick.set([[x0, -3.65, 0.02], [x0, -3.05, 0.02]]);
    const n = this.tp.length, reach = Math.round((n * 0.9) / 14.4); let high = t; for (let i = Math.max(0, d + P.horizon - reach); i < Math.min(n, d + P.horizon + reach); i++) high = Math.max(high, s.Y(this.tp[i]));
    this.rtext.setText(sign(r, pct, 1), color).at(Math.min(6.7, x1), high + 0.45, 0.1); // above the line
    this.tell('day', `From ${num(a, 0)} to ${num(b, 0)}: ${yes ? '<span class="ok">yes</span>, more than 2% higher. Label 1' : '<span class="no">no</span>, not more than 2% higher. Label 0'}. Over the whole history the answer is yes ${pct(this.base)} of the time.`);
    this.math(`\\frac{\\d{p_{t+63}}}{\\d{p_t}} - 1 = \\frac{${tnum(b, 1)}}{${tnum(a, 1)}} - 1 = ${tpct(r, 1)} ${yes ? '>' : '\\le'} \\q{2\\%} \\;\\Rightarrow\\; y = ${yes ? '\\k{1}' : '\\n{0}'}`, 'The 2% threshold is the gold line, 63 sessions long');
  }

  // ---- you against the model, on days it never studied
  makeDuel() {
    const g = this.part('duel'), flat = Array.from({ length: 261 }, (_, i) => [-7.2 + i * 0.0424, 0, 0]);
    this.ducurve = this.curve(g, flat, { color: C.data, width: 2.4 }); this.dunext = this.curve(g, flat.slice(0, 64), { color: C.ink, width: 2.6 });
    this.duline = this.curve(g, [[0, 0, 0], [1, 0, 0]], { color: C.ask, width: 2 }); this.duwall = this.curve(g, [[0, -3.2, 0], [0, 3.6, 0]], { color: '#4A4D54', width: 1.2 });
    this.dutag = this.text(g, '+2%', 0, 0, 0.1, { size: 0.32, color: C.ask, align: 'left' }); this.duask = this.text(g, '?', 0, 0, 0.1, { size: 1.6, color: C.dim }); this.duans = this.text(g, ' ', 0, 0, 0.1, { size: 0.5 });
    this.lines(g, [-7.4, -3.2, 0, 7.4, -3.2, 0]); this.text(g, 'the past', -7.2, -3.6, 0, { size: 0.3, color: C.dim, align: 'left' }); this.text(g, 'next 63 days', 5.4, -3.6, 0, { size: 0.3, color: C.dim });
    this.exam = this.data.folds.flatMap((f) => f.p.map((p, i) => ({ row: f.begin + i, p, y: f.yv[i] }))); // one entry for each exam day
    this.luck = random(Date.now() % 1e6);
  }
  nextDuel() {
    const u = this.duel; let k; do k = Math.floor(this.luck.u() * this.exam.length); while (u.seen.has(k) && u.seen.size < this.exam.length);
    u.seen.add(k); u.d = this.exam[k]; u.done = false; this.askDuel();
  }
  askDuel() {
    const u = this.duel, at = this.data.positions[u.d.row], past = this.close.slice(at - 260, at + 1), next = this.close.slice(at, at + P.horizon + 1), goal = this.close[at] * 1.02, [lo, hi] = range(past), pad = (hi - lo) * 0.25, s = scale(-7.2, -2.9, 14.4, 6.4, 324, Math.min(lo, goal) - pad, Math.max(hi, goal) + pad);
    u.s = s; u.next = next;
    this.ducurve.set(s.line(past)); this.duline.set([[s.X(260), s.Y(goal), 0.05], [s.X(323), s.Y(goal), 0.05]]); this.duwall.set([[s.X(260), -3.2, 0], [s.X(260), 3.6, 0]]);
    this.dutag.at(7.35, s.Y(goal), 0.1); this.dunext.set(Array.from(next, (v, i) => [s.X(260 + i), s.Y(this.close[at]), 0.05])); this.dunext.cut(0);
    this.duask.at(s.X(292), Math.min(2.6, s.Y(goal) + 1.1), 0.1); this.dim(this.duask, 1, { dur: 0 }); this.duans.setText(' ');
    this.tell('duel', 'In 63 days, will the price be above the <span class="ask">gold line</span>?');
    this.duelRow?.replaceChildren(button('Yes, above', () => this.playDuel(1), true), button('No', () => this.playDuel(0)));
    this.tallyDuel(); this.math('');
  }
  playDuel(you) {
    const u = this.duel; if (u.done) return;
    u.done = true; const it = u.d.p > 0.5 ? 1 : 0, r = u.next[P.horizon] / u.next[0] - 1; u.n++; u.you += you === u.d.y; u.it += it === u.d.y;
    const lo = u.s.lo, hi = u.s.hi, Y = (v) => u.s.Y(clip(v, lo - (hi - lo) * 0.04, hi + (hi - lo) * 0.09)); this.dunext.set(Array.from(u.next, (v, i) => [u.s.X(260 + i), Y(v), 0.05])); this.dunext.material.color.set(u.d.y ? C.ok : C.no); this.dunext.draw({ dur: 1.3, owner: this }); this.dim(this.duask, 0, { dur: 0.2 });
    this.duans.setText(sign(r, pct, 1), u.d.y ? C.ok : C.no).at(6.2, Math.min(3.7, Math.max(...Array.from(u.next, Y)) + 0.5), 0.1);
    this.tell('duel', `It went <span class="${u.d.y ? 'ok' : 'no'}">${sign(r, pct, 1)}</span>. You ${you === u.d.y ? 'were right' : 'missed it'}, the model ${it === u.d.y ? 'was right' : 'missed it'} (it said ${pct(u.d.p)}).${you !== u.d.y && it !== u.d.y ? ' Nobody can see everything in the past.' : ''}`);
    const again = button('Another day', () => this.nextDuel(), true); this.duelRow.replaceChildren(again); again.focus({ preventScroll: true });
    this.tallyDuel(); this.math(`\\v{P}(\\text{more than } 2\\%) = \\v{${tpct(u.d.p)}} \\qquad \\text{what happened: } ${u.d.y ? '\\k{\\text{yes}}' : '\\n{\\text{no}}'}`, 'The model answered without ever having studied this day');
  }
  tallyDuel() { const u = this.duel; this.tell('tally', u.n ? `You ${u.you} of ${u.n} · model ${u.it} of ${u.n}${u.n >= 5 ? '. These prices are invented and more regular than real ones, so the model has an easy life here.' : ''}` : ''); }

  // ---- the dot product
  makeProduct() {
    const g = this.part('product'), Y = this.py = (i) => 3.0 - i * 0.68;
    this.fnames = FEATURES.map((f, i) => this.text(g, f, -4.55, Y(i), 0, { size: 0.31, align: 'right', color: C.dim, max: 3.3 }));
    [['x', -3.9], ['w', -2.1], ['x · w', 1.2], ['sum', 5.4]].forEach(([s, x]) => this.text(g, s, x, 3.95, 0, { size: 0.42 }));
    this.text(g, '×', -3.0, -0.05, 0, { size: 0.5, color: C.dim }); this.text(g, '=', -1.15, -0.05, 0, { size: 0.5, color: C.dim });
    this.lines(g, [1.2, 3.45, 0, 1.2, -3.5, 0, 5.4, 3.45, 0, 5.4, -3.5, 0]);
    this.boxes = this.cells(g, 30, { lit: false });
    this.nums = Array.from({ length: 20 }, (_, i) => this.text(g, ' ', i < 10 ? -3.9 : -2.1, Y(i % 10), 0.15, { size: 0.28 }));
    this.sum = this.curve(g, Array.from({ length: 12 }, (_, i) => [5.4, 3.4 - i * 0.62, 0]), { color: C.ink, width: 2.6 });
    this.sumDot = this.dot(g, C.ask, 0.13); this.sumText = this.text(g, ' ', 0, -4.05, 0, { size: 0.5, color: C.ask });
  }
  // One of the ten numbers under the reader's hands.
  inputs() { const d = this.pday ?? this.data.y.length, x = Float64Array.from(d === this.data.y.length ? this.now : this.x[d]); if (this.fix) x[this.fix.i] = this.fix.v; return x; }
  choose(i) { this.pick = i; this.fixSlider(); this.setProduct(this.pday, 0.2); }
  fixSlider() {
    const i = this.pick, real = (() => { const f = this.fix; this.fix = null; const v = this.inputs()[i]; this.fix = f; return clip(v, -4, 4); })();
    const w = slider(`${FEATURES[i]}: ${PLAIN[i]}`, { min: -4, max: 4, step: 0.05, value: this.fix?.i === i ? this.fix.v : real, mark: real, home: 'real', format: (v) => num(v, 2) }, (v) => { this.fix = Math.abs(v - real) < 0.03 ? null : { i, v }; this.setProduct(this.pday, 0); });
    this.fixBox?.replaceChildren(w);
  }
  setProduct(d, dur) {
    d ??= this.data.y.length; this.pday = d;
    this.fnames.forEach((t, i) => t.setText(FEATURES[i], i === this.pick ? C.ask : C.dim));
    const x = this.inputs(), w = this.w, prod = Array.from(x, (v, i) => v * w[i + 1]), z = linear(w, x), K = 0.95, big = Math.max(1, ...prod.map(Math.abs));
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
    const f = this.fix, keep = this.fix; this.fix = null; const z0 = linear(w, this.inputs()); this.fix = keep;
    this.tell('product', f ? `With ${FEATURES[f.i]} at ${num(f.v, 1)} the probability goes from ${pct(sigmoid(z0))} to <span class="ask">${pct(sigmoid(z))}</span>.` : `${d === this.data.y.length ? 'Today' : 'That day'} the mark of ${NAME} is ${num(z)}: a probability of ${pct(sigmoid(z))}. 0 is a usual value, 3 is very high.`);
    this.math(`z = b + w \\cdot x = ${tnum(w[0])} + ${prod.slice(0, 2).map((v) => `(${tnum(v)})`).join(' + ')} + \\cdots + (${tnum(prod[9])}) = \\q{${tnum(z)}} \\;\\to\\; \\v{${tpct(sigmoid(z))}}`, 'Each number times its weight, all added up');
  }

  targets() { return this.app.s === 3 ? [this.boxes] : []; }
  canClick() { return this.app.s === 3; }
  click(hit) { this.choose(hit.instanceId % 10); }
  hover(hit) { const i = hit.instanceId % 10; return `<div class="w">${FEATURES[i]}</div>${PLAIN[i]}<br>click to change this number`; }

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
    const w = this.path[i]; this.placeDots(w, 0); this.lossDot.visible = true; this.lossDot.position.set(...this.ls.pt(i, this.losses[i]));
    const right = this.x.reduce((s, x, k) => s + ((linear(w, x) > 0) === !!this.data.y[k]), 0) / this.x.length;
    this.tell('loss', i < 500 ? `${pct(right)} of the days are on the right side. ${i ? 'The green dots climb, the grey ones sink.' : 'It has not learned anything yet.'}` : `${pct(right)} of the days are on the right side. But these are days it has already seen: guessing the past is easy. The next chapter checks the rest.`);
    this.math(`w \\leftarrow w - \\q{0.12}\\,\\nabla \\n{\\text{error}} \\qquad \\n{\\text{error}} = ${tnum(this.losses[i], 3)}`, 'A penalty discourages weights that are too large: this is regularisation');
  }
}
