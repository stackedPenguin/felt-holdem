// Tiny DOM helpers, card and chip elements, icons.
import { Card, RANKS, SUIT_GLYPH, rankOf, suitOf } from '../engine/cards';

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, any> = {}, ...kids: (Node | string | null | undefined | false)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const k of kids) if (k != null && k !== false) el.append(k);
  return el;
}
export const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;

export const fmt = (n: number) => n.toLocaleString('en-US');
export function short(n: number) {
  if (n >= 1e6) return (n / 1e6).toFixed(n % 1e6 ? 1 : 0) + 'M';
  if (n >= 1e4) return (n / 1e3).toFixed(n % 1e3 && n < 1e5 ? 1 : 0) + 'k';
  return fmt(n);
}

const RANK_LABEL = (r: number) => (RANKS[r] === 'T' ? '10' : RANKS[r]);
const SUIT_NAME = ['spades', 'hearts', 'diamonds', 'clubs'];
const RANK_NAME = ['Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Jack', 'Queen', 'King', 'Ace'];

export function cardEl(c: Card | null, extra = ''): HTMLDivElement {
  if (c == null) return h('div', { class: 'card back ' + extra, 'aria-label': 'Face-down card' });
  const r = rankOf(c), s = suitOf(c);
  const red = s === 1 || s === 2;
  return h('div', { class: `card ${red ? 'red' : ''} ${extra}`, 'data-c': c, 'aria-label': `${RANK_NAME[r]} of ${SUIT_NAME[s]}`, role: 'img' },
    h('span', { class: 'r' }, RANK_LABEL(r)), h('span', { class: 's' }, SUIT_GLYPH[s]), h('span', { class: 'pip' }, SUIT_GLYPH[s]));
}

export function chipEl(amount: number) {
  const cls = amount >= 5000 ? 'c-gold' : amount >= 1000 ? 'c-black' : amount >= 250 ? 'c-blue' : amount >= 50 ? 'c-green' : '';
  return h('span', { class: 'chip ' + cls });
}

const AVA = ['#7d2e27', '#2d5da8', '#6a4c93', '#2c776d', '#9a6a1f', '#3f6b3a', '#8a3f62', '#475569', '#a0522d'];
export function avatarColor(id: string) {
  let x = 0;
  for (let i = 0; i < id.length; i++) x = (x * 31 + id.charCodeAt(i)) >>> 0;
  return AVA[x % AVA.length];
}
export const initials = (name: string) => {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] || '?') + (parts[1]?.[0] || '')).toUpperCase();
};

const svg = (d: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const ICON = {
  back: svg('<path d="M15 18l-6-6 6-6"/>'),
  menu: svg('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  chat: svg('<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>'),
  share: svg('<path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M16 6l-4-4-4 4M12 2v13"/>'),
  history: svg('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 3"/>'),
  sound: svg('<path d="M11 5L6 9H2v6h4l5 4V5zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>'),
  mute: svg('<path d="M11 5L6 9H2v6h4l5 4V5zM23 9l-6 6M17 9l6 6"/>'),
  shield: svg('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/>'),
  crown: svg('<path d="M3 7l4 5 5-7 5 7 4-5-2 12H5L3 7z"/>'),
  sliders: svg('<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>'),
  pause: svg('<path d="M10 4H6v16h4zM18 4h-4v16h4z"/>'),
  stand: svg('<path d="M16 17l5-5-5-5M21 12H9M12 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7"/>'),
  coffee: svg('<path d="M17 8h1a4 4 0 0 1 0 8h-1M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V8zM6 2v2M10 2v2M14 2v2"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  copy: svg('<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>'),
  x: svg('<path d="M18 6L6 18M6 6l12 12"/>'),
  user: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'),
};

let toastT = 0;
export function toast(text: string, err = false) {
  document.querySelector('.toast')?.remove();
  const t = h('div', { class: 'toast' + (err ? ' err' : ''), role: 'status' }, text);
  document.body.append(t);
  clearTimeout(toastT);
  toastT = window.setTimeout(() => t.remove(), 2600);
}

/** Bottom sheet. Returns the sheet element and a close function. */
export function sheet(build: (body: HTMLElement, close: () => void) => void, cls = ''): () => void {
  const body = h('div', { class: 'sheet ' + cls, role: 'dialog', 'aria-modal': 'true' });
  const scrim = h('div', { class: 'scrim' }, body);
  const close = () => { scrim.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
  scrim.addEventListener('click', (e) => { if (e.target === scrim) close(); });
  document.addEventListener('keydown', onKey);
  body.append(h('div', { class: 'sheet-grip' }));
  build(body, close);
  document.body.append(scrim);
  (body.querySelector('[autofocus]') as HTMLElement | null)?.focus();
  return close;
}

export function seg<T extends string | number>(options: { label: string; value: T }[], value: T, onChange: (v: T) => void) {
  const el = h('div', { class: 'seg', role: 'group' });
  const render = (v: T) => {
    el.replaceChildren(...options.map((o) => h('button', { type: 'button', 'aria-pressed': String(o.value === v), onclick: () => { render(o.value); onChange(o.value); } }, o.label)));
  };
  render(value);
  return el;
}
export function toggle(label: string, sub: string, checked: boolean, onChange: (v: boolean) => void) {
  const input = h('input', { type: 'checkbox', role: 'switch' }) as HTMLInputElement;
  input.checked = checked;
  input.addEventListener('change', () => onChange(input.checked));
  return h('label', { class: 'switch' }, h('span', {}, label, sub ? h('small', {}, sub) : null), input);
}
