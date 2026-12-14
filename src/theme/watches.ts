// Wristwatch art for the avatar customizer: our own vector drawings of six iconic watch designs.
// No brand names, logos or wordmarks are drawn; numerals (where shown) are plain stroked shapes.
// Every gradient/pattern id is prefixed per watch and per variant (`w-<id>-f-` / `w-<id>-m-`) so the
// strings can be inlined many times in one document. Watches are shown head-on, strap/bracelet vertical.

export type WatchId = 'hulk' | 'daytona' | 'journe' | 'nautilus' | 'royaloak' | 'speedmaster';
export interface Watch {
  id: WatchId;
  name: string;
  /** case/dial accent color for UI */
  color: string;
  /** detailed watch, vertical (bracelet/strap at top and bottom), viewBox 0 0 100 100, transparent background */
  svg(): string;
  /** simplified version for tiny display (~20-30px): same silhouette and key colors, fewer details */
  mini(): string;
}

// ---------------------------------------------------------------- geometry helpers
const C = 50;
const n2 = (v: number) => Math.round(v * 100) / 100;
/** Point at radius r and clock angle deg (0 = 12 o'clock, clockwise). */
function pol(r: number, deg: number, cx = C, cy = C): [number, number] {
  const a = ((deg - 90) * Math.PI) / 180;
  return [n2(cx + r * Math.cos(a)), n2(cy + r * Math.sin(a))];
}
const rot = (deg: number, cx = C, cy = C) => `rotate(${n2(deg)} ${n2(cx)} ${n2(cy)})`;
const wrap = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${body}</svg>`;

type Stop = [number, string, number?];
const stops = (s: Stop[]) => s.map(([o, c, op]) => `<stop offset="${o}" stop-color="${c}"${op !== undefined ? ` stop-opacity="${op}"` : ''}/>`).join('');
const lg = (id: string, s: Stop[], x1 = 0, y1 = 0, x2 = 1, y2 = 0) =>
  `<linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stops(s)}</linearGradient>`;
const rg = (id: string, s: Stop[], cx = 0.5, cy = 0.5, r = 0.5, fx = cx, fy = cy) =>
  `<radialGradient id="${id}" cx="${cx}" cy="${cy}" r="${r}" fx="${fx}" fy="${fy}">${stops(s)}</radialGradient>`;

/** Radial tick path: n evenly spaced ticks (or explicit angles) between rIn and rOut. */
function tickD(n: number, rOut: number, rIn: number, keep: (i: number) => boolean = () => true, cx = C, cy = C) {
  let d = '';
  for (let i = 0; i < n; i++) {
    if (!keep(i)) continue;
    const a = (360 * i) / n;
    const [x1, y1] = pol(rOut, a, cx, cy), [x2, y2] = pol(rIn, a, cx, cy);
    d += `M${x1} ${y1}L${x2} ${y2}`;
  }
  return d;
}
function tickAngles(angles: number[], rOut: number, rIn: number, cx = C, cy = C) {
  return angles.map((a) => { const [x1, y1] = pol(rOut, a, cx, cy), [x2, y2] = pol(rIn, a, cx, cy); return `M${x1} ${y1}L${x2} ${y2}`; }).join('');
}
const path = (d: string, stroke: string, w: number, extra = '') => `<path d="${d}" stroke="${stroke}" stroke-width="${w}" fill="none"${extra}/>`;
/** Radial bar (applied index / bezel bar) from rOut inward by len. */
const bar = (deg: number, rOut: number, len: number, w: number, fill: string, stroke = 'none', sw = 0, cx = C, cy = C, rx = 0) =>
  `<rect x="${n2(cx - w / 2)}" y="${n2(cy - rOut)}" width="${n2(w)}" height="${n2(len)}" rx="${rx}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" transform="${rot(deg, cx, cy)}"/>`;
const circ = (cx: number, cy: number, r: number, fill: string, extra = '') => `<circle cx="${n2(cx)}" cy="${n2(cy)}" r="${n2(r)}" fill="${fill}"${extra}/>`;

// Stroked numeral shapes (unit box 0.6 x 1). Plain digit forms, not a font and not text.
const DIG: Record<string, string> = {
  '0': 'M0.3 0Q0.6 0 0.6 0.5Q0.6 1 0.3 1Q0 1 0 0.5Q0 0 0.3 0Z',
  '1': 'M0.1 0.22L0.36 0L0.36 1',
  '2': 'M0.03 0.22Q0.1 0 0.3 0Q0.57 0 0.57 0.27Q0.57 0.5 0 1L0.6 1',
  '3': 'M0.05 0.1Q0.3 -0.05 0.5 0.1Q0.62 0.25 0.5 0.4Q0.4 0.48 0.25 0.48Q0.62 0.5 0.6 0.75Q0.55 1 0.3 1Q0.1 1 0.02 0.88',
  '4': 'M0.45 1L0.45 0L0 0.7L0.62 0.7',
  '5': 'M0.55 0L0.1 0L0.05 0.45Q0.3 0.35 0.5 0.48Q0.65 0.65 0.55 0.85Q0.4 1.05 0.05 0.92',
  '6': 'M0.5 0.05Q0.3 -0.05 0.15 0.15Q0 0.4 0.02 0.65Q0.05 1 0.32 1Q0.6 1 0.6 0.68Q0.6 0.4 0.32 0.4Q0.1 0.4 0.03 0.6',
  '7': 'M0 0L0.6 0L0.22 1',
  '8': 'M0.3 0.47Q0.05 0.42 0.05 0.24Q0.05 0 0.3 0Q0.55 0 0.55 0.24Q0.55 0.42 0.3 0.47Q0 0.55 0 0.75Q0 1 0.3 1Q0.6 1 0.6 0.75Q0.6 0.55 0.3 0.47Z',
  '9': 'M0.1 0.95Q0.3 1.05 0.45 0.85Q0.6 0.6 0.58 0.35Q0.55 0 0.28 0Q0 0 0 0.32Q0 0.6 0.28 0.6Q0.5 0.6 0.57 0.4',
};
/** Numeral shapes centred on (x, y), height h, rotated deg. */
function digits(s: string, x: number, y: number, h: number, deg: number, color: string, sw: number) {
  const cw = 0.6, gap = 0.24, W = s.length * cw + (s.length - 1) * gap;
  const body = [...s].map((ch, i) => `<path d="${DIG[ch]}" transform="translate(${n2(i * (cw + gap))} 0)"/>`).join('');
  return `<g transform="translate(${n2(x)} ${n2(y)}) rotate(${n2(deg)}) scale(${h}) translate(${n2(-W / 2)} -0.5)" fill="none" stroke="${color}" stroke-width="${n2(sw / h)}" stroke-linecap="round" stroke-linejoin="round">${body}</g>`;
}

// ---------------------------------------------------------------- shared materials
const LUME = '#eef0e4';
const WG = '#e4e7ea'; // white-gold hand/index frame
function metalDefs(p: string) {
  return (
    lg(p + 'br', [[0, '#7d848b'], [0.2, '#c3c8cd'], [0.5, '#e8ebee'], [0.8, '#b6bcc2'], [1, '#7a8188']]) +
    lg(p + 'po', [[0, '#5c636a'], [0.28, '#f4f6f8'], [0.5, '#98a0a7'], [0.72, '#ffffff'], [1, '#666d74']]) +
    lg(p + 'cs', [[0, '#f3f5f7'], [0.45, '#bfc5cb'], [1, '#727980']], 0, 0, 1, 1) +
    lg(p + 'gl', [[0, '#ffffff', 0.16], [0.45, '#ffffff', 0], [1, '#ffffff', 0.05]], 0, 0, 1, 1)
  );
}

interface Col { w: number; fill: string; split?: number; edge?: string; taper?: number }
/** Bracelet rows from the case (y0) outward past y1. Widths interpolate w0 -> w1. Columns are fractional widths. */
function bracelet(y0: number, y1: number, w0: number, w1: number, pitch: number, cols: Col[], gap = 0.55, gapColor = '#2a2e33', stagger = 0) {
  const dir = y1 > y0 ? 1 : -1;
  const len = Math.abs(y1 - y0);
  const wAt = (y: number) => w0 + (w1 - w0) * Math.min(1, Math.abs(y - y0) / len);
  const xAt = (y: number, f: number) => C - wAt(y) / 2 + f * wAt(y);
  let s = `<path d="M${n2(xAt(y0, 0))} ${y0}L${n2(xAt(y1, 0))} ${y1}L${n2(xAt(y1, 1))} ${y1}L${n2(xAt(y0, 1))} ${y0}Z" fill="${gapColor}"/>`;
  const total = cols.reduce((a, c) => a + c.w, 0);
  let f0 = 0;
  for (const col of cols) {
    const fa = f0 / total, fb = (f0 + col.w) / total;
    f0 += col.w;
    const off = col.taper ? stagger : 0;
    const rows = Math.ceil(len / pitch) + 2;
    for (let k = -1; k < rows; k++) {
      const sub = col.split ?? 1;
      for (let j = 0; j < sub; j++) {
        const ya = y0 + dir * (k * pitch + off + (j * pitch) / sub) + (dir * gap) / 2;
        const yb = y0 + dir * (k * pitch + off + ((j + 1) * pitch) / sub) - (dir * gap) / 2;
        const g = gap / 2;
        const pts = [[xAt(ya, fa) + g, ya], [xAt(ya, fb) - g, ya], [xAt(yb, fb) - g, yb], [xAt(yb, fa) + g, yb]];
        s += `<path d="M${pts.map(([x, y]) => `${n2(x)} ${n2(y)}`).join('L')}Z" fill="${col.fill}"${col.edge ? ` stroke="${col.edge}" stroke-width="0.35"` : ''} stroke-linejoin="round"/>`;
      }
    }
  }
  return s;
}

// ---------------------------------------------------------------- hands (drawn pointing to 12, then rotated)
const H10 = 305, M10 = 60; // 10:10
function batonHand(deg: number, len: number, w: number, tail: number, fill: string, stroke: string, sw: number, lume?: string, cx = C, cy = C, tip = 1.6) {
  const x0 = cx - w / 2, x1 = cx + w / 2;
  let s = `<g transform="${rot(deg, cx, cy)}"><path d="M${n2(x0)} ${n2(cy + tail)}L${n2(x0)} ${n2(cy - len + tip)}L${n2(cx)} ${n2(cy - len)}L${n2(x1)} ${n2(cy - len + tip)}L${n2(x1)} ${n2(cy + tail)}Z" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round"/>`;
  if (lume) s += `<path d="M${n2(cx - w / 2 + sw + 0.15)} ${n2(cy - len * 0.3)}L${n2(cx - w / 2 + sw + 0.15)} ${n2(cy - len + tip + 0.6)}L${n2(cx)} ${n2(cy - len + 0.9)}L${n2(cx + w / 2 - sw - 0.15)} ${n2(cy - len + tip + 0.6)}L${n2(cx + w / 2 - sw - 0.15)} ${n2(cy - len * 0.3)}Z" fill="${lume}"/>`;
  return s + '</g>';
}
function needle(deg: number, len: number, tail: number, w: number, color: string, cx = C, cy = C, extra = '') {
  return `<g transform="${rot(deg, cx, cy)}"><path d="M${n2(cx)} ${n2(cy + tail)}L${n2(cx)} ${n2(cy - len)}" stroke="${color}" stroke-width="${w}" stroke-linecap="round"/>${extra}</g>`;
}

// ---------------------------------------------------------------- Oyster-style case pieces (Submariner, Daytona)
function rolexLugs(p: string, top = 12.6) {
  // two separate horns per end; the bracelet's end link sits between them
  let t = '';
  for (const flip of [false, true]) {
    const y = (v: number) => n2(flip ? 100 - v : v);
    for (const sx of [1, -1]) {
      const x = (v: number) => n2(sx > 0 ? v : 100 - v);
      t += `<path d="M${x(27.4)} ${y(32)}L${x(28.6)} ${y(top + 2)}Q${x(29)} ${y(top)} ${x(31)} ${y(top)}L${x(33.8)} ${y(top)}Q${x(34.8)} ${y(top)} ${x(34.9)} ${y(top + 1)}L${x(35.4)} ${y(24)}Z" fill="url(#${p}cs)" stroke="#5f666d" stroke-width="0.3"/>`;
      t += `<path d="M${x(29.8)} ${y(top + 1.5)}L${x(29.2)} ${y(27)}" stroke="#ffffff" stroke-opacity="0.75" stroke-width="0.55"/>`;
    }
  }
  return t;
}
function crown(p: string, x: number, h: number, w: number, cy = C) {
  let s = `<rect x="${x}" y="${n2(cy - h / 2)}" width="${w}" height="${h}" rx="0.9" fill="url(#${p}po)" stroke="#5f666d" stroke-width="0.3"/>`;
  for (let i = 1; i < 6; i++) s += `<path d="M${x + 0.6} ${n2(cy - h / 2 + (i * h) / 6)}H${n2(x + w - 0.4)}" stroke="#6b737a" stroke-width="0.3"/>`;
  return s;
}
const oysterCols = (p: string): Col[] => [
  { w: 0.37, fill: `url(#${p}br)` },
  { w: 0.26, fill: `url(#${p}br)`, edge: '#f6f8fa' },
  { w: 0.37, fill: `url(#${p}br)` },
];

// ================================================================ 1. Submariner "Hulk"
function hulk(mini: boolean) {
  const p = mini ? 'w-hulk-m-' : 'w-hulk-f-';
  let d = metalDefs(p) +
    lg(p + 'bz', [[0, '#1a8a45'], [0.5, '#0b5c2c'], [1, '#063d1c']], 0, 0, 1, 1) +
    rg(p + 'dl', [[0, '#3fbf5e'], [0.35, '#1f8e3e'], [0.8, '#0f5f28'], [1, '#093f1a']], 0.42, 0.38, 0.65) +
    lg(p + 'sh', [[0, '#ffffff', 0.28], [0.35, '#ffffff', 0], [0.65, '#000000', 0], [1, '#000000', 0.25]], 0.1, 0, 0.9, 1);
  let s = '';
  if (mini) {
    s += `<rect x="35" y="-1" width="30" height="102" fill="url(#${p}br)"/>`;
    s += `<path d="M45 0V100M55 0V100" stroke="#6a7178" stroke-width="1.2"/>`;
    s += rolexLugs(p);
    s += `<rect x="79" y="44" width="8" height="12" rx="2" fill="url(#${p}po)"/>`;
    s += circ(C, C, 31.5, `url(#${p}cs)`);
    s += circ(C, C, 30, `url(#${p}bz)`);
    s += `<path d="M46 21.5L54 21.5L50 27.5Z" fill="#e9eee9"/>`;
    s += circ(C, C, 21.5, `url(#${p}dl)`);
    s += `<path d="M45.5 31.5L54.5 31.5L50 38Z" fill="${LUME}"/>`;
    s += bar(180, 21, 7, 4, LUME) + bar(270, 21, 7, 4, LUME);
    s += `<rect x="61" y="45" width="10" height="10" rx="2" fill="#f4f6f2"/>`;
    s += batonHand(H10, 12, 4, 2, LUME, 'none', 0) + batonHand(M10, 18, 3.4, 2, LUME, 'none', 0);
    s += circ(C, C, 2.2, WG);
    return wrap(`<defs>${d}</defs>${s}`);
  }
  // bracelet (behind lugs)
  s += bracelet(30, -2, 31, 28.5, 5.6, oysterCols(p)) + bracelet(70, 102, 31, 28.5, 5.6, oysterCols(p));
  s += rolexLugs(p);
  // crown guards + crown at 3
  s += `<path d="M78 40.5L83 42.4Q84.4 43 84.4 44.6L84.4 55.4Q84.4 57 83 57.6L78 59.5Z" fill="url(#${p}cs)" stroke="#5f666d" stroke-width="0.3"/>`;
  s += crown(p, 82.6, 9.6, 5.4);
  // case + knurled bezel edge
  s += circ(C, C, 31.4, `url(#${p}cs)`, ' stroke="#5f666d" stroke-width="0.3"');
  s += circ(C, C, 30.7, `url(#${p}br)`);
  s += path(tickD(120, 30.7, 29.7), '#5d646b', 0.4);
  // ceramic insert
  s += circ(C, C, 29.8, `url(#${p}bz)`);
  const PT = '#d5dcd8';
  s += path(tickD(60, 29.2, 27.3, (i) => i > 0 && i < 15 && i % 5 !== 0), PT, 0.42);
  for (const m of [5, 15, 25, 35, 45, 55]) s += bar(m * 6, 29.3, 3.5, 1.35, PT);
  for (const m of [10, 20, 30, 40, 50]) { const [x, y] = pol(26.8, m * 6); s += digits(String(m), x, y, 3.3, m * 6, PT, 0.62); }
  { const [ax, ay] = pol(29.4, -4.6), [bx, by] = pol(29.4, 4.6), [cx, cy] = pol(24.2, 0); s += `<path d="M${ax} ${ay}L${bx} ${by}L${cx} ${cy}Z" fill="${PT}"/>`; }
  { const [x, y] = pol(27.7, 0); s += circ(x, y, 1, LUME, ` stroke="#9aa3a0" stroke-width="0.3"`); }
  // rehaut + dial
  s += circ(C, C, 23.6, '#0a3d1b', ` stroke="#7c8a80" stroke-width="0.3"`);
  s += path(tickD(60, 23.4, 22.6), '#2f6a42', 0.3);
  s += circ(C, C, 22.3, `url(#${p}dl)`);
  let sb = '';
  for (let i = 0; i < 96; i++) { const [x, y] = pol(22.2, i * 3.75); sb += `M${C} ${C}L${x} ${y}`; }
  s += path(sb, '#ffffff', 0.35, ' stroke-opacity="0.07"');
  s += circ(C, C, 22.3, `url(#${p}sh)`);
  s += path(tickD(60, 21.9, 20.9), '#f2f5f2', 0.32);
  // indices
  for (const h of [1, 2, 4, 5, 7, 8, 10, 11]) { const [x, y] = pol(17.4, h * 30); s += circ(x, y, 1.8, LUME, ` stroke="${WG}" stroke-width="0.6"`); }
  s += bar(180, 20.3, 5.8, 2.7, LUME, WG, 0.6) + bar(270, 20.3, 5.8, 2.7, LUME, WG, 0.6);
  s += `<path d="M46.8 29.6L53.2 29.6L50 35.6Z" fill="${LUME}" stroke="${WG}" stroke-width="0.6" stroke-linejoin="round"/>`;
  // date + cyclops
  s += `<rect x="63.4" y="47.9" width="4.6" height="4.2" fill="#ffffff"/>`;
  s += `<rect x="60.6" y="45.3" width="10.2" height="9.4" rx="2" fill="#fbfcfb" stroke="#a9b8c2" stroke-width="0.5"/>`;
  s += digits('13', 65.7, 50, 5, 0, '#151515', 0.85);
  s += `<path d="M61.6 47.2Q62 46.2 63.4 46.1L68 46.1" stroke="#ffffff" stroke-width="0.6" fill="none" stroke-opacity="0.9"/><rect x="60.6" y="45.3" width="10.2" height="9.4" rx="2" fill="#bfe3ff" fill-opacity="0.12"/>`;
  // hands
  s += mercedes(H10);
  s += `<g transform="${rot(M10)}"><path d="M48.85 52.6L48.85 35.8L50 31.3L51.15 35.8L51.15 52.6Z" fill="${WG}" stroke="#8d959c" stroke-width="0.3"/><path d="M49.35 46L49.35 36L50 33.2L50.65 36L50.65 46Z" fill="${LUME}"/></g>`;
  s += `<g transform="${rot(222)}"><path d="M50 55.5L50 30.5" stroke="${WG}" stroke-width="0.55"/>${circ(50, 35.4, 1.35, LUME, ` stroke="${WG}" stroke-width="0.4"`)}${circ(50, 54.5, 0.9, WG)}</g>`;
  s += circ(C, C, 1.3, WG, ' stroke="#8d959c" stroke-width="0.3"');
  s += circ(C, C, 22.3, `url(#${p}gl)`);
  return wrap(`<defs>${d}</defs>${s}`);
}
function mercedes(deg: number) {
  const cy0 = C - 7.4, R = 2.55;
  let s = `<g transform="${rot(deg)}">`;
  s += `<path d="M49.05 52.4L49.05 ${n2(cy0 + R - 0.3)}L50.95 ${n2(cy0 + R - 0.3)}L50.95 52.4Z" fill="${WG}" stroke="#8d959c" stroke-width="0.3"/>`;
  s += `<rect x="49.5" y="${n2(cy0 + R)}" width="1" height="2.6" fill="${LUME}"/>`;
  s += `<path d="M48.7 ${n2(cy0 - R + 0.4)}L50 ${n2(C - 12.6)}L51.3 ${n2(cy0 - R + 0.4)}Z" fill="${LUME}" stroke="${WG}" stroke-width="0.5" stroke-linejoin="round"/>`;
  s += circ(C, cy0, R, LUME, ` stroke="${WG}" stroke-width="0.65"`);
  let sp = '';
  for (const a of [0, 120, 240]) { const [x, y] = pol(R, a, C, cy0); sp += `M50 ${n2(cy0)}L${x} ${y}`; }
  s += path(sp, WG, 0.55);
  return s + '</g>';
}

// ---------------------------------------------------------------- tachymeter helpers
const tachDeg = (v: number) => (3600 / v / 60) * 360;
function tachTicks(values: number[], rOut: number, rIn: number) { return tickAngles(values.map(tachDeg), rOut, rIn); }
function range(a: number, b: number, step: number) { const out: number[] = []; for (let v = a; step > 0 ? v <= b : v >= b; v += step) out.push(v); return out; }

// ---------------------------------------------------------------- subdial helper
function subdial(cx: number, cy: number, r: number, fill: string, ring: string, tick: string, n: number, major: number, handDeg: number, hand: string, extra = '') {
  let s = circ(cx, cy, r, fill, ` stroke="${ring}" stroke-width="0.45"`);
  s += path(tickD(n, r - 0.5, r - 1.6, (i) => i % major !== 0, cx, cy), tick, 0.28);
  s += path(tickD(n, r - 0.5, r - 2.6, (i) => i % major === 0, cx, cy), tick, 0.5);
  s += extra;
  s += `<g transform="${rot(handDeg, cx, cy)}"><path d="M${n2(cx)} ${n2(cy + 1.4)}L${n2(cx)} ${n2(cy - r + 1)}" stroke="${hand}" stroke-width="0.6" stroke-linecap="round"/></g>`;
  s += circ(cx, cy, 0.75, hand);
  return s;
}

// ================================================================ 2. Daytona "Panda"
function daytona(mini: boolean) {
  const p = mini ? 'w-daytona-m-' : 'w-daytona-f-';
  let d = metalDefs(p) +
    lg(p + 'bz', [[0, '#3a3d40'], [0.45, '#0c0d0e'], [1, '#000000']], 0, 0, 1, 1) +
    rg(p + 'dl', [[0, '#ffffff'], [0.8, '#f3f3ef'], [1, '#dcdcd6']], 0.45, 0.4, 0.65);
  let s = '';
  const subs: [number, number][] = [[61.4, 50], [50, 61.4], [38.6, 50]];
  if (mini) {
    s += `<rect x="35" y="-1" width="30" height="102" fill="url(#${p}br)"/>`;
    s += `<path d="M45 0V100M55 0V100" stroke="#6a7178" stroke-width="1.2"/>`;
    s += rolexLugs(p);
    for (const a of [60, 120]) s += bar(a, 36, 6, 5, `url(#${p}po)`);
    s += `<rect x="80" y="45" width="7" height="10" rx="2" fill="url(#${p}po)"/>`;
    s += circ(C, C, 31.5, `url(#${p}cs)`);
    s += circ(C, C, 30.3, '#0b0b0c');
    s += path(tickAngles([60, 120, 180, 240, 300], 30, 26.5), '#e9e9e9', 2);
    s += circ(C, C, 24.8, '#f7f7f3');
    for (const [x, y] of subs) s += circ(x, y, 7.3, '#141414');
    s += batonHand(H10, 13, 3.6, 2, '#5f666d', 'none', 0) + batonHand(M10, 20, 3, 2, '#5f666d', 'none', 0);
    s += circ(C, C, 2, '#5f666d');
    return wrap(`<defs>${d}</defs>${s}`);
  }
  s += bracelet(30, -2, 31, 28.5, 5.6, oysterCols(p)) + bracelet(70, 102, 31, 28.5, 5.6, oysterCols(p));
  s += rolexLugs(p);
  // pushers at 2 and 4 (screw-down collars), crown at 3 with shoulders
  for (const a of [58, 122]) {
    s += bar(a, 34.2, 4.2, 5, `url(#${p}br)`, '#5f666d', 0.3);
    s += bar(a, 35.8, 2, 3.8, `url(#${p}po)`, '#5f666d', 0.3, C, C, 0.6);
    for (let k = -1.6; k <= 1.6; k += 0.8) { const [x1, y1] = pol(34, a + k * 1.6), [x2, y2] = pol(31.3, a + k * 1.8); s += `<path d="M${x1} ${y1}L${x2} ${y2}" stroke="#6b737a" stroke-width="0.3"/>`; }
  }
  s += `<path d="M79 43.5L82.5 44.4L82.5 55.6L79 56.5Z" fill="url(#${p}cs)" stroke="#5f666d" stroke-width="0.3"/>`;
  s += crown(p, 82, 8.6, 5);
  s += circ(C, C, 31.4, `url(#${p}cs)`, ' stroke="#5f666d" stroke-width="0.3"');
  // ceramic tachymeter bezel
  s += circ(C, C, 30.6, `url(#${p}bz)`, ` stroke="#d9dde1" stroke-width="0.6"`);
  const TW = '#e8e8e4';
  const fine = [...range(400, 200, -20), ...range(190, 100, -10), ...range(95, 60, -5)];
  s += path(tachTicks(fine, 29.6, 28.2), TW, 0.32);
  const nums = [400, 300, 240, 200, 160, 140, 120, 100, 90, 80, 70, 60];
  s += path(tachTicks(nums, 29.6, 27.6), TW, 0.5);
  for (const v of nums) { if (v === 60) continue; const [x, y] = pol(25.9, tachDeg(v)); s += digits(String(v), x, y, 2.2, tachDeg(v), TW, 0.4); }
  { const [x, y] = pol(25.9, 0); s += digits('60', x, y, 2.2, 0, TW, 0.4); }
  // inner steel lip + dial
  s += circ(C, C, 24.4, '#c9cdd1');
  s += circ(C, C, 23.9, `url(#${p}dl)`);
  s += path(tickD(240, 23.7, 23.0, (i) => i % 4 !== 0), '#222', 0.16);
  s += path(tickD(60, 23.7, 22.3), '#111', 0.3);
  // applied black-framed batons (none at 3/6/9)
  for (const h of [12, 1, 2, 4, 5, 7, 8, 10, 11]) s += bar(h * 30, 21.6, h === 12 ? 5 : 4.4, h === 12 ? 1.9 : 1.6, LUME, '#1d1f21', 0.45);
  // subdials (30-min counter at 3, 12-hour at 6, running seconds at 9)
  s += subdial(subs[0][0], subs[0][1], 6.9, '#121212', '#4a4d50', '#f0f0ea', 30, 5, 0, '#f2f2ee');
  s += subdial(subs[1][0], subs[1][1], 6.9, '#121212', '#4a4d50', '#f0f0ea', 12, 3, 0, '#f2f2ee');
  s += subdial(subs[2][0], subs[2][1], 6.9, '#121212', '#4a4d50', '#f0f0ea', 60, 10, 240, '#f2f2ee');
  // hands
  s += batonHand(H10, 13.5, 2.4, 2.6, WG, '#3d4247', 0.35, LUME);
  s += batonHand(M10, 21.2, 2.0, 2.6, WG, '#3d4247', 0.35, LUME);
  s += needle(0, 22.6, 5.5, 0.5, '#2a2d30', C, C, circ(C, C + 4.6, 0.9, '#2a2d30'));
  s += circ(C, C, 1.25, WG, ' stroke="#3d4247" stroke-width="0.3"');
  s += circ(C, C, 23.9, `url(#${p}gl)`);
  return wrap(`<defs>${d}</defs>${s}`);
}

// ================================================================ 3. Chronomètre Bleu
function journe(mini: boolean) {
  const p = mini ? 'w-journe-m-' : 'w-journe-f-';
  let d =
    lg(p + 'ta', [[0, '#a4b1be'], [0.4, '#6c7a88'], [1, '#353e48']], 0, 0, 1, 1) +
    lg(p + 'tb', [[0, '#55626f'], [0.3, '#9eabb8'], [0.5, '#6f7c89'], [0.7, '#aab6c2'], [1, '#4d5865']]) +
    rg(p + 'dl', [[0, '#2f5bb8'], [0.55, '#1b3d8f'], [1, '#0d2160']], 0.42, 0.38, 0.7) +
    lg(p + 'st', [[0, '#0d1424'], [0.25, '#1d2840'], [0.5, '#25314d'], [0.75, '#1d2840'], [1, '#0d1424']]) +
    lg(p + 'gl', [[0, '#ffffff', 0.15], [0.45, '#ffffff', 0], [1, '#ffffff', 0.04]], 0, 0, 1, 1);
  const GOLD = '#e2bd72';
  const hx = 52.6, hy = 47.4, sx = 38.6, sy = 62.2; // off-centre hour/minute and small seconds
  let s = '';
  if (mini) {
    s += `<rect x="36" y="-1" width="28" height="102" fill="url(#${p}st)"/>`;
    s += `<rect x="39" y="12" width="22" height="76" fill="url(#${p}ta)"/>`;
    s += `<rect x="78" y="45.5" width="7" height="9" rx="2" fill="url(#${p}tb)"/>`;
    s += circ(C, C, 30, `url(#${p}ta)`);
    s += circ(C, C, 27, `url(#${p}dl)`);
    s += circ(hx, hy, 17.5, 'none', ` stroke="${GOLD}" stroke-width="1.8"`);
    s += circ(sx, sy, 7.5, '#14306f', ` stroke="${GOLD}" stroke-width="1.8"`);
    s += batonHand(H10, 9, 2.8, 1.5, GOLD, 'none', 0, undefined, hx, hy) + batonHand(M10, 14.5, 2.2, 1.5, GOLD, 'none', 0, undefined, hx, hy);
    return wrap(`<defs>${d}</defs>${s}`);
  }
  // alligator strap
  const strap = (y0: number, y1: number) => {
    const top = Math.min(y0, y1), h = Math.abs(y1 - y0);
    let t = `<rect x="35.5" y="${top}" width="29" height="${h}" rx="1.5" fill="url(#${p}st)"/>`;
    // alligator scales: big squarish centre row, smaller scales toward the edges
    const cols: [number, number][] = [[3.4, 3], [5.6, 1], [9, 1], [5.6, 1], [3.4, 3]];
    const scale = (x: number, y: number, w: number, hh: number) =>
      `<rect x="${n2(x + 0.3)}" y="${n2(y + 0.3)}" width="${n2(w - 0.6)}" height="${n2(hh - 0.6)}" rx="${n2(Math.min(w, hh) * 0.3)}" fill="#243250" fill-opacity="0.6" stroke="#05080f" stroke-width="0.4"/>`;
    for (let y = y0 < y1 ? y0 - 1 : y0 - 4.6, row = 0; y0 < y1 ? y < y1 : y > y1 - 5; y += y0 < y1 ? 4.6 : -4.6, row++) {
      let x = 36.5;
      for (const [w, sub] of cols) {
        for (let j = 0; j < sub; j++) t += scale(x, y + (j * 4.6) / sub, w, 4.6 / sub);
        x += w;
      }
    }
    t += `<path d="M37 ${top}V${top + h}M63 ${top}V${top + h}" stroke="#8b93a3" stroke-width="0.35" stroke-dasharray="1 0.8"/>`;
    return t;
  };
  s += strap(24, -1) + strap(76, 101);
  // slender, slightly curved lugs
  for (const flip of [false, true]) {
    const y = (v: number) => (flip ? 100 - v : v);
    for (const [x, dx] of [[33.6, 1], [66.4, -1]] as const) {
      s += `<path d="M${x} ${y(31)}Q${x - dx * 0.2} ${y(20)} ${x + dx * 0.4} ${y(14.4)}Q${x + dx * 1.9} ${y(12.6)} ${x + dx * 3.4} ${y(14.4)}Q${x + dx * 3.6} ${y(21)} ${x + dx * 5.4} ${y(27)}Z" fill="url(#${p}ta)" stroke="#2c343d" stroke-width="0.3"/>`;
      s += `<path d="M${x + dx * 0.7} ${y(15)}Q${x + dx * 0.5} ${y(21)} ${x + dx * 0.8} ${y(27)}" stroke="#c9d3dd" stroke-opacity="0.7" stroke-width="0.45" fill="none"/>`;
    }
  }
  // crown at 3
  s += `<rect x="79.4" y="47.3" width="2.4" height="5.4" fill="url(#${p}tb)"/>`;
  s += `<rect x="81.4" y="44.6" width="4.8" height="10.8" rx="1.2" fill="url(#${p}tb)" stroke="#2c343d" stroke-width="0.3"/>`;
  for (let i = 1; i < 7; i++) s += `<path d="M81.9 ${n2(44.6 + i * 1.54)}H85.8" stroke="#3c4651" stroke-width="0.3"/>`;
  // case + thin polished bezel
  s += circ(C, C, 30.4, `url(#${p}ta)`, ' stroke="#2c343d" stroke-width="0.35"');
  s += circ(C, C, 29, `url(#${p}tb)`);
  s += circ(C, C, 27.6, '#2e3a46');
  // dial
  s += circ(C, C, 27.2, `url(#${p}dl)`);
  // fine circular graining on the dial
  let rings = '';
  for (let r = 2; r < 27; r += 1.1) rings += circ(C, C, r, 'none', ` stroke="#ffffff" stroke-opacity="${r % 2.2 < 1.1 ? 0.035 : 0}" stroke-width="0.5"`);
  s += rings;
  // hour/minute chapter: gold minute track + numerals
  s += circ(hx, hy, 18.2, '#16367f', ` stroke="${GOLD}" stroke-width="0.35"`);
  s += circ(hx, hy, 16.6, 'none', ` stroke="${GOLD}" stroke-width="0.25"`);
  s += path(tickD(60, 18.2, 16.6, (i) => i % 5 !== 0, hx, hy), GOLD, 0.22);
  s += path(tickD(12, 18.2, 15.9, () => true, hx, hy), GOLD, 0.55);
  for (let h = 1; h <= 12; h++) {
    if (h === 7 || h === 8) continue; // covered by the seconds sub-dial
    const [x, y] = pol(13.7, h * 30, hx, hy);
    s += digits(String(h), x, y, 3.1, 0, GOLD, 0.55);
  }
  // small seconds at ~7:30 overlapping the chapter
  s += circ(sx, sy, 8.2, '#102a68', ` stroke="${GOLD}" stroke-width="0.4"`);
  s += circ(sx, sy, 6.6, 'none', ` stroke="${GOLD}" stroke-width="0.2"`);
  s += path(tickD(60, 8.2, 7.1, (i) => i % 5 !== 0, sx, sy), GOLD, 0.18);
  s += path(tickD(12, 8.2, 6.2, () => true, sx, sy), GOLD, 0.4);
  for (const v of [20, 40, 60]) { const [x, y] = pol(4.4, (v % 60) * 6, sx, sy); s += digits(String(v), x, y, 1.8, 0, GOLD, 0.35); }
  s += needle(200, 7.6, 2.4, 0.4, GOLD, sx, sy) + circ(sx, sy, 0.7, GOLD);
  // slender gold hands
  const jh = (deg: number, len: number, w: number) =>
    `<g transform="${rot(deg, hx, hy)}"><path d="M${n2(hx - 0.35)} ${n2(hy + 2.8)}L${n2(hx - 0.35)} ${n2(hy - len * 0.25)}L${n2(hx - w / 2)} ${n2(hy - len * 0.62)}L${hx} ${n2(hy - len)}L${n2(hx + w / 2)} ${n2(hy - len * 0.62)}L${n2(hx + 0.35)} ${n2(hy - len * 0.25)}L${n2(hx + 0.35)} ${n2(hy + 2.8)}Z" fill="${GOLD}" stroke="#8a6a2c" stroke-width="0.2" stroke-linejoin="round"/></g>`;
  s += jh(H10, 10.6, 2.3) + jh(M10, 16.2, 1.8);
  s += circ(hx, hy, 1.1, GOLD, ' stroke="#8a6a2c" stroke-width="0.2"');
  s += circ(C, C, 27.2, `url(#${p}gl)`);
  return wrap(`<defs>${d}</defs>${s}`);
}

// ================================================================ 4. Nautilus 5711/1A
/** Rounded octagon used for the porthole bezel. hw/hh = half width/height, c = corner cut, r = corner rounding. */
function roundOct(cx: number, cy: number, hw: number, hh: number, c: number, r: number) {
  const pts: [number, number][] = [[cx - hw + c, cy - hh], [cx + hw - c, cy - hh], [cx + hw, cy - hh + c], [cx + hw, cy + hh - c], [cx + hw - c, cy + hh], [cx - hw + c, cy + hh], [cx - hw, cy + hh - c], [cx - hw, cy - hh + c]];
  let d = '';
  for (let i = 0; i < 8; i++) {
    const a = pts[(i + 7) % 8], b = pts[i], q = pts[(i + 1) % 8];
    const t1 = r / Math.hypot(b[0] - a[0], b[1] - a[1]), t2 = r / Math.hypot(q[0] - b[0], q[1] - b[1]);
    const p1 = [b[0] + (a[0] - b[0]) * t1, b[1] + (a[1] - b[1]) * t1], p2 = [b[0] + (q[0] - b[0]) * t2, b[1] + (q[1] - b[1]) * t2];
    d += `${i ? 'L' : 'M'}${n2(p1[0])} ${n2(p1[1])}Q${n2(b[0])} ${n2(b[1])} ${n2(p2[0])} ${n2(p2[1])}`;
  }
  return d + 'Z';
}
function nautilus(mini: boolean) {
  const p = mini ? 'w-nautilus-m-' : 'w-nautilus-f-';
  const dialD = roundOct(C, C, 23.3, 22.5, 11.4, 7.4);
  let d = metalDefs(p) +
    rg(p + 'dl', [[0, '#5d7eab'], [0.45, '#2f4d78'], [0.85, '#182c4a'], [1, '#0f1d33']], 0.5, 0.45, 0.62) +
    lg(p + 'bz', [[0, '#9aa1a8'], [0.15, '#dfe3e6'], [0.3, '#b8bec4'], [0.5, '#eceff1'], [0.7, '#b3b9bf'], [0.85, '#dde1e4'], [1, '#8d949b']], 0, 0, 0, 1) +
    `<clipPath id="${p}dc"><path d="${dialD}"/></clipPath>`;
  let s = '';
  const caseD = roundOct(C, C, 30.6, 29.6, 14.4, 9.2);
  // the "ears": hinge lobes of the case flank at 3 and 9
  const ears = `<path d="M21.6 37.4C17.6 38.4 15.2 41.4 15.2 45L15.2 55C15.2 58.6 17.6 61.6 21.6 62.6Z" fill="url(#${p}cs)" stroke="#5f666d" stroke-width="0.35"/>` +
    `<path d="M78.4 37.4C82.4 38.4 84.8 41.4 84.8 45L84.8 55C84.8 58.6 82.4 61.6 78.4 62.6Z" fill="url(#${p}cs)" stroke="#5f666d" stroke-width="0.35"/>`;
  if (mini) {
    s += `<path d="M34 -1L66 -1L66.5 24L33.5 24Z M33.5 76L66.5 76L66 101L34 101Z" fill="url(#${p}br)"/>`;
    s += `<path d="M46.5 0V24M53.5 0V24M46.5 76V100M53.5 76V100" stroke="#5f666d" stroke-width="1.3"/>`;
    s += ears + `<rect x="83" y="46" width="5" height="8" rx="1.5" fill="url(#${p}po)"/>`;
    s += `<path d="${caseD}" fill="url(#${p}cs)"/>`;
    s += `<path d="${roundOct(C, C, 28.6, 27.6, 13.4, 8.4)}" fill="url(#${p}bz)"/>`;
    s += `<path d="${dialD}" fill="url(#${p}dl)"/>`;
    let st = ''; for (let y = 30; y < 72; y += 3.6) st += `M25 ${y}H75`;
    s += `<g clip-path="url(#${p}dc)">${path(st, '#000', 1.3, ' stroke-opacity="0.3"')}</g>`;
    s += bar(0, 20.5, 7, 3.6, '#f0f2f4') + bar(180, 20.5, 7, 3.6, '#f0f2f4') + bar(270, 20.5, 7, 3.6, '#f0f2f4');
    s += batonHand(H10, 12, 3.8, 2, '#f0f2f4', 'none', 0) + batonHand(M10, 18, 3, 2, '#f0f2f4', 'none', 0);
    return wrap(`<defs>${d}</defs>${s}`);
  }
  // integrated bracelet: brushed outer links, polished H-shaped centre links
  const cols: Col[] = [
    { w: 0.4, fill: `url(#${p}br)` },
    { w: 0.2, fill: `url(#${p}po)`, split: 2 },
    { w: 0.4, fill: `url(#${p}br)` },
  ];
  s += bracelet(26, -2, 33, 29.5, 6.4, cols, 0.7) + bracelet(74, 102, 33, 29.5, 6.4, cols, 0.7);
  // ears + crown tucked against the right ear
  s += `<rect x="83.6" y="46.4" width="4.4" height="7.2" rx="1.2" fill="url(#${p}po)" stroke="#5f666d" stroke-width="0.3"/>`;
  for (let i = 1; i < 5; i++) s += `<path d="M84.2 ${n2(46.4 + i * 1.44)}H87.6" stroke="#6b737a" stroke-width="0.3"/>`;
  s += ears;
  s += `<path d="M17 44.5L17 55.5M83 44.5L83 55.5" stroke="#ffffff" stroke-opacity="0.7" stroke-width="0.6"/>`;
  // case body
  s += `<path d="${caseD}" fill="url(#${p}cs)" stroke="#5f666d" stroke-width="0.35"/>`;
  // porthole bezel: horizontally satin-brushed top, polished bevels
  s += `<path d="${roundOct(C, C, 29.4, 28.4, 13.8, 8.8)}" fill="url(#${p}po)" stroke="#6a7178" stroke-width="0.3"/>`;
  s += `<path d="${roundOct(C, C, 28.5, 27.5, 13.4, 8.4)}" fill="url(#${p}bz)"/>`;
  s += `<path d="${roundOct(C, C, 24.4, 23.6, 11.8, 7.6)}" fill="url(#${p}po)" stroke="#8d949b" stroke-width="0.25"/>`;
  // dial with horizontal embossed bands
  s += `<path d="${dialD}" fill="url(#${p}dl)"/>`;
  let lines = '', hi = '';
  for (let y = 27.9; y < 73; y += 1.3) { lines += `M26 ${n2(y)}H74`; hi += `M26 ${n2(y + 0.45)}H74`; }
  s += `<g clip-path="url(#${p}dc)">${path(lines, '#05101f', 0.45, ' stroke-opacity="0.55"')}${path(hi, '#c4d6f0', 0.25, ' stroke-opacity="0.22"')}</g>`;
  s += path(tickD(60, 21.9, 21.0), '#e9eef5', 0.25);
  // applied batons (date at 3)
  for (let h = 0; h < 12; h++) { if (h === 3) continue; s += bar(h * 30, 20.4, h === 0 ? 6.2 : 5.6, h === 0 ? 2.1 : 1.75, LUME, WG, 0.5, C, C, 0.3); }
  s += `<rect x="64.2" y="48" width="4.4" height="4" fill="#ffffff" stroke="${WG}" stroke-width="0.4"/>` + digits('13', 66.4, 50, 2.4, 0, '#151515', 0.4);
  s += batonHand(H10, 13.4, 2.4, 2, WG, '#8d959c', 0.3, LUME, C, C, 1.3);
  s += batonHand(M10, 19.6, 2.0, 2, WG, '#8d959c', 0.3, LUME, C, C, 1.2);
  s += needle(214, 20.4, 5, 0.42, WG, C, C, circ(C, C - 17.2, 0.75, LUME));
  s += circ(C, C, 1.15, WG, ' stroke="#8d959c" stroke-width="0.3"');
  s += `<path d="${dialD}" fill="url(#${p}gl)"/>`;
  return wrap(`<defs>${d}</defs>${s}`);
}

// ================================================================ 5. Royal Oak
function octD(r: number, cx = C, cy = C) {
  // flat top: vertices at 22.5 + 45k degrees
  let d = '';
  for (let i = 0; i < 8; i++) { const [x, y] = pol(r, 22.5 + i * 45, cx, cy); d += `${i ? 'L' : 'M'}${x} ${y}`; }
  return d + 'Z';
}
function royaloak(mini: boolean) {
  const p = mini ? 'w-royaloak-m-' : 'w-royaloak-f-';
  let d = metalDefs(p) +
    rg(p + 'dl', [[0, '#3e64ad'], [0.6, '#24478c'], [1, '#132a5c']], 0.45, 0.42, 0.65) +
    lg(p + 'bz', [[0, '#c7ccd1'], [0.5, '#e9ecef'], [1, '#a7aeb5']], 0, 0, 1, 1) +
    `<pattern id="${p}tp" width="1.9" height="1.9" patternUnits="userSpaceOnUse" x="0.4" y="0.4"><rect width="1.9" height="1.9" fill="#0b1c42" fill-opacity="0.75"/><rect x="0.35" y="0.35" width="1.55" height="1.55" fill="#4f78c2" fill-opacity="0.5"/><rect x="0.6" y="0.6" width="1.3" height="1.3" fill="#20458e" fill-opacity="0.6"/></pattern>`;
  let s = '';
  const caseD = 'M28 22Q31 14 38 13L62 13Q69 14 72 22Q80 30 80.5 50Q80 70 72 78Q69 86 62 87L38 87Q31 86 28 78Q20 70 19.5 50Q20 30 28 22Z';
  if (mini) {
    s += `<path d="M34 -1L66 -1L67 20L33 20Z M33 80L67 80L66 101L34 101Z" fill="url(#${p}br)"/>`;
    s += `<path d="M45 0V20M55 0V20M45 80V100M55 80V100" stroke="#5f666d" stroke-width="1.4"/>`;
    s += `<path d="${caseD}" fill="url(#${p}cs)"/>`;
    s += `<rect x="79" y="45.5" width="6" height="9" rx="1.5" fill="url(#${p}po)"/>`;
    s += `<path d="${octD(31)}" fill="#4a4f55"/><path d="${octD(29.8)}" fill="url(#${p}bz)"/>`;
    for (let i = 0; i < 8; i++) { const [x, y] = pol(25.6, 22.5 + i * 45); s += circ(x, y, 2.2, '#f8f9fa', ' stroke="#6d747b" stroke-width="0.8"'); }
    s += circ(C, C, 21.5, `url(#${p}dl)`);
    s += circ(C, C, 21.5, `url(#${p}tp)`);
    s += batonHand(H10, 11.5, 3.8, 2, '#f0f2f4', 'none', 0) + batonHand(M10, 17.5, 3, 2, '#f0f2f4', 'none', 0);
    return wrap(`<defs>${d}</defs>${s}`);
  }
  // integrated, tapering bracelet: big brushed outer links with polished chamfers, small polished centre links
  const cols: Col[] = [
    { w: 0.38, fill: `url(#${p}br)`, edge: '#f2f4f6' },
    { w: 0.24, fill: `url(#${p}po)`, taper: 1 },
    { w: 0.38, fill: `url(#${p}br)`, edge: '#f2f4f6' },
  ];
  s += bracelet(24, -2, 34.5, 28, 6.2, cols, 0.75, '#2a2e33', 3.1) + bracelet(76, 102, 34.5, 28, 6.2, cols, 0.75, '#2a2e33', 3.1);
  // case
  s += `<path d="${caseD}" fill="url(#${p}cs)" stroke="#5f666d" stroke-width="0.35"/>`;
  s += `<path d="M30.5 23Q33 16 38.5 15.2L61.5 15.2Q67 16 69.5 23M30.5 77Q33 84 38.5 84.8L61.5 84.8Q67 84 69.5 77" fill="none" stroke="#ffffff" stroke-opacity="0.75" stroke-width="0.6"/>`;
  s += `<rect x="78.4" y="45.4" width="2.6" height="9.2" fill="url(#${p}br)"/>`;
  s += `<rect x="80.4" y="44.6" width="4.6" height="10.8" rx="1.2" fill="url(#${p}po)" stroke="#5f666d" stroke-width="0.3"/>`;
  for (let i = 1; i < 7; i++) s += `<path d="M80.9 ${n2(44.6 + i * 1.54)}H84.6" stroke="#6b737a" stroke-width="0.3"/>`;
  // gasket + octagonal bezel with 8 aligned hexagonal screws
  s += `<path d="${octD(31.6)}" fill="#3f4449" stroke="#2a2e33" stroke-width="0.3" stroke-linejoin="round"/>`;
  s += `<path d="${octD(30.4)}" fill="url(#${p}po)" stroke-linejoin="round"/>`;
  s += `<path d="${octD(29.4)}" fill="url(#${p}bz)"/>`;
  // satin brushing (radial-ish)
  s += path(tickD(160, 29, 23.4), '#ffffff', 0.18, ' stroke-opacity="0.35"');
  s += circ(C, C, 23.3, `url(#${p}po)`);
  for (let i = 0; i < 8; i++) {
    const [x, y] = pol(26.2, 22.5 + i * 45);
    let hex = '';
    for (let k = 0; k < 6; k++) { const [hx, hy] = pol(1.65, k * 60 + 30, x, y); hex += `${k ? 'L' : 'M'}${hx} ${hy}`; }
    s += circ(x, y, 2.1, '#8d949b');
    s += `<path d="${hex}Z" fill="url(#${p}po)" stroke="#5f666d" stroke-width="0.3"/>`;
  }
  // inner flange with minute track
  s += circ(C, C, 22.5, '#1a2f5e');
  s += path(tickD(60, 22.4, 21.5), '#dde6f5', 0.24);
  s += path(tickD(12, 22.4, 21.1), '#dde6f5', 0.45);
  // Tapisserie dial
  s += circ(C, C, 21, `url(#${p}dl)`);
  s += circ(C, C, 21, `url(#${p}tp)`);
  for (let h = 0; h < 12; h++) { if (h === 3) continue; s += bar(h * 30, 19.6, h === 0 ? 5.6 : 5, h === 0 ? 2.2 : 1.7, LUME, WG, 0.5, C, C, 0.3); }
  s += `<rect x="64.2" y="48" width="4.2" height="4" fill="#ffffff" stroke="${WG}" stroke-width="0.4"/>` + digits('13', 66.3, 50, 2.4, 0, '#151515', 0.4);
  s += batonHand(H10, 12.8, 2.5, 1.5, WG, '#8d959c', 0.3, LUME, C, C, 1.4);
  s += batonHand(M10, 19, 2.1, 1.5, WG, '#8d959c', 0.3, LUME, C, C, 1.3);
  s += circ(C, C, 1.1, WG, ' stroke="#8d959c" stroke-width="0.3"');
  s += circ(C, C, 21, `url(#${p}gl)`);
  return wrap(`<defs>${d}</defs>${s}`);
}

// ================================================================ 6. Speedmaster Moonwatch
function speedmaster(mini: boolean) {
  const p = mini ? 'w-speedmaster-m-' : 'w-speedmaster-f-';
  let d = metalDefs(p) +
    lg(p + 'bz', [[0, '#2a2b2d'], [0.5, '#0d0d0e'], [1, '#050505']], 0, 0, 1, 1) +
    rg(p + 'dl', [[0, '#1f2022'], [0.8, '#101112'], [1, '#08090a']], 0.45, 0.4, 0.65);
  // asymmetric case: right flank swells into crown guards
  const caseD = 'M50 18.6A31.4 31.4 0 0 0 50 81.4Q62 81.4 70 76Q78.5 70 81.5 60L84.6 58.6L84.6 41.4L81.5 40Q78.5 30 70 24Q62 18.6 50 18.6Z';
  const subs: [number, number][] = [[61.6, 50], [50, 61.6], [38.4, 50]];
  let s = '';
  // lyre lugs
  const lugs = () => {
    let t = '';
    for (const flip of [false, true]) {
      const y = (v: number) => (flip ? 100 - v : v);
      t += `<path d="M30.8 ${y(32)}Q31.2 ${y(22)} 33 ${y(13.5)}Q34 ${y(12.4)} 36 ${y(13)}L37.6 ${y(13.6)}Q36.4 ${y(20)} 37.2 ${y(26)}Z" fill="url(#${p}cs)" stroke="#5f666d" stroke-width="0.3"/>`;
      t += `<path d="M69.2 ${y(32)}Q68.8 ${y(22)} 67 ${y(13.5)}Q66 ${y(12.4)} 64 ${y(13)}L62.4 ${y(13.6)}Q63.6 ${y(20)} 62.8 ${y(26)}Z" fill="url(#${p}cs)" stroke="#5f666d" stroke-width="0.3"/>`;
      t += `<path d="M33.6 ${y(14.5)}Q32.6 ${y(22)} 32.4 ${y(29)}M66.4 ${y(14.5)}Q67.4 ${y(22)} 67.6 ${y(29)}" stroke="#ffffff" stroke-opacity="0.8" stroke-width="0.6" fill="none"/>`;
    }
    return t;
  };
  if (mini) {
    s += `<rect x="36" y="-1" width="28" height="102" fill="url(#${p}br)"/>`;
    s += `<path d="M45 0V100M55 0V100" stroke="#f4f6f8" stroke-width="1.4"/>`;
    s += lugs();
    for (const a of [58, 122]) s += bar(a, 37.2, 6, 4.6, `url(#${p}po)`);
    s += `<rect x="83" y="45" width="6" height="10" rx="2" fill="url(#${p}po)"/>`;
    s += `<path d="${caseD}" fill="url(#${p}cs)"/>`;
    s += circ(C, C, 30.3, '#0c0c0d');
    s += path(tickAngles([43, 90, 180, 270], 30, 26.5), '#e9e9e9', 2);
    s += circ(C, C, 24.5, '#141516', ' stroke="#5a5c60" stroke-width="0.8"');
    for (const [x, y] of subs) s += circ(x, y, 7, '#0a0a0b', ' stroke="#d9d9d9" stroke-width="1.2"');
    s += batonHand(H10, 12.5, 3.6, 2, '#f4f4f0', 'none', 0) + batonHand(M10, 20, 3, 2, '#f4f4f0', 'none', 0);
    return wrap(`<defs>${d}</defs>${s}`);
  }
  const sCols: Col[] = [
    { w: 0.31, fill: `url(#${p}br)` }, { w: 0.12, fill: `url(#${p}po)`, taper: 1 }, { w: 0.14, fill: `url(#${p}br)` },
    { w: 0.12, fill: `url(#${p}po)`, taper: 1 }, { w: 0.31, fill: `url(#${p}br)` },
  ];
  s += bracelet(30, -2, 28.5, 27, 5.2, sCols, 0.45, '#2a2e33', 2.6) + bracelet(70, 102, 28.5, 27, 5.2, sCols, 0.45, '#2a2e33', 2.6);
  s += lugs();
  // pushers at 2 and 4, crown at 3 sitting between the guards
  for (const a of [57, 123]) {
    s += bar(a, 34.8, 4, 2.6, `url(#${p}br)`, '#5f666d', 0.3);
    s += bar(a, 37.4, 2.8, 4.4, `url(#${p}po)`, '#5f666d', 0.3, C, C, 1);
  }
  s += `<rect x="83.8" y="45" width="5.2" height="10" rx="1.4" fill="url(#${p}po)" stroke="#5f666d" stroke-width="0.3"/>`;
  for (let i = 1; i < 7; i++) s += `<path d="M84.3 ${n2(45 + i * 1.43)}H88.6" stroke="#6b737a" stroke-width="0.3"/>`;
  s += `<path d="${caseD}" fill="url(#${p}cs)" stroke="#5f666d" stroke-width="0.35"/>`;
  s += `<path d="M81 41.6Q79 33 72 26.5M81 58.4Q79 67 72 73.5" stroke="#ffffff" stroke-opacity="0.75" stroke-width="0.7" fill="none"/>`;
  // aluminium tachymeter bezel
  s += circ(C, C, 30.7, `url(#${p}bz)`, ' stroke="#c9cdd1" stroke-width="0.6"');
  const TW = '#ecebe6';
  const fine = [...range(500, 300, -20), ...range(290, 200, -10), ...range(195, 100, -5), ...range(98, 60, -2)];
  s += path(tachTicks(fine, 29.9, 28.7), TW, 0.28);
  const nums = [500, 400, 300, 250, 200, 170, 150, 130, 110, 100, 90, 80, 70];
  s += path(tachTicks([...nums, 60], 29.9, 28), TW, 0.5);
  for (const v of nums) { const [x, y] = pol(26.5, tachDeg(v) + (v === 500 ? -1.6 : v === 400 ? 1.6 : 0)); s += digits(String(v), x, y, 1.85, tachDeg(v) + (v === 500 ? -1.5 : v === 400 ? 1.5 : 0), TW, 0.36); }
  { const [x, y] = pol(26.5, 0); s += digits('60', x, y, 1.85, 0, TW, 0.36); }
  { const [x, y] = pol(28.4, tachDeg(90)); s += circ(x, y, 0.55, TW); }
  // stepped black dial
  s += circ(C, C, 24.6, '#2a2b2d');
  s += circ(C, C, 24.1, `url(#${p}dl)`);
  s += path(tickD(300, 23.9, 23.2, (i) => i % 5 !== 0), '#e8e8e4', 0.13);
  s += path(tickD(60, 23.9, 22.6), '#e8e8e4', 0.3);
  s += circ(C, C, 21.9, 'none', ' stroke="#000" stroke-opacity="0.6" stroke-width="0.3"');
  for (let h = 0; h < 12; h++) { const short = h % 3 === 0 && h !== 0; s += bar(h * 30, 21.6, short ? 2.4 : 4.6, 1.5, LUME); }
  s += subdial(subs[0][0], subs[0][1], 6.8, '#0b0b0c', '#3a3b3e', '#e8e8e4', 30, 3, 0, '#f2f2ee');
  s += subdial(subs[1][0], subs[1][1], 6.8, '#0b0b0c', '#3a3b3e', '#e8e8e4', 12, 3, 0, '#f2f2ee');
  s += subdial(subs[2][0], subs[2][1], 6.8, '#0b0b0c', '#3a3b3e', '#e8e8e4', 60, 15, 252, '#f2f2ee');
  s += batonHand(H10, 13, 2.2, 2.6, '#f4f4f0', '#9aa0a6', 0.3, LUME, C, C, 1.1);
  s += batonHand(M10, 21, 1.7, 2.6, '#f4f4f0', '#9aa0a6', 0.3, LUME, C, C, 1);
  s += needle(0, 23, 6, 0.45, '#f4f4f0', C, C, `<rect x="49.25" y="${C - 20}" width="1.5" height="3.6" fill="${LUME}"/>` + circ(C, C + 5, 0.9, '#f4f4f0'));
  s += circ(C, C, 1.1, '#f4f4f0');
  s += circ(C, C, 24.1, `url(#${p}gl)`);
  return wrap(`<defs>${d}</defs>${s}`);
}

// ---------------------------------------------------------------- registry
const mk = (id: WatchId, name: string, color: string, fn: (mini: boolean) => string): Watch => {
  let full: string | undefined, small: string | undefined;
  return { id, name, color, svg: () => (full ??= fn(false)), mini: () => (small ??= fn(true)) };
};

export const WATCHES: Watch[] = [
  mk('hulk', 'Submariner "Hulk"', '#1f8a3e', hulk),
  mk('daytona', 'Daytona "Panda"', '#ecebe6', daytona),
  mk('journe', 'Chronomètre Bleu', '#1e3f86', journe),
  mk('nautilus', 'Nautilus 5711', '#2f4d78', nautilus),
  mk('royaloak', 'Royal Oak 15202', '#24478c', royaloak),
  mk('speedmaster', 'Speedmaster Moonwatch', '#3a3d42', speedmaster),
];

const IDS = new Set<string>(WATCHES.map((w) => w.id));
export const isWatch = (s: unknown): s is WatchId => typeof s === 'string' && IDS.has(s);
export function watch(id: string): Watch | undefined {
  return WATCHES.find((w) => w.id === id);
}
