// Table actions ("tells") are relayed by the host to everyone, rate-limited per player, and never touch the game.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const sent: { cid: string; m: any }[] = [];
vi.mock('../src/net/link', () => ({
  HostLink: class {
    onOpen = () => {}; onMsg = () => {}; onClose = () => {};
    send(cid: string, m: unknown) { sent.push({ cid, m }); }
    drop() {} close() {} wake() {} async start() {}
  },
}));
const store = new Map<string, string>();
vi.stubGlobal('window', globalThis);
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
});
const { HostGame } = await import('../src/game/host');
const settings = { name: 'T', maxSeats: 6, buyIn: 1000, levels: [{ sb: 5, bb: 10 }], levelUp: null, turnSecs: 0, allowRebuy: true, listed: false } as any;
const tok = (c: string) => c.repeat(32);

function setup() {
  const g: any = new HostGame('ABCD', settings, tok('h'), 'Host');
  const local: any[] = [];
  g.onEmote = (m: any) => local.push(m);
  g.onMsg('cA', { t: 'hello', token: tok('a'), name: 'Alice' });
  g.onMsg('cB', { t: 'hello', token: tok('b'), name: 'Bob' });
  g.onMsg('cW', { t: 'hello', token: tok('w'), name: 'Watcher' });
  g.onMsg('cA', { t: 'sit', seat: 0 });
  g.onMsg('cB', { t: 'sit', seat: 1 });
  sent.length = 0;
  return { g, local };
}
const emotes = () => sent.filter((x) => x.m.t === 'emote');

describe('table actions', () => {
  beforeEach(() => { vi.useFakeTimers(); sent.length = 0; store.clear(); });
  afterEach(() => { vi.useRealTimers(); });

  it('relays an action from a seated player to every client, including the host screen', () => {
    const { g, local } = setup();
    g.onMsg('cA', { t: 'emote', e: 'riffle' });
    expect(emotes().map((x) => x.cid).sort()).toEqual(['cA', 'cB', 'cW']);
    expect(emotes()[0].m).toMatchObject({ seat: 0, e: 'riffle' });
    expect(local).toHaveLength(1);
  });

  it('rate-limits each player and ignores unknown actions and watchers', () => {
    const { g } = setup();
    g.onMsg('cA', { t: 'emote', e: 'knock' });
    g.onMsg('cA', { t: 'emote', e: 'nod' });
    g.onMsg('cA', { t: 'emote', e: 'nonsense' });
    g.onMsg('cW', { t: 'emote', e: 'nod' });
    g.onMsg('cB', { t: 'emote', e: 'nod' });
    expect(emotes().filter((x) => x.cid === 'cB').map((x) => x.m.e)).toEqual(['knock', 'nod']);
    vi.advanceTimersByTime(1600);
    g.onMsg('cA', { t: 'emote', e: 'nod' });
    expect(emotes().filter((x) => x.cid === 'cB')).toHaveLength(3);
  });

  it('needs a real target for a stare-down and never carries card data', () => {
    const { g } = setup();
    g.onMsg('cA', { t: 'emote', e: 'stare', target: 0 });
    g.onMsg('cA', { t: 'emote', e: 'stare', target: 4 });
    expect(emotes()).toHaveLength(0);
    g.onMsg('cA', { t: 'emote', e: 'stare', target: 1, cards: [1, 2] });
    const m = emotes()[0].m;
    expect(m).toMatchObject({ e: 'stare', target: 1 });
    expect(Object.keys(m).sort()).toEqual(['e', 'n', 'seat', 't', 'target']);
  });

  it('logs a cosmetic tip without changing anyone\'s stack', () => {
    const { g } = setup();
    const before = g.table.s.seats[0].stack;
    g.onMsg('cA', { t: 'emote', e: 'tip', coin: 'doge' });
    expect(emotes()[0].m.coin).toBe('doge');
    expect(sent.some((x) => x.m.t === 'chat' && /tipped the dealer 1 DOGE/.test(x.m.line.text))).toBe(true);
    expect(g.table.s.seats[0].stack).toBe(before);
  });
});
