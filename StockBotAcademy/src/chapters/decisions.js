import { Chapter, col, mix, BLOCK, GREY, DATA, NO, ASK, OK } from './base.js';
import { unitSphere } from '../engine/actors.js';
import { C } from '../engine/colors.js';
import { slider, segment, int } from '../ui.js';

// Six gates in a row. Every ball is an instrument of the invented market, and stops where the bot's rules stop it.
const GATES = ['Discovery', 'Data and trend', 'Regime', 'Ranking', 'Weights and research', 'Broker and state'], GAP = 3, gx = (i) => (i - 2.5) * GAP;
const LABELS = ['Discovery', 'Data\nand trend', 'Regime', 'Ranking', 'Weights and\nresearch', 'Broker\nand state'];
const SLOTS = [];
for (let y = -7; y <= 7; y++) for (let z = -7; z <= 7; z++) SLOTS.push([y * 0.36, z * 0.36]);
SLOTS.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
const STORY = [
  'The day’s most active stocks go through the instrument checks. At most 40 enter the watchlist, next to the configured universes.',
  'They need 550 bars, enough price and liquidity, a favourable trend, and volatility and drawdown within the limits.',
  'The simulated market is in RISK_ON: core and satellites stay, the defensive ones wait.',
  'One core and up to three satellites, the first in the ranking. Never more than two from the same group.',
  'Risk decides how much they weigh. News research can only block new buying.',
  'Orders are sent only if a rebalance is due. The plan ends once fills and positions have been checked.',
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

    this.steps = [
      {
        body: '<p>Stock Bot is a long-term allocator. It reads completed daily bars, looks for trend and momentum, estimates risk and builds a plan.</p><p>A high score alone does not produce an order. Each ball is an invented stock: almost all of them stop before the end.</p>',
        controls: () => [this.slot('legend')],
        enter: () => {
          this.show(['flow']); this.mode = 'all'; this.run(0.8);
          this.tell('legend', 'Colours always mean the same thing: <span class="data">blue</span> for observed data, <span class="ok">green</span> for what passes, <span class="no">red</span> for what stops, <span class="ask">gold</span> for thresholds and choices, <span class="model">violet</span> for averages and estimates.');
          this.view(-32, 15);
          this.math(this.lesson.tex, `${int(this.items.length)} instruments go in, ${this.left[5]} reach the end`);
        },
      },
      {
        title: 'One filter at a time',
        body: '<p>Discovery, data, filters: first the bot decides which stocks can be evaluated. Then regime, ranking, model and risk produce the target weights.</p><p>News research can only block new buying.</p>',
        controls: () => [slider('Follow the flow', { min: 1, max: 6, value: this.gate ?? 4, format: (v) => GATES[v - 1] }, (v) => this.setGate(v)), this.slot('gate')],
        enter: () => { this.show(['flow']); this.mode = 'all'; this.view(-40, 13); this.setGate(this.gate ?? 4); },
      },
      {
        title: 'A high score is not enough',
        body: `<p>Follow only <span class="ask">${this.hero}</span>, first in the ranking. Any single check can stop it.</p><p>The broker receives orders only when a rebalance is due; the plan ends once fills and positions have been checked.</p>`,
        controls: () => [segment('What stops it?', [['6', 'Nothing'], ['1', 'Data'], ['2', 'Regime'], ['4', 'Research'], ['5', 'Broker']], String(this.block ?? 4), (v) => this.setBlock(+v)), this.slot('block')],
        enter: () => { this.show(['flow']); this.mode = 'hero'; this.view(-24, 11); this.setBlock(this.block ?? 4); },
      },
    ];
    this.finish(2);
  }

  view(az, el) { this.frame({ box: [[-9.4, -4.6, -2.8], [9, 4.4, 2.8]], az, el, dur: 1.6 }); }

  // Where everything is after `k` gates.
  place(k, o) {
    this.at = k;
    const n = {};
    this.balls.to((i, put) => {
      const it = this.items[i], hero = it.name === this.hero, stop = this.mode === 'hero' && hero ? this.block : it.stop;
      if (this.mode === 'hero' && !hero) return put(gx(it.stop) - 0.8, -2.7, 0, 0.001, 0.001, 0.001, BLOCK);
      if (stop < k) {
        const j = hero && this.mode === 'hero' ? 0 : it.floor;
        return put(gx(stop) - 0.45 - (j % 7) * 0.3, -2.72, (Math.floor(j / 7) - Math.floor((this.items.length - this.left[0]) / 14)) * 0.32 * (stop ? 0.9 : 1), ...(this.mode === 'hero' ? [0.32, 0.32, 0.32, NO] : [0.11, 0.11, 0.11, mix(GREY, NO, stop === k - 1 ? 0.75 : 0.25)]));
      }
      const s = SLOTS[(n.a = (n.a ?? -1) + 1)] || SLOTS.at(-1), r = this.mode === 'hero' ? 0.34 : it.stop > 3 && k > 3 ? 0.24 : 0.14;
      put(gx(k) - GAP / 2, s[0] * (k > 3 ? 1.7 : 1), s[1] * (k > 3 ? 1.7 : 1), r, r, r, hero && k > 0 ? ASK : k === 6 ? OK : DATA);
    }, { dur: 0.75, stagger: (i) => (i % 40) * 0.006, owner: this, ...o });
    this.frames.forEach((f, i) => f.material.color.set(i === k - 1 ? C.ink : '#4A4D54'));
  }

  labels(k) { this.counts.forEach((t, i) => t.setText(i < k ? (this.mode === 'hero' ? (i < this.block ? '✓' : i === this.block ? '✗' : ' ') : int(this.left[i])) : ' ', this.mode === 'hero' ? (i < this.block ? C.ok : C.no) : i === k - 1 ? C.ink : C.dim)); }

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
    this.tell('block', { 6: 'Every check passes: the order is sent, filled and verified.', 1: 'For example a missing bar or a broken trend: the stock does not even enter the ranking.', 2: 'In RISK_OFF the bot looks only at defensive instruments: the first satellite stays out.', 4: 'The news documents a material risk: no new buying, the capital stays in cash.', 5: 'Market closed, not enough cash or an unconfirmed order: the plan waits.' }[b]);
    this.math(b === 6 ? `\\text{first in the ranking} \\;\\wedge\\; \\k{\\text{every check}} \\;\\to\\; \\text{order}` : `\\text{first in the ranking} \\;\\wedge\\; \\n{\\text{one veto}} \\;\\to\\; \\text{no buying}`, 'The ranking is only one of the six steps');
  }

  targets() { return [this.balls]; }
  hover(hit) { const i = this.items[hit.instanceId]; return `<div class="w">${i.name}</div>${i.stop === 6 ? 'reaches the end' : 'stops at: ' + GATES[i.stop]}`; }
}
