// Public table list. Dealers heartbeat a small listing every ~20 s; entries expire after 70 s of silence.
// Stored in Vercel's Runtime Cache (ephemeral, no database needed). Only a table's own dealer can update or
// remove its listing: each heartbeat binds the code to a hash of a random per-table key for slightly longer than the listing lives.
// Requests are limited per IP (15 writes / 60 reads a minute, best effort per warm instance).
import { getCache } from '@vercel/functions';
import { createHash } from 'node:crypto';
import { siteOk, limited, siteTheme } from './_guard.js';

const NS = (req) => (siteTheme(req) === 'pepe' ? 'pepe-holdem-lobby-v1' : 'felt-holdem-lobby-v1');
const INDEX = 'index';
const TTL = 70;
const MAX = 60;
const OWNER_TTL = TTL + 30; // ownership lapses shortly after the listing dies
const sha = (s) => createHash('sha256').update(s).digest('hex');
const str = (v, n) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);
const int = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.floor(Number(v) || 0)));

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body);
  let raw = '';
  for await (const chunk of req) { raw += chunk; if (raw.length > 4000) throw new Error('too big'); }
  return JSON.parse(raw || '{}');
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (!siteOk(req)) { res.status(403).json({ error: 'forbidden' }); return; }
  const cache = getCache({ namespace: NS(req) });
  if (req.method === 'GET') {
    if (limited(req, 'lobby-get', 60)) { res.status(429).json({ error: 'rate limited' }); return; }
    const codes = (await cache.get(INDEX)) || [];
    const entries = await Promise.all(codes.map((c) => cache.get('t:' + c)));
    const now = Date.now();
    const live = entries.filter((e) => e && now - e.at < TTL * 1000);
    if (live.length !== codes.length) await cache.set(INDEX, live.map((e) => e.code), { ttl: 3600 });
    const tables = live.map(({ at, ...pub }) => pub).sort((a, b) => b.seated - a.seated || a.name.localeCompare(b.name));
    res.status(200).json({ tables });
    return;
  }
  if (req.method !== 'POST') { res.status(405).json({ error: 'method' }); return; }
  if (limited(req, 'lobby-post', 15)) { res.status(429).json({ error: 'rate limited' }); return; }
  let b;
  try { b = await readBody(req); } catch { res.status(400).json({ error: 'bad body' }); return; }
  const code = str(b.code, 5).toUpperCase();
  const key = str(b.key, 64);
  if (!/^[A-Z0-9]{5}$/.test(code) || key.length < 16) { res.status(400).json({ error: 'bad listing' }); return; }
  // ownership lives as long as the listing (refreshed by every heartbeat), so dead codes can't be squatted
  const owner = await cache.get('owner:' + code);
  if (owner && owner !== sha(key)) { res.status(403).json({ error: 'not your table' }); return; }
  await cache.set('owner:' + code, sha(key), { ttl: OWNER_TTL });
  if (b.close) {
    await cache.delete('t:' + code);
    await cache.delete('owner:' + code);
    res.status(200).json({ ok: true });
    return;
  }
  const entry = {
    code, name: str(b.name, 28) || 'Table', host: str(b.host, 16), sb: int(b.sb, 1, 1e7), bb: int(b.bb, 1, 1e7),
    seated: int(b.seated, 0, 9), seats: int(b.seats, 2, 9), rising: !!b.rising, at: Date.now(),
  };
  await cache.set('t:' + code, entry, { ttl: TTL });
  const codes = (await cache.get(INDEX)) || [];
  if (!codes.includes(code)) {
    codes.push(code);
    await cache.set(INDEX, codes.slice(-MAX), { ttl: 3600 });
  }
  res.status(200).json({ ok: true });
}
