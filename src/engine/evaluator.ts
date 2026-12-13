// Direct 5-to-7 card hand evaluator. Returns a comparable score (higher wins), the category,
// the exact five cards that make the hand (for highlighting), and a human-readable name.
import { Card, rankOf, suitOf } from './cards';

export const CATEGORY = [
  'High card', 'Pair', 'Two pair', 'Three of a kind', 'Straight',
  'Flush', 'Full house', 'Four of a kind', 'Straight flush',
] as const;

export interface HandValue {
  score: number;
  cat: number;
  /** The five cards that play, strongest first. */
  best: Card[];
  name: string;
}

const NAMES = ['deuce', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'jack', 'queen', 'king', 'ace'];
const PLURAL = ['deuces', 'threes', 'fours', 'fives', 'sixes', 'sevens', 'eights', 'nines', 'tens', 'jacks', 'queens', 'kings', 'aces'];

function pack(cat: number, ranks: number[]): number {
  let s = cat;
  for (let i = 0; i < 5; i++) s = s * 16 + (ranks[i] ?? 0);
  return s;
}

/** Highest straight in a 13-bit rank mask; returns top rank or -1. The wheel (A-2-3-4-5) tops at 3 (the five). */
function straightHigh(mask: number): number {
  for (let hi = 12; hi >= 4; hi--) {
    const need = 0b11111 << (hi - 4);
    if ((mask & need) === need) return hi;
  }
  if ((mask & 0b1000000001111) === 0b1000000001111) return 3;
  return -1;
}
const straightRanks = (hi: number) => (hi === 3 ? [3, 2, 1, 0, 12] : [hi, hi - 1, hi - 2, hi - 3, hi - 4]);

export function evaluate(cards: Card[]): HandValue {
  if (cards.length < 5 || cards.length > 7) throw new Error('evaluate needs 5-7 cards');
  const byRank: Card[][] = Array.from({ length: 13 }, () => []);
  const bySuit: Card[][] = [[], [], [], []];
  for (const c of cards) { byRank[rankOf(c)].push(c); bySuit[suitOf(c)].push(c); }
  const desc = (a: Card, b: Card) => b - a;
  for (const r of byRank) r.sort(desc);
  for (const s of bySuit) s.sort(desc);

  const flushSuit = bySuit.findIndex((s) => s.length >= 5);
  if (flushSuit >= 0) {
    const fc = bySuit[flushSuit];
    let mask = 0;
    for (const c of fc) mask |= 1 << rankOf(c);
    const hi = straightHigh(mask);
    if (hi >= 0) {
      const ranks = straightRanks(hi);
      const best = ranks.map((r) => fc.find((c) => rankOf(c) === r)!);
      return { score: pack(8, [hi]), cat: 8, best, name: hi === 12 ? 'Royal flush' : `Straight flush, ${NAMES[hi]} high` };
    }
  }

  // ranks grouped by multiplicity, high to low
  const quads: number[] = [], trips: number[] = [], pairs: number[] = [], singles: number[] = [];
  for (let r = 12; r >= 0; r--) {
    const n = byRank[r].length;
    if (n === 4) quads.push(r); else if (n === 3) trips.push(r); else if (n === 2) pairs.push(r); else if (n === 1) singles.push(r);
  }
  const kickers = (exclude: number[], k: number): number[] => {
    const out: number[] = [];
    for (let r = 12; r >= 0 && out.length < k; r--) if (byRank[r].length && !exclude.includes(r)) out.push(r);
    return out;
  };
  const take = (r: number, n: number) => byRank[r].slice(0, n);

  if (quads.length) {
    const q = quads[0];
    const [k] = kickers([q], 1);
    return { score: pack(7, [q, k]), cat: 7, best: [...take(q, 4), ...take(k, 1)], name: `Four of a kind, ${PLURAL[q]}` };
  }
  if (trips.length && (trips.length > 1 || pairs.length)) {
    const t = trips[0];
    const p = Math.max(trips[1] ?? -1, pairs[0] ?? -1);
    return { score: pack(6, [t, p]), cat: 6, best: [...take(t, 3), ...take(p, 2)], name: `Full house, ${PLURAL[t]} full of ${PLURAL[p]}` };
  }
  if (flushSuit >= 0) {
    const best = bySuit[flushSuit].slice(0, 5);
    return { score: pack(5, best.map(rankOf)), cat: 5, best, name: `Flush, ${NAMES[rankOf(best[0])]} high` };
  }
  let mask = 0;
  for (let r = 0; r < 13; r++) if (byRank[r].length) mask |= 1 << r;
  const hi = straightHigh(mask);
  if (hi >= 0) {
    const best = straightRanks(hi).map((r) => byRank[r][0]);
    return { score: pack(4, [hi]), cat: 4, best, name: `Straight, ${NAMES[hi]} high` };
  }
  if (trips.length) {
    const t = trips[0];
    const ks = kickers([t], 2);
    return { score: pack(3, [t, ...ks]), cat: 3, best: [...take(t, 3), ...ks.map((r) => byRank[r][0])], name: `Three of a kind, ${PLURAL[t]}` };
  }
  if (pairs.length >= 2) {
    const [a, b] = pairs;
    const [k] = kickers([a, b], 1);
    return { score: pack(2, [a, b, k]), cat: 2, best: [...take(a, 2), ...take(b, 2), byRank[k][0]], name: `Two pair, ${PLURAL[a]} and ${PLURAL[b]}` };
  }
  if (pairs.length) {
    const p = pairs[0];
    const ks = kickers([p], 3);
    return { score: pack(1, [p, ...ks]), cat: 1, best: [...take(p, 2), ...ks.map((r) => byRank[r][0])], name: `Pair of ${PLURAL[p]}` };
  }
  const ks = kickers([], 5);
  return { score: pack(0, ks), cat: 0, best: ks.map((r) => byRank[r][0]), name: `High card, ${NAMES[ks[0]]}` };
}

/** Brute force: best of every 5-card subset, ranked with the same evaluator. Used to cross-check in tests. */
export function evaluateBrute(cards: Card[]): number {
  let best = -1;
  const n = cards.length;
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++)
    for (let d = c + 1; d < n; d++) for (let e = d + 1; e < n; e++)
      best = Math.max(best, evaluate([cards[a], cards[b], cards[c], cards[d], cards[e]]).score);
  return best;
}
