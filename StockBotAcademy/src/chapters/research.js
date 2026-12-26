import { Chapter, col, mix, BLOCK, GREY, DATA, NO, ASK, OK, INK } from './base.js';
import { C } from '../engine/colors.js';
import { TERMS, documents, risky, words, retrieve, review, afterReview } from '../model/news.js';
import { slider, segment, chips, field, fold, esc, num, tnum, pct, tpct } from '../ui.js';

const TITLE = 'SCR-27', HUES = ['#8CC7EE', C.data, '#2A6E9F', '#E0AE22', '#A87F14', '#E5604D', '#A23E30', '#C4C3BF', '#97979A', '#2BB698', '#B48CF0', '#6FD3BE'], OWN = 3; // nine words of the bot, three of the reader
const CASES = [
  { name: 'All fine', decision: 'allow', cards: 6, reason: 'Enough articles and no serious problem. The other checks still have to pass.' },
  { name: 'Too few articles', decision: 'abstain', cards: 1, reason: 'With fewer than two recent articles the LLM is not even asked. No new money.' },
  { name: 'Serious risk', decision: 'avoid', cards: 6, bad: true, reason: 'An article documents a serious problem: no new money.' },
  { name: 'LLM unreachable', decision: 'abstain', cards: 6, dead: true, reason: 'The credit is used up (HTTP 429) and no answer comes back. No answer means no new money.' },
  { name: 'Invented source', decision: 'abstain', cards: 6, fake: true, reason: 'The answer said “allow”, but it cites “z9”, which nobody gave it. The whole answer is thrown away.' },
];
// What the reader plays the reviewer with: a calm week and a dangerous one.
const DESKS = { calm: documents, storm: [risky, ...documents] };

// Two balanced lines, so every title has the same size.
const wrap = (s) => { const w = s.split(' '); if (s.length < 27) return s; let best = 1; for (let i = 1; i < w.length; i++) if (Math.abs(w.slice(0, i).join(' ').length * 2 - s.length) < Math.abs(w.slice(0, best).join(' ').length * 2 - s.length)) best = i; return w.slice(0, best).join(' ') + '\n' + w.slice(best).join(' '); };

export class Research extends Chapter {
  build() {
    this.r = retrieve(documents); this.days = 14; this.pick = 0; this.sc = 0; this.open_ = '1'; this.terms = new Set(TERMS); this.typed = '';
    this.desk = 'calm'; this.verdict = null; this.cites = new Set();
    this.makeTimeline(); this.makeScores(); this.makeGate(); this.makeDesk();
    this.steps = [
      {
        body: '<p>An [[LLM]] writes well, but it does not know this morning’s news. If you ask anyway, it may make something up.</p>',
        more: '<p>[[RAG]] stands for retrieval-augmented generation. <b>Retrieval</b>: find the right pages. <b>Augmented</b>: put them next to the question. <b>Generation</b>: only now, write the answer. The answers in this chapter are examples written by hand: no LLM is called here.</p>',
        guess: {
          ask: 'You ask an LLM how a company is doing today, and give it nothing to read. Which answer is safer?', options: ['Its best guess', '“I don’t have enough to say”'], right: 1,
          why: 'A guess can sound perfectly sure and be false. So the bot turns the question into an <b>open-book exam</b>: first it finds the articles, then it asks. That is [[RAG]].',
          before: () => { this.view0(); this.setBook('0', true); this.math(''); },
          after: () => { this.view0(); this.setBook('0'); this.after(1.8, () => { this.bookCtl?.set('1'); this.setBook('1'); }); },
        },
        controls: () => [this.bookCtl = segment('The exam', [['0', 'Closed book'], ['1', 'Open book']], this.open_, (v) => this.setBook(v)), this.slot('book')],
        enter: () => { this.view0(); this.setBook(this.open_); },
      },
      {
        title: 'Find: only fresh news',
        body: `<p>First the bot collects the articles. It keeps those about the right company, from the last <span class="ask">14 days</span>.</p><p>Drag the <span class="ask">gold line</span>. What happens with a very short memory? And with a long one?</p>`,
        more: '<p>The bot checks [[ticker]] and dates, splits the text into chunks and stores them in a small search index (SQLite FTS5). The LLM will read only that public context. These articles are invented.</p>',
        controls: () => [this.daysCtl = slider('Days to look back', { min: 0, max: 24, value: this.days, mark: 14 }, (v) => this.setDays(v)), this.slot('days'), fold('Read an article', this.readCtl = segment('', this.docs.map((d, i) => [String(i), String(i + 1)]), String(this.reading ?? 0), (v) => this.read(+v)), this.slot('read'))],
        enter: () => { this.show(['timeline']); this.frame({ box: [[-7.8, -3.9, 0], [7.6, 4.2, 0.6]], az: -17, el: 10, dur: 1.5 }); this.setDays(this.days, 0.8); this.read(this.reading ?? 0); },
      },
      {
        title: 'Choose: you are the search',
        body: '<p>Too many pages confuse. The search gives points to each article and keeps the best <span class="ask">six</span>.</p>',
        more: '<p>[[BM25]] gives points to each searched word: more if it is rare among the articles and if the text is short. Up to 6 articles with distinct links go through; if no word matches, the bot takes the most recent ones. It compares words, not meanings: no semantic embeddings, SEC filings or fair price. The articles may be barely relevant or depend on the same source.</p>',
        guess: {
          ask: 'You search for two words. One is in almost every article, the other in only one. Which one helps you more?', options: ['The common word', 'The rare word'], right: 1,
          why: 'A word that is everywhere does not tell the articles apart. A rare one points straight at the right page.',
          before: () => { this.view2(); this.reset(); this.growScores(); this.math(''); },
          after: () => { this.view2(); this.reset(); this.growScores(); },
        },
        controls: () => [this.ownCtl = field('Add your own word', { value: this.typed, placeholder: 'try: warehouse' }, (v) => { this.typed = v; this.search(); }), this.slot('doc'),
          this.termCtl = chips('Words the bot looks for', TERMS.map((t) => [t, t, this.terms.has(t)]), (t, on) => { on ? this.terms.add(t) : this.terms.delete(t); this.search(); })],
        enter: () => { this.view2(); this.search(0); this.growScores(); },
      },
      {
        title: 'Read: you are the reviewer',
        body: '<p>These are the pages the search found. Now do the LLM’s job: read, choose an answer, and name your sources.</p>',
        more: '<p><b>allow</b> does not predict a profit; <b>avoid</b> requires a documented material risk; <b>abstain</b> means that there is not enough [[evidence]]. The model cannot send orders. The identifiers of the [[citation|citations]] are verified; nothing proves that the sources support the reason.</p>',
        controls: () => [
          segment('Which week?', [['calm', 'Quiet week'], ['storm', 'Stormy week']], this.desk, (v) => { this.desk = v; this.cites.clear(); this.verdict = null; this.verdictCtl.set(''); this.reading2 = 0; this.setDesk(0.6); }),
          this.verdictCtl = segment('Your answer', [['allow', 'allow'], ['avoid', 'avoid'], ['abstain', 'abstain']], this.verdict ?? '', (v) => { this.verdict = v; this.setDesk(0.4); }),
          this.citeBox = Object.assign(document.createElement('div'), { className: 'ctl' }), this.slot('desk')],
        enter: () => { this.show(['desk', 'weights']); this.frame({ box: [[-7.9, -3.9, 0], [7.7, 4.3, 0.6]], az: -10, el: 6, dur: 1.5 }); this.setDesk(0.7); },
      },
      {
        title: 'When something goes wrong',
        body: '<p>Networks fail, credit runs out, and an LLM can invent a source. The bot needs an answer for those days too.</p>',
        more: '<p>The LLM must answer with decision, reason and citations, in a strict [[JSON]] form. In production: 4 attempts a day by default, a 6-hour cache and 650 output tokens.</p>',
        guess: {
          ask: 'The LLM does not reply. What should a careful bot do?', options: ['Buy anyway', 'Put in no new money', 'Sell everything'], right: 1,
          why: 'No answer is not a “yes”. What is already there stays: silence is no reason to sell either.',
          before: () => { this.view4(); this.setCase(0); this.math(''); },
          after: () => { this.view4(); this.sc = 3; this.caseCtl?.set('3'); this.setCase(3); },
        },
        controls: () => [this.caseCtl = segment('What happens?', CASES.map((c, i) => [String(i), c.name]), String(this.sc), (v) => this.setCase(+v)), this.slot('case')],
        enter: () => { this.view4(); this.setCase(this.sc); },
      },
    ];
    this.finish(4);
  }
  view0() { this.show(['gate']); this.frame({ box: [[-7.9, -1.2, -0.4], [7.7, 4.1, 1.4]], az: -15, el: 9, dur: 1.5 }); }
  view2() { this.show(['scores']); this.frame({ box: [[-7.9, -4, 0], [7.4, 4.3, 0.5]], az: -12, el: 7, dur: 1.5 }); }
  view4() { this.show(['gate', 'weights']); this.frame({ box: [[-7.9, -3.9, -0.4], [7.7, 4.1, 1.4]], az: -15, el: 9, dur: 1.5 }); }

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
    this.wgrip = this.handle(g, { axis: 'x', move: (x) => { const n = Math.max(0, Math.min(24, Math.round((6.9 - x) / 0.6 - 0.5))); if (n === this.days) return; this.daysCtl?.set(n); this.setDays(n, 0.12); } });
  }
  setDays(n, dur = 0.25) {
    this.days = n;
    const good = (d) => !d.other && d.age <= n;
    this.cards.to((i, put) => { const d = this.docs[i], [x, y] = this.spots[i]; put(x, y, 0, 4.1, 0.84, 0.06, good(d) ? mix(BLOCK, DATA, 0.42) : d.other ? mix(BLOCK, NO, 0.32) : col('#15171A')); }, { dur, stagger: dur > 0.5 ? (i) => i * 0.07 : null, owner: this });
    this.ctitles.forEach((t, i) => t.setText(wrap(this.docs[i].title), good(this.docs[i]) ? C.ink : this.docs[i].other ? '#E9B9B0' : '#7C7E85'));
    const x = this.tx(n + 0.5); this.wall.to([[x, -3.2, 0], [x, 4.2, 0]], { dur: Math.min(dur, 0.12), owner: this }); this.wgrip.put(x, -2.7, 0.15);
    const k = this.docs.filter(good).length;
    this.tell('days', k < 2 ? '<span class="no">Fewer than two articles.</span> The LLM will not even be asked.' : n > 14 ? 'Old notes come back in, with figures that have since been replaced.' : '<span class="no">Red</span> is a fresh article about another company: wrong [[ticker]], so it stays out. Point at a card to read it.');
    this.math(this.lesson.tex, `${k} articles out of ${this.docs.length} go into the index with a window of ${n} days`);
  }
  read(i) { this.reading = i; const [t, b] = this.docs[i].text.split('\n'); this.tell('read', `<strong>${esc(t)}</strong><br>${esc(b)}`); this.app.hint?.(); }

  // ---- step 2: BM25, word by word, on whatever words the reader chooses
  makeScores() {
    const g = this.part('scores'), n = this.r.candidates.length;
    this.pages = this.r.candidates; this.sy = (i) => 3.55 - i * 0.82 - (i > 5 ? 0.35 : 0); this.sk = 6.6 / this.r.scored[0].score; const Y = this.sy;
    this.stitles = this.pages.map((d) => this.text(g, d.title, -1.2, 0, 0, { size: 0.3, align: 'right', max: 6.3 }));
    this.lines(g, [-0.9, 3.95, 0, -0.9, Y(n - 1) - 0.3, 0]); this.lines(g, [-7.7, Y(5) - 0.6, 0, 7.2, Y(5) - 0.6, 0], { color: C.ask, width: 1.6 });
    this.text(g, 'the LLM reads only what is above this line', 7.2, Y(5) - 0.84, 0, { size: 0.24, color: C.ask, align: 'right' });
    this.bits = this.cells(g, n * HUES.length); this.stot = this.pages.map(() => this.text(g, ' ', 0, 0, 0, { size: 0.28, align: 'left' }));
    this.search(0);
  }
  reset() { this.terms = new Set(TERMS); this.typed = ''; this.ownCtl?.set(''); TERMS.forEach((t) => this.termCtl?.set(t, true)); this.pick = null; this.search(0); }
  search(dur = 0.5) {
    const own = [...new Set(words(this.typed))].filter((w) => !this.terms.has(w)).slice(0, OWN), list = [...TERMS.filter((t) => this.terms.has(t)), ...own];
    this.hue = (t) => HUES[TERMS.includes(t) ? TERMS.indexOf(t) : TERMS.length + own.indexOf(t)];
    const f = this.found = retrieve(documents, { terms: list }), order = f.fallback ? f.top.concat(f.all.filter((d) => !f.top.includes(d))) : [...f.scored, ...f.all.filter((d) => !(d.score > 0)).sort((a, b) => a.age - b.age)];
    this.list = list; this.place = this.pages.map((p) => order.findIndex((d) => d.id === p.id)); this.order = order;
    this.pages.forEach((p, i) => {
      const k = this.place[i], d = order[k], used = f.fallback ? k < 6 : k < 6 && d.score > 0, y = this.sy(k), w = Math.max(0, d.score) * this.sk;
      this.stitles[i].setText(p.title, k === this.pick ? C.ask : used ? C.ink : C.faint); this.stot[i].setText(d.score > 1e-4 ? num(d.score) : d.score > 0 ? 'almost nothing' : f.fallback && k < 6 ? 'one of the most recent' : 'no searched word', used ? C.ink : C.faint);
      for (const t of [this.stitles[i], this.stot[i]]) { const x = t === this.stitles[i] ? -1.2 : -0.9 + w + 0.2; if (dur) this.play({ dur, run: ((a, b) => (q) => t.at(a[0] + (x - a[0]) * q, a[1] + (b - a[1]) * q, 0))([t.position.x, t.position.y], y) }); else t.at(x, y, 0); }
    });
    this.bits.to(this.lay(1), { dur, owner: this });
    const used = f.top.length, hits = f.scored.length, mine = own.length ? own : null;
    this.pick = f.fallback ? null : Math.min(this.pick ?? 0, hits - 1);
    this.tell('doc', !list.length ? 'No words at all: the bot would take the six most recent articles.' : f.fallback ? 'No article contains these words. The bot falls back on the six most recent ones.' : hits < 2 ? `Only <b>one</b> article contains it. It is a precise answer, but the LLM wants at least two articles.` : mine ? `“${esc(mine.join(' '))}” changes the queue. ${hits} articles have at least one of the words.` : `${hits} articles have points. Click a row to see where its points come from.`);
    this.formula();
  }
  lay(grow) {
    const J = HUES.length;
    return (k, put) => {
      const i = Math.floor(k / J), j = k % J, r = this.place[i], d = this.order[r], t = this.list[j], v = t ? d.parts[j] : 0; let a = 0;
      for (let q = 0; q < Math.min(j, this.list.length); q++) a += d.parts[q];
      const w = Math.max(0.001, v * this.sk * grow - 0.03); put(-0.9 + a * this.sk * grow + w / 2, this.sy(r), 0.15, w, v > 1e-4 ? 0.52 : 0.001, 0.3, col(t ? this.hue(t) : HUES[0]));
    };
  }
  growScores() { this.bits.to(this.lay(0), { dur: 0 }); this.bits.to(this.lay(1), { dur: 0.7, delay: 0.5, stagger: (k) => (k % HUES.length) * 0.09 + this.place[Math.floor(k / HUES.length)] * 0.05, owner: this }); }
  // The points of one article, and where the biggest piece comes from.
  formula() {
    const d = this.pick === null ? null : this.order[this.pick];
    if (!d || !(d.score > 0)) return this.math('', '');
    const [v, j] = d.parts.map((x, q) => [x, q]).sort((a, b) => b[0] - a[0])[0], t = this.list[j], f = words(d.text).filter((w) => w === t).length, n = this.pages.length;
    this.math(`\\text{${t}}: \\;\\underbrace{${tnum(d.idf[j].idf)}}_{\\text{how rare}} \\cdot \\underbrace{\\frac{${f} \\cdot 2.2}{${f} + ${tnum(1.2 * (0.25 + (0.75 * d.n) / d.avg))}}}_{\\text{how often, how short the text}} = \\q{${tnum(v)}} \\text{ points}`, `In “${esc(d.title)}” the word appears ${f} ${f === 1 ? 'time' : 'times'}. It is in ${d.idf[j].n} ${d.idf[j].n === 1 ? 'article' : 'articles'} out of ${n}.`);
  }
  setPick(k) {
    this.pick = k; this.pages.forEach((p, i) => { const r = this.place[i]; this.stitles[i].setText(p.title, r === k ? C.ask : r < 6 && this.order[r].score > 0 ? C.ink : C.faint); });
    const d = this.order[k], best = d.parts.map((v, j) => [v, j]).sort((a, b) => b[0] - a[0]).filter(([v]) => v > 1e-4);
    this.tell('doc', best.length ? 'Words found: ' + best.map(([v, j]) => `<span style="color:${this.hue(this.list[j])}">${esc(this.list[j])}</span> ${num(v)}`).join(', ') + '.' : 'None of the searched words is in this article.');
    this.formula();
  }

  // ---- steps 0 and 4: the veto
  makeGate() {
    const g = this.part('gate');
    this.pile = this.cells(g, 6); this.box = this.cells(g, 1); this.wires = [this.curve(g, [[-4.1, 1.7, 0], [-2.0, 1.7, 0]], { color: C.dim, width: 2 }), this.curve(g, [[0.4, 1.7, 0], [2.0, 1.7, 0]], { color: C.dim, width: 2 })];
    this.ghostly = this.text(g, 'nothing to read', -5.7, 1.7, 0, { size: 0.34, color: C.faint });
    this.text(g, 'articles', -5.7, 3.75, 0, { size: 0.36, color: C.dim }); this.text(g, 'LLM', -0.8, 1.72, 1.16, { size: 0.62 }); this.text(g, 'answer', 4.6, 3.75, 0, { size: 0.36, color: C.dim });
    this.json = [0, 1, 2, 3, 4].map((i) => this.text(g, ' ', 2.3, 2.85 - i * 0.56, 0, { size: 0.33, align: 'left', mono: true, max: 5.4 }));
    const h = this.part('weights'), w = this.goal = this.market.plan.weights[this.market.plan.chosen.findIndex((c) => c.symbol === TITLE)];
    this.now = 0.04;
    this.text(h, `money for ${TITLE}`, -7.3, -1.35, 0, { size: 0.34, color: C.dim, align: 'left' });
    this.lines(h, [-7.3, -3.35, 0, 7.3, -3.35, 0]); this.bars = this.cells(h, 3); this.K = 11 / w;
    ['today', 'what the bot wanted', 'after the review'].forEach((s, i) => this.text(h, s, -4.2, -1.9 - i * 0.6, 0, { size: 0.3, color: i === 2 ? C.ink : C.dim, align: 'right', max: 3.1 }));
    this.btext = [0, 1, 2].map((i) => this.text(h, ' ', 0, -1.9 - i * 0.6, 0.2, { size: 0.3, align: 'left' }));
  }
  // The machine at the top: articles in, answer out.
  machine({ cards, bad, dead, decision, cite, lines, color, quiet }) {
    const goes = !dead && !quiet;
    this.pile.to((k, put) => { const on = k < cards; put(-5.7 + k * 0.05, 0.75 + k * 0.42, 0.1 + k * 0.1, on ? 2.7 : 0.001, on ? 0.3 : 0.001, 0.08, bad && k === 4 ? NO : mix(BLOCK, DATA, 0.5)); }, { dur: 0.5, stagger: (k) => k * 0.07, owner: this });
    this.dim(this.ghostly, cards ? 0 : 1, { dur: 0.3 });
    this.box.to((_, put) => put(-0.8, 1.7, 0.4, 2.3, 1.9, 1.4, goes ? col('#3A3D44') : col('#1C1E22')), { dur: 0.4, owner: this });
    this.wires[0].material.color.set(cards > 1 ? C.dim : '#2A2C31'); this.wires[1].material.color.set(goes ? color : '#2A2C31');
    this.wires[0].draw({ dur: 0.4, delay: 0.5, owner: this }); this.wires[1].draw({ dur: 0.4, delay: 1.1, owner: this });
    lines ??= ['{', `  "decision": "${decision}",`, `  "reason": "…",`, `  "citations": [${cite.map((c) => `"${c}"`).join(', ')}]`, '}'];
    this.json.forEach((t, k) => { t.setText(lines[k] || ' ', k === 1 ? color : C.ink); this.dim(t, 0, { dur: 0 }); this.dim(t, 1, { dur: 0.3, delay: 1.3 + k * 0.15 }); });
  }
  setBook(v, quiet = false) {
    this.open_ = v;
    const open = v === '1', docs = open ? this.r.top : [], cite = docs.slice(0, 2).map((d) => d.id), a = review(docs, 'allow', cite);
    if (quiet) return this.machine({ cards: 0, color: C.dim, decision: '', cite: [], lines: [' ', '  ?'], quiet });
    this.machine({ cards: docs.length, decision: a.decision, cite: open ? cite : [], color: open ? C.ok : C.ask });
    this.tell('book', open ? `With ${docs.length} articles in front of it, it can answer and say <b>where it read it</b>: ${cite.join(' and ')}. You can check.` : 'Nothing to read, nothing to cite. The honest answer is “abstain”: I cannot tell.');
    this.math(open ? '\\underbrace{\\text{find}}_{\\text{Retrieval}} \\;\\to\\; \\underbrace{\\text{put next to the question}}_{\\text{Augmented}} \\;\\to\\; \\underbrace{\\text{write}}_{\\text{Generation}}' : '\\text{question} \\;\\to\\; \\text{LLM} \\;\\to\\; \\q{\\text{abstain}}', open ? 'Three words, one idea: read before you answer' : 'A closed-book exam');
  }
  // The three bars at the bottom: a veto stops the weight from growing.
  weigh(decision, delay = 0, bad = false) {
    const plan = afterReview(this.now, this.goal, decision), color = decision === 'allow' ? C.ok : bad ? C.no : C.ask, v = [this.now, this.goal, plan];
    this.bars.to((k, put) => { const l = v[k] * this.K; put(-3.95 + l / 2, -1.9 - k * 0.6, 0.12, l, 0.4, 0.24, k < 2 ? GREY : col(color)); }, { dur: 0.7, delay, owner: this });
    this.btext.forEach((t, k) => t.setText(pct(v[k], 1), k === 2 ? color : C.dim).at(-3.75 + v[k] * this.K, -1.9 - k * 0.6, 0.2));
    this.math(decision === 'allow' ? `\\text{allow} \\;\\Rightarrow\\; w = w_{\\text{wanted}} = \\k{${tpct(plan, 1)}}` : `\\text{${decision}} \\;\\Rightarrow\\; w = \\min(w_{\\text{today}},\\, w_{\\text{wanted}}) = ${bad ? '\\n' : '\\q'}{${tpct(plan, 1)}}`, 'A veto blocks new money. It cannot make the bot buy more, and it does not force a sale.');
  }
  setCase(i) {
    this.sc = i;
    const s = CASES[i], cite = s.fake ? ['a2', 'z9'] : this.r.top.slice(0, 2).map((d) => d.id), few = s.cards < 2, color = s.decision === 'allow' ? C.ok : s.decision === 'avoid' ? C.no : C.ask;
    const lines = few || s.dead ? [' ', `  ${few ? 'not asked' : 'no answer'}`, '  counts as "abstain"'] : s.fake ? ['{', '  "decision": "allow",', '  "reason": "…",', '  "citations": ["a2", "z9"]', '}   z9 does not exist'] : undefined;
    this.machine({ ...s, cite, color, lines, quiet: few });
    this.tell('case', `<strong>${s.reason}</strong>`);
    this.weigh(s.decision, 1.5, s.bad);
  }

  // ---- step 3: the reader's desk
  makeDesk() {
    const g = this.part('desk');
    this.dcards = this.cells(g, 6, { lit: false }); this.spot = (i) => [-5.1 + (i % 3) * 5.0, 3.05 - Math.floor(i / 3) * 1.35];
    this.dtitles = Array.from({ length: 6 }, (_, i) => this.text(g, ' ', ...this.spot(i), 0.3, { size: 0.29, max: 4.4 })); this.dids = Array.from({ length: 6 }, (_, i) => this.text(g, ' ', this.spot(i)[0] - 2.2, this.spot(i)[1] + 0.64, 0.3, { size: 0.22, color: C.dim, align: 'left' }));
    this.reading2 = 0;
  }
  setDesk(dur = 0.4) {
    const docs = this.onDesk = retrieve(DESKS[this.desk]).top, now = docs[this.reading2] || docs[0];
    this.dcards.to((i, put) => { const d = docs[i], [x, y] = this.spot(i); if (!d) return put(x, y, 0, 0.001, 0.001, 0.001, BLOCK); put(x, y, d === now ? 0.12 : 0, 4.7, 1.0, 0.08, this.cites.has(d.id) ? mix(BLOCK, ASK, 0.45) : d === now ? mix(BLOCK, DATA, 0.6) : mix(BLOCK, DATA, 0.3)); }, { dur, owner: this });
    docs.forEach((d, i) => { this.dtitles[i].setText(wrap(d.title), C.ink); this.dids[i].setText(d.id + (this.cites.has(d.id) ? ', cited' : ''), this.cites.has(d.id) ? C.ask : C.dim); });
    if (!this.citeBox) return;
    this.citeBox.replaceChildren(chips('Your sources', [...docs.map((d) => [d.id, d.id, this.cites.has(d.id)]), ['z9', 'z9 (not on the desk)', this.cites.has('z9')]], (id, on) => { on ? this.cites.add(id) : this.cites.delete(id); const i = docs.findIndex((d) => d.id === id); if (i >= 0) this.reading2 = i; this.setDesk(0.3); this.citeBox.querySelector(`[data-v="${id}"]`)?.focus({ preventScroll: true }); }));
    const [title, text] = now.text.split('\n'), v = this.verdict, a = v && review(docs, v, [...this.cites]), storm = this.desk === 'storm';
    if (!v) { this.tell('desk', `<strong>${esc(title)}</strong><br>${esc(text)}`); this.weigh('abstain'); return this.math('', ''); }
    this.weigh(a.decision, 0, a.decision === 'avoid');
    const says = a.problem ? `<span class="no">Answer thrown away:</span> ${a.problem}. It counts as “abstain”.`
      : v === 'allow' ? (storm ? `<span class="no">Careful.</span> Article r1 says the company may not repay its debt, and new money goes in anyway. This is what the review is for.` : '<span class="ok">Sensible.</span> Several articles, and none shows a serious problem. The bot may go on, but the other checks remain.')
      : v === 'avoid' ? (storm ? (this.cites.has('r1') ? '<span class="ok">Exactly.</span> A serious problem, with its source. No new money goes in.' : 'Right decision, but the article that proves it is r1. Cite that one.') : 'It stops the purchase, but “avoid” needs a serious, documented problem. Which of these articles shows one?')
      : (storm ? 'It is safe: no new money. But here the danger is written down, so “avoid” says it better.' : 'It is safe, but there was enough to read. Too much caution also has a price.');
    this.tell('desk', says);
  }

  targets() { const { s } = this.app; return s === 1 ? [this.cards] : s === 2 ? [this.bits, ...this.stitles] : s === 3 ? [this.dcards] : []; }
  rowOf(hit) { const i = this.stitles.indexOf(hit.object); return this.place[i >= 0 ? i : Math.floor(hit.instanceId / HUES.length)]; }
  canClick() { return !this.app.asking && this.app.s > 0 && this.app.s < 4; }
  click(hit) {
    if (hit.object === this.cards) { this.read(hit.instanceId); this.readCtl?.set(String(hit.instanceId)); document.querySelector('#controls .fold')?.setAttribute('open', ''); }
    else if (hit.object === this.dcards) { const d = this.onDesk[hit.instanceId]; this.reading2 = hit.instanceId; this.cites.has(d.id) ? this.cites.delete(d.id) : this.cites.add(d.id); this.setDesk(0.3); }
    else this.setPick(this.rowOf(hit));
  }
  hover(hit) {
    const page = (d) => { const [t, b] = d.text.split('\n'); return `<div class="w">${esc(t)}</div>${esc(b)}`; };
    if (hit.object === this.cards) return page(this.docs[hit.instanceId]);
    if (hit.object === this.dcards) return this.onDesk[hit.instanceId] ? page(this.onDesk[hit.instanceId]) + '<br><span class="ask">click to cite it</span>' : null;
    const j = hit.instanceId % HUES.length, d = this.order[this.rowOf(hit)]; return hit.object === this.bits ? `${esc(this.list[j] || '')}: ${num(d.parts[j] || 0)}` : null;
  }
}
