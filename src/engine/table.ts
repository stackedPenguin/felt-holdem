// No-limit Texas Hold'em table state machine. Pure: no I/O, no timers. All state lives in one JSON-able
// object (TableState) so the host can persist and restore a table across a page reload.
import { Card, Rng, cryptoRng, shuffledDeck } from './cards';
import { evaluate } from './evaluator';
import { buildPots, Pot } from './pots';

export type Street = 'preflop' | 'flop' | 'turn' | 'river' | 'showdown' | 'done';
export type ActionType = 'fold' | 'check' | 'call' | 'raise' | 'allin';

export interface BlindLevel { sb: number; bb: number }
export interface LevelUp { unit: 'hands' | 'minutes'; every: number }

export interface TableConfig {
  maxSeats: number;
  buyIn: number;
  levels: BlindLevel[];
  levelUp: LevelUp | null;
}

export interface SeatPlayer {
  id: string;
  name: string;
  stack: number;
  sittingOut: boolean;
  bot: boolean;
  /** Stand up once the current hand finishes. */
  leaving: boolean;
  /** Total chips bought (initial buy-in plus rebuys), for the session ledger. */
  bought: number;
}

export interface HandSeat {
  seat: number;
  hole: Card[];
  /** Chips put in on the current street. */
  bet: number;
  /** Chips put in this hand. */
  total: number;
  folded: boolean;
  allIn: boolean;
  needsAction: boolean;
  /** Has acted since the last full raise: a later short all-in does not reopen raising for them. */
  acted: boolean;
  last: string;
}

export interface PotResult {
  amount: number;
  eligible: number[];
  winners: number[];
  /** Name of the winning hand ('' when uncontested or a returned bet). */
  hand: string;
}

export interface HandResult {
  uncontested: boolean;
  pots: PotResult[];
  payouts: Record<number, number>;
  /** Hole cards shown down at showdown. */
  shown: Record<number, Card[]>;
  /** Best five cards for each showdown hand. */
  best: Record<number, Card[]>;
  names: Record<number, string>;
}

export interface HandState {
  id: number;
  deck: Card[];
  deckPos: number;
  board: Card[];
  street: Street;
  button: number;
  sbSeat: number;
  bbSeat: number;
  sb: number;
  bb: number;
  /** Players dealt in, in deal order (first seat left of the button). */
  order: number[];
  seats: Record<number, HandSeat>;
  toAct: number;
  currentBet: number;
  minRaise: number;
  lastFullRaiseTo: number;
  /** Betting is closed and the next street (or showdown) is waiting on advance(). */
  pendingAdvance: boolean;
  result: HandResult | null;
}

export interface TableState {
  config: TableConfig;
  seats: (SeatPlayer | null)[];
  button: number;
  handsPlayed: number;
  startedAt: number;
  level: number;
  hand: HandState | null;
}

export interface LegalActions {
  fold: boolean;
  check: boolean;
  /** Chips needed to call (capped at the stack); 0 when checking is possible. */
  call: number;
  canRaise: boolean;
  minRaiseTo: number;
  maxRaiseTo: number;
}

export type TableEvent =
  | { t: 'hand'; id: number; button: number; sb: number; bb: number; level: number; levelUp: boolean }
  | { t: 'blind'; seat: number; amount: number; kind: 'sb' | 'bb' }
  | { t: 'act'; seat: number; action: ActionType; amount: number; to: number; allIn: boolean }
  | { t: 'street'; street: Street; board: Card[] }
  | { t: 'result'; result: HandResult };

export class IllegalAction extends Error {}

export class Table {
  s: TableState;
  rng: Rng;
  private events: TableEvent[] = [];
  /** Players removed at the end of a hand (they had asked to stand), with the chips they left with. */
  private left: { id: string; stack: number }[] = [];

  constructor(config: TableConfig | TableState, rng: Rng = cryptoRng) {
    this.rng = rng;
    if ('config' in config) this.s = config;
    else {
      if (config.maxSeats < 2 || config.maxSeats > 9) throw new Error('2-9 seats');
      if (!config.levels.length) throw new Error('need a blind level');
      this.s = { config, seats: Array(config.maxSeats).fill(null), button: -1, handsPlayed: 0, startedAt: 0, level: 0, hand: null };
    }
  }

  get hand() { return this.s.hand; }
  get config() { return this.s.config; }
  drainEvents(): TableEvent[] { const e = this.events; this.events = []; return e; }
  drainLeft() { const l = this.left; this.left = []; return l; }

  // ---------- seating ----------
  sit(seat: number, p: { id: string; name: string; bot?: boolean; stack?: number }) {
    if (seat < 0 || seat >= this.s.seats.length) throw new IllegalAction('no such seat');
    if (this.s.seats[seat]) throw new IllegalAction('seat taken');
    if (this.s.seats.some((x) => x?.id === p.id)) throw new IllegalAction('already seated');
    const stack = p.stack ?? this.s.config.buyIn;
    this.s.seats[seat] = { id: p.id, name: p.name, stack, sittingOut: false, bot: !!p.bot, leaving: false, bought: stack };
  }
  seatOf(id: string) { return this.s.seats.findIndex((x) => x?.id === id); }
  freeSeat(): number { return this.s.seats.findIndex((x) => !x); }

  /** Stand up: immediately if not in a live hand; otherwise folds now (unless all-in) and leaves when the hand ends. */
  stand(seat: number) {
    const p = this.s.seats[seat];
    if (!p) return;
    const h = this.s.hand;
    const hs = h && h.street !== 'done' ? h.seats[seat] : undefined;
    if (!hs) { this.s.seats[seat] = null; return; }
    p.leaving = true;
    if (hs.folded || hs.allIn) return;
    if (h!.toAct === seat && !h!.pendingAdvance) { this.act(seat, 'fold'); return; }
    hs.folded = true; hs.needsAction = false; hs.last = 'Fold';
    this.events.push({ t: 'act', seat, action: 'fold', amount: 0, to: hs.bet, allIn: false });
    // someone else is still to act: the turn does not move, unless the fold ended the hand
    if (h!.order.filter((s) => !h!.seats[s].folded).length === 1) this.settle();
  }
  setSittingOut(seat: number, out: boolean) {
    const p = this.s.seats[seat];
    if (p) p.sittingOut = out;
  }
  rebuy(seat: number, amount = this.s.config.buyIn) {
    const p = this.s.seats[seat];
    if (!p) throw new IllegalAction('empty seat');
    if (this.inLiveHand(seat)) throw new IllegalAction('wait for the hand to end');
    p.stack += amount; p.bought += amount; p.sittingOut = false;
  }
  /** Host chip override (not during a hand the player is in). */
  setStack(seat: number, stack: number) {
    const p = this.s.seats[seat];
    if (!p) throw new IllegalAction('empty seat');
    if (this.inLiveHand(seat)) throw new IllegalAction('wait for the hand to end');
    p.bought += stack - p.stack; p.stack = Math.max(0, Math.floor(stack));
  }
  inLiveHand(seat: number) {
    const h = this.s.hand;
    return !!(h && h.street !== 'done' && h.seats[seat]);
  }
  eligibleSeats(): number[] {
    return this.s.seats.map((p, i) => (p && !p.sittingOut && !p.leaving && p.stack > 0 ? i : -1)).filter((i) => i >= 0);
  }
  canStartHand() { return (!this.s.hand || this.s.hand.street === 'done') && this.eligibleSeats().length >= 2; }

  blinds(): BlindLevel { return this.s.config.levels[this.s.level]; }

  /** Level the next hand should play at. */
  levelFor(now: number): number {
    const { levels, levelUp } = this.s.config;
    if (!levelUp || levelUp.every <= 0) return this.s.level;
    const steps = levelUp.unit === 'hands'
      ? Math.floor(this.s.handsPlayed / levelUp.every)
      : this.s.startedAt ? Math.floor((now - this.s.startedAt) / (levelUp.every * 60000)) : 0;
    return Math.min(levels.length - 1, Math.max(this.s.level, steps));
  }

  private nextFrom(seat: number, pool: number[]): number {
    const n = this.s.seats.length;
    for (let k = 1; k <= n; k++) {
      const s = (seat + k + n) % n;
      if (pool.includes(s)) return s;
    }
    return -1;
  }

  // ---------- hand flow ----------
  /** `presetDeck` is for tests and replays: the full 52-card order to deal from. */
  startHand(now = Date.now(), presetDeck?: Card[]): HandState {
    if (!this.canStartHand()) throw new IllegalAction('need two players with chips');
    if (!this.s.startedAt) this.s.startedAt = now;
    const lvl = this.levelFor(now);
    const levelUp = lvl !== this.s.level;
    this.s.level = lvl;
    const { sb, bb } = this.blinds();
    const live = this.eligibleSeats();
    const button = this.nextFrom(this.s.button < 0 ? this.s.seats.length - 1 : this.s.button, live);
    this.s.button = button;
    const headsUp = live.length === 2;
    const sbSeat = headsUp ? button : this.nextFrom(button, live);
    const bbSeat = this.nextFrom(sbSeat, live);
    const order: number[] = [];
    for (let s = this.nextFrom(button, live); order.length < live.length; s = this.nextFrom(s, live)) order.push(s);

    const deck = presetDeck ? [...presetDeck] : shuffledDeck(this.rng);
    const seats: Record<number, HandSeat> = {};
    for (const s of order) seats[s] = { seat: s, hole: [], bet: 0, total: 0, folded: false, allIn: false, needsAction: true, acted: false, last: '' };
    // deal two rounds, one card at a time, starting left of the button
    let pos = 0;
    for (let r = 0; r < 2; r++) for (const s of order) seats[s].hole.push(deck[pos++]);

    const h: HandState = {
      id: this.s.handsPlayed + 1, deck, deckPos: pos, board: [], street: 'preflop', button, sbSeat, bbSeat, sb, bb, order, seats,
      toAct: -1, currentBet: bb, minRaise: bb, lastFullRaiseTo: bb, pendingAdvance: false, result: null,
    };
    this.s.hand = h;
    this.events.push({ t: 'hand', id: h.id, button, sb, bb, level: lvl, levelUp });
    this.post(sbSeat, sb, 'sb');
    this.post(bbSeat, bb, 'bb');
    // heads-up: the button (small blind) acts first preflop; otherwise left of the big blind
    h.toAct = this.findActor(bbSeat);
    if (h.toAct < 0) this.closeRound();
    return h;
  }

  private post(seat: number, amount: number, kind: 'sb' | 'bb') {
    const p = this.s.seats[seat]!;
    const hs = this.s.hand!.seats[seat];
    const a = Math.min(amount, p.stack);
    p.stack -= a; hs.bet += a; hs.total += a;
    if (p.stack === 0) { hs.allIn = true; hs.needsAction = false; }
    hs.last = kind === 'sb' ? 'Small blind' : 'Big blind';
    this.events.push({ t: 'blind', seat, amount: a, kind });
  }

  /** Next seat after `from` that still owes an action this street, or -1 when the round is closed. */
  private findActor(from: number): number {
    const h = this.s.hand!;
    const live = h.order.filter((s) => !h.seats[s].folded);
    if (live.length <= 1) return -1;
    const canAct = live.filter((s) => !h.seats[s].allIn);
    if (canAct.length === 0) return -1;
    if (canAct.length === 1) {
      // nobody left to bet against: only act if facing a bet
      const hs = h.seats[canAct[0]];
      return hs.bet < this.facing(canAct[0]) ? canAct[0] : -1;
    }
    const n = this.s.seats.length;
    for (let k = 1; k <= n; k++) {
      const s = (from + k) % n;
      const hs = h.seats[s];
      if (hs && !hs.folded && !hs.allIn && hs.needsAction) return s;
    }
    return -1;
  }

  /** Bet level this seat must match. When everyone else is all-in it is capped at the largest bet among them. */
  private facing(seat: number): number {
    const h = this.s.hand!;
    const others = h.order.filter((s) => s !== seat && !h.seats[s].folded);
    if (others.some((s) => !h.seats[s].allIn)) return h.currentBet;
    return Math.min(h.currentBet, Math.max(0, ...others.map((s) => h.seats[s].bet)));
  }

  legal(seat: number): LegalActions | null {
    const h = this.s.hand;
    if (!h || h.toAct !== seat || h.pendingAdvance) return null;
    const hs = h.seats[seat];
    const p = this.s.seats[seat]!;
    const toCall = Math.max(0, Math.min(this.facing(seat) - hs.bet, p.stack));
    const others = h.order.filter((s) => s !== seat && !h.seats[s].folded && !h.seats[s].allIn);
    const maxRaiseTo = hs.bet + p.stack;
    const canRaise = !hs.acted && others.length > 0 && maxRaiseTo > h.currentBet;
    const minRaiseTo = Math.min(maxRaiseTo, h.currentBet + h.minRaise);
    return { fold: true, check: toCall === 0, call: toCall, canRaise, minRaiseTo, maxRaiseTo };
  }

  act(seat: number, type: ActionType, raiseTo = 0) {
    const h = this.s.hand;
    if (!h || h.street === 'done') throw new IllegalAction('no hand in progress');
    const L = this.legal(seat);
    if (!L) throw new IllegalAction('not your turn');
    const hs = h.seats[seat];
    const p = this.s.seats[seat]!;
    if (type === 'allin') {
      if (L.canRaise) { type = 'raise'; raiseTo = L.maxRaiseTo; }
      else type = L.call > 0 ? 'call' : 'check';
    }
    const put = (a: number) => {
      p.stack -= a; hs.bet += a; hs.total += a;
      if (p.stack === 0) hs.allIn = true;
    };
    switch (type) {
      case 'fold':
        hs.folded = true; hs.last = 'Fold';
        this.events.push({ t: 'act', seat, action: 'fold', amount: 0, to: hs.bet, allIn: false });
        break;
      case 'check':
        if (!L.check) throw new IllegalAction('cannot check facing a bet');
        hs.last = 'Check';
        this.events.push({ t: 'act', seat, action: 'check', amount: 0, to: hs.bet, allIn: false });
        break;
      case 'call': {
        if (L.call === 0) throw new IllegalAction('nothing to call');
        put(L.call);
        hs.last = hs.allIn ? 'All-in' : 'Call';
        this.events.push({ t: 'act', seat, action: 'call', amount: L.call, to: hs.bet, allIn: hs.allIn });
        break;
      }
      case 'raise': {
        raiseTo = Math.floor(raiseTo);
        if (!L.canRaise) throw new IllegalAction('raising is not open to you');
        if (raiseTo > L.maxRaiseTo) throw new IllegalAction('not enough chips');
        if (raiseTo < L.minRaiseTo) throw new IllegalAction(`minimum raise is to ${L.minRaiseTo}`);
        const prevBet = h.currentBet;
        const added = raiseTo - hs.bet;
        put(added);
        const full = raiseTo - prevBet >= h.minRaise || raiseTo - h.lastFullRaiseTo >= h.minRaise;
        h.currentBet = raiseTo;
        for (const s of h.order) {
          const o = h.seats[s];
          if (s === seat || o.folded || o.allIn) continue;
          o.needsAction = true;
          if (full) o.acted = false;
        }
        if (full) { h.minRaise = Math.max(h.minRaise, raiseTo - prevBet); h.lastFullRaiseTo = raiseTo; }
        hs.last = hs.allIn ? 'All-in' : prevBet === 0 ? 'Bet' : 'Raise';
        this.events.push({ t: 'act', seat, action: 'raise', amount: added, to: raiseTo, allIn: hs.allIn });
        break;
      }
      default:
        throw new IllegalAction('unknown action');
    }
    hs.needsAction = false;
    hs.acted = true;
    this.afterAction();
  }

  private afterAction() {
    const h = this.s.hand!;
    const live = h.order.filter((s) => !h.seats[s].folded);
    if (live.length === 1) { this.settle(); return; }
    const next = this.findActor(h.toAct >= 0 ? h.toAct : h.button);
    if (next >= 0) { h.toAct = next; return; }
    this.closeRound();
  }

  private closeRound() {
    const h = this.s.hand!;
    h.toAct = -1;
    const live = h.order.filter((s) => !h.seats[s].folded);
    if (live.length <= 1) { this.settle(); return; }
    h.pendingAdvance = true;
  }

  /** True when betting is closed and the host should call advance() (after a short dramatic pause). */
  needsAdvance() { return !!this.s.hand?.pendingAdvance; }

  /** Deal the next street, or go to showdown after the river. */
  advance() {
    const h = this.s.hand;
    if (!h || !h.pendingAdvance) return;
    h.pendingAdvance = false;
    for (const s of h.order) { h.seats[s].bet = 0; }
    if (h.street === 'river') { this.settle(); return; }
    const next: Street = h.street === 'preflop' ? 'flop' : h.street === 'flop' ? 'turn' : 'river';
    h.deckPos++; // burn
    const n = next === 'flop' ? 3 : 1;
    for (let i = 0; i < n; i++) h.board.push(h.deck[h.deckPos++]);
    h.street = next;
    h.currentBet = 0; h.minRaise = h.bb; h.lastFullRaiseTo = 0;
    for (const s of h.order) {
      const o = h.seats[s];
      if (!o.folded && !o.allIn) { o.needsAction = true; o.acted = false; o.last = ''; }
    }
    this.events.push({ t: 'street', street: next, board: [...h.board] });
    h.toAct = this.findActor(h.button);
    if (h.toAct < 0) this.closeRound();
  }

  /** Remaining streets are dealt without betting (everyone but at most one player is all-in). */
  isRunout() {
    const h = this.s.hand;
    if (!h || !h.pendingAdvance) return false;
    const live = h.order.filter((s) => !h.seats[s].folded);
    return live.filter((s) => !h.seats[s].allIn).length <= 1;
  }

  private settle() {
    const h = this.s.hand!;
    h.toAct = -1;
    h.pendingAdvance = false;
    const live = h.order.filter((s) => !h.seats[s].folded);
    const contribs = h.order.map((s) => ({ seat: s, amount: h.seats[s].total, folded: h.seats[s].folded }));
    const result: HandResult = { uncontested: live.length === 1, pots: [], payouts: {}, shown: {}, best: {}, names: {} };
    const pay = (s: number, a: number) => { result.payouts[s] = (result.payouts[s] || 0) + a; };
    if (live.length === 1) {
      const total = contribs.reduce((a, c) => a + c.amount, 0);
      result.pots.push({ amount: total, eligible: live, winners: live, hand: '' });
      pay(live[0], total);
    } else {
      const scores: Record<number, number> = {};
      for (const s of live) {
        const v = evaluate([...h.seats[s].hole, ...h.board]);
        scores[s] = v.score; result.best[s] = v.best; result.names[s] = v.name; result.shown[s] = h.seats[s].hole;
      }
      const pots: Pot[] = buildPots(contribs);
      for (const pot of pots) {
        const top = Math.max(...pot.eligible.map((s) => scores[s]));
        // odd chips go to the first winner left of the button
        const winners = h.order.filter((s) => pot.eligible.includes(s) && scores[s] === top);
        const share = Math.floor(pot.amount / winners.length);
        let odd = pot.amount - share * winners.length;
        for (const w of winners) { pay(w, share + (odd > 0 ? 1 : 0)); odd--; }
        result.pots.push({ amount: pot.amount, eligible: pot.eligible, winners, hand: pot.eligible.length > 1 ? result.names[winners[0]] : '' });
      }
    }
    for (const [s, a] of Object.entries(result.payouts)) this.s.seats[+s]!.stack += a;
    for (const s of h.order) h.seats[s].bet = 0;
    h.street = 'done';
    h.result = result;
    this.s.handsPlayed++;
    this.events.push({ t: 'result', result });
    // players who asked to leave stand up now; busted players sit out until they rebuy
    this.s.seats.forEach((p, i) => {
      if (!p) return;
      if (p.leaving) { this.left.push({ id: p.id, stack: p.stack }); this.s.seats[i] = null; }
      else if (p.stack === 0) p.sittingOut = true;
    });
  }

  /** Sum of every chip on the table: stacks plus chips committed to the current hand. Must never change in a hand. */
  totalChips(): number {
    let t = 0;
    for (const p of this.s.seats) if (p) t += p.stack;
    const h = this.s.hand;
    if (h && h.street !== 'done') for (const s of h.order) t += h.seats[s].total;
    return t;
  }
}
