// One table session from this browser's point of view: either we are the dealer (HostGame runs here) or a guest
// connected to the dealer. Both look the same to the UI. Also checks the dealer's per-card commitments.
import { Card, cardStr } from '../engine/cards';
import { sha256, randomHex } from '../lib/sha256';
import { GuestLink, Msg } from '../net/link';
import { HostGame, loadSaved, pidOf } from './host';
import type { ChatLine, HandSummary, Intent, Settings, View } from './types';

export type NetState = 'connecting' | 'online' | 'reconnecting' | 'notfound' | 'closed' | 'kicked' | 'replaced';
export type Change = 'view' | 'chat' | 'history' | 'net' | 'verify' | 'error';

export function myToken(): string {
  let t = '';
  try { t = localStorage.getItem('felt.token') || ''; } catch { /* ignore */ }
  if (!t) { t = randomHex(16); try { localStorage.setItem('felt.token', t); } catch { /* ignore */ } }
  return t;
}
export function myName(): string {
  try { return localStorage.getItem('felt.name') || ''; } catch { return ''; }
}
export function saveName(n: string) { try { localStorage.setItem('felt.name', n.slice(0, 16)); } catch { /* ignore */ } }

interface Commit { id: number; hashes: string[]; root: string; mine: boolean | null; board: boolean | null }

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
  private listeners = new Set<(c: Change) => void>();
  private wantSeat = false;

  constructor(readonly code: string, private token: string, private name: string) {
    this.me = pidOf(token);
  }

  on(fn: (c: Change) => void) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  private emit(c: Change) { for (const f of this.listeners) { try { f(c); } catch (e) { console.error(e); } } }

  /** Become the dealer: fresh table with `settings`, or resume a saved one. */
  async startHost(settings: Settings | null) {
    const saved = loadSaved(this.code);
    const h = new HostGame(this.code, settings || saved!.settings, this.token, this.name, saved);
    this.host = h;
    h.onView = (v) => { this.view = v; this.skew = 0; this.emit('view'); };
    h.onChat = (l) => this.addChat(l);
    h.onHistory = (list) => { this.history = list; this.emit('history'); };
    h.onCommit = (m) => this.onCommit(m);
    h.onReveal = (m) => this.onReveal(m);
    h.onError = (t) => this.error(t);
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
    g.onOpen = () => g.send({ t: 'hello', token: this.token, name: this.name } as Intent);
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
        this.emit('view');
        if (first && this.wantSeat && this.view.mySeat < 0) { this.wantSeat = false; this.send({ t: 'sit' }); }
        break;
      }
      case 'chat': this.addChat(m.line); break;
      case 'history': this.history = m.list; this.emit('history'); break;
      case 'commit': this.onCommit(m); break;
      case 'reveal': this.onReveal(m); break;
      case 'error': this.error(m.text); break;
      case 'kicked': this.net = 'kicked'; this.guest?.close(); this.emit('net'); break;
      case 'replaced': this.net = 'replaced'; this.guest?.close(); this.emit('net'); break;
      case 'closed': this.net = 'closed'; this.guest?.close(); this.emit('net'); break;
    }
  }

  private error(t: string) { this.lastError = t; this.emit('error'); }

  private addChat(l: ChatLine) {
    if (this.chat.some((x) => x.id === l.id)) return;
    this.chat.push(l);
    if (this.chat.length > 200) this.chat.splice(0, this.chat.length - 200);
    this.emit('chat');
  }

  send(i: Intent) {
    if (i.t === 'name') { this.name = i.name; saveName(i.name); }
    if (this.host) this.host.intent(this.me, i);
    else this.guest?.send(i);
  }

  // ---------- deck commitments ----------
  private onCommit(m: Msg) {
    const hashes: string[] = m.hashes;
    if (!Array.isArray(hashes) || hashes.length !== 52) return;
    const root = sha256(hashes.join('')).slice(0, 16);
    let mine: boolean | null = null;
    if (Array.isArray(m.mine) && m.mine.length) mine = m.mine.every((o: { pos: number; card: Card; salt: string }) => open(hashes, o));
    this.commits.set(m.id, { id: m.id, hashes, root, mine, board: null });
    if (this.commits.size > 40) this.commits.delete(Math.min(...this.commits.keys()));
    this.emit('verify');
  }

  private onReveal(m: Msg) {
    const c = this.commits.get(m.id);
    if (!c) return;
    const n = (m.order as number[]).length;
    const boardPos = new Set([2 * n + 1, 2 * n + 2, 2 * n + 3, 2 * n + 5, 2 * n + 7]);
    const ok = (m.open as { pos: number; card: Card; salt: string }[]).every((o) => open(c.hashes, o));
    // the opened board cards must be the ones actually shown on the table
    const vh = this.view?.hand;
    const board = vh && vh.id === m.id ? vh.board : null;
    const boardOk = !board || board.every((card) => (m.open as { pos: number; card: Card }[]).some((o) => o.card === card && boardPos.has(o.pos)));
    c.board = ok && boardOk;
    const h = this.history.find((x) => x.id === m.id);
    if (h) h.verified = c.board;
    this.emit('verify');
  }

  verifiedFor(id: number): Commit | undefined { return this.commits.get(id); }

  close() {
    if (this.host) this.host.close();
    this.guest?.close();
    this.net = 'closed';
  }
}

function open(hashes: string[], o: { pos: number; card: Card; salt: string }) {
  return typeof o.pos === 'number' && hashes[o.pos] === sha256(cardStr(o.card) + o.salt).slice(0, 16);
}
