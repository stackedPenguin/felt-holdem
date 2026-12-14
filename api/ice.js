// ICE servers for WebRTC. TURN is optional: with TURN_TWILIO_ACCOUNT_SID / TURN_TWILIO_KEY_SID /
// TURN_TWILIO_KEY_SECRET set on the Vercel project it mints short-lived Twilio relay credentials (phones on
// carrier NAT need a relay). Without them it answers STUN-only with turn:false.
import { siteOk, limited } from './_guard.js';

const STUN = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }];
const TTL = 3600;
let cache = null;

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (!siteOk(req)) { res.status(403).json({ error: 'forbidden' }); return; }
  if (limited(req, 'ice', 20)) { res.setHeader('Retry-After', '60'); res.status(429).json({ error: 'rate limited' }); return; }
  const env = (k) => (process.env[k] || '').trim();
  const sid = env('TURN_TWILIO_ACCOUNT_SID'), key = env('TURN_TWILIO_KEY_SID'), secret = env('TURN_TWILIO_KEY_SECRET');
  if (!sid || !key || !secret) { res.status(200).json({ iceServers: STUN, turn: false }); return; }
  try {
    if (!cache || cache.exp < Date.now() + 20 * 60e3) {
      const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Tokens.json`, {
        method: 'POST',
        headers: { Authorization: 'Basic ' + Buffer.from(`${key}:${secret}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'Ttl=' + TTL,
      });
      if (!r.ok) throw new Error('twilio ' + r.status);
      const j = await r.json();
      const iceServers = (j.ice_servers || []).map((s) => ({ urls: s.urls || s.url, ...(s.username ? { username: s.username, credential: s.credential } : {}) }));
      cache = { iceServers, exp: Date.now() + TTL * 1000 };
    }
    res.status(200).json({ iceServers: [STUN[0], ...cache.iceServers], turn: true });
  } catch (e) {
    // reason is only the upstream status (e.g. "twilio 401"), never credentials
    const reason = /^twilio \d+$/.test(String(e?.message)) ? e.message : 'unavailable';
    res.status(200).json({ iceServers: STUN, turn: false, reason });
  }
}
