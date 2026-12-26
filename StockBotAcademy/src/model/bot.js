// The strategy of investment_bot.py, rewritten in JavaScript: same rules, same thresholds, same order.
// It only ever sees the invented market of market.js. test_academy_math.py compares it with the original.

export const P = {
  minBars: 550, fast: 50, slow: 200, volWindow: 63, ddWindow: 252, minDollarVolume: 5e6, maxVol: 0.65, maxDrawdown: -0.45,
  positions: 4, perGroup: 2, cap: 0.35, investedOn: 0.9, investedOff: 0.8, cash: 0.1, targetVol: 0.15, drift: 0.04, minWeight: 0.05,
  horizon: 63, gap: 5, minRows: 500, minAuc: 0.52, top: 100, watch: 40, stale: 30, minPrice: 10, breadth: 0.4, openDelay: 30, closeBuffer: 60, weakDays: 3, loop: 300,
};
export const FEATURES = ['return 21', 'return 63', 'return 126', '12 months − 1', 'SMA50 distance', 'SMA200 distance', 'volatility 21', 'volatility 63', 'drawdown 252', 'relative volume'];
const YEAR = Math.sqrt(252);

export const mean = (a) => { let s = 0; for (const v of a) s += v; return s / a.length; };
const std1 = (a) => { const m = mean(a); let s = 0; for (const v of a) s += (v - m) ** 2; return Math.sqrt(s / (a.length - 1)); };

export function sma(close, n) {
  const out = new Float64Array(close.length).fill(NaN);
  let s = 0;
  for (let i = 0; i < close.length; i++) { s += close[i]; if (i >= n) s -= close[i - n]; if (i >= n - 1) out[i] = s / n; }
  return out;
}
export const returnsOf = (close) => Float64Array.from(close, (v, i) => (i ? v / close[i - 1] - 1 : NaN));

function rollingStd(r, n) {
  const out = new Float64Array(r.length).fill(NaN);
  let s = 0, q = 0;
  for (let i = 1; i < r.length; i++) {
    s += r[i]; q += r[i] * r[i];
    if (i > n) { s -= r[i - n]; q -= r[i - n] * r[i - n]; }
    if (i >= n) out[i] = Math.sqrt(Math.max(0, (q - (s * s) / n) / (n - 1)));
  }
  return out;
}
export function rollingMax(a, n) {
  const out = new Float64Array(a.length).fill(NaN), dq = [];
  for (let i = 0; i < a.length; i++) {
    while (dq.length && a[dq.at(-1)] <= a[i]) dq.pop();
    dq.push(i);
    if (dq[0] <= i - n) dq.shift();
    if (i >= n - 1) out[i] = a[dq[0]];
  }
  return out;
}
function rollingMedian(a, n) {
  const out = new Float64Array(a.length).fill(NaN), w = [];
  const find = (v) => { let lo = 0, hi = w.length; while (lo < hi) { const m = (lo + hi) >> 1; if (w[m] < v) lo = m + 1; else hi = m; } return lo; };
  for (let i = 0; i < a.length; i++) {
    w.splice(find(a[i]), 0, a[i]);
    if (w.length > n) w.splice(find(a[i - n]), 1);
    if (w.length === n) out[i] = n % 2 ? w[(n - 1) / 2] : (w[n / 2 - 1] + w[n / 2]) / 2;
  }
  return out;
}

// _feature_frame: ten numbers for every day.
export function features({ close, volume }) {
  const n = close.length, r = returnsOf(close), s50 = sma(close, 50), s200 = sma(close, 200), v21 = rollingStd(r, 21), v63 = rollingStd(r, 63), top = rollingMax(close, 252), med = rollingMedian(volume, 63);
  const back = (i, k) => (i >= k ? close[i] / close[i - k] - 1 : NaN);
  const rows = Array.from({ length: n }, (_, i) => Float64Array.of(
    back(i, 21), back(i, 63), back(i, 126), i >= 252 ? close[i - 21] / close[i - 252] - 1 : NaN,
    close[i] / s50[i] - 1, close[i] / s200[i] - 1, v21[i] * YEAR, v63[i] * YEAR, close[i] / top[i] - 1, volume[i] / med[i]));
  return rows;
}

export const sigmoid = (z) => 1 / (1 + Math.exp(-Math.min(30, Math.max(-30, z))));

export function scaler(rows) {
  const k = rows[0].length, m = new Float64Array(k), s = new Float64Array(k);
  for (const r of rows) for (let j = 0; j < k; j++) m[j] += r[j] / rows.length;
  for (const r of rows) for (let j = 0; j < k; j++) s[j] += (r[j] - m[j]) ** 2 / rows.length;
  for (let j = 0; j < k; j++) { s[j] = Math.sqrt(s[j]); if (s[j] < 1e-9) s[j] = 1; }
  return { mean: m, std: s, apply: (r) => Float64Array.from(r, (v, j) => (v - m[j]) / s[j]) };
}

// _fit_logistic: 500 steps of gradient descent. `keep` stores the weights along the way.
export function fitLogistic(x, y, keep = null) {
  const n = x.length, k = x[0].length + 1, flat = new Float64Array(n * k), w = new Float64Array(k), g = new Float64Array(k);
  for (let i = 0; i < n; i++) { flat[i * k] = 1; for (let j = 1; j < k; j++) flat[i * k + j] = x[i][j - 1]; }
  const base = Math.min(0.95, Math.max(0.05, mean(y)));
  w[0] = Math.log(base / (1 - base));
  if (keep) keep.push(w.slice());
  for (let it = 0; it < 500; it++) {
    g.fill(0);
    for (let i = 0; i < n; i++) {
      const o = i * k;
      let z = 0;
      for (let j = 0; j < k; j++) z += flat[o + j] * w[j];
      const e = sigmoid(z) - y[i];
      for (let j = 0; j < k; j++) g[j] += e * flat[o + j];
    }
    let norm = 0;
    for (let j = 0; j < k; j++) { const step = (0.12 * (g[j] + (j ? 0.35 * w[j] : 0))) / n; g[j] = step; norm += step * step; }
    for (let j = 0; j < k; j++) w[j] -= g[j];
    if (keep) keep.push(w.slice());
    if (Math.sqrt(norm) < 1e-7) break;
  }
  return w;
}
export const linear = (w, x) => { let z = w[0]; for (let j = 0; j < x.length; j++) z += w[j + 1] * x[j]; return z; };

export function ranks(values) { // average ranks, from 1
  const idx = Array.from(values, (_, i) => i).sort((a, b) => values[a] - values[b]), out = new Float64Array(values.length);
  for (let i = 0; i < idx.length;) {
    let j = i;
    while (j + 1 < idx.length && values[idx[j + 1]] === values[idx[i]]) j++;
    for (let q = i; q <= j; q++) out[idx[q]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return out;
}
export const percentile = (values) => (values.length <= 1 ? values.map(() => 0.5) : Array.from(ranks(values), (r) => r / values.length));

export function auc(y, p) {
  const pos = y.reduce((s, v) => s + v, 0), neg = y.length - pos;
  if (!pos || !neg) return NaN;
  const r = ranks(p);
  let s = 0;
  for (let i = 0; i < y.length; i++) if (y[i] === 1) s += r[i];
  return (s - (pos * (pos + 1)) / 2) / (pos * neg);
}

// _purged_folds: three expanding windows. `cut` is what purge and gap take away.
export function purgedFolds(positions, horizon = P.horizon) {
  const n = positions.length, width = Math.max(80, Math.floor(n / 6)), out = [];
  for (let begin = n - 3 * width; begin < n; begin += width) {
    if (begin < 0) return [];
    const train = [];
    for (let i = 0; i < n; i++) if (positions[i] + horizon + P.gap < positions[begin]) train.push(i);
    const end = Math.min(begin + width, n);
    if (train.length < 250 || end - begin < 80) return [];
    out.push({ train, begin, end });
  }
  return out;
}

// _long_horizon_prediction, keeping everything the lessons want to show.
export function predict(frame) {
  const { close } = frame, h = P.horizon, all = features(frame), rows = [], y = [], positions = [];
  for (let i = 0; i + h < close.length; i++) if (all[i].every(Number.isFinite)) { rows.push(all[i]); y.push(close[i + h] / close[i] - 1 > 0.02 ? 1 : 0); positions.push(i); }
  const last = all.at(-1), empty = { probability: 0.5, valid: false, auc: NaN, brier: NaN, baseline: NaN, folds: [], rows, y, positions, last };
  if (rows.length < P.minRows || !last.every(Number.isFinite)) return empty;
  const folds = [];
  for (const f of purgedFolds(positions)) {
    const xt = f.train.map((i) => rows[i]), yt = f.train.map((i) => y[i]), yv = y.slice(f.begin, f.end);
    if (new Set(yt).size < 2 || new Set(yv).size < 2) continue;
    const s = scaler(xt), w = fitLogistic(xt.map(s.apply), yt), p = rows.slice(f.begin, f.end).map((r) => sigmoid(linear(w, s.apply(r))));
    const base = Math.min(0.99, Math.max(0.01, mean(yt)));
    folds.push({ ...f, p, yv, base, auc: auc(yv, p), brier: mean(p.map((v, i) => (v - yv[i]) ** 2)), baseline: mean(yv.map((v) => (base - v) ** 2)) });
  }
  if (folds.length !== 3) return { ...empty, folds };
  const a = mean(folds.map((f) => f.auc)), b = mean(folds.map((f) => f.brier)), c = mean(folds.map((f) => f.baseline));
  const valid = Number.isFinite(a) && a >= P.minAuc && c - b >= 0 && folds.every((f) => f.auc >= 0.5 && f.brier <= f.baseline);
  const out = { ...empty, valid, auc: a, brier: b, baseline: c, folds };
  if (valid) Object.assign(out, fitAll(out));
  return out;
}
export function fitAll({ rows, y, last }, keep = null) {
  const s = scaler(rows), w = fitLogistic(rows.map(s.apply), y, keep);
  return { scaler: s, weights: w, probability: sigmoid(linear(w, s.apply(last))) };
}

// The four conditions of the trend, on any day.
export function trendAt(close, s50, s200, i = close.length - 1) {
  const m6 = close[i] / close[i - 126] - 1, m12 = close[i - 21] / close[i - 252] - 1;
  return { price: close[i] > s200[i], cross: s50[i] > s200[i], m6: m6 > 0, m12: m12 > 0, ok: close[i] > s200[i] && s50[i] > s200[i] && m6 > 0 && m12 > 0, ret126: m6, retSkip: m12 };
}

export function candidate(symbol, group, frame, withModel = true) { // _candidate
  const { close, volume } = frame, n = close.length;
  if (n < P.minBars) return null;
  const s50 = sma(close, 50), s200 = sma(close, 200), last = close[n - 1], r = returnsOf(close), t = trendAt(close, s50, s200);
  let dv = 0, top = -Infinity;
  for (let i = n - 20; i < n; i++) dv += (close[i] * volume[i]) / 20;
  for (let i = n - 252; i < n; i++) top = Math.max(top, close[i]);
  const c = { symbol, group, close: last, ret63: last / close[n - 64] - 1, ret126: t.ret126, retSkip: t.retSkip, vol: std1(r.slice(n - 63)) * YEAR, drawdown: last / top - 1, sma50: s50[n - 1], sma200: s200[n - 1], dollarVolume: dv, trendOk: t.ok, score: 0 };
  c.eligible = t.ok && last >= P.minPrice && dv >= P.minDollarVolume && c.vol <= P.maxVol && c.drawdown >= P.maxDrawdown;
  c.prediction = withModel ? predict(frame) : { valid: false, probability: 0.5 };
  return c;
}

export const WEIGHTS = [0.2, 0.25, 0.25, 0.15, 0.05, 0.1];
export const rawScore = (c) => [c.ret63, c.ret126, c.retSkip, c.ret126 / c.vol, c.drawdown, c.prediction.valid ? c.prediction.probability : 0.5];
export function scoreCandidates(list) { // _score_candidates
  const usable = list.filter((c) => c.eligible);
  if (!usable.length) return usable;
  const raw = usable.map(rawScore), q = WEIGHTS.map((_, j) => percentile(raw.map((r) => r[j])));
  usable.forEach((c, i) => { c.raw = raw[i]; c.q = q.map((col) => col[i]); c.score = 100 * WEIGHTS.reduce((s, w, j) => s + w * c.q[j], 0); });
  return usable;
}

// `perGroup` and `rules` exist for the lessons, which let the reader change a rule. Left out, they are the bot's own.
export function select(byName, universe, count, perGroup = P.perGroup) { // _select
  const ranked = universe.map((s) => byName.get(s)).filter((c) => c?.eligible).map((c, i) => [c, i]).sort((a, b) => b[0].score - a[0].score || a[1] - b[1]).map(([c]) => c), out = [], groups = {};
  for (const c of ranked) {
    if ((groups[c.group] || 0) >= perGroup) continue;
    out.push(c); groups[c.group] = (groups[c.group] || 0) + 1;
    if (out.length >= count) break;
  }
  return out;
}

export function choose(byName, universe, regime, perGroup = P.perGroup) { // first half of build_targets
  if (regime !== 'RISK_ON') return select(byName, universe.defensive, Math.min(3, P.positions), perGroup);
  const out = select(byName, universe.core, 1, perGroup), groups = {};
  for (const c of out) groups[c.group] = (groups[c.group] || 0) + 1;
  for (const c of select(byName, universe.satellites, universe.satellites.length, perGroup)) {
    if (out.includes(c) || (groups[c.group] || 0) >= perGroup) continue;
    out.push(c); groups[c.group] = (groups[c.group] || 0) + 1;
    if (out.length >= P.positions) break;
  }
  return out;
}

export function inverseVolWeights(vols, invested, { cap: limit = P.cap, minWeight = P.minWeight } = {}) { // _capped_inverse_vol_weights, before and after the caps
  const inv = vols.map((v) => 1 / Math.max(v, 0.05)), sum = inv.reduce((a, b) => a + b, 0), raw = inv.map((v) => (v / sum) * invested), w = raw.slice();
  for (let it = 0; it < 10; it++) {
    const over = w.map((v) => v > limit + 1e-10);
    if (!over.some(Boolean)) break;
    let excess = 0, room = 0;
    w.forEach((v, i) => { if (over[i]) { excess += v - limit; w[i] = limit; } });
    const cap = w.map((v, i) => (over[i] ? 0 : Math.max(limit - v, 0)));
    room = cap.reduce((a, b) => a + b, 0);
    if (over.every(Boolean) || excess <= 1e-12 || room <= 1e-12) break;
    cap.forEach((c, i) => { w[i] += (excess * c) / room; });
  }
  return { raw, capped: w, kept: w.map((v) => (v >= minWeight ? v : 0)) };
}

export function covariance(series) { // yearly, sample covariance as pandas does
  const m = series.map(mean), n = series[0].length;
  return series.map((a, i) => series.map((b, j) => { let s = 0; for (let t = 0; t < n; t++) s += (a[t] - m[i]) * (b[t] - m[j]); return (s / (n - 1)) * 252; }));
}
export const portfolioVol = (w, cov) => Math.sqrt(Math.max(0, w.reduce((s, a, i) => s + a * w.reduce((q, b, j) => q + b * cov[i][j], 0), 0)));

// Second half of build_targets. Returns every intermediate stage.
export function sizeTargets(vols, cov, regime, rules = {}) {
  const base = regime === 'RISK_ON' ? P.investedOn : P.investedOff, avg = mean(vols), scale = Math.min(1, P.targetVol / Math.max(avg, 0.01));
  const invested = Math.min(base * scale, 1 - P.cash), { raw, capped, kept } = inverseVolWeights(vols, invested, rules), vol = portfolioVol(kept, cov);
  const reduction = rules.check === false ? 1 : Math.min(1, P.targetVol / Math.max(vol, 1e-9)), weights = kept.map((w) => w * reduction);
  return { base, avg, scale, invested, raw, capped, kept, vol, reduction, weights, cash: 1 - weights.reduce((a, b) => a + b, 0), finalVol: vol * reduction };
}

export function acceptable(a) { // _asset_is_discovery_candidate, on invented instruments
  if (!(a.tradable && a.fractionable && a.marginable)) return 'not fractionable or not marginable';
  if (a.exchange === 'OTC') return 'OTC market';
  if (a.ipo) return 'offering too recent';
  if (a.kind !== 'company') return a.kind;
  return '';
}

export function tradingWindow(minute, close = 16 * 60) { // _trading_window; minutes after midnight in New York
  const open = 9 * 60 + 30;
  if (minute < open || minute >= close) return 'closed';
  if (minute < open + P.openDelay) return 'early';
  if (minute > close - P.closeBuffer) return 'late';
  return 'ok';
}
