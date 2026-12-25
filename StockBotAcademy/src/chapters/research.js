import { Chapter, col, mix, BLOCK, GREY, DATA, NO, ASK, OK, INK } from './base.js';
import { C } from '../engine/colors.js';
import { TERMS, documents, retrieve } from '../model/news.js';
import { slider, segment, esc, num, tnum, pct, tpct } from '../ui.js';

const TITLE = 'SCR-27', HUES = ['#8CC7EE', C.data, '#2A6E9F', '#E0AE22', '#A87F14', '#E5604D', '#A23E30', '#C4C3BF', '#97979A'];
const CASES = [
  { name: 'Enough evidence', decision: 'allow', cards: 6, reason: 'No material veto in this example; the other checks remain.' },
  { name: 'Missing sources', decision: 'abstain', cards: 1, reason: 'Not enough evidence: do not add exposure.' },
  { name: 'Material risk', decision: 'avoid', cards: 6, bad: true, reason: 'Documented material risk: veto on new buying.' },
  { name: 'API credit used up', decision: 'abstain', cards: 6, dead: true, reason: 'HTTP 429: the API credit is used up, no useful answer is generated.' },
];

// Two balanced lines, so every title has the same size.
const wrap = (s) => { const w = s.split(' '); if (s.length < 27) return s; let best = 1; for (let i = 1; i < w.length; i++) if (Math.abs(w.slice(0, i).join(' ').length * 2 - s.length) < Math.abs(w.slice(0, best).join(' ').length * 2 - s.length)) best = i; return w.slice(0, best).join(' ') + '\n' + w.slice(best).join(' '); };

export class Research extends Chapter {
  build() {
    this.r = retrieve(documents); this.days = 14; this.pick = 0; this.sc = 0;
    this.makeTimeline(); this.makeScores(); this.makeGate();
    this.steps = [
      {
        body: '<p><b>RAG</b> retrieves the news of the last 14 days, checks ticker and dates, splits it into chunks and indexes them in SQLite FTS5. The <b>LLM</b> will read only that public context.</p><p>These articles are invented. Only the recent ones about the right company stay <span class="data">lit</span>.</p>',
        controls: () => [slider('Window of days', { min: 2, max: 24, value: this.days, format: (v) => (v === 14 ? '14, like the bot' : v) }, (v) => this.setDays(v)), this.slot('days')],
        enter: () => { this.show(['timeline']); this.frame({ box: [[-7.8, -3.9, 0], [7.6, 4.2, 0.6]], az: -17, el: 10, dur: 1.5 }); this.setDays(this.days, 0.8); },
      },
      {
        title: 'Which news counts',
        body: '<p>BM25 gives points to each searched word: more if it is rare among the articles and if the text is short. Up to <span class="ask">6 articles</span> with distinct URLs go through.</p><p>It is lexical search: no semantic embeddings, SEC filings or fair price. The articles may be barely relevant or depend on the same source.</p>',
        controls: () => [segment('Article', this.rows.slice(0, 6).map((d, i) => [String(i), String(i + 1)]), String(this.pick), (v) => this.setPick(+v)), this.slot('doc')],
        enter: () => { this.show(['scores']); this.frame({ box: [[-7.9, -4, 0], [7.4, 4.3, 0.5]], az: -12, el: 7, dur: 1.5 }); this.growScores(); this.setPick(this.pick); },
      },
      {
        title: 'A reviewer, not a buyer',
        body: '<p>The LLM must answer with decision, reason and citations. The citation IDs are verified; nothing proves that the sources support the reason.</p><p><b>allow</b> does not predict a profit; <b>avoid</b> requires a documented material risk; <b>abstain</b> means that evidence or configuration is not enough. The model cannot send orders.</p>',
        controls: () => [segment('Choose an example situation', CASES.map((c, i) => [String(i), c.name]), String(this.sc), (v) => this.setCase(+v)), this.slot('case')],
        enter: () => { this.show(['gate']); this.frame({ box: [[-7.9, -3.9, -0.4], [7.7, 4.1, 1.4]], az: -15, el: 9, dur: 1.5 }); this.setCase(this.sc); },
      },
    ];
    this.finish(2);
  }

  // ---- step 1: news on a time line
  makeTimeline() {
    const g = this.part('timeline'), X = this.tx = (age) => 6.9 - age * 0.6, lane = [];
    this.docs = documents.slice().sort((a, b) => a.age - b.age);
    this.lines(g, [X(24), -3.2, 0, X(0), -3.2, 0]);
    [0, 7, 14, 21].forEach((d) => this.text(g, d ? `${d} days ago` : 'today', X(d), -3.6, 0, { size: 0.28, color: C.dim }));
    this.spots = this.docs.map((d) => { // first free lane, so that titles do not overlap
      const w = 4.1, x = Math.max(X(24) + w / 2, X(d.age) - w / 2 + 0.3); let l = 0;
      while (lane[l] !== undefined && lane[l] < x + w / 2 + 0.15) l++;
      lane[l] = x - w / 2; return [x, 3.6 - l * 1.02];
    });
    this.cards = this.cells(g, this.docs.length, { lit: false });
    this.ctitles = this.docs.map((d, i) => this.text(g, wrap(d.title), this.spots[i][0], this.spots[i][1], 0.12, { size: 0.25 }));
    this.wall = this.curve(g, [[0, -3.2, 0], [0, 4.2, 0]], { color: C.ask, width: 2 });
  }
  setDays(n, dur = 0.25) {
    this.days = n;
    const good = (d) => !d.other && d.age <= n;
    this.cards.to((i, put) => { const d = this.docs[i], [x, y] = this.spots[i]; put(x, y, 0, 4.1, 0.84, 0.06, good(d) ? mix(BLOCK, DATA, 0.42) : d.other ? mix(BLOCK, NO, 0.32) : col('#15171A')); }, { dur, stagger: dur > 0.5 ? (i) => i * 0.07 : null, owner: this });
    this.ctitles.forEach((t, i) => t.setText(wrap(this.docs[i].title), good(this.docs[i]) ? C.ink : this.docs[i].other ? '#E9B9B0' : '#7C7E85'));
    const x = this.tx(n + 0.5); this.wall.to([[x, -3.2, 0], [x, 4.2, 0]], { dur, owner: this });
    const k = this.docs.filter(good).length;
    this.tell('days', 'In <span class="no">red</span>, a recent article about another company: the ticker does not match. Move the pointer over a card to read it.');
    this.math(this.lesson.tex, `${k} articles out of ${this.docs.length} enter the index with a window of ${n} days`);
  }

  // ---- step 2: BM25, word by word
  makeScores() {
    const g = this.part('scores'), rest = this.r.candidates.filter((d) => !this.r.scored.some((s) => s.id === d.id)).map((d) => ({ ...d, score: 0, parts: TERMS.map(() => 0) }));
    this.rows = [...this.r.scored, ...rest];
    const Y = this.sy = (i) => 3.55 - i * 0.82 - (i > 5 ? 0.35 : 0); this.sk = 6.6 / this.r.scored[0].score;
    this.stitles = this.rows.map((d, i) => this.text(g, d.title, -1.2, Y(i), 0, { size: 0.3, align: 'right', max: 6.3, color: i < 6 ? C.ink : C.faint }));
    this.lines(g, [-0.9, 3.95, 0, -0.9, Y(this.rows.length - 1) - 0.3, 0]); this.lines(g, [-7.7, Y(5) - 0.6, 0, 7.2, Y(5) - 0.6, 0], { color: C.ask, width: 1.6 });
    this.bits = this.cells(g, this.rows.length * 9);
    this.stot = this.rows.map((d, i) => this.text(g, d.score ? num(d.score) : 'no searched word', -0.9 + d.score * this.sk + 0.2, Y(i), 0, { size: 0.28, align: 'left', color: d.score ? C.ink : C.faint }));
  }
  growScores() {
    const lay = (grow) => (k, put) => { const r = Math.floor(k / 9), j = k % 9, d = this.rows[r]; let a = 0; for (let i = 0; i < j; i++) a += d.parts[i]; const w = Math.max(0.001, d.parts[j] * this.sk * grow - 0.03); put(-0.9 + a * this.sk * grow + w / 2, this.sy(r), 0.15, w, d.parts[j] ? 0.52 : 0.001, 0.3, col(HUES[j])); };
    this.bits.to(lay(0), { dur: 0 }); this.bits.to(lay(1), { dur: 0.7, delay: 0.5, stagger: (k) => (k % 9) * 0.09 + Math.floor(k / 9) * 0.05, owner: this });
  }
  setPick(i) {
    this.pick = i;
    const d = this.rows[i], best = d.parts.map((v, j) => [v, j]).sort((a, b) => b[0] - a[0]).filter(([v]) => v);
    this.stitles.forEach((t, k) => t.setText(this.rows[k].title, k === i ? C.ask : k < 6 ? C.ink : C.faint));
    this.tell('doc', 'Words found: ' + best.map(([v, j]) => `<span style="color:${HUES[j]}">${TERMS[j]}</span> ${num(v)}`).join(', ') + '.');
    const [v, j] = best[0], f = Math.round(d.text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w === TERMS[j]).length);
    this.math(`\\text{${TERMS[j]}}: \\; \\ln\\frac{N - n + 0.5}{n + 0.5} \\cdot \\frac{f\\,(k_1 + 1)}{f + k_1\\big(1 - b + b\\,\\frac{L}{\\bar L}\\big)} = ${tnum(d.idf[j].idf)} \\cdot \\frac{${f} \\cdot 2.2}{${f} + ${tnum(1.2 * (0.25 + (0.75 * d.n) / d.avg))}} = \\q{${tnum(v)}}`, `The word appears ${f} ${f === 1 ? 'time' : 'times'} here, and in ${d.idf[j].n} ${d.idf[j].n === 1 ? 'article' : 'articles'} out of ${this.r.candidates.length}`);
  }

  // ---- step 3: the veto
  makeGate() {
    const g = this.part('gate');
    this.pile = this.cells(g, 6); this.box = this.cells(g, 1); this.wires = [this.curve(g, [[-4.1, 1.7, 0], [-2.0, 1.7, 0]], { color: C.dim, width: 2 }), this.curve(g, [[0.4, 1.7, 0], [2.0, 1.7, 0]], { color: C.dim, width: 2 })];
    this.text(g, 'evidence', -5.7, 3.75, 0, { size: 0.36, color: C.dim }); this.text(g, 'LLM', -0.8, 1.72, 1.16, { size: 0.62 }); this.text(g, 'JSON', 4.6, 3.75, 0, { size: 0.36, color: C.dim });
    this.json = [0, 1, 2, 3, 4].map((i) => this.text(g, ' ', 2.3, 2.85 - i * 0.56, 0, { size: 0.33, align: 'left', mono: true, max: 5.4 }));
    const w = this.goal = this.market.plan.weights[this.market.plan.chosen.findIndex((c) => c.symbol === TITLE)];
    this.now = 0.04;
    this.text(g, `weight of ${TITLE}`, -7.3, -1.35, 0, { size: 0.34, color: C.dim, align: 'left' });
    this.lines(g, [-7.3, -3.35, 0, 7.3, -3.35, 0]); this.bars = this.cells(g, 3); this.K = 11 / w;
    ['today', 'computed target', 'weight in the plan'].forEach((s, i) => this.text(g, s, -4.2, -1.9 - i * 0.6, 0, { size: 0.3, color: i === 2 ? C.ink : C.dim, align: 'right', max: 3.1 }));
    this.btext = [0, 1, 2].map((i) => this.text(g, ' ', 0, -1.9 - i * 0.6, 0.2, { size: 0.3, align: 'left' }));
  }
  setCase(i) {
    this.sc = i;
    const s = CASES[i], goes = !s.dead && s.cards > 1, plan = s.decision === 'allow' ? this.goal : Math.min(this.now, this.goal), color = s.decision === 'allow' ? C.ok : s.decision === 'avoid' ? C.no : C.ask;
    this.pile.to((k, put) => { const on = k < s.cards; put(-5.7 + k * 0.05, 0.75 + k * 0.42, 0.1 + k * 0.1, on ? 2.7 : 0.001, on ? 0.3 : 0.001, 0.08, s.bad && k === 4 ? NO : mix(BLOCK, DATA, 0.5)); }, { dur: 0.5, stagger: (k) => k * 0.07, owner: this });
    this.box.to((_, put) => put(-0.8, 1.7, 0.4, 2.3, 1.9, 1.4, goes ? col('#3A3D44') : col('#1C1E22')), { dur: 0.4, owner: this });
    this.wires[0].material.color.set(s.cards > 1 ? C.dim : '#2A2C31'); this.wires[1].material.color.set(goes ? color : '#2A2C31');
    this.wires[0].draw({ dur: 0.4, delay: 0.5, owner: this }); this.wires[1].draw({ dur: 0.4, delay: 1.1, owner: this });
    const cite = goes ? this.r.top.slice(0, 2).map((d) => `"${d.id}"`).join(', ') : '';
    const lines = ['{', `  "decision": "${s.decision}",`, `  "reason": "…",`, `  "citations": [${cite}]`, '}'];
    this.json.forEach((t, k) => { t.setText(lines[k], k === 1 ? color : C.ink); this.dim(t, 0, { dur: 0 }); this.dim(t, 1, { dur: 0.3, delay: 1.3 + k * 0.15 }); });
    const v = [this.now, this.goal, plan];
    this.bars.to((k, put) => { const l = v[k] * this.K; put(-3.95 + l / 2, -1.9 - k * 0.6, 0.12, l, 0.4, 0.24, k < 2 ? GREY : col(color)); }, { dur: 0.7, delay: 1.5, owner: this });
    this.btext.forEach((t, k) => t.setText(pct(v[k], 1), k === 2 ? color : C.dim).at(-3.75 + v[k] * this.K, -1.9 - k * 0.6, 0.2));
    this.tell('case', `<strong>${s.reason}</strong><br>The answer is an example written by hand: no LLM is called here.`);
    this.math(s.decision === 'allow' ? `\\text{allow} \\;\\Rightarrow\\; w = w_{\\text{target}} = \\k{${tpct(plan, 1)}}` : `\\text{${s.decision}} \\;\\Rightarrow\\; w = \\min(w_{\\text{today}},\\, w_{\\text{target}}) = ${s.bad ? '\\n' : '\\q'}{${tpct(plan, 1)}}`, 'A veto blocks increases. It cannot make the bot buy more, and it does not force a sale.');
  }

  targets() { return this.app.s === 0 ? [this.cards] : this.app.s === 1 ? [this.bits] : []; }
  hover(hit) {
    if (hit.object === this.cards) { const d = this.docs[hit.instanceId], [t, b] = d.text.split('\n'); return `<div class="w">${esc(t)}</div>${esc(b)}`; }
    const d = this.rows[Math.floor(hit.instanceId / 9)], j = hit.instanceId % 9; return `${TERMS[j]}: ${num(d.parts[j])}`;
  }
}
