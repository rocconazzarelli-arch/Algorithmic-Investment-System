import { Stage } from './engine/stage.js';
import { fade } from './engine/actors.js';
import { el, tex, esc } from './ui.js';
import { LESSONS, EDITION, DISCLAIMER } from './content.js';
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

const CHAPTERS = [Decisions, Watchlist, Trend, Regime, Ranking, Prediction, Validation, Weights, Research, Orders, Time];
const $ = (id) => document.getElementById(id);

// Notes and progress live in the preferences of the Mac app. In a plain browser they go to localStorage.
const native = window.webkit?.messageHandlers?.academy;
const store = window.ACADEMY || { completed: localStorage['academy.completed'] || '', notes: LESSONS.map((_, i) => localStorage['academy.note.' + i] || '') };

class App {
  constructor() {
    this.stage = new Stage($('stage'));
    this.c = 0; this.s = 0;
    this.notes = LESSONS.map((_, i) => store.notes[i] || '');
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
    ['Capire', 'Nel codice', 'Mettiti alla prova'].forEach((name, i) => $('modes').append(el('button', { onclick: () => this.go(this.c, i ? this.chapter.concepts + i - 1 : 0) }, name)));
    $('next').onclick = () => this.move(1);
    $('back').onclick = () => this.move(-1);
    $('again').onclick = () => this.replay();
    $('done').onclick = () => { this.toggleDone(); this.chapter?.doneLabel?.(); };
    $('open-book').onclick = () => this.book();
    $('close-book').onclick = () => this.book(false);
    $('edition').textContent = EDITION + '. Esempi inventati, studio offline.';
    $('disclaimer').textContent = DISCLAIMER;
    $('note').addEventListener('input', () => { this.notes[this.c] = $('note').value; this.shell('save', { key: 'academy.note.' + this.c, value: $('note').value }); });
    $('export').onclick = () => this.shell('export', { text: this.exportText() });
    if (native) { // the empty part of the bar moves the window
      $('bar').addEventListener('mousedown', (e) => { if (e.button === 0 && e.detail < 2 && !e.target.closest('button')) this.shell('drag'); });
      $('bar').addEventListener('dblclick', (e) => { if (!e.target.closest('button')) this.shell('zoom'); });
    }
    addEventListener('resize', () => this.layout());
    addEventListener('keydown', (e) => {
      if (e.key === 'Escape') return this.book(false);
      if (e.target.closest?.('input[type=text], textarea') || e.metaKey || e.ctrlKey || e.altKey) return;
      const slider = e.target.type === 'range';
      if ((e.key === 'ArrowRight' && !slider) || (e.key === ' ' && e.target.tagName !== 'BUTTON')) { e.preventDefault(); this.move(1); }
      else if (e.key === 'ArrowLeft' && !slider) this.move(-1);
      else if (e.key >= '1' && e.key <= '9') this.go(+e.key - 1, 0);
      else if (e.key === '0') this.go(9, 0);
      else if (e.key === 'r') this.stage.frame({ ...this.stage.lastFrame, dur: 0.9 });
      else if (e.key === 'a') this.replay();
      else if (e.key === 'q') { e.preventDefault(); this.book(); }
    });
    $('body').addEventListener('scroll', () => this.hint());
    const cv = $('stage'), tip = $('tip');
    let down = null;
    cv.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
    cv.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
      const hit = this.hit(e);
      if (hit) this.chapter.click(hit);
    });
    cv.addEventListener('pointermove', (e) => {
      if (e.buttons) { tip.hidden = true; return; }
      const hit = this.hit(e), html = hit ? this.chapter.hover(hit) : null;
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
  hint() { const b = $('body'); b.classList.toggle('more', b.scrollHeight - b.clientHeight - b.scrollTop > 6); }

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

  showCode(code) {
    const mark = (line) => { const [, a, b] = line.match(/^(.*?)(#.*)?$/); return esc(a).replace(/(&#?\w+;)|([A-Za-z_]\w*(?=\())|(?<![\w.])(\d*\.?\d+(?:e-?\d+)?)(?!\w)/g, (m, e, f, n) => (e ? e : f ? `<span class="f">${f}</span>` : `<span class="n">${n}</span>`)) + (b ? `<span class="c">${esc(b)}</span>` : ''); };
    $('board').innerHTML = `<pre>${code.split('\n').map((l, i) => `<div style="animation-delay:${0.15 + i * 0.28}s">${mark(l) || ' '}</div>`).join('')}</pre>`;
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
    $('done').lastChild.textContent = `${on ? 'Studiato' : 'Da studiare'} · ${this.studied.size} di ${LESSONS.length}`;
    $('done').title = on ? 'Togli il segno di capitolo studiato' : 'Segna il capitolo come studiato';
    [...$('chapters').children].forEach((b, i) => b.classList.toggle('studied', this.studied.has(i)));
  }

  book(open = !document.body.classList.contains('booked')) {
    if (open === document.body.classList.contains('booked')) return;
    document.body.classList.toggle('booked', open);
    $('book').inert = !open;
    $('open-book').setAttribute('aria-expanded', open);
    this.layout();
    if (open) $('note').focus(); else $('open-book').focus();
  }

  exportText() { return LESSONS.map((l, i) => `${i + 1}. ${l.title}\n${this.notes[i]}`).join('\n\n'); }

  // ---- moving around
  replay() {
    const { chapter } = this;
    if (!chapter?.steps) return;
    this.stage.clock.cancelOwner(chapter);
    chapter.steps[this.s].enter(true);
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
    this.stage.clock.cancelOwner(this.chapter);
    steps[this.s].enter(fresh);
    document.body.classList.remove('swap');
  }

  renderText() {
    const ch = this.chapter, st = ch.steps[this.s], n = ch.steps.length, mode = Math.max(0, this.s - ch.concepts + 1);
    $('title').textContent = st.title;
    $('body').innerHTML = (this.s === 0 ? `<p class="lead">${ch.lesson.subtitle}</p>` : '') + st.body;
    $('body').hidden = !$('body').innerHTML;
    $('body').scrollTop = 0;
    $('controls').replaceChildren(...(st.controls?.() || []).filter(Boolean));
    this.hint();
    [...$('modes').children].forEach((b, i) => (i === mode ? b.setAttribute('aria-current', 'step') : b.removeAttribute('aria-current')));
    $('count').textContent = `${this.s + 1} di ${n}`;
    $('back').disabled = this.c === 0 && this.s === 0;
    $('next').textContent = this.s < n - 1 ? 'Avanti' : this.c < LESSONS.length - 1 ? LESSONS[this.c + 1].short : 'Ricomincia';
    [...$('chapters').children].forEach((b, i) => {
      i === this.c ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
      b.lastChild.style.transform = `scaleX(${i === this.c ? (this.s + 1) / n : 0})`;
    });
    $('book-chapter').textContent = `Capitolo ${this.c + 1}. ${ch.lesson.title}`;
    $('note').value = this.notes[this.c];
    this.progress();
  }
}

window.problems = [];
addEventListener('error', (e) => window.problems.push(e.message));
addEventListener('unhandledrejection', (e) => window.problems.push(String(e.reason?.stack || e.reason)));

window.app = new App();
window.app.start();
