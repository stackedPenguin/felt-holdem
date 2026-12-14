// Transport: WebRTC data channels brokered by the public PeerJS signalling server, star topology.
// The table code maps to a well-known host peer id, so "join by code" is just "connect to that id".
import Peer, { DataConnection } from 'peerjs';
import { THEME } from '../theme';

const ID_PREFIX = THEME.peerPrefix;
const CODE_ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export type Msg = { t: string; [k: string]: any };

export const hostPeerId = (code: string) => ID_PREFIX + code;
export function newCode(n = 5) {
  return Array.from(crypto.getRandomValues(new Uint8Array(n)), (v) => CODE_ALPHA[v % CODE_ALPHA.length]).join('');
}
export const cleanCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);

const STUN: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }];
let iceServers: RTCIceServer[] = STUN;
export let relayAvailable = false;
let icePromise: Promise<void> | null = null;

/** Optional TURN relay from /api/ice (phones on carrier NAT need one); STUN-only otherwise. */
export function loadIce(): Promise<void> {
  if (icePromise) return icePromise;
  icePromise = (async () => {
    try {
      const r = await Promise.race([
        fetch('/api/ice', { cache: 'no-store' }),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), 3500)),
      ]);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      if (Array.isArray(j.iceServers) && j.iceServers.length) { iceServers = j.iceServers; relayAvailable = !!j.turn; }
    } catch { /* STUN-only still works on most networks */ }
  })();
  return icePromise;
}
/** ?relay=1 forces every connection through TURN (proves the relay path works). */
export const FORCE_RELAY = (() => { try { return new URLSearchParams(location.search).get('relay') === '1'; } catch { return false; } })();
const opts = () => ({ debug: 0, config: { iceServers, ...(FORCE_RELAY ? { iceTransportPolicy: 'relay' as RTCIceTransportPolicy } : {}) } });

/** Treat a peer connection whose ICE fails (or stays disconnected) as dead, so the caller reconnects with fresh ICE. */
function watchIce(c: DataConnection, onDead: () => void) {
  let tries = 0, t = 0;
  const hook = () => {
    const pc: RTCPeerConnection | undefined = (c as any).peerConnection;
    if (!pc) { if (++tries < 50) setTimeout(hook, 100); return; }
    pc.addEventListener('iceconnectionstatechange', () => {
      const st = pc.iceConnectionState;
      clearTimeout(t);
      if (st === 'failed') onDead();
      else if (st === 'disconnected') t = window.setTimeout(() => { if (pc.iceConnectionState === 'disconnected') onDead(); }, 3500);
    });
  };
  hook();
}

/** Host side: owns the table's well-known peer id and accepts guest connections. */
export class HostLink {
  peer: Peer | null = null;
  private conns = new Map<string, DataConnection>();
  private seq = 0;
  private closed = false;
  onMsg: (cid: string, m: Msg) => void = () => {};
  onOpen: (cid: string) => void = () => {};
  onClose: (cid: string) => void = () => {};
  onStatus: (s: 'online' | 'connecting' | 'taken' | 'error', detail?: string) => void = () => {};

  constructor(readonly code: string) {}

  async start(retries = 5): Promise<void> {
    await loadIce();
    return new Promise((resolve, reject) => {
      const attempt = (left: number) => {
        if (this.closed) return;
        this.onStatus('connecting');
        const peer = new Peer(hostPeerId(this.code), opts());
        let opened = false;
        peer.on('open', () => { opened = true; this.peer = peer; this.onStatus('online'); resolve(); });
        peer.on('connection', (c) => this.accept(c));
        peer.on('disconnected', () => {
          if (this.closed || peer.destroyed) return;
          this.onStatus('connecting');
          setTimeout(() => { try { peer.reconnect(); } catch { /* ignore */ } }, 1000);
        });
        peer.on('open', () => this.onStatus('online'));
        peer.on('error', (e: any) => {
          const type = e?.type || '';
          if (opened) { if (type !== 'peer-unavailable') this.onStatus('error', type); return; }
          peer.destroy();
          // after a reload the broker may hold our old registration for a few seconds
          if ((type === 'unavailable-id' || type === 'network' || type === 'server-error' || type === 'socket-error') && left > 0) {
            setTimeout(() => attempt(left - 1), type === 'unavailable-id' ? 2500 : 1500);
            return;
          }
          this.onStatus(type === 'unavailable-id' ? 'taken' : 'error', type);
          reject(new Error(type || 'peer error'));
        });
      };
      attempt(retries);
    });
  }

  private accept(c: DataConnection) {
    const cid = 'c' + ++this.seq;
    c.on('open', () => { this.conns.set(cid, c); this.onOpen(cid); });
    watchIce(c, () => { try { c.close(); } catch { /* ignore */ } if (this.conns.delete(cid)) this.onClose(cid); });
    c.on('data', (d: any) => { if (d && typeof d === 'object' && typeof d.t === 'string') this.onMsg(cid, d as Msg); });
    const gone = () => { if (this.conns.delete(cid)) this.onClose(cid); };
    c.on('close', gone);
    c.on('error', gone);
  }

  send(cid: string, m: Msg) {
    const c = this.conns.get(cid);
    if (c && c.open) try { c.send(m); } catch { /* ignore */ }
  }
  drop(cid: string) {
    const c = this.conns.get(cid);
    this.conns.delete(cid);
    try { c?.close(); } catch { /* ignore */ }
  }
  /** Back from background / network change: make sure we are still registered with the broker. */
  wake() {
    if (this.closed || !this.peer) return;
    if (this.peer.destroyed) { this.start(3).catch(() => {}); return; }
    if (this.peer.disconnected) { try { this.peer.reconnect(); } catch { /* ignore */ } }
  }

  close() {
    this.closed = true;
    for (const c of this.conns.values()) try { c.close(); } catch { /* ignore */ }
    this.conns.clear();
    try { this.peer?.destroy(); } catch { /* ignore */ }
  }
}

/** Guest side: connects to the host by table code and keeps reconnecting until closed. */
export class GuestLink {
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  private closed = false;
  private lastMsg = 0;
  private fails = 0;
  private watchdog = 0;
  private retryT = 0;
  state: 'connecting' | 'online' | 'reconnecting' | 'notfound' = 'connecting';
  onMsg: (m: Msg) => void = () => {};
  onState: () => void = () => {};
  /** Called on every (re)connect so the caller can say hello again. */
  onOpen: () => void = () => {};

  constructor(readonly code: string) {}

  async start() {
    await loadIce();
    this.connect();
    this.watchdog = window.setInterval(() => {
      // host pings every 4 s; silence means the link is dead even if the channel looks open
      if (this.state === 'online' && Date.now() - this.lastMsg > 12000) this.fail('silent');
    }, 2000);
  }

  private setState(s: GuestLink['state']) { if (this.state !== s) { this.state = s; this.onState(); } }

  private connect() {
    if (this.closed) return;
    const go = () => {
      if (!this.peer || this.closed) return;
      const c = this.peer.connect(hostPeerId(this.code), { reliable: true, serialization: 'json' });
      this.conn = c;
      const t = setTimeout(() => { if (this.conn === c && !c.open) this.fail('timeout'); }, 9000);
      watchIce(c, () => { if (this.conn === c) this.fail('ice'); });
      c.on('open', () => {
        clearTimeout(t);
        if (this.conn !== c) return;
        this.fails = 0; this.lastMsg = Date.now();
        this.setState('online');
        this.onOpen();
      });
      c.on('data', (d: any) => {
        if (this.conn !== c) return;
        this.lastMsg = Date.now();
        if (d && typeof d === 'object' && typeof d.t === 'string') this.onMsg(d as Msg);
      });
      c.on('close', () => { if (this.conn === c) this.fail('closed'); });
      c.on('error', () => { if (this.conn === c) this.fail('error'); });
    };
    if (this.peer && !this.peer.destroyed && this.peer.open) { go(); return; }
    try { this.peer?.destroy(); } catch { /* ignore */ }
    const p = new Peer(opts());
    this.peer = p;
    p.on('open', go);
    p.on('error', (e: any) => {
      if (this.peer !== p) return;
      if (e?.type === 'peer-unavailable') this.fail('unavailable');
      else if (['network', 'server-error', 'socket-error', 'disconnected'].includes(e?.type)) { try { p.destroy(); } catch { /* ignore */ } this.fail('network'); }
    });
    p.on('disconnected', () => { if (!this.closed && !p.destroyed) try { p.reconnect(); } catch { /* ignore */ } });
  }

  private fail(why: string) {
    if (this.closed) return;
    const c = this.conn;
    this.conn = null;
    try { c?.close(); } catch { /* ignore */ }
    this.fails++;
    if (why === 'unavailable' && this.fails >= 6 && this.state !== 'online' && this.state !== 'reconnecting') { this.setState('notfound'); }
    else this.setState(this.state === 'online' || this.state === 'reconnecting' ? 'reconnecting' : 'connecting');
    clearTimeout(this.retryT);
    this.retryT = window.setTimeout(() => this.connect(), Math.min(4000, 400 * this.fails));
  }

  /** Try again right away (tab back in the foreground, network change). */
  wake() {
    if (this.closed) return;
    if (!this.conn || !this.conn.open || Date.now() - this.lastMsg > 6000) { clearTimeout(this.retryT); this.fail('wake'); }
  }

  send(m: Msg) {
    if (this.conn?.open) try { this.conn.send(m); return true; } catch { /* ignore */ }
    return false;
  }

  close() {
    this.closed = true;
    clearInterval(this.watchdog); clearTimeout(this.retryT);
    try { this.conn?.close(); } catch { /* ignore */ }
    try { this.peer?.destroy(); } catch { /* ignore */ }
  }
}
