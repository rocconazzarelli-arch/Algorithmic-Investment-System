import { THREE, Text3, disposeTree, fade, setOpacity, Cells, Curve, FatLines, dim } from '../engine/actors.js';
import { ease } from '../engine/anim.js';
import { C } from '../engine/colors.js';
import { el, button, note, esc } from '../ui.js';

export const col = (c) => new THREE.Color(c);
export const DARK = col('#17191D'), BLOCK = col(C.block), GREY = col('#54575E'), INK = col(C.ink), DATA = col(C.data), NO = col(C.no), ASK = col(C.ask), OK = col(C.ok), MODEL = col(C.model);
export const mix = (a, b, t) => new THREE.Color().copy(a).lerp(b, t);

// A chapter owns one 3D group and a list of steps.
// Each step describes the state it wants; the actors glide there from wherever they are.
export class Chapter {
  constructor(app, lesson) {
    this.app = app;
    this.lesson = lesson;
    this.stage = app.stage;
    this.g = new THREE.Group();
    this.stage.scene.add(this.g);
    this.parts = {};
    this.notes = {};
    this.alive = true;
  }

  get market() { return this.app.market; }

  // A named group of actors that fades in and out as a whole.
  part(name) {
    if (!this.parts[name]) {
      const g = this.parts[name] = new THREE.Group();
      g.visible = false; g.userData.o = 0;
      this.g.add(g);
    }
    return this.parts[name];
  }

  show(names, dur = 0.6) {
    names.forEach((n) => this.part(n));
    for (const [n, p] of Object.entries(this.parts)) fade(this.stage, p, names.includes(n) ? 1 : 0, { dur, owner: this, delay: names.includes(n) ? dur * 0.3 : 0 });
  }

  // New actors added to a part that is already dimmed must match it.
  sync(name) { const p = this.parts[name]; setOpacity(p, p.userData.o ?? 1); this.stage.dirty = true; }

  clear(name) {
    const p = this.part(name);
    for (const c of [...p.children]) { c.traverse((o) => o.billboard && this.stage.billboards.delete(o)); p.remove(c); disposeTree(c); }
    return p;
  }

  text(parent, s, x, y, z = 0, o = {}) { const t = new Text3(this.stage, s, o).at(x, y, z); parent.add(t); return t; }
  cells(parent, n, o) { const c = new Cells(this.stage, n, o); parent.add(c); return c; }
  curve(parent, pts, o) { const c = new Curve(this.stage, pts, o); parent.add(c); return c; }
  lines(parent, flat, o) { const c = new FatLines(this.stage, flat, { color: '#4A4D54', width: 1, ...o }); parent.add(c); return c; }
  // The outline of a rectangle in the x-y plane.
  outline(parent, x0, y0, x1, y1, z, o) { return this.lines(parent, [x0, y0, z, x1, y0, z, x1, y0, z, x1, y1, z, x1, y1, z, x0, y1, z, x0, y1, z, x0, y0, z], o); }
  dot(parent, color, r = 0.11) { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), new THREE.MeshBasicMaterial({ color })); parent.add(m); return m; }

  play(o) { return this.stage.clock.play({ owner: this, ...o }); }
  after(delay, done) { return this.stage.clock.play({ owner: this, dur: 0.001, delay, done }); }
  loop(dur, run) { const again = () => this.alive && this.play({ dur, ease: ease.linear, run, done: again }); again(); }
  dim(obj, to, o = {}) { dim(this.stage, obj, to, { owner: this, ...o }); }
  frame(v) { this.stage.frame(v); }
  math(eq, sub, morph) { if (this.alive) this.app.setMath(eq, sub, morph); }

  // A line of text among the controls that a scene can rewrite at any time.
  slot(name) { return this.notes[name] ??= note(''); }
  tell(name, content) { const n = this.slot(name); if (typeof content === 'string') n.innerHTML = content; else n.replaceChildren(content); }

  finish(quizScene) {
    this.steps[0].title ??= this.lesson.title;
    this.concepts = this.steps.length;
    this.steps.push(this.codeStep(), this.quizStep(quizScene));
  }

  codeStep() {
    const { lesson } = this;
    return {
      title: 'In the code',
      body: `<p>This is how the bot writes the idea of this chapter. The numbers <span class="ask">in gold</span> are the thresholds of the strategy.</p><p class="lead">${esc(lesson.source)}</p>`,
      controls: () => [
        note('Shortened teaching excerpt: it is not code that runs in the app. Formulas and limits describe version v6.2; future changes to the bot will require these lessons to be updated.'),
        button('Open the system’s repository ↗', () => this.app.shell('open')),
      ],
      enter: () => { this.show([]); this.app.showCode(lesson.code); this.math(lesson.tex); },
    };
  }

  quizStep(scene) {
    const { lesson, app } = this;
    return {
      title: lesson.question,
      body: '',
      controls: () => {
        const reply = el('p', { class: 'answer' }), done = button('', () => { app.toggleDone(); label(); }, true);
        const label = () => { done.textContent = app.studied.has(app.c) ? 'Chapter studied ✓' : 'Mark as studied'; };
        const list = lesson.choices.map((text, i) => el('button', { type: 'button', class: 'choice', onclick: () => {
          const right = i === lesson.correct;
          list.forEach((b, j) => { b.className = 'choice' + (j === i ? (right ? ' right' : ' wrong') : ''); b.firstChild.textContent = j === i ? (right ? '✓' : '✗') : '○'; b.setAttribute('aria-pressed', j === i); });
          reply.innerHTML = `<span class="${right ? 'ok' : 'ask'}">${right ? 'Correct.' : 'Try again.'}</span> ${esc(lesson.answer)}`;
          app.reveal(); app.hint();
        } }, el('i', {}, '○'), el('span', {}, text)));
        label();
        this.doneLabel = label;
        return [...list, reply, done];
      },
      enter: (fresh) => { this.steps[scene].enter(fresh); app.reveal(false); }, // the formula would give the answer away
    };
  }

  build() {}
  hover() { return null; }
  click() {}
  targets() { return []; }
  dispose() {
    this.alive = false;
    this.stage.clock.cancelOwner(this);
    this.g.traverse((o) => o.billboard && this.stage.billboards.delete(o));
    this.stage.scene.remove(this.g);
    disposeTree(this.g);
  }
}

// Turns data into places: i in 0..n-1 along x, values between lo and hi along y.
export const scale = (x, y, w, h, n, lo, hi, z = 0) => {
  const X = (i) => x + (i / (n - 1)) * w, Y = (v) => y + ((v - lo) / (hi - lo || 1)) * h;
  return { X, Y, lo, hi, pt: (i, v) => [X(i), Y(v), z], line: (values) => Array.from(values, (v, i) => [X(i), Y(v), z]) };
};
export const range = (...lists) => { let lo = Infinity, hi = -Infinity; for (const l of lists) for (const v of l) if (Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); } return [lo, hi]; };
