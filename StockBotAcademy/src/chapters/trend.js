import { Chapter, scale, range, mix, col, BLOCK, GREY, DATA, NO, INK } from './base.js';
import { Band, Arrow3, THREE } from '../engine/actors.js';
import { C } from '../engine/colors.js';
import { P, sma, trendAt, returnsOf, rollingMax } from '../model/bot.js';
import { slider, segment, table, fold, num, tnum, pct, tpct, sign } from '../ui.js';

const near = (v, a, b) => Math.max(a, Math.min(b, v));

const VIS = 300, NAME = 'SAT-E', YEAR = Math.sqrt(252);

export class Trend extends Chapter {
  build() {
    this.base = this.market.frames.get(NAME).close; this.N = this.base.length; this.i0 = this.N - VIS;
    this.slope = 0; this.n = 50; this.noise = 1; this.spike = 0; this.sn = 50; this.back = 126;
    this.makeWindow(); this.makeSpike(); this.makeCross(); this.makeMomentum(); this.makeRisk();
    const slopeCtl = () => this.slopeCtl = slider('Wind behind the price', { min: -0.9, max: 0.9, step: 0.02, value: this.slope, mark: 0, home: 'start', format: (v) => sign(v) }, (v) => { this.slope = v; this.app.s === 3 ? this.setMomentum() : this.setCross(); });
    // Which check gives way first when the wind turns? Worked out, not assumed.
    const names = { price: 'The price above the slow average', cross: 'The fast average above the slow one', m12: 'The twelve-month gain' }, keep = this.slope;
    let first = 'm12';
    for (this.slope = 0; this.slope > -0.9; this.slope -= 0.02) { const p = this.tilted(), t = trendAt(p, sma(p, 50), sma(p, 200)); if (!t.ok) { first = Object.keys(names).find((k) => !t[k]) || first; this.breaks = this.slope; break; } }
    this.slope = keep;
    this.steps = [
      {
        body: '<p>Prices jump up and down every day. To see where they are going, take the [[average]] of the last days. Then move on by one day and do it again.</p><p>Drag the <span class="ask">gold point</span> along the days.</p>',
        more: '<p>The day that is still open can change, so only <b>completed [[session|sessions]]</b> are used. The <span class="no">red</span> one, today’s, waits.</p>',
        controls: () => [segment('Days in the average', [['10', '10'], ['50', '50'], ['200', '200']], String(this.n), (v) => { this.n = +v; this.setWindow(this.t, 0.5); }), this.dayCtl = slider('Day', { min: 0, max: VIS - 1, value: this.t ?? VIS - 1, format: (v) => (v === VIS - 1 ? 'last completed' : `${VIS - 1 - v} days ago`) }, (v) => this.setWindow(v)), this.slot('window')],
        enter: () => {
          this.show(['window']); this.view();
          this.play({ dur: 4.2, delay: 0.7, run: (k) => { const t = Math.round(60 + k * (VIS - 61)); this.dayCtl?.set(t); this.setWindow(t); } });
          this.loop(2.6, (k) => { const y = this.sw.Y(this.base[this.N - 1] * (1 + 0.035 * Math.sin(k * 6.283) + 0.012 * Math.sin(k * 18.85))); this.open.set([[7.35, this.sw.Y(this.base[this.N - 1]), 0], [7.35, y, 0]]); this.openDot.position.set(7.35, y, 0); });
        },
      },
      {
        title: 'One crazy day',
        body: '<p>Here is why the bot trusts an average more than a single price.</p>',
        guess: {
          ask: 'For one day the price doubles, by mistake. How far does the 50-day average move?', options: ['It doubles too', `About ${Math.round(this.bump * 100)}%`, 'It does not move'], right: 1,
          why: 'One day counts for one fiftieth. The average hears the noise, but it does not panic.',
          before: () => { this.show(['spike']); this.view(); this.spike = 0; this.setSpike(); this.math(''); },
          after: () => { this.show(['spike']); this.view(); this.play({ dur: 1.6, delay: 0.3, run: (k) => { this.spikeCtl?.set(k); this.spike = k; this.setSpike(); } }); },
        },
        controls: () => [this.spikeCtl = slider('Error on that day', { min: -0.9, max: 1, step: 0.05, value: this.spike, format: (v) => sign(v) }, (v) => { this.spike = v; this.setSpike(); }), segment('Days in the average', [['10', '10'], ['50', '50']], String(this.sn), (v) => { this.sn = +v; this.setSpike(); }), this.slot('spike')],
        enter: () => { this.show(['spike']); this.view(); this.setSpike(); },
      },
      {
        title: 'One slow, one fast',
        body: '<p>The bot compares two averages: a fast one, over 50 days, and a <span class="model">slow one</span>, over 200. Four checks must all be true.</p>',
        more: '<p>The slow average reacts less to noise; the fast one moves first. Neither of them knows the future.</p><p>The bot requires the price above SMA200, SMA50 above SMA200, and positive [[momentum]] over six months and over twelve months without the last one. SMA means simple [[moving average]].</p>',
        guess: {
          ask: 'The wind turns and the price starts to fall. Which check gives way first?', options: Object.values(names), right: Object.keys(names).indexOf(first),
          why: `${names[first]} is the thinnest: it breaks at ${sign(this.breaks)} a year. Pull further and the others follow, one by one.`,
          before: () => { this.show(['cross']); this.view(); this.slope = 0; this.setCross(); this.math(''); },
          after: () => { this.show(['cross']); this.view(); this.play({ dur: 4.5, delay: 0.4, run: (k) => { this.slope = Math.round(-15 * k) / 50; this.slopeCtl?.set(this.slope); this.setCross(); } }); },
        },
        controls: () => [slopeCtl(), this.slot('checks')],
        enter: () => { this.show(['cross']); this.view(); this.setCross(); [this.price, this.slow, this.fast].forEach((c, i) => c.draw({ dur: 1.6, delay: 0.3 + i * 0.5, owner: this })); },
      },
      {
        title: 'Momentum: how far it came',
        body: '<p>From 100 to 120 is a [[momentum]] of +20%. That is all it is: where the price is, compared with where it was.</p><p>Drag the <span class="ask">start of the arrow</span>. The answer depends on how far back you look.</p>',
        more: '<p>The bot looks at six months, and at twelve months <b>without the last one</b>, the grey area: the latest days are often a rebound, not a direction.</p>',
        controls: () => [this.backCtl = slider('Look back', { min: 5, max: 280, value: this.back, mark: 126, format: (v) => v + ' days' }, (v) => { this.back = v; this.setMomentum(); }), this.slot('momentum'), fold('Change the wind', slopeCtl())],
        enter: () => { this.slope = 0; this.slopeCtl?.set(0); this.show(['momentum']); this.view(); this.setMomentum(1); },
      },
      {
        title: 'Rising, but too wild',
        body: '<p>A price can rise and still be a roller coaster. Make it swing more, until the bot refuses it.</p><p>The <span class="no">red area</span> is how far the price is below its last top.</p>',
        more: '<p>The filters: yearly [[volatility]] ≤ 65%, [[drawdown]] from the 252-session high ≥ −45%, and enough money traded each day. The bars below are the [[return]] of each day.</p>',
        controls: () => [slider('Size of the swings', { min: 0.5, max: 4, step: 0.05, value: this.noise, mark: 1, home: 'start', format: (v) => '×' + num(v, 2) }, (v) => { this.noise = v; this.setRisk(); }), this.slot('risk')],
        enter: () => { this.show(['risk']); this.view(); this.setRisk(0.8); },
      },
    ];
    this.finish(2);
  }

  view() { this.frame({ box: [[-8, -4.3, -0.5], [8, 4.4, 0.6]], az: -13, el: 7, dur: 1.4 }); }
  axis(g, y = -3.6) { this.lines(g, [-7.2, y, 0, 7.4, y, 0]); }
  // The same prices with a different slope, turning around the first visible day.
  tilted() { return Float64Array.from(this.base, (v, i) => v * Math.exp((this.slope * (i - this.i0)) / 252)); }
  key(g, items, y = 4.15) { let x = -7.1; for (const [s, c] of items) { const t = this.text(g, s, x, y, 0, { size: 0.34, align: 'left', color: c }); x += t.width + 0.45; } }

  // ---- step 1: a window that slides
  makeWindow() {
    const g = this.part('window'), vis = this.base.slice(this.i0), [lo, hi] = range(vis);
    this.sw = scale(-7, -2.4, 13.9, 6, VIS, lo, hi);
    this.axis(g);
    this.bars = this.cells(g, 200, { opacity: 0.55 });
    this.curve(g, this.sw.line(vis), { color: C.data, width: 2.4 });
    this.avgs = { 50: sma(this.base, 50), 200: sma(this.base, 200) };
    this.trail = this.curve(g, this.sw.line(vis), { color: C.model, width: 3 });
    this.level = this.curve(g, [[0, 0, 0.02], [1, 0, 0.02]], { color: C.ink, width: 1.5 });
    this.head = this.handle(g, { axis: 'x', move: (x) => { const t = Math.round(near((x + 7) / 13.9, 0, 1) * (VIS - 1)); this.stage.clock.cancelOwner(this); this.dayCtl?.set(t); this.setWindow(t); } });
    this.open = this.curve(g, [[7.35, 0, 0], [7.35, 1, 0]], { color: C.no, width: 3 }); this.openDot = this.dot(g, C.no, 0.09);
    this.text(g, 'today, open', 7.75, -3.95, 0, { size: 0.26, color: C.no, align: 'right' });
    this.key(g, [['price of ' + NAME, C.data], ['moving average', C.model]]);
    this.t = VIS - 1;
  }
  setWindow(t, dur = 0) {
    this.t = t;
    const { sw, n } = this, end = this.i0 + t, avg = this.avgs[n] ??= sma(this.base, n), y = sw.Y(avg[end]), w = 13.9 / (VIS - 1);
    this.bars.to((k, put) => {
      const i = end - k, x = sw.X(i - this.i0), top = sw.Y(this.base[i]), on = k < n && i >= this.i0;
      put(on ? x : sw.X(Math.max(0, t - n + 1)), on ? (top - 3.6) / 2 : -3.6, 0, on ? w * 0.72 : 0.001, on ? top + 3.6 : 0.001, 0.25, mix(BLOCK, DATA, 0.45));
    }, { dur, owner: this });
    const pts = []; for (let i = 0; i < VIS; i++) pts.push([sw.X(Math.min(i, t)), sw.Y(avg[this.i0 + Math.min(i, t)]), 0.05]);
    dur ? this.trail.to(pts, { dur, owner: this }) : this.trail.set(pts);
    const line = [[sw.X(Math.max(0, t - n + 1)), y, 0.14], [sw.X(t), y, 0.14]];
    this.level.to(line, { dur, owner: this }); this.head.put(sw.X(t), y, 0.2);
    this.tell('window', { 10: 'Ten days: the line hugs the price and follows every whim.', 50: 'Fifty days: the small jumps disappear.', 200: 'Two hundred days: very calm, but it notices changes late.' }[n]);
    this.math(`\\v{\\text{SMA}_{${n}}} = \\frac{\\d{${tnum(this.base[end], 1)}} + \\d{${tnum(this.base[end - 1], 1)}} + \\cdots + \\d{${tnum(this.base[end - n + 1], 1)}}}{${n}} = \\v{${tnum(avg[end], 1)}}`, `The white line is the mean of the ${n} prices in the window`);
  }

  // ---- step 2: one wrong price
  makeSpike() {
    const g = this.part('spike'), n = 120, i0 = this.sp0 = this.N - n, at = this.spAt = this.N - 16, top = this.base[at] * 2.05;
    this.bump = this.base[at] / 50 / sma(this.base, 50)[this.N - 1];
    this.ss = scale(-7, -3.1, 14.2, 6.9, n, Math.min(...this.base.slice(i0)) * 0.4, top);
    this.axis(g);
    const flat = Array.from({ length: n }, (_, i) => [this.ss.X(i), 0, 0]);
    this.sline = this.curve(g, flat, { color: C.data, width: 2.2 }); this.sold = this.curve(g, flat, { color: '#4E4168', width: 1.6 }); this.savg = this.curve(g, flat, { color: C.model, width: 3 });
    this.sgrip = this.handle(g, { axis: 'y', move: (_, y) => { const v = this.ss.lo + ((y + 3.1) / 6.9) * (this.ss.hi - this.ss.lo); this.stage.clock.cancelOwner(this); this.spike = near(Math.round((v / this.base[at] - 1) * 20) / 20, -0.9, 1); this.spikeCtl?.set(this.spike); this.setSpike(); } });
    this.stag = this.text(g, 'one day', 0, 0, 0.1, { size: 0.3, color: C.ask });
    this.key(g, [['price', C.data], ['moving average', C.model]]);
  }
  setSpike() {
    const { ss, spAt, sp0, sn } = this, p = this.base.slice(), a0 = sma(p, sn); p[spAt] *= 1 + this.spike;
    const a = sma(p, sn), e = this.N - 1, d = a[e] / a0[e] - 1;
    this.sline.set(ss.line(p.slice(sp0))); this.sold.set(ss.line(a0.slice(sp0))); this.savg.set(ss.line(a.slice(sp0)));
    const y = ss.Y(p[spAt]); this.sgrip.put(ss.X(spAt - sp0), y); this.stag.at(ss.X(spAt - sp0) - (this.app.asking ? 0 : 0.95), y + (this.app.asking ? 0.6 : 0), 0.1);
    this.tell('spike', `Pull the <span class="ask">gold day</span> up or down. The price moves by ${sign(this.spike)}, the average by <span class="model">${sign(d, pct, 1)}</span>.`);
    this.math(`\\frac{\\q{${sign(this.spike).replace('−', '-').replace('%', '\\%')}}}{${sn}\\text{ days}} \\;\\to\\; \\v{\\text{SMA}_{${sn}}}: ${tnum(a0[e], 0)} \\to \\v{${tnum(a[e], 0)}} \\;(${tpct(d, 1)})`, sn === 10 ? 'With only ten days, a single error weighs five times as much' : 'The dark line is the average without the error');
  }

  // ---- step 3: the two averages and the four conditions
  makeCross() {
    const g = this.part('cross'), flat = Array.from({ length: VIS }, (_, i) => [-7 + (i / (VIS - 1)) * 14.2, 0, 0]);
    this.axis(g);
    this.slow = this.curve(g, flat, { color: C.model, width: 2.6 }); this.fast = this.curve(g, flat, { color: C.ink, width: 2.2 }); this.price = this.curve(g, flat, { color: C.data, width: 2.4 });
    this.key(g, [['price', C.data], ['SMA50', C.ink], ['SMA200', C.model]]);
  }
  setCross() {
    const p = this.tilted(), a = sma(p, 50), b = sma(p, 200), i0 = this.i0, t = trendAt(p, a, b), [lo, hi] = range(p.slice(i0), b.slice(i0)), s = scale(-7, -3.1, 14.2, 6.8, VIS, lo, hi);
    this.price.set(s.line(p.slice(i0))); this.fast.set(s.line(a.slice(i0))); this.slow.set(s.line(b.slice(i0)));
    const e = this.N - 1;
    this.tell('checks', table([['price above slow average', `${num(p[e], 0)} > ${num(b[e], 0)}`.replace('>', t.price ? '>' : '<'), t.price], ['fast above slow average', `${num(a[e], 0)} > ${num(b[e], 0)}`.replace('>', t.cross ? '>' : '<'), t.cross], ['gain over 6 months', sign(t.ret126), t.m6], ['12 months, without the last', sign(t.retSkip), t.m12]]));
    this.math(`\\text{trend\\_ok} = ${t.ok ? '\\k{\\text{true}}' : '\\n{\\text{false}}'}`, t.ok ? 'All four checks are true: the trend is good' : 'One false check is enough: the stock is out');
  }

  // ---- step 4: two arrows
  makeMomentum() {
    const g = this.part('momentum');
    this.axis(g);
    this.mcurve = this.curve(g, Array.from({ length: VIS }, (_, i) => [-7 + (i / (VIS - 1)) * 14.2, 0, 0]), { color: C.data, width: 2.2 });
    this.skip = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: '#2A2C31', transparent: true, opacity: 0.75 })); g.add(this.skip);
    this.a6 = new Arrow3(this.stage, { radius: 0.045, head: 0.38, color: C.ink }); this.a12 = new Arrow3(this.stage, { radius: 0.045, head: 0.38, color: C.ink }); g.add(this.a6, this.a12);
    this.t6 = this.text(g, ' ', 0, 0, 0.3, { size: 0.4, overlay: true }); this.t12 = this.text(g, ' ', 0, 0, 0.3, { size: 0.4, overlay: true });
    this.text(g, 'last month', 7.2, -3.95, 0, { size: 0.26, color: C.dim, align: 'right' });
    this.mgrip = this.handle(g, { axis: 'x', move: (x) => { const v = near(Math.round(VIS - 1 - ((x + 7) / 14.2) * (VIS - 1)), 5, 280); if (v === this.back) return; this.back = v; this.backCtl?.set(v); this.setMomentum(); } });
  }
  setMomentum(dur = 0) {
    const p = this.tilted(), i0 = this.i0, e = this.N - 1, vis = p.slice(i0), [lo, hi] = range(vis), s = scale(-7, -3.0, 14.2, 6.4, VIS, lo, hi), t = trendAt(p, sma(p, 50), sma(p, 200));
    this.mcurve.set(s.line(vis));
    const x0 = s.X(e - 21 - i0), x1 = s.X(VIS - 1); this.skip.scale.set(x1 - x0, 7.6, 1); this.skip.position.set((x0 + x1) / 2, 0.2, -0.05);
    const at = (i, z) => new THREE.Vector3(s.X(i - i0), s.Y(p[i]), z), arrow = (a, label, from, to, r, z, name, up) => {
      const A = at(from, z), B = at(to, z);
      a.children.forEach((m) => m.material.color.set(r > 0 ? C.ok : C.no));
      if (dur) { a.set(A, A); a.glide(A, B, { dur, delay: 0.5 + z, owner: this }); } else a.set(A, B);
      label.setText(`${name} ${sign(r)}`, r > 0 ? C.ok : C.no); // beside the arrow, clear of the price line
      const f = up > 0 ? 0.45 : 0.62, x = A.x + (B.x - A.x) * f, reach = label.width / 2 + 0.15, near = [];
      for (let i = 0; i < VIS; i++) if (Math.abs(s.X(i) - x) < reach) { near.push(s.Y(vis[i])); if (s.X(i) >= A.x && s.X(i) <= B.x) near.push(A.y + ((B.y - A.y) * (s.X(i) - A.x)) / (B.x - A.x)); }
      label.at(x, up > 0 ? Math.max(...near) + 0.45 : Math.max(-3.2, Math.min(...near) - 0.45), z + 0.1);
    };
    arrow(this.a12, this.t12, e - 252, e - 21, t.retSkip, 0.3, '12 months, without the last', 1); const free = p[e] / p[e - this.back] - 1; arrow(this.a6, this.t6, e - this.back, e, free, 0.5, this.back === 126 ? '6 months' : this.back + ' days', -1);
    this.mgrip.put(s.X(e - this.back - i0), s.Y(p[e - this.back]), 0.55);
    this.tell('momentum', table([[`your arrow: ${this.back} days`, sign(free, pct, 1), free > 0], ['bot: 6 months, 126 days', sign(t.ret126, pct, 1), t.m6], ['bot: 12 months without the last', sign(t.retSkip, pct, 1), t.m12]]));
    this.math(`\\frac{\\text{price today}}{\\text{price ${this.back} days ago}} - 1 = \\frac{\\d{${tnum(p[e], 0)}}}{\\d{${tnum(p[e - this.back], 0)}}} - 1 = ${free > 0 ? '\\k' : '\\n'}{${tpct(free, 1)}}`, 'The distance travelled by your arrow');
  }

  // ---- step 5: volatility and drawdown
  makeRisk() {
    const g = this.part('risk'), flat = Array.from({ length: VIS }, (_, i) => [-7 + (i / (VIS - 1)) * 14.2, 0, 0]);
    this.under = new Band(this.stage, VIS, { color: C.no, opacity: 0.35 }); g.add(this.under);
    this.peak = this.curve(g, flat, { color: C.dim, width: 1.4 }); this.rcurve = this.curve(g, flat, { color: C.data, width: 2.2 });
    this.rets = this.cells(g, VIS, { lit: false });
    this.lines(g, [-7.2, -3, 0, 7.4, -3, 0]);
    this.key(g, [['price', C.data], ['252-session high', C.dim]]);
    this.text(g, 'return of each day', -7.1, -4.35, 0, { size: 0.27, color: C.dim, align: 'left' });
    this.ret0 = returnsOf(this.base); this.ravg = this.ret0.slice(1).reduce((a, b) => a + b, 0) / (this.N - 1);
  }
  setRisk(dur = 0) {
    const r = Float64Array.from(this.ret0, (v, i) => (i ? Math.max(-0.6, this.ravg + (v - this.ravg) * this.noise) : 0)), p = new Float64Array(this.N);
    p[0] = 100; for (let i = 1; i < this.N; i++) p[i] = p[i - 1] * (1 + r[i]);
    const i0 = this.i0, top = rollingMax(p, 252), vis = p.slice(i0), tv = top.slice(i0), [lo, hi] = range(vis, tv), s = scale(-7, -1.7, 14.2, 5.4, VIS, lo, hi), last = r.slice(-63), mu = last.reduce((a, b) => a + b, 0) / 63;
    this.rcurve.set(s.line(vis)); this.peak.set(s.line(tv)); this.under.set(s.line(tv), s.line(vis));
    this.rets.to((i, put) => { const v = r[i0 + i], h = Math.max(-1.05, Math.min(1.05, v * 14)); put(s.X(i), -3 + h / 2, 0, 0.032, Math.abs(h) + 0.01, 0.03, i >= VIS - 63 ? (v < 0 ? NO : INK) : GREY); }, { dur, owner: this });
    const vol = Math.sqrt(last.reduce((a, v) => a + (v - mu) ** 2, 0) / 62) * YEAR, dd = p[this.N - 1] / top[this.N - 1] - 1, a = vol <= P.maxVol, b = dd >= P.maxDrawdown;
    this.tell('risk', table([['[[volatility]], at most 65%', pct(vol), a], ['[[drawdown]], at worst −45%', pct(dd), b]]));
    this.math(`\\sigma = \\text{std}(r_1, \\ldots, r_{63}) \\times \\sqrt{252} = ${a ? '\\k' : '\\n'}{${tpct(vol)}} \\qquad \\text{drawdown} = \\frac{p}{\\max p} - 1 = ${b ? '\\k' : '\\n'}{${tpct(dd)}}`, 'Volatility uses the last 63 sessions, the lighter bars');
  }
}
