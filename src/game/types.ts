// Wire types shared by the host (the table's dealer) and every client view.
import type { Card } from '../engine/cards';
import type { LegalActions, LevelUp, BlindLevel, Street } from '../engine/table';

export interface Settings {
  name: string;
  maxSeats: number;
  buyIn: number;
  levels: BlindLevel[];
  levelUp: LevelUp | null;
  /** Seconds per decision; 0 = no clock. */
  turnSecs: number;
  allowRebuy: boolean;
  listed: boolean;
}

export interface SeatView {
  pid: string;
  name: string;
  stack: number;
  bot: boolean;
  away: boolean;
  sittingOut: boolean;
  busted: boolean;
  inHand: boolean;
  folded: boolean;
  allIn: boolean;
  bet: number;
  last: string;
  /** Face-up cards: your own, or shown at showdown / voluntarily after the hand. */
  cards: Card[] | null;
  /** The table can see this seat's cards. */
  shown: boolean;
  hasCards: boolean;
  isHost: boolean;
  /** Avatar character (themes with characters). */
  char?: string;
}

export interface ResultView {
  uncontested: boolean;
  pots: { amount: number; winners: number[]; hand: string; eligible: number }[];
  payouts: Record<number, number>;
  best: Record<number, Card[]>;
  names: Record<number, string>;
}

export interface HandView {
  id: number;
  street: Street;
  board: Card[];
  /** Chips already in the middle (not counting this street's bets). */
  pot: number;
  button: number;
  sbSeat: number;
  bbSeat: number;
  toAct: number;
  currentBet: number;
  /** Epoch ms when the actor's clock runs out (host clock adjusted to yours); 0 = no clock. */
  deadline: number;
  turnMs: number;
  result: ResultView | null;
  /** SHA-256 of the deck order + salt, published when the hand is dealt. */
  commit: string;
  runout: boolean;
}

export interface View {
  code: string;
  me: string;
  mySeat: number;
  isHost: boolean;
  hostName: string;
  settings: Settings;
  seats: (SeatView | null)[];
  hand: HandView | null;
  legal: LegalActions | null;
  level: { idx: number; sb: number; bb: number; next: BlindLevel | null; nextIn: string };
  status: 'waiting' | 'playing' | 'paused';
  watchers: number;
  /** Host clock at send time; clients use it to translate `deadline` to their own clock. */
  now: number;
}

export interface ChatLine { id: number; kind: 'chat' | 'log' | 'system'; name: string; text: string; ts: number; seat?: number }

export interface HandSummary {
  id: number;
  board: Card[];
  blinds: string;
  players: { name: string; seat: number; cards: Card[] | null; net: number; hand: string }[];
  lines: string[];
  commit: string;
  verified?: boolean;
}

/** Client -> host intents. */
export type Intent =
  | { t: 'hello'; token: string; name: string; watch?: boolean; char?: string }
  | { t: 'char'; char: string }
  | { t: 'show'; hand: number }
  | { t: 'sit'; seat?: number }
  | { t: 'stand' }
  | { t: 'act'; type: 'fold' | 'check' | 'call' | 'raise' | 'allin'; to?: number; hand: number }
  | { t: 'sitout'; out: boolean }
  | { t: 'rebuy' }
  | { t: 'chat'; text: string }
  | { t: 'name'; name: string }
  | { t: 'history' }
  | { t: 'emote'; e: string; target?: number; coin?: 'btc' | 'doge' }
  | { t: 'pong' };
