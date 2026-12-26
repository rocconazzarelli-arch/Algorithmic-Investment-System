import { Chapter, col, mix, scale, range, BLOCK, GREY, DATA, NO, ASK, OK, INK } from './base.js';
import { heat, unitSphere, THREE } from '../engine/actors.js';
import { C } from '../engine/colors.js';
import { P } from '../model/bot.js';
import { slider, segment, chips, fold, int, num, pct, ordinal } from '../ui.js';

// Row, name, test with a movable limit, value to read.
const CHECKS = [
  ['550 days', (c) => !!c],
  ['price', (c, t) => c.close >= t.price, (c) => '$' + num(c.close, 2)], ['volume', (c, t) => c.dollarVolume >= t.volume * 1e6, (c) => '$' + num(c.dollarVolume / 1e6, 1) + 'M a day'],
  ['trend', (c) => c.trendOk, (c) => (c.trendOk ? 'rising' : 'not rising')], ['volatility', (c, t) => c.vol <= t.volatility, (c) => pct(c.vol)], ['drawdown', (c, t) => c.drawdown >= t.drawdown, (c) => pct(c.drawdown)],
];
const LIMITS = { price: { min: 0, max: 200, step: 5, mark: P.minPrice, format: (v) => '≥ $' + v, row: 1 }, volume: { min: 0, max: 1000, step: 5, mark: P.minDollarVolume / 1e6, format: (v) => '≥ $' + v + 'M', row: 2 }, volatility: { min: 0.1, max: 1, step: 0.05, mark: P.maxVol, format: (v) => '≤ ' + pct(v), row: 4 }, drawdown: { min: -0.6, max: 0, step: 0.05, mark: P.maxDrawdown, format: (v) => '≥ ' + pct(v), row: 5 } };
const PILES = { 'ETF or fund': 'Funds', 'leveraged product': 'Leveraged', 'not fractionable or not marginable': 'Not fractionable', 'warrants, rights or preferreds': 'Rights', 'OTC market': 'OTC', 'offering too recent': 'Too new' };

export class Watchlist extends Chapter {
  build() {
    const f = this.market.found;
    this.makeCloud(f); this.makeMemory(f); this.makeChecks();
    this.allow = new Set(); this.topN = P.top; this.th = Object.fromEntries(Object.entries(LIMITS).map(([k, l]) => [k, l.mark])); this.rule = 'volatility';
    const { union, both } = this;
    this.steps = [
      {
        body: '<p>Every day the bot asks two questions. Which 100 stocks moved the most money? Which 100 had the most trades?</p><p>Each dot is a stock. Further right: more money. Higher up: more trades.</p>',
        guess: {
          ask: 'Two lists of 100. How many different stocks do they hold?', options: ['200', String(union.length), '100'], right: 1,
          why: `<b>${both}</b> stocks are in both lists, the pale dots at the top right. They count once, so ${union.length} are left.`,
          before: () => { this.view1(); this.dim(this.axes, 1); this.setTop(this.topN = P.top, 0.4, true); this.math(''); },
          after: () => { this.view1(); this.sweep(); this.sayTop(); },
        },
        controls: () => [this.topCtl = slider('Length of each list', { min: 10, max: 200, step: 5, value: this.topN, mark: P.top }, (v) => this.setTop(v)), this.slot('top')],
        enter: () => { this.view1(); if (this.topN === P.top) this.sweep(); else { this.dim(this.axes, 1); this.setTop(this.topN, 0.6); } this.sayTop(); },
      },
      {
        title: 'Only companies, please',
        body: `<p>Among the most active there are also funds and riskier products. The bot leaves them out and keeps the first <span class="ask">40 companies</span>.</p><p>Let some of them back in, here or by clicking a pile. Watch who loses the seat.</p>`,
        more: '<p>A stock must be active, tradable, [[fractionable]] and [[marginable]]. [[OTC]] stocks, instruments excluded by the logic and very recent offerings are left out. The order is the activity score: 101 − position, added over the two lists.</p>',
        controls: () => [this.pileCtl = chips('Let them in anyway', Object.entries(PILES).map(([k, n]) => [k, n, this.allow.has(k)]), (k, v) => { v ? this.allow.add(k) : this.allow.delete(k); this.setPass(Infinity, 0.6); }), this.slot('pass'),
          fold('What if few companies passed?', this.passCtl = slider('Names that pass the filter', { min: 0, max: this.good.length, value: Math.min(this.pass ?? Infinity, this.good.length) }, (v) => this.setPass(v, 0.35)))],
        enter: () => {
          this.show(['cloud', 'bins']); this.dim(this.axes, 0);
          this.frame({ box: [[-7.6, -4.7, 0], [7.4, 4.6, 0.8]], az: 14, el: 10, dur: 1.5 });
          this.setPass(this.pass ?? Infinity, 1.1);
        },
      },
      {
        title: 'Thirty days of memory',
        body: '<p>Each row is a company, each column a day. A <span class="data">lit</span> square: that day it was among the most active.</p>',
        more: '<p>A company that does not reappear within <span class="ask">30 days</span> of its last discovery leaves. The list renews itself without forgetting everything at each session.</p>',
        guess: {
          ask: 'For a month nobody tells the bot which stocks are active. How much of its list is left?', options: ['All of it', 'About half', 'Nothing'], right: 2,
          why: 'The bot forgets a company 30 days after it last saw it. Old news is worse than no news.',
          before: () => { this.view3(); this.setWait(0); this.math(''); },
          after: () => { this.view3(); this.setWait(0); this.play({ dur: 3, delay: 0.5, run: (k) => { const t = Math.round(k * 31); this.waitCtl?.set(t); this.setWait(t); } }); },
        },
        controls: () => [this.waitCtl = slider('Days without news', { min: 0, max: 40, value: this.wait ?? 0 }, (v) => this.setWait(v)), this.slot('memory')],
        enter: () => { this.view3(); this.setWait(this.wait ?? 0); },
      },
      {
        title: 'On the list is not chosen',
        body: '<p>Each column is a stock, each row a check. One <span class="no">red</span> square is enough to be left out.</p><p>Change a limit. Who comes back, and who drops out?</p>',
        more: `<p>A candidate needs at least 550 days of history, a price ≥ $10, an average volume ≥ 5 million dollars, a good trend, [[volatility]] ≤ 65% and [[drawdown]] ≥ −45%. Breadth, two chapters ahead, uses the stable primary universe and not the most active stocks of the day.</p>`,
        controls: () => {
          const box = this.limitBox = document.createElement('div'); box.className = 'ctl'; this.limit();
          return [segment('Which limit?', Object.keys(LIMITS).map((k) => [k, k]), this.rule, (v) => { this.rule = v; this.limit(); this.setChecks(0.3); }), box, this.slot('checks')];
        },
        enter: () => {
          this.show(['checks']); this.dropChecks(); this.sayChecks();
          this.frame({ box: [[-9.7, -3.3, 0], [7.4, 4.1, 0.9]], az: -15, el: 13, dur: 1.5 });
        },
      },
    ];
    this.finish(3);
  }
  view1() { this.show(['cloud']); this.frame({ box: [[-7.6, -4.7, 0], [7.4, 4.6, 0.8]], az: -16, el: 9, dur: 1.5 }); }
  view3() { this.show(['memory']); this.frame({ box: [[-7.4, -4.95, 0], [7.6, 4.5, 0]], az: -12, el: 6, dur: 1.5 }); }

  // ---- step 1 and 2: the same points, first as a cloud, then as a queue
  makeCloud(f) {
    const g = this.part('cloud'), lv = f.list.map((a) => Math.log(a.volume)), lt = f.list.map((a) => Math.log(a.trades));
    const [x0, x1] = range(lv), [y0, y1] = range(lt), X = (v) => -6.8 + ((v - x0) / (x1 - x0)) * 13.6, Y = (v) => -3.7 + ((v - y0) / (y1 - y0)) * 7.8;
    this.list = f.list; this.px = lv.map(X); this.py = lt.map(Y);
    this.sx = this.px.slice().sort((a, b) => b - a); this.sy = this.py.slice().sort((a, b) => b - a);
    this.union = f.list.filter((a) => a.rank); this.both = this.union.filter((a) => a.rank.volume && a.rank.trades).length;
    const cut = (key, v) => { const s = v.slice().sort((a, b) => b - a); return (s[P.top - 1] + s[P.top]) / 2; };
    this.cx = X(cut('volume', lv)); this.cy = Y(cut('trades', lt));
    const score = (a) => (a.rank.volume ? 101 - a.rank.volume : 0) + (a.rank.trades ? 101 - a.rank.trades : 0);
    this.score = score;
    const ax = this.axes = new THREE.Group(); g.add(ax);
    this.lines(ax, [-7.2, -4.1, 0, 7.2, -4.1, 0, -7.2, -4.1, 0, -7.2, 4.4, 0]);
    this.text(ax, 'volume', 7.1, -4.45, 0, { size: 0.32, color: C.dim, align: 'right' }); this.text(ax, 'trades', -7.0, 4.35, 0, { size: 0.32, color: C.dim, align: 'left' });
    this.vline = this.curve(ax, [[0, -4.1, 0], [0, 4.4, 0]], { color: C.ask, width: 1.6 }); this.hline = this.curve(ax, [[-7.2, 0, 0], [7.2, 0, 0]], { color: C.ask, width: 1.6 });
    this.tagX = this.text(ax, 'top 100', this.cx + 0.15, 4.35, 0, { size: 0.28, color: C.ask, align: 'left' }); this.tagY = this.text(ax, 'top 100', -7, this.cy + 0.26, 0, { size: 0.28, color: C.ask, align: 'left' });
    const count = (list, v) => { let n = 0; while (n < list.length && list[n] > v) n++; return Math.max(10, Math.min(200, Math.round(n / 5) * 5)); }, drag = (n) => { if (n === this.topN) return; this.topCtl?.set(n); this.setTop(n); };
    this.gripX = this.handle(ax, { axis: 'x', move: (x) => drag(count(this.sx, x)) }); this.gripY = this.handle(ax, { axis: 'y', move: (_, y) => drag(count(this.sy, y)) });
    this.points = this.cells(g, f.list.length, { geometry: unitSphere });
    // where rejected instruments end up, one pile for each reason
    const why = {}, b = this.part('bins');
    for (const a of this.union) if (a.reject) (why[a.reject] ??= []).push(a.id);
    this.bin = new Map();
    Object.entries(why).sort((a, z) => z[1].length - a[1].length).forEach(([name, ids], r) => {
      const y = 3.55 - r * 1.35;
      ids.forEach((id, j) => this.bin.set(id, [-7.2 + (j % 14) * 0.27, y - Math.floor(j / 14) * 0.27]));
      this.text(b, `${name}, ${ids.length}`, -7.3, y + 0.42, 0, { size: 0.27, color: C.dim, align: 'left', max: 5.6 });
    });
    this.text(b, 'watchlist, 40 places', 0.55, 3.97, 0, { size: 0.27, color: C.dim, align: 'left' });
    this.over = this.text(b, 'beyond the 40 places', 0.55, -1.63, 0, { size: 0.27, color: C.dim, align: 'left' });
    this.seats = this.cells(b, 40, { lit: false });
    this.seats.to((i, put) => put(...this.seat(i), -0.1, 0.62, 0.62, 0.03, BLOCK), { dur: 0 });
  }
  seat(i) { return [0.9 + (i % 9) * 0.72, 3.45 - Math.floor(i / 9) * 0.72 - (i >= 40 ? 2.2 : 0)]; }

  get good() { return this.union.filter((a) => !a.reject || this.allow.has(a.reject)).sort((a, b) => this.score(b) - this.score(a)); }
  cutAt(list, n) { return (list[n - 1] + list[n]) / 2; }
  lineAt(x, y) { this.vline.set([[x, -4.1, 0], [x, 4.4, 0]]); this.hline.set([[-7.2, y, 0], [7.2, y, 0]]); this.gripX.put(x, -3.2, 0.1); this.gripY.put(6.4, y, 0.1); this.tagX.at(x + 0.15, 4.35, 0); this.tagY.at(-7, y + 0.26, 0); }
  setTop(n, dur = 0, plain = false) {
    this.topN = n;
    const x = this.cutAt(this.sx, n), y = this.cutAt(this.sy, n);
    this.lineAt(x, y); this.tagX.setText('top ' + n); this.tagY.setText('top ' + n);
    this.points.to((i, put) => { const a = this.px[i] > x, b = this.py[i] > y, s = plain ? 0.07 : a && b ? 0.14 : a || b ? 0.1 : 0.05; put(this.px[i], this.py[i], 0, s, s, s, plain ? GREY : a && b ? mix(DATA, INK, 0.55) : a || b ? DATA : col('#3A3C42')); }, { dur, owner: this });
    if (!plain) this.sayTop();
  }
  sayTop() {
    const n = this.topN, x = this.cutAt(this.sx, n), y = this.cutAt(this.sy, n), both = this.px.filter((v, i) => v > x && this.py[i] > y).length;
    this.tell('top', 'Drag a <span class="ask">gold line</span>: shorter lists find less, longer lists bring in quieter stocks.');
    this.math(`${n} + ${n} - \\d{${both}} = \\d{${2 * n - both}}`, `${both} stocks are in both lists and count only once`);
  }

  sweep() {
    this.dim(this.axes, 1);
    this.points.to((i, put) => put(this.px[i], this.py[i], 0, 0.07, 0.07, 0.07, GREY), { dur: 0.6 });
    this.tagX.setText('top ' + P.top); this.tagY.setText('top ' + P.top);
    const line = (k) => this.lineAt(7.2 + (this.cx - 7.2) * k, 4.4 + (this.cy - 4.4) * k);
    line(0);
    this.play({ dur: 1.8, delay: 0.7, run: line, done: () => this.points.to((i, put) => { const r = this.list[i].rank, s = r ? 0.08 + this.score(this.list[i]) / 2000 : 0.05; put(this.px[i], this.py[i], 0, s, s, s, r ? (r.volume && r.trades ? mix(DATA, INK, 0.55) : DATA) : col('#3A3C42')); }, { dur: 0.7, stagger: (i) => (7.2 - this.px[i]) * 0.03, owner: this }) });
  }

  setPass(n, dur) {
    this.pass = n;
    const good = this.good; n = Math.min(n, good.length);
    const place = new Map(good.slice(0, n).map((a, i) => [a.id, i])), kept = Math.min(P.watch, n), intruders = good.slice(0, kept).filter((a) => a.reject).length;
    this.points.to((i, put) => {
      const a = this.list[i], bin = this.bin.get(i), at = place.get(i);
      if (at !== undefined) { const [x, y] = this.seat(at); return put(x, y, 0.1, 0.2, 0.2, 0.2, at >= P.watch ? GREY : a.reject ? NO : OK); }
      if (bin && !this.allow.has(a.reject)) return put(...bin, 0, 0.1, 0.1, 0.1, mix(GREY, NO, 0.6));
      put(this.px[i], a.rank ? 6.5 : this.py[i], -2, 0.001, 0.001, 0.001, GREY);
    }, { dur, stagger: dur > 1 ? (i) => (place.get(i) ?? 0) * 0.014 : null, owner: this });
    this.dim(this.over, n > 40 ? 1 : 0, { dur: 0.2 });
    this.math(`\\min(${n},\\, \\q{40}) = \\k{${kept}}`, n > 40 ? `${n - 40} names stay out: they are less active` : `${40 - n} free seats`);
    this.tell('pass', intruders ? `<span class="no">${intruders} of the 40 seats</span> go to things that are not ordinary companies. ${intruders} companies have to leave.` : `${kept} companies have a seat. ${this.union.length - good.length} other names were left out.`);
  }

  // ---- step 3: who appeared when
  makeMemory(f) {
    const g = this.part('memory'), rows = this.rows = f.registry.slice().sort((a, b) => b.last - a.last || b.days - a.days || a.id - b.id), R = rows.length, D = f.days;
    const seen = f.history.map((ids) => new Set(ids)), W = 10, H = 8, w = this.mw = W / D;
    this.mem = (t) => {
      const today = D - 1 + t;
      return (x, y, c) => {
        const e = rows[y], alive = e.last >= today - P.stale, on = seen[x].has(e.id);
        return void c.copy(on ? (alive ? mix(DATA, INK, x === e.last ? 0.55 : 0) : col('#4A4D54')) : alive ? col('#15181D') : col('#0E0F12'));
      };
    };
    this.memMap = heat(this.stage, D, R, this.mem(0), { width: W, height: H });
    this.memMap.position.set(-7 + W / 2, 0, 0); this.memMap.userData.grid = [D, R];
    g.add(this.memMap);
    this.band = this.outline(g, 0, -H / 2 - 0.12, P.stale * w, H / 2 + 0.12, 0.03, { color: C.ask, width: 1.8 });
    this.now = this.text(g, 'today', 0, H / 2 + 0.42, 0, { size: 0.3, color: C.ask });
    this.gripT = this.handle(g, { axis: 'x', move: (x) => { const t = Math.max(0, Math.min(40, Math.round((x + 7) / this.mw - 90))); if (t !== this.wait) { this.waitCtl?.set(t); this.setWait(t); } } });
    this.text(g, `90 market days`, -7, -H / 2 - 0.45, 0, { size: 0.28, color: C.dim, align: 'left' });
    this.stay = this.text(g, ' ', 7.4, -H / 2 - 0.8, 0, { size: 0.5, align: 'right' });
  }
  setWait(t) {
    this.wait = t;
    this.memMap.repaint(this.mem(t));
    const today = 89 + t, x = -7 + (90 + t) * this.mw, n = this.rows.filter((e) => e.last >= today - P.stale).length;
    this.band.position.x = x - P.stale * this.mw; this.now.position.x = x; this.gripT.put(x, -1.2, 0.1);
    this.stay.setText(`${int(n)} remembered`, n ? C.ink : C.no);
    this.tell('memory', !t ? 'The <span class="ask">gold window</span> covers the last 30 days. Drag its edge into the future.' : n ? 'No news arrives. The old list still works, but it is getting older.' : 'Every company has fallen out of the window.');
    this.math(`\\text{today} - \\text{last discovery} \\le \\q{30\\text{ days}}`, `Seen at least once in 90 days: ${this.rows.length}. Still remembered: ${n}. Watched: ${Math.min(40, n)}.`);
    this.stage.dirty = true;
  }

  // ---- step 4: the table of checks
  makeChecks() {
    const g = this.part('checks'), m = this.market;
    this.order = [...m.universe.core, ...m.primary.slice(6), ...m.universe.defensive, ...m.found.watch.map((e) => e.symbol)];
    const X = this.chx = (i) => -6.6 + i * 0.225 + (i >= 6 ? 0.2 : 0) + (i >= 17 ? 0.2 : 0) + (i >= 21 ? 0.2 : 0), Y = this.chy = (r) => 3.0 - r * 0.9 - (r === 6 ? 0.3 : 0);
    [...CHECKS.map((c) => c[0]), 'candidate'].forEach((s, r) => this.text(g, s, -6.95, Y(r), 0, { size: 0.34, align: 'right', color: r === 6 ? C.ink : C.dim, max: 2.8 }));
    [['core', 2.5], ['satellites', 11], ['defensive', 18.5], ['discovery', 40]].forEach(([s, i], k) => this.text(g, s, X(i), 3.85, 0, { size: k === 0 || k === 2 ? 0.27 : 0.34, color: C.dim }));
    this.grid = this.cells(g, this.order.length * 7);
    this.state = (i, r) => { const c = m.byName.get(this.order[i]); return r === 6 ? (this.passes(c) ? 1 : 0) : !c ? (r === 0 ? 0 : -1) : CHECKS[r][1](c, this.th) ? 1 : 0; };
    this.passes = (c) => !!c && CHECKS.every((k) => k[1](c, this.th));
  }
  // One slider at a time: the limit that was chosen.
  limit() {
    const l = LIMITS[this.rule];
    this.limitBox.replaceChildren(slider(`Limit on ${this.rule}`, { ...l, value: this.th[this.rule] }, (v) => { this.th[this.rule] = v; this.setChecks(0.15); }));
  }
  setChecks(dur) { this.grid.to(this.lay(1), { dur, owner: this }); this.sayChecks(); }
  sayChecks() {
    const all = this.order.map((s) => this.market.byName.get(s)), n = all.filter((c) => this.passes(c)).length, real = this.market.ranking.length;
    const extra = all.filter((c) => this.passes(c) && !c.eligible).map((c) => c.symbol), lost = all.filter((c) => c?.eligible && !this.passes(c)).map((c) => c.symbol), few = (l) => l.slice(0, 4).join(', ') + (l.length > 4 ? ` and ${l.length - 4} more` : '');
    this.tell('checks', extra.length || lost.length ? [extra.length && `<span class="no">Would get in:</span> ${few(extra)}.`, lost.length && `<span class="ask">Would drop out:</span> ${few(lost)}.`].filter(Boolean).join('<br>') : `With the bot’s limits ${real} stocks become [[candidate|candidates]]. Point at a square to read its value.`);
    this.math(`${this.order.length} \\text{ stocks} \\;\\to\\; ${n === real ? '\\k' : '\\q'}{${n}} \\text{ candidates}`, n === real ? 'All six checks must be green' : `The bot’s own limits give ${real}`);
  }
  lay(h) {
    const n = this.order.length, hot = LIMITS[this.rule].row;
    return (k, put) => { const i = k % n, r = Math.floor(k / n), s = this.state(i, r), z = s < 0 ? 0.03 : (r === 6 ? (s ? 0.9 : 0.05) : r === hot ? 0.42 : 0.2) * h + 0.02; put(this.chx(i), this.chy(r), z / 2, 0.19, 0.74, z, h ? (s < 0 ? BLOCK : s ? (r === 6 ? OK : mix(BLOCK, OK, 0.55)) : r === 6 ? BLOCK : NO) : BLOCK); };
  }
  dropChecks() {
    const n = this.order.length;
    this.grid.to(this.lay(0), { dur: 0 });
    this.grid.to(this.lay(1), { dur: 0.5, delay: 0.7, stagger: (k) => Math.floor(k / n) * 0.45 + (k % n) * 0.008, owner: this });
  }

  targets() { const s = this.app.s; return s === 3 || s === 5 ? [this.grid] : s < 2 ? [this.points] : s === 2 ? [this.memMap] : []; }
  canClick(hit) { return this.app.s === 1 && this.bin.has(hit.instanceId); }
  click(hit) { const k = this.list[hit.instanceId].reject, v = !this.allow.has(k); v ? this.allow.add(k) : this.allow.delete(k); this.pileCtl?.set(k, v); this.setPass(Infinity, 0.6); }
  hover(hit) {
    if (hit.object === this.points) { const a = this.list[hit.instanceId]; if (this.app.s === 1 && this.bin.has(a.id)) return `<div class="w">${a.reject}</div>click to ${this.allow.has(a.reject) ? 'leave them out again' : 'let them all in'}`; return `${a.kind}<br>${a.rank ? `volume: ${a.rank.volume ? ordinal(a.rank.volume) : 'beyond 100'}, trades: ${a.rank.trades ? ordinal(a.rank.trades) : 'beyond 100'}` : 'outside both lists'}${a.rank && a.reject && a.reject !== a.kind ? '<br>excluded: ' + a.reject : ''}`; }
    if (hit.object === this.memMap) { const [D, R] = hit.object.userData.grid, e = this.rows[Math.min(R - 1, Math.floor((1 - hit.uv.y) * R))]; return `Seen on ${e.days} days out of ${D}<br>last time: ${89 - e.last} days ago`; }
    const n = this.order.length, i = hit.instanceId % n, r = Math.floor(hit.instanceId / n), c = this.market.byName.get(this.order[i]);
    const v = r === 6 ? (this.passes(c) ? 'candidate' : 'left out') : r === 0 ? `${this.market.frames.get(this.order[i]).close.length} days of history` : c ? `${CHECKS[r][0]}: ${CHECKS[r][2](c)}` : 'cannot be computed: history too short';
    return `<div class="w">${this.order[i]}</div>${v}`;
  }
}
