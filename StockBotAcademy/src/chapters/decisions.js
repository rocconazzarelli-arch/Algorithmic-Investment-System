import { Chapter, col, mix, BLOCK, GREY, DATA, NO, ASK, OK } from './base.js';
import { unitSphere, THREE } from '../engine/actors.js';
import { C } from '../engine/colors.js';
import { slider, segment, int, pct } from '../ui.js';
import { choose, scoreCandidates, portfolioVol, mean, P } from '../model/bot.js';
import { portfolioOf, replay } from '../model/market.js';

// Six gates in a row. Every ball is an instrument of the invented market, and stops where the bot's rules stop it.
const GATES = ['Discovery', 'Data and trend', 'Regime', 'Ranking', 'Weights and research', 'Broker and state'], GAP = 3, gx = (i) => (i - 2.5) * GAP;
const LABELS = ['Discovery', 'Data\nand trend', 'Regime', 'Ranking', 'Weights and\nresearch', 'Broker\nand state'];
const SLOTS = [];
for (let y = -7; y <= 7; y++) for (let z = -7; z <= 7; z++) SLOTS.push([y * 0.36, z * 0.36]);
SLOTS.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
const STORY = [
  'Is it a normal company, among the most traded? At most 40 get in, next to a fixed list.',
  'Is there enough history, and is the price rising without wild swings?',
  'Is the whole market healthy? Today it is, so the [[defensive]] stocks step aside.',
  'Is it one of the best? One [[core]] fund and three [[satellites]] go on, never more than two of the same kind.',
  'How much money does it deserve, and does the news say stop? Nobody stops here today.',
  'Has the order really been carried out? The bot checks before saying “done”.',
];

export class Decisions extends Chapter {
  build() {
    const m = this.market, plan = m.plan, inWatch = new Set(m.found.watch.map((e) => e.id)), chosen = new Set(plan.chosen.filter((_, i) => plan.weights[i] > 0).map((c) => c.symbol));
    const stop = (s) => { // the gate where a symbol stops, 6 if none does
      const c = m.byName.get(s);
      return !c || !c.eligible ? 1 : m.universe.defensive.includes(s) ? 2 : !chosen.has(s) ? 3 : 6;
    };
    this.hero = m.ranking[0].symbol;
    this.items = [
      ...m.found.list.filter((a) => a.rank && !inWatch.has(a.id)).map((a) => ({ name: a.reject || 'company outside the first 40', stop: 0 })),
      ...m.symbols.map((s) => ({ name: s, stop: stop(s) })),
    ].sort((a, b) => b.stop - a.stop || (b.name === this.hero) - (a.name === this.hero));
    this.left = GATES.map((_, g) => this.items.filter((i) => i.stop > g).length);
    const fallen = {};
    for (const i of this.items) if (i.stop < 6) { i.floor = fallen[i.stop] = (fallen[i.stop] ?? -1) + 1; }

    const g = this.part('flow');
    this.frames = GATES.map((_, i) => {
      const x = gx(i);
      const line = this.lines(g, [x, -2.8, -2.8, x, 2.8, -2.8, x, 2.8, -2.8, x, 2.8, 2.8, x, 2.8, 2.8, x, -2.8, 2.8, x, -2.8, 2.8, x, -2.8, -2.8], { color: '#5A5D64', width: 1.4 });
      this.text(g, LABELS[i], x, LABELS[i].includes('\n') ? 3.85 : 3.6, 0, { size: 0.42, billboard: true });
      return line;
    });
    this.counts = GATES.map((_, i) => this.text(g, ' ', gx(i), -4.35, 0, { size: 0.5, billboard: true }));
    this.balls = this.cells(g, this.items.length, { geometry: unitSphere });
    this.place(0, { dur: 0 });

    // a sheet in each gate, so that it can be clicked
    this.sheets = GATES.map((_, i) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 5.6), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide })); p.position.set(gx(i), 0, 0); p.rotation.y = Math.PI / 2; p.userData.back = true; p.userData.gate = i; g.add(p); return p; });
    const total = this.items.length, end = this.left[5];

    this.steps = [
      {
        body: `<p>Think of a very strict club. ${total} invented stocks queue outside, and there are six doors. Each door asks one question.</p><p>Each ball is a stock.</p>`,
        more: '<p>Stock Bot is a long-term allocator. It reads completed daily prices, looks for trend and [[momentum]], estimates risk and builds a plan. A high score alone does not produce an order.</p>',
        guess: {
          ask: `${total} stocks go in. How many does the bot buy?`, options: ['Most of them', `About ${this.left[1]}`, `Only ${end}`], right: 2,
          why: `<b>${end}</b> reach the end. Most of the bot’s work is saying no.`,
          before: () => { this.show(['flow']); this.mode = 'all'; this.off = null; this.view(-32, 15); this.place(0, { dur: 0 }); this.labels(0); this.math(''); },
        },
        controls: () => [this.slot('legend')],
        enter: () => {
          this.show(['flow']); this.mode = 'all'; this.off = null; this.run(0.8);
          this.tell('legend', 'In the whole app: <span class="data">blue</span> is what we observe, <span class="ok">green</span> passes, <span class="no">red</span> stops, <span class="model">violet</span> is an average or an estimate. <span class="ask">Gold</span> is a limit, or something you can move. [[average|Words with dots]] explain themselves.');
          this.view(-32, 15);
          this.math(this.lesson.tex, `${int(total)} stocks go in, ${end} reach the end`);
        },
      },
      {
        title: 'One door at a time',
        body: '<p>Walk the stocks through yourself. Move the slider, or click a door.</p>',
        more: '<p>Discovery, data, filters: first the bot decides which stocks can be evaluated. Then regime, ranking, model and risk produce the target weights. News research can only block new buying.</p>',
        controls: () => [this.gateCtl = slider('Door', { min: 1, max: 6, value: this.gate ?? 1, format: (v) => GATES[v - 1] }, (v) => this.setGate(v)), this.slot('gate')],
        enter: () => { this.show(['flow']); this.mode = 'all'; this.off = null; this.view(-40, 13); this.setGate(this.gate ?? 1); },
      },
      {
        title: 'One “no” is enough',
        body: `<p><span class="ask">${this.hero}</span> has the best score of all. Choose what goes wrong and see where it stops.</p>`,
        more: '<p>The broker receives orders only when a rebalance is due; the plan ends once fills and positions have been checked.</p>',
        controls: () => [segment('What goes wrong?', [['6', 'Nothing'], ['1', 'Data'], ['2', 'Market'], ['4', 'News'], ['5', 'Broker']], String(this.block ?? 6), (v) => this.setBlock(+v)), this.slot('block')],
        enter: () => { this.show(['flow']); this.mode = 'hero'; this.off = null; this.view(-24, 11); this.setBlock(this.block ?? 6); },
      },
      {
        title: 'What if a door were missing?',
        body: '<p>The quickest way to learn what a part does is to take it away. Remove one door and look at who gets in.</p>',
        controls: () => [segment('Take away', [['-1', 'None'], ['0', 'Discovery'], ['1', 'Data'], ['2', 'Regime'], ['3', 'Ranking'], ['4', 'Weights'], ['5', 'Broker']], String(this.gone ?? -1), (v) => this.setOff(+v)), this.slot('off')],
        enter: () => { this.show(['flow']); this.mode = 'all'; this.view(-36, 14); this.setOff(this.gone ?? -1); },
      },
    ];
    this.finish(2);
  }

  // The same market with one door removed, worked out with the bot's own functions.
  without(g) {
    const m = this.market, plan = m.plan, stop = new Map(this.items.map((i) => [i.name, i.stop])), names = (list) => list.map((c) => c.symbol).join(', ');
    const list = (rule) => { const all = m.candidates.map((c) => ({ ...c })).filter(rule); return all; };
    if (g === 0) { const n = this.items.filter((i) => i.stop === 0), of = (k) => n.filter((i) => i.name === k).length; return { move: (i) => (i.stop === 0 ? 1 : i.stop), text: `${n.length} more names would go through, among them ${of('ETF or fund')} funds and ${of('leveraged product')} [[leveraged]] products. The next doors would have to stop them all.`, eq: `${this.left[0]} \\to \\n{${this.items.length}}`, sub: 'names to analyse' }; }
    if (g === 1) {
      const all = list(() => true).map((c) => ({ ...c, eligible: true })); scoreCandidates(all);
      const picked = choose(new Map(all.map((c) => [c.symbol, c])), m.universe, 'RISK_ON'), bad = picked.filter((c) => !m.byName.get(c.symbol).eligible), set = new Set(picked.map((c) => c.symbol));
      return { move: (i) => (i.stop < 1 || !m.byName.get(i.name) ? i.stop : set.has(i.name) ? 6 : m.universe.defensive.includes(i.name) ? 2 : 3), text: `${all.length - m.ranking.length} weaker stocks would enter the ranking, and <span class="no">${names(bad)}</span> would be bought. Its [[volatility]] is ${pct(bad[0]?.vol ?? 0)}: the limit is ${pct(P.maxVol)}.`, eq: `\\text{bought: } \\text{${picked.map((c) => (bad.includes(c) ? '} \\n{\\text{' + c.symbol + '}} \\text{' : c.symbol)).join(', ')}}`, sub: 'chosen without looking at the trend or the swings' };
    }
    if (g === 2) { this.weakDays ??= replay(m).filter((e) => e.regime === 'RISK_OFF').length; return { move: (i) => (i.stop === 2 ? 3 : i.stop), text: `Today the market is healthy, so almost nothing changes. But in the last invented year it was weak on <span class="no">${this.weakDays} days</span>. Without this door the bot would have looked for growing stocks on those days too.`, eq: `\\n{${this.weakDays}} \\text{ weak days out of } 252`, sub: 'the door matters when things go badly' }; }
    if (g === 3) {
      const all = list((c) => c.eligible).map((c) => ({ ...c, score: 0 })), picked = choose(new Map(all.map((c) => [c.symbol, c])), m.universe, 'RISK_ON'), set = new Set(picked.map((c) => c.symbol)), avg = (l) => mean(l.map((c) => m.byName.get(c.symbol).score));
      return { move: (i) => (i.stop < 3 ? i.stop : set.has(i.name) ? 6 : 3), text: `The bot would take the first names on the list: <span class="no">${names(picked)}</span>. Their average score is ${int(avg(picked))} instead of ${int(avg(plan.chosen))}.`, eq: `\\text{average score } \\k{${int(avg(plan.chosen))}} \\to \\n{${int(avg(picked))}}`, sub: 'first come, first served' };
    }
    if (g === 4) { const v = portfolioVol(plan.chosen.map(() => 0.25), plan.cov); return { move: (i) => i.stop, text: `The same ${plan.chosen.length} stocks, a quarter of the money each and nothing kept in [[cash]]. The portfolio would swing <span class="no">${pct(v)}</span> a year instead of ${pct(plan.finalVol)}.`, eq: `\\k{${int(plan.finalVol * 100)}\\%} \\to \\n{${int(v * 100)}\\%}`, sub: 'how much the portfolio swings in a year' }; }
    if (g === 5) { const w = plan.weights[plan.chosen.findIndex((c) => c.symbol === this.hero)]; return { move: (i) => i.stop, text: `If the network failed, the bot would send the order again without checking. ${this.hero} would be bought twice: <span class="no">${pct(2 * w)}</span> of the money instead of ${pct(w)}.`, eq: `${int(w * 100)}\\% + ${int(w * 100)}\\% = \\n{${int(2 * w * 100)}\\%}`, sub: 'the same order, sent twice' }; }
    return { move: (i) => i.stop, text: 'All six doors are in place.', eq: `${this.items.length} \\to \\k{${this.left[5]}}`, sub: 'stocks in, stocks bought' };
  }
  setOff(g) {
    this.gone = g;
    const o = this.without(g); this.off = g < 0 ? null : { gate: g, move: o.move };
    this.place(6); this.labels(6);
    this.tell('off', o.text); this.math(o.eq, o.sub);
  }
  stopOf(it) { return this.off ? this.off.move(it) : it.stop; }

  view(az, el) { this.frame({ box: [[-9.4, -4.6, -2.8], [9, 4.4, 2.8]], az, el, dur: 1.6 }); }

  // Where everything is after `k` gates.
  place(k, o) {
    this.at = k;
    const n = {};
    this.balls.to((i, put) => {
      const it = this.items[i], hero = it.name === this.hero, stop = this.mode === 'hero' && hero ? this.block : this.stopOf(it), sneaked = this.off && stop > it.stop;
      if (this.mode === 'hero' && !hero) return put(gx(it.stop) - 0.8, -2.7, 0, 0.001, 0.001, 0.001, BLOCK);
      if (stop < k) {
        const j = hero && this.mode === 'hero' ? 0 : it.floor;
        return put(gx(stop) - 0.45 - (j % 7) * 0.3, -2.72, (Math.floor(j / 7) - Math.floor((this.items.length - this.left[0]) / 14)) * 0.32 * (stop ? 0.9 : 1), ...(this.mode === 'hero' ? [0.32, 0.32, 0.32, NO] : [0.11, 0.11, 0.11, mix(GREY, NO, sneaked ? 1 : stop === k - 1 ? 0.75 : 0.25)]));
      }
      const s = SLOTS[(n.a = (n.a ?? -1) + 1)] || SLOTS.at(-1), r = this.mode === 'hero' ? 0.34 : it.stop > 3 && k > 3 ? 0.24 : 0.14;
      put(gx(k) - GAP / 2, s[0] * (k > 3 ? 1.7 : 1), s[1] * (k > 3 ? 1.7 : 1), r, r, r, sneaked || (this.off && this.off.gate > 3) ? NO : hero && k > 0 ? ASK : k === 6 ? OK : DATA);
    }, { dur: 0.75, stagger: (i) => (i % 40) * 0.006, owner: this, ...o });
    this.frames.forEach((f, i) => { const gone = this.off?.gate === i; f.material.color.set(gone ? '#1E2024' : i === k - 1 ? C.ink : '#4A4D54'); });
  }

  labels(k) { this.counts.forEach((t, i) => t.setText(i < k ? (this.mode === 'hero' ? (i < this.block ? '✓' : i === this.block ? '✗' : ' ') : int(this.off ? this.items.filter((it) => this.stopOf(it) > i).length : this.left[i])) : ' ', this.mode === 'hero' ? (i < this.block ? C.ok : C.no) : this.off?.gate === i ? C.no : i === k - 1 ? C.ink : C.dim)); }

  run(delay, to = 6) {
    this.place(0, { dur: 0 }); this.labels(0);
    for (let k = 1; k <= to; k++) this.after(delay + (k - 1) * 0.95, () => { this.place(k); this.labels(k); });
  }

  setGate(v) {
    this.gate = v;
    this.place(v); this.labels(v);
    this.tell('gate', STORY[v - 1]);
    const before = v > 1 ? this.left[v - 2] : this.items.length;
    this.math(`\\text{${GATES[v - 1]}}: \\quad ${before} \\;\\to\\; \\k{${this.left[v - 1]}}`, before === this.left[v - 1] ? 'In this example nobody stops here' : `${before - this.left[v - 1]} stocks stop at this step`);
  }

  setBlock(b) {
    this.block = b;
    this.run(0.2, Math.min(6, b + 1));
    this.tell('block', { 6: 'Every door opens: the order is sent, carried out and checked.', 1: 'One day of prices is missing, or the trend has broken. The stock does not even enter the ranking.', 2: 'The whole market turns weak. The bot looks only at defensive instruments, and the best growing stock stays out.', 4: 'An article documents a serious problem. No new money: it stays in cash.', 5: 'Market closed, not enough cash, or an order without an answer. The plan waits.' }[b]);
    this.math(b === 6 ? `\\text{first in the ranking} \\;\\wedge\\; \\k{\\text{every check}} \\;\\to\\; \\text{order}` : `\\text{first in the ranking} \\;\\wedge\\; \\n{\\text{one veto}} \\;\\to\\; \\text{no buying}`, 'The ranking is only one of the six steps');
  }

  targets() { return [this.balls, ...this.sheets]; }
  canClick(hit) { return this.app.s === 1 && hit.object.userData.gate !== undefined; }
  click(hit) { const v = hit.object.userData.gate + 1; this.gateCtl?.set(v); this.setGate(v); }
  hover(hit) {
    if (hit.object.userData.gate !== undefined) return this.app.s === 1 ? `<div class="w">${GATES[hit.object.userData.gate]}</div>click to walk up to this door` : null;
    const i = this.items[hit.instanceId], s = this.stopOf(i); return `<div class="w">${i.name}</div>${s === 6 ? 'gets to the end' : 'stops at: ' + GATES[s]}`;
  }
}
