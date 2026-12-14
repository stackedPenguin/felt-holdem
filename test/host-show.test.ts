// Voluntary "show cards" after a hand must be authorised by who was dealt the cards,
// not by whoever happens to sit in that seat now.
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
  const join = (cid: string, t: string, name: string) => g.onMsg(cid, { t: 'hello', token: t, name });
  join('cA', tok('a'), 'Alice'); join('cB', tok('b'), 'Bob');
  g.onMsg('cA', { t: 'sit', seat: 0 });
  g.onMsg('cB', { t: 'sit', seat: 1 });
  g.deal();
  vi.advanceTimersByTime(1300);
  const h = g.table.hand;
  expect(h && h.street !== 'done').toBe(true);
  // whoever is first to act folds; the other wins uncontested, nobody's cards are shown
  const folder = h.toAct as number;
  g.onMsg(folder === 0 ? 'cA' : 'cB', { t: 'act', hand: h.id, type: 'fold' });
  expect(g.table.hand.street).toBe('done');
  return { g, h, folder, folderCid: folder === 0 ? 'cA' : 'cB' };
}
const showopens = () => sent.filter((x) => x.m.t === 'showopen');

describe('voluntary show', () => {
  beforeEach(() => { vi.useFakeTimers(); sent.length = 0; store.clear(); });
  afterEach(() => { vi.useRealTimers(); });

  it('lets the player who was dealt in show their cards', () => {
    const { g, h, folder, folderCid } = setup();
    g.onMsg(folderCid, { t: 'show', hand: h.id });
    expect(showopens().length).toBeGreaterThan(0);
    expect(showopens()[0].m.seat).toBe(folder);
  });

  it('does not let a newcomer in the same seat reveal the previous player\'s cards', () => {
    const { g, h, folder, folderCid } = setup();
    g.onMsg(folderCid, { t: 'stand' });
    expect(g.table.s.seats[folder]).toBeNull();
    g.onMsg('cC', { t: 'hello', token: tok('c'), name: 'Carol' });
    g.onMsg('cC', { t: 'sit', seat: folder });
    expect(g.table.s.seats[folder]?.name).toBe('Carol');
    g.onMsg('cC', { t: 'show', hand: h.id });
    expect(showopens()).toHaveLength(0);
    expect(g.chat.some((l: any) => /Carol shows/.test(l.text))).toBe(false);
    // the player who actually held them still can, even after standing up
    g.onMsg(folderCid, { t: 'show', hand: h.id });
    expect(showopens().length).toBeGreaterThan(0);
    expect(showopens()[0].m.seat).toBe(folder);
  });
});
