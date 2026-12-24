import { Chapter, scale, range, mix, col, BLOCK, GREY, DATA, NO, ASK, OK, INK } from './base.js';
import { THREE } from '../engine/actors.js';
import { C } from '../engine/colors.js';
import { BENCHMARK } from '../model/market.js';
import { P, sma, trendAt } from '../model/bot.js';
import { slider, segment, pct, tpct, tnum, sign, num } from '../ui.js';

const VIS = 200, STEP = 4, W = 2.35, H = 1.5, GX = 2.75, GY = 2.55;

export class Regime extends Chapter {
  build() {
    this.names = this.market.primary; this.force = 0; this.weak = false;
    this.makeTiles(); this.makeSwitch(); this.makeShelves();
    const controls = () => [
      segment('Benchmark', [['0', 'Benchmark favorevole'], ['1', 'Benchmark debole']], this.weak ? '1' : '0', (v) => { this.weak = v === '1'; this.update(0.4); }),
      slider('Forza del mercato simulato', { min: -0.8, max: 0.6, step: 0.02, value: this.force, format: (v) => `${sign(v)} all’anno` }, (v) => { this.force = v; this.update(); }), this.slot('regime'),
    ];
    this.steps = [
      {
        body: '<p>Il bot non guarda un titolo da solo. Prima conta quanti titoli dell’<b>universo primario</b> hanno un trend favorevole: questa quota è la <b>breadth</b>.</p><p>Sono 17 titoli stabili, non quelli più attivi del giorno. In <span class="ok">verde</span> chi passa le quattro condizioni.</p>',
        controls: () => [slider('Forza del mercato simulato', { min: -0.8, max: 0.6, step: 0.02, value: this.force, format: (v) => `${sign(v)} all’anno` }, (v) => { this.force = v; this.update(); })],
        enter: () => {
          this.show(['tiles']); this.update();
          this.curves.forEach((c, i) => c.draw({ dur: 0.9, delay: 0.3 + i * 0.07, owner: this }));
          this.frame({ box: [[-8.2, -4.1, 0], [8.2, 4.2, 0]], az: -15, el: 8, dur: 1.5 });
        },
      },
      {
        title: 'Due condizioni, un interruttore',
        body: '<p>Il regime è RISK_ON quando il benchmark supera i propri controlli di trend <b>e</b> almeno il <span class="ask">40%</span> dei titoli dell’universo primario ha trend favorevole. Altrimenti è RISK_OFF.</p>',
        controls,
        enter: () => { this.show(['switch']); this.update(0.9); this.frame({ box: [[-7.9, -3.6, 0], [7.9, 4.1, 1.2]], az: -17, el: 11, dur: 1.5 }); },
      },
      {
        title: 'Il regime sceglie lo scaffale',
        body: '<p>RISK_ON seleziona un core ETF e fino a tre satelliti. RISK_OFF cerca fino a tre strumenti difensivi eleggibili oppure mantiene liquidità.</p><p>Un regime favorevole permette di valutare il rischio; non garantisce un mercato in crescita.</p>',
        controls: () => [segment('Regime', [['RISK_ON', 'RISK_ON'], ['RISK_OFF', 'RISK_OFF']], this.shelf ?? 'RISK_ON', (v) => this.setShelf(v)), this.slot('shelf')],
        enter: () => { this.show(['shelves']); this.frame({ box: [[-7.8, -3.3, 0], [7.8, 4.3, 1.4]], az: -20, el: 13, dur: 1.5 }); this.setShelf(this.shelf ?? 'RISK_ON', 1); },
      },
    ];
    this.finish(1);
  }

  // Every price series again, with more or less wind behind it.
  update(dur = 0) {
    let good = 0, bench = false;
    const ok = this.names.map((s) => {
      const base = this.market.frames.get(s).close, n = base.length, f = s === BENCHMARK ? (this.weak ? -0.45 : 0.12) : this.force, p = Float64Array.from(base.slice(n - 460), (v, i) => v * Math.exp((f * (i - 260)) / 252)), b = sma(p, 200), t = trendAt(p, sma(p, 50), b);
      if (s === BENCHMARK) bench = t.ok;
      good += t.ok;
      return { ok: t.ok, p: p.slice(-VIS), b: b.slice(-VIS) };
    });
    const breadth = good / ok.length, on = bench && breadth >= P.breadth;
    ok.forEach(({ ok: yes, p, b }, i) => {
      const [x, y] = this.at(i), thin = (a) => Array.from({ length: VIS / STEP }, (_, k) => a[k * STEP + STEP - 1]), a = thin(p), c = thin(b), [lo, hi] = range(a, c), s = scale(x - W / 2 + 0.1, y - H / 2 + 0.1, W - 0.2, H - 0.2, a.length, lo, hi, 0.02);
      this.curves[i].set(s.line(a)); this.curves[i].material.color.set(yes ? C.ok : C.faint); this.slows[i].set(s.line(c));
      this.tags[i].setText(this.names[i], yes ? C.ink : C.dim);
    });
    const order = ok.map((o, i) => [o.ok, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map((o) => o[1]), w = 14 / ok.length;
    this.blocks.to((i, put) => { const k = order.indexOf(i), yes = ok[i].ok, z = yes ? 0.9 : 0.12; put(-7 + (k + 0.5) * w, -1.7, z / 2, w - 0.1, 0.95, z, yes ? OK : BLOCK); }, { dur, owner: this });
    this.share.setText(pct(breadth), breadth >= P.breadth ? C.ok : C.no).at(-7 + Math.max(0.9, good * w) - 0.1, -0.5, 0.4);
    const paint = (box, yes) => { box.line.material.color.set(yes ? C.ok : C.no); box.value.setText(yes ? 'vero' : 'falso', yes ? C.ok : C.no); };
    paint(this.boxB, bench); paint(this.boxA, breadth >= P.breadth);
    this.verdict.setText(on ? 'RISK_ON' : 'RISK_OFF', on ? C.ok : C.ask);
    this.tell('regime', on ? 'Entrambe le condizioni sono vere.' : !bench && breadth < P.breadth ? 'Non è vera nessuna delle due.' : bench ? 'Il benchmark sale quasi da solo: troppo pochi titoli lo accompagnano.' : 'Molti titoli salgono, ma il benchmark no.');
    if (this.app.s === 0) this.math(`\\text{breadth} = \\frac{\\k{${good}}}{${ok.length}} = ${tpct(breadth)}`, `${good} titoli su ${ok.length} passano tutte e quattro le condizioni di trend`);
    else this.math(`${bench ? '\\k{\\text{vero}}' : '\\n{\\text{falso}}'} \\;\\wedge\\; \\big(${tnum(breadth)} \\ge \\q{0{,}40}\\big) \\;\\Rightarrow\\; \\text{RISK\\_${on ? 'ON' : 'OFF'}}`, `${good} titoli su ${ok.length} hanno trend favorevole. Il benchmark è ${BENCHMARK}, uno di loro.`);
  }

  // ---- step 1
  at(i) { const r = Math.floor(i / 6); return [(i % 6 - (r === 2 ? 2 : 2.5)) * GX, 2.45 - r * GY]; }
  makeTiles() {
    const g = this.part('tiles'), pts = Array.from({ length: VIS / STEP }, (_, i) => [i, 0, 0]);
    this.curves = []; this.slows = []; this.tags = [];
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
    this.text(g, 'soglia 40%', x, -2.8, 0.96, { size: 0.32, color: C.ask });
    this.text(g, 'breadth: titoli con trend favorevole', -7, -3.5, 0.96, { size: 0.28, color: C.dim, align: 'left' });
    const box = (cx, name) => { this.text(g, name, cx, 3.45, 0, { size: 0.34, color: C.dim }); return { line: this.outline(g, cx - 1.9, 1.7, cx + 1.9, 3.05, 0, { width: 2 }), value: this.text(g, ' ', cx, 2.35, 0, { size: 0.5 }) }; };
    this.boxB = box(-5.0, 'benchmark in trend'); this.boxA = box(-0.3, 'breadth ≥ 40%');
    this.text(g, 'e', -2.65, 2.38, 0, { size: 0.46, color: C.dim }); this.text(g, '→', 2.3, 2.38, 0, { size: 0.5, color: C.dim });
    this.verdict = this.text(g, ' ', 5.1, 2.35, 0, { size: 0.86, max: 4.6 });
  }

  // ---- step 3: the real selection on the invented market
  makeShelves() {
    const g = this.part('shelves'), m = this.market, by = (list, n) => list.map((s) => m.byName.get(s)).filter((c) => c?.eligible).sort((a, b) => b.score - a.score).slice(0, n);
    this.shelves = [['core', by(m.universe.core, 5), -6.9], ['satelliti', by(m.universe.satellites, 9), -2.55], ['difensivi', by(m.universe.defensive, 4), 5.4]];
    this.books = this.shelves.flatMap(([kind, list, x]) => list.map((c, i) => ({ c, kind, x: x + i * 0.8 })));
    this.shelfCells = this.cells(g, this.books.length);
    this.shelves.forEach(([kind, list, x]) => { this.text(g, kind, x - 0.3, 3.95, 0, { size: 0.36, color: C.dim, align: 'left' }); this.lines(g, [x - 0.4, -2, 0, x + list.length * 0.8 - 0.4, -2, 0]); });
    this.bookTags = this.books.map((b) => { const t = this.text(g, b.c.symbol, b.x + 0.12, -2.25, 0.85, { size: 0.28, align: 'right' }); t.rotation.z = 0.95; return t; });
    this.bookScores = this.books.map((b) => this.text(g, num(b.c.score, 0), b.x, -2 + b.c.score * 0.052 + 0.42, 0.8, { size: 0.24, color: C.dim }));
  }
  setShelf(regime, dur = 0.6) {
    this.shelf = regime;
    const on = regime === 'RISK_ON', plan = this.app.planFor(regime), picked = new Set(plan.chosen), groups = {};
    plan.chosen.forEach((c) => { groups[c.group] = (groups[c.group] || 0) + 1; });
    const active = (b) => (b.kind === 'difensivi') !== on, last = Math.min(...plan.chosen.filter((c) => !on || !this.market.universe.core.includes(c.symbol)).map((c) => c.score));
    const full = (b) => active(b) && !picked.has(b.c) && b.kind === 'satelliti' && b.c.score > last;
    this.shelfCells.to((i, put) => { const b = this.books[i], h = b.c.score * 0.052, yes = picked.has(b.c); put(b.x, -2 + h / 2, yes ? 0.5 : 0, 0.58, h, 0.5, yes ? OK : full(b) ? mix(BLOCK, NO, 0.7) : active(b) ? GREY : BLOCK); }, { dur, stagger: (i) => i * 0.03, owner: this });
    this.books.forEach((b, i) => this.bookTags[i].setText(b.c.symbol, picked.has(b.c) ? C.ink : C.dim));
    const skipped = this.books.filter(full).map((b) => b.c.symbol);
    this.tell('shelf', on ? `${skipped.length ? `<span class="no">${skipped.join(', ')}</span>: punteggio alto, ma il gruppo ha già due titoli. ` : ''}Le altezze sono i punteggi del ranking.` : 'Solo i difensivi in trend possono entrare. Se non ce ne sono, resta tutto liquido.');
    this.math(on ? `1 \\text{ core} + 3 \\text{ satelliti} \\;\\to\\; \\k{\\text{${plan.chosen.map((c) => c.symbol).join(', ')}}}` : `\\le 3 \\text{ difensivi} \\;\\to\\; \\k{\\text{${plan.chosen.map((c) => c.symbol).join(', ') || 'liquidità'}}}`, on ? 'Al massimo quattro posizioni e due titoli per gruppo' : 'Un mercato debole riduce le scelte, non obbliga a comprare');
  }

  targets() { return this.app.s === 2 ? [this.shelfCells] : this.app.s === 1 || this.app.s === 4 ? [this.blocks] : []; }
  hover(hit) {
    if (hit.object === this.blocks) return `<div class="w">${this.names[hit.instanceId]}</div>`;
    const b = this.books[hit.instanceId]; return `<div class="w">${b.c.symbol}</div>punteggio ${num(b.c.score, 1)}<br>gruppo: ${b.c.group}`;
  }
}
