import { Chapter, scale, range, col, mix, BLOCK, GREY, DATA, NO, ASK, OK, INK } from './base.js';
import { C } from '../engine/colors.js';
import { P, tradingWindow, sma, trendAt } from '../model/bot.js';
import { replay, random } from '../model/market.js';
import { slider, segment, table, num, tnum, pct, tpct } from '../ui.js';

const OPEN = 570, clock = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`, MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export class Time extends Chapter {
  build() {
    this.min = 645; this.close = 960; this.gap = -0.2; this.year = replay(this.market);
    this.makeDay(); this.makeYear(); this.makeGap();
    this.steps = [
      {
        body: '<p>The process wakes up every 300 seconds, one cube at a time, but it evaluates the signals once per session: the first time it wakes up inside the <span class="ok">window</span>.</p><p>The Alpaca clock says whether the market is open. The bot waits 30 minutes after the open and stops evaluating in the last 60 minutes before the close, on shortened sessions too.</p>',
        controls: () => [slider('Move through the regular US session', { min: OPEN, max: 960, step: 5, value: this.min, format: clock }, (v) => this.setMinute(v)), segment('Session', [['960', 'Regular'], ['780', 'Shortened']], String(this.close), (v) => { this.close = +v; this.setMinute(this.min, 0.5); })],
        enter: () => { this.show(['day']); this.frame({ box: [[-7.6, -2.6, -0.6], [7.6, 3.2, 1.6]], az: -18, el: 18, dur: 1.5 }); this.setMinute(this.min, 0.8); },
      },
      {
        title: 'A year of decisions',
        body: '<p>Each cube is a simulated session. The bot rebalances when the month changes, when <span class="ok">RISK_ON</span> turns into <span class="no">RISK_OFF</span>, or after three sessions of confirmed weakness in a managed stock: those are the <span class="ask">gold</span> cubes.</p><p>A pending plan is reconciled before anything else.</p>',
        controls: () => [this.slot('year')],
        enter: () => { this.show(['year']); this.frame({ box: [[-7.4, -4.1, 0], [7.4, 4.3, 0.8]], az: -14, el: 12, dur: 1.5 }); this.setYear(); },
      },
      {
        title: 'What the bot cannot do',
        body: '<p>No stop-loss held at the broker, gap risk, unstable covariance estimates, news that may not be independent, and no complete profitability backtest. The tests check behaviour, not future profits.</p><p>Missing servers, data or LLM credit can interrupt parts of the system: Running on AWS does not prove that the code is working well.</p>',
        controls: () => [slider('Overnight price jump', { min: -0.5, max: 0, step: 0.01, value: this.gap, format: (v) => pct(v) }, (v) => this.setGap(v)), this.slot('gap')],
        enter: () => { this.show(['gap']); this.frame({ box: [[-7.6, -3.9, 0], [7.4, 4, 0]], az: -13, el: 7, dur: 1.5 }); this.setGap(this.gap); this.gcurve.draw({ dur: 1.8, delay: 0.3, owner: this }); },
      },
    ];
    this.finish(0);
  }

  // ---- step 1: one session, one cube every five minutes
  makeDay() {
    const g = this.part('day'); this.dx = (m) => -7.2 + ((m - OPEN) / 390) * 14.4;
    this.ticks = this.cells(g, 79); this.hand = this.curve(g, [[0, -1.6, 0.9], [0, 1.6, 0.9]], { color: C.ask, width: 2.6 }); this.htext = this.text(g, ' ', 0, 1.95, 0.9, { size: 0.5, color: C.ask });
    [570, 600, 780, 900, 960].forEach((m) => this.text(g, clock(m), this.dx(m), -1.75, 0, { size: 0.32, color: C.dim }));
    this.status = this.text(g, ' ', 0, 2.95, 0, { size: 0.6 }); this.sw = this.text(g, ' ', 0, -2.4, 0, { size: 0.32, color: C.ok });
  }
  setMinute(m, dur = 0) {
    this.min = m;
    const first = Array.from({ length: 79 }, (_, i) => OPEN + i * 5).find((t) => tradingWindow(t, this.close) === 'ok');
    this.ticks.to((i, put) => {
      const t = OPEN + i * 5, w = tradingWindow(t, this.close), past = t <= m, eva = t === first, h = eva ? 2.1 : w === 'ok' ? 0.85 : w === 'closed' ? 0.12 : 0.45, hue = eva ? ASK : w === 'ok' ? OK : w === 'closed' ? BLOCK : GREY;
      put(this.dx(t), -1.3 + h / 2, 0, 0.13, h, 0.6, past ? hue : mix(BLOCK, hue, 0.22));
    }, { dur, stagger: dur > 0.6 ? (i) => i * 0.01 : null, owner: this });
    const w = tradingWindow(m, this.close), x = this.dx(m); this.hand.set([[x, -1.3, 0.7], [x, 1.55, 0.7]]); this.htext.setText(clock(m)).at(Math.max(-6.6, Math.min(6.6, x)), 1.85, 0.7);
    this.status.setText({ ok: m === first ? 'allowed window: the bot evaluates here' : 'allowed window: already evaluated today', early: 'too early: a 30-minute wait', late: 'too close to the end of the session', closed: 'market closed' }[w], w === 'ok' ? C.ok : C.ask);
    const end = this.close - 60; this.sw.setText(`allowed window ${clock(600)} – ${clock(end)}`).at((this.dx(600) + this.dx(end)) / 2, -2.4, 0);
    this.math(`\\text{${clock(OPEN)}} + \\q{30\\text{ min}} \\;\\le\\; \\text{time} \\;\\le\\; \\text{${clock(this.close)}} - \\q{60\\text{ min}}`, `New York time. Times woken up so far: ${(m - OPEN) / 5 + 1}. Evaluations: ${m >= first ? 1 : 0}.`);
  }

  // ---- step 2: the year replayed with the bot's own rules
  makeYear() {
    const g = this.part('year'); this.days = this.cells(g, this.year.length);
    let row = -1, last = -1, c = 0; this.spot = this.year.map((e) => { const m = e.date.getUTCMonth(); if (m !== last) { row++; c = 0; last = m; this.text(g, MONTHS[m], -6.3, 3.75 - row * 0.66, 0, { size: 0.36, color: C.dim, align: 'right' }); } return [-5.8 + c++ * 0.47, 3.75 - row * 0.66]; });
    this.year.forEach((e, i) => { if (!e.off && !e.weak) return; const [x, y] = this.spot[i]; this.text(g, e.off ? 'R' : 'W', x, y, 0.93, { size: 0.3, color: '#111' }); });
  }
  setYear() {
    const lay = (up) => (i, put) => { const e = this.year[i], [x, y] = this.spot[i], z = e.due && up ? 0.9 : 0.14; put(x, y, z / 2, 0.4, 0.55, z, e.due && up ? ASK : e.regime === 'RISK_ON' ? mix(BLOCK, OK, 0.5) : mix(BLOCK, NO, 0.6)); };
    this.days.to((i, put) => put(...this.spot[i], 0, 0.4, 0.55, 0.05, BLOCK), { dur: 0 }); this.days.to(lay(1), { dur: 0.4, delay: 0.5, stagger: (i) => i * 0.012, owner: this });
    const n = (f) => this.year.filter(f).length, due = n((e) => e.due), off = n((e) => e.regime === 'RISK_OFF');
    this.tell('year', table([['month change', num(n((e) => e.month), 0)], ['R: switch to RISK_OFF', num(n((e) => e.off), 0)], ['W: confirmed weakness', num(n((e) => e.weak), 0)], ['sessions in RISK_OFF', num(off, 0)]]));
    this.math(`\\q{${due}} \\text{ rebalances due in } ${this.year.length} \\text{ sessions}`, `On the other ${this.year.length - due} days the bot watches and does nothing. The managed stocks are those of the simulated portfolio.`);
  }

  // ---- step 3: a jump while everybody sleeps
  makeGap() {
    const g = this.part('gap'), rng = random(5), p = [100]; for (let i = 1; i < 60; i++) p.push(p[i - 1] * (1 + 0.0022 + 0.009 * rng.n())); this.g0 = p;
    const s = this.gs = scale(-7, -2.9, 14, 6.4, 60, 45, 122);
    this.lines(g, [-7.2, -3.1, 0, 7.2, -3.1, 0]);
    this.gcurve = this.curve(g, s.line(p), { color: C.data, width: 2.4 }); this.checks = this.cells(g, 60, { lit: false });
    this.jump = this.curve(g, [[0, 0, 0.05], [0, 1, 0.05]], { color: C.no, width: 4 }); this.jtext = this.text(g, ' ', 0, 0, 0.1, { size: 0.5, color: C.no, align: 'left' });
    this.text(g, 'each dot below is the only evaluation of its session', -7.1, -3.6, 0, { size: 0.3, color: C.dim, align: 'left' });
  }
  setGap(v) {
    this.gap = v;
    const s = this.gs, at = 38, q = this.g0.map((x, i) => (i > at ? x * (1 + v) : x)); this.gcurve.set(s.line(q)); this.gcurve.cut(1);
    const x = (s.X(at) + s.X(at + 1)) / 2; this.jump.set([[x, s.Y(q[at]), 0.05], [x, s.Y(q[at + 1]), 0.05]]); this.jtext.setText(v ? pct(v) : ' ').at(x + 0.35, (s.Y(q[at]) + s.Y(q[at + 1])) / 2, 0.1);
    this.checks.to((i, put) => put(s.X(i), -3.1, 0, 0.1, 0.1, 0.1, i === at + 1 ? NO : i > at ? GREY : OK), { dur: 0 });
    this.tell('gap', 'The jump happens while the market is closed, between two evaluations. When the bot wakes up the loss is already there: only the weight decided beforehand can limit it.');
    this.math(`\\Delta_{\\text{portfolio}} = w \\cdot \\text{jump} = \\q{0.35} \\cdot (${tpct(v)}) = \\n{${tpct(P.cap * v, 1)}}`, `Example with the maximum weight of 35%. ${this.lesson.tex ? 'A running process, a profitable strategy and a filled order are still three different things.' : ''}`);
  }

  targets() { return this.app.s === 1 ? [this.days] : []; }
  hover(hit) { const e = this.year[hit.instanceId]; return `<div class="w">${e.date.getUTCDate()} ${MONTHS[e.date.getUTCMonth()]}</div>${e.regime}, breadth ${pct(e.breadth)}${e.month ? '<br>month change' : ''}${e.off ? '<br>switch to RISK_OFF' : ''}${e.weak ? `<br>${e.weak} weak for three sessions` : ''}`; }
}
