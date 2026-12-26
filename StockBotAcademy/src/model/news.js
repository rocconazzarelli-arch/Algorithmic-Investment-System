// Invented news about an invented company, in English like the real feed, and a real BM25.
export const TERMS = ['earnings', 'revenue', 'guidance', 'debt', 'liquidity', 'lawsuit', 'bankruptcy', 'dividend', 'risk'];

const NEWS = [
  [1, 'a1', 'Company raises full-year guidance', 'The company raised its full-year guidance after quarterly earnings came in above plan. Revenue grew in every region and management said the new guidance already includes higher freight costs.'],
  [2, 'a2', 'Quarterly earnings: revenue up, margins stable', 'Quarterly earnings show revenue up seven percent. Margins were stable. The board confirmed the dividend and left its guidance unchanged for the rest of the year.'],
  [3, 'a3', 'Refinancing completed, debt maturities moved to 2031', 'The group refinanced part of its debt. The new notes push the nearest maturity to 2031 and leave more liquidity on the balance sheet, according to the filing.'],
  [4, 'a4', 'New warehouse opens in the north', 'A new warehouse opened this week in the north. It will serve about two hundred shops and shorten delivery times by a day, the company said in a short statement.'],
  [6, 'a5', 'Supplier dispute settled out of court', 'A lawsuit brought by a former supplier was settled out of court. The amount was not disclosed. Lawyers for both sides said the lawsuit is now closed and carries no further risk.'],
  [7, 'a6', 'Analysts discuss currency risk', 'Analysts discussed currency risk for exporters. A stronger dollar could trim revenue next year, although the company hedges about half of its exposure.'],
  [9, 'a7', 'Chief designer joins from a rival', 'The company hired a chief designer from a rival firm. The appointment starts next month and completes a team that has been growing since the spring.'],
  [10, 'a8', 'Dividend calendar published', 'The dividend calendar for next year was published today. Four payments are planned, each subject to approval by the board at its regular quarterly meeting.'],
  [13, 'a9', 'Customer survey: satisfaction slightly higher', 'A customer survey found satisfaction slightly higher than a year ago. Delivery time remains the most common complaint among people who answered the questions.'],
  [17, 'b1', 'Old note about guidance and debt', 'An older note discussed guidance, debt and earnings before the last quarterly report. Its figures have since been replaced by newer ones.'],
  [22, 'b2', 'Archive: revenue in the previous quarter', 'Archive piece on revenue and earnings in the previous quarter, published before the most recent results were available to the public.'],
  [5, 'c1', 'Another company warns on liquidity', 'A different company in the same sector warned about liquidity and debt. The note does not mention the company we are looking for.', true],
];
// The article that turns a calm week into a dangerous one, for the lessons on the reviewer.
export const RISKY = [1, 'r1', 'Auditor doubts the company can repay its debt', 'The auditor wrote that the company may not be able to repay the debt due in March. Liquidity is low, and two suppliers have already stopped their deliveries.'];
const doc = ([age, id, title, body, other]) => ({ id, age, title, text: title + '\n' + body, url: 'https://news.invalid/' + id, other: !!other });
export const risky = doc(RISKY);
export const documents = NEWS.map(doc);

export const words = (t) => t.toLowerCase().match(/[a-z0-9]+/g) || [];

// BM25 as SQLite FTS5 computes it: k1 = 1.2, b = 0.75, sign flipped so that more is better.
export function bm25(docs, terms = TERMS, k1 = 1.2, b = 0.75) {
  const tok = docs.map((d) => words(d.text)), N = docs.length, avg = tok.reduce((s, t) => s + t.length, 0) / N;
  const idf = terms.map((q) => { const n = tok.filter((t) => t.includes(q)).length, v = Math.log((N - n + 0.5) / (n + 0.5)); return { n, idf: v <= 0 ? 1e-6 : v }; });
  return docs.map((d, i) => {
    const parts = terms.map((q, j) => { const f = tok[i].filter((w) => w === q).length; return (idf[j].idf * f * (k1 + 1)) / (f + k1 * (1 - b + (b * tok[i].length) / avg)); });
    return { ...d, n: tok[i].length, avg, parts, idf, score: parts.reduce((s, v) => s + v, 0) };
  });
}

// What retrieve() keeps: right ticker, last 14 days, at least one of the terms, best six distinct links.
// With no match at all the bot falls back on the most recent articles.
export function retrieve(docs, { days = 14, terms = TERMS } = {}) {
  const candidates = docs.filter((d) => !d.other && d.age <= days), all = candidates.length ? bm25(candidates, terms) : [];
  const scored = all.filter((d) => d.score > 0).sort((a, b) => b.score - a.score || a.age - b.age), fallback = !scored.length;
  return { candidates, all, scored, fallback, top: (fallback ? all.slice().sort((a, b) => a.age - b.age) : scored).slice(0, 6) };
}

// ResearchGate: fewer than two articles, or an answer that fails validate(), counts as "abstain".
export function review(docs, decision, citations) {
  if (docs.length < 2) return { decision: 'abstain', problem: 'fewer than two recent articles' };
  if (citations.some((c) => !docs.some((d) => d.id === c))) return { decision: 'abstain', problem: 'it cites a source that does not exist' };
  if (decision !== 'abstain' && !citations.length) return { decision: 'abstain', problem: 'it cites no source' };
  return { decision, problem: '' };
}
// run_once: anything but "allow" stops the weight from growing.
export const afterReview = (now, target, decision) => (decision === 'allow' ? target : Math.min(now, target));
