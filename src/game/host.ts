// The dealer. Runs in the browser of whoever opened the table: owns the engine, the clocks, the bots and the
// deck commitments, and sends every connected player a view with only the cards they are allowed to see.
import { Card, cardStr } from '../engine/cards';
import { Table, TableEvent, IllegalAction } from '../engine/table';
import { botMove } from '../engine/bot';
import { sha256, randomHex } from '../lib/sha256';
import { commitCard, sealRoot } from './verify';
import { THEME, isAvatar, botAvatar } from '../theme';
import { HostLink, Msg } from '../net/link';
import { isEmote, emoteById, EMOTE_GAP_MS, type EmoteMsg } from './emotes';
import type { ChatLine, HandSummary, Intent, SeatView, Settings, View } from './types';

export const pidOf = (token: string) => sha256('felt-pid:' + token).slice(0, 16);
const SAVE_PREFIX = 'felt.host.';
const fmt = (n: number) => THEME.money(n);

interface Client { pid: string; name: string; cid: string | null; lastChat: number; seenAt: number; char?: string; lastEmote?: number }
interface HandSecrets { id: number; salts: string[]; hashes: string[] }

export interface Saved {
  v: 1;
  code: string;
  settings: Settings;
  table: Table['s'];
  names: Record<string, string>;
  bank: Record<string, number>;
  chat: ChatLine[];
  history: HandSummary[];
  started: boolean;
  paused: boolean;
  hostPid: string;
  savedAt: number;
  chars?: Record<string, string>;
}

export function loadSaved(code: string): Saved | null {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_PREFIX + code) || 'null') as Saved | null;
    if (s && s.v === 1 && Date.now() - s.savedAt < 12 * 3600e3) return s;
  } catch { /* ignore */ }
  return null;
}
export function forgetSaved(code: string) { try { localStorage.removeItem(SAVE_PREFIX + code); } catch { /* ignore */ } }

export class HostGame {
  readonly code: string;
  settings: Settings;
  table: Table;
  link: HostLink;
  hostPid: string;
  private clients = new Map<string, Client>();
  private cids = new Map<string, string>();
  private banned = new Set<string>();
  private bank: Record<string, number> = {};
  /** Avatar character per player id (bots included). */
  private chars: Record<string, string> = {};
  chat: ChatLine[] = [];
  history: HandSummary[] = [];
  started = false;
  paused = false;
  private chatSeq = 0;
  private secrets: HandSecrets | null = null;
  /** Secrets of the hand that just finished, for cards shown voluntarily afterwards. */
  private doneSecrets: HandSecrets | null = null;
  private volShown = new Set<number>();
  /** Who was dealt in at each seat of the current/last hand; seats can change hands between deals. */
  private handPids: Record<number, string> = {};
  private handLines: string[] = [];
  private timeouts: Record<string, number> = {};
  private turnKey = '';
  private deadline = 0;
  private turnMs = 0;
  private actT = 0;
  private botT = 0;
  private advT = 0;
  private nextT = 0;
  private pingT = 0;
  private saveT = 0;
  private seq = 0;
  /** Local listeners (the host's own screen). */
  onView: (v: View) => void = () => {};
  onChat: (l: ChatLine) => void = () => {};
  onHistory: (h: HandSummary[]) => void = () => {};
  onCommit: (m: Msg) => void = () => {};
  onReveal: (m: Msg) => void = () => {};
  onError: (text: string) => void = () => {};
  onEmote: (m: EmoteMsg) => void = () => {};
  private emoteSeq = 0;
  /** Names of everyone dealt into the current hand, by seat (players may leave before it is summarised). */
  private handNames: Record<number, string> = {};
  /** Sent right after the final view of a hand, so clients check it against the board they are looking at. */
  private pendingReveal: Msg | null = null;

  constructor(code: string, settings: Settings, hostToken: string, hostName: string, saved?: Saved | null, hostChar?: string) {
    this.code = code;
    this.hostPid = pidOf(hostToken);
    if (saved) {
      this.settings = saved.settings;
      this.table = new Table(saved.table);
      this.bank = saved.bank; this.chat = saved.chat; this.history = saved.history;
      this.started = saved.started; this.paused = saved.paused;
      this.chars = saved.chars || {};
      this.chatSeq = this.chat.reduce((m, l) => Math.max(m, l.id), 0);
      for (const [pid, name] of Object.entries(saved.names)) this.clients.set(pid, { pid, name, cid: null, lastChat: 0, seenAt: 0 });
      // a hand that was mid-flight when the page reloaded is voided: everyone gets their chips back
      const h = this.table.hand;
      if (h && h.street !== 'done') {
        for (const s of h.order) { const p = this.table.s.seats[s]; if (p) p.stack += h.seats[s].total; }
        this.table.s.hand = null;
        this.system('The dealer reconnected. The unfinished hand was called off and all bets returned.');
      }
    } else {
      this.settings = settings;
      this.table = new Table({ maxSeats: settings.maxSeats, buyIn: settings.buyIn, levels: settings.levels, levelUp: settings.levelUp });
    }
    this.clients.set(this.hostPid, { pid: this.hostPid, name: hostName, cid: 'local', lastChat: 0, seenAt: Date.now() });
    if (isAvatar(hostChar)) this.chars[this.hostPid] = hostChar;
    this.link = new HostLink(code);
    this.link.onOpen = () => {};
    this.link.onMsg = (cid, m) => this.onMsg(cid, m as Intent);
    this.link.onClose = (cid) => this.onDisconnect(cid);
  }

  async start() {
    await this.link.start();
    this.pingT = window.setInterval(() => { for (const c of this.clients.values()) if (c.cid && c.cid !== 'local') this.link.send(c.cid, { t: 'ping' }); }, 4000);
    if (!this.chat.length) this.system(`Table open. Share code ${this.code} or the link to invite friends.`);
    this.tick();
  }

  close() {
    for (const c of this.clients.values()) if (c.cid && c.cid !== 'local') this.link.send(c.cid, { t: 'closed' });
    clearInterval(this.pingT); [this.actT, this.botT, this.advT, this.nextT, this.saveT].forEach(clearTimeout);
    setTimeout(() => this.link.close(), 300);
    forgetSaved(this.code);
  }

  // ---------------- messages ----------------
  private onMsg(cid: string, m: Intent) {
    if (m.t === 'hello') { this.hello(cid, m.token, m.name, m.char); return; }
    const pid = this.cids.get(cid);
    if (!pid) return;
    if (m.t === 'pong') return;
    this.intent(pid, m);
  }

  private hello(cid: string, token: string, name: string, char?: string) {
    if (typeof token !== 'string' || token.length < 16 || token.length > 128) { this.link.drop(cid); return; }
    const pid = pidOf(token);
    if (this.banned.has(pid)) { this.link.send(cid, { t: 'kicked' }); setTimeout(() => this.link.drop(cid), 200); return; }
    if (pid === this.hostPid) { this.link.send(cid, { t: 'error', text: 'This browser is already the dealer for this table.' }); return; }
    const clean = cleanName(name);
    const prev = this.clients.get(pid);
    if (prev?.cid && prev.cid !== cid && prev.cid !== 'local') { this.link.send(prev.cid, { t: 'replaced' }); this.cids.delete(prev.cid); this.link.drop(prev.cid); }
    const c: Client = prev ? { ...prev, cid, name: clean, seenAt: Date.now() } : { pid, name: clean, cid, lastChat: 0, seenAt: Date.now() };
    this.clients.set(pid, c);
    this.cids.set(cid, pid);
    if (isAvatar(char)) this.chars[pid] = char;
    const seat = this.table.seatOf(pid);
    if (seat >= 0) this.table.s.seats[seat]!.name = clean;
    this.link.send(cid, { t: 'welcome', pid, chat: this.chat.slice(-60) });
    if (!prev || !prev.seenAt) this.system(`${clean} joined.`);
    if (this.secrets && seat >= 0) this.sendCommit(pid);
    this.tick();
  }

  private onDisconnect(cid: string) {
    const pid = this.cids.get(cid);
    this.cids.delete(cid);
    if (!pid) return;
    const c = this.clients.get(pid);
    if (c && c.cid === cid) c.cid = null;
    this.tick();
  }

  /** One intent from a player (remote, or the host's own screen). */
  intent(pid: string, m: Intent) {
    const c = this.clients.get(pid);
    if (!c) return;
    const seat = this.table.seatOf(pid);
    const fail = (text: string) => this.toPid(pid, { t: 'error', text });
    try {
      switch (m.t) {
        case 'sit': {
          if (seat >= 0) return;
          const want = typeof m.seat === 'number' ? m.seat : this.table.freeSeat();
          if (want < 0 || want >= this.settings.maxSeats || this.table.s.seats[want]) return fail('That seat is taken.');
          const banked = this.bank[pid];
          if (banked === 0 && !this.settings.allowRebuy) return fail('You are out of chips and rebuys are off at this table.');
          this.table.sit(want, { id: pid, name: c.name, stack: banked || this.settings.buyIn });
          if (!banked) this.table.s.seats[want]!.bought = this.settings.buyIn;
          delete this.bank[pid];
          this.system(`${c.name} sat down with ${fmt(this.table.s.seats[want]!.stack)}.`);
          break;
        }
        case 'stand': {
          if (seat < 0) return;
          this.standSeat(seat);
          break;
        }
        case 'act': {
          const h = this.table.hand;
          if (seat < 0 || !h || h.id !== m.hand || h.toAct !== seat) return;
          this.timeouts[pid] = 0;
          this.table.act(seat, m.type, Number(m.to) || 0);
          break;
        }
        case 'sitout': {
          if (seat < 0) return;
          const p = this.table.s.seats[seat]!;
          if (!m.out && p.stack === 0) return fail('Rebuy to get back in.');
          this.table.setSittingOut(seat, !!m.out);
          this.timeouts[pid] = 0;
          this.system(m.out ? `${c.name} is sitting out.` : `${c.name} is back.`);
          break;
        }
        case 'rebuy': {
          if (seat < 0) return;
          if (!this.settings.allowRebuy) return fail('Rebuys are off at this table.');
          const p = this.table.s.seats[seat]!;
          if (p.stack >= this.settings.buyIn) return fail('You can rebuy once your stack is below the buy-in.');
          const add = this.settings.buyIn - p.stack;
          this.table.rebuy(seat, add);
          this.system(`${c.name} rebought to ${fmt(p.stack)}.`);
          break;
        }
        case 'chat': {
          const text = String(m.text || '').replace(/\s+/g, ' ').trim().slice(0, 200);
          if (!text || Date.now() - c.lastChat < 600) return;
          c.lastChat = Date.now();
          this.push({ kind: 'chat', name: c.name, text, seat: seat >= 0 ? seat : undefined });
          return;
        }
        case 'name': {
          const n = cleanName(m.name);
          if (n === c.name) return;
          this.system(`${c.name} is now ${n}.`);
          c.name = n;
          if (seat >= 0) this.table.s.seats[seat]!.name = n;
          break;
        }
        case 'char': {
          if (!isAvatar(m.char) || this.chars[pid] === m.char) return;
          this.chars[pid] = m.char;
          break;
        }
        case 'show': {
          // authorise by who was dealt the cards, not by who sits in that seat now
          const h = this.table.hand, sec = this.doneSecrets;
          const seat = Number(Object.keys(this.handPids).find((k) => this.handPids[+k] === pid) ?? -1);
          if (!h || seat < 0 || h.street !== 'done' || h.id !== m.hand || !h.seats[seat] || h.result?.shown[seat] || this.volShown.has(seat)) return;
          this.volShown.add(seat);
          const hole = h.seats[seat].hole;
          const line = `${c.name} shows ${hole.map(cardStr).join(' ')}.`;
          this.push({ kind: 'log', name: '', text: line });
          const sum = this.history.find((x) => x.id === h.id);
          if (sum) { const p = sum.players.find((x) => x.seat === seat); if (p) p.cards = hole; sum.lines.push(line); }
          this.tick();
          if (sec && sec.id === h.id) {
            const i = h.order.indexOf(seat), n = h.order.length;
            const open = [i, i + n].map((pos) => ({ pos, card: h.deck[pos], salt: sec.salts[pos] }));
            for (const cl of this.clients.values()) this.toPid(cl.pid, { t: 'showopen', id: h.id, seat, open });
          }
          return;
        }
        case 'history':
          this.toPid(pid, { t: 'history', list: this.history });
          return;
        case 'emote': {
          // cosmetic only: seated players, known actions, one per EMOTE_GAP_MS; never touches cards or chips
          if (seat < 0 || !isEmote(m.e) || Date.now() - (c.lastEmote || 0) < EMOTE_GAP_MS) return;
          const em = emoteById(m.e)!;
          let target: number | undefined;
          if (em.target) {
            target = Number(m.target);
            if (!Number.isInteger(target) || target === seat || !this.table.s.seats[target]) return;
          }
          c.lastEmote = Date.now();
          const out: EmoteMsg = { t: 'emote', n: ++this.emoteSeq, seat, e: em.id, ...(target !== undefined ? { target } : {}) };
          if (em.id === 'tip') {
            const coin = m.coin === 'doge' ? 'doge' : 'btc';
            out.coin = coin;
            this.push({ kind: 'system', name: '', text: coin === 'doge' ? `${c.name} tipped the dealer 1 DOGE 🐕` : `${c.name} tipped the dealer 1 sat ₿` });
          }
          for (const cl of this.clients.values()) this.toPid(cl.pid, out);
          return;
        }
        default:
          return;
      }
    } catch (e) {
      if (e instanceof IllegalAction) return fail(e.message);
      throw e;
    }
    this.tick();
  }

  private standSeat(seat: number) {
    const p = this.table.s.seats[seat];
    if (!p) return;
    const live = this.table.inLiveHand(seat);
    if (!live) this.bank[p.id] = p.stack;
    this.table.stand(seat);
    if (!p.bot) this.system(live ? `${p.name} will stand up after this hand.` : `${p.name} stood up.`);
  }

  // ---------------- host controls ----------------
  deal() { this.started = true; this.paused = false; this.tick(); }
  setPaused(p: boolean) { this.paused = p; this.system(p ? 'The dealer paused the game after this hand.' : 'Game on.'); this.tick(); }
  addBot(seat = this.table.freeSeat()) {
    if (seat < 0 || this.table.s.seats[seat]) return;
    const used = new Set(this.table.s.seats.filter(Boolean).map((p) => p!.name));
    const bot = THEME.botNames.find((n) => !used.has(n.name)) || { name: 'Bot ' + (seat + 1) };
    const name = bot.name;
    const id = 'bot-' + randomHex(4);
    if (THEME.characters) this.chars[id] = botAvatar((bot as { base?: string }).base);
    this.table.sit(seat, { id, name, bot: true, stack: this.settings.buyIn });
    this.system(`${name} (bot) sat down.`);
    this.tick();
  }
  removeSeat(seat: number) { this.standSeat(seat); this.tick(); }
  kick(pid: string) {
    const seat = this.table.seatOf(pid);
    if (seat >= 0) this.standSeat(seat);
    const c = this.clients.get(pid);
    if (c?.cid && c.cid !== 'local') { this.link.send(c.cid, { t: 'kicked' }); const cid = c.cid; setTimeout(() => this.link.drop(cid), 200); }
    this.banned.add(pid);
    if (c) this.system(`${c.name} was removed by the dealer.`);
    this.tick();
  }
  setStack(seat: number, stack: number) {
    try { this.table.setStack(seat, stack); } catch (e) { if (e instanceof IllegalAction) { this.toPid(this.hostPid, { t: 'error', text: e.message }); return; } throw e; }
    const p = this.table.s.seats[seat]!;
    this.system(`The dealer set ${p.name}'s stack to ${fmt(p.stack)}.`);
    this.tick();
  }
  updateSettings(patch: Partial<Settings>) {
    const s = { ...this.settings, ...patch, maxSeats: this.settings.maxSeats };
    this.settings = s;
    const cfg = this.table.s.config;
    cfg.buyIn = s.buyIn; cfg.levels = s.levels; cfg.levelUp = s.levelUp;
    if (this.table.s.level >= s.levels.length) this.table.s.level = s.levels.length - 1;
    if (patch.levels) this.table.s.level = Math.min(this.table.s.level, s.levels.length - 1);
    this.system('The dealer updated the table settings.');
    this.tick();
  }
  announce(text: string) {
    const t = text.trim().slice(0, 200);
    if (t) this.push({ kind: 'system', name: 'Dealer', text: t });
  }

  // ---------------- the loop ----------------
  private tick() {
    this.processEvents();
    const t = this.table, h = t.hand;
    const live = h && h.street !== 'done';
    if (live) {
      clearTimeout(this.nextT); this.nextT = 0;
      if (t.needsAdvance()) {
        this.clearTurn();
        if (!this.advT) this.advT = window.setTimeout(() => { this.advT = 0; t.advance(); this.tick(); }, t.isRunout() ? 1500 : 900);
      } else if (h!.toAct >= 0) {
        const key = `${h!.id}:${this.seq}`;
        if (key !== this.turnKey) this.startTurn(key);
      }
    } else {
      this.clearTurn();
      if (!this.nextT && this.started && !this.paused && t.canStartHand()) {
        const wait = h ? (h.result?.uncontested ? 3200 : 5500) : 1200;
        this.nextT = window.setTimeout(() => {
          this.nextT = 0;
          if (this.started && !this.paused && t.canStartHand()) this.newHand();
          this.tick();
        }, wait);
      }
    }
    this.broadcast();
    if (this.pendingReveal) {
      const r = this.pendingReveal;
      this.pendingReveal = null;
      for (const c of this.clients.values()) this.toPid(c.pid, r);
    }
    this.scheduleSave();
  }

  private clearTurn() {
    clearTimeout(this.actT); clearTimeout(this.botT);
    this.actT = this.botT = 0; this.deadline = 0; this.turnKey = '';
  }

  private startTurn(key: string) {
    this.clearTurn();
    this.turnKey = key;
    const t = this.table, h = t.hand!, seat = h.toAct, p = t.s.seats[seat]!;
    const handId = h.id;
    if (p.bot) {
      this.botT = window.setTimeout(() => {
        if (t.hand?.id !== handId || t.hand.toAct !== seat) return;
        const m = botMove(t, seat);
        try { t.act(seat, m.type, m.to); } catch { t.act(seat, t.legal(seat)!.check ? 'check' : 'fold'); }
        this.tick();
      }, 700 + Math.random() * 1100);
      return;
    }
    const c = this.clients.get(p.id);
    const away = !c || !c.cid;
    let ms = this.settings.turnSecs * 1000;
    if (p.sittingOut) ms = 600;
    else if (away) ms = Math.min(ms || 8000, 8000);
    if (!ms) return;
    this.turnMs = ms;
    this.deadline = Date.now() + ms;
    this.actT = window.setTimeout(() => {
      if (t.hand?.id !== handId || t.hand.toAct !== seat) return;
      const L = t.legal(seat)!;
      t.act(seat, L.check ? 'check' : 'fold');
      if (!p.sittingOut) {
        this.timeouts[p.id] = (this.timeouts[p.id] || 0) + 1;
        if (this.timeouts[p.id] >= 2) { t.setSittingOut(seat, true); this.system(`${p.name} ran out of time twice and is now sitting out.`); }
      }
      this.tick();
    }, ms);
  }

  private newHand() {
    const t = this.table;
    const h = t.startHand();
    // commit to every card position before anyone acts: hash(card + per-position salt)
    const salts = h.deck.map(() => randomHex(16));
    const hashes = h.deck.map((c, i) => commitCard(c, salts[i]));
    this.secrets = { id: h.id, salts, hashes };
    this.volShown.clear();
    this.handLines = [];
    this.handNames = {};
    for (const s of h.order) this.handNames[s] = t.s.seats[s]!.name;
    this.handPids = {};
    for (const s of h.order) this.handPids[s] = t.s.seats[s]!.id;
    for (const s of h.order) { const p = t.s.seats[s]!; if (!p.bot) this.sendCommit(p.id); }
    // spectators get the public commitment too
    for (const c of this.clients.values()) if (t.seatOf(c.pid) < 0) this.sendCommit(c.pid);
  }

  private sendCommit(pid: string) {
    const h = this.table.hand, sec = this.secrets;
    if (!h || !sec || sec.id !== h.id) return;
    const seat = this.table.seatOf(pid);
    const mine: { pos: number; card: Card; salt: string }[] = [];
    const i = h.order.indexOf(seat);
    if (i >= 0) for (const pos of [i, i + h.order.length]) mine.push({ pos, card: h.deck[pos], salt: sec.salts[pos] });
    this.toPid(pid, { t: 'commit', id: h.id, hashes: sec.hashes, root: sealRoot(sec.hashes), mine });
  }

  private processEvents() {
    const t = this.table;
    for (const e of t.drainEvents()) {
      this.seq++;
      const line = this.describe(e);
      if (line) { this.handLines.push(line); this.push({ kind: 'log', name: '', text: line }); }
      if (e.t === 'result') this.finishHand();
    }
    for (const l of t.drainLeft()) {
      if (!l.id.startsWith('bot-')) this.bank[l.id] = l.stack;
    }
  }

  private describe(e: TableEvent): string {
    const name = (s: number) => this.handNames[s] || this.table.s.seats[s]?.name || 'Seat ' + (s + 1);
    switch (e.t) {
      case 'hand': return `Hand #${e.id}: blinds ${fmt(e.sb)}/${fmt(e.bb)}${e.levelUp ? ' (blinds went up)' : ''}.`;
      case 'blind': return '';
      case 'act': {
        const n = name(e.seat);
        if (e.action === 'fold') return `${n} folds.`;
        if (e.action === 'check') return `${n} checks.`;
        if (e.action === 'call') return `${n} calls ${fmt(e.amount)}${e.allIn ? ' and is all-in' : ''}.`;
        return `${n} ${e.allIn ? 'goes all-in for' : 'raises to'} ${fmt(e.to)}.`;
      }
      case 'street': return `${e.street[0].toUpperCase() + e.street.slice(1)}: ${e.board.map(cardStr).join(' ')}`;
      case 'result': {
        const parts = e.result.pots.filter((p) => p.eligible.length > 1 || e.result.uncontested).map((p) => {
          const who = p.winners.map(name).join(' and ');
          return `${who} ${p.winners.length > 1 ? 'split' : 'wins'} ${fmt(p.amount)}${p.hand ? ` with ${p.hand.toLowerCase()}` : ''}`;
        });
        return parts.join('; ') + '.';
      }
    }
  }

  private finishHand() {
    const t = this.table, h = t.hand!, r = h.result!, sec = this.secrets;
    // reveal: the board and every shown hand, with the salts that open their commitments
    if (sec && sec.id === h.id) {
      const n = h.order.length;
      const positions: number[] = [];
      const boardPos = [2 * n + 1, 2 * n + 2, 2 * n + 3, 2 * n + 5, 2 * n + 7].slice(0, h.board.length);
      positions.push(...boardPos);
      for (const s of Object.keys(r.shown).map(Number)) { const i = h.order.indexOf(s); positions.push(i, i + n); }
      const open = positions.map((pos) => ({ pos, card: h.deck[pos], salt: sec.salts[pos] }));
      this.pendingReveal = { t: 'reveal', id: h.id, order: h.order, open };
    }
    const sum: HandSummary = {
      id: h.id, board: [...h.board], blinds: `${fmt(h.sb)}/${fmt(h.bb)}`,
      players: h.order.map((s) => ({
        name: this.handNames[s] || 'Seat ' + (s + 1), seat: s,
        cards: r.shown[s] || null, net: (r.payouts[s] || 0) - h.seats[s].total, hand: r.names[s] || '',
      })),
      lines: [...this.handLines], commit: sec ? sealRoot(sec.hashes) : '',
    };
    this.history.unshift(sum);
    this.history.length = Math.min(this.history.length, 30);
    this.doneSecrets = this.secrets;
    this.secrets = null;
    // busted players: tell them how to get back in
    for (const s of h.order) {
      const p = t.s.seats[s];
      if (p && p.stack === 0 && !p.bot) this.system(`${p.name} is out of chips${this.settings.allowRebuy ? ' and can rebuy' : ''}.`);
      if (p && p.stack === 0 && p.bot && this.settings.allowRebuy) { t.rebuy(s, this.settings.buyIn); }
    }
  }

  // ---------------- output ----------------
  private push(l: Omit<ChatLine, 'id' | 'ts'>) {
    const line: ChatLine = { ...l, id: ++this.chatSeq, ts: Date.now() };
    this.chat.push(line);
    if (this.chat.length > 200) this.chat.splice(0, this.chat.length - 200);
    for (const c of this.clients.values()) this.toPid(c.pid, { t: 'chat', line });
  }
  private system(text: string) { this.push({ kind: 'system', name: '', text }); }

  private toPid(pid: string, m: Msg) {
    const c = this.clients.get(pid);
    if (!c?.cid) return;
    if (c.cid === 'local') {
      if (m.t === 'chat') this.onChat(m.line);
      else if (m.t === 'history') this.onHistory(m.list);
      else if (m.t === 'commit') this.onCommit(m);
      else if (m.t === 'reveal' || m.t === 'showopen') this.onReveal(m);
      else if (m.t === 'error') this.onError(m.text);
      else if (m.t === 'emote') this.onEmote(m as EmoteMsg);
      return;
    }
    this.link.send(c.cid, m);
  }

  private broadcast() {
    for (const c of this.clients.values()) {
      if (!c.cid) continue;
      const v = this.viewFor(c.pid);
      if (c.cid === 'local') this.onView(v);
      else this.link.send(c.cid, { t: 'view', v });
    }
  }

  viewFor(pid: string): View {
    const t = this.table, h = t.hand, live = !!h && h.street !== 'done';
    const mySeat = t.seatOf(pid);
    const r = h?.result || null;
    const seats: (SeatView | null)[] = t.s.seats.map((p, i) => {
      if (!p) return null;
      const hs = h?.seats[i];
      const c = this.clients.get(p.id);
      const shown = r?.shown[i] || (this.volShown.has(i) && h?.street === 'done' ? hs?.hole : undefined);
      return {
        pid: p.id, name: p.name, stack: p.stack, bot: p.bot, away: !p.bot && !c?.cid, sittingOut: p.sittingOut,
        busted: p.stack === 0 && !(live && hs && !hs.folded),
        inHand: !!hs, folded: !!hs?.folded, allIn: !!hs?.allIn, bet: live && hs ? hs.bet : 0, last: hs?.last || '',
        cards: hs && (i === mySeat || shown) ? hs.hole : null,
        hasCards: !!hs && (!hs.folded || !!shown) && (live || !!shown),
        shown: !!shown,
        isHost: p.id === this.hostPid,
        char: this.chars[p.id],
      };
    });
    const lvl = t.s.level, levels = this.settings.levels, lu = this.settings.levelUp;
    let nextIn = '';
    if (lu && lvl < levels.length - 1) {
      if (lu.unit === 'hands') nextIn = `${lu.every - (t.s.handsPlayed % lu.every)} hands`;
      else if (t.s.startedAt) nextIn = `${Math.max(1, Math.ceil(((lvl + 1) * lu.every * 60000 - (Date.now() - t.s.startedAt)) / 60000))} min`;
      else nextIn = `${lu.every} min`;
    }
    const watchers = [...this.clients.values()].filter((c) => c.cid && t.seatOf(c.pid) < 0).length;
    const host = this.clients.get(this.hostPid)!;
    return {
      code: this.code, me: pid, mySeat, isHost: pid === this.hostPid, hostName: host.name, settings: this.settings, seats,
      hand: h ? {
        id: h.id, street: h.street, board: h.board,
        pot: live ? h.order.reduce((a, s) => a + h.seats[s].total - h.seats[s].bet, 0) : 0,
        button: h.button, sbSeat: h.sbSeat, bbSeat: h.bbSeat, toAct: h.toAct, currentBet: h.currentBet,
        deadline: this.deadline, turnMs: this.turnMs,
        result: r ? { uncontested: r.uncontested, pots: r.pots.map((p) => ({ amount: p.amount, winners: p.winners, hand: p.hand, eligible: p.eligible.length })), payouts: r.payouts, best: r.best, names: r.names } : null,
        commit: this.secrets && this.secrets.id === h.id ? sealRoot(this.secrets.hashes) : '',
        runout: t.isRunout(),
      } : null,
      legal: mySeat >= 0 && !t.needsAdvance() ? t.legal(mySeat) : null,
      level: { idx: lvl, sb: levels[lvl].sb, bb: levels[lvl].bb, next: levels[lvl + 1] || null, nextIn },
      status: this.paused ? 'paused' : live || (this.started && t.canStartHand()) ? 'playing' : 'waiting',
      watchers, now: Date.now(),
    };
  }

  private scheduleSave() {
    if (this.saveT) return;
    this.saveT = window.setTimeout(() => {
      this.saveT = 0;
      const names: Record<string, string> = {};
      for (const c of this.clients.values()) names[c.pid] = c.name;
      const s: Saved = {
        v: 1, code: this.code, settings: this.settings, table: this.table.s, names, bank: this.bank,
        chat: this.chat.slice(-80), history: this.history, started: this.started, paused: this.paused, hostPid: this.hostPid, savedAt: Date.now(), chars: this.chars,
      };
      try { localStorage.setItem(SAVE_PREFIX + this.code, JSON.stringify(s)); } catch { /* storage full: not fatal */ }
    }, 400);
  }

  /** Public summary for the lobby listing. */
  listing() {
    const seated = this.table.s.seats.filter(Boolean).length;
    return { code: this.code, name: this.settings.name, sb: this.settings.levels[this.table.s.level].sb, bb: this.settings.levels[this.table.s.level].bb, seated, seats: this.settings.maxSeats, rising: !!this.settings.levelUp, host: this.clients.get(this.hostPid)!.name };
  }
}

export function cleanName(n: unknown): string {
  const s = String(n || '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16);
  return s || 'Player';
}
