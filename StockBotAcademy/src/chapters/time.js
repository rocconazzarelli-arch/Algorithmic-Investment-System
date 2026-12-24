import { Chapter, scale, range, col, mix, BLOCK, GREY, DATA, NO, ASK, OK, INK } from './base.js';
import { C } from '../engine/colors.js';
import { P, tradingWindow, sma, trendAt } from '../model/bot.js';
import { replay, random } from '../model/market.js';
import { slider, segment, table, num, tnum, pct, tpct } from '../ui.js';

const OPEN = 570, clock = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`, MONTHS = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

export class Time extends Chapter {
  build() {
    this.min = 645; this.close = 960; this.gap = -0.2; this.year = replay(this.market);
    this.makeDay(); this.makeYear(); this.makeGap();
    this.steps = [
      {
        body: '<p>Il processo si sveglia ogni 300 secondi, un cubo alla volta, ma valuta i segnali una volta per seduta: al primo risveglio dentro la <span class="ok">finestra</span>.</p><p>Il clock Alpaca decide se il mercato è aperto. Il bot attende 30 minuti dall’apertura e smette di valutare negli ultimi 60 minuti prima della chiusura, anche nelle sedute abbreviate.</p>',
        controls: () => [slider('Avanza nella seduta ordinaria USA', { min: OPEN, max: 960, step: 5, value: this.min, format: clock }, (v) => this.setMinute(v)), segment('Seduta', [['960', 'Ordinaria'], ['780', 'Abbreviata']], String(this.close), (v) => { this.close = +v; this.setMinute(this.min, 0.5); })],
        enter: () => { this.show(['day']); this.frame({ box: [[-7.6, -2.6, -0.6], [7.6, 3.2, 1.6]], az: -18, el: 18, dur: 1.5 }); this.setMinute(this.min, 0.8); },
      },
      {
        title: 'Un anno di decisioni',
        body: '<p>Ogni cubo è una seduta simulata. Il bot ribilancia al cambio mese, al passaggio da <span class="ok">RISK_ON</span> a <span class="no">RISK_OFF</span> o dopo tre sedute di debolezza confermata di un titolo gestito: sono i cubi <span class="ask">in oro</span>.</p><p>Un piano pendente viene riconciliato prima di tutto il resto.</p>',
        controls: () => [this.slot('year')],
        enter: () => { this.show(['year']); this.frame({ box: [[-7.4, -4.1, 0], [7.4, 4.3, 0.8]], az: -14, el: 12, dur: 1.5 }); this.setYear(); },
      },
      {
        title: 'Quello che il bot non può fare',
        body: '<p>Nessuno stop-loss residente al broker, rischio di gap, stime di covarianza instabili, notizie non necessariamente indipendenti e nessun backtest completo di redditività. I test verificano comportamenti, non profitti futuri.</p><p>Server, dati o credito LLM mancanti possono interrompere parti del sistema: Running su AWS non prova che il codice stia lavorando bene.</p>',
        controls: () => [slider('Salto del prezzo nella notte', { min: -0.5, max: 0, step: 0.01, value: this.gap, format: (v) => pct(v) }, (v) => this.setGap(v)), this.slot('gap')],
        enter: () => { this.show(['gap']); this.frame({ box: [[-7.6, -3.9, 0], [7.4, 4, 0]], az: -13, el: 7, dur: 1.5 }); this.setGap(this.gap); this.gcurve.draw({ dur: 1.8, delay: 0.3, owner: this }); },
      },
    ];
    this.finish(0);
  }

  // ---- step 1: one session, one cube every five minutes
  makeDay() {
    const g = this.part('day'); this.dx = (m) => -7.2 + ((m - OPEN) / 390) * 14.4;
    this.ticks = this.cells(g, 79); this.hand = this.curve(g, [[0, -1.6, 0.9], [0, 1.6, 0.9]], { color: C.ask, width: 2.6 }); this.htext = this.text(g, ' ', 0, 1.95, 0.9, { size: 0.5, color: C.ask });
    [570, 600, 780, 900, 960].forEach((m) => this.text(g, clock(m), this.dx(m), -1.75, 0, { size: 0.32, color: C.dim }));
    this.status = this.text(g, ' ', 0, 2.95, 0, { size: 0.6 }); this.sw = this.text(g, ' ', 0, -2.4, 0, { size: 0.32, color: C.ok });
  }
  setMinute(m, dur = 0) {
    this.min = m;
    const first = Array.from({ length: 79 }, (_, i) => OPEN + i * 5).find((t) => tradingWindow(t, this.close) === 'ok');
    this.ticks.to((i, put) => {
      const t = OPEN + i * 5, w = tradingWindow(t, this.close), past = t <= m, eva = t === first, h = eva ? 2.1 : w === 'ok' ? 0.85 : w === 'chiuso' ? 0.12 : 0.45, hue = eva ? ASK : w === 'ok' ? OK : w === 'chiuso' ? BLOCK : GREY;
      put(this.dx(t), -1.3 + h / 2, 0, 0.13, h, 0.6, past ? hue : mix(BLOCK, hue, 0.22));
    }, { dur, stagger: dur > 0.6 ? (i) => i * 0.01 : null, owner: this });
    const w = tradingWindow(m, this.close), x = this.dx(m); this.hand.set([[x, -1.3, 0.7], [x, 1.55, 0.7]]); this.htext.setText(clock(m)).at(Math.max(-6.6, Math.min(6.6, x)), 1.85, 0.7);
    this.status.setText({ ok: m === first ? 'finestra ammessa: qui il bot valuta' : 'finestra ammessa: oggi ha già valutato', attesa: 'troppo presto: attesa di 30 minuti', tardi: 'troppo vicino alla chiusura', chiuso: 'mercato chiuso' }[w], w === 'ok' ? C.ok : C.ask);
    const end = this.close - 60; this.sw.setText(`finestra ammessa ${clock(600)} – ${clock(end)}`).at((this.dx(600) + this.dx(end)) / 2, -2.4, 0);
    this.math(`\\text{${clock(OPEN)}} + \\q{30\\text{ min}} \\;\\le\\; \\text{ora} \\;\\le\\; \\text{${clock(this.close)}} - \\q{60\\text{ min}}`, `Orari di New York. Risvegli fino a ora: ${(m - OPEN) / 5 + 1}. Valutazioni: ${m >= first ? 1 : 0}.`);
  }

  // ---- step 2: the year replayed with the bot's own rules
  makeYear() {
    const g = this.part('year'); this.days = this.cells(g, this.year.length);
    let row = -1, last = -1, c = 0; this.spot = this.year.map((e) => { const m = e.date.getUTCMonth(); if (m !== last) { row++; c = 0; last = m; this.text(g, MONTHS[m], -6.3, 3.75 - row * 0.66, 0, { size: 0.36, color: C.dim, align: 'right' }); } return [-5.8 + c++ * 0.47, 3.75 - row * 0.66]; });
    this.year.forEach((e, i) => { if (!e.off && !e.weak) return; const [x, y] = this.spot[i]; this.text(g, e.off ? 'R' : 'D', x, y, 0.93, { size: 0.3, color: '#111' }); });
  }
  setYear() {
    const lay = (up) => (i, put) => { const e = this.year[i], [x, y] = this.spot[i], z = e.due && up ? 0.9 : 0.14; put(x, y, z / 2, 0.4, 0.55, z, e.due && up ? ASK : e.regime === 'RISK_ON' ? mix(BLOCK, OK, 0.5) : mix(BLOCK, NO, 0.6)); };
    this.days.to((i, put) => put(...this.spot[i], 0, 0.4, 0.55, 0.05, BLOCK), { dur: 0 }); this.days.to(lay(1), { dur: 0.4, delay: 0.5, stagger: (i) => i * 0.012, owner: this });
    const n = (f) => this.year.filter(f).length, due = n((e) => e.due), off = n((e) => e.regime === 'RISK_OFF');
    this.tell('year', table([['cambio di mese', num(n((e) => e.month), 0)], ['R: passaggio a RISK_OFF', num(n((e) => e.off), 0)], ['D: debolezza confermata', num(n((e) => e.weak), 0)], ['sedute in RISK_OFF', num(off, 0)]]));
    this.math(`\\q{${due}} \\text{ ribilanciamenti dovuti in } ${this.year.length} \\text{ sedute}`, `Negli altri ${this.year.length - due} giorni il bot guarda e non fa nulla. I titoli gestiti sono quelli del portafoglio simulato.`);
  }

  // ---- step 3: a jump while everybody sleeps
  makeGap() {
    const g = this.part('gap'), rng = random(5), p = [100]; for (let i = 1; i < 60; i++) p.push(p[i - 1] * (1 + 0.0022 + 0.009 * rng.n())); this.g0 = p;
    const s = this.gs = scale(-7, -2.9, 14, 6.4, 60, 45, 122);
    this.lines(g, [-7.2, -3.1, 0, 7.2, -3.1, 0]);
    this.gcurve = this.curve(g, s.line(p), { color: C.data, width: 2.4 }); this.checks = this.cells(g, 60, { lit: false });
    this.jump = this.curve(g, [[0, 0, 0.05], [0, 1, 0.05]], { color: C.no, width: 4 }); this.jtext = this.text(g, ' ', 0, 0, 0.1, { size: 0.5, color: C.no, align: 'left' });
    this.text(g, 'ogni punto in basso è l’unica valutazione della seduta', -7.1, -3.6, 0, { size: 0.3, color: C.dim, align: 'left' });
  }
  setGap(v) {
    this.gap = v;
    const s = this.gs, at = 38, q = this.g0.map((x, i) => (i > at ? x * (1 + v) : x)); this.gcurve.set(s.line(q)); this.gcurve.cut(1);
    const x = (s.X(at) + s.X(at + 1)) / 2; this.jump.set([[x, s.Y(q[at]), 0.05], [x, s.Y(q[at + 1]), 0.05]]); this.jtext.setText(v ? pct(v) : ' ').at(x + 0.35, (s.Y(q[at]) + s.Y(q[at + 1])) / 2, 0.1);
    this.checks.to((i, put) => put(s.X(i), -3.1, 0, 0.1, 0.1, 0.1, i === at + 1 ? NO : i > at ? GREY : OK), { dur: 0 });
    this.tell('gap', 'Il salto avviene a mercato chiuso, tra due valutazioni. Quando il bot si sveglia la perdita c’è già: può limitarla solo il peso deciso prima.');
    this.math(`\\Delta_{\\text{portafoglio}} = w \\cdot \\text{salto} = \\q{0{,}35} \\cdot (${tpct(v)}) = \\n{${tpct(P.cap * v, 1)}}`, `Esempio con il peso massimo del 35%. ${this.lesson.tex ? 'Processo attivo, strategia redditizia e ordine eseguito restano tre cose diverse.' : ''}`);
  }

  targets() { return this.app.s === 1 ? [this.days] : []; }
  hover(hit) { const e = this.year[hit.instanceId]; return `<div class="w">${e.date.getUTCDate()} ${MONTHS[e.date.getUTCMonth()]}</div>${e.regime}, breadth ${pct(e.breadth)}${e.month ? '<br>cambio di mese' : ''}${e.off ? '<br>passaggio a RISK_OFF' : ''}${e.weak ? `<br>${e.weak} debole da tre sedute` : ''}`; }
}
