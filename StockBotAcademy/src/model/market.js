// An invented market: made-up names, made-up prices, always the same because the seed is fixed.
import { P, acceptable, candidate, scoreCandidates, choose, sizeTargets, covariance, returnsOf, sma, trendAt } from './bot.js';

export const DAYS = 1515; // 252 to fill the longest window, 1,200 complete rows, 63 to see the outcome
export const SEED = 14;

export function random(seed) { // mulberry32
  let a = seed >>> 0;
  const u = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const n = () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
  return { u, n, between: (lo, hi) => lo + (hi - lo) * u() };
}

const letters = (n) => Array.from({ length: n }, (_, i) => String.fromCharCode(65 + i));
export const CORE = letters(6).map((l) => 'CORE-' + l), SAT = letters(11).map((l) => 'SAT-' + l), DEF = letters(4).map((l) => 'DEF-' + l);
export const BENCHMARK = 'CORE-B';
const GROUP = {};
for (const s of ['CORE-A', 'CORE-B', 'CORE-F']) GROUP[s] = 'US indices';
for (const s of ['CORE-D', 'CORE-E']) GROUP[s] = 'international';
for (const s of ['CORE-C', 'SAT-A', 'SAT-B', 'SAT-C', 'SAT-D', 'SAT-E', 'SAT-F', 'SAT-G', 'SAT-J']) GROUP[s] = 'technology';
for (const s of ['DEF-A', 'DEF-B', 'DEF-C']) GROUP[s] = 'bonds';
GROUP['DEF-D'] = 'real assets';
export const groupOf = (s) => GROUP[s] || 'other';

const PHASES = [[470, 0.15, 0.12], [150, -0.3, 0.23], [400, 0.24, 0.13], [120, -0.24, 0.2], [375, 0.2, 0.115]]; // days, yearly drift, yearly volatility

function prices(rng, market, { beta, drift, own, swing, start, volume }) {
  const n = market.length, close = new Float64Array(n), vol = new Float64Array(n), period = rng.between(230, 520), phase = rng.between(0, 6.28);
  let p = Math.log(start);
  for (let t = 0; t < n; t++) {
    p += beta * market[t] + drift / 252 + (swing / 252) * Math.sin((2 * Math.PI * t) / period + phase) + (own / Math.sqrt(252)) * rng.n();
    close[t] = Math.exp(p);
    vol[t] = volume * Math.exp(0.28 * rng.n());
  }
  return { close, volume: vol };
}

// ---- the day's most active instruments, for ninety days
const KINDS = [['company', 0.66], ['ETF or fund', 0.17], ['leveraged product', 0.09], ['warrants, rights or preferreds', 0.08]];
function discovery(rng) {
  const list = Array.from({ length: 420 }, (_, id) => {
    let u = rng.u(), kind = KINDS.at(-1)[0];
    for (const [k, p] of KINDS) { if (u < p) { kind = k; break; } u -= p; }
    const size = rng.n() * 0.9 + (kind === 'company' ? 0 : 0.35);
    return { id, kind, size, lean: rng.n() * 0.45, tradable: true, fractionable: rng.u() > 0.05, marginable: rng.u() > 0.04, exchange: rng.u() < 0.05 ? 'OTC' : 'NYSE', ipo: rng.u() < 0.03 };
  });
  for (const a of list) a.reject = acceptable(a);
  const days = 90, registry = new Map(), history = [];
  for (let d = 0; d < days; d++) {
    for (const a of list) { a.heat = (a.heat || 0) * 0.86 + rng.n() * 0.34; const v = a.size + a.heat; a.volume = 5e6 * Math.exp(v + a.lean + 0.1 * rng.n()); a.trades = 4e4 * Math.exp(v - a.lean + 0.1 * rng.n()); }
    const seen = new Map();
    for (const key of ['volume', 'trades']) list.slice().sort((a, b) => b[key] - a[key]).slice(0, P.top).forEach((a, i) => { const e = seen.get(a.id) || {}; e[key] = i + 1; seen.set(a.id, e); });
    const today = [];
    for (const [id, r] of seen) {
      if (list[id].reject) continue;
      const score = (r.volume ? P.top + 1 - r.volume : 0) + (r.trades ? P.top + 1 - r.trades : 0), old = registry.get(id);
      registry.set(id, { id, score, days: (old?.days || 0) + 1, last: d });
      today.push(id);
    }
    history.push(today);
    if (d === days - 1) for (const a of list) a.rank = seen.get(a.id) || null;
  }
  const alive = [...registry.values()].filter((e) => e.last >= days - 1 - P.stale).sort((a, b) => b.score - a.score || b.days - a.days || b.last - a.last);
  return { list, history, days, registry: [...registry.values()], alive, watch: alive.slice(0, P.watch) };
}

export function makeMarket(seed = SEED) {
  const rng = random(seed), market = [];
  for (const [n, drift, vol] of PHASES) for (let i = 0; i < n; i++) market.push(drift / 252 + (vol / Math.sqrt(252)) * rng.n());
  const frames = new Map(), found = discovery(rng);
  const add = (s, o) => frames.set(s, prices(rng, market, o));
  const betas = [1, 0.98, 1.2, 0.85, 0.8, 1.1];
  CORE.forEach((s, i) => add(s, { beta: betas[i], drift: i === 1 ? 0 : rng.between(-0.05, 0.03), own: i === 1 ? 0.01 : rng.between(0.03, 0.07), swing: i === 1 ? 0 : 0.05, start: rng.between(60, 160), volume: 9e6 }));
  SAT.forEach((s) => add(s, { beta: rng.between(0.7, 1.35), drift: rng.between(-0.07, 0.09), own: rng.between(0.13, 0.26), swing: rng.between(0.15, 0.5), start: rng.between(40, 180), volume: 5e6 }));
  [[0, 0.03, 0.004, 0, 100], [-0.08, 0.035, 0.045, 0.02, 95], [-0.18, 0.05, 0.11, 0.06, 90], [-0.03, 0.07, 0.13, 0.1, 150]].forEach(([beta, drift, own, swing, start], i) => add(DEF[i], { beta, drift, own, swing, start, volume: 4e6 }));
  const names = [];
  found.watch.forEach((e, i) => {
    const s = 'SCR-' + String(i + 1).padStart(2, '0'), odd = i % 8;
    e.symbol = s; names.push(s);
    add(s, { beta: rng.between(0.6, 1.7), drift: rng.between(-0.2, 0.14), own: odd === 3 ? rng.between(0.7, 0.95) : rng.between(0.2, 0.5), swing: rng.between(0.1, 0.6), start: odd === 5 ? rng.between(3, 8) : rng.between(20, 140), volume: odd === 6 ? 3e4 : 6e6 });
    if (odd === 1) { const f = frames.get(s), k = Math.floor(rng.between(180, 520)); frames.set(s, { close: f.close.slice(-k), volume: f.volume.slice(-k) }); }
  });
  return { market, frames, found, universe: { core: CORE, satellites: [...SAT, ...names], defensive: DEF }, symbols: [...CORE, ...DEF, ...SAT, ...names], primary: [...CORE, ...SAT] };
}

// analyze() and build_targets() on the invented market. A generator, so that the page can show progress.
// `known` holds the model's verdicts when they were computed beforehand (see build.mjs).
export function* analyse(m, known = null) {
  const list = [];
  let k = 0;
  for (const s of m.symbols) {
    const c = candidate(s, groupOf(s), m.frames.get(s), !known);
    if (c && known && known[s] !== null) c.prediction = { valid: true, probability: known[s] };
    if (c) list.push(c);
    yield ++k / m.symbols.length;
  }
  m.byName = new Map(list.map((c) => [c.symbol, c]));
  m.candidates = list;
  m.ranking = scoreCandidates(list).slice().sort((a, b) => b.score - a.score);
  m.breadth = m.primary.filter((s) => m.byName.get(s).trendOk).length / m.primary.length;
  m.benchmark = m.byName.get(BENCHMARK);
  m.regime = m.benchmark.trendOk && m.breadth >= P.breadth ? 'RISK_ON' : 'RISK_OFF';
  m.plan = portfolio(m, m.regime);
}

export const portfolio = (m, regime) => portfolioOf(m, choose(m.byName, m.universe, regime), regime);
export function portfolioOf(m, chosen, regime, rules) {
  const series = chosen.map((c) => Array.from(returnsOf(m.frames.get(c.symbol).close).slice(-252))), cov = covariance(series);
  return { regime, chosen, series, cov, ...sizeTargets(chosen.map((c) => c.vol), cov, regime, rules) };
}

// The mood of the market when every price series gets more or less wind behind it. `wind(symbol)` is a yearly slope.
export function mood(m, wind) {
  const list = m.primary.map((s) => {
    const base = m.frames.get(s).close, n = base.length, f = wind(s), p = Float64Array.from(base.slice(n - 460), (v, i) => v * Math.exp((f * (i - 260)) / 252)), slow = sma(p, 200);
    return { s, ok: trendAt(p, sma(p, 50), slow).ok, p, slow };
  });
  const good = list.filter((o) => o.ok).length, breadth = good / list.length, bench = list.find((o) => o.s === BENCHMARK).ok;
  return { list, good, breadth, bench, regime: bench && breadth >= P.breadth ? 'RISK_ON' : 'RISK_OFF' };
}

// The last year, one evaluation per session: regime, weakness, and when a rebalance is due.
export function replay(m, sessions = 252, weakDays = P.weakDays) {
  const pre = m.primary.map((s) => { const c = m.frames.get(s).close; return { s, c, a: sma(c, 50), b: sma(c, 200) }; }), bench = pre.find((p) => p.s === BENCHMARK);
  const held = m.plan.chosen.map((c) => { const c2 = m.frames.get(c.symbol).close; return { s: c.symbol, c: c2, a: sma(c2, 50), b: sma(c2, 200), weak: 0 }; });
  const out = [], date = new Date(Date.UTC(2026, 0, 2));
  let last = 'UNKNOWN', month = -1;
  for (let k = 0; k < sessions; k++) {
    while (date.getUTCDay() % 6 === 0) date.setUTCDate(date.getUTCDate() + 1);
    const at = (p) => trendAt(p.c, p.a, p.b, p.c.length - sessions + k), breadth = pre.filter((p) => at(p).ok).length / pre.length;
    const regime = at(bench).ok && breadth >= P.breadth ? 'RISK_ON' : 'RISK_OFF';
    let weak = null;
    for (const h of held) { h.weak = at(h).ok ? 0 : h.weak + 1; if (h.weak === weakDays) weak = h.s; }
    const e = { date: new Date(date), breadth, regime, month: date.getUTCMonth() !== month, off: last === 'RISK_ON' && regime === 'RISK_OFF', weak };
    e.due = e.month || e.off || !!weak;
    out.push(e);
    last = regime; month = date.getUTCMonth();
    date.setUTCDate(date.getUTCDate() + 1);
  }
  return out;
}
