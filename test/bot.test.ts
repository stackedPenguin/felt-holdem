import { describe, expect, it } from 'vitest';
import { parseCards, seededRng } from '../src/engine/cards';
import { equity, startingHandName } from '../src/engine/odds';
import { botMove } from '../src/engine/bot';
import { Table } from '../src/engine/table';

describe('odds', () => {
  it('pocket aces are about 85% heads-up preflop', () => {
    const e = equity(parseCards('Ac Ad'), [], 1, 6000, seededRng(1));
    expect(e).toBeGreaterThan(0.82); expect(e).toBeLessThan(0.88);
  });
  it('a made royal flush on the river is a lock', () => {
    expect(equity(parseCards('Ah Kh'), parseCards('Qh Jh Th 2c 3d'), 3, 200)).toBe(1);
  });
  it('names starting hands', () => {
    expect(startingHandName(parseCards('Kd Kc'))).toBe('Pocket kings');
    expect(startingHandName(parseCards('Qs As'))).toBe('Ace-queen suited');
    expect(startingHandName(parseCards('2h 7c'))).toBe('Seven-deuce offsuit');
  });
});

describe('bots', () => {
  it('a table of bots plays 150 hands with legal moves only and conserves chips', () => {
    const t = new Table({ maxSeats: 6, buyIn: 1000, levels: [{ sb: 10, bb: 20 }], levelUp: null }, seededRng(9));
    for (let i = 0; i < 6; i++) t.sit(i, { id: 'b' + i, name: 'B' + i, bot: true });
    const rng = seededRng(4);
    let total = t.totalChips(), hands = 0;
    for (let i = 0; i < 150; i++) {
      t.s.seats.forEach((p, s) => { if (p && p.stack === 0) { t.rebuy(s); total += 1000; } });
      const h = t.startHand();
      hands++;
      for (let g = 0; g < 300 && h.street !== 'done'; g++) {
        if (t.needsAdvance()) { t.advance(); continue; }
        const m = botMove(t, h.toAct, () => rng(1000) / 1000);
        t.act(h.toAct, m.type, m.to);
      }
      expect(h.street).toBe('done');
      expect(t.totalChips()).toBe(total);
    }
    expect(hands).toBe(150);
  });
});
