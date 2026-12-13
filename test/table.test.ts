import { describe, expect, it } from 'vitest';
import { Card, parseCard, parseCards, seededRng } from '../src/engine/cards';
import { ActionType, IllegalAction, Table, TableConfig } from '../src/engine/table';

const cfg = (over: Partial<TableConfig> = {}): TableConfig => ({ maxSeats: 9, buyIn: 1000, levels: [{ sb: 10, bb: 20 }], levelUp: null, ...over });

function table(stacks: number[], over: Partial<TableConfig> = {}, seats?: number[]) {
  const t = new Table(cfg(over), seededRng(1));
  stacks.forEach((s, i) => t.sit(seats ? seats[i] : i, { id: 'p' + i, name: 'P' + i, stack: s }));
  return t;
}

/** Deck that deals `holes` (in deal order, left of the button first) then the given board, with burns. */
function rigged(holes: string[], board: string): Card[] {
  const hs = holes.map(parseCards);
  const used: Card[] = [];
  for (let r = 0; r < 2; r++) for (const h of hs) used.push(h[r]);
  const b = parseCards(board);
  const rest = Array.from({ length: 52 }, (_, i) => i).filter((c) => !used.includes(c) && !b.includes(c));
  const deck = [...used];
  const burn = () => deck.push(rest.shift()!);
  burn(); deck.push(b[0], b[1], b[2]); burn(); deck.push(b[3]); burn(); deck.push(b[4]);
  deck.push(...rest);
  return deck;
}

const toEnd = (t: Table) => { while (t.needsAdvance()) t.advance(); };
/** Check/call everything down to the end of the hand. */
function passive(t: Table) {
  for (let guard = 0; guard < 100 && t.hand!.street !== 'done'; guard++) {
    if (t.needsAdvance()) { t.advance(); continue; }
    const s = t.hand!.toAct;
    const L = t.legal(s)!;
    t.act(s, L.check ? 'check' : 'call');
  }
}

describe('blinds and turn order', () => {
  it('heads-up: button posts the small blind and acts first preflop, last postflop', () => {
    const t = table([1000, 1000]);
    const h = t.startHand();
    expect(h.button).toBe(0);
    expect(h.sbSeat).toBe(0);
    expect(h.bbSeat).toBe(1);
    expect(h.seats[0].bet).toBe(10);
    expect(h.seats[1].bet).toBe(20);
    expect(h.toAct).toBe(0);
    t.act(0, 'call');
    expect(h.toAct).toBe(1); // big blind option
    expect(t.legal(1)!.check).toBe(true);
    t.act(1, 'check');
    t.advance();
    expect(h.street).toBe('flop');
    expect(h.toAct).toBe(1); // big blind first postflop
  });

  it('three-handed: under the gun is left of the big blind; button moves each hand', () => {
    const t = table([1000, 1000, 1000]);
    let h = t.startHand();
    expect([h.button, h.sbSeat, h.bbSeat, h.toAct]).toEqual([0, 1, 2, 0]);
    t.act(0, 'fold'); t.act(1, 'fold');
    expect(h.street).toBe('done');
    h = t.startHand();
    expect([h.button, h.sbSeat, h.bbSeat, h.toAct]).toEqual([1, 2, 0, 1]);
  });

  it('skips empty seats and sitting-out players', () => {
    const t = table([1000, 1000, 1000], {}, [1, 4, 7]);
    t.setSittingOut(4, true);
    const h = t.startHand();
    expect(h.order.sort()).toEqual([1, 7]);
  });

  it('short stack posts a partial big blind all-in, others still owe the full blind', () => {
    const t = table([1000, 1000, 15]);
    const h = t.startHand();
    expect(h.seats[2].bet).toBe(15);
    expect(h.seats[2].allIn).toBe(true);
    expect(t.legal(0)!.call).toBe(20);
  });

  it('big blind gets the option when everyone limps', () => {
    const t = table([1000, 1000, 1000]);
    const h = t.startHand();
    t.act(0, 'call'); t.act(1, 'call');
    expect(h.toAct).toBe(2);
    expect(t.legal(2)!.canRaise).toBe(true);
    t.act(2, 'raise', 60);
    expect(h.toAct).toBe(0);
  });
});

describe('raise rules', () => {
  it('min raise preflop is to two big blinds; re-raise must match the last raise size', () => {
    const t = table([1000, 1000, 1000]);
    const h = t.startHand();
    expect(t.legal(0)!.minRaiseTo).toBe(40);
    expect(() => t.act(0, 'raise', 30)).toThrow(IllegalAction);
    t.act(0, 'raise', 70); // raise of 50
    expect(t.legal(1)!.minRaiseTo).toBe(120);
    expect(() => t.act(1, 'raise', 110)).toThrow(/minimum raise is to 120/);
    t.act(1, 'raise', 120);
    expect(h.currentBet).toBe(120);
  });

  it('postflop minimum bet is one big blind', () => {
    const t = table([1000, 1000]);
    t.startHand(); t.act(0, 'call'); t.act(1, 'check'); t.advance();
    expect(t.legal(1)!.minRaiseTo).toBe(20);
    expect(t.legal(1)!.check).toBe(true);
  });

  it('a short all-in raise does not reopen betting to players who already acted', () => {
    const t = table([1000, 1000, 130]);
    const h = t.startHand(); // button 0, sb 1, bb 2
    t.act(0, 'raise', 100); // raise of 80
    t.act(1, 'call');
    t.act(2, 'allin'); // to 130: only 30 more, less than a full raise
    expect(h.currentBet).toBe(130);
    expect(h.toAct).toBe(0);
    const L = t.legal(0)!;
    expect(L.call).toBe(30);
    expect(L.canRaise).toBe(false);
    expect(() => t.act(0, 'raise', 300)).toThrow(IllegalAction);
    t.act(0, 'call');
    expect(t.legal(1)!.canRaise).toBe(false);
    t.act(1, 'call');
    expect(t.needsAdvance()).toBe(true);
  });

  it('a full all-in raise reopens the betting', () => {
    const t = table([1000, 1000, 300]);
    const h = t.startHand();
    t.act(0, 'raise', 100); t.act(1, 'call');
    t.act(2, 'allin'); // to 300: raise of 200
    expect(h.minRaise).toBe(200);
    expect(t.legal(0)!.canRaise).toBe(true);
    expect(t.legal(0)!.minRaiseTo).toBe(500);
  });

  it('the bettor cannot be asked to act again against only all-in players', () => {
    const t = table([1000, 50]);
    const h = t.startHand();
    t.act(0, 'raise', 200);
    t.act(1, 'allin'); // calls for less
    expect(h.toAct).toBe(-1);
    expect(t.isRunout()).toBe(true);
    toEnd(t);
    expect(h.street).toBe('done');
    expect(t.totalChips()).toBe(1050);
  });

  it('cannot raise when everyone else is all-in; call is capped at their bet', () => {
    const t = table([1000, 1000, 50]);
    const h = t.startHand(); // btn 0, sb 1, bb 2
    t.act(0, 'fold');
    t.act(1, 'raise', 500);
    t.act(2, 'allin');
    expect(h.toAct).toBe(-1); // seat 1 already covers the all-in
    toEnd(t);
    expect(h.street).toBe('done');
    expect(t.totalChips()).toBe(2050);
  });

  it('rejects acting out of turn, checking facing a bet, and overbetting', () => {
    const t = table([1000, 1000, 1000]);
    t.startHand();
    expect(() => t.act(1, 'call')).toThrow(/not your turn/);
    expect(() => t.act(0, 'check')).toThrow(/cannot check/);
    expect(() => t.act(0, 'raise', 5000)).toThrow(/not enough chips/);
  });
});

describe('showdown and payouts', () => {
  it('uncontested: last player standing takes the pot without showing', () => {
    const t = table([1000, 1000, 1000]);
    const h = t.startHand();
    t.act(0, 'raise', 60); t.act(1, 'fold'); t.act(2, 'fold');
    expect(h.result!.uncontested).toBe(true);
    expect(h.result!.shown).toEqual({});
    expect(t.s.seats[0]!.stack).toBe(1000 + 10 + 20);
  });

  it('best hand wins at showdown and best five cards are reported', () => {
    const t = table([1000, 1000]);
    // deal order: seat 1 (left of button 0) first
    const deck = rigged(['Ah Kh', 'Qc Qd'], 'Qh 7h 2h 9s 3c');
    const h = t.startHand(Date.now(), deck);
    expect(h.seats[1].hole.length).toBe(2);
    passive(t);
    expect(h.result!.names[1]).toBe('Flush, ace high');
    expect(h.result!.pots[0].winners).toEqual([1]);
    expect(h.result!.best[1]).toContain(parseCard('Ah'));
    expect(t.s.seats[1]!.stack).toBe(1020);
  });

  it('board plays: pot is split evenly', () => {
    const t = table([1000, 1000, 1000]);
    const deck = rigged(['2c 3d', '2d 3c', '4s 5s'], 'Ah Kh Qh Jh Th');
    const h = t.startHand(Date.now(), deck); // btn 0, sb 1, bb 2; deal order 1, 2, 0
    t.act(0, 'call'); t.act(1, 'fold'); // pot: 10 + 20 + 20 = 50
    t.act(2, 'check');
    passive(t);
    // board plays: seats 0 and 2 split 50 evenly
    expect(h.result!.pots[0].winners.sort()).toEqual([0, 2]);
    expect(t.s.seats[0]!.stack).toBe(1005);
    expect(t.s.seats[2]!.stack).toBe(1005);
  });

  it('odd chip: 3-way split of an odd pot', () => {
    const t = table([1000, 1000, 1000, 1000], { levels: [{ sb: 5, bb: 10 }] });
    const deck = rigged(['2c 3d', '2d 3c', '2s 3s', '4c 4d'], 'Ah Kh Qh Jh Th');
    const h = t.startHand(Date.now(), deck); // btn 0, sb 1, bb 2, utg 3; deal order 1,2,3,0
    t.act(3, 'call'); t.act(0, 'call'); t.act(1, 'fold'); t.act(2, 'check'); // pot 35
    passive(t);
    const pot = h.result!.pots[0];
    expect(pot.amount).toBe(35);
    expect(pot.winners).toEqual([2, 3, 0]); // order left of the button
    expect(h.result!.payouts).toEqual({ 2: 12, 3: 12, 0: 11 });
  });

  it('side pots: main pot open to all three, side pot only to the two big stacks', () => {
    const t = table([100, 1000, 1000]);
    const h = t.startHand(); // btn 0 (100 chips), sb 1, bb 2
    t.act(0, 'allin'); // 100
    t.act(1, 'raise', 400);
    t.act(2, 'call');
    passive(t);
    const r = h.result!;
    expect(r.pots.map((p) => p.amount)).toEqual([300, 600]);
    expect(r.pots[0].eligible.sort()).toEqual([0, 1, 2]);
    expect(r.pots[1].eligible.sort()).toEqual([1, 2]);
    expect(Object.keys(r.shown)).toHaveLength(3);
    for (const p of r.pots) for (const w of p.winners) expect(p.eligible).toContain(w);
    expect(t.totalChips()).toBe(2100);
  });

  it('side pots resolve with the exact expected winners', () => {
    const t = table([100, 1000, 1000]);
    // deal order 1, 2, 0
    const deck = rigged(['Kc Kd', 'Qc Qd', 'Ac Ad'], '2s 5h 9c Jd 3h');
    const h = t.startHand(Date.now(), deck);
    t.act(0, 'allin'); t.act(1, 'raise', 400); t.act(2, 'call');
    passive(t);
    const r = h.result!;
    expect(r.pots[0].winners).toEqual([0]); // aces win the main pot
    expect(r.pots[1].winners).toEqual([1]); // kings beat queens for the side pot
    expect(t.s.seats[0]!.stack).toBe(300);
    expect(t.s.seats[1]!.stack).toBe(600 + 600);
    expect(t.s.seats[2]!.stack).toBe(600);
  });

  it('uncalled part of a bet is returned', () => {
    const t = table([1000, 300]);
    const h = t.startHand();
    t.act(0, 'raise', 800); t.act(1, 'allin');
    toEnd(t);
    const r = h.result!;
    const refund = r.pots.find((p) => p.eligible.length === 1)!;
    expect(refund.amount).toBe(500);
    expect(refund.eligible).toEqual([0]);
    expect(t.totalChips()).toBe(1300);
  });

  it('busted players sit out until they rebuy', () => {
    const t = table([1000, 100]);
    const deck = rigged(['2c 7d', 'Ac Ad'], 'As Ks 7h 7s 3d'); // deal order 1 then 0: seat1=2c7d seat0=AcAd
    t.startHand(Date.now(), deck);
    t.act(0, 'raise', 1000); t.act(1, 'call');
    toEnd(t);
    expect(t.s.seats[1]!.stack).toBe(0);
    expect(t.s.seats[1]!.sittingOut).toBe(true);
    expect(t.canStartHand()).toBe(false);
    t.rebuy(1);
    expect(t.s.seats[1]!.stack).toBe(1000);
    expect(t.s.seats[1]!.bought).toBe(1100);
    expect(t.canStartHand()).toBe(true);
  });
});

describe('standing and leaving', () => {
  it('standing up mid-hand folds and frees the seat when the hand ends', () => {
    const t = table([1000, 1000, 1000]);
    const h = t.startHand();
    t.stand(2); // big blind, not to act
    expect(h.seats[2].folded).toBe(true);
    expect(t.s.seats[2]).not.toBeNull();
    t.act(0, 'call'); t.act(1, 'fold');
    expect(h.street).toBe('done');
    expect(t.s.seats[2]).toBeNull();
  });
  it('standing up when it is your turn folds immediately', () => {
    const t = table([1000, 1000, 1000]);
    const h = t.startHand();
    t.stand(0);
    expect(h.seats[0].folded).toBe(true);
    expect(h.toAct).toBe(1);
  });
  it('heads-up: opponent standing up hands over the pot', () => {
    const t = table([1000, 1000]);
    const h = t.startHand();
    t.stand(1);
    expect(h.street).toBe('done');
    expect(t.s.seats[0]!.stack).toBe(1020);
    expect(t.s.seats[1]).toBeNull();
  });
});

describe('blind levels', () => {
  it('climb every N hands and hold at the last level', () => {
    const t = table([5000, 5000], { levels: [{ sb: 10, bb: 20 }, { sb: 20, bb: 40 }, { sb: 50, bb: 100 }], levelUp: { unit: 'hands', every: 2 } });
    const seen: number[] = [];
    for (let i = 0; i < 8; i++) {
      const h = t.startHand();
      seen.push(h.bb);
      t.act(h.toAct, 'fold');
    }
    expect(seen).toEqual([20, 20, 40, 40, 100, 100, 100, 100]);
  });
  it('climb every N minutes of table time', () => {
    const t = table([5000, 5000], { levels: [{ sb: 10, bb: 20 }, { sb: 20, bb: 40 }], levelUp: { unit: 'minutes', every: 10 } });
    const t0 = 1_000_000;
    let h = t.startHand(t0); t.act(h.toAct, 'fold');
    h = t.startHand(t0 + 9 * 60000); expect(h.bb).toBe(20); t.act(h.toAct, 'fold');
    h = t.startHand(t0 + 10 * 60000); expect(h.bb).toBe(40);
  });
});

describe('simulation', () => {
  it('2,000 random hands conserve chips and never deadlock', () => {
    const rng = seededRng(2024);
    const r = (n: number) => rng(n);
    const t = new Table(cfg({ maxSeats: 6, levels: [{ sb: 5, bb: 10 }, { sb: 25, bb: 50 }], levelUp: { unit: 'hands', every: 300 } }), rng);
    for (let i = 0; i < 6; i++) t.sit(i, { id: 'p' + i, name: 'P' + i, stack: 200 + r(1500) });
    let total = t.totalChips();
    let hands = 0, showdowns = 0, sidePots = 0;
    for (let i = 0; i < 2000; i++) {
      // rebuy busted players so the game keeps going; account for the new chips
      t.s.seats.forEach((p, s) => { if (p && p.stack === 0) { t.rebuy(s, 300); total += 300; } });
      if (r(20) === 0) t.setSittingOut(r(6), true);
      if (r(10) === 0) t.s.seats.forEach((p, s) => p && t.setSittingOut(s, false));
      if (!t.canStartHand()) continue;
      const h = t.startHand(i * 1000);
      hands++;
      for (let g = 0; g < 500 && h.street !== 'done'; g++) {
        expect(t.totalChips()).toBe(total);
        if (t.needsAdvance()) { t.advance(); continue; }
        const s = h.toAct;
        expect(s).toBeGreaterThanOrEqual(0);
        const L = t.legal(s)!;
        const roll = r(100);
        let a: ActionType = L.check ? 'check' : 'call';
        let to = 0;
        if (roll < 12 && !L.check) a = 'fold';
        else if (roll < 30 && L.canRaise) { a = 'raise'; to = L.minRaiseTo + r(Math.max(1, L.maxRaiseTo - L.minRaiseTo + 1)); }
        else if (roll < 34) a = 'allin';
        t.act(s, a, to);
      }
      expect(h.street).toBe('done');
      expect(t.totalChips()).toBe(total);
      if (!h.result!.uncontested) showdowns++;
      if (h.result!.pots.filter((p) => p.eligible.length > 1).length > 1) sidePots++;
      const paid = Object.values(h.result!.payouts).reduce((a, b) => a + b, 0);
      const committed = h.order.reduce((a, s) => a + h.seats[s].total, 0);
      expect(paid).toBe(committed);
      for (const p of t.s.seats) if (p) expect(p.stack).toBeGreaterThanOrEqual(0);
    }
    expect(hands).toBeGreaterThan(1500);
    expect(showdowns).toBeGreaterThan(100);
    expect(sidePots).toBeGreaterThan(10);
  });

  it('state survives a JSON round-trip mid-hand', () => {
    const t = table([1000, 1000, 1000]);
    t.startHand(); t.act(0, 'call');
    const copy = new Table(JSON.parse(JSON.stringify(t.s)), seededRng(5));
    copy.act(1, 'call'); copy.act(2, 'check'); copy.advance();
    expect(copy.hand!.street).toBe('flop');
    expect(copy.hand!.board).toHaveLength(3);
  });
});
