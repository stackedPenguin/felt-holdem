// Theme layer. The game logic is identical across themes; a theme only changes names, copy, money formatting,
// avatars and styling. Chosen at build time (VITE_THEME), by ?theme= for local testing, or by hostname.
import { avatarSvg, avatarKey, isAvatar, parseAvatar, randomAvatar, BASES, type Mood } from './characters';

export type ThemeId = 'felt' | 'boysclub';

export interface Theme {
  id: ThemeId;
  brand: string;
  tagline: string;
  title: string;
  /** PeerJS id prefix: keeps each theme's table codes in their own namespace. */
  peerPrefix: string;
  repo: string;
  /** Full amount, e.g. "1,000" or "100k sats". */
  money(n: number): string;
  /** Compact amount for seats and chips. */
  moneyShort(n: number): string;
  stackLabel: string;
  bustLabel: string;
  /** Short line under the winner banner. */
  quip(kind: 'me' | 'other' | 'split'): string;
  characters: boolean;
  credit: string;
  botNames: { name: string; base?: string }[];
}

const num = (n: number) => n.toLocaleString('en-US');
function compact(n: number): string {
  if (n < 0) return '-' + compact(-n);
  if (n >= 1e9) return +(n / 1e9).toFixed(n % 1e9 ? 1 : 0) + 'B';
  if (n >= 1e6) return +(n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M';
  if (n >= 1e4) return +(n / 1e3).toFixed(n >= 1e5 ? 0 : 1) + 'k';
  return num(n);
}
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

const felt: Theme = {
  id: 'felt',
  brand: 'Felt',
  tagline: "Texas Hold'em with friends. Start a table, send the link, play on your phones.",
  title: "Felt: Hold'em with friends",
  peerPrefix: 'felt-holdem-v1-',
  repo: 'https://github.com/stackedPenguin/felt-holdem',
  money: num,
  moneyShort: compact,
  stackLabel: 'your chips',
  bustLabel: 'Out',
  quip: () => '',
  characters: false,
  credit: '',
  botNames: ['Dutch', 'Velma', 'Rocco', 'Mabel', 'Ike', 'Lola', 'Fitz', 'Opal', 'Moss'].map((name) => ({ name })),
};

/** One chip = 100 sats, so a 1,000-chip stack reads as 100k sats. */
const SATS = 100;
const boysclub: Theme = {
  id: 'boysclub',
  brand: "Pepe Hold'em",
  tagline: "Texas Hold'em at the Boy's Club. Stack sats with Pepe, Brett, Andy and Landwolf. Play money only.",
  title: "Pepe Hold'em: poker with the Boy's Club",
  peerPrefix: 'pepe-holdem-v1-',
  repo: 'https://github.com/stackedPenguin/felt-holdem',
  money: (n) => compact(n * SATS) + ' sats',
  moneyShort: (n) => compact(n * SATS),
  stackLabel: 'sats stacked',
  bustLabel: 'Rekt',
  quip: (kind) => kind === 'me' ? pick(['Feels good man', 'Number go up', 'Stack sats, feel good'])
    : kind === 'split' ? pick(['WAGMI', 'We all eat'])
    : pick(['Feels good man', 'HODL', 'WAGMI', 'Few understand']),
  characters: true,
  credit: "Unofficial fan tribute. Boy's Club characters © Matt Furie. Not affiliated. Play-money sats only: no wallets, no real crypto.",
  botNames: [
    { name: 'Pepe', base: 'pepe' }, { name: 'Brett', base: 'brett' }, { name: 'Smug Pepe', base: 'smug' }, { name: 'Andy', base: 'andy' },
    { name: 'Rare Pepe', base: 'rare' }, { name: 'Landwolf', base: 'landwolf' }, { name: 'Comfy Pepe', base: 'comfy' }, { name: 'Laser Pepe', base: 'btc' },
    { name: 'Feels Pepe', base: 'feels' }, { name: 'Carnivore', base: 'carnivore' },
  ],
};

function detect(): ThemeId {
  const env = import.meta.env.VITE_THEME as string | undefined;
  if (env === 'boysclub' || env === 'felt') return env;
  try {
    const q = new URLSearchParams(location.search).get('theme');
    if (q === 'boysclub' || q === 'felt') { sessionStorage.setItem('felt.theme', q); return q; }
    const s = sessionStorage.getItem('felt.theme');
    if (s === 'boysclub' || s === 'felt') return s;
  } catch { /* ignore */ }
  if (typeof location !== 'undefined' && /^(pepe-holdem)/.test(location.hostname)) return 'boysclub';
  return 'felt';
}

export const THEME: Theme = detect() === 'boysclub' ? boysclub : felt;

export function applyTheme() {
  document.documentElement.classList.add('theme-' + THEME.id);
  document.title = THEME.title;
  if (THEME.id === 'boysclub') {
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=Luckiest+Guy&display=swap';
    document.head.append(l);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#10170f');
    document.querySelector('link[rel="icon"]')?.setAttribute('href', '/pepe-icon.svg');
  }
}

// ---------- avatars ----------
export { avatarSvg, avatarKey, isAvatar, parseAvatar, randomAvatar, BASES };
export type { Mood };
export function myAvatar(): string {
  try { const c = localStorage.getItem('felt.avatar'); if (c && isAvatar(c)) return c; } catch { /* ignore */ }
  const c = avatarKey(randomAvatar());
  saveAvatar(c);
  return c;
}
export function saveAvatar(c: string) { try { localStorage.setItem('felt.avatar', c); } catch { /* ignore */ } }
/** Random outfit for a bot, keeping its named base character. */
export function botAvatar(base?: string): string {
  const a = randomAvatar();
  if (base) a.base = base;
  return avatarKey(a);
}
