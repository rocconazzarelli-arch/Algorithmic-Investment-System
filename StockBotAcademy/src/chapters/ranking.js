import { Chapter, col, mix, BLOCK, GREY, DATA, ASK, INK, MODEL } from './base.js';
import { unitSphere } from '../engine/actors.js';
import { C } from '../engine/colors.js';
import { WEIGHTS, percentile } from '../model/bot.js';
import { slider, segment, button, row, mixer, fold, num, tnum, pct, sign, ordinal } from '../ui.js';

const PARTS = [['3 months', '#8CC7EE'], ['6 months', C.data], ['12 months − 1', '#2A6E9F'], ['return / volatility', C.ink], ['drawdown', '#97979A'], ['model', C.model]];
const fmt = (j, v) => (j === 3 ? num(v, 2) : j === 5 ? pct(v) : sign(v, pct, 1));

export class Ranking extends Chapter {
  build() {
    this.all = this.market.ranking; this.hero = this.all[0]; this.out = new Set(); this.trust = true; this.ml = null; this.dimn = 1; this.over = null; this.mix = WEIGHTS.slice(); this.rival = this.all[1];
    this.makeDots(); this.makeBars();
    const h = this.hero.symbol, place = (list, v) => list.filter((x) => x <= v).length, six = this.all.map((c) => c.raw[1]), now = place(six, this.hero.raw[1]), jump = this.all.length - now;
    this.steps = [
      {
        body: `<p>The bot does not compare the gains. It compares the <b>places in the queue</b>.</p><p>Top line: the real gains. Bottom line: the places. ${h} is in <span class="ask">gold</span>.</p>`,
        more: '<p>The place written as a share is called a [[percentile]]. Only the order counts, not the distance: one exceptional value does not flatten all the others. “12 months − 1” is the gain over twelve months without the last one.</p>',
        guess: {
          ask: `${h} gained ${sign(this.hero.raw[1])} in six months. Imagine it had gained +1,000%. What happens to its place?`, options: ['It gets eight times better', jump === 1 ? 'It gains one place' : `It gains ${jump} places`, 'It gets worse'], right: 1,
          why: 'It overtakes the one stock ahead, and that is all. A huge number does not squash the others.',
          before: () => { this.dimn = 1; this.over = null; this.view1(); this.dropDots(0.7); this.math(''); },
          after: () => { this.view1(); this.over = 10; this.valueCtl?.set(10); this.dropDots(0.5); },
        },
        controls: () => {
          const box = this.valueBox = Object.assign(document.createElement('div'), { className: 'ctl' }); box.replaceChildren(this.valueSlider());
          return [box, this.slot('place'), segment('What to compare', PARTS.map((p, i) => [String(i), p[0]]), String(this.dimn), (v) => { this.dimn = +v; this.over = null; box.replaceChildren(this.valueSlider()); this.dropDots(); })];
        },
        enter: () => { this.view1(); this.dropDots(0.7); },
      },
      {
        title: 'Six places, one score',
        body: `<p>Each column is a stock. Its score adds up six places in the queue, each with its own [[weight]].</p><p>Now you decide what matters. <b>Drag the cuts</b> and try to put <span class="ask">${this.rival.symbol}</span> first.</p>`,
        more: '<p>The bot’s recipe: <span class="data">momentum</span> 70% in total, volatility-adjusted return 15%, drawdown 5% and the validated <span class="model">model</span> 10%. A score is not a probability.</p>',
        controls: () => [this.mixCtl = mixer('Your recipe', PARTS.map(([name, color], i) => ({ name, color, value: this.mix[i] })), (v) => { this.mix = v; this.setBars(0.25); }), this.slot('hero'),
          row(button('The bot’s recipe', () => { this.mix = WEIGHTS.slice(); this.mixCtl.set(this.mix); this.setBars(0.5); }), button('Only calm gains', () => { this.mix = [0, 0, 0, 1, 0, 0]; this.mixCtl.set(this.mix); this.setBars(0.5); })),
          fold(`Change what the model says about ${h}`, this.mlCtl = slider(`Place of ${h} for the model`, { min: 0, max: 1, step: 0.01, value: this.ml ?? this.hero.q[5], mark: this.hero.q[5], home: 'real', format: (v) => pct(v) }, (v) => { this.ml = v; this.setBars(0.3); }))],
        enter: () => { this.out.clear(); this.trust = true; this.show(['bars']); this.view(); this.setBars(0.9, true); },
      },
      {
        title: 'It also depends on the rivals',
        body: '<p>A place in a queue depends on who else is queuing.</p>',
        more: '<p>Each feature is a rank within the eligible set. If the model does not pass validation, its probability becomes 0.5 before the percentiles are computed. It cannot rescue a stock excluded by the filters.</p>',
        guess: {
          ask: `We take ${h} away. No price moves. Do the scores of the others change?`, options: ['No, their prices are the same', 'Yes, all of them can change'], right: 1,
          why: 'Everybody behind it moves up a place, so the scores change even though nothing happened to those stocks.',
          before: () => { this.fresh3(); this.setBars(0.9); this.math(''); },
          after: () => { this.fresh3(); this.setBars(0); this.after(0.7, () => { this.out.add(this.hero); this.setBars(0.9); }); },
        },
        controls: () => [
          row(button('Remove the first', () => { if (this.out.size < this.all.length - 3) { this.out.add(this.list[0].c); this.setBars(0.7); } }, true), button('Put them all back', () => { this.out.clear(); this.setBars(0.7); })), this.slot('rivals'),
          segment('The model', [['1', 'Passed its exam'], ['0', 'Failed it']], this.trust ? '1' : '0', (v) => { this.trust = v === '1'; this.setBars(0.7); })],
        enter: () => { this.ml = null; this.mix = WEIGHTS.slice(); this.show(['bars']); this.view(-9); this.setBars(0.9); },
      },
    ];
    this.finish(1);
  }
  view1() { this.show(['dots']); this.frame({ box: [[-7.8, -3.7, -0.6], [7.8, 3.9, 0.6]], az: -12, el: 8, dur: 1.5 }); }
  fresh3() { this.ml = null; this.trust = true; this.mix = WEIGHTS.slice(); this.out.clear(); this.show(['bars']); this.view(-9); }

  // The real value of the gold stock, on the scale of the chosen feature.
  span() { const raw = this.all.map((c) => c.raw[this.dimn]); return [Math.min(...raw), this.dimn < 3 ? 10 : this.dimn === 4 ? 0 : this.dimn === 5 ? 1 : Math.max(...raw)]; }
  valueSlider() {
    const [lo, hi] = this.span(), j = this.dimn, real = this.hero.raw[j], bend = j < 3 ? 3 : 1, to = (v) => ((v - lo) / (hi - lo)) ** (1 / bend), from = (k) => (k >= 1 ? hi : lo + (hi - lo) * k ** bend);
    const w = slider(`Real value of ${this.hero.symbol}`, { min: 0, max: 1, step: 0.005, value: to(this.over ?? real), mark: to(real), home: 'real', format: (k) => fmt(j, Math.abs(k - to(real)) < 0.0025 ? real : from(k)) }, (k) => { this.over = Math.abs(k - to(real)) < 0.0025 ? null : from(k); this.setDots(); });
    w.querySelector('.home')?.replaceChildren('real: ' + fmt(j, real));
    this.valueCtl = { set: (v) => w.set(to(v)) };
    return w;
  }

  view(az = -18) { this.frame({ box: [[-8.2, -4.3, 0], [8.2, 4.9, 0.6]], az, el: 10, dur: 1.5 }); }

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
    // while it is being dragged the ruler stays still
    this.vgrip = this.handle(g, { axis: 'x', start: () => { this.ruler = this.scale; }, end: () => { this.ruler = null; this.setDots(); }, move: (x) => { const [lo, hi] = this.ruler; this.over = lo + ((Math.max(-7, Math.min(7, x)) + 7) / 14) * (hi - lo); this.valueCtl?.set(this.over); this.setDots(); } });
  }
  // Where everybody is, on the line of the values and on the line of the places.
  spots() {
    const j = this.dimn, h = this.all.indexOf(this.hero), raw = this.all.map((c, i) => (i === h && this.over !== null ? this.over : c.raw[j])), q = percentile(raw);
    const [lo, hi] = this.scale = this.ruler || [Math.min(...raw), Math.max(...raw)], x = (v) => -7 + ((v - lo) / (hi - lo || 1)) * 14;
    this.title.setText(PARTS[j][0] + ', real value'); this.ends[0].setText(fmt(j, lo)); this.ends[1].setText(fmt(j, hi));
    this.tag.at(x(raw[h]), Math.abs(x(raw[h])) > 5.6 ? 2.95 : 2.5, 0); this.vgrip.put(x(raw[h]), 1.9, 0.2);
    const n = raw.length, r = Math.round(q[h] * n), at = q[h] * n, before = this.hero.q[j] * n;
    this.tell('place', this.over === null ? `Drag the <span class="ask">gold point</span>, or use the slider.` : Math.abs(at - before) < 0.01 ? 'The value moved, the place did not: nobody was overtaken.' : `Place ${num(at, at === r ? 0 : 1)} of ${n}. With its real value it was ${num(before, before % 1 ? 1 : 0)}.`);
    this.math(`\\frac{\\text{place in the queue}}{\\text{stocks}} = \\frac{${tnum(at, at === r ? 0 : 1)}}{${n}} = \\q{${tnum(q[h])}}`, j === 5 ? `Only ${this.all.filter((c) => c.prediction.valid).length} stocks out of ${n} have a model that passed its exam: the others are all worth 0.5 and share the same place` : `${this.hero.symbol}: ${fmt(j, raw[h])}. Place ${n} is the best.`);
    return { j, h, raw, q, X: raw.map(x), Q: Array.from(q, (v) => -7 + v * 14) };
  }
  ball(s, y, at) { return (i, p) => { const r = i === s.h ? 0.2 : 0.13; p(at[i], y, 0, r, r, r, i === s.h ? ASK : s.j === 5 ? MODEL : s.j > 2 ? INK : DATA); }; }
  tie(c, a, b) { c.set(Array.from({ length: 13 }, (_, k) => { const t = k / 12, e = t * t * (3 - 2 * t); return [a + (b - a) * e, 1.9 - 4.1 * t, -0.05]; })); }
  setDots() {
    this.stage.clock.cancelOwner(this);
    const s = this.spots();
    this.top.to(this.ball(s, 1.9, s.X), { dur: 0 }); this.dots.to(this.ball(s, -2.2, s.Q), { dur: 0.25, owner: this });
    this.ties.forEach((c, i) => { this.tie(c, s.X[i], s.Q[i]); c.cut(1); });
  }
  dropDots(delay = 0.1) {
    const s = this.spots();
    this.top.to(this.ball(s, 1.9, s.X), { dur: 0.6, owner: this });
    this.dots.to(this.ball(s, 1.9, s.X), { dur: 0.6, owner: this, done: () => this.dots.to(this.ball(s, -2.2, s.Q), { dur: 1.1, delay, stagger: (i) => s.q[i] * 0.8, owner: this }) });
    this.ties.forEach((c, i) => { this.tie(c, s.X[i], s.Q[i]); c.cut(0); this.play({ dur: 1.1, delay: 0.6 + delay + s.q[i] * 0.8, run: (k) => c.cut(k) }); });
  }

  // ---- step 2 and 3: stacked scores
  makeBars() {
    const g = this.part('bars'), n = this.all.length;
    this.lines(g, [-7.9, -3, 0, 7.9, -3, 0]);
    this.stack = this.cells(g, n * 6);
    this.tags = this.all.map((c) => { const t = this.text(g, c.symbol, 0, -3.2, 0, { size: 0.27, align: 'right', color: c === this.hero ? C.ask : C.ink }); t.rotation.z = 1.05; return t; });
    this.marks = this.all.map(() => this.text(g, ' ', 0, 0, 0.3, { size: 0.24, color: C.dim }));
    let x = -7.7, y = 4.75;
    this.keys = PARTS.map(([s, c], i) => { if (i === 3) { x = -7.7; y = 4.25; } const t = this.text(g, `${s} ${pct(WEIGHTS[i])}`, x, y, 0, { size: 0.29, align: 'left', color: c === '#2A6E9F' ? '#4A93C6' : c }); x += t.width + 0.4; return t; });
  }
  setBars(dur, rise) {
    const W = this.mix, live = this.all.filter((c) => !this.out.has(c)), raw = live.map((c) => c.raw.map((v, j) => (j === 5 && !this.trust ? 0.5 : v))), qs = WEIGHTS.map((_, j) => percentile(raw.map((r) => r[j])));
    const list = live.map((c, i) => { const q = qs.map((k) => k[i]); if (c === this.hero && this.ml !== null) q[5] = this.ml; return { c, q, score: 100 * W.reduce((s, w, j) => s + w * q[j], 0) }; }).sort((a, b) => b.score - a.score);
    this.list = list; this.keys.forEach((t, j) => t.setText(`${PARTS[j][0]} ${pct(W[j])}`));
    const place = new Map(list.map((o, i) => [o.c, i])), n = this.all.length, X = (i) => -7.55 + i * 0.63, K = 0.066;
    if (rise) this.stack.to((k, put) => { const i = place.get(this.all[Math.floor(k / 6)]) ?? 0; put(X(i), -3, 0.2, 0.44, 0.001, 0.4, BLOCK); }, { dur: 0 });
    this.stack.to((k, put) => {
      const c = this.all[Math.floor(k / 6)], j = k % 6, i = place.get(c);
      if (i === undefined) return put(8.5, 6, -3, 0.001, 0.001, 0.001, BLOCK);
      let y = -3; for (let a = 0; a < j; a++) y += W[a] * list[i].q[a] * 100 * K;
      const h = Math.max(0.001, W[j] * list[i].q[j] * 100 * K);
      put(X(i), y + h / 2, 0.2, 0.44, Math.max(0.001, h - 0.025), 0.4, col(PARTS[j][1]));
    }, { dur, stagger: rise ? (k) => (k % 6) * 0.22 + (place.get(this.all[Math.floor(k / 6)]) ?? 0) * 0.02 : null, owner: this });
    this.all.forEach((c, i) => { const p = place.get(c); this.tags[i].visible = this.marks[i].visible = p !== undefined; if (p === undefined) return; const want = this.app.s === 1 && c === this.rival; this.tags[i].setText(c.symbol, c === this.hero || want ? C.ask : C.ink).at(X(p) + 0.1, -3.2, 0); this.marks[i].setText(num(list[p].score, 0), c === this.hero ? C.ask : C.dim).at(X(p), -3 + list[p].score * 100 * K / 100 + 0.24, 0.4); });
    const h = list[place.get(this.hero)];
    if (this.app.s === 2) {
      const now = list[0], before = now.c.score;
      this.tell('rivals', this.out.size || !this.trust ? `${now.c.symbol} leads with ${num(now.score, 1)} points. With every rival in, it had ${num(before, 1)}.` : 'Click a column to take that stock away.');
      return this.math(this.lesson.tex, `${list.length} stocks compete${this.trust ? '' : '. Without a good model everybody gets the same 0.5'}`);
    }
    if (h) {
      const v = place.get(this.rival) + 1;
      this.tell('hero', v === 1 ? `<span class="ok">${this.rival.symbol} is first.</span> No price has changed: only your idea of what matters.` : `${this.rival.symbol} is ${ordinal(v)}, ${list[0].c.symbol} leads. Hint: where does ${this.rival.symbol} have the tallest pieces?`);
      this.math(`\\text{score} = 100\\,\\big(${W.map((w, j) => `${tnum(w)}\\cdot${['\\d', '\\d', '\\d', '', '', '\\v'][j]}{${tnum(h.q[j])}}`).join(' + ')}\\big) = \\q{${tnum(h.score, 1)}}`, `The score of ${this.hero.symbol}: each weight times its place. It is not a probability.`);
    }
  }

  targets() { return this.app.s === 0 ? [this.top, this.dots] : this.app.s === 3 ? [] : [this.stack]; }
  canClick(hit) { return this.app.s === 2 && hit.object === this.stack && !this.app.asking && this.out.size < this.all.length - 3; }
  click(hit) { this.out.add(this.all[Math.floor(hit.instanceId / 6)]); this.setBars(0.7); }
  hover(hit) {
    if (hit.object !== this.stack) { const c = this.all[hit.instanceId]; return `<div class="w">${c.symbol}</div>${PARTS[this.dimn][0]}: ${fmt(this.dimn, c === this.hero && this.over !== null ? this.over : c.raw[this.dimn])}`; }
    const c = this.all[Math.floor(hit.instanceId / 6)], j = hit.instanceId % 6;
    return `<div class="w">${c.symbol}</div>${PARTS[j][0]}: ${fmt(j, c.raw[j])}<br>${pct(this.mix[j])} of the score${j === 5 && !c.prediction.valid ? '<br>model not validated: counts as 0.5' : ''}`;
  }
}
