import { describe, expect, it } from 'vitest';
import { Card, seededRng, shuffledDeck } from '../src/engine/cards';
import { boardPositions, commitCard, dealOrder, holePositions, Opening, sealRoot, verifyMine, verifyReveal } from '../src/game/verify';

const salt = (i: number) => i.toString(16).padStart(32, '0');
function seal(deck: Card[]) {
  const hashes = deck.map((c, i) => commitCard(c, salt(i)));
  const open = (pos: number): Opening => ({ pos, card: deck[pos], salt: salt(pos) });
  return { hashes, open };
}
const deck = shuffledDeck(seededRng(11));
const order = [3, 5, 0]; // n = 3
const { hashes, open } = seal(deck);
const board = boardPositions(3, 5).map((p) => deck[p]);

describe('deal order and positions', () => {
  it('derives deal order clockwise from left of the button', () => {
    expect(dealOrder([0, 3, 5], 2, 9)).toEqual([3, 5, 0]);
    expect(holePositions(order, 5)).toEqual([1, 4]);
    expect(boardPositions(3, 5)).toEqual([7, 8, 9, 11, 13]);
  });
  it('seal uses full 256-bit digests', () => {
    expect(hashes.every((h) => /^[0-9a-f]{64}$/.test(h))).toBe(true);
    expect(sealRoot(hashes)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('verifyMine', () => {
  const mine = [open(1), open(4)];
  const cards = [deck[1], deck[4]];
  it('accepts the correct openings', () => expect(verifyMine(hashes, order, 5, cards, mine)).toBe(true));
  it('fails when the openings are missing for a dealt-in player', () => {
    expect(verifyMine(hashes, order, 5, cards, undefined)).toBe(false);
    expect(verifyMine(hashes, order, 5, cards, [])).toBe(false);
  });
  it('fails when the dealer shows different cards than it committed', () => {
    expect(verifyMine(hashes, order, 5, [deck[2], deck[4]], mine)).toBe(false);
  });
  it('fails when openings point at the wrong positions', () => {
    expect(verifyMine(hashes, order, 5, [deck[0], deck[3]], [open(0), open(3)])).toBe(false);
  });
  it('fails on a forged salt', () => {
    expect(verifyMine(hashes, order, 5, cards, [{ ...open(1), salt: salt(99) }, open(4)])).toBe(false);
  });
});

describe('verifyReveal', () => {
  const shown = { 3: [deck[0], deck[3]], 0: [deck[2], deck[5]] };
  const good = [7, 8, 9, 11, 13, 0, 3, 2, 5].map(open);
  it('accepts board plus shown hands at their committed positions', () => {
    expect(verifyReveal(hashes, order, board, shown, good)).toBe(true);
  });
  it('rejects a swapped board card', () => {
    const b2 = [...board]; b2[4] = deck[20];
    expect(verifyReveal(hashes, order, b2, shown, good)).toBe(false);
  });
  it('rejects a shown hand that does not match its seat positions', () => {
    expect(verifyReveal(hashes, order, board, { 3: [deck[1], deck[4]], 0: shown[0] }, good)).toBe(false);
  });
  it('rejects missing, duplicate or extra openings', () => {
    expect(verifyReveal(hashes, order, board, shown, good.slice(1))).toBe(false);
    expect(verifyReveal(hashes, order, board, shown, [...good, open(7)])).toBe(false);
    expect(verifyReveal(hashes, order, board, shown, [...good, open(1)])).toBe(false);
  });
  it('rejects an invalid seal', () => {
    expect(verifyReveal(hashes.map((h) => h.slice(0, 16)), order, board, shown, good)).toBe(false);
  });
});
