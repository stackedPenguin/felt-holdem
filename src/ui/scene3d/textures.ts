// Canvas-drawn textures: card faces/backs, felt, chips, labels, avatars, glows. Everything is cached and disposed by the owner.
import * as THREE from 'three';
import { rankOf, suitOf, RANKS } from '../../engine/cards';
import { ovalPt } from './shape';

export type Theme = 'felt' | 'boysclub';

export interface Palette {
  theme: Theme;
  bg: string;
  floor: string;
  felt: string;
  feltHi: string;
  feltLo: string;
  feltLine: string;
  feltMark: string;
  rail: string;
  railLine: string;
  race: string;
  inlay: string;
  skirt: string;
  ivory: string;
  ink: string;
  red: string;
  win: string;
  accent: string;
  accentHi: string;
  plate: string;
  ring: string;
}

export function palette(theme: Theme): Palette {
  if (theme === 'boysclub') {
    return {
      theme, bg: '#0b120a', floor: '#152013', felt: '#2f8f3a', feltHi: '#45ad4a', feltLo: '#1d5f22', feltLine: 'rgba(255,240,200,0.30)',
      feltMark: 'rgba(12,40,12,0.26)', rail: '#f7931a', railLine: '#ffc061', race: '#2a1b0a', inlay: '#ffc061', skirt: '#1a1208',
      ivory: '#fbf6e9', ink: '#15130d', red: '#c62a1f', win: '#ffc061', accent: '#f7931a', accentHi: '#ffc061',
      plate: 'rgba(16,23,15,0.86)', ring: '#f7931a',
    };
  }
  return {
    theme, bg: '#100a07', floor: '#22150f', felt: '#1d5b55', feltHi: '#2c776d', feltLo: '#0f3532', feltLine: 'rgba(236,210,154,0.30)',
    feltMark: 'rgba(236,210,154,0.10)', rail: '#2b1912', railLine: '#4a2d20', race: '#3a2419', inlay: '#c9a15b', skirt: '#140c08',
    ivory: '#f6f0e1', ink: '#201814', red: '#b3261e', win: '#f2c14e', accent: '#c9a15b', accentHi: '#ecd29a',
    plate: 'rgba(27,18,14,0.86)', ring: '#c9a15b',
  };
}

export interface Fonts { ui: string; display: string }

export function pageFonts(): Fonts {
  const body = getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif';
  const display = getComputedStyle(document.documentElement).getPropertyValue('--display').trim();
  return { ui: body, display: display || body };
}

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function ctx2d(c: HTMLCanvasElement) {
  return c.getContext('2d')!;
}

export function rrect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** Suit glyphs as vector paths in a 100x100 box (avoids emoji fallbacks). */
export function suitPath(g: CanvasRenderingContext2D, suit: number, x: number, y: number, size: number) {
  const k = size / 100;
  g.save();
  g.translate(x, y);
  g.scale(k, k);
  g.beginPath();
  if (suit === 1) { // heart
    g.moveTo(50, 92);
    g.bezierCurveTo(16, 66, 2, 46, 4, 30);
    g.bezierCurveTo(6, 10, 34, 2, 50, 24);
    g.bezierCurveTo(66, 2, 94, 10, 96, 30);
    g.bezierCurveTo(98, 46, 84, 66, 50, 92);
  } else if (suit === 2) { // diamond
    g.moveTo(50, 2);
    g.quadraticCurveTo(70, 30, 90, 50);
    g.quadraticCurveTo(70, 70, 50, 98);
    g.quadraticCurveTo(30, 70, 10, 50);
    g.quadraticCurveTo(30, 30, 50, 2);
  } else if (suit === 0) { // spade
    g.moveTo(50, 4);
    g.bezierCurveTo(80, 32, 98, 46, 96, 62);
    g.bezierCurveTo(94, 80, 66, 86, 53, 70);
    g.quadraticCurveTo(56, 88, 68, 97);
    g.lineTo(32, 97);
    g.quadraticCurveTo(44, 88, 47, 70);
    g.bezierCurveTo(34, 86, 6, 80, 4, 62);
    g.bezierCurveTo(2, 46, 20, 32, 50, 4);
  } else { // club
    g.arc(50, 28, 21, 0, Math.PI * 2);
    g.moveTo(47, 60); g.arc(27, 60, 20, 0, Math.PI * 2);
    g.moveTo(93, 60); g.arc(73, 60, 20, 0, Math.PI * 2);
    g.moveTo(50, 40);
    g.rect(40, 40, 20, 24);
    g.moveTo(47, 66);
    g.quadraticCurveTo(44, 88, 32, 97);
    g.lineTo(68, 97);
    g.quadraticCurveTo(56, 88, 53, 66);
    g.closePath();
  }
  g.fill();
  g.restore();
}

export const CARD_W = 256, CARD_H = 358;

export function drawCardFace(c: HTMLCanvasElement, card: number, pal: Palette, fonts: Fonts) {
  const g = ctx2d(c), W = c.width, H = c.height;
  g.clearRect(0, 0, W, H);
  const r = rankOf(card), s = suitOf(card);
  const red = s === 1 || s === 2;
  const grd = g.createLinearGradient(0, 0, 0, H);
  grd.addColorStop(0, '#fffdf6');
  grd.addColorStop(1, pal.ivory);
  rrect(g, 2, 2, W - 4, H - 4, 26);
  g.fillStyle = grd;
  g.fill();
  g.lineWidth = 3;
  g.strokeStyle = 'rgba(0,0,0,0.18)';
  g.stroke();
  const ink = red ? pal.red : pal.ink;
  g.fillStyle = ink;
  const label = RANKS[r] === 'T' ? '10' : RANKS[r];
  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  const rs = label.length > 1 ? 118 : 146;
  g.font = `800 ${rs}px ${fonts.display}`;
  const tw = g.measureText(label).width;
  const squash = Math.min(1, 168 / tw);
  g.save();
  g.translate(20, 22 + rs * 0.86);
  g.scale(squash, 1);
  g.fillText(label, 0, 0);
  g.restore();
  suitPath(g, s, 24, 182, 70);
  suitPath(g, s, W - 150, H - 156, 136);
}

export function drawCardBack(c: HTMLCanvasElement, pal: Palette, fonts: Fonts) {
  const g = ctx2d(c), W = c.width, H = c.height;
  g.clearRect(0, 0, W, H);
  rrect(g, 2, 2, W - 4, H - 4, 26);
  g.fillStyle = pal.ivory;
  g.fill();
  if (pal.theme === 'boysclub') {
    rrect(g, 14, 14, W - 28, H - 28, 18);
    const grd = g.createLinearGradient(0, 0, W, H);
    grd.addColorStop(0, '#ffad42');
    grd.addColorStop(1, '#d9770a');
    g.fillStyle = grd;
    g.fill();
    g.save();
    g.clip();
    g.strokeStyle = 'rgba(255,255,255,0.14)';
    g.lineWidth = 6;
    for (let i = -H; i < W + H; i += 26) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + H, H); g.stroke(); }
    g.restore();
    g.beginPath();
    g.arc(W / 2, H / 2, 74, 0, Math.PI * 2);
    g.fillStyle = '#fff6e3';
    g.fill();
    g.fillStyle = '#f7931a';
    g.font = `800 112px ${fonts.ui}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.save();
    g.translate(W / 2, H / 2 + 4);
    g.rotate(0.21);
    g.fillText('₿', 0, 0);
    g.restore();
  } else {
    rrect(g, 14, 14, W - 28, H - 28, 18);
    g.fillStyle = '#5b1f1c';
    g.fill();
    g.save();
    g.clip();
    g.strokeStyle = 'rgba(201,161,91,0.45)';
    g.lineWidth = 3;
    for (let i = -H; i < W + H; i += 20) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i + H, H); g.stroke();
      g.beginPath(); g.moveTo(i + H, 0); g.lineTo(i, H); g.stroke();
    }
    g.restore();
    rrect(g, 30, 30, W - 60, H - 60, 12);
    g.lineWidth = 4;
    g.strokeStyle = '#c9a15b';
    g.stroke();
    // medallion
    g.beginPath();
    g.ellipse(W / 2, H / 2, 58, 78, 0, 0, Math.PI * 2);
    g.fillStyle = '#5b1f1c';
    g.fill();
    g.lineWidth = 5;
    g.strokeStyle = '#ecd29a';
    g.stroke();
    g.fillStyle = '#ecd29a';
    suitPath(g, 0, W / 2 - 34, H / 2 - 36, 68);
  }
}

/** Felt top. Canvas y maps to world z (top row = far side), x maps to world x. */
export function drawFelt(c: HTMLCanvasElement, a: number, b: number, pal: Palette, fonts: Fonts) {
  const g = ctx2d(c), W = c.width, H = c.height;
  const sx = (x: number) => (x / a * 0.5 + 0.5) * W, sz = (z: number) => (z / b * 0.5 + 0.5) * H;
  const grd = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.max(W, H) * 0.62);
  grd.addColorStop(0, pal.feltHi);
  grd.addColorStop(0.55, pal.felt);
  grd.addColorStop(1, pal.feltLo);
  g.fillStyle = grd;
  g.fillRect(0, 0, W, H);
  // baize fibres
  const img = g.getImageData(0, 0, W, H), d = img.data;
  let seed = 1234567;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < d.length; i += 4) {
    const n = (rnd() - 0.5) * 14;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  // betting line
  const line = (k: number) => {
    g.beginPath();
    const p = { x: 0, z: 0 };
    for (let i = 0; i <= 200; i++) {
      ovalPt((i / 200) * Math.PI * 2, a * k, b * k, p);
      if (i) g.lineTo(sx(p.x), sz(p.z)); else g.moveTo(sx(p.x), sz(p.z));
    }
    g.closePath();
  };
  g.strokeStyle = pal.feltLine;
  g.lineWidth = W / 260;
  line(0.74);
  g.stroke();
  // centre mark
  g.save();
  g.translate(W / 2, H / 2);
  const ppu = W / (2 * a);
  if (pal.theme === 'boysclub') {
    g.fillStyle = pal.feltMark;
    g.font = `800 ${ppu * 2.6}px ${fonts.ui}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.rotate(0.2);
    g.fillText('₿', 0, ppu * 0.1);
  } else {
    g.fillStyle = pal.feltMark;
    g.font = `${ppu * 0.62}px ${fonts.display}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('Felt', 0, ppu * 1.15);
  }
  g.restore();
  // contact shadow under the rail
  const p = { x: 0, z: 0 };
  g.save();
  g.beginPath();
  for (let i = 0; i <= 200; i++) {
    ovalPt((i / 200) * Math.PI * 2, a, b, p);
    if (i) g.lineTo(sx(p.x), sz(p.z)); else g.moveTo(sx(p.x), sz(p.z));
  }
  g.closePath();
  g.lineWidth = W / 26;
  g.strokeStyle = 'rgba(0,0,0,0.35)';
  g.filter = `blur(${W / 90}px)`;
  g.stroke();
  g.restore();
}

/** Chip side band (alpha = painted stripes; transparent = chip body colour). */
export function drawChipSide(c: HTMLCanvasElement, pal: Palette) {
  const g = ctx2d(c), W = c.width, H = c.height;
  g.clearRect(0, 0, W, H);
  if (pal.theme === 'boysclub') {
    // reeded coin edge
    for (let x = 0; x < W; x += 8) { g.fillStyle = 'rgba(120,60,0,0.55)'; g.fillRect(x, 0, 3, H); }
    return;
  }
  for (let i = 0; i < 6; i++) {
    g.fillStyle = 'rgba(250,246,236,1)';
    g.fillRect((i / 6) * W + W / 24, 0, W / 18, H);
  }
}

export function drawChipTop(c: HTMLCanvasElement, pal: Palette, fonts: Fonts) {
  const g = ctx2d(c), W = c.width;
  g.clearRect(0, 0, W, W);
  const cx = W / 2;
  if (pal.theme === 'boysclub') {
    g.lineWidth = W * 0.05;
    g.strokeStyle = 'rgba(255,214,140,0.95)';
    g.beginPath(); g.arc(cx, cx, W * 0.40, 0, Math.PI * 2); g.stroke();
    g.fillStyle = 'rgba(255,246,227,1)';
    g.font = `800 ${W * 0.5}px ${fonts.ui}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.save(); g.translate(cx, cx + W * 0.02); g.rotate(0.2); g.fillText('₿', 0, 0); g.restore();
    return;
  }
  // edge spots + inner ring
  for (let i = 0; i < 6; i++) {
    const a0 = (i / 6) * Math.PI * 2;
    g.beginPath();
    g.arc(cx, cx, W * 0.44, a0, a0 + 0.42);
    g.lineWidth = W * 0.1;
    g.strokeStyle = 'rgba(250,246,236,1)';
    g.stroke();
  }
  g.beginPath();
  g.arc(cx, cx, W * 0.27, 0, Math.PI * 2);
  g.lineWidth = W * 0.025;
  g.strokeStyle = 'rgba(250,246,236,0.9)';
  g.stroke();
}

export function drawGlow(c: HTMLCanvasElement) {
  const g = ctx2d(c), W = c.width, cx = W / 2;
  const grd = g.createRadialGradient(cx, cx, W * 0.30, cx, cx, W * 0.5);
  grd.addColorStop(0, 'rgba(255,255,255,0)');
  grd.addColorStop(0.18, 'rgba(255,255,255,1)');
  grd.addColorStop(0.4, 'rgba(255,255,255,0.45)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, W, W);
}

export function drawBlob(c: HTMLCanvasElement) {
  const g = ctx2d(c), W = c.width, cx = W / 2;
  const grd = g.createRadialGradient(cx, cx, 0, cx, cx, cx);
  grd.addColorStop(0, 'rgba(0,0,0,0.55)');
  grd.addColorStop(0.5, 'rgba(0,0,0,0.28)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, W, W);
}

export function drawFloor(c: HTMLCanvasElement, pal: Palette) {
  const g = ctx2d(c), W = c.width;
  g.fillStyle = pal.floor;
  g.fillRect(0, 0, W, W);
  g.globalAlpha = pal.theme === 'boysclub' ? 0.07 : 0.06;
  g.strokeStyle = pal.theme === 'boysclub' ? '#f7931a' : '#c9a15b';
  g.lineWidth = 2;
  const step = W / 16;
  for (let i = 0; i <= 16; i++) {
    for (let j = 0; j <= 16; j++) {
      g.beginPath();
      g.moveTo(i * step, j * step - step / 2);
      g.lineTo(i * step + step / 2, j * step);
      g.lineTo(i * step, j * step + step / 2);
      g.lineTo(i * step - step / 2, j * step);
      g.closePath();
      g.stroke();
    }
  }
  g.globalAlpha = 1;
}

/** Round avatar portrait with a ring, from an already-decoded image (or initials when img is null). */
export function drawAvatar(c: HTMLCanvasElement, pal: Palette, fonts: Fonts, img: CanvasImageSource | null, color: string, initials: string) {
  const g = ctx2d(c), W = c.width, cx = W / 2, R = W / 2 - 4;
  g.clearRect(0, 0, W, W);
  // outer ring
  g.beginPath(); g.arc(cx, cx, R, 0, Math.PI * 2);
  g.fillStyle = pal.theme === 'boysclub' ? pal.ring : '#ecd29a';
  g.fill();
  g.beginPath(); g.arc(cx, cx, R - W * 0.035, 0, Math.PI * 2);
  g.fillStyle = pal.theme === 'boysclub' ? pal.ink : '#8a6a33';
  g.fill();
  const r = R - W * 0.06;
  g.save();
  g.beginPath(); g.arc(cx, cx, r, 0, Math.PI * 2); g.clip();
  if (img) {
    g.drawImage(img, cx - r, cx - r, r * 2, r * 2);
  } else {
    const grd = g.createRadialGradient(cx - r * 0.3, cx - r * 0.4, r * 0.1, cx, cx, r * 1.1);
    grd.addColorStop(0, lighten(color, 0.25));
    grd.addColorStop(1, color);
    g.fillStyle = grd;
    g.fillRect(0, 0, W, W);
    g.fillStyle = 'rgba(255,255,255,0.95)';
    g.font = `${W * 0.36}px ${fonts.display}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.shadowColor = 'rgba(0,0,0,0.35)';
    g.shadowBlur = 6;
    g.shadowOffsetY = 3;
    g.fillText(initials, cx, cx + W * 0.03);
  }
  g.restore();
  // inner bevel shading
  const sh = g.createRadialGradient(cx, cx - r * 0.2, r * 0.7, cx, cx, r);
  sh.addColorStop(0, 'rgba(0,0,0,0)');
  sh.addColorStop(1, 'rgba(0,0,0,0.25)');
  g.beginPath(); g.arc(cx, cx, r, 0, Math.PI * 2);
  g.fillStyle = sh;
  g.fill();
}

export function lighten(hex: string, k: number) {
  const c = new THREE.Color(hex);
  c.lerp(new THREE.Color('#ffffff'), k);
  return '#' + c.getHexString();
}

export function makeCanvasTexture(c: HTMLCanvasElement, opts: { mips?: boolean; aniso?: number } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = opts.aniso || 1;
  if (opts.mips === false) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
  return t;
}

export { canvas as newCanvas };
