// Dealer side of the open-tables list: heartbeat a small public listing while the table is listed.
import type { Session } from './game/session';
import { randomHex } from './lib/sha256';

export function startListing(s: Session): () => void {
  const host = s.host!;
  const keyName = 'felt.lobbykey.' + s.code;
  let key = '';
  try { key = localStorage.getItem(keyName) || ''; } catch { /* ignore */ }
  if (!key) { key = randomHex(16); try { localStorage.setItem(keyName, key); } catch { /* ignore */ } }
  let last = '', wasListed = false, stopped = false;
  const post = (body: object) => fetch('/api/lobby', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true }).catch(() => {});
  const beat = (force: boolean) => {
    if (stopped) return;
    if (!host.settings.listed) {
      if (wasListed) { wasListed = false; post({ code: s.code, key, close: true }); }
      return;
    }
    const l = host.listing();
    const sig = JSON.stringify(l);
    if (!force && sig === last) return;
    last = sig; wasListed = true;
    post({ ...l, key });
  };
  beat(true);
  const iv = window.setInterval(() => beat(true), 20000);
  const un = s.on((c) => { if (c === 'view') beat(false); });
  return () => {
    stopped = true; clearInterval(iv); un();
    if (wasListed) post({ code: s.code, key, close: true });
  };
}
