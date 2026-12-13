// Cards are integers 0..51: rank = c >> 2 (0 = deuce .. 12 = ace), suit = c & 3 (spades, hearts, diamonds, clubs).
export type Card = number;

export const RANKS = '23456789TJQKA';
export const SUITS = 'shdc';
export const SUIT_GLYPH = ['♠', '♥', '♦', '♣'];

export const rankOf = (c: Card) => c >> 2;
export const suitOf = (c: Card) => c & 3;
export const cardStr = (c: Card) => RANKS[rankOf(c)] + SUITS[suitOf(c)];

export function parseCard(s: string): Card {
  const r = RANKS.indexOf(s[0].toUpperCase());
  const u = SUITS.indexOf(s[1].toLowerCase());
  if (r < 0 || u < 0 || s.length !== 2) throw new Error('bad card ' + s);
  return r * 4 + u;
}
export const parseCards = (s: string): Card[] => s.trim().split(/\s+/).filter(Boolean).map(parseCard);

/** Random integer in [0, n). Injected so tests can use a seeded source. */
export type Rng = (n: number) => number;

/** Unbiased crypto RNG (rejection sampling on 32-bit words). */
export const cryptoRng: Rng = (n) => {
  const buf = new Uint32Array(1);
  const lim = Math.floor(0x100000000 / n) * n;
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0] < lim) return buf[0] % n;
  }
};

/** Deterministic mulberry32 source for tests and simulations. */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return (n) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    const x = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    return Math.floor(x * n);
  };
}

/** Fresh 52-card deck, Fisher-Yates shuffled. */
export function shuffledDeck(rng: Rng): Card[] {
  const d = Array.from({ length: 52 }, (_, i) => i);
  for (let i = 51; i > 0; i--) {
    const j = rng(i + 1);
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}
