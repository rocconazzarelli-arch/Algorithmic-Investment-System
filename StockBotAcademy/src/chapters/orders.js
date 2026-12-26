import { Chapter, col, mix, BLOCK, GREY, DATA, NO, ASK, OK, INK } from './base.js';
import { unitSphere } from '../engine/actors.js';
import { C } from '../engine/colors.js';
import { sha256 } from '../model/sha256.js';
import { P } from '../model/bot.js';
import { slider, segment, button, row, fold, num, tnum, pct, int } from '../ui.js';

const STATES = ['accepted', 'partially_filled', 'filled', 'reconciled', 'timeout'], NODES = ['intent', 'sent', 'ID check', 'filled', 'positions'], EQUITY = 1000;

export class Orders extends Chapter {
  build() {
    const plan = this.market.plan;
    this.targets_ = Object.fromEntries(plan.chosen.map((c, i) => [c.symbol, Math.round(plan.weights[i] * 1e4) / 1e4])); this.extra = 0; this.state = 0; this.phase = 0; this.miss = 0;
    this.makeHash(); this.makeStates(); this.makeBook();
    const one = plan.weights[plan.chosen.findIndex((c) => c.symbol === 'SCR-27')] * EQUITY; this.one = one;
    this.steps = [
      {
        body: '<p>When you post a parcel you get a tracking number. The bot does the same: every order has an [[ID]], computed from the plan like a fingerprint.</p>',
        more: '<p>Before sending, the bot writes down what it is about to do. The name in the code is <b>client_order_id</b>, and it is deterministic: same plan, same ID. The recipe is [[SHA-256]]. After a timeout or a restart the bot looks for that ID; it does not blindly repeat the order.</p>',
        guess: {
          ask: 'One weight changes by 0.01%. How many of the 64 symbols of the fingerprint change?', options: ['Just one', 'About ten', 'Almost all'], right: 2,
          why: 'A different plan gets a completely different ID, so two orders can never be confused.',
          before: () => { this.view1(); this.extra = 0; this.setHash(1, true); this.math(''); },
          after: () => { this.view1(); this.extra = 0; this.setHash(0); this.after(0.6, () => { this.extra = 1; this.setHash(0.9); }); },
        },
        controls: () => [row(button('Change a weight by 0.01%', () => { this.extra++; this.setHash(0.7); }, true), button('Compute it again', () => this.setHash(0.7, true)), button('Original plan', () => { this.extra = 0; this.setHash(0.7); })), this.slot('hash')],
        enter: () => { this.view1(); this.setHash(1, true); },
      },
      {
        title: 'The answer never comes',
        body: '<p>“Order received” does not mean “bought”. And sometimes there is no reply at all.</p>',
        more: '<p><b>accepted</b> and <b>partially_filled</b> do not complete the plan. It takes the filled state, with a positive filled quantity and price. An ambiguous plan stays pending. The process lock prevents two writers on the same directory; a corrupted state stops the bot from starting. No lesson sends orders.</p>',
        guess: {
          ask: 'You send an order, the network drops, and no reply arrives. What do you do?', options: ['Send it again', 'Ask about its ID', 'Forget about it'], right: 1,
          why: (i) => (i === 0 ? 'The first order had arrived after all. Look: now you have bought twice.' : i === 2 ? 'Maybe you own the stock, maybe you do not. An account that you cannot read is dangerous.' : 'The ID tells you whether the order arrived, without any risk of buying twice.'),
          before: () => { this.view2(); this.setState(4); this.verdict.setText('no reply', C.no); this.math(''); },
          after: () => { this.view2(); const i = this.app.guesses[this.app.key]; this.wayCtl?.set(String(i < 0 ? 1 : i)); this.lost(i < 0 ? 1 : i, true); },
        },
        controls: () => [this.wayCtl = segment('No reply: what now?', [['0', 'Send again'], ['1', 'Ask about the ID'], ['2', 'Forget it']], this.way ?? '', (v) => this.lost(+v, true)), this.stateCtl = segment('Or look at each state', STATES.map((s, i) => [String(i), ['received', 'half done', 'filled', 'checked', 'no reply'][i]]), this.way === undefined ? String(this.state) : '', (v) => { this.way = undefined; this.wayCtl.set(''); this.setState(+v); }), this.slot('state')],
        enter: () => { this.view2(); this.way === undefined ? this.setState(this.state) : this.lost(this.way); },
      },
      {
        title: 'Sell first, buy later, check at the end',
        body: '<p>First the bot sells, so that the money is really there. Then it buys. At the end it compares the account with the plan.</p><p>In the last phase, drag the top of <span class="ask">CORE-B</span> out of its band.</p>',
        more: '<p>Sales must be filled before purchases are prepared. Then the actual positions must match the targets within max($1, <span class="ask">4%</span> of equity): this is what [[reconcile]] means. A conflict with manual orders or positions suspends the plan.</p>',
        controls: () => [this.phaseCtl = segment('Phase', [['0', 'Before'], ['1', 'Sales'], ['2', 'Purchases and check']], String(this.phase), (v) => this.setPhase(+v)), this.slot('book'), this.missBox = Object.assign(document.createElement('div'), { className: 'ctl' })].map((n) => { if (n === this.missBox) this.missSlider(); return n; }),
        enter: () => { this.show(['book']); this.frame({ box: [[-7.6, -3.6, 0], [7.4, 4.1, 0.6]], az: -15, el: 9, dur: 1.5 }); this.setBook(0.9); },
      },
    ];
    this.finish(1);
  }
  view1() { this.show(['hash']); this.frame({ box: [[-7.6, -3.9, 0], [7.4, 4.2, 1.6]], az: -19, el: 14, dur: 1.5 }); }
  view2() { this.show(['states']); this.frame({ box: [[-7.6, -2.9, -0.5], [7.6, 3.1, 0.8]], az: -14, el: 10, dur: 1.5 }); }
  setPhase(v) { this.phase = v; this.missSlider(); this.setBook(0.8); }
  missSlider() { this.missBox?.replaceChildren(...(this.phase === 2 ? [this.missCtl = slider('Mistake on CORE-B', { min: -0.08, max: 0.08, step: 0.005, value: this.miss, mark: 0, home: 'on plan', format: (v) => pct(v, 1) }, (v) => { this.miss = v; this.setBook(); })] : [])); }

  // ---- step 1: the identifier comes from the plan
  makeHash() {
    const g = this.part('hash');
    this.text(g, 'plan', -7.3, 3.75, 0, { size: 0.36, color: C.dim, align: 'left' });
    this.plines = Array.from({ length: 6 }, (_, i) => this.text(g, ' ', -7.3, 3.1 - i * 0.55, 0, { size: 0.36, align: 'left', mono: true }));
    this.text(g, 'SHA-256', 0.1, 3.75, 0, { size: 0.36, color: C.dim, align: 'left' });
    this.hex = this.cells(g, 64); this.htext = Array.from({ length: 64 }, (_, i) => this.text(g, ' ', ...this.hat(i), 0, { size: 0.34, mono: true, overlay: true }));
    this.text(g, 'plan_id: the first 16 symbols', -7.3, -1.15, 0, { size: 0.36, color: C.dim, align: 'left' }); this.pid = this.text(g, ' ', -7.3, -1.8, 0, { size: 0.62, align: 'left', mono: true, color: C.ask });
    this.text(g, 'client_order_id: plan, side, stock', -7.3, -2.75, 0, { size: 0.36, color: C.dim, align: 'left' }); this.cid = this.text(g, ' ', -7.3, -3.4, 0, { size: 0.62, align: 'left', mono: true });
  }
  hat(i) { return [0.45 + (i % 8) * 0.88, 2.95 - Math.floor(i / 8) * 0.56 * 0.95]; }
  setHash(dur, replay) {
    const t = Object.entries(this.targets_).map(([s, w], i) => [s, i ? w : Math.round((w + this.extra / 1e4) * 1e4) / 1e4]);
    const text = `{"regime": "RISK_ON", "stamp": "2026-12-01T15:00:00+00:00", "targets": {${t.slice().sort(([a], [b]) => (a < b ? -1 : 1)).map(([s, w]) => `"${s}": ${w}`).join(', ')}}}`, h = sha256(text), old = this.hash;
    this.hash = h;
    ['regime  RISK_ON', 'time    2026-12-01 15:00', ...t.map(([s, w]) => `${s.padEnd(8)}${num(w * 100)}%`)].forEach((s, i) => this.plines[i].setText(s, i === 2 && this.extra ? C.ask : C.ink));
    const lay = (grow) => (i, put) => { const [x, y] = this.hat(i), v = parseInt(h[i], 16), z = 0.05 + (v / 15) * 1.1 * grow; put(x, y, z / 2, 0.8, 0.46, z, i < 16 ? mix(col('#4A3A0E'), ASK, v / 15) : mix(BLOCK, INK, (v / 15) * 0.55)); };
    if (replay) this.hex.to(lay(0), { dur: 0 });
    this.hex.to(lay(1), { dur, stagger: (i) => i * 0.012, owner: this });
    this.htext.forEach((o, i) => { const [x, y] = this.hat(i), z = 0.05 + (parseInt(h[i], 16) / 15) * 1.1; o.setText(h[i], i < 16 ? '#111' : C.dim).at(x, y, z + 0.02); });
    this.pid.setText(h.slice(0, 16)); this.cid.setText(`lt-${h.slice(0, 10)}-b-${t[0][0].toLowerCase()}`);
    const diff = old ? [...h].filter((c, i) => c !== old[i]).length : 0;
    this.tell('hash', !old || diff === 0 ? 'Same plan, same fingerprint: not one symbol changes.' : `<strong>${diff} symbols out of 64</strong> are different. Another plan, another order.`);
    this.math('\\text{save the intent} \\;\\to\\; \\text{send} \\;\\to\\; \\text{check the }\\q{\\text{ID}}', 'The fingerprint is computed here, from the weights of the simulated portfolio');
  }

  // ---- step 2: where an order can be
  makeStates() {
    const g = this.part('states'), X = this.nx = (i) => (i - 2) * 3.3;
    this.rail = [0, 1, 2, 3].map((i) => this.curve(g, [[X(i) + 0.62, 1.2, 0], [X(i + 1) - 0.62, 1.2, 0]], { width: 2.4 }));
    this.nodes = this.cells(g, 5, { geometry: unitSphere }); this.ntext = NODES.map((s, i) => this.text(g, s, X(i), 0.2, 0, { size: 0.4 }));
    this.text(g, 'filled quantity', -6.6, -1.35, 0, { size: 0.32, color: C.dim, align: 'left' });
    this.fill = this.cells(g, 20); this.ftext = this.text(g, ' ', 6.6, -1.35, 0, { size: 0.36, align: 'right' });
    this.verdict = this.text(g, ' ', 0, 2.75, 0, { size: 0.5 });
  }
  // After the silence: the three things one could do, and where they lead. The order had in fact arrived.
  lost(i, replay = false) {
    this.wayCtl?.set(String(i)); this.stateCtl?.set('');
    const tail = () => {
      if (i === 1) { this.setState(3); this.verdict.setText('found: it had arrived, and it was filled once', C.ok); }
      else if (i === 0) {
        this.setState(3); this.ntext[1].setText('sent twice', C.no); this.ftext.setText('200%', C.no); this.verdict.setText('bought twice', C.no);
        this.fill.to((k, put) => put(-6.6 + (k + 0.5) * 0.66, -2.2, 0.35, 0.58, 1.0, 0.8, NO), { dur: 0.4, delay: 0.3, owner: this });
      } else { this.setState(4); this.verdict.setText('nobody knows', C.no); }
      this.state = 4; this.way = i;
      this.tell('state', [`$${int(2 * this.one)} of SCR-27 instead of $${int(this.one)}. A program that repeats blindly can empty an account.`, 'The bot asks: “do you know this ID?”. The broker says yes, so it does not send anything else.', 'The order may be sitting in the account, unseen. The plan stays open for ever.'][i]);
      this.math(['1 + 1 = \\n{2} \\text{ purchases}', '\\text{same } \\q{\\text{ID}} \\;\\Rightarrow\\; \\k{1} \\text{ purchase}', '\\n{?} \\text{ purchases}'][i], 'In all three cases the first order had arrived: only the reply was lost');
    };
    if (!replay) return tail();
    this.setState(4); this.verdict.setText('no reply', C.no); this.after(1.1, tail);
  }
  setState(s) {
    this.state = s;
    const reach = [2, 3, 4, 5, 2][s], late = s === 4, q = [0, 0.45, 1, 1, null][s], tone = late ? C.no : C.ok;
    this.nodes.to((i, put) => { const on = i < reach, r = on ? 0.42 : 0.26; put(this.nx(i), 1.2, 0, r, r, r, on ? col(late && i === 1 ? C.no : C.ok) : BLOCK); }, { dur: 0.4, stagger: (i) => i * 0.18, owner: this });
    this.rail.forEach((l, i) => { l.material.color.set(i < reach - 1 ? tone : '#2A2C31'); if (i < reach - 1) l.draw({ dur: 0.35, delay: 0.1 + i * 0.18, owner: this }); else l.cut(1); });
    this.ntext.forEach((t, i) => t.setText(NODES[i], i < reach ? C.ink : C.faint));
    this.fill.to((i, put) => put(-6.6 + (i + 0.5) * 0.66, -2.2, 0.2, 0.58, 0.62, 0.4, q === null ? col('#3A2220') : i < q * 20 ? (s > 1 ? OK : ASK) : BLOCK), { dur: 0.3, delay: 0.5, stagger: (i) => i * 0.03, owner: this });
    this.ftext.setText(q === null ? 'unknown' : pct(q), C.ink);
    this.verdict.setText(s === 3 ? 'plan completed' : 'plan pending', s === 3 ? C.ok : C.ask);
    this.tell('state', ['The broker has your order, but nothing has been bought yet. No new plan, no second order.', 'Only a part has been bought. The plan waits for the rest.', 'Everything has been bought. One thing is missing: comparing the account with the plan.', 'Bought and checked. Only now is the plan finished.', 'The network dropped after sending. The order may have arrived, or not.'][s]);
    this.math(`\\text{complete} = ${s > 1 && s < 4 ? '\\k' : '\\n'}{\\text{confirmed fills}} \\;\\wedge\\; ${s === 3 ? '\\k' : '\\n'}{\\text{reconciled positions}}`, 'Receipt, execution and reconciliation are different facts');
  }

  // ---- step 3: sells, buys, tolerance
  makeBook() {
    const g = this.part('book'), have = { 'CORE-B': 0.17, 'SAT-H': 0.2, 'SAT-E': 0.1 };
    this.book = ['SAT-H', ...Object.keys(this.targets_)].map((s) => ({ s, now: have[s] || 0, goal: this.targets_[s] || 0 }));
    this.bx = (i) => (i - 2) * 2.7; this.K = 17;
    this.lines(g, [-7.2, -2.7, 0, 7.2, -2.7, 0]);
    this.tol = this.cells(g, 5, { opacity: 0.35, lit: false }); this.hold = this.cells(g, 5); this.goal = this.cells(g, 5, { lit: false });
    this.names = this.book.map((b, i) => this.text(g, b.s, this.bx(i), -3.1, 0, { size: 0.36 })); this.acts = this.book.map((b, i) => this.text(g, ' ', this.bx(i), 0, 0.4, { size: 0.3 }));
    this.text(g, 'gold line and band: target and tolerance', -7.2, 4.0, 0, { size: 0.3, color: C.ask, align: 'left' });
    this.mgrip = this.handle(g, { axis: 'y', move: (_, y) => { const v = Math.max(-0.08, Math.min(0.08, Math.round(((y + 2.7) / this.K - this.book[1].goal) * 200) / 200)); this.miss = v; this.missCtl?.set(v); this.setBook(); } });
    this.cashText = this.text(g, ' ', 7.2, 4.0, 0, { size: 0.36, align: 'right' });
  }
  setBook(dur = 0) {
    const ph = this.phase, D = P.drift, held = this.book.map((b, i) => { const d = b.now - b.goal, sell = d > D, buy = -d > D; let v = b.now; if (sell && ph > 0) v = b.goal; if (buy && ph > 1) v = b.goal; if (ph > 1 && i === 1) v = Math.max(0, v + this.miss); return { v, sell, buy }; });
    const Y = (w) => -2.7 + w * this.K;
    this.tol.to((i, put) => { const g = this.book[i].goal, lo = Math.max(0, g - D), hi = g + D; put(this.bx(i), (Y(lo) + Y(hi)) / 2, 0, 1.75, Y(hi) - Y(lo), 0.04, mix(BLOCK, ASK, 0.5)); }, { dur: 0 });
    this.goal.to((i, put) => put(this.bx(i), Y(this.book[i].goal), 0.45, 1.75, 0.05, 0.05, ASK), { dur: 0 });
    const ok = held.map((h, i) => Math.abs(h.v - this.book[i].goal) <= Math.max(1 / EQUITY, D) + 1e-12), all = ok.every(Boolean);
    this.hold.to((i, put) => { const h = Math.max(0.02, held[i].v * this.K); put(this.bx(i), -2.7 + h / 2, 0.22, 1.15, h, 0.4, ph < 2 ? (held[i].sell && ph === 0 ? mix(GREY, NO, 0.7) : GREY) : ok[i] ? OK : NO); }, { dur, stagger: dur ? (i) => i * 0.12 : null, owner: this });
    this.mgrip.on = this.mgrip.visible = ph === 2; this.mgrip.put(this.bx(1), -2.7 + held[1].v * this.K, 0.6);
    this.acts.forEach((t, i) => { const h = held[i], usd = Math.abs(this.book[i].now - this.book[i].goal) * EQUITY; t.setText(ph === 0 ? (h.sell ? `sell $${int(usd)}` : h.buy ? `buy $${int(usd)}` : 'within 4%') : `$${int(h.v * EQUITY)}`, ph === 0 && h.sell ? C.no : ph === 2 && !ok[i] ? C.no : C.ink).at(this.bx(i), Y(Math.max(h.v, this.book[i].goal + D)) + 0.32, 0.4); });
    const cash = 1 - held.reduce((s, h) => s + h.v, 0); this.cashText.setText(`cash $${int(cash * EQUITY)}`);
    this.tell('book', ph < 2 ? (ph ? `SAT-H has been sold. Only now does the bot count the cash and prepare the purchases.` : `An invented account of $${int(EQUITY)}. The <span class="ask">gold bands</span> are the plan. Differences below 4% are left alone.`) : all ? 'Every bar ends inside its band: the plan is finished.' : '<span class="no">CORE-B is outside its band.</span> The plan stays open, and nothing new starts until it is clear why.');
    const b = this.book[1], gap = Math.abs(held[1].v - b.goal);
    this.math(ph < 2 ? this.lesson.tex : `|${tnum(held[1].v * EQUITY, 0)} - ${tnum(b.goal * EQUITY, 0)}| = ${tnum(gap * EQUITY, 0)} ${ok[1] ? '\\le' : '>'} \\max(1,\\ \\q{4\\%} \\cdot ${tnum(EQUITY, 0)}) = \\q{40}`, ph < 2 ? '' : 'The check on CORE-B, in dollars');
  }
}
