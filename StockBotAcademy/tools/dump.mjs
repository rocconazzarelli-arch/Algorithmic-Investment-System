// Prints the invented market and every decision taken on it, for the comparison with the Python bot.
import { makeMarket, analyse, groupOf } from '../src/model/market.js';
import { purgedFolds, features } from '../src/model/bot.js';
import { documents, bm25, retrieve, review } from '../src/model/news.js';
import { journey, fresh, PEOPLE } from '../src/model/case.js';
import { sha256 } from '../src/model/sha256.js';

const m = makeMarket();
for (const _ of analyse(m));
const num = (x) => (Number.isFinite(x) ? x : null);
console.log(JSON.stringify({
  frames: Object.fromEntries([...m.frames].map(([s, f]) => [s, { close: Array.from(f.close), volume: Array.from(f.volume) }])),
  groups: Object.fromEntries(m.symbols.map((s) => [s, groupOf(s)])), universe: m.universe, primary: m.primary,
  candidates: m.candidates.map((c) => ({ ...c, raw: undefined, q: undefined, prediction: { probability: c.prediction.probability, valid: c.prediction.valid, auc: num(c.prediction.auc), brier: num(c.prediction.brier), baseline: num(c.prediction.baseline) } })),
  features: features(m.frames.get('SAT-A')).slice(-3).map((r) => Array.from(r)),
  folds: purgedFolds(Array.from({ length: 1200 }, (_, i) => i)).map((f) => [f.train.length, f.begin, f.end]),
  regime: m.regime, breadth: m.breadth, targets: Object.fromEntries(m.plan.chosen.map((c, i) => [c.symbol, m.plan.weights[i]]).filter(([, w]) => w > 0)),
  news: { documents, scores: bm25(documents.filter((d) => retrieve(documents).candidates.includes(d))).map((d) => [d.id, d.score]) },
  reviews: ['allow', 'avoid', 'abstain'].flatMap((d) => [['a1', 'a2'], [], ['z9']].map((c) => [d, c, !review(documents, d, c).problem])),
  journeys: Object.fromEntries(PEOPLE.map((p) => { const j = journey(m, fresh(p)); return [p, { stop: j.stop, weight: j.stages[7].weight, score: j.stages[3].ranking.find((c) => c.symbol === p)?.score ?? null }]; })),
  sha: sha256('Stock Bot'),
}));
