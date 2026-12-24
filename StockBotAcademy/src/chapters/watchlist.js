import { Chapter, col, mix, scale, range, BLOCK, GREY, DATA, NO, ASK, OK, INK } from './base.js';
import { heat, unitSphere, THREE } from '../engine/actors.js';
import { C } from '../engine/colors.js';
import { P } from '../model/bot.js';
import { slider, int, num, pct } from '../ui.js';

const CHECKS = [
  ['550 barre', (c) => !!c], ['prezzo ≥ 10 $', (c) => c.close >= P.minPrice, (c) => num(c.close, 2) + ' $'], ['volume ≥ 5 mln $', (c) => c.dollarVolume >= P.minDollarVolume, (c) => num(c.dollarVolume / 1e6, 1) + ' mln $'],
  ['trend favorevole', (c) => c.trendOk, (c) => (c.trendOk ? 'sì' : 'no')], ['volatilità ≤ 65%', (c) => c.vol <= P.maxVol, (c) => pct(c.vol)], ['drawdown ≥ −45%', (c) => c.drawdown >= P.maxDrawdown, (c) => pct(c.drawdown)],
];

export class Watchlist extends Chapter {
  build() {
    const f = this.market.found;
    this.makeCloud(f); this.makeMemory(f); this.makeChecks();
    this.steps = [
      {
        body: '<p>Il bot unisce i 100 titoli più attivi per volume e i 100 per numero di scambi. Ogni punto è uno strumento inventato: a destra chi ha più volume, in alto chi ha più scambi.</p><p>Chi sta oltre <span class="ask">una delle due linee</span> viene scoperto.</p>',
        controls: () => [],
        enter: () => {
          this.show(['cloud']); this.sweep();
          this.frame({ box: [[-7.6, -4.7, 0], [7.4, 4.6, 0.8]], az: -16, el: 9, dur: 1.5 });
          this.math(`100 + 100 - \\d{${this.both}} = \\d{${this.union.length}}`, `${this.both} strumenti sono in entrambe le classifiche e contano una volta sola`);
        },
      },
      {
        title: 'Fuori ciò che non è una società',
        body: `<p>Attivo, negoziabile, frazionabile e marginabile. Esclusi OTC, strumenti esclusi dalla logica e offerte troppo recenti.</p><p>Il bot conserva fino a <span class="ask">40 società</span>, dalle più attive in giù. Oltre il quarantesimo posto non entra nessuno.</p>`,
        controls: () => [slider('Società che passano il filtro', { min: 0, max: this.good.length, value: this.pass ?? this.good.length }, (v) => this.setPass(v, 0.35)), this.slot('pass')],
        enter: () => {
          this.show(['cloud', 'bins']); this.dim(this.axes, 0);
          this.frame({ box: [[-7.6, -4.7, 0], [7.4, 4.6, 0.8]], az: 14, el: 10, dur: 1.5 });
          this.setPass(this.pass ?? this.good.length, 1.1);
        },
      },
      {
        title: 'Trenta giorni di memoria',
        body: '<p>Ogni riga è una società, ogni colonna un giorno. Un quadratino acceso vuol dire: quel giorno era tra le più attive.</p><p>Chi non riappare entro <span class="ask">30 giorni</span> dall’ultima scoperta esce. La lista si rinnova senza dimenticare tutto a ogni seduta.</p>',
        controls: () => [slider('Giorni senza nuove scoperte', { min: 0, max: 40, value: this.wait ?? 0 }, (v) => this.setWait(v)), this.slot('memory')],
        enter: () => {
          this.show(['memory']); this.setWait(this.wait ?? 0);
          this.frame({ box: [[-7.4, -4.95, 0], [7.6, 4.5, 0]], az: -12, el: 6, dur: 1.5 });
        },
      },
      {
        title: 'Entrare nella lista non è essere scelti',
        body: `<p>Per essere candidato servono almeno 550 barre, prezzo ≥ 10 $, volume medio ≥ 5 milioni di dollari e controlli di trend e rischio. Una colonna per titolo: basta un cubo <span class="no">rosso</span> per fermarlo.</p><p>La breadth usa l’universo primario stabile, non i più attivi del giorno.</p>`,
        controls: () => [this.slot('checks')],
        enter: () => {
          this.show(['checks']); this.dropChecks();
          this.frame({ box: [[-9.7, -3.3, 0], [7.4, 4.1, 0.9]], az: -15, el: 13, dur: 1.5 });
          this.tell('checks', 'Passa il mouse su un cubo per leggere il valore.');
          this.math(this.lesson.tex, `${this.market.symbols.length} titoli analizzati, ${this.market.ranking.length} candidati idonei`);
        },
      },
    ];
    this.finish(3);
  }

  // ---- step 1 and 2: the same points, first as a cloud, then as a queue
  makeCloud(f) {
    const g = this.part('cloud'), lv = f.list.map((a) => Math.log(a.volume)), lt = f.list.map((a) => Math.log(a.trades));
    const [x0, x1] = range(lv), [y0, y1] = range(lt), X = (v) => -6.8 + ((v - x0) / (x1 - x0)) * 13.6, Y = (v) => -3.7 + ((v - y0) / (y1 - y0)) * 7.8;
    this.list = f.list; this.px = lv.map(X); this.py = lt.map(Y);
    this.union = f.list.filter((a) => a.rank); this.both = this.union.filter((a) => a.rank.volume && a.rank.trades).length;
    const cut = (key, v) => { const s = v.slice().sort((a, b) => b - a); return (s[P.top - 1] + s[P.top]) / 2; };
    this.cx = X(cut('volume', lv)); this.cy = Y(cut('trades', lt));
    const score = (a) => (a.rank.volume ? 101 - a.rank.volume : 0) + (a.rank.trades ? 101 - a.rank.trades : 0);
    this.good = this.union.filter((a) => !a.reject).sort((a, b) => score(b) - score(a)); this.score = score;
    const ax = this.axes = new THREE.Group(); g.add(ax);
    this.lines(ax, [-7.2, -4.1, 0, 7.2, -4.1, 0, -7.2, -4.1, 0, -7.2, 4.4, 0]);
    this.text(ax, 'volume', 7.1, -4.45, 0, { size: 0.32, color: C.dim, align: 'right' }); this.text(ax, 'scambi', -7.0, 4.35, 0, { size: 0.32, color: C.dim, align: 'left' });
    this.vline = this.curve(ax, [[0, -4.1, 0], [0, 4.4, 0]], { color: C.ask, width: 1.6 }); this.hline = this.curve(ax, [[-7.2, 0, 0], [7.2, 0, 0]], { color: C.ask, width: 1.6 });
    this.text(ax, 'primi 100', this.cx + 0.15, 4.35, 0, { size: 0.28, color: C.ask, align: 'left' }); this.text(ax, 'primi 100', -7, this.cy + 0.26, 0, { size: 0.28, color: C.ask, align: 'left' });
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
    this.text(b, 'watchlist, 40 posti', 0.55, 3.97, 0, { size: 0.27, color: C.dim, align: 'left' });
    this.over = this.text(b, 'oltre i 40 posti', 0.55, -1.63, 0, { size: 0.27, color: C.dim, align: 'left' });
    this.seats = this.cells(b, 40, { lit: false });
    this.seats.to((i, put) => put(...this.seat(i), -0.1, 0.62, 0.62, 0.03, BLOCK), { dur: 0 });
  }
  seat(i) { return [0.9 + (i % 9) * 0.72, 3.45 - Math.floor(i / 9) * 0.72 - (i >= 40 ? 2.2 : 0)]; }

  sweep() {
    this.dim(this.axes, 1);
    this.points.to((i, put) => put(this.px[i], this.py[i], 0, 0.07, 0.07, 0.07, GREY), { dur: 0.6 });
    const line = (k) => { const x = 7.2 + (this.cx - 7.2) * k, y = 4.4 + (this.cy - 4.4) * k; this.vline.set([[x, -4.1, 0], [x, 4.4, 0]]); this.hline.set([[-7.2, y, 0], [7.2, y, 0]]); };
    line(0);
    this.play({ dur: 1.8, delay: 0.7, run: line, done: () => this.points.to((i, put) => { const r = this.list[i].rank, s = r ? 0.08 + this.score(this.list[i]) / 2000 : 0.05; put(this.px[i], this.py[i], 0, s, s, s, r ? (r.volume && r.trades ? mix(DATA, INK, 0.55) : DATA) : col('#3A3C42')); }, { dur: 0.7, stagger: (i) => (7.2 - this.px[i]) * 0.03, owner: this }) });
  }

  setPass(n, dur) {
    this.pass = n;
    const place = new Map(this.good.slice(0, n).map((a, i) => [a.id, i])), kept = Math.min(P.watch, n);
    this.points.to((i, put) => {
      const a = this.list[i], bin = this.bin.get(i), at = place.get(i);
      if (bin) return put(...bin, 0, 0.1, 0.1, 0.1, mix(GREY, NO, 0.6));
      if (at !== undefined) { const [x, y] = this.seat(at); return put(x, y, 0.1, 0.2, 0.2, 0.2, at < P.watch ? OK : GREY); }
      put(this.px[i], a.rank ? 6.5 : this.py[i], -2, 0.001, 0.001, 0.001, GREY);
    }, { dur, stagger: dur > 0.5 ? (i) => (place.get(i) ?? 0) * 0.014 : null, owner: this });
    this.dim(this.over, n > 40 ? 1 : 0, { dur: 0.2 });
    this.math(`\\min(${n},\\, \\q{40}) = \\k{${kept}}`, n > 40 ? `${n - 40} società attive restano fuori: hanno un punteggio di attività più basso` : `${40 - n} posti liberi`);
    this.tell('pass', `Oggi ne passano davvero ${this.good.length} su ${this.union.length}. Punteggio di attività: 101 − posizione, sommato sulle due classifiche.`);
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
    this.now = this.text(g, 'oggi', 0, H / 2 + 0.42, 0, { size: 0.3, color: C.ask });
    this.text(g, `90 giorni di mercato`, -7, -H / 2 - 0.45, 0, { size: 0.28, color: C.dim, align: 'left' });
    this.stay = this.text(g, ' ', 7.4, -H / 2 - 0.8, 0, { size: 0.5, align: 'right' });
  }
  setWait(t) {
    this.wait = t;
    this.memMap.repaint(this.mem(t));
    const today = 89 + t, x = -7 + (90 + t) * this.mw, n = this.rows.filter((e) => e.last >= today - P.stale).length;
    this.band.position.x = x - P.stale * this.mw; this.now.position.x = x;
    this.stay.setText(`${int(n)} ancora in memoria`, n ? C.ink : C.no);
    this.tell('memory', t ? 'Lo screener non risponde: la lista precedente resta valida, ma invecchia.' : 'La finestra in oro copre gli ultimi 30 giorni.');
    this.math(`\\text{oggi} - \\text{ultima scoperta} \\le \\q{30\\text{ giorni}}`, `Società viste almeno una volta in 90 giorni: ${this.rows.length}. Ancora in memoria: ${n}. Monitorate: ${Math.min(40, n)}.`);
    this.stage.dirty = true;
  }

  // ---- step 4: the table of checks
  makeChecks() {
    const g = this.part('checks'), m = this.market;
    this.order = [...m.universe.core, ...m.primary.slice(6), ...m.universe.defensive, ...m.found.watch.map((e) => e.symbol)];
    const X = this.chx = (i) => -6.6 + i * 0.225 + (i >= 6 ? 0.2 : 0) + (i >= 17 ? 0.2 : 0) + (i >= 21 ? 0.2 : 0), Y = this.chy = (r) => 3.0 - r * 0.9 - (r === 6 ? 0.3 : 0);
    [...CHECKS.map((c) => c[0]), 'candidato'].forEach((s, r) => this.text(g, s, -6.95, Y(r), 0, { size: 0.34, align: 'right', color: r === 6 ? C.ink : C.dim, max: 2.8 }));
    [['core', 2.5], ['satelliti', 11], ['difensivi', 18.5], ['scoperta', 40]].forEach(([s, i], k) => this.text(g, s, X(i), 3.85, 0, { size: k === 0 || k === 2 ? 0.27 : 0.34, color: C.dim }));
    this.grid = this.cells(g, this.order.length * 7);
    this.state = (i, r) => { const c = m.byName.get(this.order[i]); return r === 6 ? (c?.eligible ? 1 : 0) : !c ? (r === 0 ? 0 : -1) : CHECKS[r][1](c) ? 1 : 0; };
  }
  dropChecks() {
    const n = this.order.length, put0 = (h) => (k, put) => { const i = k % n, r = Math.floor(k / n), s = this.state(i, r), z = s < 0 ? 0.03 : (r === 6 ? (s ? 0.9 : 0.05) : 0.2) * h + 0.02; put(this.chx(i), this.chy(r), z / 2, 0.19, 0.74, z, h ? (s < 0 ? BLOCK : s ? (r === 6 ? OK : mix(BLOCK, OK, 0.55)) : r === 6 ? BLOCK : NO) : BLOCK); };
    this.grid.to(put0(0), { dur: 0 });
    this.grid.to(put0(1), { dur: 0.5, delay: 0.7, stagger: (k) => Math.floor(k / n) * 0.45 + (k % n) * 0.008, owner: this });
  }

  targets() { const s = this.app.s; return s === 3 || s === 5 ? [this.grid] : s < 2 ? [this.points] : s === 2 ? [this.memMap] : []; }
  hover(hit) {
    if (hit.object === this.points) { const a = this.list[hit.instanceId]; return `${a.kind}<br>${a.rank ? `volume: ${a.rank.volume ? a.rank.volume + 'º' : 'oltre 100'}, scambi: ${a.rank.trades ? a.rank.trades + 'º' : 'oltre 100'}` : 'fuori da entrambe le classifiche'}${a.rank && a.reject && a.reject !== a.kind ? '<br>escluso: ' + a.reject : ''}`; }
    if (hit.object === this.memMap) { const [D, R] = hit.object.userData.grid, e = this.rows[Math.min(R - 1, Math.floor((1 - hit.uv.y) * R))]; return `Vista in ${e.days} giorni su ${D}<br>ultima volta: ${89 - e.last} giorni fa`; }
    const n = this.order.length, i = hit.instanceId % n, r = Math.floor(hit.instanceId / n), c = this.market.byName.get(this.order[i]);
    const v = r === 6 ? (c?.eligible ? 'candidato' : 'non idoneo') : r === 0 ? `${this.market.frames.get(this.order[i]).close.length} barre` : c ? `${CHECKS[r][0].split(' ')[0]}: ${CHECKS[r][2](c)}` : 'non calcolabile: storia troppo breve';
    return `<div class="w">${this.order[i]}</div>${v}`;
  }
}
