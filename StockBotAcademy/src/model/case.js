// One stock from the first list to the confirmed order. Every stage calls the functions the lessons use for the
// whole market, so changing one thing here changes everything that comes after it.
import { P, candidate, scoreCandidates, choose, predict, sizeTargets, covariance, returnsOf, sma, trendAt } from './bot.js';
import { groupOf, mood } from './market.js';
import { documents, risky, retrieve, review, afterReview } from './news.js';

export const STAGES = ['Found', 'Checked', 'Market', 'Ranked', 'Sized', 'News', 'Reviewed', 'Ordered'];
export const PEOPLE = ['SCR-27', 'SCR-30', 'SCR-20', 'SAT-E']; // one that gets through, two that do not, one from the fixed list
export const EQUITY = 1000;
export const fresh = (symbol = PEOPLE[0]) => ({ symbol, busier: 0, slope: 0, wind: 0, trust: true, swings: 1, dropped: new Set(), danger: false, verdict: 'allow', filled: 1 });

const memo = new Map();
function study(m, symbol, slope) { // the stock with a different slope over the last 300 sessions, model included
  const key = symbol + slope;
  if (!memo.has(key)) {
    const f = m.frames.get(symbol), i0 = f.close.length - 300, close = Float64Array.from(f.close, (v, i) => v * Math.exp((slope * (i - i0)) / 252)), frame = { close, volume: f.volume };
    const c = candidate(symbol, groupOf(symbol), frame, false);
    c.prediction = slope ? predict(frame) : m.byName.get(symbol).prediction;
    if (memo.size > 60) memo.clear();
    memo.set(key, { c, close, fast: sma(close, 50), slow: sma(close, 200) });
  }
  return memo.get(key);
}

export function journey(m, s) {
  const out = [], add = (ok, data) => out.push({ ok, ...data });
  // 0. found: a place among the forty, or a seat in the fixed list
  const at = m.found.watch.findIndex((e) => e.symbol === s.symbol), place = at < 0 ? null : at + 1 + s.busier;
  add(place === null || place <= P.watch, { place });
  // 1. checked
  const { c: base, close, fast, slow } = study(m, s.symbol, s.slope), c = { ...base, vol: base.vol * s.swings }, t = trendAt(close, fast, slow);
  c.eligible = c.trendOk && c.close >= P.minPrice && c.dollarVolume >= P.minDollarVolume && c.vol <= P.maxVol && c.drawdown >= P.maxDrawdown;
  if (!s.trust) c.prediction = { valid: false, probability: 0.5 };
  add(c.eligible, { c, close, fast, slow, t });
  // 2. the mood of the market
  const w = mood(m, () => s.wind);
  add(w.regime === 'RISK_ON', w);
  // 3. ranked among the others, with the group rule
  const list = m.candidates.map((o) => (o.symbol === s.symbol ? c : { ...o })).filter((o) => o.eligible);
  const ranking = scoreCandidates(list).slice().sort((a, b) => b.score - a.score), chosen = choose(new Map(ranking.map((o) => [o.symbol, o])), m.universe, 'RISK_ON'), mine = chosen.indexOf(c);
  add(mine >= 0, { ranking, chosen, rank: ranking.indexOf(c) + 1 });
  // 4. sized
  const series = chosen.map((o) => { const k = o === c ? s.swings : 1, r = returnsOf(o === c ? close : m.frames.get(o.symbol).close).slice(-252); return Array.from(r, (v) => v * k); });
  const size = chosen.length ? sizeTargets(chosen.map((o) => o.vol), covariance(series), 'RISK_ON') : { weights: [] }, target = mine < 0 ? 0 : size.weights[mine];
  add(target > 0, { chosen, size, mine, target });
  // 5. the news the search brings back
  const shelf = (s.danger ? [risky, ...documents] : documents).filter((d) => !s.dropped.has(d.id)), found = retrieve(shelf);
  add(found.top.length >= 2, { found });
  // 6. the reviewer: the reader plays the LLM
  const cite = found.top.filter((d) => s.verdict !== 'avoid' || !s.danger || d.id === 'r1').slice(0, 2).map((d) => d.id), answer = review(found.top, s.verdict, cite), weight = afterReview(0, target, answer.decision);
  add(answer.decision === 'allow', { answer, cite, weight, target });
  // 7. the order: the plan closes only when everything has been filled and matches the target
  const have = weight * s.filled;
  add(s.filled === 1 && Math.abs(have - weight) <= Math.max(1 / EQUITY, P.drift), { weight, have, usd: weight * EQUITY });
  const stop = out.findIndex((o) => !o.ok);
  return { stages: out, stop: stop < 0 ? out.length : stop };
}
