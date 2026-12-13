import type { BlindLevel, LevelUp } from '../engine/table';

export const STAKES = [{ sb: 5, bb: 10 }, { sb: 10, bb: 20 }, { sb: 25, bb: 50 }, { sb: 50, bb: 100 }];
const MULT = [1, 2, 3, 5, 8, 10, 15, 20, 30, 50, 80, 100];
/** A blind schedule that starts at the chosen stakes and roughly doubles every two levels. */
export function levelsFor(sb: number): BlindLevel[] {
  return MULT.map((m) => ({ sb: sb * m, bb: sb * m * 2 }));
}
export const RISES: { key: string; label: string; value: LevelUp | null }[] = [
  { key: 'off', label: 'Never', value: null },
  { key: 'h10', label: '10 hands', value: { unit: 'hands', every: 10 } },
  { key: 'm15', label: '15 min', value: { unit: 'minutes', every: 15 } },
  { key: 'm30', label: '30 min', value: { unit: 'minutes', every: 30 } },
];
