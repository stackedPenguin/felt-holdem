// Shared request guards for the two tiny API routes: same-site only, best-effort per-IP rate limit.
const PROD_HOSTS = new Set(['felt-holdem.vercel.app', 'pepe-holdem.vercel.app']);
const PREVIEW = /^(felt|pepe)-holdem-[a-z0-9-]+-wei-yangs-projects-d298b4c4\.vercel\.app$/;
const hits = new Map();

export function siteOk(req) {
  const src = req.headers.origin || req.headers.referer || '';
  if (!src) return false;
  try {
    const h = new URL(src).host;
    if (PROD_HOSTS.has(h) || PREVIEW.test(h)) return true;
    return process.env.VERCEL_ENV !== 'production' && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(h);
  } catch { return false; }
}

/** Which themed site the request came from: each keeps its own open-tables list. */
export function siteTheme(req) {
  try { return /^pepe-holdem/.test(new URL(req.headers.origin || req.headers.referer || '').host) ? 'pepe' : 'felt'; } catch { return 'felt'; }
}

export function limited(req, bucket, perMinute) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '?').split(',')[0].trim();
  const k = bucket + ':' + ip, now = Date.now();
  if (hits.size > 5000) for (const [key, v] of hits) if (now - v.t > 60e3) hits.delete(key);
  const e = hits.get(k);
  if (!e || now - e.t > 60e3) { hits.set(k, { t: now, n: 1 }); return false; }
  return ++e.n > perMinute;
}
