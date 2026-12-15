// Hand-drawn, layered SVG avatars for the Pepe Hold'em theme: a base character (several Pepe variants plus
// Brett, Andy and Landwolf) with optional hat, glasses and outfit. Original vector drawings made for this
// project, not traced or copied from Matt Furie's artwork.
// Unofficial fan tribute. Boy's Club characters © Matt Furie. Not affiliated.

import { WATCHES as WATCH_LIST, watch as watchById } from './watches';

export type Mood = 'normal' | 'happy' | 'sad';
export const WATCHES = WATCH_LIST;
type Expr = Mood | 'smug';

const INK = '#15130d';
const SW = 2.8;
const BTC = '#f7931a';
const r1 = (n: number) => Math.round(n * 10) / 10;
const pt = (cx: number, cy: number, r: number, deg: number) => [r1(cx + r * Math.cos((deg * Math.PI) / 180)), r1(cy + r * Math.sin((deg * Math.PI) / 180))];
const stroke = (w = SW) => `stroke="${INK}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"`;

/** Eyelid: the part of the eye circle above the chord between angles aL (left) and aR (right), SVG y-down degrees. */
function lid(cx: number, cy: number, r: number, aL: number, aR: number, fill: string) {
  const [x1, y1] = pt(cx, cy, r, aL), [x2, y2] = pt(cx, cy, r, aR);
  const span = (((aR + 360 - aL) % 360) + 360) % 360;
  return `<path d="M${x1} ${y1} A${r} ${r} 0 ${span > 180 ? 1 : 0} 1 ${x2} ${y2} Z" fill="${fill}" ${stroke(SW * 0.85)}/>`;
}

interface EyeOpt { bump?: number; ball?: number; look?: number; lidL?: number; lidR?: number }
/** A Furie-style bulging eye: socket bump in skin color, white eyeball, pupil, heavy lid. */
function eye(cx: number, cy: number, skin: string, ex: Expr, side: 'l' | 'r', o: EyeOpt = {}) {
  const bump = o.bump ?? 13, ball = o.ball ?? 9.5;
  let look = o.look ?? 2.5;
  let s = `<circle cx="${cx}" cy="${cy}" r="${bump}" fill="${skin}" ${stroke()}/>`;
  if (ex === 'happy') {
    s += `<path d="M${cx - ball} ${cy + 1} Q${cx} ${cy + ball * 0.8} ${cx + ball} ${cy + 1}" fill="none" ${stroke(SW * 1.05)}/>`;
    return s;
  }
  s += `<circle cx="${cx}" cy="${cy + 1}" r="${ball}" fill="#fbfbf5" ${stroke(SW * 0.8)}/>`;
  if (ex === 'smug') look = ball * 0.45;
  const py = ex === 'sad' ? cy + ball * 0.5 : cy + ball * 0.38;
  s += `<circle cx="${r1(cx + look)}" cy="${r1(py)}" r="${r1(ball * 0.42)}" fill="${INK}"/>`;
  s += `<circle cx="${r1(cx + look - 1.2)}" cy="${r1(py - 1.3)}" r="1.1" fill="#fff"/>`;
  let aL = o.lidL ?? 176, aR = o.lidR ?? 4;
  if (ex === 'sad') { if (side === 'l') { aL = 160; aR = -22; } else { aL = 202; aR = 20; } }
  if (ex === 'smug') { aL += 14; aR -= 14; }
  s += lid(cx, cy + 1, ball + 0.6, aL, aR, skin);
  if (ex === 'sad' && side === 'r') s += `<path d="M${cx + 3} ${cy + ball + 2} q-2.6 4.5 0 6.4 q2.6 -1.9 0 -6.4z" fill="#7cc7ff" ${stroke(1.2)}/>`;
  return s;
}

// ---------------- base characters ----------------
interface Anchors { eyeL: [number, number]; eyeR: [number, number]; ball: number; /** y of the head's top edge at center */ top: number; /** head half-width at hat level */ half: number; chin: number }
interface BaseDef {
  id: string; name: string; group: 'Pepe' | 'Crew'; color: string; bg: string; shirt: string;
  /** default expression when the game mood is 'normal' */
  expr: Expr;
  a: Anchors;
  head(ex: Expr): string;
}

function frogHead(skin: string, shade: string, lips: string, ex: Expr, sparkle = false) {
  let s = `<path d="M14 58 C12 40 30 33 50 34 C72 33 90 40 88 58 C87 74 72 84 50 84 C28 84 15 74 14 58 Z" fill="${skin}" ${stroke()}/>`;
  s += `<path d="M20 66 C24 76 34 80 44 81" fill="none" stroke="${shade}" stroke-width="3" stroke-linecap="round" opacity="0.7"/>`;
  s += eye(34, 37, skin, ex, 'l', { bump: 14, ball: 10.5, look: 3 });
  s += eye(63, 36, skin, ex, 'r', { bump: 14, ball: 10.5, look: 3 });
  s += `<circle cx="47" cy="55" r="1.3" fill="${INK}"/><circle cx="54" cy="54.6" r="1.3" fill="${INK}"/>`;
  if (ex === 'happy') {
    s += `<path d="M20 61 C30 74 70 76 84 60 C80 72 66 79 50 79 C34 79 24 72 20 61 Z" fill="${lips}" ${stroke()}/>`;
    s += `<path d="M24 64 C36 72 66 73 80 63" fill="none" ${stroke(1.8)}/>`;
  } else if (ex === 'sad') {
    s += `<path d="M22 73 C30 63 68 62 82 73 C74 69 64 68 52 68 C40 68 30 69 22 73 Z" fill="${lips}" ${stroke()}/>`;
  } else if (ex === 'smug') {
    s += `<path d="M22 66 C36 69 60 68 86 56 C84 66 70 72 54 73 C40 74 28 71 22 66 Z" fill="${lips}" ${stroke()}/>`;
    s += `<path d="M25 67.5 C40 70 62 68 82 59" fill="none" ${stroke(1.8)}/>`;
  } else {
    s += `<path d="M19 64 C32 68 62 69 85 61 C82 69 68 73 52 73.5 C38 74 26 71 19 64 Z" fill="${lips}" ${stroke()}/>`;
    s += `<path d="M22 65.5 C36 69.5 62 70 82 63" fill="none" ${stroke(1.8)}/>`;
  }
  if (sparkle) s += `<path d="M84 24 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2z M14 28 l1.4 3.5 3.5 1.4 -3.5 1.4 -1.4 3.5 -1.4 -3.5 -3.5 -1.4 3.5 -1.4z" fill="#fff6c8" ${stroke(1)}/>`;
  if (ex === 'happy' && skin === '#6cbf45') s += `<ellipse cx="24" cy="58" rx="4" ry="2.4" fill="#ff8c7a" opacity="0.55"/><ellipse cx="78" cy="56" rx="4" ry="2.4" fill="#ff8c7a" opacity="0.55"/>`;
  return s;
}
const FROG_A: Anchors = { eyeL: [34, 38], eyeR: [63, 37], ball: 10.5, top: 23, half: 34, chin: 84 };
const PEPE = '#6cbf45', PEPE_D = '#4e9a33', LIPS = '#c75a3e';

const BRETT = '#5ab4ec', BRETT_D = '#3b8fc6';
function brettHead(ex: Expr) {
  let s = `<path d="M16 56 C16 30 32 22 50 22 C68 22 84 30 84 56 C84 74 70 85 50 85 C30 85 16 74 16 56 Z" fill="${BRETT}" ${stroke()}/>`;
  s += `<path d="M24 70 C30 79 40 82 48 82" fill="none" stroke="${BRETT_D}" stroke-width="3" stroke-linecap="round" opacity="0.7"/>`;
  s += eye(36, 45, BRETT, ex, 'l', { bump: 11.5, ball: 9, look: 2, lidL: 190, lidR: -10 });
  s += eye(64, 45, BRETT, ex, 'r', { bump: 11.5, ball: 9, look: 2, lidL: 190, lidR: -10 });
  s += `<circle cx="47" cy="59" r="1.2" fill="${INK}"/><circle cx="53" cy="59" r="1.2" fill="${INK}"/>`;
  if (ex === 'sad') s += `<path d="M32 75 C40 68 60 68 68 75" fill="none" ${stroke()}/>`;
  else if (ex === 'happy') s += `<path d="M28 64 C34 80 66 80 72 64 Z" fill="#2a1414" ${stroke()}/><path d="M38 72 C44 76 56 76 62 72 C58 77 42 77 38 72 Z" fill="#e07a7a"/>`;
  else s += `<path d="M28 66 C36 75 62 75 72 64" fill="none" ${stroke()}/><path d="M70 61 L74 66" ${stroke(2)}/>`;
  return s;
}

const ANDY = '#eea25a', ANDY_D = '#b86a2c', MUZZLE = '#f8d6a8';
function andyHead(ex: Expr) {
  const earL = ex === 'sad' ? 'M24 34 C10 40 6 64 14 78 C20 80 26 70 28 54 Z' : 'M26 30 C10 34 6 58 14 72 C21 75 27 64 30 50 Z';
  const earR = ex === 'sad' ? 'M76 34 C90 40 94 64 86 78 C80 80 74 70 72 54 Z' : 'M74 30 C90 34 94 58 86 72 C79 75 73 64 70 50 Z';
  let s = `<path d="${earL}" fill="${ANDY_D}" ${stroke()}/><path d="${earR}" fill="${ANDY_D}" ${stroke()}/>`;
  s += `<path d="M24 50 C24 30 36 22 50 22 C64 22 76 30 76 50 C76 70 66 84 50 84 C34 84 24 70 24 50 Z" fill="${ANDY}" ${stroke()}/>`;
  s += `<path d="M34 60 C34 52 42 50 50 50 C58 50 66 52 66 60 C66 72 58 80 50 80 C42 80 34 72 34 60 Z" fill="${MUZZLE}" ${stroke(SW * 0.85)}/>`;
  s += eye(39, 40, ANDY, ex, 'l', { bump: 10, ball: 8, look: 1.5, lidL: 172, lidR: 8 });
  s += eye(61, 40, ANDY, ex, 'r', { bump: 10, ball: 8, look: 1.5, lidL: 172, lidR: 8 });
  s += `<path d="M43 56 C43 52 57 52 57 56 C57 60 53 62 50 62 C47 62 43 60 43 56 Z" fill="${INK}"/><ellipse cx="47.5" cy="55" rx="2.2" ry="1.2" fill="#fff" opacity="0.6"/>`;
  s += `<path d="M50 62 L50 67" ${stroke(2)}/>`;
  if (ex === 'happy') s += `<path d="M40 67 C44 72 56 72 60 67" fill="none" ${stroke(2.4)}/><path d="M46 70 C46 79 54 79 54 70 Z" fill="#e86a7a" ${stroke(2)}/>`;
  else if (ex === 'sad') s += `<path d="M41 74 C45 69 55 69 59 74" fill="none" ${stroke(2.4)}/>`;
  else s += `<path d="M41 68 C45 72 55 72 59 68" fill="none" ${stroke(2.4)}/>`;
  return s;
}

const WOLF = '#a5835f', WOLF_D = '#6e5236', WOLF_L = '#e8d4b4';
function wolfHead(ex: Expr) {
  const tilt = ex === 'sad' ? 8 : 0;
  let s = `<path d="M24 42 L${22 - tilt} ${12 + tilt} L42 30 Z" fill="${WOLF}" ${stroke()}/><path d="M28 36 L${26 - tilt} ${19 + tilt} L37 31 Z" fill="#e7a38f"/>`;
  s += `<path d="M76 42 L${78 + tilt} ${12 + tilt} L58 30 Z" fill="${WOLF}" ${stroke()}/><path d="M72 36 L${74 + tilt} ${19 + tilt} L63 31 Z" fill="#e7a38f"/>`;
  s += `<path d="M20 52 C20 34 34 28 50 28 C66 28 80 34 80 52 L86 60 L78 62 L84 70 L74 70 L76 79 L64 76 C60 82 40 82 36 76 L24 79 L26 70 L16 70 L22 62 L14 60 Z" fill="${WOLF}" ${stroke()}/>`;
  s += `<path d="M44 31 L46 36 M50 30 L50 35 M56 31 L54 36" stroke="${WOLF_D}" stroke-width="1.8" stroke-linecap="round"/>`;
  s += `<path d="M36 58 C36 50 44 48 50 48 C56 48 64 50 64 58 C64 70 58 76 50 76 C42 76 36 70 36 58 Z" fill="${WOLF_L}" ${stroke(SW * 0.85)}/>`;
  s += eye(38, 44, WOLF, ex, 'l', { bump: 9.5, ball: 7.5, look: 1.5, lidL: 168, lidR: 2 });
  s += eye(62, 44, WOLF, ex, 'r', { bump: 9.5, ball: 7.5, look: 1.5, lidL: 178, lidR: 12 });
  if (ex !== 'happy') s += `<path d="M30 34 L44 37 M70 34 L56 37" ${stroke(2.4)}/>`;
  s += `<path d="M44 56 C44 52 56 52 56 56 C56 59 53 61 50 61 C47 61 44 59 44 56 Z" fill="${INK}"/>`;
  if (ex === 'happy') s += `<path d="M40 64 C44 72 56 72 60 64 Z" fill="#3a1010" ${stroke(2.2)}/><path d="M43 64 L45 68 L47 64 M53 64 L55 68 L57 64" fill="#fff" ${stroke(0.8)}/>`;
  else if (ex === 'sad') s += `<path d="M42 70 C46 65 54 65 58 70" fill="none" ${stroke(2.4)}/>`;
  else s += `<path d="M42 66 C46 69 52 69 58 64" fill="none" ${stroke(2.4)}/><path d="M54 66 L55 69.5 L57 65.5" fill="#fff" ${stroke(0.8)}/>`;
  return s;
}

// Carnivore: a thick-cut seared rib steak seen from above, showing the cut's shape: a big round "eye", the cap
// curling around it behind a fat seam, a tapering tail, the bone-side notch, fat rim, marbling and grill marks.
const MEAT = '#a3402a', CAP = '#c9643c', CRUST = '#5e2412', FAT = '#f3e0bd', FAT_S = '#d6a064';
const STEAK = 'M13 56 C11 38 27 26 47 26 C64 25 81 30 89 43 C96 53 94 65 89 73 C85 80 81 90 72 90 C66 89 62 82 58 78 C52 74 46 76 40 80 C32 86 19 83 14 72 C12 67 13 62 13 56 Z';
const INNER = 'translate(51 55) scale(0.87) translate(-51 -55)';
/** The seared steak itself (no face): also baked into the 3D model's texture. */
function steakBody() {
  let s = `<g transform="translate(50 56) scale(0.88) translate(-50 -56)">`;
  s += `<defs><clipPath id="cv-meat"><path d="${STEAK}" transform="${INNER}"/></clipPath></defs>`;
  // thick-cut side wall, then the fat rim on top
  s += `<path d="${STEAK}" transform="translate(0 5)" fill="${CRUST}" ${stroke()}/>`;
  s += `<path d="M16 76 C24 86 34 86 40 84" transform="translate(0 2)" fill="none" stroke="${FAT_S}" stroke-width="1.6" opacity="0.7"/>`;
  s += `<path d="${STEAK}" fill="${FAT}" ${stroke()}/>`;
  s += `<path d="${STEAK}" fill="none" stroke="${FAT_S}" stroke-width="2.6" opacity="0.6" transform="translate(51 55) scale(0.935) translate(-51 -55)"/>`;
  // seared meat
  s += `<path d="${STEAK}" transform="${INNER}" fill="${MEAT}" stroke="${CRUST}" stroke-width="1.4"/>`;
  s += `<g clip-path="url(#cv-meat)">`;
  // the cap wraps the top and right of the eye, behind a fat seam
  const seam = 'M14 50 C22 37 40 33 56 34 C72 35 82 44 84 56 C85 64 82 72 76 80';
  s += `<path d="${seam} L100 100 L100 0 L0 0 L0 50 Z" fill="${CAP}"/>`;
  s += `<path d="${seam}" fill="none" stroke="${FAT}" stroke-width="4.6" stroke-linecap="round"/>`;
  s += `<path d="M24 38 C36 31 54 29 70 33 M86 50 C88 58 87 66 83 72" fill="none" stroke="${FAT}" stroke-width="1.2" opacity="0.65" stroke-linecap="round"/>`;
  // marbling through the eye
  s += `<g fill="none" stroke="${FAT}" stroke-linecap="round" opacity="0.8">`;
  s += `<path d="M18 62 c3 -2 6 1 9 -1 s5 -3 8 0" stroke-width="1.4"/><path d="M60 74 c2 -2 4 0 6 -1" stroke-width="1.2"/>`;
  s += `<path d="M22 72 c3 1 5 -1 8 0" stroke-width="1.1"/><path d="M44 76 c2 -1 4 0 6 -1" stroke-width="1"/><path d="M70 62 c1 2 0 4 1 6" stroke-width="1.1"/>`;
  s += `<path d="M28 54 l2.5 -1 M68 52 l2 1.5 M36 69 l2 -1 M54 70 l2 1 M78 46 l1.5 2" stroke-width="1.5"/>`;
  // fine flecks: this cut is all about the marbling
  const fl = [[20, 56], [24, 66], [30, 76], [42, 72], [50, 80], [56, 68], [64, 70], [70, 58], [74, 66], [26, 60], [46, 44], [34, 44], [62, 42], [52, 40], [18, 68], [66, 78], [40, 64], [58, 62]];
  s += `<path d="${fl.map(([x, y], i) => `M${x} ${y} l${1 + (i % 3)} ${(i % 2 ? -1 : 1) * 0.8}`).join(' ')}" stroke-width="1.1" opacity="0.85"/></g>`;
  // grill marks: bold one way, faint crosshatch
  s += `<g stroke="#2a110a" stroke-width="4.2" stroke-linecap="round" opacity="0.55">`;
  for (const x of [4, 22, 40, 58, 76]) s += `<path d="M${x} 94 L${x + 26} 18"/>`;
  s += `</g><g stroke="#2a110a" stroke-width="2.8" stroke-linecap="round" opacity="0.26">`;
  for (const x of [-6, 16, 38, 60]) s += `<path d="M${x} 28 L${x + 48} 94"/>`;
  s += `</g></g>`;
  s += `<path d="M24 42 C30 36 38 33 46 32" fill="none" stroke="#ffd2a0" stroke-width="1.6" stroke-linecap="round" opacity="0.5"/></g>`;
  return s;
}
/** Standalone SVG of Carnivore's steak (viewBox 0 0 100 100, transparent), for texture baking. */
export function steakSkinSvg() { return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${steakBody()}</svg>`; }
/** The steak outline path in the same viewBox, before the 0.88 scale about (50, 56) that steakSkinSvg applies. */
export const STEAK_PATH = STEAK;
function steakHead(ex: Expr) {
  let s = steakBody();
  // face: eyes on the eye of the steak, the fat kernel for a nose
  s += eye(37, 51, MEAT, ex, 'l', { bump: 9.5, ball: 7.6, look: 2, lidL: 186, lidR: -6 });
  s += eye(60, 51, MEAT, ex, 'r', { bump: 9.5, ball: 7.6, look: 2, lidL: 186, lidR: -6 });
  s += `<path d="M45 62 C45 58 53 58 53 62 C53 65 49 66 47.5 65.6 C46 65.2 45 64 45 62 Z" fill="${FAT}" stroke="${FAT_S}" stroke-width="1"/>`;
  if (ex === 'happy') s += `<path d="M33 67 C38 80 62 80 67 66 Z" fill="#3a1410" ${stroke()}/><path d="M41 74 C46 77 54 77 59 73 C56 78 44 78 41 74 Z" fill="#e57d7d"/>`;
  else if (ex === 'sad') s += `<path d="M37 76 C43 70 57 70 63 76" fill="none" ${stroke()}/>`;
  else s += `<path d="M33 69 C40 77 58 77 67 67" fill="none" ${stroke()}/><path d="M65 64 L69 69" ${stroke(2)}/>`;
  return s;
}

export const BASES: BaseDef[] = [
  { id: 'pepe', name: 'Classic Pepe', group: 'Pepe', color: PEPE, bg: '#1f3354', shirt: '#3f73d6', expr: 'normal', a: FROG_A, head: (e) => frogHead(PEPE, PEPE_D, LIPS, e) },
  { id: 'smug', name: 'Smug Pepe', group: 'Pepe', color: PEPE, bg: '#3b2350', shirt: '#2c2c3a', expr: 'smug', a: FROG_A, head: (e) => frogHead(PEPE, PEPE_D, LIPS, e) },
  { id: 'feels', name: 'Feels Pepe', group: 'Pepe', color: '#7fbf5f', bg: '#24364a', shirt: '#6a7fa8', expr: 'sad', a: FROG_A, head: (e) => frogHead('#7fbf5f', '#5b9a42', '#b56a55', e) },
  { id: 'comfy', name: 'Comfy Pepe', group: 'Pepe', color: PEPE, bg: '#4a2c1c', shirt: '#d9a066', expr: 'happy', a: FROG_A, head: (e) => frogHead(PEPE, PEPE_D, LIPS, e) },
  { id: 'btc', name: 'Bitcoin Pepe', group: 'Pepe', color: PEPE, bg: '#3a2206', shirt: BTC, expr: 'smug', a: FROG_A, head: (e) => frogHead(PEPE, PEPE_D, LIPS, e) },
  { id: 'rare', name: 'Rare Pepe', group: 'Pepe', color: '#e6bd3a', bg: '#2a1f45', shirt: '#7b3fc4', expr: 'normal', a: FROG_A, head: (e) => frogHead('#e6bd3a', '#b8901f', '#c2452f', e, true) },
  { id: 'brett', name: 'Brett', group: 'Crew', color: BRETT, bg: '#4a2a12', shirt: '#e8473a', expr: 'normal', a: { eyeL: [36, 46], eyeR: [64, 46], ball: 9, top: 22, half: 32, chin: 85 }, head: brettHead },
  { id: 'andy', name: 'Andy', group: 'Crew', color: ANDY, bg: '#1d2f4a', shirt: '#3aa167', expr: 'normal', a: { eyeL: [39, 41], eyeR: [61, 41], ball: 8, top: 22, half: 26, chin: 84 }, head: andyHead },
  { id: 'carnivore', name: 'Carnivore', group: 'Crew', color: '#a8432a', bg: '#1f2a33', shirt: '#33577d', expr: 'normal', a: { eyeL: [37, 51], eyeR: [60, 51], ball: 7.6, top: 31, half: 31, chin: 86 }, head: steakHead },
  { id: 'landwolf', name: 'Landwolf', group: 'Crew', color: WOLF, bg: '#3a1f2c', shirt: '#c9302c', expr: 'normal', a: { eyeL: [38, 45], eyeR: [62, 45], ball: 7.5, top: 28, half: 30, chin: 80 }, head: wolfHead },
];

// ---------------- accessories ----------------
interface Acc { id: string; name: string; draw(a: Anchors, base: BaseDef): string }

export const HATS: Acc[] = [
  { id: 'cap', name: 'Cap', draw: (a) => { const y = a.top + 5, w = a.half + 2; return `<path d="M${50 - w} ${y} C${50 - w} ${y - 22} ${50 + w} ${y - 22} ${50 + w} ${y} Z" fill="#d93a2f" ${stroke()}/><path d="M${50 + w - 6} ${y} C${50 + w + 8} ${y - 2} ${50 + w + 16} ${y + 1} ${50 + w + 18} ${y + 4} L${50 + w - 6} ${y + 4} Z" fill="#a82820" ${stroke()}/><circle cx="50" cy="${y - 16}" r="2" fill="${INK}"/>`; } },
  { id: 'beanie', name: 'Beanie', draw: (a) => { const y = a.top + 7, w = a.half + 1; return `<path d="M${50 - w} ${y} C${50 - w} ${y - 26} ${50 + w} ${y - 26} ${50 + w} ${y} Z" fill="#e0533d" ${stroke()}/><path d="M${50 - w} ${y - 6} h${2 * w} v7 h-${2 * w} Z" fill="#f4ead2" ${stroke()}/><circle cx="50" cy="${y - 25}" r="5" fill="#f4ead2" ${stroke()}/><path d="M${50 - w / 2} ${y - 14} v6 M50 ${y - 16} v8 M${50 + w / 2} ${y - 14} v6" stroke="#b13a28" stroke-width="2"/>`; } },
  { id: 'crown', name: 'Crown', draw: (a) => { const y = a.top + 4, w = Math.min(a.half, 26); return `<path d="M${50 - w} ${y} L${50 - w - 2} ${y - 20} L${50 - w / 2} ${y - 9} L50 ${y - 24} L${50 + w / 2} ${y - 9} L${50 + w + 2} ${y - 20} L${50 + w} ${y} Z" fill="#f2c230" ${stroke()}/><circle cx="50" cy="${y - 6}" r="3" fill="#d93a2f" ${stroke(1.2)}/><circle cx="${50 - w / 1.6}" cy="${y - 5}" r="2.2" fill="#3f73d6" ${stroke(1)}/><circle cx="${50 + w / 1.6}" cy="${y - 5}" r="2.2" fill="#3f73d6" ${stroke(1)}/>`; } },
  { id: 'cowboy', name: 'Cowboy', draw: (a) => { const y = a.top + 4, w = a.half + 14; return `<path d="M${50 - w} ${y} C${50 - w + 6} ${y + 6} ${50 + w - 6} ${y + 6} ${50 + w} ${y} C${50 + w - 10} ${y - 2} ${50 - w + 10} ${y - 2} ${50 - w} ${y} Z" fill="#9a6232" ${stroke()}/><path d="M${50 - 20} ${y} C${50 - 22} ${y - 24} ${50 - 6} ${y - 18} 50 ${y - 22} C${50 + 6} ${y - 18} ${50 + 22} ${y - 24} ${50 + 20} ${y} Z" fill="#b5773d" ${stroke()}/><path d="M${50 - 20} ${y - 4} h40" stroke="#5a3418" stroke-width="3.2"/>`; } },
  { id: 'pirate', name: 'Pirate hat', draw: (a) => { const y = a.top + 6, w = a.half + 10; return `<path d="M${50 - w} ${y - 2} C${50 - w + 4} ${y - 18} ${50 - 14} ${y - 30} 50 ${y - 26} C${50 + 14} ${y - 30} ${50 + w - 4} ${y - 18} ${50 + w} ${y - 2} C${50 + 16} ${y - 8} ${50 - 16} ${y - 8} ${50 - w} ${y - 2} Z" fill="#1b1b22" ${stroke()}/><path d="M${50 - w + 3} ${y - 4} C${50 - 16} ${y - 10} ${50 + 16} ${y - 10} ${50 + w - 3} ${y - 4}" fill="none" stroke="#d4a82a" stroke-width="2"/><circle cx="50" cy="${y - 17}" r="4.2" fill="#f4f1ea" ${stroke(1)}/><circle cx="48.4" cy="${y - 17.6}" r="1" fill="${INK}"/><circle cx="51.6" cy="${y - 17.6}" r="1" fill="${INK}"/><path d="M44 ${y - 11} L56 ${y - 7} M56 ${y - 11} L44 ${y - 7}" stroke="#f4f1ea" stroke-width="2" stroke-linecap="round"/>`; } },
  { id: 'snapback', name: '₿ Snapback', draw: (a) => { const y = a.top + 5, w = a.half + 2; return `<path d="M${50 - w} ${y} C${50 - w} ${y - 22} ${50 + w} ${y - 22} ${50 + w} ${y} Z" fill="#1d1d24" ${stroke()}/><path d="M${50 - w - 2} ${y} h${2 * w + 4} v4 h-${2 * w + 4} Z" fill="${BTC}" ${stroke()}/><circle cx="50" cy="${y - 10}" r="7" fill="${BTC}" ${stroke(1.6)}/><path d="M47.6 ${y - 14.5} v9 M50.4 ${y - 14.5} v9 M46.5 ${y - 13} h4.5 c2.6 0 2.6 3.2 0 3.2 h-4.5 h5 c2.8 0 2.8 3.4 0 3.4 h-5" fill="none" stroke="#fff" stroke-width="1.4"/>`; } },
];

export const GLASSES: Acc[] = [
  { id: 'shades', name: 'Shades', draw: (a) => { const [l, r] = [a.eyeL, a.eyeR], b = a.ball + 2; return `<path d="M${l[0] - b} ${l[1] - 4} h${2 * b} l-2 ${b} c-4 3 -${2 * b - 8} 3 -${2 * b - 4} 0 Z" fill="#111" ${stroke(2.2)}/><path d="M${r[0] - b} ${r[1] - 4} h${2 * b} l-2 ${b} c-4 3 -${2 * b - 8} 3 -${2 * b - 4} 0 Z" fill="#111" ${stroke(2.2)}/><path d="M${l[0] + b} ${l[1] - 3} L${r[0] - b} ${r[1] - 3}" ${stroke(2.4)}/><path d="M${l[0] - b + 3} ${l[1] - 1} l5 0" stroke="#fff" stroke-width="1.6" opacity="0.7"/>`; } },
  { id: 'pixel', name: 'Deal with it', draw: (a) => {
    const [l, r] = [a.eyeL, a.eyeR], p = 4, y = Math.min(l[1], r[1]) - 5;
    const x0 = l[0] - a.ball - 4, x1 = r[0] + a.ball + 4;
    let s = `<path d="M${x0 - 4} ${y} H${x1 + 4} V${y + p} H${x0 - 4} Z" fill="#000"/>`;
    for (const e of [l, r]) {
      const w = Math.round((2 * a.ball + 6) / p) * p, ex = e[0] - w / 2;
      s += `<path d="M${ex} ${y + p} h${w} v${p} h-${p} v${p} h-${w - 3 * p} v-${p} h-${p} v-${p} h-${p} Z" fill="#000"/>`;
      s += `<path d="M${ex + p} ${y + p} h${p} v${p} h-${p} Z M${ex + 2 * p} ${y + 2 * p} h${p} v${p} h-${p} Z" fill="#fff"/>`;
    }
    return s; } },
  { id: 'laser', name: 'Laser eyes', draw: (a) => { let s = ''; for (const [i, e] of [a.eyeL, a.eyeR].entries()) { const dir = i === 0 ? -1 : 1; s += `<path d="M${e[0]} ${e[1] + 2} L${e[0] + dir * 60} ${e[1] - 30} L${e[0] + dir * 60} ${e[1] - 14} Z" fill="#ff2a2a" opacity="0.85"/><path d="M${e[0]} ${e[1] + 2} L${e[0] + dir * 60} ${e[1] - 22}" stroke="#ffe0e0" stroke-width="2.4"/><circle cx="${e[0]}" cy="${e[1] + 2}" r="${a.ball * 0.55}" fill="#ff2a2a"/><circle cx="${e[0]}" cy="${e[1] + 2}" r="${a.ball * 0.28}" fill="#fff"/>`; } return s; } },
  { id: 'eyepatch', name: 'Eyepatch', draw: (a) => { const [x, y] = a.eyeL, r = a.ball + 1.5; return `<path d="M${x - r - 12} ${y - r - 8} L${x + r + 40} ${y - r + 10}" ${stroke(2)}/><ellipse cx="${x}" cy="${y + 1}" rx="${r}" ry="${r * 0.9}" fill="#111" ${stroke(2)}/>`; } },
  { id: 'monocle', name: 'Monocle', draw: (a) => { const [x, y] = a.eyeR, r = a.ball + 2; return `<circle cx="${x}" cy="${y + 1}" r="${r}" fill="rgba(200,230,255,0.25)" stroke="#d4a82a" stroke-width="2.6"/><path d="M${x + r * 0.7} ${y + r * 0.7} C${x + r + 2} ${y + 18} ${x + 6} ${y + 26} ${x + 12} ${y + 34}" fill="none" stroke="#d4a82a" stroke-width="1.4"/>`; } },
];

function shoulders(color: string, neckY = 84) {
  return `<path d="M6 104 C8 ${neckY + 2} 24 ${neckY - 4} 50 ${neckY - 4} C76 ${neckY - 4} 92 ${neckY + 2} 94 104 Z" fill="${color}" ${stroke()}/>`;
}
const btcCoin = (cx: number, cy: number, r: number, fill = BTC) =>
  `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" ${stroke(1.6)}/><path d="M${cx - 1.4} ${cy - r * 0.6} v${r * 1.2} M${cx + 1.2} ${cy - r * 0.6} v${r * 1.2} M${cx - 2.4} ${cy - r * 0.4} h3.6 c2 0 2 2.4 0 2.4 h-3.6 h4 c2.2 0 2.2 2.6 0 2.6 h-4" fill="none" stroke="#fff" stroke-width="1.2"/>`;

export const OUTFITS: Acc[] = [
  { id: 'hoodie', name: 'Hoodie', draw: () => `${shoulders('#5b6b7a')}<path d="M22 84 C30 76 70 76 78 84 C70 90 30 90 22 84 Z" fill="#4a5866" ${stroke()}/><path d="M44 88 L42 98 M56 88 L58 98" ${stroke(2)}/>` },
  { id: 'suit', name: 'Suit & tie', draw: () => `${shoulders('#24283a')}<path d="M38 80 L50 100 L62 80 Z" fill="#f4f1ea" ${stroke(2)}/><path d="M47 83 L53 83 L55 100 L50 104 L45 100 Z" fill="#c4302b" ${stroke(1.8)}/><path d="M38 80 L46 96 L40 104 M62 80 L54 96 L60 104" fill="none" ${stroke(2)}/>` },
  { id: 'goldchain', name: 'Gold chain', draw: (_a, b) => `${shoulders(b.shirt)}<path d="M30 82 C34 98 66 98 70 82" fill="none" stroke="#f2c230" stroke-width="4.5" stroke-dasharray="3.2 1.6"/><path d="M30 82 C34 98 66 98 70 82" fill="none" stroke="#8a6a10" stroke-width="1" opacity="0.6"/>` },
  { id: 'btcchain', name: '₿ chain', draw: (_a, b) => `${shoulders(b.shirt)}<path d="M30 82 C34 96 66 96 70 82" fill="none" stroke="#f2c230" stroke-width="3.6" stroke-dasharray="3 1.5"/>${btcCoin(50, 95, 7)}` },
  { id: 'puffer', name: 'Puffer', draw: () => `<path d="M2 104 C4 82 22 74 50 74 C78 74 96 82 98 104 Z" fill="#2f2f36" ${stroke()}/><path d="M8 92 C30 86 70 86 92 92 M4 100 C30 94 70 94 96 100" fill="none" stroke="#18181c" stroke-width="2"/><path d="M50 76 V104" ${stroke(2)}/><path d="M26 76 C34 84 66 84 74 76" fill="#3a3a44" ${stroke()}/>` },
  { id: 'piratecoat', name: 'Pirate coat', draw: () => `${shoulders('#9b1d22')}<path d="M36 80 L50 98 L64 80 Z" fill="#f4f1ea" ${stroke(2)}/><path d="M42 84 C46 90 54 90 58 84" fill="none" stroke="#e8e0cc" stroke-width="2"/><path d="M38 80 L48 104 M62 80 L52 104" ${stroke(2)}/><path d="M12 100 C30 90 70 90 88 100 L88 104 L12 104 Z" fill="#d4a82a" ${stroke(2)}/><circle cx="34" cy="94" r="1.8" fill="#f2c230" ${stroke(1)}/><circle cx="66" cy="94" r="1.8" fill="#f2c230" ${stroke(1)}/><path d="M10 92 l8 -6 M90 92 l-8 -6" stroke="#f2c230" stroke-width="3"/>` },
  { id: 'tracksuit', name: 'Tracksuit', draw: () => `${shoulders('#1f4fa8')}<path d="M14 92 L26 82 M18 98 L30 86 M86 92 L74 82 M82 98 L70 86" stroke="#fff" stroke-width="2.6"/><path d="M50 80 V104" stroke="#e8e8e8" stroke-width="2.4"/><path d="M40 80 L50 88 L60 80" fill="none" stroke="#fff" stroke-width="2.4"/>` },
];

export const EXTRAS: Acc[] = [
  { id: 'parrot', name: 'Parrot', draw: () => `<g transform="translate(70 56)"><path d="M2 26 C-2 18 -1 8 6 4 C12 1 18 4 18 10 C18 18 12 24 2 26 Z" fill="#e8342c" ${stroke(2.2)}/><path d="M4 26 L-2 34 L6 30 L10 34 L8 24 Z" fill="#2f7fd8" ${stroke(1.6)}/><path d="M6 14 C10 12 14 14 14 18 C10 20 7 19 6 14 Z" fill="#f2c230" ${stroke(1.4)}/><path d="M16 7 C22 7 22 13 17 14 Z" fill="#f4d34a" ${stroke(1.6)}/><circle cx="12" cy="8" r="1.6" fill="${INK}"/></g>` },
];

// ---------------- avatar ----------------
export interface Avatar { base: string; hat: string; glasses: string; outfit: string; extra: string; watch: string }
const byId = <T extends { id: string }>(list: T[], id: string) => list.find((x) => x.id === id);

export function parseAvatar(s: unknown): Avatar | null {
  if (typeof s !== 'string' || s.length > 60) return null;
  const [base, hat = '', glasses = '', outfit = '', extra = '', watch = ''] = s.split(':');
  if (!byId(BASES, base)) return null;
  if (hat && !byId(HATS, hat)) return null;
  if (glasses && !byId(GLASSES, glasses)) return null;
  if (outfit && !byId(OUTFITS, outfit)) return null;
  if (extra && !byId(EXTRAS, extra)) return null;
  if (watch && !watchById(watch)) return null;
  return { base, hat, glasses, outfit, extra, watch };
}
export const avatarKey = (a: Avatar) => [a.base, a.hat, a.glasses, a.outfit, a.extra, a.watch].join(':').replace(/:+$/, '');
export const isAvatar = (s: unknown): s is string => parseAvatar(s) !== null;

export function randomAvatar(rand: () => number = Math.random): Avatar {
  const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
  const maybe = <T extends { id: string }>(xs: T[], p: number) => (rand() < p ? pick(xs).id : '');
  // most of the table is some flavour of Pepe
  const base = rand() < 0.65 ? pick(BASES.filter((b) => b.group === 'Pepe')).id : pick(BASES.filter((b) => b.group === 'Crew')).id;
  return { base, hat: maybe(HATS, 0.6), glasses: maybe(GLASSES, 0.4), outfit: maybe(OUTFITS, 0.6), extra: maybe(EXTRAS, 0.12), watch: maybe(WATCH_LIST, 0.5) };
}

export function avatarColor(s: unknown) { return byId(BASES, parseAvatar(s)?.base || 'pepe')!.color; }

/** A raised forearm flexing the watch, bottom-left of the portrait. */
function wrist(b: BaseDef, id: string) {
  const w = watchById(id);
  if (!w) return '';
  const skin = b.color;
  const sleeve = '#2a2a33';
  let s = `<path d="M-8 112 L6 80 L22 84 L16 112 Z" fill="${sleeve}" ${stroke()}/>`;
  s += `<path d="M8 82 L12 64 L24 66 L20 85 Z" fill="${skin}" ${stroke()}/>`;
  s += `<path d="M9 66 C7 56 12 50 19 50 C27 50 30 56 28 63 C27 68 22 70 16 69 C12 69 9 68 9 66 Z" fill="${skin}" ${stroke()}/>`;
  s += `<path d="M14 55 C17 54 22 54 25 56 M13 60 C16 59 22 59 26 61" fill="none" ${stroke(1.6)}/>`;
  const mini = w.mini().replace('<svg ', '<svg x="2" y="61" width="31" height="31" ');
  return `<g transform="translate(6 -1)">${s}${mini}</g>`;
}

/** Full SVG for an avatar string (e.g. "smug:crown:shades:btcchain") in the given game mood. */
export function avatarSvg(s: unknown, mood: Mood = 'normal'): string {
  const a = parseAvatar(s) || { base: 'pepe', hat: '', glasses: '', outfit: '', extra: '', watch: '' };
  const b = byId(BASES, a.base)!;
  const ex: Expr = mood === 'normal' ? b.expr : mood;
  const outfit = a.outfit ? byId(OUTFITS, a.outfit)!.draw(b.a, b) : shoulders(b.shirt) + (b.id === 'btc' ? btcCoin(50, 94, 6.5, '#fff3dc').replace(/stroke="#fff"/g, `stroke="${BTC}"`) : '');
  // laser eyes and shades sit over open eyes; with eyes closed (happy) they still read fine
  const glasses = a.glasses ? byId(GLASSES, a.glasses)!.draw(b.a, b) : '';
  const hat = a.hat ? byId(HATS, a.hat)!.draw(b.a, b) : '';
  const extra = a.extra ? byId(EXTRAS, a.extra)!.draw(b.a, b) : '';
  const body = outfit + b.head(ex) + (a.watch ? wrist(b, a.watch) : '') + (a.glasses === 'laser' ? '' : glasses) + hat + (a.glasses === 'laser' ? glasses : '') + extra;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="${b.bg}"/>${body}</svg>`;
}
