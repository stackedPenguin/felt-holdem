import { describe, expect, it } from 'vitest';
import { Card, parseCards, rankOf, seededRng, shuffledDeck, suitOf, cardStr } from '../src/engine/cards';
import { evaluate, evaluateBrute } from '../src/engine/evaluator';

const ev = (s: string) => evaluate(parseCards(s));
const cmp = (a: string, b: string) => Math.sign(ev(a).score - ev(b).score);

/** Independent, deliberately naive 5-card ranker (no shared code with the evaluator) for cross-checking. */
function naive5(cs: Card[]): number[] {
  const rs = cs.map(rankOf).sort((a, b) => b - a);
  const flush = cs.every((c) => suitOf(c) === suitOf(cs[0]));
  const uniq = [...new Set(rs)];
  let straightHi = -1;
  if (uniq.length === 5) {
    if (rs[0] - rs[4] === 4) straightHi = rs[0];
    else if (rs.join() === '12,3,2,1,0') straightHi = 3;
  }
  const counts = new Map<number, number>();
  rs.forEach((r) => counts.set(r, (counts.get(r) || 0) + 1));
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const shape = groups.map((g) => g[1]).join('');
  const byGroup = groups.map((g) => g[0]);
  if (straightHi >= 0 && flush) return [8, straightHi];
  if (shape === '41') return [7, ...byGroup];
  if (shape === '32') return [6, ...byGroup];
  if (flush) return [5, ...rs];
  if (straightHi >= 0) return [4, straightHi];
  if (shape === '311') return [3, ...byGroup];
  if (shape === '221') return [2, ...byGroup];
  if (shape === '2111') return [1, ...byGroup];
  return [0, ...rs];
}
const cmpArr = (a: number[], b: number[]) => {
  for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? -1) !== (b[i] ?? -1)) return Math.sign((a[i] ?? -1) - (b[i] ?? -1));
  return 0;
};
function naiveBest7(cs: Card[]): number[] {
  let best: number[] = [-1];
  for (let a = 0; a < 7; a++) for (let b = a + 1; b < 7; b++) {
    const five = cs.filter((_, i) => i !== a && i !== b);
    const v = naive5(five);
    if (cmpArr(v, best) > 0) best = v;
  }
  return best;
}

describe('evaluator categories', () => {
  it.each([
    ['As Ks Qs Js Ts 2d 3c', 8, 'Royal flush'],
    ['5h 4h 3h 2h Ah Kd Kc', 8, 'Straight flush, five high'],
    ['9c 9d 9h 9s 2c 3d 4h', 7, 'Four of a kind, nines'],
    ['Kc Kd Kh 7s 7c 2d 3h', 6, 'Full house, kings full of sevens'],
    ['Ad 9d 7d 4d 2d Kc Qh', 5, 'Flush, ace high'],
    ['Ac 2d 3h 4s 5c Kd Kh', 4, 'Straight, five high'],
    ['Tc Jd Qh Ks Ac 2d 2h', 4, 'Straight, ace high'],
    ['7c 7d 7h As Kc 2d 3h', 3, 'Three of a kind, sevens'],
    ['Jc Jd 4h 4s Ac 2d 3h', 2, 'Two pair, jacks and fours'],
    ['Qc Qd 9h 8s 2c 3d 5h', 1, 'Pair of queens'],
    ['Ac Jd 9h 7s 5c 3d 2h', 0, 'High card, ace'],
  ])('%s -> %s', (cards, cat, name) => {
    const v = ev(cards as string);
    expect(v.cat).toBe(cat);
    expect(v.name).toBe(name);
    expect(v.best).toHaveLength(5);
  });

  it('two sets make a full house using the higher set', () => {
    expect(ev('8c 8d 8h 5s 5c 5d Ah').name).toBe('Full house, eights full of fives');
  });
  it('three pairs: best two plus the highest remaining kicker', () => {
    const v = ev('Kc Kd 6h 6s 2c 2d Qh');
    expect(v.name).toBe('Two pair, kings and sixes');
    expect(v.best.map(cardStr)).toContain('Qh');
  });
  it('quads kicker can come from a board pair', () => {
    expect(cmp('9c 9d 9h 9s Ac Ad 2h', '9c 9d 9h 9s Kc Kd Qh')).toBe(1);
  });
  it('flush beats straight, full house beats flush', () => {
    expect(cmp('2h 5h 7h 9h Jh', 'Tc Jd Qh Ks Ac')).toBe(1);
    expect(cmp('2c 2d 2h 3s 3c', 'Ah Kh Qh Jh 9h')).toBe(1);
  });
  it('wheel is the lowest straight; six-high beats it', () => {
    expect(cmp('2c 3d 4h 5s 6c', 'Ac 2d 3h 4s 5c')).toBe(1);
  });
  it('kickers decide pairs and high cards', () => {
    expect(cmp('Ac Ad Kh 7s 2c', 'As Ah Qh Js Tc')).toBe(1);
    expect(cmp('Ac Kd 9h 7s 3c', 'As Kh 9d 7c 2c')).toBe(1);
    expect(cmp('Ac Kd 9h 7s 3c', 'As Kh 9d 7c 3d')).toBe(0);
  });
  it('flush ranks all five cards', () => {
    expect(cmp('Ah Kh 9h 7h 3h', 'Ad Kd 9d 7d 2d')).toBe(1);
  });
  it('best cards of a flush are the flush cards', () => {
    const v = ev('Ah 2h 7h 9h Jh Kc Kd');
    expect(v.best.every((c) => suitOf(c) === 1)).toBe(true);
  });
  it('board plays: identical scores split', () => {
    expect(cmp('2c 3d Ah Kh Qh Jh Th', '4c 5d Ah Kh Qh Jh Th')).toBe(0);
  });
});

describe('evaluator cross-check', () => {
  it('agrees with an independent naive ranker on 20,000 random 7-card hands', () => {
    const rng = seededRng(42);
    const hands: Card[][] = [];
    for (let i = 0; i < 20000; i++) hands.push(shuffledDeck(rng).slice(0, 7));
    // ordering of every adjacent pair must agree
    for (let i = 1; i < hands.length; i++) {
      const a = evaluate(hands[i - 1]).score, b = evaluate(hands[i]).score;
      const na = naiveBest7(hands[i - 1]), nb = naiveBest7(hands[i]);
      expect(Math.sign(a - b), hands[i - 1].map(cardStr) + ' vs ' + hands[i].map(cardStr)).toBe(cmpArr(na, nb));
      expect(evaluate(hands[i]).cat).toBe(nb[0]);
    }
  });
  it('direct 7-card result equals the best 5-card subset', () => {
    const rng = seededRng(7);
    for (let i = 0; i < 3000; i++) {
      const h = shuffledDeck(rng).slice(0, 7);
      expect(evaluate(h).score).toBe(evaluateBrute(h));
    }
  });
  it('the best five reproduce the same score', () => {
    const rng = seededRng(99);
    for (let i = 0; i < 3000; i++) {
      const h = shuffledDeck(rng).slice(0, 7);
      const v = evaluate(h);
      expect(evaluate(v.best).score).toBe(v.score);
      expect(new Set(v.best).size).toBe(5);
    }
  });
  it('category frequencies over many deals look like real poker', () => {
    const rng = seededRng(3);
    const n = 40000, counts = Array(9).fill(0);
    for (let i = 0; i < n; i++) counts[evaluate(shuffledDeck(rng).slice(0, 7)).cat]++;
    // known 7-card probabilities: pair 43.8%, two pair 23.5%, high card 17.4%, flush 3.03%
    expect(counts[1] / n).toBeGreaterThan(0.42); expect(counts[1] / n).toBeLessThan(0.455);
    expect(counts[2] / n).toBeGreaterThan(0.225); expect(counts[2] / n).toBeLessThan(0.245);
    expect(counts[0] / n).toBeGreaterThan(0.165); expect(counts[0] / n).toBeLessThan(0.183);
    expect(counts[5] / n).toBeGreaterThan(0.026); expect(counts[5] / n).toBeLessThan(0.035);
  });
});
