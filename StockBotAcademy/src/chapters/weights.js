import { Chapter, col, mix, BLOCK, GREY, NO, ASK, OK, INK } from './base.js';
import { C, SHADES } from '../engine/colors.js';
import { P, sizeTargets, portfolioVol } from '../model/bot.js';
import { slider, segment, chips, mixer, fold, table, num, tnum, pct, tpct } from '../ui.js';

const STAGES = ['the calmer, the bigger', '35% cap', '5% minimum', 'risk check'], W = 13.6, X0 = -6.8;

export class Weights extends Chapter {
  build() {
    this.regime = 'RISK_ON'; this.ks = [1, 0.6, 1, 1]; this.scene = 0; this.own = {}; this.who = 1; this.rules = { cap: true, floor: true, check: true }; // step 2 starts with calmer titles, so that the 35% cap has work to do
    this.rho = 'reale';
    this.makeTowers(); this.makeBars(); this.makeCity(); this.makeMine();
    const vol = (i) => slider('Make every stock swing more or less', { min: 0.4, max: 2.5, step: 0.05, value: this.ks[i], format: (v) => '×' + num(v, 2) }, (v) => { this.ks[i] = v; this.redraw(); });
    const reg = () => fold('What if the market is weak?', segment('Market', [['RISK_ON', 'Healthy'], ['RISK_OFF', 'Weak']], this.regime, (v) => { this.regime = v; this.who = 0; this.swingBox?.replaceChildren(...(this.scene ? [] : this.swingCtls())); this.redraw(0.6); }));
    this.steps = [
      {
        body: '<p>Four stocks are chosen. How much money does each one get? It depends on how much its price swings: its [[volatility]], in <span class="no">red</span>.</p>',
        more: '<p>The initial size of a position is inversely proportional to its volatility. Behind each red block stands its inverse: the height of the back row decides the [[weight]].</p>',
        guess: {
          ask: 'One stock is calm, the others swing three times as much. Who gets more money?', options: ['The calm one', 'The ones that swing', 'All the same'], right: 0,
          why: 'The bot wants every position to shake the portfolio by about the same amount. So the calm one gets more.',
          before: () => { this.view1(); this.own = {}; this.setTowers(0.8, true); this.math(''); },
        },
        controls: () => { const box = this.swingBox = Object.assign(document.createElement('div'), { className: 'ctl pair' }); box.replaceChildren(...this.swingCtls()); return [box, this.slot('inverse'), reg()]; },
        enter: () => { this.view1(); this.setTowers(1); },
      },
      {
        title: 'Rules that keep it safe',
        body: '<p>The first line is the ideal split. Then three safety rules correct it, one line at a time.</p><p><b>Switch a rule off</b> and see what it was protecting you from.</p>',
        more: '<p>At most <span class="ask">35%</span> per position, 4 positions, 2 per group and at least 10% in cash. Weights below <span class="ask">5%</span> are dropped. The invested capital starts from 90% (80% in [[RISK_OFF]]) and is reduced if the average volatility is above the 15% target. The rest stays in cash.</p>',
        controls: () => [this.ruleCtl = chips('Rules', [['cap', '35% cap', this.rules.cap], ['floor', '5% minimum', this.rules.floor], ['check', 'Risk check', this.rules.check]], (k, v) => { this.rules[k] = v; this.setBars(0.5); }), vol(1), this.slot('bars'), reg()],
        enter: () => { this.scene = 1; this.show(['bars']); this.frame({ box: [[-7.3, -3.9, 0], [7.3, 4.2, 0.6]], az: -13, el: 9, dur: 1.5 }); this.setBars(1); },
      },
      {
        title: 'Stocks move together',
        body: '<p>If you own an umbrella shop and an ice-cream shop, one of them always works. Stocks can balance each other too.</p>',
        more: '<p>The risk of a portfolio is not the sum of the risks. Each tower is the contribution of a <b>pair</b> of stocks, computed on 252 aligned returns: that table is the [[covariance]]. If they all move together, the towers off the diagonal grow. If the total is above the target, the weights go down.</p>',
        guess: {
          ask: 'You own four stocks that swing. When is the whole calmer than its pieces?', options: ['When they all move together', 'When each goes its own way'], right: 1,
          why: 'When one falls while another rises, part of the shaking cancels out. This is diversification.',
          before: () => { this.view3(); this.rho = 'reale'; this.setCity(0.9); this.math(''); },
          after: () => { this.view3(); this.rho = '0'; this.rhoCtl?.set('0'); this.setCity(1); },
        },
        controls: () => [this.rhoCtl = segment('How do they move?', [['0', 'Each its own way'], ['reale', 'As simulated'], ['1', 'All together']], this.rho, (v) => { this.rho = v; this.redraw(0.6); }), this.slot('city'), fold('Change how much they swing', vol(2))],
        enter: () => { this.view3(); this.setCity(1); },
      },
      {
        title: 'Now split the money yourself',
        body: '<p>Same four invented stocks. <b>Drag the cuts</b> and try to invest more than the bot without swinging more than <span class="ask">15%</span>.</p>',
        more: '<p>The swings are computed with the same covariance the bot uses. It is an exercise on invented prices, not a suggestion on how to invest.</p>',
        controls: () => { const p = this.botPlan(); this.mine ??= this.even(p); return [this.mineCtl = mixer('Your portfolio', [...p.names.map((name, i) => ({ name, color: SHADES[i], value: this.mine[i], ink: i > 2 ? '#f2f1ec' : '#111' })), { name: 'cash', color: C.block, value: this.mine[4], ink: '#a5a7ad' }], (v) => { this.mine = v; this.setMine(); }), this.slot('mine')]; },
        enter: () => { this.scene = 3; this.regime = 'RISK_ON'; this.show(['mine']); this.frame({ box: [[-7.3, -3.7, 0], [7.3, 4.1, 0.6]], az: -11, el: 8, dur: 1.5 }); this.mine ??= this.even(this.botPlan()); this.setMine(0.9); },
      },
    ];
    this.finish(1);
  }
  view1() { this.scene = 0; this.show(['towers']); this.frame({ box: [[-6.6, -3, -2.4], [6.6, 3.7, 1.4]], az: -26, el: 17, dur: 1.5 }); }
  view3() { this.scene = 2; this.show(['city']); this.frame({ box: [[-4.6, -2.6, -4.2], [4.6, 3.4, 4.2]], az: -34, el: 28, dur: 1.5 }); }
  // Pick a stock, then change how much it swings: the same as dragging its red block.
  swingCtls() {
    const p = this.plan, i = Math.min(this.who, p.names.length - 1), real = this.app.planFor(this.regime).chosen[i].vol;
    return [segment('Change one stock', p.names.map((n, k) => [String(k), n]), String(i), (v) => { this.who = +v; this.swingBox.replaceChildren(...this.swingCtls()); this.setTowers(0); }), this.swingCtl = slider(`How much ${p.names[i]} swings in a year`, { min: 0.01, max: 0.65, step: 0.01, value: p.vols[i], mark: real, home: 'real', format: (v) => pct(v) }, (v) => { this.own[p.names[i]] = v; this.setTowers(0); })];
  }

  get k() { return this.ks[this.scene]; }
  get plan() {
    const p = this.app.planFor(this.regime), vols = p.chosen.map((c) => (this.scene === 0 && this.own[c.symbol]) || c.vol * this.k), rho = this.scene === 2 ? this.rho : 'reale';
    const sd = p.cov.map((r, i) => Math.sqrt(r[i])), cov = p.cov.map((r, i) => r.map((v, j) => (rho === 'reale' || i === j ? v : sd[i] * sd[j] * +rho) * this.k ** 2));
    return { names: p.chosen.map((c) => c.symbol), vols, cov, ...sizeTargets(vols, cov, this.regime, this.scene === 1 ? { cap: this.rules.cap ? P.cap : 1, minWeight: this.rules.floor ? P.minWeight : 0, check: this.rules.check } : {}) };
  }
  redraw(dur = 0) { [() => this.setTowers(dur), () => this.setBars(dur), () => this.setCity(dur), () => this.setMine(dur)][this.scene](); }

  // ---- step 1
  makeTowers() {
    const g = this.part('towers');
    this.lines(g, [-6.4, -2.4, 0.6, 6.4, -2.4, 0.6, -6.4, -2.4, -1.4, 6.4, -2.4, -1.4]);
    this.towers = this.cells(g, 8);
    this.vgrips = [0, 1, 2, 3].map((i) => this.handle(g, { axis: 'y', start: () => { if (this.who !== i) { this.who = i; this.swingBox?.replaceChildren(...this.swingCtls()); this.setTowers(0); } }, move: (_, y) => { const v = Math.max(0.01, Math.min(0.65, Math.round(((y + 2.4 - 0.06) / 4.6) * 100) / 100)); this.own[this.plan.names[i]] = v; this.swingCtl?.set(v); this.setTowers(0); } }));
    this.tn = Array.from({ length: 4 }, () => this.text(g, ' ', 0, -2.8, 1.1, { size: 0.4 })); this.tv = Array.from({ length: 4 }, () => this.text(g, ' ', 0, 0, 1.0, { size: 0.34, color: C.ink })); this.ti = Array.from({ length: 4 }, () => this.text(g, ' ', 0, 0, -1.0, { size: 0.42 }));
  }
  setTowers(dur, asking = false) {
    const p = this.plan, n = p.names.length, x = (i) => (i - (n - 1) / 2) * 3, floor = Math.max(...p.vols.map((v) => 1 / Math.max(v, 0.05)));
    const hv = (i) => 0.06 + p.vols[i] * 4.6, hi = (i) => 0.06 + (1 / Math.max(p.vols[i], 0.05) / floor) * 5;
    this.towers.to((k, put) => { const i = k % 4, back = k > 3; if (i >= n || (back && asking)) return put(i < n ? x(i) : 0, -2.4, back ? -1.4 : 0, 0.001, 0.001, 0.001, BLOCK); const h = back ? hi(i) : hv(i); put(x(i), -2.4 + h / 2, back ? -1.4 : 0.6, 0.95, h, 0.95, back ? col(SHADES[i]) : NO); }, { dur, stagger: dur > 0.7 ? (k) => (k > 3 ? 0.9 : 0) + (k % 4) * 0.1 : null, owner: this });
    for (let i = 0; i < 4; i++) { const on = i < n; this.tn[i].setText(on ? p.names[i] : ' ').at(on ? x(i) : 0, -2.8, 1.1); this.tv[i].setText(on ? pct(p.vols[i], p.vols[i] < 0.02 ? 1 : 0) : ' ').at(on ? x(i) : 0, -2.4 + (on ? -0.92 : 0), 1.1); this.vgrips[i].on = this.vgrips[i].visible = on && !asking; if (on) this.vgrips[i].put(x(i), -2.4 + hv(i), 1.15); this.ti[i].setText(on && !asking ? pct(p.raw[i]) : ' ').at(on ? x(i) : 0, -2.4 + (on ? hi(i) : 0) + 0.62, -0.9); }
    const w = p.names.indexOf(p.names[Math.min(this.who, n - 1)]);
    this.tell('inverse', `Drag a <span class="ask">gold point</span>. ${p.names[w]} gets <strong>${pct(p.raw[w], 1)}</strong> of the money. ${p.vols.some((v) => v < 0.05) ? 'Below 5% counts as 5%: nobody receives an infinite weight.' : p.invested < p.base - 0.001 ? `They swing a lot, so ${pct(1 - p.invested)} stays in cash.` : ''}`);
    this.math(`w_i = \\frac{1/\\n{\\sigma_i}}{\\sum_j 1/\\n{\\sigma_j}} \\times ${tpct(p.invested, 1)} \\qquad w_{\\text{${p.names[w]}}} = ${tpct(p.raw[w], 1)}`, 'σ is how much a stock swings. The numbers at the back are the weights before the safety rules.');
  }

  // ---- step 2: one bar for each rule
  makeBars() {
    const g = this.part('bars');
    this.rowY = (r) => 2.75 - r * 1.75;
    this.segs = this.cells(g, 20);
    this.stageText = STAGES.map((s, r) => this.text(g, `${r + 1}. ${s}`, X0, this.rowY(r) + 0.62, 0, { size: 0.3, color: r === 3 ? C.ink : C.dim, align: 'left' }));
    this.segText = Array.from({ length: 20 }, () => this.text(g, ' ', 0, 0, 0.62, { size: 0.3 }));
    [0, 0.25, 0.5, 0.75, 1].forEach((v) => this.text(g, pct(v), X0 + v * W, -3.55, 0, { size: 0.28, color: C.dim }));
  }
  setBars(dur) {
    const p = this.plan, n = p.names.length, stage = [p.raw, p.capped, p.kept, p.weights], live = [true, this.rules.cap, this.rules.floor, this.rules.check];
    this.stageText.forEach((t, r) => t.setText(`${r + 1}. ${STAGES[r]}${live[r] ? '' : ', switched off'}`, live[r] ? (r === 3 ? C.ink : C.dim) : C.no));
    const spot = (k) => { const r = Math.floor(k / 5), i = k % 5, w = stage[r]; let a = 0; for (let j = 0; j < Math.min(i, n); j++) a += w[j]; return { r, i, a, w: i === 4 ? 1 - w.reduce((s, v) => s + v, 0) : i < n ? w[i] : 0, a4: w.reduce((s, v) => s + v, 0) }; };
    this.segs.to((k, put) => { const { r, i, a, w, a4 } = spot(k), from = i === 4 ? a4 : a, l = Math.max(0.001, w * W - 0.04); put(X0 + from * W + l / 2, this.rowY(r), 0.25, l, w > 0 ? 0.72 : 0.001, r === 3 ? 0.55 : 0.3, i === 4 ? BLOCK : r === 0 && w > P.cap + 1e-9 ? NO : r === 1 && w > 0 && w < P.minWeight ? NO : col(SHADES[i])); }, { dur, stagger: dur > 0.7 ? (k) => Math.floor(k / 5) * 0.45 : null, owner: this });
    this.segText.forEach((t, k) => { const { r, i, a, w, a4 } = spot(k), from = i === 4 ? a4 : a, room = w * W, name = i === 4 ? 'cash ' : p.names[i] + ' '; t.setText(room > 1.95 ? name + pct(w) : room > 0.62 ? pct(w) : ' ', i === 4 ? C.dim : i > 2 ? C.ink : '#111').at(X0 + (from + w / 2) * W, this.rowY(r), 0.6); });
    const big = Math.max(...p.weights), who = p.names[p.weights.indexOf(big)], small = p.weights.filter((w) => w > 0 && w < P.minWeight), saw = [];
    if (!this.rules.cap && big > P.cap + 1e-9) saw.push(`<span class="no">${who} takes ${pct(big)}.</span> If it goes wrong, a big part of the money goes with it.`);
    if (!this.rules.floor && small.length) saw.push(`<span class="no">${small.length} tiny ${small.length > 1 ? 'positions stay' : 'position stays'}.</span> Too small to matter, but still to be traded.`);
    if (!this.rules.check && p.finalVol > P.targetVol + 1e-9) saw.push(`<span class="no">The portfolio swings ${pct(p.finalVol, 1)}</span>, above the 15% target.`);
    this.tell('bars', saw.length ? saw.join('<br>') : `Biggest position ${pct(big)}, cash ${pct(p.cash)}, swings ${pct(p.finalVol, 1)} a year.${Object.values(this.rules).every(Boolean) ? '' : ' With these swings the missing rule makes no difference. Move the slider.'}`);
    this.math(`\\text{invested} = ${tnum(p.base)} \\times \\min\\!\\Big(1,\\, \\frac{\\q{0.15}}{${tnum(p.avg)}}\\Big) = ${tpct(p.invested, 1)} \\;\\to\\; ${tpct(1 - p.cash, 1)}`, p.cash > 0.101 ? `The strategy does not force exposure: ${pct(p.cash)} stays in cash` : 'Only the 10% minimum stays in cash');
  }

  // ---- step 3: the variance, pair by pair
  makeCity() {
    const g = this.part('city');
    this.city = this.cells(g, 16); this.ca = Array.from({ length: 4 }, () => this.text(g, ' ', 0, 0, 0, { size: 0.4 })); this.cb = Array.from({ length: 4 }, () => this.text(g, ' ', 0, 0, 0, { size: 0.4 }));
    for (const t of [...this.ca, ...this.cb]) t.rotation.x = -Math.PI / 2;
    this.ctext = Array.from({ length: 16 }, () => this.text(g, ' ', 0, 0, 0, { size: 0.3, billboard: true }));
  }
  setCity(dur) {
    const p = this.plan, n = p.names.length, w = p.kept, S = 1.7, at = (i) => (i - (n - 1) / 2) * S, part = (i, j) => w[i] * w[j] * p.cov[i][j], total = p.vol ** 2, big = Math.max(1e-9, ...w.map((_, i) => part(i, i))), ref = Math.max(big, 0.0035 * this.k ** 2);
    const h = (i, j) => 0.05 + (part(i, j) / ref) * 4.2;
    this.city.to((k, put) => { const i = k % 4, j = Math.floor(k / 4); if (i >= n || j >= n) return put(0, -2.4, 0, 0.001, 0.001, 0.001, BLOCK); const y = h(i, j); put(at(i), -2.4 + y / 2, at(j), S - 0.12, y, S - 0.12, i === j ? NO : mix(BLOCK, NO, 0.55)); }, { dur, stagger: dur > 0.7 ? (k) => (k % 5 ? 0.6 : 0) + (k % 4) * 0.05 : null, owner: this });
    this.ctext.forEach((t, k) => { const i = k % 4, j = Math.floor(k / 4), on = i < n && j < n; t.setText(on ? pct(part(i, j) / (total || 1)) : ' ').at(on ? at(i) : 0, on ? -2.4 + h(i, j) + 0.3 : 0, on ? at(j) : 0); });
    for (let i = 0; i < 4; i++) { const on = i < n; this.ca[i].setText(on ? p.names[i] : ' ').at(on ? at(i) : 0, -2.38, ((n - 1) / 2) * S + 1.35); this.cb[i].setText(on ? p.names[i] : ' ').at(-((n - 1) / 2) * S - 1.75, -2.38, on ? at(i) : 0); }
    const over = p.vol > P.targetVol, solo = w.reduce((s, v, i) => s + v * Math.sqrt(p.cov[i][i]), 0);
    this.tell('city', `One by one the swings add up to ${pct(solo, 1)}. Together they make <strong>${pct(p.vol, 1)}</strong>: ${solo - p.vol > 0.0005 ? 'the difference is the part that cancels out' : 'nothing cancels out'}.`);
    this.math(`\\sigma_{\\text{portfolio}} = \\sqrt{w^{\\mathsf T}\\,\\Sigma\\,w} = ${over ? '\\n' : '\\k'}{${tpct(p.vol, 1)}} ${over ? '>' : '\\le'} \\q{15\\%}`, over ? `The weights are multiplied by ${num(p.reduction)}` : 'Below the target: no reduction. The percentages on the towers are shares of the variance.');
  }

  // ---- step 4: the reader's own split, next to the bot's
  botPlan() { const p = this.app.planFor('RISK_ON'); return { ...p, names: p.chosen.map((c) => c.symbol) }; }
  even(p) { return [...p.names.map(() => 0.9 / p.names.length), 0.1]; }
  makeMine() {
    const g = this.part('mine');
    this.mrows = this.cells(g, 10); this.mnames = ['you', 'the bot'].map((s, r) => this.text(g, s, X0, 3.3 - r * 1.75, 0, { size: 0.36, color: r ? C.dim : C.ink, align: 'left' }));
    this.mtext = Array.from({ length: 10 }, () => this.text(g, ' ', 0, 0, 0.62, { size: 0.3 }));
    this.text(g, 'how much the whole portfolio swings in a year', X0, -0.75, 0, { size: 0.32, color: C.dim, align: 'left' });
    this.gauge = this.cells(g, 2); this.gK = W / 0.4; const x = X0 + P.targetVol * this.gK;
    this.lines(g, [x, -1.05, 0.5, x, -3.1, 0.5], { color: C.ask, width: 2.4 }); this.text(g, '15% target', x, -3.4, 0.5, { size: 0.3, color: C.ask });
    this.gtext = [0, 1].map(() => this.text(g, ' ', 0, 0, 0.5, { size: 0.36, align: 'left' }));
  }
  setMine(dur = 0) {
    const p = this.botPlan(), rows = [this.mine, [...p.weights, p.cash]], y = (r) => 2.55 - r * 1.75, vol = [portfolioVol(this.mine.slice(0, 4), p.cov), p.finalVol];
    const at = (k) => { const r = Math.floor(k / 5), i = k % 5; return { r, i, a: rows[r].slice(0, i).reduce((s, v) => s + v, 0), w: rows[r][i] }; };
    this.mrows.to((k, put) => { const { r, i, a, w } = at(k), l = Math.max(0.001, w * W - 0.04); put(X0 + a * W + l / 2, y(r), 0.25, l, w > 0.002 ? 0.8 : 0.001, r ? 0.3 : 0.5, i === 4 ? BLOCK : i < 4 && w > P.cap + 1e-9 ? NO : col(SHADES[i])); }, { dur, owner: this });
    this.mtext.forEach((t, k) => { const { r, i, a, w } = at(k), room = w * W, name = i === 4 ? 'cash ' : p.names[i] + ' '; t.setText(room > 1.95 ? name + pct(w) : room > 0.62 ? pct(w) : ' ', i === 4 ? C.dim : i > 2 ? C.ink : '#111').at(X0 + (a + w / 2) * W, y(r), 0.6); });
    this.gauge.to((r, put) => { const l = Math.max(0.01, Math.min(0.4, vol[r]) * this.gK); put(X0 + l / 2, -1.55 - r * 0.95, 0.2, l, 0.55, 0.35, r ? GREY : vol[0] > P.targetVol ? NO : OK); }, { dur, owner: this });
    this.gtext.forEach((t, r) => t.setText(`${pct(vol[r], 1)} ${r ? 'the bot' : 'you'}`, r ? C.dim : vol[0] > P.targetVol ? C.no : C.ok).at(X0 + (vol[r] < P.targetVol && vol[r] > 0.05 ? P.targetVol : Math.min(0.4, vol[r])) * this.gK + 0.25, -1.55 - r * 0.95, 0.4));
    const inv = 1 - this.mine[4], top = Math.max(...this.mine.slice(0, 4)), calm = vol[0] <= P.targetVol + 1e-9, more = inv > 1 - p.cash;
    this.tell('mine', table([['invested', `${pct(inv)}, bot ${pct(1 - p.cash)}`, more], ['swings at most 15%', pct(vol[0], 1), calm], ['no stock above 35%', pct(top), top <= P.cap + 1e-9], ['at least 10% in cash', pct(this.mine[4]), this.mine[4] >= P.cash - 1e-9]]));
    const all = more && calm && top <= P.cap + 1e-9 && this.mine[4] >= P.cash - 1e-9;
    this.math(`\\sigma_{\\text{yours}} = ${calm ? '\\k' : '\\n'}{${tpct(vol[0], 1)}} \\qquad \\sigma_{\\text{bot}} = ${tpct(vol[1], 1)}`, all ? 'You did it. The bot is more careful: it already holds back when the single stocks swing a lot, before looking at the whole.' : calm ? 'More money in the calm stock lets you invest more for the same swings' : 'Too much shaking: give more to the calm stock, or keep more cash');
  }

  targets() { return this.app.s === 1 ? [this.segs] : []; }
  canClick(hit) { return hit.instanceId >= 5; }
  click(hit) { const k = [, 'cap', 'floor', 'check'][Math.floor(hit.instanceId / 5)]; this.rules[k] = !this.rules[k]; this.ruleCtl?.set(k, this.rules[k]); this.setBars(0.5); }
  hover(hit) { const r = Math.floor(hit.instanceId / 5); return `<div class="w">${STAGES[r]}</div>${r ? 'click to switch this rule ' + (this.rules[[, 'cap', 'floor', 'check'][r]] ? 'off' : 'on') : 'the ideal split, before the rules'}`; }
}
