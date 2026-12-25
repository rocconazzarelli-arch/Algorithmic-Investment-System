import katex from 'katex';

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

export function slider(label, { min, max, step = 1, value, format = (v) => v }, onInput) {
  const out = el('output', {}, String(format(value)));
  const input = el('input', { type: 'range', min, max, step, value, 'aria-label': label });
  const paint = () => input.style.setProperty('--p', ((input.value - min) / (max - min)) * 100 + '%');
  const apply = () => { out.textContent = format(+input.value); paint(); };
  input.addEventListener('input', () => { apply(); onInput(+input.value); });
  paint();
  const w = wrap(label, input, out);
  w.set = (v) => { input.value = v; apply(); };
  return w;
}

export const button = (label, onClick, primary) => el('button', { type: 'button', class: 'btn' + (primary ? ' primary' : ''), onclick: onClick }, label);
export const row = (...kids) => el('div', { class: 'row' }, ...kids);
export const note = (html) => el('p', { class: 'note', html });
export const table = (rows) => el('div', { class: 'checks', html: rows.map(([a, b, c]) => `<div><span>${a}</span><span>${b}</span>${c === undefined ? '' : mark(c)}</div>`).join('') });
