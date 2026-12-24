import { Chapter, scale, range, mix, col, BLOCK, GREY, DATA, NO, INK } from './base.js';
import { Band, Arrow3, THREE } from '../engine/actors.js';
import { C } from '../engine/colors.js';
import { P, sma, trendAt, returnsOf, rollingMax } from '../model/bot.js';
import { slider, segment, table, num, tnum, pct, tpct, sign } from '../ui.js';

const VIS = 300, NAME = 'SAT-E', YEAR = Math.sqrt(252);

export class Trend extends Chapter {
  build() {
    this.base = this.market.frames.get(NAME).close; this.N = this.base.length; this.i0 = this.N - VIS;
    this.slope = 0; this.n = 50; this.noise = 1;
    this.makeWindow(); this.makeCross(); this.makeMomentum(); this.makeRisk();
    const slopeCtl = () => slider('Pendenza del mercato simulato', { min: -0.9, max: 0.9, step: 0.02, value: this.slope, format: (v) => `${sign(v)} all’anno` }, (v) => { this.slope = v; this.app.s === 2 ? this.setMomentum() : this.setCross(); });
    this.steps = [
      {
        body: `<p>Una media mobile guarda solo una finestra di giorni passati e ne calcola la media. Poi la finestra avanza di un giorno.</p><p>Una barra ancora aperta può cambiare: vengono usate soltanto <b>sedute completate</b>. Quella <span class="no">rossa</span>, di oggi, aspetta.</p>`,
        controls: () => [segment('Giorni nella finestra', [['50', '50 sedute'], ['200', '200 sedute']], String(this.n), (v) => { this.n = +v; this.setWindow(this.t, 0.5); }), this.dayCtl = slider('Seduta', { min: 0, max: VIS - 1, value: this.t ?? VIS - 1, format: (v) => (v === VIS - 1 ? 'ultima chiusa' : `${VIS - 1 - v} sedute fa`) }, (v) => this.setWindow(v))],
        enter: () => {
          this.show(['window']); this.view();
          this.play({ dur: 4.2, delay: 0.7, run: (k) => { const t = Math.round(60 + k * (VIS - 61)); this.dayCtl?.set(t); this.setWindow(t); } });
          this.loop(2.6, (k) => { const y = this.sw.Y(this.base[this.N - 1] * (1 + 0.035 * Math.sin(k * 6.283) + 0.012 * Math.sin(k * 18.85))); this.open.set([[7.35, this.sw.Y(this.base[this.N - 1]), 0], [7.35, y, 0]]); this.openDot.position.set(7.35, y, 0); });
        },
      },
      {
        title: 'Una lenta, una veloce',
        body: '<p>La media lenta reagisce meno al rumore; quella veloce si muove prima. Nessuna delle due conosce il futuro.</p><p>Il bot richiede <span class="data">prezzo</span> sopra <span class="model">SMA200</span>, SMA50 sopra <span class="model">SMA200</span> e momentum positivo a sei mesi e a dodici mesi escludendo l’ultimo mese.</p>',
        controls: () => [slopeCtl(), this.slot('checks')],
        enter: (fresh) => { this.show(['cross']); this.view(); this.setCross(); [this.price, this.slow, this.fast].forEach((c, i) => c.draw({ dur: 1.6, delay: 0.3 + i * 0.5, owner: this })); },
      },
      {
        title: 'Momentum: da dove arriva il prezzo',
        body: '<p>Il momentum è la strada percorsa: prezzo finale diviso prezzo iniziale, meno uno.</p><p>Per i dodici mesi il bot <b>salta l’ultimo mese</b>, la zona grigia. Le ultime sedute sono spesso un rimbalzo, non una direzione.</p>',
        controls: () => [slopeCtl(), this.slot('momentum')],
        enter: () => { this.show(['momentum']); this.view(); this.setMomentum(1); },
      },
      {
        title: 'Un trend può essere troppo agitato',
        body: '<p>Altri filtri: volatilità annualizzata ≤ 65%, drawdown dal massimo a 252 sedute ≥ −45% e sufficiente liquidità.</p><p>La <span class="no">zona rossa</span> è la distanza dal massimo dell’ultimo anno. Sotto, i rendimenti di ogni giorno.</p>',
        controls: () => [slider('Ampiezza delle oscillazioni', { min: 0.5, max: 4, step: 0.05, value: this.noise, format: (v) => '×' + num(v, 2) }, (v) => { this.noise = v; this.setRisk(); }), this.slot('risk')],
        enter: () => { this.show(['risk']); this.view(); this.setRisk(0.8); },
      },
    ];
    this.finish(1);
  }

  view() { this.frame({ box: [[-8, -4.3, -0.5], [8, 4.4, 0.6]], az: -13, el: 7, dur: 1.4 }); }
  axis(g, y = -3.6) { this.lines(g, [-7.2, y, 0, 7.4, y, 0]); }
  // The same prices with a different slope, turning around the first visible day.
  tilted() { return Float64Array.from(this.base, (v, i) => v * Math.exp((this.slope * (i - this.i0)) / 252)); }
  key(g, items, y = 4.15) { let x = -7.1; for (const [s, c] of items) { const t = this.text(g, s, x, y, 0, { size: 0.34, align: 'left', color: c }); x += t.width + 0.45; } }

  // ---- step 1: a window that slides
  makeWindow() {
    const g = this.part('window'), vis = this.base.slice(this.i0), [lo, hi] = range(vis);
    this.sw = scale(-7, -2.4, 13.9, 6, VIS, lo, hi);
    this.axis(g);
    this.bars = this.cells(g, 200, { opacity: 0.55 });
    this.curve(g, this.sw.line(vis), { color: C.data, width: 2.4 });
    this.avgs = { 50: sma(this.base, 50), 200: sma(this.base, 200) };
    this.trail = this.curve(g, this.sw.line(vis), { color: C.model, width: 3 });
    this.level = this.curve(g, [[0, 0, 0.02], [1, 0, 0.02]], { color: C.ink, width: 1.5 });
    this.head = this.dot(g, C.model, 0.12);
    this.open = this.curve(g, [[7.35, 0, 0], [7.35, 1, 0]], { color: C.no, width: 3 }); this.openDot = this.dot(g, C.no, 0.09);
    this.text(g, 'oggi, aperta', 7.75, -3.95, 0, { size: 0.26, color: C.no, align: 'right' });
    this.key(g, [['prezzo di ' + NAME, C.data], ['media mobile', C.model]]);
    this.t = VIS - 1;
  }
  setWindow(t, dur = 0) {
    this.t = t;
    const { sw, n } = this, end = this.i0 + t, avg = this.avgs[n], y = sw.Y(avg[end]), w = 13.9 / (VIS - 1);
    this.bars.to((k, put) => {
      const i = end - k, x = sw.X(i - this.i0), top = sw.Y(this.base[i]), on = k < n && i >= this.i0;
      put(on ? x : sw.X(Math.max(0, t - n + 1)), on ? (top - 3.6) / 2 : -3.6, 0, on ? w * 0.72 : 0.001, on ? top + 3.6 : 0.001, 0.25, mix(BLOCK, DATA, 0.45));
    }, { dur, owner: this });
    const pts = []; for (let i = 0; i < VIS; i++) pts.push([sw.X(Math.min(i, t)), sw.Y(avg[this.i0 + Math.min(i, t)]), 0.05]);
    dur ? this.trail.to(pts, { dur, owner: this }) : this.trail.set(pts);
    const line = [[sw.X(Math.max(0, t - n + 1)), y, 0.14], [sw.X(t), y, 0.14]];
    this.level.to(line, { dur, owner: this }); this.head.position.set(sw.X(t), y, 0.14);
    this.math(`\\v{\\text{SMA}_{${n}}} = \\frac{\\d{${tnum(this.base[end], 1)}} + \\d{${tnum(this.base[end - 1], 1)}} + \\cdots + \\d{${tnum(this.base[end - n + 1], 1)}}}{${n}} = \\v{${tnum(avg[end], 1)}}`, `La linea bianca è la media dei ${n} prezzi nella finestra`);
  }

  // ---- step 2: the two averages and the four conditions
  makeCross() {
    const g = this.part('cross'), flat = Array.from({ length: VIS }, (_, i) => [-7 + (i / (VIS - 1)) * 14.2, 0, 0]);
    this.axis(g);
    this.slow = this.curve(g, flat, { color: C.model, width: 2.6 }); this.fast = this.curve(g, flat, { color: C.ink, width: 2.2 }); this.price = this.curve(g, flat, { color: C.data, width: 2.4 });
    this.key(g, [['prezzo', C.data], ['SMA50', C.ink], ['SMA200', C.model]]);
  }
  setCross() {
    const p = this.tilted(), a = sma(p, 50), b = sma(p, 200), i0 = this.i0, t = trendAt(p, a, b), [lo, hi] = range(p.slice(i0), b.slice(i0)), s = scale(-7, -3.1, 14.2, 6.8, VIS, lo, hi);
    this.price.set(s.line(p.slice(i0))); this.fast.set(s.line(a.slice(i0))); this.slow.set(s.line(b.slice(i0)));
    const e = this.N - 1;
    this.tell('checks', table([['prezzo > SMA200', `${num(p[e], 1)} e ${num(b[e], 1)}`, t.price], ['SMA50 > SMA200', `${num(a[e], 1)} e ${num(b[e], 1)}`, t.cross], ['6 mesi > 0', sign(t.ret126), t.m6], ['12 mesi − 1 > 0', sign(t.retSkip), t.m12]]));
    this.math(`\\text{trend\\_ok} = ${t.ok ? '\\k{\\text{vero}}' : '\\n{\\text{falso}}'}`, t.ok ? 'Tutte e quattro le condizioni sono vere' : 'Basta una condizione falsa per escludere il titolo');
  }

  // ---- step 3: two arrows
  makeMomentum() {
    const g = this.part('momentum');
    this.axis(g);
    this.mcurve = this.curve(g, Array.from({ length: VIS }, (_, i) => [-7 + (i / (VIS - 1)) * 14.2, 0, 0]), { color: C.data, width: 2.2 });
    this.skip = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: '#2A2C31', transparent: true, opacity: 0.75 })); g.add(this.skip);
    this.a6 = new Arrow3(this.stage, { radius: 0.045, head: 0.38, color: C.ink }); this.a12 = new Arrow3(this.stage, { radius: 0.045, head: 0.38, color: C.ink }); g.add(this.a6, this.a12);
    this.t6 = this.text(g, ' ', 0, 0, 0.3, { size: 0.4, overlay: true }); this.t12 = this.text(g, ' ', 0, 0, 0.3, { size: 0.4, overlay: true });
    this.text(g, 'ultimo mese', 7.2, -3.95, 0, { size: 0.26, color: C.dim, align: 'right' });
  }
  setMomentum(dur = 0) {
    const p = this.tilted(), i0 = this.i0, e = this.N - 1, vis = p.slice(i0), [lo, hi] = range(vis), s = scale(-7, -3.0, 14.2, 6.4, VIS, lo, hi), t = trendAt(p, sma(p, 50), sma(p, 200));
    this.mcurve.set(s.line(vis));
    const x0 = s.X(e - 21 - i0), x1 = s.X(VIS - 1); this.skip.scale.set(x1 - x0, 7.6, 1); this.skip.position.set((x0 + x1) / 2, 0.2, -0.05);
    const at = (i, z) => new THREE.Vector3(s.X(i - i0), s.Y(p[i]), z), arrow = (a, label, from, to, r, z, name, up) => {
      const A = at(from, z), B = at(to, z);
      a.children.forEach((m) => m.material.color.set(r > 0 ? C.ok : C.no));
      if (dur) { a.set(A, A); a.glide(A, B, { dur, delay: 0.5 + z, owner: this }); } else a.set(A, B);
      label.setText(`${name} ${sign(r)}`, r > 0 ? C.ok : C.no); // beside the arrow, clear of the price line
      const f = up > 0 ? 0.45 : 0.62, x = A.x + (B.x - A.x) * f, reach = label.width / 2 + 0.15, near = [];
      for (let i = 0; i < VIS; i++) if (Math.abs(s.X(i) - x) < reach) { near.push(s.Y(vis[i])); if (s.X(i) >= A.x && s.X(i) <= B.x) near.push(A.y + ((B.y - A.y) * (s.X(i) - A.x)) / (B.x - A.x)); }
      label.at(x, up > 0 ? Math.max(...near) + 0.45 : Math.max(-3.2, Math.min(...near) - 0.45), z + 0.1);
    };
    arrow(this.a12, this.t12, e - 252, e - 21, t.retSkip, 0.3, '12 mesi − 1', 1); arrow(this.a6, this.t6, e - 126, e, t.ret126, 0.5, '6 mesi', -1);
    this.tell('momentum', table([['6 mesi: 126 sedute', sign(t.ret126, pct, 1), t.m6], ['12 mesi, salta le ultime 21', sign(t.retSkip, pct, 1), t.m12]]));
    this.math(`\\frac{p_{t-21}}{p_{t-252}} - 1 = \\frac{\\d{${tnum(p[e - 21], 1)}}}{\\d{${tnum(p[e - 252], 1)}}} - 1 = ${t.m12 ? '\\k' : '\\n'}{${tpct(t.retSkip, 1)}}`, 'Il momentum a dodici mesi, escluso l’ultimo');
  }

  // ---- step 4: volatility and drawdown
  makeRisk() {
    const g = this.part('risk'), flat = Array.from({ length: VIS }, (_, i) => [-7 + (i / (VIS - 1)) * 14.2, 0, 0]);
    this.under = new Band(this.stage, VIS, { color: C.no, opacity: 0.35 }); g.add(this.under);
    this.peak = this.curve(g, flat, { color: C.dim, width: 1.4 }); this.rcurve = this.curve(g, flat, { color: C.data, width: 2.2 });
    this.rets = this.cells(g, VIS, { lit: false });
    this.lines(g, [-7.2, -3, 0, 7.4, -3, 0]);
    this.key(g, [['prezzo', C.data], ['massimo di 252 sedute', C.dim]]);
    this.text(g, 'rendimento di ogni giorno', -7.1, -4.35, 0, { size: 0.27, color: C.dim, align: 'left' });
    this.ret0 = returnsOf(this.base); this.ravg = this.ret0.slice(1).reduce((a, b) => a + b, 0) / (this.N - 1);
  }
  setRisk(dur = 0) {
    const r = Float64Array.from(this.ret0, (v, i) => (i ? Math.max(-0.6, this.ravg + (v - this.ravg) * this.noise) : 0)), p = new Float64Array(this.N);
    p[0] = 100; for (let i = 1; i < this.N; i++) p[i] = p[i - 1] * (1 + r[i]);
    const i0 = this.i0, top = rollingMax(p, 252), vis = p.slice(i0), tv = top.slice(i0), [lo, hi] = range(vis, tv), s = scale(-7, -1.7, 14.2, 5.4, VIS, lo, hi), last = r.slice(-63), mu = last.reduce((a, b) => a + b, 0) / 63;
    this.rcurve.set(s.line(vis)); this.peak.set(s.line(tv)); this.under.set(s.line(tv), s.line(vis));
    this.rets.to((i, put) => { const v = r[i0 + i], h = Math.max(-1.05, Math.min(1.05, v * 14)); put(s.X(i), -3 + h / 2, 0, 0.032, Math.abs(h) + 0.01, 0.03, i >= VIS - 63 ? (v < 0 ? NO : INK) : GREY); }, { dur, owner: this });
    const vol = Math.sqrt(last.reduce((a, v) => a + (v - mu) ** 2, 0) / 62) * YEAR, dd = p[this.N - 1] / top[this.N - 1] - 1, a = vol <= P.maxVol, b = dd >= P.maxDrawdown;
    this.tell('risk', table([['volatilità ≤ 65%', pct(vol), a], ['drawdown ≥ −45%', pct(dd), b]]));
    this.math(`\\sigma = \\text{dev}(r_1, \\ldots, r_{63}) \\times \\sqrt{252} = ${a ? '\\k' : '\\n'}{${tpct(vol)}} \\qquad \\text{drawdown} = \\frac{p}{\\max p} - 1 = ${b ? '\\k' : '\\n'}{${tpct(dd)}}`, 'La volatilità usa le ultime 63 sedute, le barre più chiare');
  }
}
