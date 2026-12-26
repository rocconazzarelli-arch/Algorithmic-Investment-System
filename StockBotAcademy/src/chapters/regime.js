import { Chapter, scale, range, mix, col, DARK, BLOCK, GREY, DATA, NO, ASK, OK, INK } from './base.js';
import { THREE } from '../engine/actors.js';
import { C } from '../engine/colors.js';
import { BENCHMARK, mood } from '../model/market.js';
import { P, choose } from '../model/bot.js';
import { slider, segment, button, row, fold, pct, tpct, tnum, sign, num, int } from '../ui.js';

const VIS = 200, STEP = 4, W = 2.35, H = 1.5, GX = 2.75, GY = 2.55;

export class Regime extends Chapter {
  build() {
    this.names = this.market.primary; this.force = 0; this.weak = false; this.down = new Set(); this.up = new Set(); this.most = P.perGroup; // `down` and `up`: stocks the reader pushed
    this.makeTiles(); this.makeSwitch(); this.makeShelves();
    const wind = () => slider('Wind behind the whole market', { min: -0.8, max: 0.6, step: 0.02, value: this.force, mark: 0, home: 'start', format: (v) => sign(v) }, (v) => { this.force = v; this.update(); });
    const m = this.market, start = mood(m, (s) => this.windOf(s)), total = start.list.length, floor = Math.ceil(P.breadth * total), need = start.good - floor + 1;
    const plan = this.app.planFor('RISK_ON'), last = plan.chosen.at(-1), beaten = m.universe.satellites.map((s) => m.byName.get(s)).filter((c) => c?.eligible && !plan.chosen.includes(c)).sort((x, y) => y.score - x.score)[0];
    const pair = [beaten, last];
    this.steps = [
      {
        body: `<p>Is it a good day for the whole market, or for a few lucky stocks? The bot takes ${total} stable names and counts how many are rising. That share is the [[breadth]].</p>`,
        more: '<p>They are the <b>primary universe</b>: stable instruments, not the most active of the day. The <span class="ok">green</span> ones pass all four trend checks of the previous chapter.</p>',
        guess: {
          ask: `${start.good} of ${total} are rising, and the bot wants at least ${pct(P.breadth)}. How many must fall before it gets worried?`, options: ['1', '3', String(need)], right: 2,
          why: `${pct(P.breadth)} of ${total} is ${num(P.breadth * total, 1)}, so at least ${floor} must rise. One bad stock does not scare the bot.`,
          before: () => { this.down.clear(); this.up.clear(); this.view1(); this.update(); this.math(''); },
        },
        controls: () => [
          row(button('Make one fall', () => this.push(1), true), button('As they were', () => { this.down.clear(); this.up.clear(); this.force = 0; this.windCtl?.set(0); this.update(); })), this.slot('tiles'),
          fold('Change them all together', this.windCtl = wind())],
        enter: (fresh) => { this.view1(); this.update(); if (fresh) this.curves.forEach((c, i) => c.draw({ dur: 0.9, delay: 0.3 + i * 0.07, owner: this })); },
      },
      {
        title: 'Two conditions, one switch',
        body: '<p>The market is healthy only if two things are true together: the [[benchmark]] is rising, <b>and</b> at least <span class="ask">40%</span> of the group rises with it.</p><p>Break one at a time.</p>',
        more: '<p>The [[regime]] is [[RISK_ON]] when the benchmark passes its own trend checks and breadth is at least 40%. Otherwise it is [[RISK_OFF]].</p>',
        controls: () => [segment('Benchmark', [['0', 'Rising'], ['1', 'Falling']], this.weak ? '1' : '0', (v) => { this.weak = v === '1'; this.update(0.4); }), wind(), this.slot('regime')],
        enter: () => { this.show(['switch']); this.update(0.9); this.frame({ box: [[-7.9, -3.6, 0], [7.9, 4.1, 1.2]], az: -17, el: 11, dur: 1.5 }); },
      },
      {
        title: 'The mood chooses the shelf',
        body: '<p>Healthy market: one [[core]] fund and up to three [[satellites]]. Weak market: up to three [[defensive]] instruments, or [[cash]].</p><p>Each bar is a score.</p>',
        more: '<p>At most four positions, and never more than two of the same group: a portfolio with four similar stocks is really one big bet. A favourable regime allows risk to be considered; it does not guarantee a rising market.</p>',
        guess: {
          ask: `One place is left. ${beaten.symbol} scores ${num(beaten.score, 0)}, ${last.symbol} scores ${num(last.score, 0)}. Who gets it?`, options: pair.map((c) => c.symbol), right: 1,
          why: `${beaten.symbol} has the better score, but two stocks of its group are already in. ${last.symbol} brings something different.`,
          before: () => { this.view3(); this.most = P.perGroup; this.setShelf('RISK_ON', 0.8, pair); this.math(''); },
        },
        controls: () => [segment('Market', [['RISK_ON', 'Healthy'], ['RISK_OFF', 'Weak']], this.shelf ?? 'RISK_ON', (v) => this.setShelf(v)), slider('At most from one group', { min: 1, max: 4, value: this.most, mark: P.perGroup }, (v) => { this.most = v; this.setShelf(this.shelf ?? 'RISK_ON'); }), this.slot('shelf')],
        enter: () => { this.view3(); this.setShelf(this.shelf ?? 'RISK_ON', 1); },
      },
    ];
    this.finish(1);
  }
  view1() { this.show(['tiles']); this.frame({ box: [[-8.2, -4.1, 0], [8.2, 4.2, 0]], az: -15, el: 8, dur: 1.5 }); }
  view3() { this.show(['shelves']); this.frame({ box: [[-7.8, -3.3, 0], [7.8, 4.3, 1.4]], az: -20, el: 13, dur: 1.5 }); }
  windOf(s) { return this.down.has(s) ? -0.9 : this.up.has(s) ? 0.9 : s === BENCHMARK ? (this.weak ? -0.45 : 0.12) : this.force; }
  push() { const up = this.now.list.filter((o) => o.ok && o.s !== BENCHMARK); if (up.length) { this.down.add(up.at(-1).s); this.update(); } }

  // Every price series again, with more or less wind behind it.
  update(dur = 0) {
    const now = this.now = mood(this.market, (s) => this.windOf(s)), { good, bench, breadth } = now, on = now.regime === 'RISK_ON', ok = now.list.map((o) => ({ ok: o.ok, p: o.p.slice(-VIS), b: o.slow.slice(-VIS) }));
    ok.forEach(({ ok: yes, p, b }, i) => {
      const [x, y] = this.at(i), thin = (a) => Array.from({ length: VIS / STEP }, (_, k) => a[k * STEP + STEP - 1]), a = thin(p), c = thin(b), [lo, hi] = range(a, c), s = scale(x - W / 2 + 0.1, y - H / 2 + 0.1, W - 0.2, H - 0.2, a.length, lo, hi, 0.02);
      this.curves[i].set(s.line(a)); this.curves[i].material.color.set(yes ? C.ok : C.faint); this.slows[i].set(s.line(c));
      this.tags[i].setText(this.names[i], this.down.has(this.names[i]) ? C.no : yes ? C.ink : C.dim);
    });
    this.plates.to((i, put) => { const [x, y] = this.at(i); put(x, y, -0.06, W, H, 0.02, this.down.has(this.names[i]) ? mix(DARK, NO, 0.22) : ok[i].ok ? mix(DARK, OK, 0.1) : DARK); }, { dur: 0 });
    const order = ok.map((o, i) => [o.ok, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map((o) => o[1]), w = 14 / ok.length;
    this.blocks.to((i, put) => { const k = order.indexOf(i), yes = ok[i].ok, z = yes ? 0.9 : 0.12; put(-7 + (k + 0.5) * w, -1.7, z / 2, w - 0.1, 0.95, z, yes ? OK : BLOCK); }, { dur, owner: this });
    this.share.setText(pct(breadth), breadth >= P.breadth ? C.ok : C.no).at(-7 + Math.max(0.9, good * w) - 0.1, -0.5, 0.4);
    const paint = (box, yes) => { box.line.material.color.set(yes ? C.ok : C.no); box.value.setText(yes ? 'true' : 'false', yes ? C.ok : C.no); };
    paint(this.boxB, bench); paint(this.boxA, breadth >= P.breadth);
    this.verdict.setText(on ? 'RISK_ON' : 'RISK_OFF', on ? C.ok : C.ask);
    this.tell('regime', on ? 'Both are true: the bot may look at growing stocks.' : !bench && breadth < P.breadth ? 'Neither is true. The market is clearly weak.' : bench ? 'The benchmark rises almost alone. Too few stocks follow it.' : 'Many stocks rise, but the benchmark does not. That is not enough.');
    this.tell('tiles', breadth >= P.breadth && bench ? 'Click a stock to make it fall. Click it again to bring it back.' : !bench ? `<span class="no">${BENCHMARK} is the [[benchmark]].</span> When it falls, the bot becomes careful at once, however many others rise.` : `<span class="no">Below ${pct(P.breadth)}.</span> Now the bot becomes careful, even if ${good} stocks are still rising.`);
    if (this.app.s === 0) this.math(`\\text{breadth} = \\frac{\\k{${good}}}{${ok.length}} = ${tpct(breadth)}`, `${good} out of ${ok.length} are rising. The limit is ${pct(P.breadth)}.`);
    else this.math(`${bench ? '\\k{\\text{true}}' : '\\n{\\text{false}}'} \\;\\wedge\\; \\big(${tnum(breadth)} \\ge \\q{0.40}\\big) \\;\\Rightarrow\\; \\text{RISK\\_${on ? 'ON' : 'OFF'}}`, `${good} out of ${ok.length} have a favourable trend. The benchmark is ${BENCHMARK}, one of them.`);
  }

  // ---- step 1
  at(i) { const r = Math.floor(i / 6); return [(i % 6 - (r === 2 ? 2 : 2.5)) * GX, 2.45 - r * GY]; }
  makeTiles() {
    const g = this.part('tiles'), pts = Array.from({ length: VIS / STEP }, (_, i) => [i, 0, 0]);
    this.curves = []; this.slows = []; this.tags = [];
    this.plates = this.cells(g, this.names.length, { lit: false });
    this.names.forEach((s, i) => {
      const [x, y] = this.at(i);
      this.outline(g, x - W / 2, y - H / 2, x + W / 2, y + H / 2, 0, { color: '#33363C' });
      this.slows.push(this.curve(g, pts, { color: '#6F5C93', width: 1.4 })); this.curves.push(this.curve(g, pts, { color: C.ok, width: 2.2 }));
      this.tags.push(this.text(g, s, x, y - H / 2 - 0.27, 0, { size: 0.28 }));
      if (s === BENCHMARK) this.text(g, 'benchmark', x, y + H / 2 + 0.2, 0, { size: 0.22, color: C.ask });
    });
  }

  // ---- step 2
  makeSwitch() {
    const g = this.part('switch');
    this.blocks = this.cells(g, this.names.length);
    this.share = this.text(g, ' ', 0, 0, 0, { size: 0.62 });
    const x = -7 + 14 * P.breadth;
    this.lines(g, [x, -2.5, 0.96, x, -0.95, 0.96], { color: C.ask, width: 2.4 });
    this.text(g, '40% threshold', x, -2.8, 0.96, { size: 0.32, color: C.ask });
    this.text(g, 'breadth: share with a favourable trend', -7, -3.5, 0.96, { size: 0.28, color: C.dim, align: 'left' });
    const box = (cx, name) => { this.text(g, name, cx, 3.45, 0, { size: 0.34, color: C.dim }); return { line: this.outline(g, cx - 1.9, 1.7, cx + 1.9, 3.05, 0, { width: 2 }), value: this.text(g, ' ', cx, 2.35, 0, { size: 0.5 }) }; };
    this.boxB = box(-5.0, 'benchmark trend OK'); this.boxA = box(-0.3, 'breadth ≥ 40%');
    this.text(g, 'and', -2.65, 2.38, 0, { size: 0.4, color: C.dim }); this.text(g, '→', 2.3, 2.38, 0, { size: 0.5, color: C.dim });
    this.verdict = this.text(g, ' ', 5.1, 2.35, 0, { size: 0.86, max: 4.6 });
  }

  // ---- step 3: the real selection on the invented market
  makeShelves() {
    const g = this.part('shelves'), m = this.market, by = (list, n) => list.map((s) => m.byName.get(s)).filter((c) => c?.eligible).sort((a, b) => b.score - a.score).slice(0, n);
    this.shelves = [['core', by(m.universe.core, 5), -6.9], ['satellites', by(m.universe.satellites, 9), -2.55], ['defensive', by(m.universe.defensive, 4), 5.4]];
    this.books = this.shelves.flatMap(([kind, list, x]) => list.map((c, i) => ({ c, kind, x: x + i * 0.8 })));
    this.shelfCells = this.cells(g, this.books.length);
    this.shelves.forEach(([kind, list, x]) => { this.text(g, kind, x - 0.3, 3.95, 0, { size: 0.36, color: C.dim, align: 'left' }); this.lines(g, [x - 0.4, -2, 0, x + list.length * 0.8 - 0.4, -2, 0]); });
    this.bookTags = this.books.map((b) => { const t = this.text(g, b.c.symbol, b.x + 0.12, -2.25, 0.85, { size: 0.28, align: 'right' }); t.rotation.z = 0.95; return t; });
    this.bookScores = this.books.map((b) => this.text(g, num(b.c.score, 0), b.x, -2 + b.c.score * 0.052 + 0.42, 0.8, { size: 0.24, color: C.dim }));
  }
  // `ask` holds the two stocks of the question: the answer is not shown yet.
  setShelf(regime, dur = 0.6, ask = null) {
    this.shelf = regime;
    const on = regime === 'RISK_ON', chosen = choose(this.market.byName, this.market.universe, regime, this.most), picked = new Set(ask ? chosen.filter((c) => !ask.includes(c)) : chosen);
    const active = (b) => (b.kind === 'defensive') !== on, last = Math.min(...chosen.filter((c) => !on || !this.market.universe.core.includes(c.symbol)).map((c) => c.score));
    const full = (b) => !ask && active(b) && !picked.has(b.c) && b.kind === 'satellites' && b.c.score > last;
    this.shelfCells.to((i, put) => { const b = this.books[i], h = b.c.score * 0.052, yes = picked.has(b.c); put(b.x, -2 + h / 2, yes ? 0.5 : 0, 0.58, h, 0.5, ask?.includes(b.c) ? ASK : yes ? OK : full(b) ? mix(BLOCK, NO, 0.7) : active(b) ? GREY : BLOCK); }, { dur, stagger: (i) => i * 0.03, owner: this });
    this.books.forEach((b, i) => this.bookTags[i].setText(b.c.symbol, ask?.includes(b.c) ? C.ask : picked.has(b.c) ? C.ink : C.dim));
    const skipped = this.books.filter(full).map((b) => b.c.symbol);
    this.tell('shelf', on ? (skipped.length ? `<span class="no">${skipped.join(', ')}</span>: a high score, but ${this.most === 1 ? 'one stock' : this.most + ' stocks'} of the same group ${this.most === 1 ? 'is' : 'are'} already in.` : 'Nobody is held back by the group rule: the best scores win.') : 'Only defensive instruments with a good trend can enter. If there are none, everything stays in cash.');
    const names = chosen.map((c) => c.symbol).join(', ') || 'cash';
    this.math(on ? `1 \\text{ core} + 3 \\text{ satellites} \\;\\to\\; \\k{\\text{${names}}}` : `\\le 3 \\text{ defensive} \\;\\to\\; \\k{\\text{${names}}}`, on ? (this.most === P.perGroup ? 'At most four positions, and two from the same group' : `The bot allows ${P.perGroup} from the same group. You allow ${this.most}.`) : 'A weak market narrows the choice, it does not force any buying');
  }

  targets() { return this.app.s === 0 ? [this.plates] : this.app.s === 2 ? [this.shelfCells] : this.app.s === 1 || this.app.s === 4 ? [this.blocks] : []; }
  canClick(hit) { return hit.object === this.plates && !this.app.asking; }
  click(hit) { const { s, ok } = this.now.list[hit.instanceId]; if (this.down.has(s)) this.down.delete(s); else if (this.up.has(s)) this.up.delete(s); else (ok ? this.down : this.up).add(s); this.update(); }
  hover(hit) {
    if (hit.object === this.plates) { const o = this.now.list[hit.instanceId]; return `<div class="w">${o.s}</div>${o.ok ? 'rising: all four checks are true' : this.down.has(o.s) ? 'you made it fall' : 'not rising: at least one check is false'}${this.app.asking ? '' : '<br>click to change it'}`; }
    if (hit.object === this.blocks) return `<div class="w">${this.names[hit.instanceId]}</div>`;
    const b = this.books[hit.instanceId]; return `<div class="w">${b.c.symbol}</div>score ${num(b.c.score, 1)}<br>group: ${b.c.group}`;
  }
}
