import { Chapter, scale, range, col, mix, BLOCK, GREY, DATA, NO, ASK, OK, INK } from './base.js';
import { C } from '../engine/colors.js';
import { P, tradingWindow, sma, trendAt } from '../model/bot.js';
import { replay, random } from '../model/market.js';
import { slider, segment, chips, num, tnum, pct, tpct } from '../ui.js';

const OPEN = 570, clock = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`, MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export class Time extends Chapter {
  build() {
    this.min = 645; this.close = 960; this.gap = -0.2; this.part_ = 0.1; this.weakDays = P.weakDays; this.why = { month: true, off: true, weak: true }; this.year = replay(this.market);
    this.makeDay(); this.makeYear(); this.makeGap();
    this.steps = [
      {
        body: '<p>Every 5 minutes the program wakes up and looks at the clock. Each block is one of those moments.</p>',
        more: '<p>The process wakes up every 300 seconds, but it evaluates the signals once per session: the first time it wakes up inside the <span class="ok">window</span>. The Alpaca clock says whether the market is open. The bot waits 30 minutes after the open and stops evaluating in the last 60 minutes before the close, on shortened sessions too: those are the hours with the wildest prices.</p>',
        guess: {
          ask: 'It wakes up 79 times in a day. How many times does it make a decision?', options: ['79', 'About 10', 'Once'], right: 2,
          why: 'It decides the first time the clock allows it. All the other times it sees that the job is done and goes back to sleep.',
          before: () => { this.view1(); this.plain = true; this.setMinute(OPEN, 0.8); this.math(''); },
          after: () => { this.view1(); this.plain = false; this.play({ dur: 3.4, delay: 0.3, run: (k) => { const m = OPEN + Math.round((k * 75) / 5) * 5; this.minCtl?.set(m); this.setMinute(m); } }); },
        },
        controls: () => [this.minCtl = slider('Time in New York', { min: OPEN, max: 960, step: 5, value: this.min, format: clock }, (v) => this.setMinute(v)), segment('Trading day', [['960', 'Normal'], ['780', 'Short']], String(this.close), (v) => { this.close = +v; this.setMinute(this.min, 0.5); }), this.slot('day')],
        enter: () => { this.view1(); this.plain = false; this.setMinute(this.min, 0.8); },
      },
      {
        title: 'Most days it does nothing',
        body: '<p>Here is an invented year, one block per day. The bot trades only for three reasons: the <span class="ask">gold</span> blocks.</p><p>Switch the reasons off and see which days remain.</p>',
        more: '<p>It rebalances when the month changes, when <span class="ok">RISK_ON</span> turns into <span class="no">RISK_OFF</span> (R), or after three sessions of confirmed weakness in a managed stock (W). A pending plan is reconciled before anything else. The managed stocks are those of the simulated portfolio.</p>',
        controls: () => [chips('Reasons to act', [['month', 'New month', this.why.month], ['off', 'Market turns bad', this.why.off], ['weak', 'A stock gets weak', this.why.weak]], (k, v) => { this.why[k] = v; this.setYear(false); }), slider('A stock is weak after', { min: 1, max: 10, value: this.weakDays, mark: P.weakDays, format: (v) => v + (v === 1 ? ' day' : ' days') }, (v) => { this.weakDays = v; this.year = replay(this.market, 252, v); this.setYear(false); }), this.slot('year')],
        enter: () => { this.show(['year']); this.frame({ box: [[-7.4, -4.1, 0], [7.4, 4.3, 0.8]], az: -14, el: 12, dur: 1.5 }); this.setYear(); },
      },
      {
        title: 'What it cannot do',
        body: '<p>The bot sleeps while the market is closed. If bad news arrives at night, the price jumps before anyone can react.</p>',
        more: '<p>Other limits: no [[stop-loss]] held at the broker, unstable covariance estimates, news that may not be independent, and no complete profitability backtest. The tests check behaviour, not future profits. Missing servers, data or LLM credit can interrupt parts of the system: Running on AWS does not prove that the code is working well.</p>',
        guess: {
          ask: 'A tenth of your money is in one stock. Overnight it loses 40%. How much does the whole account lose?', options: ['40%', '10%', '4%'], right: 2,
          why: 'A tenth of 40% is 4%. The jump cannot be avoided, but a small weight makes it bearable.',
          before: () => { this.view3(); this.gap = 0; this.setGap(0); this.math(''); },
          after: () => { this.view3(); this.part_ = 0.1; this.play({ dur: 1.2, delay: 0.3, run: (k) => { const v = Math.round(-40 * k) / 100; this.gapCtl?.set(v); this.setGap(v); } }); },
        },
        controls: () => [this.gapCtl = slider('Jump during the night', { min: -0.5, max: 0, step: 0.01, value: this.gap, format: (v) => pct(v) }, (v) => this.setGap(v)), slider('Money in that stock', { min: 0.05, max: 1, step: 0.05, value: this.part_, mark: P.cap, home: 'cap', format: (v) => pct(v) }, (v) => { this.part_ = v; this.setGap(this.gap); }), this.slot('gap')],
        enter: () => { this.view3(); this.setGap(this.gap); this.gcurve.draw({ dur: 1.8, delay: 0.3, owner: this }); },
      },
    ];
    this.finish(0);
  }
  view1() { this.show(['day']); this.frame({ box: [[-7.6, -2.6, -0.6], [7.6, 3.2, 1.6]], az: -18, el: 18, dur: 1.5 }); }
  view3() { this.show(['gap']); this.frame({ box: [[-7.6, -3.9, 0], [7.4, 4, 0]], az: -13, el: 7, dur: 1.5 }); }

  // ---- step 1: one session, one cube every five minutes
  makeDay() {
    const g = this.part('day'); this.dx = (m) => -7.2 + ((m - OPEN) / 390) * 14.4;
    this.ticks = this.cells(g, 79); this.hand = this.curve(g, [[0, -1.6, 0.9], [0, 1.6, 0.9]], { color: C.ask, width: 2.6 }); this.htext = this.text(g, ' ', 0, 1.95, 0.9, { size: 0.5, color: C.ask });
    this.hgrip = this.handle(g, { axis: 'x', move: (x) => { const m = Math.max(OPEN, Math.min(960, Math.round((OPEN + ((x + 7.2) / 14.4) * 390) / 5) * 5)); this.stage.clock.cancelOwner(this); this.minCtl?.set(m); this.setMinute(m); } });
    [570, 600, 780, 900, 960].forEach((m) => this.text(g, clock(m), this.dx(m), -1.75, 0, { size: 0.32, color: C.dim }));
    this.status = this.text(g, ' ', 0, 2.95, 0, { size: 0.6 }); this.sw = this.text(g, ' ', 0, -2.4, 0, { size: 0.32, color: C.ok });
  }
  setMinute(m, dur = 0) {
    this.min = m;
    const first = Array.from({ length: 79 }, (_, i) => OPEN + i * 5).find((t) => tradingWindow(t, this.close) === 'ok');
    this.ticks.to((i, put) => {
      const t = OPEN + i * 5, w = tradingWindow(t, this.close), past = t <= m, eva = t === first && !this.plain, h = eva ? 2.1 : w === 'ok' ? 0.85 : w === 'closed' ? 0.12 : 0.45, hue = eva ? ASK : w === 'ok' ? OK : w === 'closed' ? BLOCK : GREY;
      put(this.dx(t), -1.3 + h / 2, 0, 0.13, h, 0.6, past ? hue : mix(BLOCK, hue, 0.22));
    }, { dur, stagger: dur > 0.6 ? (i) => i * 0.01 : null, owner: this });
    const w = tradingWindow(m, this.close), x = this.dx(m); this.hand.set([[x, -1.3, 0.7], [x, 1.55, 0.7]]); this.hgrip.on = this.hgrip.visible = !this.plain; this.hgrip.put(x, 1.15, 0.7); this.htext.setText(clock(m)).at(Math.max(-6.6, Math.min(6.6, x)), 1.85, 0.7);
    this.status.setText(this.plain ? ' ' : { ok: m === first ? 'now it decides' : 'already decided today: back to sleep', early: 'too early: prices are still wild', late: 'too late: the market is about to close', closed: 'market closed' }[w], w === 'ok' ? C.ok : C.ask);
    const end = this.close - 60; this.sw.setText(`allowed window ${clock(600)} – ${clock(end)}`).at((this.dx(600) + this.dx(end)) / 2, -2.4, 0);
    this.math(`\\text{${clock(OPEN)}} + \\q{30\\text{ min}} \\;\\le\\; \\text{time} \\;\\le\\; \\text{${clock(this.close)}} - \\q{60\\text{ min}}`, `Woken up ${(m - OPEN) / 5 + 1} times so far. Decisions: ${m >= first ? 1 : 0}.`);
    this.tell('day', this.close < 960 ? 'On a short day the window closes earlier too, by itself.' : 'Drag the <span class="ask">gold hand</span> through the day.');
  }

  // ---- step 2: the year replayed with the bot's own rules
  makeYear() {
    const g = this.part('year'); this.days = this.cells(g, this.year.length);
    let row = -1, last = -1, c = 0; this.spot = this.year.map((e) => { const m = e.date.getUTCMonth(); if (m !== last) { row++; c = 0; last = m; this.text(g, MONTHS[m], -6.3, 3.75 - row * 0.66, 0, { size: 0.36, color: C.dim, align: 'right' }); } return [-5.8 + c++ * 0.47, 3.75 - row * 0.66]; });
    this.flags = this.year.map((e, i) => this.text(g, ' ', ...this.spot[i], 0.93, { size: 0.3, color: '#111' }));
  }
  because(e) { return (this.why.month && e.month) || (this.why.off && e.off) || (this.why.weak && !!e.weak); }
  setYear(grow = true) {
    const lay = (i, put) => { const e = this.year[i], [x, y] = this.spot[i], due = this.because(e), z = due ? 0.9 : 0.14; put(x, y, z / 2, 0.4, 0.55, z, due ? ASK : e.regime === 'RISK_ON' ? mix(BLOCK, OK, 0.5) : mix(BLOCK, NO, 0.6)); };
    if (grow) { this.days.to((i, put) => put(...this.spot[i], 0, 0.4, 0.55, 0.05, BLOCK), { dur: 0 }); this.days.to(lay, { dur: 0.4, delay: 0.5, stagger: (i) => i * 0.012, owner: this }); } else this.days.to(lay, { dur: 0.35, owner: this });
    this.flags.forEach((t, i) => { const e = this.year[i]; t.setText(this.why.off && e.off ? 'R' : this.why.weak && e.weak ? 'W' : ' '); });
    const n = (f) => this.year.filter(f).length, due = n((e) => this.because(e)), out = Object.values(this.why).some((v) => !v);
    this.tell('year', !this.why.off ? `<span class="no">Without the alarm on the market</span>, the bot would notice the change only at the next month.` : !this.why.weak ? 'A stock that breaks down in the middle of the month stays in the portfolio until the next one.' : !this.why.month ? 'Without the monthly check the weights drift, and new good stocks are never considered.' : this.weakDays < P.weakDays ? 'Too nervous: one or two bad days are enough to make it trade.' : this.weakDays > P.weakDays ? 'More patient, but slower to leave a stock that is really breaking down.' : `${n((e) => e.month)} new months, ${n((e) => e.off)} time the market turned bad (R), ${n((e) => e.weak)} stocks got weak (W). Point at a block to read it.`);
    this.math(`\\q{${due}} \\text{ days with orders, } ${this.year.length - due} \\text{ days of waiting}`, out ? 'With all three reasons on, as in the bot, there are more' : 'Doing nothing is a decision too');
  }

  // ---- step 3: a jump while everybody sleeps
  makeGap() {
    const g = this.part('gap'), rng = random(5), p = [100]; for (let i = 1; i < 60; i++) p.push(p[i - 1] * (1 + 0.0022 + 0.009 * rng.n())); this.g0 = p;
    const s = this.gs = scale(-7, -2.9, 14, 6.4, 60, 45, 122);
    this.lines(g, [-7.2, -3.1, 0, 7.2, -3.1, 0]);
    this.gcurve = this.curve(g, s.line(p), { color: C.data, width: 2.4 }); this.checks = this.cells(g, 60, { lit: false });
    this.jump = this.curve(g, [[0, 0, 0.05], [0, 1, 0.05]], { color: C.no, width: 4 }); this.jtext = this.text(g, ' ', 0, 0, 0.1, { size: 0.5, color: C.no, align: 'left' });
    this.ggrip = this.handle(g, { axis: 'y', move: (_, y) => { const s = this.gs, v = Math.max(-0.5, Math.min(0, Math.round(((s.lo + ((y + 2.9) / 6.4) * (s.hi - s.lo)) / p[39] - 1) * 100) / 100)); this.stage.clock.cancelOwner(this); this.gapCtl?.set(v); this.setGap(v); } });
    this.text(g, 'each dot below is the one decision of that day', -7.1, -3.6, 0, { size: 0.3, color: C.dim, align: 'left' });
  }
  setGap(v) {
    this.gap = v;
    const s = this.gs, at = 38, q = this.g0.map((x, i) => (i > at ? x * (1 + v) : x)); this.gcurve.set(s.line(q)); this.gcurve.cut(1);
    const x = (s.X(at) + s.X(at + 1)) / 2; this.jump.set([[x, s.Y(q[at]), 0.05], [x, s.Y(q[at + 1]), 0.05]]); this.jtext.setText(v ? pct(v) : ' ').at(x + 0.35, (s.Y(q[at]) + s.Y(q[at + 1])) / 2, 0.1);
    this.ggrip.put(s.X(at + 1), s.Y(q[at + 1]), 0.15);
    this.checks.to((i, put) => put(s.X(i), -3.1, 0, 0.1, 0.1, 0.1, i === at + 1 ? NO : i > at ? GREY : OK), { dur: 0 });
    const w = this.part_;
    this.tell('gap', v === 0 ? 'Pull the <span class="ask">gold point</span> down: a bad night.' : w > P.cap + 1e-9 ? `<span class="no">Above the 35% [[cap]].</span> One bad night costs ${pct(-w * v, 1)} of everything you have.` : 'When the bot wakes up the loss is already there. Only the weight decided beforehand can limit it.');
    this.math(`\\q{${tpct(w)}} \\text{ of the money} \\times (${tpct(v)}) = \\n{${tpct(w * v, 1)}}`, 'A running process, a profitable strategy and a filled order are three different things.');
  }

  targets() { return this.app.s === 1 ? [this.days] : []; }
  hover(hit) { const e = this.year[hit.instanceId]; return `<div class="w">${e.date.getUTCDate()} ${MONTHS[e.date.getUTCMonth()]}</div>${e.regime}, breadth ${pct(e.breadth)}${e.month ? '<br>month change' : ''}${e.off ? '<br>switch to RISK_OFF' : ''}${e.weak ? `<br>${e.weak} weak for three sessions` : ''}`; }
}
