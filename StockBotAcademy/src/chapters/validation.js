import { Chapter, scale, col, mix, BLOCK, GREY, DATA, NO, ASK, OK, INK } from './base.js';
import { C } from '../engine/colors.js';
import { P, purgedFolds } from '../model/bot.js';
import { slider, segment, num, tnum, pct, int } from '../ui.js';

const N = 1200, W = 14.4, X = (i) => -7.2 + (i / N) * W, TITLES = ['SCR-27', 'SAT-H', 'SCR-35'];

export class Validation extends Chapter {
  build() {
    this.folds = this.app.study(TITLES[0]).folds; this.fold = 0; this.last = 599; this.title = TITLES[0]; this.look = P.horizon; this.bar = 0.5;
    this.makeLeak(); this.makeFolds(); this.makeExam();
    this.steps = [
      {
        body: '<p>A student who has seen the exam answers proves nothing. A [[model]] is the same: it must be tested on days it has <b>never seen</b>.</p>',
        more: '<p>Each <span class="data">training</span> [[label]] looks 63 sessions ahead: the arcs are those looks. The <span class="no">red</span> ones cross into the <span class="ok">validation</span> period, so they already contain prices from the future.</p>',
        guess: {
          ask: 'The study days end on day 600. The exam starts on day 601. Is it fair?', options: ['Yes: no day is in both', 'No: some answers leak'], right: 1,
          why: 'Remember the question: “what happens in the next 63 days?”. The answer for day 600 is written inside the exam.',
          before: () => { this.view1(); this.plain = true; this.setLeak(599, true); this.math(''); },
          after: () => { this.view1(); this.plain = false; this.setLeak(599, true); },
        },
        controls: () => [this.leakCtl = slider('Last study day', { min: 480, max: 599, value: this.last, mark: 531, format: (v) => int(v + 1) }, (v) => this.setLeak(v)), this.slot('leak')],
        enter: () => { this.view1(); this.plain = false; this.setLeak(this.last, true); },
      },
      {
        title: 'Three exams, not one',
        body: '<p>One good result can be luck. So the model studies the past and takes the exam three times, each time a little further on.</p><p>Change how far each answer looks ahead: the <span class="no">wasted days</span> follow.</p>',
        more: '<p>These are walk-forward windows. Between study and exam the bot removes the labels that cross over ([[purge]]) and adds a gap of 5 sessions. With 1,200 complete rows each validation window holds 200 observations. The real size depends on the data.</p>',
        controls: () => [slider('Each answer looks ahead', { min: 5, max: 120, value: this.look, mark: P.horizon, format: (v) => v + ' days' }, (v) => { this.look = v; this.setFold(this.fold); }), segment('Exam', [['0', 'First'], ['1', 'Second'], ['2', 'Third']], String(this.fold), (v) => this.setFold(+v)), this.slot('folds')],
        enter: () => { this.show(['folds']); this.frame({ box: [[-8, -3, -0.6], [7.6, 3.4, 1.2]], az: -20, el: 17, dur: 1.5 }); this.setFold(this.fold, true); },
      },
      {
        title: 'When should it say yes?',
        body: '<p>The model gives a probability. You choose from where it counts as a “yes”. Be strict and you miss good days; be generous and you raise false alarms.</p><p>Drag the <span class="ask">gold point</span> along the curve.</p>',
        more: '<p>That curve is the [[ROC curve]]; the area under it is the [[AUC]]. To pass, the bot wants 3 valid folds, a mean AUC ≥ <span class="ask">0.52</span> and a [[Brier score]] no worse than the [[baseline]]; each fold must have AUC ≥ <span class="ask">0.5</span> and Brier ≤ baseline. Scaler and baseline are estimated on the training data only. This is not a profitability backtest.</p>',
        controls: () => [segment('Stock', TITLES.map((t) => [t, t]), this.title, (v) => this.setExam(v)), this.barCtl = slider('Say yes from', { min: 0.02, max: 0.98, step: 0.01, value: this.bar, mark: 0.5, format: (v) => pct(v) }, (v) => { this.bar = v; this.setBar(); }), this.slot('bar'), this.slot('exam')],
        enter: () => { this.show(['exam']); this.frame({ box: [[-7.8, -3.7, 0], [7.6, 4.2, 0.4]], az: -12, el: 7, dur: 1.5 }); this.setExam(this.title, true); },
      },
    ];
    this.finish(1);
  }
  view1() { this.show(['leak']); this.frame({ box: [[-7.6, -3.1, 0], [7.6, 3.7, 0]], az: -14, el: 9, dur: 1.5 }); }

  // ---- step 1: labels that look ahead
  makeLeak() {
    const g = this.part('leak');
    this.bx = (i) => -7.2 + ((i - 420) / 400) * W; // days 420..820
    this.track = this.cells(g, 400); this.arcs = [];
    for (let k = 0; k < 24; k++) this.arcs.push(this.curve(g, Array.from({ length: 25 }, (_, i) => [i, 0, 0]), { color: C.data, width: 1.8 }));
    const x = this.bx(600); this.lines(g, [x, -2.6, 0, x, 3.2, 0], { color: C.ok, width: 2 });
    this.lgrip = this.handle(g, { axis: 'x', move: (x) => { const v = Math.max(480, Math.min(599, Math.round(420 + ((x + 7.2) / W) * 400 - 1))); if (v === this.last) return; this.leakCtl?.set(v); this.setLeak(v); } });
    this.text(g, 'study', this.bx(425), -2.75, 0, { size: 0.36, color: '#6DB6EA', align: 'left' }); this.text(g, 'exam, from day 601', this.bx(606), -2.75, 0, { size: 0.36, color: C.ok, align: 'left' });
  }
  setLeak(last, fresh) {
    this.last = last;
    const w = W / 400, bad = Math.max(0, last - (599 - P.horizon)), gap = Math.max(0, last - (599 - P.horizon - P.gap)) - bad;
    this.lgrip.on = this.lgrip.visible = !this.plain; this.lgrip.put(this.bx(last + 1), -1.9, 0.4);
    this.track.to((k, put) => { const i = 420 + k, val = i >= 600, t = i <= last, leak = !this.plain && t && i + P.horizon >= 600; put(this.bx(i + 0.5), -1.9, 0, w, val || t ? 0.75 : 0.3, 0.3, val ? OK : leak ? NO : t ? DATA : BLOCK); }, { dur: fresh ? 0.7 : 0, stagger: fresh ? (k) => k * 0.002 : null, owner: this });
    this.arcs.forEach((c, k) => {
      const i = last - k * 5, a = this.bx(i + 0.5), b = this.bx(i + P.horizon + 0.5), hot = i + P.horizon >= 600; c.visible = !this.plain; if (this.plain) return;
      c.set(Array.from({ length: 25 }, (_, j) => { const t = j / 24; return [a + (b - a) * t, -1.45 + 4 * t * (1 - t) * (3.1 - k * 0.03), 0.05]; })); c.material.color.set(hot ? C.no : '#2F6F9C');
      if (fresh) c.draw({ dur: 0.8, delay: 0.7 + (23 - k) * 0.05, owner: this });
    });
    this.tell('leak', bad ? `<span class="no">${bad} answers</span> contain prices from the exam. Drag the <span class="ask">gold point</span> back until no arc is red.` : gap ? 'No answer leaks any more. The bot also wants 5 days of distance, to be safe.' : '<span class="ok">Now it is fair.</span> This is where the bot stops studying.');
    const ok = last + 1 + 68 < 601; // same rule as _purged_folds, counting days from 1
    this.math(`\\d{${last + 1}} + \\n{63 + 5} = ${last + 69} ${ok ? '<' : '\\ge'} \\k{601}`, ok ? 'Last study day + 63 days ahead + 5 of distance: before the exam' : 'Last study day + 63 days ahead + 5 of distance: inside the exam');
  }

  // ---- step 2: three expanding windows
  makeFolds() {
    const g = this.part('folds');
    this.slabs = this.cells(g, 12); this.y = (f) => 2.2 - f * 2.1;
    this.ftext = [0, 1, 2].map((f) => this.text(g, 'exam ' + (f + 1), -7.45, this.y(f), 0, { size: 0.36, align: 'right' }));
    this.ntext = [0, 1, 2].map((f) => [['study', C.data], ['purge and gap', C.no], ['exam', C.ok]].map(([, c]) => this.text(g, ' ', 0, 0, 0, { size: 0.32, color: '#0B0C0E' })));
    this.lines(g, [-7.2, -3, 0, 7.2, -3, 0]); [1, 600, 800, 1000, 1200].forEach((d) => this.text(g, int(d), X(d), -3.4, 0, { size: 0.28, color: C.dim }));
  }
  setFold(f, fresh) {
    this.fold = f; this.folds = purgedFolds(this.app.study(TITLES[0]).positions, this.look);
    const spans = this.folds.flatMap((o) => [[0, o.train.length], [o.train.length, o.begin], [o.begin, o.end], [o.end, N]]);
    const go = (grow, opt) => this.slabs.to((k, put) => {
      const r = Math.floor(k / 4), j = k % 4, on = r === f, [a, b] = spans[k], w = Math.max(0.001, X(b) - X(a) - 0.03), hue = [DATA, NO, OK, BLOCK][j];
      put(X(a) + (w * grow) / 2, this.y(r), on ? 0.35 : 0, w * grow, j === 3 ? 0.12 : 0.95, j === 3 ? 0.1 : on ? 1 : 0.3, j === 3 ? BLOCK : on ? hue : mix(BLOCK, hue, 0.4));
    }, { owner: this, ...opt });
    if (fresh) go(0.001, { dur: 0 });
    go(1, { dur: fresh ? 0.8 : 0.5, delay: fresh ? 0.5 : 0, stagger: fresh ? (k) => (k % 4) * 0.35 + Math.floor(k / 4) * 0.25 : null });
    this.folds.forEach((o, r) => {
      this.ftext[r].setText('exam ' + (r + 1), r === f ? C.ink : C.faint);
      [[0, o.train.length, `${int(o.train.length)} days`], [o.train.length, o.begin, int(o.begin - o.train.length)], [o.begin, o.end, int(o.end - o.begin)]].forEach(([a, b, s], j) => { this.ntext[r][j].at((X(a) + X(b)) / 2, this.y(r), 0.87); this.ntext[r][j].setText(r === f && (X(b) - X(a) > 0.45 || j !== 1) ? s : ' '); });
    });
    const o = this.folds[f], t = o.train.length;
    this.math(`\\d{${t}} + \\n{${this.look} + 5} = ${t + this.look + 5} < \\k{${o.begin + 1}}`, `Last study day: ${int(t)}. First exam day: ${int(o.begin + 1)}. The ${o.begin - t} days in between are thrown away.`);
    this.tell('folds', this.look === P.horizon ? `Study ${int(t)} days, throw away ${o.begin - t}, take the exam on ${o.end - o.begin}.` : `An answer ${this.look} days away costs ${o.begin - t} days of study. With the bot’s 63 it costs 68.`);
  }

  targets() { return this.app.s === 1 ? [this.slabs] : []; }
  canClick() { return this.app.s === 1; }
  click(hit) { this.setFold(Math.floor(hit.instanceId / 4)); }
  hover(hit) { return `<div class="w">exam ${Math.floor(hit.instanceId / 4) + 1}</div>${['study days', 'thrown away', 'exam days', 'not used yet'][hit.instanceId % 4]}`; }

  // ---- step 3: the exam
  makeExam() {
    const g = this.part('exam');
    this.S = [-7.0, -2.9, 6.2];
    const [x, y, s] = this.S;
    this.outline(g, x, y, x + s, y + s, 0, {}); this.lines(g, [x, y, 0, x + s, y + s, 0], { color: '#5A5D64' });
    this.text(g, 'the three exams', x, y + s + 0.35, 0, { size: 0.34, align: 'left' }); this.text(g, 'false alarms', x + s, y - 0.35, 0, { size: 0.28, color: C.dim, align: 'right' }); const v = this.text(g, 'good days found', x - 0.3, y + s, 0, { size: 0.28, color: C.dim, align: 'right' }); v.rotation.z = Math.PI / 2;
    this.text(g, 'pure guessing', x + s * 0.63, y + s * 0.53, 0, { size: 0.26, color: C.dim }).rotation.z = Math.PI / 4;
    this.roc = [C.ink, '#B9B8B4', '#85868B'].map((c) => this.curve(g, Array.from({ length: 101 }, (_, i) => [x + (i / 100) * s, y, 0.05]), { color: c, width: 2.6 }));
    this.rgrip = this.handle(g, { axis: 'xy', move: (px, py) => { // the nearest point of the curve
      let best = 0, d = Infinity; this.walk.forEach(([fx, fy], i) => { const q = Math.hypot(x + fx * s - px, y + fy * s - py); if (q < d) { d = q; best = i; } });
      this.bar = Math.max(0.02, Math.min(0.98, Math.round((this.walk[best][2] - 0.005) * 100) / 100)); this.barCtl?.set(this.bar); this.setBar();
    } });
    this.text(g, 'average error', 0.7, y + s + 0.35, 0, { size: 0.34, align: 'left' });
    this.lines(g, [0.6, y, 0, 7.3, y, 0]);
    this.pairs = this.cells(g, 6); this.ptexts = Array.from({ length: 6 }, () => this.text(g, ' ', 0, 0, 0.2, { size: 0.25, color: C.dim }));
    [0, 1, 2].forEach((f) => this.text(g, 'exam ' + (f + 1), 1.7 + f * 2.25, y - 0.35, 0, { size: 0.28, color: C.dim }));
    this.text(g, 'model', 5.3, y + s - 0.25, 0, { size: 0.26, color: C.model, align: 'right' }); this.text(g, 'baseline', 7.2, y + s - 0.25, 0, { size: 0.26, color: C.dim, align: 'right' });
  }
  setExam(name, fresh) {
    this.title = name;
    const s = this.app.study(name), [x0, y0, size] = this.S, max = Math.max(...s.folds.flatMap((f) => [f.brier, f.baseline]));
    s.folds.forEach((f, r) => {
      // sweep the threshold from strict to lenient
      const o = f.p.map((p, i) => [p, f.yv[i]]).sort((a, b) => b[0] - a[0]), pos = f.yv.reduce((a, b) => a + b, 0), neg = f.yv.length - pos, pts = [[0, 0]];
      let tp = 0, fp = 0; for (const [, y] of o) { y ? tp++ : fp++; pts.push([fp / neg, tp / pos]); }
      const line = Array.from({ length: 101 }, (_, i) => { const [a, b] = pts[Math.round((i / 100) * (pts.length - 1))]; return [x0 + a * size, y0 + b * size, 0.05]; });
      fresh ? (this.roc[r].set(line), this.roc[r].draw({ dur: 1.2, delay: 0.4 + r * 0.35, owner: this })) : this.roc[r].to(line, { dur: 0.7, owner: this });
    });
    // each point of the first curve remembers the probability it asks for
    const f0 = s.folds[0], o0 = f0.p.map((p, i) => [p, f0.yv[i]]).sort((a, b) => b[0] - a[0]), P0 = f0.yv.reduce((a, b) => a + b, 0), N0 = f0.yv.length - P0; let tp0 = 0, fp0 = 0;
    this.f0 = f0; this.walk = o0.map(([p, y]) => { y ? tp0++ : fp0++; return [fp0 / N0, tp0 / P0, p]; });
    const h = (v) => (v / max) * 4.7, px = (k) => 1.7 + Math.floor(k / 2) * 2.25 + (k % 2 ? 0.45 : -0.45), val = (k) => { const f = s.folds[Math.floor(k / 2)]; return k % 2 ? f.baseline : f.brier; };
    this.pairs.to((k, put) => put(px(k), y0 + h(val(k)) / 2, 0.15, 0.74, h(val(k)), 0.3, k % 2 ? GREY : val(k) <= val(k + 1) ? col(C.model) : NO), { dur: 0.7, owner: this });
    this.ptexts.forEach((t, k) => t.setText(num(val(k), 2)).at(px(k), y0 + h(val(k)) + 0.25, 0.3));
    this.setBar();
  }
  setBar() {
    const s = this.app.study(this.title), f = this.f0, [x, y, size] = this.S, yes = f.p.map((p) => p >= this.bar), pos = f.yv.reduce((a, b) => a + b, 0), neg = f.yv.length - pos, hit = f.yv.filter((v, i) => v && yes[i]).length, alarm = f.yv.filter((v, i) => !v && yes[i]).length;
    this.rgrip.put(x + (alarm / neg) * size, y + (hit / pos) * size, 0.3);
    this.tell('bar', `First exam, ${f.yv.length} days: it finds <span class="ok">${hit} of the ${pos}</span> good days and raises <span class="no">${alarm} false alarms</span>.`);
    this.tell('exam', s.valid ? `<span class="ok">Exam passed.</span> The ranking may use this model.` : `<span class="no">Exam failed</span>${s.folds.some((k) => k.brier > k.baseline) ? ': in at least one exam it did worse than always giving the same answer' : ''}. The ranking uses 0.5, that is, no opinion.`);
    this.math(`\\text{AUC} = ${s.auc >= P.minAuc ? '\\k' : '\\n'}{${tnum(s.auc)}} \\qquad \\text{error: model } \\v{${tnum(s.brier, 3)}} ${s.brier <= s.baseline ? '\\le' : '>'} \\text{ baseline } ${tnum(s.baseline, 3)}`, 'AUC 0.5 is a coin toss, 1 is perfect. The bars on the right show the error of each exam.');
  }
}
