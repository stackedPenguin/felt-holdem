// Side-pot construction from each player's total commitment for the hand.

export interface Contribution {
  seat: number;
  amount: number;
  folded: boolean;
}
export interface Pot {
  amount: number;
  /** Seats that can win this pot (did not fold). One eligible seat means an uncalled bet coming back. */
  eligible: number[];
}

/**
 * Splits the money into a main pot and side pots. Pot boundaries are set by what live (non-folded) players
 * committed; folded money is dead money that fills each layer up to its level. Adjacent layers with the same
 * eligible set are merged.
 */
export function buildPots(contribs: Contribution[]): Pot[] {
  const rem = new Map(contribs.map((c) => [c.seat, c.amount]));
  const folded = new Set(contribs.filter((c) => c.folded).map((c) => c.seat));
  const pots: Pot[] = [];
  for (;;) {
    const live = contribs.filter((c) => !folded.has(c.seat) && rem.get(c.seat)! > 0).map((c) => c.seat);
    const leftover = [...rem.values()].reduce((a, b) => a + b, 0);
    if (leftover === 0) break;
    if (!live.length) {
      // only folded money remains above every live player's level: it goes to the last pot
      if (pots.length) pots[pots.length - 1].amount += leftover;
      else {
        const everyone = contribs.filter((c) => !folded.has(c.seat)).map((c) => c.seat);
        pots.push({ amount: leftover, eligible: everyone });
      }
      break;
    }
    const level = Math.min(...live.map((s) => rem.get(s)!));
    let amount = 0;
    for (const [s, r] of rem) {
      const t = Math.min(r, level);
      amount += t;
      rem.set(s, r - t);
    }
    const last = pots[pots.length - 1];
    if (last && last.eligible.length === live.length && last.eligible.every((s, i) => s === live[i])) last.amount += amount;
    else pots.push({ amount, eligible: live });
  }
  return pots;
}
