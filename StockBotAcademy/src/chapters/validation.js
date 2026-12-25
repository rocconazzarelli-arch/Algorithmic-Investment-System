import { Chapter, scale, col, mix, BLOCK, GREY, DATA, NO, ASK, OK, INK } from './base.js';
import { C } from '../engine/colors.js';
import { P } from '../model/bot.js';
import { slider, segment, table, num, tnum, pct, int } from '../ui.js';

const N = 1200, W = 14.4, X = (i) => -7.2 + (i / N) * W, TITLES = ['SCR-27', 'SAT-H', 'SCR-35'];

export class Validation extends Chapter {
  build() {
    this.folds = this.app.study(TITLES[0]).folds; this.fold = 0; this.last = 595; this.title = TITLES[0];
    this.makeLeak(); this.makeFolds(); this.makeExam();
    this.steps = [
      {
        body: '<p>To know whether the model works, it has to be tried on days it has never seen. But each <span class="data">training</span> label looks 63 sessions ahead.</p><p>The arcs are those looks ahead. The <span class="no">red</span> ones cross into the <span class="ok">validation</span> period: they already contain prices from the future.</p>',
        controls: () => [slider('Last training day', { min: 480, max: 599, value: this.last, format: (v) => int(v) }, (v) => this.setLeak(v)), this.slot('leak')],
        enter: () => { this.show(['leak']); this.frame({ box: [[-7.6, -3.1, 0], [7.6, 3.7, 0]], az: -14, el: 9, dur: 1.5 }); this.setLeak(this.last, true); },
      },
      {
        title: 'Three windows moving forward',
        body: '<p>Three walk-forward windows train on a growing past and are evaluated on the period that follows. Between the two the bot removes the labels that cross over and adds a gap of 5 sessions.</p><p>With 1,200 complete rows each validation window holds 200 observations. The real size depends on the data.</p>',
        controls: () => [segment('Explore the separation in time', [['0', 'Fold 1'], ['1', 'Fold 2'], ['2', 'Fold 3']], String(this.fold), (v) => this.setFold(+v))],
        enter: () => { this.show(['folds']); this.frame({ box: [[-8, -3, -0.6], [7.6, 3.4, 1.2]], az: -20, el: 17, dur: 1.5 }); this.setFold(this.fold, true); },
      },
      {
        title: 'An exam in three parts',
        body: '<p>It takes 3 valid folds, a mean AUC ≥ <span class="ask">0.52</span> and a Brier score no worse than the baseline; each fold must have AUC ≥ <span class="ask">0.5</span> and Brier ≤ baseline.</p><p>The mean and deviation of the scaler and the baseline probability are estimated on the training data only. This is not a profitability backtest.</p>',
        controls: () => [segment('Simulated stock', TITLES.map((t) => [t, t]), this.title, (v) => this.setExam(v)), this.slot('exam')],
        enter: () => { this.show(['exam']); this.frame({ box: [[-7.8, -3.7, 0], [7.6, 4.2, 0.4]], az: -12, el: 7, dur: 1.5 }); this.setExam(this.title, true); },
      },
    ];
    this.finish(1);
  }

  // ---- step 1: labels that look ahead
  makeLeak() {
    const g = this.part('leak');
    this.bx = (i) => -7.2 + ((i - 420) / 400) * W; // days 420..820
    this.track = this.cells(g, 400); this.arcs = [];
    for (let k = 0; k < 24; k++) this.arcs.push(this.curve(g, Array.from({ length: 25 }, (_, i) => [i, 0, 0]), { color: C.data, width: 1.8 }));
    const x = this.bx(600); this.lines(g, [x, -2.6, 0, x, 3.2, 0], { color: C.ok, width: 2 });
    this.text(g, 'training', this.bx(425), -2.75, 0, { size: 0.36, color: '#6DB6EA', align: 'left' }); this.text(g, 'validation, from day 601', this.bx(606), -2.75, 0, { size: 0.36, color: C.ok, align: 'left' });
  }
  setLeak(last, fresh) {
    this.last = last;
    const w = W / 400, bad = Math.max(0, last - (599 - P.horizon)), gap = Math.max(0, last - (599 - P.horizon - P.gap)) - bad;
    this.track.to((k, put) => { const i = 420 + k, val = i >= 600, t = i <= last, leak = t && i + P.horizon >= 600; put(this.bx(i + 0.5), -1.9, 0, w, val || t ? 0.75 : 0.3, 0.3, val ? OK : leak ? NO : t ? DATA : BLOCK); }, { dur: fresh ? 0.7 : 0, stagger: fresh ? (k) => k * 0.002 : null, owner: this });
    this.arcs.forEach((c, k) => {
      const i = last - k * 5, a = this.bx(i + 0.5), b = this.bx(i + P.horizon + 0.5), hot = i + P.horizon >= 600;
      c.set(Array.from({ length: 25 }, (_, j) => { const t = j / 24; return [a + (b - a) * t, -1.45 + 4 * t * (1 - t) * (3.1 - k * 0.03), 0.05]; })); c.material.color.set(hot ? C.no : '#2F6F9C');
      if (fresh) c.draw({ dur: 0.8, delay: 0.7 + (23 - k) * 0.05, owner: this });
    });
    this.tell('leak', bad ? `<span class="no">${bad} training labels</span> contain prices from the validation period. The model would be copying.` : gap ? 'No label crosses over, but the gap of 5 sessions is still missing.' : '<span class="ok">Complete separation.</span> This is where the bot cuts the training data.');
    const ok = last + 1 + 68 < 601; // same rule as _purged_folds, counting days from 1
    this.math(`\\d{${last + 1}} + \\n{63 + 5} = ${last + 69} ${ok ? '<' : '\\ge'} \\k{601}`, ok ? 'The rule is respected' : 'A training target can contain future prices from the validation period');
  }

  // ---- step 2: three expanding windows
  makeFolds() {
    const g = this.part('folds');
    this.slabs = this.cells(g, 12); this.y = (f) => 2.2 - f * 2.1;
    this.ftext = [0, 1, 2].map((f) => this.text(g, 'fold ' + (f + 1), -7.45, this.y(f), 0, { size: 0.36, align: 'right' }));
    this.ntext = [0, 1, 2].map((f) => [['training', C.data], ['purge and gap', C.no], ['validation', C.ok]].map(([, c]) => this.text(g, ' ', 0, 0, 0, { size: 0.32, color: '#0B0C0E' })));
    this.lines(g, [-7.2, -3, 0, 7.2, -3, 0]); [1, 600, 800, 1000, 1200].forEach((d) => this.text(g, int(d), X(d), -3.4, 0, { size: 0.28, color: C.dim }));
  }
  setFold(f, fresh) {
    this.fold = f;
    const spans = this.folds.flatMap((o) => [[0, o.train.length], [o.train.length, o.begin], [o.begin, o.end], [o.end, N]]);
    const go = (grow, opt) => this.slabs.to((k, put) => {
      const r = Math.floor(k / 4), j = k % 4, on = r === f, [a, b] = spans[k], w = Math.max(0.001, X(b) - X(a) - 0.03), hue = [DATA, NO, OK, BLOCK][j];
      put(X(a) + (w * grow) / 2, this.y(r), on ? 0.35 : 0, w * grow, j === 3 ? 0.12 : 0.95, j === 3 ? 0.1 : on ? 1 : 0.3, j === 3 ? BLOCK : on ? hue : mix(BLOCK, hue, 0.4));
    }, { owner: this, ...opt });
    if (fresh) go(0.001, { dur: 0 });
    go(1, { dur: fresh ? 0.8 : 0.5, delay: fresh ? 0.5 : 0, stagger: fresh ? (k) => (k % 4) * 0.35 + Math.floor(k / 4) * 0.25 : null });
    this.folds.forEach((o, r) => {
      this.ftext[r].setText('fold ' + (r + 1), r === f ? C.ink : C.faint);
      [[0, o.train.length, `${int(o.train.length)} days`], [o.train.length, o.begin, int(o.begin - o.train.length)], [o.begin, o.end, int(o.end - o.begin)]].forEach(([a, b, s], j) => { this.ntext[r][j].at((X(a) + X(b)) / 2, this.y(r), 0.87); this.ntext[r][j].setText(r === f ? s : ' '); });
    });
    const o = this.folds[f], t = o.train.length;
    this.math(`\\d{${t}} + \\n{63 + 5} = ${t + 68} < \\k{${o.begin + 1}}`, `Last training day: ${int(t)}. First validation day: ${int(o.begin + 1)}. The ${o.begin - t} days in between are not used.`);
  }

  // ---- step 3: the exam
  makeExam() {
    const g = this.part('exam');
    this.S = [-7.0, -2.9, 6.2];
    const [x, y, s] = this.S;
    this.outline(g, x, y, x + s, y + s, 0, {}); this.lines(g, [x, y, 0, x + s, y + s, 0], { color: '#5A5D64' });
    this.text(g, 'ROC curves of the three folds', x, y + s + 0.35, 0, { size: 0.34, align: 'left' }); this.text(g, 'false alarms', x + s, y - 0.35, 0, { size: 0.28, color: C.dim, align: 'right' }); const v = this.text(g, 'cases found', x - 0.3, y + s, 0, { size: 0.28, color: C.dim, align: 'right' }); v.rotation.z = Math.PI / 2;
    this.text(g, 'pure guessing', x + s * 0.63, y + s * 0.53, 0, { size: 0.26, color: C.dim }).rotation.z = Math.PI / 4;
    this.roc = [C.ink, '#B9B8B4', '#85868B'].map((c) => this.curve(g, Array.from({ length: 101 }, (_, i) => [x + (i / 100) * s, y, 0.05]), { color: c, width: 2.6 }));
    this.text(g, 'Brier score', 0.7, y + s + 0.35, 0, { size: 0.34, align: 'left' });
    this.lines(g, [0.6, y, 0, 7.3, y, 0]);
    this.pairs = this.cells(g, 6); this.ptexts = Array.from({ length: 6 }, () => this.text(g, ' ', 0, 0, 0.2, { size: 0.25, color: C.dim }));
    [0, 1, 2].forEach((f) => this.text(g, 'fold ' + (f + 1), 1.7 + f * 2.25, y - 0.35, 0, { size: 0.28, color: C.dim }));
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
    const h = (v) => (v / max) * 4.7, px = (k) => 1.7 + Math.floor(k / 2) * 2.25 + (k % 2 ? 0.45 : -0.45), val = (k) => { const f = s.folds[Math.floor(k / 2)]; return k % 2 ? f.baseline : f.brier; };
    this.pairs.to((k, put) => put(px(k), y0 + h(val(k)) / 2, 0.15, 0.74, h(val(k)), 0.3, k % 2 ? GREY : val(k) <= val(k + 1) ? col(C.model) : NO), { dur: 0.7, owner: this });
    this.ptexts.forEach((t, k) => t.setText(num(val(k), 2)).at(px(k), y0 + h(val(k)) + 0.25, 0.3));
    const each = s.folds.every((f) => f.auc >= 0.5), brier = s.folds.every((f) => f.brier <= f.baseline);
    this.tell('exam', table([['mean AUC ≥ 0.52', num(s.auc), s.auc >= P.minAuc], ['each AUC ≥ 0.5', s.folds.map((f) => num(f.auc)).join(' · '), each], ['each Brier ≤ baseline', `${s.folds.filter((f) => f.brier <= f.baseline).length} of 3`, brier], ['the ranking will use', s.valid ? `probability ${num(s.probability)}` : '0.5, meaning no opinion', s.valid]]));
    this.math(`\\text{Brier} = \\frac{1}{n}\\sum_i (\\v{p_i} - y_i)^2 = \\v{${tnum(s.brier, 3)}} ${s.brier <= s.baseline ? '\\le' : '>'} ${tnum(s.baseline, 3)}`, s.valid ? 'Exam passed, on invented prices that are more regular than real ones' : 'Exam failed: the model has no say');
  }
}
