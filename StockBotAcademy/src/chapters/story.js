import { Chapter, scale, range, mix, col, DARK, BLOCK, GREY, DATA, NO, ASK, OK } from './base.js';
import { unitSphere } from '../engine/actors.js';
import { C } from '../engine/colors.js';
import { P } from '../model/bot.js';
import { LESSONS } from '../content.js';
import { STAGES, PEOPLE, EQUITY, fresh, journey } from '../model/case.js';
import { el, slider, segment, chips, button, esc, num, tnum, pct, tpct, sign, int, ordinal } from '../ui.js';

// One stock on a rail with eight stops. In every stop the reader can change one thing, and the rest of the journey
// is worked out again with the functions of the bot.
const X = (i) => -6.9 + i * 1.971, TOP = 3.25, VIS = 200, usd = (v) => '$' + int(v);
const LESSON = [1, 2, 3, 4, 7, 8, 8, 9]; // the chapter that explains each stop

export class Story extends Chapter {
  build() {
    this.k = fresh(); this.i = 0;
    this.makeRail(); this.makeScenes();
    const set = (key) => (v) => { this.k[key] = v; this.draw(); }, ends = PEOPLE.map((s) => journey(this.market, fresh(s)).stop), through = ends.filter((n) => n === STAGES.length).length;
    const lost = PEOPLE.filter((_, i) => ends[i] < STAGES.length).map((s) => `${s} stops at “${STAGES[ends[PEOPLE.indexOf(s)]]}”`).join(', ');
    const step = (i, title, body, more, controls, rest = {}) => ({ title, body, more, controls: () => [...controls(), this.slot('here'), this.exit = el('div', { class: 'row' }), el('div', {}, el('button', { type: 'button', class: 'link', onclick: () => this.app.go(LESSON[i], 0) }, `How does this work? Chapter “${LESSONS[LESSON[i]].short}”`))], enter: () => this.look(i), ...rest });
    this.steps = [
      step(0, 'Follow one stock', '<p>The <span class="ask">gold ball</span> is your stock, the rail is its road through the whole bot. At every stop you can change one thing.</p>',
        '<p>These are the calculations of the other chapters, in the same order, run again at every change. Four invented stocks are ready to leave: three from the list of the day and one from the fixed list.</p>',
        () => [segment('Which stock?', PEOPLE.map((s) => [s, s]), this.k.symbol, (s) => { this.k = fresh(s); this.app.renderControls(); this.draw(0.5); }),
          this.busyCtl = slider('More stocks are busier today', { min: 0, max: 20, value: this.k.busier, mark: 0, home: 'start', format: (v) => (v ? '+' + v : 'none') }, set('busier'))],
        { guess: { ask: `Four stocks leave: ${PEOPLE.join(', ')}. How many are bought in the end?`, options: ['One', 'Two', 'All four'], right: through - 1 > 2 ? 2 : through - 1,
          why: `${lost}. The others arrive. Pick one and find out why.`, before: () => { this.k = fresh(); this.look(0); this.math(''); } } }),
      step(1, 'Is it healthy?', '<p>Now its prices. Is it rising, without swinging too much?</p><p>Drag the <span class="ask">last price</span> down, as if the last year had gone worse.</p>',
        '<p>The slope is added over the last 300 sessions. The averages, the [[momentum]], the [[volatility]] and the [[drawdown]] are computed again, and so is the model.</p>',
        () => [this.slopeCtl = slider('Wind behind this stock', { min: -1, max: 0.5, step: 0.05, value: this.k.slope, mark: 0, home: 'start', format: (v) => sign(v) }, set('slope'))]),
      step(2, 'Is it a good day?', '<p>A good stock is not enough. If the whole market is weak, the bot looks only for shelter.</p>',
        '<p>At least 40% of the primary universe must be rising, and the [[benchmark]] with it. In [[RISK_OFF]] the [[satellites]] are not considered.</p>',
        () => [slider('Wind behind the market', { min: -0.8, max: 0.4, step: 0.05, value: this.k.wind, mark: 0, home: 'start', format: (v) => sign(v) }, set('wind'))]),
      step(3, 'Is it among the best?', '<p>Now the queue. One [[core]] fund gets in, and then the three best others, with at most two of the same group.</p>',
        '<p>The score is made of six [[percentile|percentiles]]. A model that fails its exam is worth 0.5, that is, no opinion.</p>',
        () => [segment('What the model says about it', [['1', 'Listen'], ['0', 'Ignore']], this.k.trust ? '1' : '0', (v) => { this.k.trust = v === '1'; this.draw(); })]),
      step(4, 'How much money?', `<p>Imagine an account of ${usd(EQUITY)}. The more a stock swings, the smaller its slice.</p>`,
        '<p>The slice is inversely proportional to the volatility. Then come the 35% cap, the 5% minimum and the check on the risk of the whole portfolio.</p>',
        () => [slider('How much it swings', { min: 0.5, max: 3, step: 0.05, value: this.k.swings, mark: 1, home: 'start', format: (v) => '×' + num(v, 2) }, set('swings'))]),
      step(5, 'What does the news say?', '<p>Before any purchase, the search brings back the most useful articles. This is the R of [[RAG]].</p><p>Take articles away, or let a worrying one arrive.</p>',
        '<p>At most six articles, from the last 14 days, ordered with [[BM25]]. With fewer than two, the LLM is not even asked.</p>',
        () => [this.paperCtl = slider('Articles that can be found', { min: 0, max: this.order.length, value: this.order.length - this.k.dropped.size, mark: this.order.length, home: 'start' }, (v) => { this.k.dropped = new Set(this.order.slice(v)); this.draw(); }),
          chips('', [['danger', 'A worrying article arrives', this.k.danger]], (_, v) => { this.k.danger = v; this.draw(); })]),
      step(6, 'You are the reviewer', '<p>The [[LLM]] reads those articles and answers with one word. This time <b>you</b> give the answer.</p>',
        '<p>Any answer other than “allow” keeps the weight where it is: here the bot does not own the stock yet, so it stays at zero.</p>',
        () => [segment('Your answer', [['allow', 'allow'], ['avoid', 'avoid'], ['abstain', 'abstain']], this.k.verdict, set('verdict'))]),
      step(7, 'Has it really been bought?', '<p>The order leaves with its [[ID]]. But “sent” is not “done”: the bot waits, then compares the account with the plan.</p><p>Drag the <span class="ask">gold point</span>.</p>',
        '<p>The plan closes only with a <b>filled</b> order and a position inside its tolerance. No lesson sends orders.</p>',
        () => [this.fillCtl = slider('Filled so far', { min: 0, max: 1, step: 0.05, value: this.k.filled, mark: 1, home: 'start', format: (v) => pct(v) }, set('filled'))]),
    ];
    this.finish(6);
  }

  look(i) {
    this.i = i; this.show(['rail', 's' + i]);
    this.frame({ box: [[-7.9, -3.9, 0], [7.9, 4.5, 0.5]], az: -9, el: 6, dur: 1.3 });
    this.draw(0.6);
  }

  // ---- the rail
  makeRail() {
    const g = this.part('rail');
    this.rails = this.cells(g, 7); this.nodes = this.cells(g, 8, { geometry: unitSphere });
    this.names = STAGES.map((s, i) => this.text(g, s, X(i), TOP - 0.5, 0, { size: 0.3, color: C.dim }));
    this.ball = this.dot(g, C.ask, 0.25); this.tag = this.text(g, ' ', 0, 0, 0.3, { size: 0.36, color: C.ask }); this.spot = X(0);
  }
  setRail(dur) {
    const { stop } = this.j, at = Math.min(this.i, stop, 7), halted = stop <= this.i;
    this.nodes.to((n, put) => { const r = n === this.i ? 0.17 : 0.12; put(X(n), TOP, 0, r, r, r, n === stop && n <= this.i ? NO : n < at || (n === at && !halted) ? OK : GREY); }, { dur: 0.3, owner: this });
    this.rails.to((n, put) => put((X(n) + X(n + 1)) / 2, TOP, -0.05, 1.7, 0.045, 0.045, n < at ? OK : BLOCK), { dur: 0.3, owner: this });
    this.names.forEach((t, n) => t.setText(STAGES[n], n === this.i ? C.ink : n === stop && n <= this.i ? C.no : C.dim));
    const from = this.spot, to = X(at), usdNow = at >= 4 && this.j.stages[4].target ? ' ' + usd((at >= 6 ? this.j.stages[6].weight : this.j.stages[4].target) * EQUITY) : '';
    this.tag.setText(this.k.symbol + usdNow, halted ? C.no : C.ask); this.ball.material.color.set(halted ? C.no : C.ask);
    const go = (k) => { this.spot = from + (to - from) * k; this.ball.position.set(this.spot, TOP + 0.42 + Math.abs(Math.sin(k * Math.PI)) * 0.18, 0.1); this.tag.at(Math.max(-6.7, Math.min(6.7, this.spot)), TOP + 1.0, 0.1); this.stage.dirty = true; };
    if (Math.abs(to - from) < 0.01) go(1); else this.play({ dur: Math.max(0.5, dur), run: go });
  }

  draw(dur = 0) {
    this.j = journey(this.market, this.k);
    const { stages, stop } = this.j, { i } = this, first = fresh(this.k.symbol), touched = Object.keys(first).some((n) => (n === 'dropped' ? this.k.dropped.size : this.k[n] !== first[n]));
    this.setRail(dur);
    const [text, eq, sub] = this['set' + i](stages[i], stages, dur) || [];
    const undo = () => { this.k = fresh(this.k.symbol); this.app.renderControls(); this.draw(0.4); };
    if (stop < i) this.tell('here', `<span class="no">${this.k.symbol} never gets here.</span> It stopped at “${STAGES[stop]}”.`);
    else this.tell('here', `<span class="${stop > i ? `ok">${i < 7 ? 'It goes on' : 'Done'}.` : `no">${i < 7 ? 'It stops here' : 'Not yet'}.`}</span> ${text}`);
    this.exit?.replaceChildren(...[stop < i && button('See where it stopped', () => this.app.go(11, stop)), touched && button('Undo my changes', undo)].filter(Boolean));
    this.math(eq || '', sub || '');
    this.app.hint();
  }

  // ---- one small scene for each stop
  makeScenes() {
    const { market: m } = this, S = (i) => this.part('s' + i);
    // 0. the list of the day
    this.row = m.found.alive.slice(0, 58); this.bars0 = this.cells(S(0), 50); this.w0 = 14.4 / 50; this.x0 = (n) => -7.2 + (n + 0.5) * this.w0;
    this.lines(S(0), [-7.4, -2.9, 0, 7.4, -2.9, 0]); const wall = this.x0(P.watch - 0.5);
    this.lines(S(0), [wall, -3.3, 0.3, wall, 1.9, 0.3], { color: C.ask, width: 2.2 }); this.text(S(0), 'only the first 40 get in', wall - 0.2, 1.6, 0.3, { size: 0.32, color: C.ask, align: 'right' });
    this.text(S(0), 'place 1', -7.2, -3.3, 0, { size: 0.28, color: C.dim, align: 'left' }); this.name0 = this.text(S(0), ' ', 0, 0, 0.3, { size: 0.34, color: C.ask }); this.seat = this.text(S(0), ' ', 0, -0.4, 0.4, { size: 0.42, color: C.ask });
    this.grip0 = this.handle(S(0), { axis: 'x', move: (x) => { const at = this.row.findIndex((e) => e.symbol === this.k.symbol), v = Math.max(0, Math.min(20, Math.round((x + 7.2) / this.w0 - 0.5) - at)); if (v === this.k.busier) return; this.k.busier = v; this.busyCtl?.set(v); this.draw(); } });
    // 1. prices
    const flat = Array.from({ length: VIS }, (_, n) => [n * 0.07 - 7, 0, 0]);
    [this.pc, this.sc, this.fc] = [[C.data, 2.2], [C.model, 3], [C.ink, 2]].map(([color, width]) => this.curve(S(1), flat, { color, width }));
    this.lines(S(1), [-7.4, -3.6, 0, 7.4, -3.6, 0]); [['price', C.data], ['50-day average', C.ink], ['200-day average', C.model]].reduce((x, [s, color]) => { const t = this.text(S(1), s, x, 1.9, 0, { size: 0.32, color, align: 'left' }); return x + t.width + 0.5; }, -7.2);
    this.grip1 = this.handle(S(1), { axis: 'y', move: (_, y) => { const s = this.s1, want = s.lo + ((y + 3.4) / 4.9) * (s.hi - s.lo), v = Math.max(-1, Math.min(0.5, Math.round((Math.log(Math.max(want, 1e-3) / this.last1) * 252) / 299 / 0.05) * 0.05)); if (Math.abs(v - this.k.slope) < 1e-6) return; this.k.slope = +v.toFixed(2); this.slopeCtl?.set(this.k.slope); this.draw(); } });
    // 2. the market
    this.tiles = this.cells(S(2), m.primary.length); this.spot2 = (n) => [-6.4 + (n % 9) * 1.6, 0.9 - Math.floor(n / 9) * 1.25]; this.tags2 = m.primary.map((s, n) => this.text(S(2), s, this.spot2(n)[0], this.spot2(n)[1], 0.22, { size: 0.26 }));
    this.meter = this.cells(S(2), 2); const forty = -7 + P.breadth * 14; this.lines(S(2), [forty, -1.75, 0.4, forty, -3.05, 0.4], { color: C.ask, width: 2.4 }); this.text(S(2), 'at least 40% must rise', forty, -3.4, 0.4, { size: 0.32, color: C.ask }); this.many = this.text(S(2), ' ', 6.9, -3.4, 0.4, { size: 0.34, align: 'right' });
    // 3. the queue
    this.queue = this.cells(S(3), 10); this.tags3 = Array.from({ length: 10 }, () => [this.text(S(3), ' ', 0, 0, 0, { size: 0.3, align: 'right' }), this.text(S(3), ' ', 0, 0, 0, { size: 0.28, align: 'left', color: C.dim })]);
    // 4. the slices
    this.slices = this.cells(S(4), 5); this.tags4 = Array.from({ length: 5 }, () => this.text(S(4), ' ', 0, 0, 0.5, { size: 0.32 })); this.big4 = this.text(S(4), ' ', 0, -1.5, 0.2, { size: 0.9, color: C.ask }); this.sub4 = this.text(S(4), ' ', 0, -2.5, 0.2, { size: 0.34, color: C.dim }); this.text(S(4), `the ${usd(EQUITY)} of the account`, -7.2, 1.75, 0, { size: 0.32, color: C.dim, align: 'left' });
    // 5. the articles
    this.order = this.papers(); this.cards = this.cells(S(5), 7, { lit: false }); this.spot5 = (n) => [-4.9 + (n % 3) * 4.9, 0.75 - Math.floor(n / 3) * 1.75]; this.tags5 = Array.from({ length: 6 }, (_, n) => this.text(S(5), ' ', ...this.spot5(n), 0.12, { size: 0.29, max: 4.2 })); this.none = this.text(S(5), ' ', 0, 0, 0.2, { size: 0.5, color: C.no });
    // 6. the answer
    this.paper = this.cells(S(6), 1, { lit: false }); this.json = Array.from({ length: 5 }, (_, n) => this.text(S(6), ' ', -6.9, 1.35 - n * 0.52, 0.12, { size: 0.33, align: 'left', mono: true }));
    this.pair = this.cells(S(6), 2); this.tags6 = [0, 1].map((n) => this.text(S(6), ['the slice it was given', 'the slice after your answer'][n], -7.2, -1.75 - n * 1.15, 0, { size: 0.32, color: C.dim, align: 'left' })); this.val6 = [0, 1].map(() => this.text(S(6), ' ', 0, 0, 0.2, { size: 0.36, align: 'left' }));
    // 7. the order
    this.tank = this.cells(S(7), 2); this.fgrip = this.handle(S(7), { axis: 'x', move: (x) => { const v = Math.max(0, Math.min(1, Math.round(((x + 6.6) / 13.2) * 20) / 20)); if (v === this.k.filled) return; this.k.filled = v; this.fillCtl?.set(v); this.draw(); } });
    this.big7 = this.text(S(7), ' ', 0, 1.2, 0.2, { size: 0.62 }); this.left7 = this.text(S(7), '$0', -6.6, -1.75, 0, { size: 0.32, color: C.dim }); this.right7 = this.text(S(7), ' ', 6.6, -1.75, 0, { size: 0.32, color: C.dim }); this.stamp = this.text(S(7), ' ', 0, -2.9, 0.2, { size: 0.5 });
  }
  papers() { const top = journey(this.market, fresh()).stages[5].found; return [...top.top, ...top.all.filter((d) => !top.top.includes(d))].map((d) => d.id); }

  set0({ place }) {
    const { symbol, busier } = this.k, at = this.row.findIndex((e) => e.symbol === symbol), own = this.row[at], list = this.row.slice(0, 50).map((e) => ({ v: e.score }));
    if (at >= 0) list.splice(at, 0, ...Array.from({ length: busier }, () => ({ v: own.score * 1.01, late: true })));
    const top = list[0].v; this.at0 = at + busier;
    this.bars0.to((n, put) => { const e = list[n], h = 0.12 + (e.v / top) * 3.7, mine = at >= 0 && n === this.at0; put(this.x0(n), -2.9 + h / 2, mine ? 0.15 : 0, this.w0 * 0.72, h, 0.3, mine ? ASK : e.late ? DATA : n < P.watch ? GREY : BLOCK); }, { dur: 0.2, owner: this });
    this.grip0.on = this.grip0.visible = at >= 0; const x = this.x0(Math.max(0, this.at0)), y = -2.9 + 0.12 + (at >= 0 ? (own.score / top) * 3.7 : 0);
    this.grip0.put(x, y + 0.45, 0.4); this.name0.setText(at >= 0 ? `${symbol}: ${ordinal(place)}` : ' ').at(x, y + 1, 0.4); this.seat.setText(at < 0 ? `${symbol} has its own seat in the fixed list` : ' ');
    if (place === null) return [`${symbol} belongs to the fixed list: it is looked at every day, however busy the others are.`, '\\text{fixed list} \\;\\to\\; \\k{\\text{always looked at}}', 'The bot follows 21 fixed instruments and the 40 best of the list of the day'];
    return [place <= P.watch ? `It is ${ordinal(place)} of the ${P.watch} that get in. Try to push it out.` : `${busier} stocks have become busier and it is now ${ordinal(place)}. Nobody has even looked at its price.`, `\\text{place } \\q{${place}} ${place <= P.watch ? '\\le' : '>'} ${P.watch}`, 'Blue: the newcomers ahead of it. The height says how busy each stock has been.'];
  }
  set1({ c, close, fast, slow, t }) {
    const e = close.length - 1, i0 = close.length - VIS, base = this.market.frames.get(this.k.symbol).close;
    this.last1 = base[e];
    const s = this.s1 = scale(-7, -3.4, 14, 4.9, VIS, ...range(close.slice(i0), slow.slice(i0), base.slice(i0)));
    this.pc.set(s.line(close.slice(i0))); this.sc.set(s.line(slow.slice(i0))); this.fc.set(s.line(fast.slice(i0))); this.grip1.put(7, s.Y(close[e]), 0.3);
    const checks = [[t.ok, 'the trend is broken'], [c.vol <= P.maxVol, `it swings ${pct(c.vol)}, more than ${pct(P.maxVol)}`], [c.drawdown >= P.maxDrawdown, `it is ${pct(-c.drawdown)} below its top`], [c.close >= P.minPrice, 'its price is too low'], [c.dollarVolume >= P.minDollarVolume, 'too little of it is traded']], bad = checks.filter(([ok]) => !ok).map(([, s2]) => s2);
    const w = (['price', 'cross', 'm6', 'm12']).find((n) => !t[n]), why = { price: 'its price is below the slow average', cross: 'the fast average is below the slow one', m6: 'it has lost money over six months', m12: 'its twelve-month gain is gone' }[w];
    return [bad.length ? `The reason: ${bad.map((b) => (b === 'the trend is broken' ? why : b)).join(', and ')}.` : 'The trend is up on all four checks, the swings are bearable and the last top is not far.', `\\text{price } \\d{${tnum(close[e], 0)}} ${t.price ? '>' : '<'} \\v{${tnum(slow[e], 0)}} \\text{ average} \\qquad \\text{swings } ${tpct(c.vol)} ${c.vol <= P.maxVol ? '\\le' : '>'} ${tpct(P.maxVol)}`, `Twelve months, without the last: ${sign(t.retSkip)}. From the last top: ${pct(c.drawdown)}.`];
  }
  set2({ list, good, breadth, bench, regime }) {
    this.tiles.to((n, put) => put(...this.spot2(n), 0, 1.42, 0.95, 0.2, list[n].ok ? mix(DARK, OK, 0.55) : mix(DARK, NO, 0.35)), { dur: 0.25, owner: this });
    this.tags2.forEach((t, n) => t.setText(list[n].s, C.ink));
    const l = Math.max(0.01, breadth * 14); this.meter.to((n, put) => (n ? put(0, -2.4, 0, 14, 0.5, 0.2, BLOCK) : put(-7 + l / 2, -2.4, 0.15, l, 0.5, 0.3, regime === 'RISK_ON' ? OK : NO)), { dur: 0.25, owner: this }); this.many.setText(`${good} of ${list.length} are rising`, regime === 'RISK_ON' ? C.ok : C.no);
    return [regime === 'RISK_ON' ? 'Enough others are rising with it: the bot may look at growing stocks.' : `The market is weak${bench ? '' : ': even the [[benchmark]] is falling'}. The stock has done nothing wrong, but today only [[defensive]] ones can enter.`, `\\frac{${good}}{${list.length}} = ${breadth >= P.breadth ? '\\k' : '\\n'}{${tpct(breadth)}} ${breadth >= P.breadth ? '\\ge' : '<'} ${tpct(P.breadth)}`, bench ? 'And the benchmark is rising' : 'And the benchmark is not rising'];
  }
  set3({ ranking, chosen, rank }, stages, dur) {
    const show = ranking.slice(0, 10), mine = ranking[rank - 1]; if (rank > 10) show[9] = mine;
    const y = (n) => 1.85 - n * 0.6, K = 8.6 / 100;
    this.queue.to((n, put) => { const c = show[n], w = Math.max(0.01, c.score * K); put(-4.9 + w / 2, y(n), 0.1, w, 0.42, 0.25, c === mine ? ASK : chosen.includes(c) ? mix(BLOCK, OK, 0.75) : GREY); }, { dur: Math.min(0.35, dur + 0.25), owner: this });
    const core = this.market.universe.core, inside = (c) => chosen.includes(c);
    this.tags3.forEach(([a, b], n) => { const c = show[n], pos = ranking.indexOf(c) + 1; a.setText(`${pos}. ${c.symbol}`, c === mine ? C.ask : inside(c) ? C.ink : C.dim).at(-5.1, y(n), 0.2); b.setText(`${num(c.score, 0)}${inside(c) ? '  in' : ''}${!inside(c) && !core.includes(c.symbol) && c.score > Math.min(...chosen.filter((o) => !core.includes(o.symbol)).map((o) => o.score)) ? '  its group is full' : ''}${!inside(c) && core.includes(c.symbol) ? '  one fund is enough' : ''}`, inside(c) ? C.ok : C.dim).at(-4.7 + c.score * K, y(n), 0.2); });
    if (!rank) return ['It is not in the queue at all.', '', ''];
    const real = this.market.byName.get(this.k.symbol).prediction.valid, in_ = inside(mine);
    const full = !in_ && mine.score > Math.min(...chosen.filter((o) => !core.includes(o.symbol)).map((o) => o.score));
    return [`${in_ ? `It is ${ordinal(rank)} of ${ranking.length}, and it gets in.` : full ? `A high score, ${ordinal(rank)} of ${ranking.length}, but two stocks of its group are already in.` : `It is ${ordinal(rank)} of ${ranking.length}: others did better.`} ${real ? '' : 'Its model failed the exam, so listening or not makes no difference.'}`, `\\text{score } \\q{${tnum(mine.score, 1)}} \\;\\to\\; \\text{place } \\q{${rank}} \\text{ of } ${ranking.length}`, `Chosen: ${chosen.map((c) => c.symbol).join(', ')}`];
  }
  set4({ chosen, size, mine, target }) {
    const cash = 1 - size.weights.reduce((a, b) => a + b, 0), parts = [...chosen.map((c, n) => ({ s: c.symbol, w: size.weights[n], me: n === mine })), { s: 'cash', w: cash }], W = 14.4; let a = 0; const at = parts.map((p) => { const x = a; a += p.w; return x; });
    this.slices.to((n, put) => { const p = parts[n]; if (!p) return put(0, 0.6, 0, 0.001, 0.001, 0.001, BLOCK); const l = Math.max(0.001, p.w * W - 0.05); put(-7.2 + at[n] * W + l / 2, 0.6, p.me ? 0.2 : 0, l, p.me ? 1.35 : 1.1, 0.4, p.me ? ASK : p.s === 'cash' ? BLOCK : GREY); }, { dur: 0.25, owner: this });
    this.tags4.forEach((t, n) => { const p = parts[n], room = p ? p.w * W : 0; t.setText(p && room > 1.75 ? `${p.s} ${pct(p.w)}` : p && room > 0.6 ? pct(p.w) : ' ', p?.me ? '#111' : C.ink).at(-7.2 + ((at[n] || 0) + (p?.w || 0) / 2) * W, 0.6, 0.55); });
    this.big4.setText(target ? usd(target * EQUITY) : '$0'); this.sub4.setText(target ? `for ${this.k.symbol}, out of ${usd(EQUITY)}` : `nothing for ${this.k.symbol}`);
    const c = chosen[mine];
    return [target ? `It swings ${pct(c.vol)} a year, so it gets ${pct(target, 1)} of the money. The others and the cash take the rest.` : `Its slice would be below ${pct(P.minWeight)}, too small to be worth an order. The bot drops it.`, target ? `${tpct(target, 1)} \\times \\$${tnum(EQUITY, 0)} \\approx \\q{\\$${tnum(target * EQUITY, 0)}}` : `\\text{slice} < ${tpct(P.minWeight)} \\;\\Rightarrow\\; \\n{0}`, `The whole portfolio swings ${pct(size.finalVol ?? 0, 1)} a year`];
  }
  set5({ found }) {
    const top = found.top, few = top.length < 2;
    this.cards.to((n, put) => { const d = top[n], [x, y] = this.spot5(Math.min(n, 5)); if (!d || n > 5) return put(x, y, 0, 0.001, 0.001, 0.001, BLOCK); put(x, y, 0, 4.6, 1.4, 0.08, d.id === 'r1' ? mix(BLOCK, NO, 0.5) : mix(BLOCK, DATA, 0.4)); }, { dur: 0.3, owner: this });
    this.tags5.forEach((t, n) => t.setText(top[n] ? split(top[n].title) : ' ', C.ink)); this.none.setText(top.length ? ' ' : 'nothing to read');
    return [few ? `${top.length ? 'Only one article' : 'No articles'}. The bot does not ask the LLM and puts in no new money.` : `${top.length} articles go to the LLM${top.some((d) => d.id === 'r1') ? ', and one of them, in <span class="no">red</span>, is about a serious problem. Point at it' : ''}.`, `${top.length} \\text{ articles} ${few ? '<' : '\\ge'} 2`, 'Point at an article to read it. They are invented.'];
  }
  set6({ answer, cite, weight, target }) {
    const ok = answer.decision === 'allow', color = ok ? C.ok : answer.decision === 'avoid' ? C.no : C.ask, K = target ? 7.2 / target : 0;
    this.paper.to((_, put) => put(-3.3, 0.35, 0, 7.8, 3, 0.08, mix(BLOCK, DATA, 0.18)), { dur: 0 });
    ['{', `  "decision": "${answer.decision}",`, '  "reason": "…",', `  "citations": [${cite.map((d) => `"${d}"`).join(', ')}]`, '}'].forEach((s, n) => this.json[n].setText(s, n === 1 ? color : C.ink));
    this.pair.to((n, put) => { const v = Math.max(0.01, [target, weight][n] * K); put(-1.6 + v / 2, -1.75 - n * 1.15, 0.1, v, 0.6, 0.3, n ? col(color) : GREY); }, { dur: 0.35, owner: this });
    this.val6.forEach((t, n) => { const v = [target, weight][n]; t.setText(usd(v * EQUITY), n ? color : C.dim).at(-1.4 + v * K, -1.75 - n * 1.15, 0.2); });
    const danger = this.k.danger && this.j.stages[5].found.top.some((d) => d.id === 'r1');
    return [answer.problem ? `The answer cannot be used: ${answer.problem}.` : ok ? (danger ? 'You let it through, although one article speaks of a serious problem. Were you sure?' : 'Nothing serious in the news. The slice stays as it was.') : danger ? 'You saw the serious problem. The slice falls to what the bot owns today: nothing.' : 'A “no” is enough. The slice falls to what the bot owns today: nothing.', ok ? `w = \\k{${tpct(weight, 1)}}` : `w = \\min(0\\%,\\; ${tpct(target, 1)}) = \\n{0\\%}`, 'The review can only lower a slice, never raise it'];
  }
  set7({ weight, have, usd: money }) {
    const f = weight ? this.k.filled : 0, done = this.j.stages[7].ok && weight > 0;
    this.tank.to((n, put) => { const l = Math.max(0.01, (n ? 1 : f) * 13.2); put(-6.6 + l / 2, -0.7, n ? 0 : 0.15, l, n ? 1.1 : 1.1, n ? 0.3 : 0.5, n ? BLOCK : done ? OK : ASK); }, { dur: 0.15, owner: this });
    this.fgrip.on = this.fgrip.visible = weight > 0; this.fgrip.put(-6.6 + f * 13.2, -0.7, 0.55);
    this.big7.setText(weight ? `${usd(have * EQUITY)} of ${usd(money)} bought` : 'no order was sent', weight ? C.ink : C.dim); this.right7.setText(weight ? usd(money) : ' '); this.stamp.setText(done ? 'filled and checked' : weight ? 'the plan stays open' : ' ', done ? C.ok : C.ask);
    return [done ? `The account matches the plan. ${this.k.symbol} is in the portfolio, and every stop left a trace you can read.` : 'It is only partly filled. The bot waits and prepares no new plan until this one is closed.', weight ? `\\text{account } \\q{\\$${tnum(have * EQUITY, 0)}} ${done ? '=' : '<'} \\text{plan } \\$${tnum(money, 0)}` : '', done ? 'An invented account: nothing has really been bought' : 'Filled is not a word to use early'];
  }

  targets() { return this.i === 5 ? [this.nodes, this.cards] : [this.nodes]; }
  canClick(hit) { return hit.object === this.nodes && !this.app.asking; }
  click(hit) { this.app.go(11, hit.instanceId); }
  hover(hit) {
    if (hit.object === this.nodes) { const n = hit.instanceId; return `<div class="w">${STAGES[n]}</div>${this.app.asking ? '' : 'click to go there'}`; }
    const d = this.j.stages[5].found.top[hit.instanceId]; if (!d) return null;
    const [t, b] = d.text.split('\n'); return `<div class="w">${esc(t)}</div>${esc(b)}`;
  }
}
// Two lines of similar length.
const split = (s) => { const w = s.split(' '); let best = s, d = Infinity; for (let i = 1; i < w.length; i++) { const a = w.slice(0, i).join(' '), b = w.slice(i).join(' '), k = Math.abs(a.length - b.length); if (k < d) { d = k; best = a + '\n' + b; } } return best; };
