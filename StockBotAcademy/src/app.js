import { Stage } from './engine/stage.js';
import { fade, THREE } from './engine/actors.js';
import { el, tex, esc } from './ui.js';
import { LESSONS, EDITION, DISCLAIMER } from './content.js';
import { WORDS, say } from './words.js';
import { makeMarket, analyse, portfolio } from './model/market.js';
import { predict } from './model/bot.js';
import predictions from './model/predictions.json';
import { Decisions } from './chapters/decisions.js';
import { Watchlist } from './chapters/watchlist.js';
import { Trend } from './chapters/trend.js';
import { Regime } from './chapters/regime.js';
import { Ranking } from './chapters/ranking.js';
import { Prediction } from './chapters/prediction.js';
import { Validation } from './chapters/validation.js';
import { Weights } from './chapters/weights.js';
import { Research } from './chapters/research.js';
import { Orders } from './chapters/orders.js';
import { Time } from './chapters/time.js';
import { Story } from './chapters/story.js';

const CHAPTERS = [Decisions, Watchlist, Trend, Regime, Ranking, Prediction, Validation, Weights, Research, Orders, Time, Story];
const $ = (id) => document.getElementById(id);

// Notes and progress live in the preferences of the Mac app. In a plain browser they go to localStorage.
const native = window.webkit?.messageHandlers?.academy;
const store = window.ACADEMY || { completed: localStorage['academy.completed'] || '', notes: LESSONS.map((_, i) => localStorage['academy.note.' + i] || '') };

class App {
  constructor() {
    this.stage = new Stage($('stage'));
    this.c = 0; this.s = 0;
    this.notes = LESSONS.map((_, i) => store.notes[i] || '');
    this.guesses = {}; // what the reader answered, kept until the app closes
    this.studied = new Set(String(store.completed).split(',').filter((x) => /^\d+$/.test(x)).map(Number));
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) this.stage.clock.speed = 12;
    if (native) document.body.classList.add('mac');
  }

  // The portfolio the bot would build on the invented market, for each regime.
  planFor(regime) { return (this.plans ??= {})[regime] ??= regime === this.market.regime ? this.market.plan : portfolio(this.market, regime); }

  // Features, folds and model of one title, computed on request and then kept.
  study(symbol) { return (this.studies ??= {})[symbol] ??= predict(this.market.frames.get(symbol)); }

  shell(op, data = {}) {
    if (native) native.postMessage({ op, ...data });
    else if (op === 'save') localStorage[data.key] = data.value;
  }

  async start() {
    await Promise.all(['40px StockBotSerif', '40px KaTeX_Main', 'italic 40px KaTeX_Math'].map((f) => document.fonts.load(f)));
    this.market = makeMarket();
    for (const k of analyse(this.market, predictions)) document.querySelector('#loader i').style.transform = `scaleX(${k})`;
    this.wire();
    this.layout();
    document.body.classList.remove('loading');
    const [c, s] = (location.hash.match(/\d+/g) || [0, 0]).map(Number);
    this.go(LESSONS[c] ? c : 0, s || 0);
  }

  wire() {
    LESSONS.forEach((l, i) => $('chapters').append(el('button', { onclick: () => this.go(i, 0), title: l.title }, l.short, el('i'))));
    ['Understand', 'In the code', 'Test yourself'].forEach((name, i) => $('modes').append(el('button', { onclick: () => this.go(this.c, i ? this.chapter.concepts + i - 1 : 0) }, name)));
    $('next').onclick = () => this.move(1);
    $('back').onclick = () => this.move(-1);
    $('again').onclick = () => this.replay();
    $('done').onclick = () => { this.toggleDone(); this.chapter?.doneLabel?.(); };
    $('open-book').onclick = () => this.book();
    for (const [id, words] of [['tab-notes', false], ['tab-words', true]]) $(id).onclick = () => this.shelf(words);
    this.wireWords();
    this.wireDrag();
    $('close-book').onclick = () => this.book(false);
    $('edition').textContent = EDITION + '. Invented examples, offline study.';
    $('disclaimer').textContent = DISCLAIMER;
    $('note').addEventListener('input', () => { this.notes[this.c] = $('note').value; this.shell('save', { key: 'academy.note.' + this.c, value: $('note').value }); });
    $('export').onclick = () => this.shell('export', { text: this.exportText() });
    if (native) { // the empty part of the bar moves the window
      $('bar').addEventListener('mousedown', (e) => { if (e.button === 0 && e.detail < 2 && !e.target.closest('button')) this.shell('drag'); });
      $('bar').addEventListener('dblclick', (e) => { if (!e.target.closest('button')) this.shell('zoom'); });
    }
    addEventListener('resize', () => this.layout());
    addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { if (!$('tip').hidden) return this.untip(); return this.book(false); }
      if (e.target.closest?.('input[type=text], textarea') || e.metaKey || e.ctrlKey || e.altKey) return;
      const slider = e.target.type === 'range' || e.target.getAttribute?.('role') === 'slider';
      if ((e.key === 'ArrowRight' && !slider) || (e.key === ' ' && !/^(BUTTON|SUMMARY|SELECT)$/.test(e.target.tagName) && e.target.getAttribute?.('role') !== 'button')) { e.preventDefault(); this.move(1); }
      else if (e.key === 'ArrowLeft' && !slider) this.move(-1);
      else if (e.key >= '1' && e.key <= '9') this.go(+e.key - 1, 0);
      else if (e.key === '0') this.go(9, 0);
      else if (e.key === 'c') this.go(11, 0);
      else if (e.key === 'r') this.stage.frame({ ...this.stage.lastFrame, dur: 0.9 });
      else if (e.key === 'a') this.replay();
      else if (e.key === 'q') { e.preventDefault(); this.book(); }
      else if (e.key === 'w') { e.preventDefault(); this.shelf(true); this.book(true); }
    });
    for (const id of ['body', 'controls']) { $(id).addEventListener('scroll', () => this.hint()); $(id).addEventListener('toggle', () => this.hint(), true); }
    const cv = $('stage'), tip = $('tip');
    let down = null;
    cv.addEventListener('pointerdown', (e) => { down = this.held ? null : [e.clientX, e.clientY]; });
    cv.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
      const hit = this.hit(e);
      if (hit && this.chapter.canClick(hit)) this.chapter.click(hit);
    });
    cv.addEventListener('pointermove', (e) => {
      if (this.held || e.buttons) { tip.hidden = true; return; }
      const grip = this.grip(e), hit = grip ? null : this.hit(e), html = hit ? this.chapter.hover(hit) : null;
      cv.dataset.grip = grip ? grip.axis : '';
      cv.classList.toggle('hot', !!hit && !!this.chapter.canClick(hit));
      tip.hidden = !html;
      if (html) {
        tip.innerHTML = html;
        const w = tip.offsetWidth, h = tip.offsetHeight;
        tip.style.left = Math.min(innerWidth - w - 12, e.clientX + 16) + 'px';
        tip.style.top = Math.max(12, Math.min(innerHeight - h - 12, e.clientY - h - 12)) + 'px';
      }
    });
    cv.addEventListener('pointerleave', () => { tip.hidden = true; });
  }

  hit(e) { return this.chapter?.steps ? this.stage.pick(e.clientX, e.clientY, this.chapter.targets()) : null; }

  // The gold point under the pointer, if there is one.
  grip(e) {
    let best = null, near = 26;
    for (const h of this.chapter?.steps && !this.asking ? this.chapter.grips : []) { const [x, y] = this.stage.toScreen(h.getWorldPosition(new THREE.Vector3())), d = Math.hypot(x - e.clientX, y - e.clientY); if (d < near) { near = d; best = h; } }
    return best;
  }

  wireDrag() {
    const cv = $('stage');
    let last = null, waiting = false, off = [0, 0];
    const place = (e, h) => this.stage.toPlane(e.clientX, e.clientY, h.getWorldPosition(new THREE.Vector3()).z);
    // On the document and before everything else, so that the camera does not turn with the point.
    document.addEventListener('pointerdown', (e) => {
      if (e.target !== cv || e.button) return;
      const h = this.grip(e);
      if (!h) return;
      this.held = h; this.stage.controls.enabled = false; document.body.classList.add('dragging');
      const [x, y] = place(e, h); off = [h.position.x - x, h.position.y - y];
      h.start?.();
    }, true);
    addEventListener('pointermove', (e) => {
      if (!this.held) return;
      last = e;
      if (waiting) return;
      waiting = true; // at most one update for each frame
      requestAnimationFrame(() => { waiting = false; const h = this.held; if (!h || !last) return; const [x, y] = place(last, h); h.move(x + off[0], y + off[1]); });
    });
    const drop = () => { if (!this.held) return; const h = this.held; this.held = last = null; this.stage.controls.enabled = true; document.body.classList.remove('dragging'); h.end?.(); };
    addEventListener('pointerup', drop); addEventListener('pointercancel', drop); addEventListener('blur', drop);
  }

  // ---- words that explain themselves: on hover, on focus and on click
  wireWords() {
    const show = (b, pin) => {
      const tip = $('tip'), r = b.getBoundingClientRect();
      tip.innerHTML = `<div class="w">${b.dataset.word}</div>${WORDS[b.dataset.word]}`;
      tip.hidden = false; this.pinned = pin ? b : null;
      const up = r.top - tip.offsetHeight - 8;
      tip.style.left = Math.max(12, Math.min(innerWidth - tip.offsetWidth - 12, r.left)) + 'px';
      tip.style.top = (up > 8 ? up : r.bottom + 8) + 'px';
    };
    const term = (e) => e.target.closest?.('.term');
    document.addEventListener('pointerover', (e) => { const b = term(e); if (b && !this.held) show(b, this.pinned === b); });
    document.addEventListener('pointerout', (e) => { if (term(e) && this.pinned !== term(e) && document.activeElement !== term(e)) this.untip(); });
    document.addEventListener('focusin', (e) => { const b = term(e); if (b) show(b); });
    document.addEventListener('focusout', (e) => { if (term(e)) this.untip(); });
    document.addEventListener('click', (e) => { const b = term(e); if (b) show(b, true); else if (this.pinned) this.untip(); });
    $('find-word').addEventListener('input', () => this.words());
    this.words();
  }
  untip() { $('tip').hidden = true; this.pinned = null; }
  words() {
    const q = $('find-word').value.trim().toLowerCase(), list = Object.entries(WORDS).filter(([k, v]) => !q || k.toLowerCase().includes(q) || v.toLowerCase().includes(q)).sort(([a], [b]) => a.toLowerCase().localeCompare(b.toLowerCase()));
    $('word-list').replaceChildren(...(list.length ? list.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)]) : [el('dd', {}, 'No word found. Try a shorter one.')]));
  }
  shelf(words) { $('notes').hidden = words; $('words').hidden = !words; $('tab-notes').setAttribute('aria-selected', !words); $('tab-words').setAttribute('aria-selected', words); if (document.body.classList.contains('booked')) $(words ? 'find-word' : 'note').focus(); }

  // ---- the guess of a step. null asks again, -1 skips the question.
  get key() { return `${this.c}.${this.s}`; }
  get asking() { const g = this.chapter?.steps?.[this.s]?.guess; return g && this.guesses[this.key] === undefined ? g : null; }
  answer(i) {
    const st = this.chapter.steps[this.s];
    if (!st.guess) return;
    if (i === null) delete this.guesses[this.key]; else this.guesses[this.key] = i;
    this.renderControls();
    this.enter(st, false, i !== null);
    (document.querySelector('.told') || document.querySelector('.guess .choice'))?.focus({ preventScroll: true });
  }
  enter(st, fresh, told = false) {
    const g = this.asking;
    this.stage.clock.cancelOwner(this.chapter);
    if (g) (g.before || st.enter)(fresh); else if (told && st.guess?.after) st.guess.after(); else st.enter(fresh);
    if (g || st.guess) this.reveal(!g);
    for (const h of this.chapter.handles) { h.face.visible = !g; h.halo.scale.setScalar(1); } // nothing to drag until the reader has answered
    if (!g) this.chapter.beckon();
  }
  renderControls() {
    const ch = this.chapter, st = ch.steps[this.s], g = st.guess;
    $('controls').replaceChildren(...(this.asking ? [ch.askBox(g)] : [g && ch.toldBox(g, this.guesses[this.key]), ...(st.controls?.() || [])]).filter(Boolean));
    $('controls').scrollTop = 0;
    this.hint();
  }

  layout() {
    const w = innerWidth, h = innerHeight, t = $('text').getBoundingClientRect(), booked = document.body.classList.contains('booked');
    const left = t.right + 36, right = 28 + (booked ? $('book').offsetWidth : 0), top = 64, mathH = h < 780 ? 92 : 116;
    const m = $('math').style, b = $('board').style;
    m.left = left + 'px'; m.right = right + 'px'; m.bottom = '30px'; m.height = mathH - 20 + 'px';
    b.left = left + 'px'; b.right = right + 'px'; b.top = top + 'px'; b.bottom = mathH + 22 + 'px';
    this.stage.resize(w, h, { x: left, y: top, w: w - left - right, h: h - top - mathH - 22 });
    this.fit();
    this.hint();
  }

  // Fade the last line of the text when there is more to scroll to.
  hint() { for (const b of [$('body'), $('controls')]) b.classList.toggle('more', b.scrollHeight - b.clientHeight - b.scrollTop > 6); }

  // Shrink formulas and code that are wider than the free area.
  fit() {
    const eq = document.querySelector('#math .eq'), pre = document.querySelector('#board pre');
    const scale = (node, box) => { node.style.transform = ''; const k = Math.min(1, box.clientWidth / Math.max(1, node.offsetWidth)); if (k < 1) node.style.transform = `scale(${k})`; return k; };
    this.eqScale = scale(eq, $('math'));
    if (pre && !$('board').hidden) scale(pre, $('board'));
  }

  // ---- formulas. On a change of step the symbols that stay glide to their new place.
  glyphs() {
    return [...document.querySelectorAll('#math .eq .katex-html span')].filter((n) => !n.firstElementChild && n.textContent.trim() && n.textContent !== '\u200b').map((n) => {
      const r = n.getBoundingClientRect(), s = getComputedStyle(n);
      return { text: n.textContent, x: r.x, y: r.y, w: r.width, font: `${s.fontStyle} ${s.fontWeight} ${parseFloat(s.fontSize) * (this.eqScale || 1)}px ${s.fontFamily}`, color: s.color };
    });
  }

  setMath(eq, sub = '', morph = false) {
    const box = document.querySelector('#math .eq'), before = morph ? this.glyphs() : this.before;
    this.before = null;
    if (morph || before) document.querySelectorAll('.ghost').forEach((g) => g.remove());
    box.innerHTML = eq ? tex(eq) : '';
    document.querySelector('#math .sub').innerHTML = sub;
    this.fit();
    if (before?.length && eq && this.stage.clock.speed === 1) this.morph(before, this.glyphs(), box);
    else { box.getAnimations().forEach((a) => a.cancel()); box.style.opacity = ''; }
  }

  morph(a, b, box) {
    if (a.length * b.length > 40000) return;
    const m = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1)); // longest common subsequence
    for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) m[i][j] = a[i].text === b[j].text ? m[i + 1][j + 1] + 1 : Math.max(m[i + 1][j], m[i][j + 1]);
    const dur = 650, easing = 'cubic-bezier(.45,0,.2,1)';
    const ghost = (g, frames) => {
      const n = el('span', { class: 'ghost' }, g.text);
      Object.assign(n.style, { left: g.x + 'px', top: g.y + 'px', font: g.font, color: g.color });
      document.body.append(n);
      n.animate(frames, { duration: dur, easing, fill: 'both' }).finished.then(() => n.remove(), () => n.remove());
    };
    let i = 0, j = 0;
    while (i < a.length || j < b.length) {
      if (i < a.length && j < b.length && a[i].text === b[j].text && m[i][j] === m[i + 1][j + 1] + 1) { ghost(b[j], [{ transform: `translate(${a[i].x - b[j].x}px, ${a[i].y - b[j].y}px)`, color: a[i].color }, { transform: 'none', color: b[j].color }]); i++; j++; }
      else if (j >= b.length || (i < a.length && m[i + 1][j] >= m[i][j + 1])) { ghost(a[i], [{ opacity: 1 }, { opacity: 0, offset: 0.4 }, { opacity: 0 }]); i++; }
      else { ghost(b[j], [{ opacity: 0 }, { opacity: 0, offset: 0.45 }, { opacity: 1 }]); j++; }
    }
    box.animate([{ opacity: 0 }, { opacity: 0, offset: 0.999 }, { opacity: 1 }], { duration: dur });
  }

  showCode(code, onLine) {
    const mark = (line) => { const [, a, b] = line.match(/^(.*?)(#.*)?$/); return esc(a).replace(/(&#?\w+;)|([A-Za-z_]\w*(?=\())|(?<![\w.])(\d*\.?\d+(?:e-?\d+)?)(?!\w)/g, (m, e, f, n) => (e ? e : f ? `<span class="f">${f}</span>` : `<span class="n">${n}</span>`)) + (b ? `<span class="c">${esc(b)}</span>` : ''); };
    $('board').innerHTML = `<pre>${code.split('\n').map((l, i) => `<div role="button" tabindex="0" style="animation-delay:${0.15 + i * 0.28}s">${mark(l) || ' '}</div>`).join('')}</pre>`;
    const lines = [...document.querySelectorAll('#board pre div')], pick = (i) => { lines.forEach((n, j) => n.setAttribute('aria-pressed', i === j)); onLine(i); };
    lines.forEach((n, i) => { for (const type of ['click', 'focus', 'pointerenter']) n.addEventListener(type, () => pick(i)); });
    pick(0);
    $('board').hidden = false;
    this.fit();
  }

  // In a question the formula waits for the first answer.
  reveal(on = true) { $('math').classList.toggle('waiting', !on); if (!on) document.querySelectorAll('.ghost').forEach((g) => g.remove()); }

  // ---- progress and notebook
  toggleDone() {
    const { studied, c } = this;
    studied.has(c) ? studied.delete(c) : studied.add(c);
    this.shell('save', { key: 'academy.completed', value: [...studied].sort((a, b) => a - b).join(',') });
    this.progress();
  }

  progress() {
    const on = this.studied.has(this.c);
    $('done').setAttribute('aria-pressed', on);
    $('done').lastChild.textContent = `${on ? 'Studied' : 'To study'} · ${this.studied.size} of ${LESSONS.length}`;
    $('done').title = on ? 'Remove the studied mark from this chapter' : 'Mark this chapter as studied';
    [...$('chapters').children].forEach((b, i) => b.classList.toggle('studied', this.studied.has(i)));
  }

  book(open = !document.body.classList.contains('booked')) {
    if (open === document.body.classList.contains('booked')) return;
    document.body.classList.toggle('booked', open);
    $('book').inert = !open;
    $('open-book').setAttribute('aria-expanded', open);
    this.layout();
    if (open) $($('words').hidden ? 'note' : 'find-word').focus(); else $('open-book').focus();
  }

  exportText() { return LESSONS.map((l, i) => `${i + 1}. ${l.title}\n${this.notes[i]}`).join('\n\n'); }

  // ---- moving around
  replay() {
    const { chapter } = this;
    if (!chapter?.steps) return;
    this.enter(chapter.steps[this.s], true, true);
  }

  move(d) {
    const [c, s] = this.want || [this.c, this.s]; // where we are heading, so quick key presses add up
    if (c !== this.c || !this.chapter?.steps) return;
    const n = this.chapter.steps.length;
    if (s + d >= 0 && s + d < n) this.go(c, s + d);
    else if (d > 0) this.go((c + 1) % CHAPTERS.length, 0);
    else if (c > 0) this.go(c - 1, -1);
  }

  async go(c, s) {
    const turn = this.turn = (this.turn || 0) + 1;
    this.want = [c, s];
    const fresh = !this.chapter || c !== this.c;
    document.body.classList.add('swap');
    $('tip').hidden = true;
    if (fresh && this.chapter) {
      const old = this.chapter;
      old.alive = false;
      this.stage.clock.cancelOwner(old);
      fade(this.stage, old.g, 0, { dur: 0.3 });
      await new Promise((r) => setTimeout(r, 330));
      old.dispose();
      if (turn !== this.turn) { if (this.chapter === old) this.chapter = null; return; }
    } else await new Promise((r) => setTimeout(r, 160));
    if (turn !== this.turn) return;
    $('board').hidden = true;
    this.reveal();
    this.before = this.glyphs();
    if (fresh) {
      const ch = new CHAPTERS[c](this, LESSONS[c]);
      this.chapter = ch;
      this.c = c;
      ch.build();
    }
    const { steps } = this.chapter;
    this.s = s < 0 ? steps.length - 1 : Math.min(s, steps.length - 1);
    this.want = [c, this.s];
    history.replaceState(null, '', `#${c}.${this.s}`);
    this.renderText();
    this.enter(steps[this.s], fresh);
    document.body.classList.remove('swap');
  }

  renderText() {
    const ch = this.chapter, st = ch.steps[this.s], n = ch.steps.length, mode = Math.max(0, this.s - ch.concepts + 1);
    $('title').textContent = st.title;
    $('body').innerHTML = say((this.s === 0 ? `<p class="lead">${ch.lesson.subtitle}</p>` : '') + st.body + (st.more ? `<details><summary>More detail</summary>${st.more}</details>` : ''));
    $('body').hidden = !$('body').innerHTML;
    $('body').scrollTop = 0;
    this.renderControls();
    [...$('modes').children].forEach((b, i) => (i === mode ? b.setAttribute('aria-current', 'step') : b.removeAttribute('aria-current')));
    $('count').textContent = `${this.s + 1} of ${n}`;
    $('back').disabled = this.c === 0 && this.s === 0;
    $('next').textContent = this.s < n - 1 ? 'Next' : this.c < LESSONS.length - 1 ? LESSONS[this.c + 1].short : 'Start again';
    [...$('chapters').children].forEach((b, i) => {
      i === this.c ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
      b.lastChild.style.transform = `scaleX(${i === this.c ? (this.s + 1) / n : 0})`;
    });
    $('book-chapter').textContent = `Chapter ${this.c + 1}. ${ch.lesson.title}`;
    $('note').value = this.notes[this.c];
    this.progress();
  }
}

window.problems = [];
addEventListener('error', (e) => window.problems.push(e.message));
addEventListener('unhandledrejection', (e) => window.problems.push(String(e.reason?.stack || e.reason)));

window.app = new App();
window.app.start();
