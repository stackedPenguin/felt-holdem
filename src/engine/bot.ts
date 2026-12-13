// A simple, readable bot: estimates equity against the live opponents, compares it with pot odds, and mixes in
// a little aggression and bluffing so it is not trivially exploitable at a casual table.
import { ActionType, Table } from './table';
import { equity } from './odds';

export interface BotMove { type: ActionType; to?: number }

export function botMove(t: Table, seat: number, rand: () => number = Math.random): BotMove {
  const h = t.hand!;
  const L = t.legal(seat);
  if (!L) return { type: 'fold' };
  const hs = h.seats[seat];
  const opponents = h.order.filter((s) => s !== seat && !h.seats[s].folded).length;
  const eq = equity(hs.hole, h.board, opponents, h.board.length ? 300 : 200);
  const pot = h.order.reduce((a, s) => a + h.seats[s].total, 0);
  const odds = L.call / (pot + L.call || 1);
  const mood = rand();
  const raiseTo = (frac: number) => {
    const target = h.currentBet + Math.max(h.minRaise, Math.round((pot + L.call) * frac));
    const to = Math.min(L.maxRaiseTo, Math.max(L.minRaiseTo, roundTo(target, h.bb / 2 || 1)));
    return to;
  };
  // equity needed to be "strong" shrinks with more opponents
  const strong = 0.5 + 0.35 / Math.max(1, opponents);
  if (L.canRaise && (eq > strong + 0.1 || (eq > strong && mood < 0.5))) {
    const to = raiseTo(eq > 0.8 ? 1 : 0.6 + mood * 0.3);
    if (eq > 0.85 && mood < 0.25) return { type: 'allin' };
    return { type: 'raise', to };
  }
  if (L.check) {
    if (L.canRaise && mood < 0.08 + (h.board.length ? 0.06 : 0)) return { type: 'raise', to: raiseTo(0.5) }; // bluff / probe
    return { type: 'check' };
  }
  if (eq >= odds + 0.04 || (L.call <= h.bb && eq > odds * 0.8) || (mood < 0.05 && L.call < pot / 3)) return { type: 'call' };
  return { type: 'fold' };
}

const roundTo = (x: number, step: number) => Math.round(x / step) * step;
