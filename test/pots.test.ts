import { describe, expect, it } from 'vitest';
import { buildPots } from '../src/engine/pots';

const c = (seat: number, amount: number, folded = false) => ({ seat, amount, folded });

describe('buildPots', () => {
  it('single pot when everyone matched', () => {
    expect(buildPots([c(0, 100), c(1, 100), c(2, 100)])).toEqual([{ amount: 300, eligible: [0, 1, 2] }]);
  });
  it('folded money is dead money in the pot it reaches', () => {
    expect(buildPots([c(0, 100), c(1, 100), c(2, 40, true)])).toEqual([{ amount: 240, eligible: [0, 1] }]);
  });
  it('short all-in creates a main pot and a side pot', () => {
    expect(buildPots([c(0, 50), c(1, 200), c(2, 200)])).toEqual([
      { amount: 150, eligible: [0, 1, 2] },
      { amount: 300, eligible: [1, 2] },
    ]);
  });
  it('three different all-in sizes plus a folded player', () => {
    const pots = buildPots([c(0, 30), c(1, 80), c(2, 200), c(3, 200), c(4, 60, true)]);
    expect(pots).toEqual([
      { amount: 30 * 5, eligible: [0, 1, 2, 3] },
      { amount: 50 * 3 + 30, eligible: [1, 2, 3] }, // 30..80: seat 4's remaining 30 dead chips land here
      { amount: 120 * 2, eligible: [2, 3] },
    ]);
    expect(pots.reduce((a, p) => a + p.amount, 0)).toBe(30 + 80 + 200 + 200 + 60);
  });
  it('uncalled excess comes back as a one-player pot', () => {
    expect(buildPots([c(0, 300), c(1, 100)])).toEqual([
      { amount: 200, eligible: [0, 1] },
      { amount: 200, eligible: [0] },
    ]);
  });
  it('folded money above every live level is not lost', () => {
    const pots = buildPots([c(0, 50), c(1, 50), c(2, 120, true)]);
    expect(pots.reduce((a, p) => a + p.amount, 0)).toBe(220);
    expect(pots).toHaveLength(1);
  });
  it('conserves chips on random inputs', () => {
    for (let i = 0; i < 500; i++) {
      const cs = Array.from({ length: 2 + (i % 8) }, (_, s) => c(s, Math.floor(Math.random() * 500), Math.random() < 0.3));
      if (cs.every((x) => x.folded)) cs[0].folded = false;
      const sum = cs.reduce((a, x) => a + x.amount, 0);
      const pots = buildPots(cs);
      expect(pots.reduce((a, p) => a + p.amount, 0)).toBe(sum);
      for (const p of pots) for (const e of p.eligible) expect(cs.find((x) => x.seat === e)!.folded).toBe(false);
    }
  });
});
