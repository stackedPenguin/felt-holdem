// Client-side checks of the dealer's deck seal. Pure functions so they can be unit-tested.
// Dealing layout (see engine/table.ts): hole cards round-robin from left of the button, so the player at deal
// index i gets positions i and i + n; then burn, flop (2n+1..2n+3), burn, turn (2n+5), burn, river (2n+7).
import { Card, cardStr } from '../engine/cards';
import { sha256 } from '../lib/sha256';

export interface Opening { pos: number; card: Card; salt: string }

export const commitCard = (card: Card, salt: string) => sha256(cardStr(card) + salt);
export const sealRoot = (hashes: string[]) => sha256(hashes.join(''));

/** Deal order the client derives itself: seats dealt in, clockwise from the seat left of the button. */
export function dealOrder(inHand: number[], button: number, maxSeats: number): number[] {
  const set = new Set(inHand);
  const out: number[] = [];
  for (let k = 1; k <= maxSeats; k++) { const s = (button + k) % maxSeats; if (set.has(s)) out.push(s); }
  return out;
}
export function holePositions(order: number[], seat: number): [number, number] | null {
  const i = order.indexOf(seat);
  return i < 0 ? null : [i, i + order.length];
}
export function boardPositions(n: number, boardLen: number): number[] {
  return [2 * n + 1, 2 * n + 2, 2 * n + 3, 2 * n + 5, 2 * n + 7].slice(0, boardLen);
}

function opens(hashes: string[], o: Opening) {
  return !!o && Number.isInteger(o.pos) && o.pos >= 0 && o.pos < 52 && typeof o.salt === 'string' && o.salt.length >= 16
    && hashes[o.pos] === commitCard(o.card, o.salt);
}
function validSeal(hashes: unknown): hashes is string[] {
  return Array.isArray(hashes) && hashes.length === 52 && hashes.every((x) => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x)) && new Set(hashes).size === 52;
}

/** My own two cards: must open exactly my two positions and equal the cards I was shown. */
export function verifyMine(hashes: string[], order: number[], mySeat: number, myCards: Card[], mine: Opening[] | undefined): boolean {
  if (!validSeal(hashes)) return false;
  const pos = holePositions(order, mySeat);
  if (!pos) return true; // not dealt in: nothing to check
  if (!Array.isArray(mine) || mine.length !== 2) return false;
  return pos.every((p, k) => {
    const o = mine.find((x) => x.pos === p);
    return !!o && o.card === myCards[k] && opens(hashes, o);
  }) && mine[0].pos !== mine[1].pos;
}

/**
 * The end-of-hand reveal: every board card and every hand shown at showdown must open at the position the
 * dealing layout puts it, match what was displayed, and nothing else may be opened.
 */
export function verifyReveal(hashes: string[], order: number[], board: Card[], shown: Record<number, Card[] | null>, open: Opening[]): boolean {
  if (!validSeal(hashes) || !Array.isArray(open)) return false;
  const n = order.length;
  const expected = new Map<number, Card | null>();
  boardPositions(n, board.length).forEach((p, k) => expected.set(p, board[k]));
  for (const [seat, cards] of Object.entries(shown)) {
    const pos = holePositions(order, +seat);
    if (!pos) return false;
    expected.set(pos[0], cards ? cards[0] : null);
    expected.set(pos[1], cards ? cards[1] : null);
  }
  const seen = new Set<number>();
  for (const o of open) {
    if (!o || seen.has(o.pos) || !expected.has(o.pos)) return false;
    seen.add(o.pos);
    const want = expected.get(o.pos);
    if (want != null && o.card !== want) return false;
    if (!opens(hashes, o)) return false;
  }
  return seen.size === expected.size;
}
