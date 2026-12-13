// Monte Carlo equity and plain-English starting-hand names. Used by the hand-strength hint and the bots.
import { Card, RANKS, Rng, rankOf, suitOf } from './cards';
import { evaluate } from './evaluator';

const mathRng: Rng = (n) => Math.floor(Math.random() * n);

/** Share of the pot this hand wins on average against `opponents` random hands (ties count fractionally). */
export function equity(hole: Card[], board: Card[], opponents: number, iterations = 400, rng: Rng = mathRng): number {
  if (opponents <= 0) return 1;
  const known = new Set([...hole, ...board]);
  const pool: Card[] = [];
  for (let c = 0; c < 52; c++) if (!known.has(c)) pool.push(c);
  const need = 5 - board.length;
  let won = 0;
  for (let it = 0; it < iterations; it++) {
    // partial Fisher-Yates: draw only what we need
    const draw = need + opponents * 2;
    for (let i = 0; i < draw; i++) {
      const j = i + rng(pool.length - i);
      const tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
    }
    const full = board.concat(pool.slice(0, need));
    const mine = evaluate(hole.concat(full)).score;
    let best = true, ties = 0;
    for (let o = 0; o < opponents; o++) {
      const k = need + o * 2;
      const s = evaluate([pool[k], pool[k + 1], ...full]).score;
      if (s > mine) { best = false; break; }
      if (s === mine) ties++;
    }
    if (best) won += 1 / (ties + 1);
  }
  return won / iterations;
}

const WORD = ['deuce', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'jack', 'queen', 'king', 'ace'];
const WORDS = ['deuces', 'threes', 'fours', 'fives', 'sixes', 'sevens', 'eights', 'nines', 'tens', 'jacks', 'queens', 'kings', 'aces'];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** "Pocket kings", "Ace-queen suited", "Seven-deuce offsuit". */
export function startingHandName(hole: Card[]): string {
  const [a, b] = [...hole].sort((x, y) => rankOf(y) - rankOf(x));
  if (rankOf(a) === rankOf(b)) return 'Pocket ' + WORDS[rankOf(a)];
  return `${cap(WORD[rankOf(a)])}-${WORD[rankOf(b)]} ${suitOf(a) === suitOf(b) ? 'suited' : 'offsuit'}`;
}
export const shortHand = (hole: Card[]) => {
  const [a, b] = [...hole].sort((x, y) => rankOf(y) - rankOf(x));
  return RANKS[rankOf(a)] + RANKS[rankOf(b)] + (rankOf(a) === rankOf(b) ? '' : suitOf(a) === suitOf(b) ? 's' : 'o');
};
