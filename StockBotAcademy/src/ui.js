import katex from 'katex';
import { say } from './words.js';

export const el = (tag, props = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'class') n.className = v;
    else if (k === 'html') n.innerHTML = v;
    else if (k in n && k !== 'list') n[k] = v;
    else n.setAttribute(k, v);
  }
  n.append(...kids.filter((k) => k !== null && k !== undefined && k !== false));
  return n;
};

export const tex = (s) => katex.renderToString(s, {
  throwOnError: false,
  trust: true,
  strict: false,
  macros: { '\\q': '\\textcolor{##e0ae22}{#1}', '\\k': '\\textcolor{##2bb698}{#1}', '\\v': '\\textcolor{##b48cf0}{#1}', '\\d': '\\textcolor{##6db6ea}{#1}', '\\n': '\\textcolor{##f07f6e}{#1}', '\\g': '\\textcolor{##a5a7ad}{#1}' },
});

// Text inside formulas: escape what TeX would trip on, and show leading spaces.
export const tt = (s) => `\\text{${quote(clean(s)).replace(/[\\{}$&#^_%~]/g, (c) => ({ '\\': '\\textbackslash{}', '^': '\\textasciicircum{}', '~': '\\textasciitilde{}' }[c] || '\\' + c))}}`;
// Lone punctuation would be unreadable inside a formula.
const quote = (t) => (/[\p{L}\p{N}]/u.test(t) ? t : `“${t}”`);
export const clean = (s) => s;
export const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// English numbers, with a real minus sign.
export const num = (x, d = 2) => {
  const s = Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: 'always' });
  return (x < 0 && /[1-9]/.test(s) ? '−' : '') + s;
};
export const int = (x) => num(x, 0);
export const ordinal = (n) => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
export const pct = (x, d = 0) => num(x * 100, d) + '%';
export const sign = (x, f = pct, d) => (x > 0 ? '+' : '') + f(x, d);
// The same numbers inside a formula.
export const T = (s) => String(s).replace(/−/g, '-').replace(/,/g, '{,}').replace(/%/g, '\\%');
export const tnum = (x, d = 2) => T(num(x, d));
export const tpct = (x, d = 0) => T(pct(x, d));
export const mark = (ok) => (ok ? '<span class="ok">✓</span>' : '<span class="no">✗</span>');

const wrap = (label, node, output) => el('div', { class: 'ctl' }, label ? el('label', {}, el('span', {}, label), output || '') : null, node);

export function segment(label, options, value, onChange) {
  const box = el('div', { class: options.length > 12 ? 'seg dense' : 'seg', role: 'group', 'aria-label': label || '' });
  const set = (v) => { for (const b of box.children) b.setAttribute('aria-pressed', b.dataset.v === String(v)); };
  for (const [v, name] of options) box.append(el('button', { type: 'button', onclick: () => { set(v); onChange(v); } }, name));
  options.forEach(([v], i) => { box.children[i].dataset.v = v; });
  set(value);
  const w = wrap(label, box);
  w.set = set;
  return w;
}

// `mark` is a value worth going back to, usually the one the bot uses: a gold tick on the track and a small button.
export function slider(label, { min, max, step = 1, value, format = (v) => v, mark, home: whose = 'bot' }, onInput) {
  const out = el('output', {}, String(format(value)));
  const input = el('input', { type: 'range', min, max, step, value, 'aria-label': label });
  const at = (v) => (v - min) / (max - min);
  const home = mark === undefined ? null : el('button', { type: 'button', class: 'home', title: 'Back to this value', onclick: () => { w.set(mark); onInput(mark); input.focus(); } }, `${whose}: ${format(mark)}`);
  const paint = () => { input.style.setProperty('--p', at(input.value) * 100 + '%'); if (home) home.hidden = Math.abs(input.value - mark) < step / 2; };
  const apply = () => { out.textContent = format(+input.value); paint(); input.setAttribute('aria-valuetext', out.textContent); };
  input.addEventListener('input', () => { apply(); onInput(+input.value); });
  const track = mark === undefined ? input : el('div', { class: 'track' }, input, el('i', { style: `left: calc(7.5px + ${at(mark)} * (100% - 15px))` }));
  const w = wrap(label, track, home ? el('span', { class: 'outs' }, home, out) : out);
  w.set = (v) => { input.value = v; apply(); };
  apply();
  return w;
}

// Switches that can be on together. `onChange` receives the key and its new state.
export function chips(label, options, onChange) {
  const box = el('div', { class: 'chips', role: 'group', 'aria-label': label || '' });
  for (const [key, name, on] of options) {
    const b = el('button', { type: 'button', 'aria-pressed': !!on, onclick: () => { const v = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', v); onChange(key, v); } }, name);
    b.dataset.v = key;
    box.append(b);
  }
  const w = wrap(label, box);
  w.set = (key, v) => { for (const b of box.children) if (b.dataset.v === String(key)) b.setAttribute('aria-pressed', !!v); };
  return w;
}

// A bar of 100% cut into parts. The cuts can be dragged, or moved with the arrow keys.
export function mixer(label, parts, onInput, { step = 0.01 } = {}) {
  const v = parts.map((p) => p.value), out = el('output', {}, ''), bar = el('div', { class: 'mixer' }), cuts = [];
  const fields = parts.map((p) => el('span', { title: p.name, style: `background:${p.color};color:${p.ink || '#0b0c0e'}` }));
  const tellOne = (i) => { out.textContent = `${parts[i].name} ${pct(v[i])} · ${parts[i + 1].name} ${pct(v[i + 1])}`; };
  const paint = () => {
    let a = 0;
    fields.forEach((f, i) => { f.style.width = v[i] * 100 + '%'; f.textContent = v[i] > 0.085 ? pct(v[i]) : ''; });
    cuts.forEach((c, i) => { a += v[i]; c.style.left = a * 100 + '%'; c.setAttribute('aria-valuenow', Math.round(a * 100)); c.setAttribute('aria-valuetext', `${parts[i].name} ${pct(v[i])}, ${parts[i + 1].name} ${pct(v[i + 1])}`); });
  };
  const shift = (i, d) => { // one side grows; the other gives, starting from the nearest part that has something left
    const to = d > 0 ? i : i + 1, away = d > 0 ? 1 : -1, all = Math.round(Math.abs(d) / step) * step;
    let left = all;
    for (let j = d > 0 ? i + 1 : i; j >= 0 && j < v.length && left > 1e-9; j += away) { const x = Math.min(v[j], left); v[j] = v[j] - x < 1e-9 ? 0 : v[j] - x; left -= x; }
    if (all - left < 1e-9) return;
    v[to] += all - left; paint(); tellOne(i); onInput(v.slice());
  };
  for (let i = 0; i < parts.length - 1; i++) {
    const c = el('b', { role: 'slider', tabIndex: 0, 'aria-label': `Between ${parts[i].name} and ${parts[i + 1].name}`, 'aria-valuemin': '0', 'aria-valuemax': '100' });
    c.addEventListener('focus', () => tellOne(i));
    c.addEventListener('pointerenter', () => tellOne(i));
    c.addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); shift(i, d * (e.shiftKey ? 0.05 : 0.01)); } });
    c.addEventListener('pointerdown', (e) => {
      e.preventDefault(); c.focus();
      const w = bar.clientWidth, x0 = e.clientX, before = v.slice(0, i + 1).reduce((a, b) => a + b, 0);
      const go = (m) => shift(i, before + (m.clientX - x0) / w - v.slice(0, i + 1).reduce((a, b) => a + b, 0)), end = () => { removeEventListener('pointermove', go); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); };
      addEventListener('pointermove', go); addEventListener('pointerup', end); addEventListener('pointercancel', end);
    });
    cuts.push(c);
  }
  bar.append(...fields, ...cuts);
  paint();
  const w = wrap(label, bar, out);
  w.set = (list) => { list.forEach((x, i) => { v[i] = x; }); paint(); out.textContent = ''; };
  return w;
}

export function field(label, { value = '', placeholder = '' }, onInput) {
  const input = el('input', { type: 'text', class: 'field', value, placeholder, 'aria-label': label, autocomplete: 'off', spellcheck: false });
  input.addEventListener('input', () => onInput(input.value));
  const w = wrap(label, input);
  w.set = (v) => { input.value = v; };
  return w;
}

// Extra controls that stay folded until somebody wants them.
export const fold = (label, ...kids) => el('details', { class: 'fold' }, el('summary', {}, label), ...kids);

export const button = (label, onClick, primary) => el('button', { type: 'button', class: 'btn' + (primary ? ' primary' : ''), onclick: onClick }, label);
export const row = (...kids) => el('div', { class: 'row' }, ...kids);
export const note = (html) => el('p', { class: 'note', html: say(html) });
export const table = (rows) => el('div', { class: 'checks', html: rows.map(([a, b, c]) => `<div><span>${say(a)}</span><span>${b}</span>${c === undefined ? '' : mark(c)}</div>`).join('') });
