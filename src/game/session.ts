// One table session from this browser's point of view: either we are the dealer (HostGame runs here) or a guest
// connected to the dealer. Both look the same to the UI. Also checks the dealer's per-card commitments.
import type { Card } from '../engine/cards';
import { Opening, dealOrder, sealRoot, verifyMine, verifyReveal } from './verify';
import { sha256, randomHex } from '../lib/sha256';
import { GuestLink, Msg } from '../net/link';
import type { EmoteMsg } from './emotes';
import { HostGame, loadSaved, pidOf } from './host';
import type { ChatLine, HandSummary, Intent, Settings, View } from './types';

export type NetState = 'connecting' | 'online' | 'reconnecting' | 'notfound' | 'closed' | 'kicked' | 'replaced';
export type Change = 'view' | 'chat' | 'history' | 'net' | 'verify' | 'error' | 'emote';

export function myToken(): string {
  let t = '';
  try { t = localStorage.getItem('felt.token') || ''; } catch { /* ignore */ }
  if (!t) { t = randomHex(16); try { localStorage.setItem('felt.token', t); } catch { /* ignore */ } }
  return t;
}
export function myName(): string {
  try { return localStorage.getItem('felt.name') || ''; } catch { return ''; }
}
/** Per-table credential: the long-lived browser token never leaves this device, so one dealer can't replay it elsewhere. */
export const tableToken = (token: string, code: string) => sha256('felt-table:' + token + ':' + code);
export function saveName(n: string) { try { localStorage.setItem('felt.name', n.slice(0, 16)); } catch { /* ignore */ } }

interface Commit {
  id: number; hashes: string[]; root: string; mine: boolean | null; board: boolean | null;
  /** Raw openings for my cards, checked once the hand's first view arrives. */
  mineOpen: Opening[] | undefined;
}

export class Session {
  view: View | null = null;
  chat: ChatLine[] = [];
  history: HandSummary[] = [];
  net: NetState = 'connecting';
  host: HostGame | null = null;
  guest: GuestLink | null = null;
  readonly me: string;
  /** Host clock minus local clock. */
  skew = 0;
  commits = new Map<number, Commit>();
  lastError = '';
  /** Most recent table action (cosmetic), for the 'emote' change. */
  lastEmote: EmoteMsg | null = null;
  private listeners = new Set<(c: Change) => void>();
  private wantSeat = false;

  /** Deal order per hand, derived locally from the first view of that hand. */
  private orders = new Map<number, { order: number[]; mySeat: number; myCards: Card[] | null }>();
  private token: string;

  constructor(readonly code: string, deviceToken: string, private name: string, private char?: string) {
    this.token = tableToken(deviceToken, code);
    this.me = pidOf(this.token);
  }

  on(fn: (c: Change) => void) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  private emit(c: Change) { for (const f of this.listeners) { try { f(c); } catch (e) { console.error(e); } } }

  /** Become the dealer: fresh table with `settings`, or resume a saved one. */
  async startHost(settings: Settings | null) {
    const saved = loadSaved(this.code);
    const h = new HostGame(this.code, settings || saved!.settings, this.token, this.name, saved, this.char);
    this.host = h;
    h.onView = (v) => { this.view = v; this.skew = 0; this.noteView(v); this.emit('view'); };
    h.onChat = (l) => this.addChat(l);
    h.onHistory = (list) => { this.history = list; this.emit('history'); };
    h.onCommit = (m) => this.onCommit(m);
    h.onReveal = (m) => this.onReveal(m);
    h.onError = (t) => this.error(t);
    h.onEmote = (m) => this.gotEmote(m);
    this.chat = [...h.chat];
    h.link.onStatus = (s) => {
      this.net = s === 'online' ? 'online' : s === 'connecting' ? (this.net === 'online' ? 'reconnecting' : 'connecting') : 'closed';
      if (s === 'taken') this.lastError = 'Another browser is already dealing this table.';
      this.emit('net');
    };
    await h.start();
  }

  /** Join someone else's table. */
  async startGuest(sit: boolean) {
    this.wantSeat = sit;
    const g = new GuestLink(this.code);
    this.guest = g;
    g.onState = () => { this.net = g.state; this.emit('net'); };
    g.onOpen = () => g.send({ t: 'hello', token: this.token, name: this.name, char: this.char } as Intent);
    g.onMsg = (m) => this.onGuestMsg(m);
    await g.start();
  }

  private onGuestMsg(m: Msg) {
    switch (m.t) {
      case 'ping': this.guest!.send({ t: 'pong' }); break;
      case 'welcome':
        this.chat = m.chat || [];
        this.emit('chat');
        break;
      case 'view': {
        const first = !this.view;
        this.view = m.v as View;
        this.skew = this.view.now - Date.now();
        this.noteView(this.view);
        this.emit('view');
        if (first && this.wantSeat && this.view.mySeat < 0) { this.wantSeat = false; this.send({ t: 'sit' }); }
        break;
      }
      case 'chat': this.addChat(m.line); break;
      case 'history': this.history = m.list; this.emit('history'); break;
      case 'commit': this.onCommit(m); break;
      case 'reveal': this.onReveal(m); break;
      case 'showopen': this.onReveal(m); break;
      case 'error': this.error(m.text); break;
      case 'emote': this.gotEmote(m as EmoteMsg); break;
      case 'kicked': this.net = 'kicked'; this.guest?.close(); this.emit('net'); break;
      case 'replaced': this.net = 'replaced'; this.guest?.close(); this.emit('net'); break;
      case 'closed': this.net = 'closed'; this.guest?.close(); this.emit('net'); break;
    }
  }

  private gotEmote(m: EmoteMsg) { this.lastEmote = m; this.emit('emote'); }

  private error(t: string) { this.lastError = t; this.emit('error'); }

  private addChat(l: ChatLine) {
    if (this.chat.some((x) => x.id === l.id)) return;
    this.chat.push(l);
    if (this.chat.length > 200) this.chat.splice(0, this.chat.length - 200);
    this.emit('chat');
  }

  send(i: Intent) {
    if (i.t === 'name') { this.name = i.name; saveName(i.name); }
    if (i.t === 'char') this.char = i.char;
    if (this.host) this.host.intent(this.me, i);
    else this.guest?.send(i);
  }

  // ---------- deck commitments ----------
  private noteView(v: View) {
    const hand = v.hand;
    if (!hand || this.orders.has(hand.id) || hand.street === 'done') return;
    const inHand = v.seats.map((x, i) => (x?.inHand ? i : -1)).filter((i) => i >= 0);
    this.orders.set(hand.id, { order: dealOrder(inHand, hand.button, v.settings.maxSeats), mySeat: v.mySeat, myCards: v.mySeat >= 0 ? v.seats[v.mySeat]?.cards || null : null });
    if (this.orders.size > 40) this.orders.delete(Math.min(...this.orders.keys()));
    this.checkMine(hand.id);
  }

  private checkMine(id: number) {
    const c = this.commits.get(id), o = this.orders.get(id);
    if (!c || !o || c.mine !== null) return;
    const dealt = o.mySeat >= 0 && o.order.includes(o.mySeat);
    if (!dealt) {
      // holding cards while not in the derived deal order is itself a mismatch
      if (o.mySeat >= 0 && o.myCards) { c.mine = false; this.emit('verify'); }
      return;
    }
    c.mine = !!o.myCards && verifyMine(c.hashes, o.order, o.mySeat, o.myCards, c.mineOpen);
    this.emit('verify');
  }

  private onCommit(m: Msg) {
    const hashes: string[] = m.hashes;
    if (!Array.isArray(hashes) || typeof m.id !== 'number') return;
    const prev = this.commits.get(m.id);
    if (prev) {
      // the first seal for a hand is final; a different one later is flagged
      if (prev.root !== sealRoot(hashes)) { prev.mine = false; prev.board = false; this.emit('verify'); }
      return;
    }
    // a seal that only arrives after the hand was already on screen proves nothing: ignore it
    if (this.orders.has(m.id)) return;
    this.commits.set(m.id, { id: m.id, hashes, root: sealRoot(hashes), mine: null, board: null, mineOpen: Array.isArray(m.mine) ? m.mine : undefined });
    if (this.commits.size > 40) this.commits.delete(Math.min(...this.commits.keys()));
    this.checkMine(m.id);
    this.emit('verify');
  }

  private onReveal(m: Msg) {
    if (m.t === 'showopen') { this.onShowOpen(m); return; }
    const c = this.commits.get(m.id), o = this.orders.get(m.id);
    if (!c) return;
    const vh = this.view?.hand;
    if (!o || !vh || vh.id !== m.id || !vh.result) { c.board = false; this.emit('verify'); return; }
    const shown: Record<number, Card[] | null> = {};
    // shown hands come from what is on screen, not from the dealer's result summary
    const v = this.view!;
    v.seats.forEach((x, i) => {
      if (!x?.cards) return;
      if (i !== v.mySeat) shown[i] = x.cards;
      else if (x.inHand && !x.folded && !vh.result!.uncontested) shown[i] = x.cards;
    });
    c.board = verifyReveal(c.hashes, o.order, vh.board, shown, m.open);
    const h = this.history.find((x) => x.id === m.id);
    if (h) h.verified = c.board;
    this.emit('verify');
  }

  /** Cards a player chose to show after the hand: must open exactly that seat's committed positions. */
  private onShowOpen(m: Msg) {
    const c = this.commits.get(m.id), o = this.orders.get(m.id), v = this.view;
    if (!c || !o || !v?.hand || v.hand.id !== m.id) return;
    const cards = v.seats[m.seat]?.cards || null;
    const ok = verifyReveal(c.hashes, o.order, [], { [m.seat]: cards }, m.open);
    if (!ok) { c.board = false; this.emit('verify'); }
  }

  verifiedFor(id: number): Commit | undefined { return this.commits.get(id); }

  close() {
    if (this.host) this.host.close();
    this.guest?.close();
    this.net = 'closed';
  }
}
