// Procedural 3D models for every character and accessory (no external assets). Each rigid body part is merged
// into one vertex-coloured geometry that samples a shared texture atlas (coins, steak, watch dials, skull), so a
// figure costs a handful of draw calls. Geometries are cached per look and shared between figures; the Kit owns
// and disposes everything.
//
// Figure space: the figure sits facing +z (towards the table), y up, origin at the seat on table-top height.
// Body parts are built in their own local frames, described at each builder.
import * as THREE from 'three';
import { BASES, STEAK_PATH, steakSkinSvg } from '../../theme/characters';
import { WATCHES } from '../../theme/watches';
import { GeoBuilder, mat, sph, cyl, cap, torus, box, tube, ribbon, warp, toonRamp, outlineMaterial, type Detail, type Rect } from './geom';

export type Expr = 'normal' | 'happy' | 'sad' | 'smug';
export interface CharLook { kind: 'char'; base: string; hat: string; glasses: string; outfit: string; extra: string; watch: string }
export interface PersonLook { kind: 'person'; color: string; seed: number; initials: string }
export type Look = CharLook | PersonLook;

type V3 = THREE.Vector3;
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const PI = Math.PI;
const INK = '#15130d';
const WHITE = '#fbfbf4';
const BTC = '#f7931a';
const GOLD = '#f2c230';
const lerpHex = (a: string, b: string, k: number) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), k).getHexString();

// ---------------------------------------------------------------- atlas (1024 x 512)
const AW = 1024, AH = 512;
const rectPx = (x: number, y: number, w: number, h: number): Rect => [x / AW, 1 - (y + h) / AH, w / AW, h / AH];
export const R_BTC = rectPx(64, 0, 128, 128), R_DOGE = rectPx(192, 0, 128, 128), R_SKULL = rectPx(320, 0, 128, 128);
const R_STEAK = rectPx(512, 0, 256, 256), R_SCREEN = rectPx(800, 0, 96, 160);
const R_WATCH = (i: number) => rectPx(i * 128, 256, 128, 128);
const WATCH_IDX = new Map(WATCHES.map((w, i) => [w.id as string, i] as const));

function coinArt(g: CanvasRenderingContext2D, x: number, y: number, s: number, doge: boolean, font: string) {
  const c = s / 2;
  const grd = g.createRadialGradient(x + c * 0.75, y + c * 0.7, s * 0.05, x + c, y + c, c);
  grd.addColorStop(0, doge ? '#fff2b8' : '#ffd08a'); grd.addColorStop(1, doge ? '#c9a227' : '#e07f0c');
  g.fillStyle = grd; g.beginPath(); g.arc(x + c, y + c, c - 1, 0, PI * 2); g.fill();
  g.lineWidth = s * 0.05; g.strokeStyle = doge ? '#a8841a' : '#b35f00'; g.beginPath(); g.arc(x + c, y + c, c * 0.82, 0, PI * 2); g.stroke();
  g.fillStyle = '#fff8e6'; g.font = `800 ${s * 0.56}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.save(); g.translate(x + c, y + c * 1.06); if (!doge) g.rotate(0.2); g.fillText(doge ? 'Ð' : '₿', 0, 0); g.restore();
}

class Atlas {
  canvas = document.createElement('canvas');
  tex: THREE.CanvasTexture;
  private dead = false;
  constructor(font: string, onChange: () => void) {
    const c = this.canvas; c.width = AW; c.height = AH;
    const g = c.getContext('2d')!;
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, 32, 32);
    coinArt(g, 64, 0, 128, false, font);
    coinArt(g, 192, 0, 128, true, font);
    // skull and crossbones on black (pirate hat badge)
    g.fillStyle = '#1b1b22'; g.fillRect(320, 0, 128, 128);
    g.save(); g.translate(384, 60);
    g.strokeStyle = '#f4f1ea'; g.lineWidth = 12; g.lineCap = 'round';
    g.beginPath(); g.moveTo(-40, 14); g.lineTo(40, 52); g.moveTo(40, 14); g.lineTo(-40, 52); g.stroke();
    g.fillStyle = '#f4f1ea'; g.beginPath(); g.arc(0, -8, 30, 0, PI * 2); g.fill(); g.fillRect(-16, 10, 32, 18);
    g.fillStyle = '#1b1b22'; g.beginPath(); g.arc(-11, -8, 8, 0, PI * 2); g.arc(11, -8, 8, 0, PI * 2); g.fill();
    g.fillRect(-2, 4, 4, 8); g.restore();
    // phone screen: a chart that only goes up
    { const x = 800, y = 0, grd = g.createLinearGradient(0, y, 0, y + 160); grd.addColorStop(0, '#1d2b4a'); grd.addColorStop(1, '#0d1424'); g.fillStyle = grd; g.fillRect(x, y, 96, 160);
      g.strokeStyle = '#3ddc84'; g.lineWidth = 5; g.lineJoin = 'round'; g.beginPath(); g.moveTo(x + 8, y + 130); g.lineTo(x + 26, y + 112); g.lineTo(x + 40, y + 120); g.lineTo(x + 58, y + 86); g.lineTo(x + 70, y + 94); g.lineTo(x + 88, y + 40); g.stroke();
      g.fillStyle = BTC; g.font = `800 26px ${font}`; g.textAlign = 'center'; g.fillText('₿', x + 48, y + 30); }
    // fallbacks until the SVG art is decoded
    g.fillStyle = '#a3402a'; g.fillRect(512, 0, 256, 256);
    for (let i = 0; i < WATCHES.length; i++) { g.fillStyle = WATCHES[i].color; g.beginPath(); g.arc(i * 128 + 64, 320, 56, 0, PI * 2); g.fill(); }
    this.tex = new THREE.CanvasTexture(c);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 2;
    const load = (svg: string, size: number, draw: (img: HTMLImageElement) => void) => {
      const img = new Image();
      img.onload = () => { if (this.dead) return; draw(img); this.tex.needsUpdate = true; onChange(); };
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.replace('<svg ', `<svg width="${size}" height="${size}" `));
    };
    load(steakSkinSvg(), 256, (img) => { g.clearRect(512, 0, 256, 256); g.fillStyle = '#5e2412'; g.fillRect(512, 0, 256, 256); g.drawImage(img, 512, 0, 256, 256); });
    // watch dials: the detailed art is drawn at 2 px per unit and the case (r ~32) cropped into a 128 cell
    WATCHES.forEach((w, i) => load(w.svg(), 200, (img) => {
      g.save(); g.beginPath(); g.rect(i * 128, 256, 128, 128); g.clip();
      g.fillStyle = '#9aa1a8'; g.fillRect(i * 128, 256, 128, 128);
      g.drawImage(img, i * 128 + 64 - 100, 256 + 64 - 100, 200, 200); g.restore();
    }));
  }
  dispose() { this.dead = true; this.tex.dispose(); }
}

// ---------------------------------------------------------------- heads
// Head space: origin at the head's centre, face towards +z.
export interface HeadDef {
  key: string;
  skin: string; hand: string; lid: string;
  def: Expr;
  build(b: GeoBuilder, d: Detail): void;
  eyes: [V3, V3]; ball: number;
  /** Lid closedness (0 = wide open, 1 = shut) and outer-corner droop per expression. */
  rest: Record<Expr, number>; droop: Record<Expr, number>;
  mouth(b: GeoBuilder, e: Expr, d: Detail): void;
  /** Hat seat: y of the crown, half width, z offset and backward tilt. */
  top: number; hatW: number; hatZ: number; hatTilt: number;
  /** Head radius (hood, strap) and the head centre's height above the neck pivot. */
  R: number; lift: number;
  /** Where the hand goes for "hand over mouth" / sip (head space). */
  mouthAt: V3;
}

const REST = (n: number, smug = n + 0.18, sad = n + 0.06): Record<Expr, number> => ({ normal: n, smug, sad, happy: 1 });
const DROOP = (sad = 0.38, smug = -0.1): Record<Expr, number> => ({ normal: 0, smug, sad, happy: 0 });

/** Eye: skin socket bump, white ball, pupil with a highlight. `look` turns the pupil sideways. */
function eye(b: GeoBuilder, d: Detail, c: V3, ball: number, bump: number, skin: string, look = 0.18, down = -0.3, pupil = 0.44) {
  if (bump > 0) b.add(sph(d, bump, 20, 14), skin, mat(c.x, c.y, c.z - ball * 0.55));
  b.add(sph(d, ball, 20, 14), WHITE, mat(c.x, c.y, c.z));
  const dir = v3(look, down, 1).normalize();
  const pc = c.clone().addScaledVector(dir, ball * 0.84);
  b.add(sph(d, ball * pupil, 14, 10), '#16130e', mat(pc.x, pc.y, pc.z, 0, 0, 0, 1, 1, 0.6));
  const hc = pc.clone().add(v3(-ball * 0.14, ball * 0.16, ball * 0.12));
  b.add(sph(1, ball * 0.12, 8, 6), '#ffffff', mat(hc.x, hc.y, hc.z));
}

/** z of the front surface of an ellipsoid at (x, y). */
const ellZ = (x: number, y: number, c: V3, r: V3) => c.z + r.z * Math.sqrt(Math.max(0, 1 - ((x - c.x) / r.x) ** 2 - ((y - c.y) / r.y) ** 2));

type Curve = (u: number) => number;
/** Mouth on an ellipsoidal surface: upper/lower lip curves y(u), u in -1..1 across width w. */
function lips(b: GeoBuilder, d: Detail, o: { surf: (x: number, y: number) => number; w: number; up: Curve; lo: Curve; color: string; open: boolean; inner?: string; lip?: number; line?: boolean; tongue?: string }) {
  const n = d ? 12 : 20, A: V3[] = [], B: V3[] = [], M: V3[] = [];
  for (let i = 0; i <= n; i++) {
    const u = -1 + (2 * i) / n, x = u * o.w;
    const yu = o.up(u), yl = o.lo(u);
    A.push(v3(x, yu, o.surf(x, yu) + 0.004)); B.push(v3(x, yl, o.surf(x, yl) + 0.004));
    const ym = yu * 0.55 + yl * 0.45; M.push(v3(x, ym, o.surf(x, ym) + 0.008));
  }
  const lip = o.lip ?? 0.018;
  b.add(ribbon(A, B), o.open ? (o.inner || '#3a1010') : o.color);
  if (o.open && o.tongue) {
    const T: V3[] = [], L: V3[] = [];
    for (let i = 0; i <= n; i++) { const u = -0.55 + (1.1 * i) / n, x = u * o.w, yl = o.lo(u), yu = o.up(u), yt = yl + (yu - yl) * 0.4 * (1 - u * u); T.push(v3(x, yt, o.surf(x, yt) + 0.006)); L.push(v3(x, yl, o.surf(x, yl) + 0.006)); }
    b.add(ribbon(T, L), o.tongue);
  }
  const taper = (t: number) => 0.35 + 0.65 * Math.sin(PI * t);
  if (o.color) {
    b.add(tube(A, (t) => lip * taper(t), n, d ? 5 : 7), o.color);
    b.add(tube(B, (t) => lip * 1.25 * taper(t), n, d ? 5 : 7), o.color);
    if (!o.open && o.line !== false) b.add(tube(M, () => 0.0055, n, 5), INK);
  } else {
    b.add(tube(o.open ? A : M, (t) => 0.009 * (0.6 + 0.4 * Math.sin(PI * t)), n, 5), INK);
    if (o.open) b.add(tube(B, (t) => 0.009 * (0.6 + 0.4 * Math.sin(PI * t)), n, 5), INK);
  }
}

// ----- Pepe (all frog variants)
function pepe(id: string, skin: string, shade: string, lipC: string, def: Expr, sparkle = false): HeadDef {
  const crC = v3(0, 0.03, 0), crR = v3(0.3, 0.215, 0.25), jC = v3(0, -0.07, 0.05), jR = v3(0.29, 0.14, 0.235);
  const eyes: [V3, V3] = [v3(-0.118, 0.16, 0.14), v3(0.118, 0.165, 0.14)];
  const surf = (x: number, y: number) => ellZ(x, y, jC, jR);
  return {
    key: id, skin, hand: skin, lid: skin, def, eyes, ball: 0.092,
    rest: REST(0.32, 0.5, 0.36), droop: DROOP(0.42, -0.12),
    build(b, d) {
      b.add(sph(d, 1, 28, 20), skin, mat(crC.x, crC.y, crC.z, 0, 0, 0, crR.x, crR.y, crR.z));
      b.add(sph(d, 1, 28, 18), skin, mat(jC.x, jC.y, jC.z, 0, 0, 0, jR.x, jR.y, jR.z));
      // chin shading line
      const pts: V3[] = []; for (let i = 0; i <= 10; i++) { const u = -0.95 + i * 0.13, x = u * 0.2, y = -0.17 + 0.03 * u * u; pts.push(v3(x - 0.04, y, ellZ(x - 0.04, y, jC, jR) - 0.004)); }
      b.add(tube(pts, (t) => 0.007 * Math.sin(PI * t), 10, 5), shade);
      for (const [i, c] of eyes.entries()) eye(b, d, c, 0.092, 0.118, skin, i ? 0.24 : 0.2, -0.32);
      for (const s of [-1, 1]) { const x = s * 0.032 + 0.008, y = -0.01; b.add(sph(1, 0.009, 8, 6), INK, mat(x, y, surf(x, y))); }
      if (sparkle) for (const [x, y, z, s] of [[0.36, 0.3, 0.02, 0.06], [-0.37, 0.22, 0.04, 0.045], [0.3, -0.12, 0.12, 0.035]]) {
        b.add(new THREE.OctahedronGeometry(1, 0), '#fff6c8', mat(x, y, z, 0, PI / 4, 0, s * 0.45, s, s * 0.45));
        b.add(new THREE.OctahedronGeometry(1, 0), '#fff6c8', mat(x, y, z, 0, PI / 4, PI / 2, s * 0.45, s * 0.8, s * 0.45));
      }
    },
    mouth(b, e, d) {
      const w = 0.255;
      if (e === 'happy') lips(b, d, { surf, w, color: lipC, open: true, tongue: '#d9607a', up: (u) => -0.065 + 0.055 * u * u, lo: (u) => -0.072 + 0.05 * u * u - 0.085 * (1 - u * u) });
      else if (e === 'sad') lips(b, d, { surf, w: 0.23, color: lipC, open: false, up: (u) => -0.072 - 0.05 * u * u, lo: (u) => -0.098 - 0.05 * u * u - 0.012 * (1 - u * u) });
      else if (e === 'smug') lips(b, d, { surf, w, color: lipC, open: false, lip: 0.016, up: (u) => -0.085 + 0.022 * u * u + 0.032 * u, lo: (u) => -0.104 + 0.026 * u * u + 0.03 * u - 0.016 * (1 - u * u) });
      else lips(b, d, { surf, w, color: lipC, open: false, up: (u) => -0.08 + 0.03 * u * u, lo: (u) => -0.103 + 0.03 * u * u - 0.024 * (1 - u * u) });
    },
    top: 0.2, hatW: 0.27, hatZ: -0.05, hatTilt: 0.32, R: 0.29, lift: 0.2, mouthAt: v3(0, -0.09, 0.3),
  };
}

// ----- Brett
const BRETT = '#5ab4ec', BRETT_D = '#3b8fc6';
function brett(): HeadDef {
  const C = v3(0, 0, 0), Rr = v3(0.27, 0.255, 0.25);
  const surf = (x: number, y: number) => ellZ(x, y, C, Rr);
  const eyes: [V3, V3] = [v3(-0.1, 0.085, 0.19), v3(0.1, 0.085, 0.19)];
  return {
    key: 'brett', skin: BRETT, hand: BRETT, lid: BRETT, def: 'normal', eyes, ball: 0.072,
    rest: REST(0.3), droop: DROOP(0.36),
    build(b, d) {
      b.add(sph(d, 1, 28, 20), BRETT, mat(0, 0, 0, 0, 0, 0, Rr.x, Rr.y, Rr.z));
      const pts: V3[] = []; for (let i = 0; i <= 10; i++) { const u = i / 10, x = -0.2 + u * 0.14, y = -0.13 - 0.04 * Math.sin(u * PI * 0.5); pts.push(v3(x, y, surf(x, y) - 0.003)); }
      b.add(tube(pts, (t) => 0.007 * Math.sin(PI * t), 10, 5), BRETT_D);
      for (const c of eyes) eye(b, d, c, 0.072, 0.09, BRETT, 0.12, -0.25);
      for (const s of [-1, 1]) { const x = s * 0.025, y = -0.02; b.add(sph(1, 0.008, 8, 6), INK, mat(x, y, surf(x, y))); }
    },
    mouth(b, e, d) {
      if (e === 'happy') lips(b, d, { surf, w: 0.15, color: '', open: true, inner: '#2a1414', tongue: '#e07a7a', up: (u) => -0.065 + 0.01 * u * u, lo: (u) => -0.07 - 0.08 * (1 - u * u) });
      else if (e === 'sad') lips(b, d, { surf, w: 0.12, color: '', open: false, up: (u) => -0.12 + 0.045 * (1 - u * u), lo: (u) => -0.12 });
      else {
        lips(b, d, { surf, w: 0.15, color: '', open: false, up: (u) => -0.085 + 0.045 * u * u + (e === 'smug' ? 0.02 * u : 0), lo: (u) => -0.09 + 0.045 * u * u });
        const x = 0.155, y = -0.04; b.add(tube([v3(x, y, surf(x, y)), v3(x + 0.015, y - 0.025, surf(x + 0.015, y - 0.025))], () => 0.006, 4, 5), INK);
      }
    },
    top: 0.19, hatW: 0.26, hatZ: -0.02, hatTilt: 0.18, R: 0.27, lift: 0.22, mouthAt: v3(0, -0.09, 0.26),
  };
}

// ----- Andy
const ANDY = '#eea25a', ANDY_D = '#b86a2c', MUZZLE = '#f8d6a8';
function andy(): HeadDef {
  const mC = v3(0, -0.085, 0.14), mR = v3(0.12, 0.095, 0.09);
  const surf = (x: number, y: number) => ellZ(x, y, mC, mR);
  const eyes: [V3, V3] = [v3(-0.075, 0.075, 0.17), v3(0.075, 0.075, 0.17)];
  return {
    key: 'andy', skin: ANDY, hand: ANDY, lid: ANDY, def: 'normal', eyes, ball: 0.06,
    rest: REST(0.24), droop: DROOP(0.4),
    build(b, d) {
      b.add(sph(d, 1, 26, 18), ANDY, mat(0, 0, 0, 0, 0, 0, 0.22, 0.245, 0.215));
      for (const s of [-1, 1]) b.add(sph(d, 1, 16, 12), ANDY_D, mat(s * 0.215, -0.04, -0.02, 0, 0, s * 0.22, 0.075, 0.175, 0.05));
      b.add(sph(d, 1, 20, 14), MUZZLE, mat(mC.x, mC.y, mC.z, 0, 0, 0, mR.x, mR.y, mR.z));
      b.add(sph(d, 1, 14, 10), INK, mat(0, -0.04, 0.225, 0, 0, 0, 0.05, 0.032, 0.035));
      b.add(sph(1, 0.012, 8, 6), '#ffffff', mat(-0.018, -0.03, 0.255));
      for (const c of eyes) eye(b, d, c, 0.06, 0.075, ANDY, 0.1, -0.22);
      b.add(tube([v3(0, -0.07, surf(0, -0.07) + 0.002), v3(0, -0.11, surf(0, -0.11) + 0.002)], () => 0.0055, 4, 5), INK);
    },
    mouth(b, e, d) {
      if (e === 'happy') lips(b, d, { surf, w: 0.065, color: '', open: true, inner: '#3a1414', tongue: '#e86a7a', up: (u) => -0.11 + 0.012 * u * u, lo: (u) => -0.115 - 0.045 * (1 - u * u) });
      else if (e === 'sad') lips(b, d, { surf, w: 0.06, color: '', open: false, up: (u) => -0.14 + 0.025 * (1 - u * u), lo: (u) => -0.14 });
      else lips(b, d, { surf, w: 0.065, color: '', open: false, up: (u) => -0.118 + 0.022 * u * u + (e === 'smug' ? 0.012 * u : 0) - 0.012, lo: (u) => -0.13 });
    },
    top: 0.2, hatW: 0.23, hatZ: -0.01, hatTilt: 0.15, R: 0.25, lift: 0.22, mouthAt: v3(0, -0.12, 0.25),
  };
}

// ----- Landwolf
const WOLF = '#a5835f', WOLF_D = '#6e5236', WOLF_L = '#e8d4b4';
function landwolf(): HeadDef {
  const mC = v3(0, -0.06, 0.15), mR = v3(0.115, 0.09, 0.125);
  const surf = (x: number, y: number) => ellZ(x, y, mC, mR);
  const eyes: [V3, V3] = [v3(-0.088, 0.072, 0.17), v3(0.088, 0.072, 0.17)];
  return {
    key: 'landwolf', skin: WOLF, hand: WOLF, lid: WOLF, def: 'normal', eyes, ball: 0.058,
    rest: REST(0.3, 0.45), droop: { normal: -0.25, smug: -0.3, sad: 0.35, happy: 0 },
    build(b, d) {
      b.add(sph(d, 1, 26, 18), WOLF, mat(0, 0, 0, 0, 0, 0, 0.24, 0.22, 0.225));
      for (const s of [-1, 1]) {
        b.add(new THREE.ConeGeometry(0.08, 0.2, d ? 6 : 10), WOLF, mat(s * 0.14, 0.24, -0.02, 0, 0, -s * 0.36));
        b.add(new THREE.ConeGeometry(0.045, 0.13, d ? 5 : 8), '#e7a38f', mat(s * 0.137, 0.225, 0.025, 0.08, 0, -s * 0.36));
        for (let k = 0; k < 3; k++) b.add(new THREE.ConeGeometry(0.045, 0.12, 6), WOLF, mat(s * (0.22 - k * 0.012), -0.02 - k * 0.055, 0.02, 0, 0, s * (PI / 2 + 0.25 + k * 0.25)));
        b.add(box(0.095, 0.022, 0.03), WOLF_D, mat(s * 0.09, 0.15, 0.2, 0, 0, s * 0.36));
      }
      b.add(sph(d, 1, 20, 14), WOLF_L, mat(mC.x, mC.y, mC.z, 0, 0, 0, mR.x, mR.y, mR.z));
      b.add(sph(d, 1, 14, 10), INK, mat(0, -0.015, 0.272, 0, 0, 0, 0.045, 0.03, 0.032));
      for (const c of eyes) eye(b, d, c, 0.058, 0.07, WOLF, 0.1, -0.18);
      // forehead fur marks
      for (const x of [-0.04, 0, 0.04]) b.add(box(0.012, 0.045, 0.01), WOLF_D, mat(x, 0.18, 0.165, -0.5, 0, -x * 4));
    },
    mouth(b, e, d) {
      if (e === 'happy') lips(b, d, { surf, w: 0.07, color: '', open: true, inner: '#3a1010', up: (u) => -0.085 + 0.01 * u * u, lo: (u) => -0.09 - 0.05 * (1 - u * u) });
      else if (e === 'sad') lips(b, d, { surf, w: 0.065, color: '', open: false, up: (u) => -0.12 + 0.025 * (1 - u * u), lo: (u) => -0.12 });
      else {
        lips(b, d, { surf, w: 0.075, color: '', open: false, up: (u) => -0.1 + 0.012 * u * u + 0.02 * u, lo: (u) => -0.1 });
        const x = 0.04, y = -0.096; b.add(new THREE.ConeGeometry(0.009, 0.026, 5), '#ffffff', mat(x, y - 0.013, surf(x, y) + 0.004, 0, 0, PI));
      }
    },
    top: 0.17, hatW: 0.25, hatZ: -0.03, hatTilt: 0.2, R: 0.26, lift: 0.2, mouthAt: v3(0, -0.1, 0.28),
  };
}

// ----- Carnivore: a thick-cut seared steak with a face on its top side
const MEAT = '#a8432a', CRUST = '#5e2412', FAT = '#f3e0bd', FAT_S = '#d6a064';
const SK = 0.0066; // world units per SVG unit
/** SVG point (viewBox 0..100, y down) -> head space; the steak body art is scaled 0.88 about (50, 56). */
const steakXY = (x: number, y: number, body = false): [number, number] => {
  if (body) { x = 50 + (x - 50) * 0.88; y = 56 + (y - 56) * 0.88; }
  return [(x - 51) * SK, (57 - y) * SK];
};
function steakShape() {
  const tok = STEAK_PATH.match(/[MCZ]|-?\d*\.?\d+/g)!;
  const s = new THREE.Shape();
  let i = 0, cmd = '';
  const num = () => +tok[i++];
  const pt = () => steakXY(num(), num(), true);
  while (i < tok.length) {
    if (/[MCZ]/.test(tok[i])) cmd = tok[i++];
    if (cmd === 'M') { const [x, y] = pt(); s.moveTo(x, y); }
    else if (cmd === 'C') { const [a, b] = pt(), [c, d] = pt(), [e, f] = pt(); s.bezierCurveTo(a, b, c, d, e, f); }
    else if (cmd === 'Z') { s.closePath(); }
  }
  return s;
}
const SLAB = 0.11;
function carnivore(): HeadDef {
  const zf = SLAB / 2 + 0.018; // front face
  const surf = () => zf;
  const e1 = steakXY(37, 51), e2 = steakXY(60, 51);
  const eyes: [V3, V3] = [v3(e1[0], e1[1], zf + 0.022), v3(e2[0], e2[1], zf + 0.022)];
  const svgCurve = (fn: (u: number) => number): Curve => (u) => steakXY(0, fn(u))[1];
  const wx = (x0: number, x1: number) => ((x1 - x0) / 2) * SK;
  return {
    key: 'carnivore', skin: MEAT, hand: '#c9643c', lid: MEAT, def: 'normal', eyes, ball: 0.046,
    rest: REST(0.28), droop: DROOP(0.38),
    build(b, d) {
      const g = new THREE.ExtrudeGeometry(steakShape(), { depth: SLAB, bevelEnabled: true, bevelThickness: 0.018, bevelSize: 0.014, bevelSegments: d ? 1 : 3, curveSegments: d ? 6 : 12 });
      g.translate(0, 0, -SLAB / 2);
      // split caps (textured with the baked steak art) from the seared side wall
      const caps = new THREE.BufferGeometry(), side = new THREE.BufferGeometry();
      const P = g.attributes.position.array as Float32Array, N = g.attributes.normal.array as Float32Array;
      const [g0, g1] = g.groups;
      const slice = (dst: THREE.BufferGeometry, gr: { start: number; count: number }, uvFn?: (x: number, y: number) => [number, number]) => {
        const p = P.slice(gr.start * 3, (gr.start + gr.count) * 3), n = N.slice(gr.start * 3, (gr.start + gr.count) * 3);
        dst.setAttribute('position', new THREE.BufferAttribute(p, 3)); dst.setAttribute('normal', new THREE.BufferAttribute(n, 3));
        const uv = new Float32Array(gr.count * 2);
        if (uvFn) for (let k = 0; k < gr.count; k++) { const [u, v] = uvFn(p[k * 3], p[k * 3 + 1]); uv[k * 2] = u; uv[k * 2 + 1] = v; }
        dst.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      };
      slice(caps, g0, (x, y) => [(x / SK + 51) / 100, 1 - (57 - y / SK) / 100]);
      slice(side, g1);
      g.dispose();
      b.add(caps, '#ffffff', undefined, R_STEAK);
      b.add(side, CRUST);
      // a stripe of fat along the side wall
      const pts = steakShape().getSpacedPoints(d ? 40 : 80).map((p) => v3(p.x * 1.035, p.y * 1.035, 0));
      b.add(tube(pts, () => 0.012, pts.length, 5, true), FAT_S);
      for (const c of eyes) eye(b, d, c, 0.046, 0.056, MEAT, 0.14, -0.24);
      const [nx, ny] = steakXY(49, 62);
      b.add(sph(d, 1, 12, 8), FAT, mat(nx, ny, zf + 0.006, 0, 0, 0, 0.03, 0.022, 0.012));
    },
    mouth(b, e, d) {
      // mouth curves are given in the 2D art's coordinates (x 33..67), centred on the steak's face
      const S = { surf, w: wx(33, 67), color: '', open: false } as const;
      const m = new GeoBuilder();
      if (e === 'happy') lips(m, d, { ...S, open: true, inner: '#3a1410', tongue: '#e57d7d', up: svgCurve((u) => 67 - u * u), lo: svgCurve((u) => 68 + 11 * (1 - u * u)) });
      else if (e === 'sad') lips(m, d, { ...S, w: wx(37, 63), up: svgCurve((u) => 70 + 6 * u * u), lo: svgCurve((u) => 70 + 6 * u * u) });
      else lips(m, d, { ...S, up: svgCurve((u) => 75 - 7 * u * u - (e === 'smug' ? 3 * u : u)), lo: svgCurve((u) => 75 - 7 * u * u) });
      const g = m.build(); g.translate(steakXY(50, 0)[0], 0, 0);
      b.addBuilt(g);
    },
    top: 0.17, hatW: 0.22, hatZ: 0, hatTilt: 0.05, R: 0.3, lift: 0.18, mouthAt: v3(0, -0.11, 0.14),
  };
}

// ----- Felt: a simple stylised person
const SKINS = ['#f1c7a5', '#e0ac85', '#c68a62', '#9c6644', '#6e4630'];
const HAIRS = ['#2a1c14', '#4a3020', '#8a5a2b', '#c9a15b', '#1a1a1a', '#7a7a80'];
function person(seed: number): HeadDef {
  const skin = SKINS[seed % SKINS.length], hair = HAIRS[(seed >> 3) % HAIRS.length], style = (seed >> 6) % 4;
  const C = v3(0, 0, 0), Rr = v3(0.19, 0.225, 0.19);
  const surf = (x: number, y: number) => ellZ(x, y, C, Rr);
  const eyes: [V3, V3] = [v3(-0.068, 0.035, surf(-0.068, 0.035) - 0.012), v3(0.068, 0.035, surf(0.068, 0.035) - 0.012)];
  return {
    key: 'person' + (seed % 240), skin, hand: skin, lid: skin, def: 'normal', eyes, ball: 0.03,
    rest: REST(0.12, 0.45, 0.3), droop: DROOP(0.3),
    build(b, d) {
      b.add(sph(d, 1, 24, 18), skin, mat(0, 0, 0, 0, 0, 0, Rr.x, Rr.y, Rr.z));
      for (const s of [-1, 1]) b.add(sph(d, 1, 10, 8), skin, mat(s * 0.185, 0, -0.01, 0, 0, 0, 0.035, 0.055, 0.03));
      // hair
      const capG = new THREE.SphereGeometry(1, d ? 14 : 24, d ? 8 : 12, 0, PI * 2, 0, style === 3 ? PI * 0.4 : PI * 0.52);
      b.add(capG, hair, mat(0, 0.01, -0.02, -0.62, 0, 0, Rr.x * 1.08, Rr.y * 1.05, Rr.z * 1.1));
      // a swept fringe
      if (style !== 3) b.add(sph(d, 1, 16, 10), hair, mat(-0.06, 0.16, 0.1, 0.5, 0.2, 0.5, 0.13, 0.05, 0.09));
      if (style === 1) b.add(sph(d, 1, 16, 12), hair, mat(0, -0.06, -0.09, 0, 0, 0, 0.19, 0.2, 0.12));
      if (style === 2) b.add(sph(d, 0.075, 14, 10), hair, mat(0, 0.2, -0.1));
      if (style === 3) b.add(sph(d, 1, 16, 12), hair, mat(0, -0.12, 0.08, 0, 0, 0, 0.15, 0.1, 0.12));
      for (const c of eyes) {
        b.add(sph(d, 0.03, 14, 10), '#1b1512', mat(c.x, c.y, c.z, 0, 0, 0, 1, 1.15, 0.8));
        b.add(sph(1, 0.008, 6, 5), '#ffffff', mat(c.x - 0.009, c.y + 0.012, c.z + 0.022));
        b.add(box(0.06, 0.012, 0.012), hair, mat(c.x, c.y + 0.065, surf(c.x, c.y + 0.065) + 0.004, -0.2, 0, -Math.sign(c.x) * 0.12));
      }
      b.add(sph(d, 0.028, 12, 8), lerpHex(skin, '#b05a40', 0.25), mat(0, -0.035, surf(0, -0.035) + 0.008));
      for (const s of [-1, 1]) b.add(sph(1, 1, 10, 6), '#e98a7a', mat(s * 0.105, -0.06, surf(s * 0.105, -0.06) - 0.012, 0, 0, 0, 0.035, 0.02, 0.02));
    },
    mouth(b, e, d) {
      const y0 = style === 3 ? -0.115 : -0.11, zb = style === 3 ? 0.02 : 0;
      const s2 = (x: number, y: number) => surf(x, y) + zb;
      if (e === 'happy') lips(b, d, { surf: s2, w: 0.06, color: '', open: true, inner: '#5a1d1d', up: (u) => y0 + 0.025 + 0.008 * u * u, lo: (u) => y0 + 0.02 - 0.04 * (1 - u * u) });
      else if (e === 'sad') lips(b, d, { surf: s2, w: 0.05, color: '', open: false, up: (u) => y0 + 0.018 * (1 - u * u), lo: (u) => y0 });
      else lips(b, d, { surf: s2, w: 0.055, color: '', open: false, up: (u) => y0 + 0.02 * u * u + (e === 'smug' ? 0.012 * u : 0), lo: (u) => y0 });
    },
    top: 0.17, hatW: 0.2, hatZ: -0.01, hatTilt: 0.1, R: 0.22, lift: 0.22, mouthAt: v3(0, -0.11, 0.2),
  };
}

const HEADS = new Map<string, HeadDef>();
export function headDef(look: Look): HeadDef {
  const key = look.kind === 'person' ? 'person' + (look.seed % 240) : look.base;
  let h = HEADS.get(key);
  if (h) return h;
  if (look.kind === 'person') h = person(look.seed % 240);
  else {
    const PEPE = '#6cbf45', PEPE_D = '#4e9a33', LIPS = '#c75a3e';
    switch (look.base) {
      case 'smug': h = pepe('smug', PEPE, PEPE_D, LIPS, 'smug'); break;
      case 'feels': h = pepe('feels', '#7fbf5f', '#5b9a42', '#b56a55', 'sad'); break;
      case 'comfy': h = pepe('comfy', PEPE, PEPE_D, LIPS, 'happy'); break;
      case 'btc': h = pepe('btc', PEPE, PEPE_D, LIPS, 'smug'); break;
      case 'rare': h = pepe('rare', '#e6bd3a', '#b8901f', '#c2452f', 'normal', true); break;
      case 'brett': h = brett(); break;
      case 'andy': h = andy(); break;
      case 'landwolf': h = landwolf(); break;
      case 'carnivore': h = carnivore(); break;
      default: h = pepe('pepe', PEPE, PEPE_D, LIPS, 'normal');
    }
  }
  HEADS.set(key, h);
  return h;
}

// ---------------------------------------------------------------- hats (unit frame: brim ring radius 1 at y = 0, front +z)
function halfDome(d: Detail, sx: number, sy: number, sz: number) {
  return new THREE.SphereGeometry(1, d ? 16 : 26, d ? 7 : 12, 0, PI * 2, 0, PI / 2).applyMatrix4(mat(0, 0, 0, 0, 0, 0, sx, sy, sz));
}
/** A flat ring that is visible from both sides (two faces back to back). */
function disc2(d: Detail, r0: number, r1: number, fn?: (v: V3) => void) {
  const top = new THREE.RingGeometry(r0, r1, d ? 24 : 40, 3); top.rotateX(-PI / 2);
  const bot = new THREE.RingGeometry(r0, r1, d ? 24 : 40, 3); bot.rotateX(PI / 2); bot.translate(0, -0.035, 0);
  if (fn) { warp(top, fn); warp(bot, fn); }
  return [top, bot];
}
function hat(b: GeoBuilder, id: string, d: Detail) {
  switch (id) {
    case 'cap': case 'snapback': {
      const dome = id === 'cap' ? '#d93a2f' : '#1d1d24', brim = id === 'cap' ? '#a82820' : BTC;
      b.add(halfDome(d, 1.02, 0.78, 1.04), dome);
      const br = new THREE.CylinderGeometry(1, 1, 0.07, d ? 14 : 24, 1, false, -PI / 2, PI);
      b.add(br, brim, mat(0, 0.02, 0.25, 0.14, 0, 0, 1.0, 1, 1.55));
      b.add(sph(d, 0.09, 10, 8), id === 'cap' ? '#a82820' : '#1d1d24', mat(0, 0.78, 0));
      if (id === 'snapback') {
        b.add(cyl(d, 1.04, 1.04, 0.16, 24, true), BTC, mat(0, 0.06, 0));
        const c = new THREE.CircleGeometry(0.32, d ? 16 : 28);
        b.add(c, '#ffffff', mat(0, 0.36, 0.93, -0.42, 0, 0), R_BTC);
      }
      break;
    }
    case 'beanie':
      b.add(halfDome(d, 1.03, 1.05, 1.03), '#e0533d');
      b.add(cyl(d, 1.08, 1.08, 0.34, 26), '#f4ead2', mat(0, 0.1, 0));
      b.add(sph(d, 0.28, 14, 10), '#f4ead2', mat(0, 1.12, 0));
      b.add(torus(d, 0.86, 0.035, 30), '#b13a28', mat(0, 0.55, 0, PI / 2, 0, 0));
      break;
    case 'crown': {
      const n = 10, g = new THREE.CylinderGeometry(0.8, 0.76, 0.45, n * 2, 1, true);
      const P = g.attributes.position;
      for (let i = 0; i <= n * 2; i++) if (i % 2 === 0) P.setY(i, P.getY(i) + 0.42);
      g.computeVertexNormals();
      b.add(g, GOLD, mat(0, 0.24, 0));
      const inner = g.clone(); inner.scale(-0.97, 1, 0.97); // inside face, so it reads from any angle
      b.add(inner, '#c99a12', mat(0, 0.24, 0));
      b.add(cyl(d, 0.82, 0.82, 0.12, 24, true), '#d8a618', mat(0, 0.06, 0));
      for (let i = 0; i < n; i++) { const t = (i / n) * PI * 2 + PI / n * 0; b.add(sph(1, 0.07, 8, 6), '#ffe27a', mat(Math.sin(t + PI / (n)) * 0.8 * 0 + Math.sin(t) * 0.8, 0.9, Math.cos(t) * 0.8)); }
      b.add(sph(d, 0.12, 10, 8), '#d93a2f', mat(0, 0.22, 0.8));
      for (const s of [-1, 1]) b.add(sph(d, 0.09, 10, 8), '#3f73d6', mat(s * 0.56, 0.22, 0.58));
      break;
    }
    case 'cowboy': {
      for (const g of disc2(d, 0, 1.75, (v) => { v.y += 0.5 * (v.x / 1.75) ** 2 - 0.05 * (v.z / 1.75); })) b.add(g, '#9a6232');
      const cr = new THREE.CylinderGeometry(0.82, 0.92, 0.8, d ? 14 : 24, 3);
      warp(cr, (v) => { if (v.y > 0.2) v.y -= 0.22 * Math.exp(-((v.x / 0.32) ** 2)); });
      b.add(cr, '#b5773d', mat(0, 0.4, 0));
      b.add(cyl(d, 0.94, 0.95, 0.16, 24, true), '#5a3418', mat(0, 0.12, 0));
      break;
    }
    case 'pirate': {
      b.add(halfDome(d, 0.98, 0.85, 0.98), '#1b1b22');
      const up = (v: V3) => { const t = Math.atan2(v.x, v.z), r = Math.hypot(v.x, v.z), k = r / 1.7, c3 = 0.5 + 0.5 * Math.cos(3 * t); v.x *= 1 + 0.22 * c3; v.z *= 1 + 0.22 * c3; v.y += 0.85 * k * k * (1 - c3) * (k > 0.5 ? 1 : 0.6); };
      for (const g of disc2(d, 0.5, 1.7, up)) b.add(g, '#1b1b22');
      const rim: V3[] = [];
      for (let i = 0; i < 60; i++) { const t = (i / 60) * PI * 2, p = v3(Math.sin(t) * 1.7, 0, Math.cos(t) * 1.7); up(p); rim.push(p); }
      b.add(tube(rim, () => 0.05, 120, 5, true), '#d4a82a');
      b.add(new THREE.CircleGeometry(0.34, 24), '#ffffff', mat(0, 0.42, 0.9, -0.4, 0, 0), R_SKULL);
      break;
    }
  }
}

// ---------------------------------------------------------------- eyewear (head space)
function glasses(b: GeoBuilder, id: string, h: HeadDef, d: Detail) {
  const [l, r] = h.eyes, bl = h.ball;
  switch (id) {
    case 'shades': {
      for (const c of [l, r]) {
        const z = c.z + bl * 0.95;
        b.add(cyl(d, bl * 1.3, bl * 1.3, 0.016, 22), '#0d0d10', mat(c.x, c.y - bl * 0.1, z, PI / 2, 0, 0, 1, 1, 0.82));
        b.add(sph(1, 1, 8, 6), '#9fa6b2', mat(c.x - bl * 0.45, c.y + bl * 0.2, z + 0.01, 0, 0, 0.5, bl * 0.35, bl * 0.12, 0.006));
      }
      const zb = (l.z + r.z) / 2 + bl * 0.95;
      b.add(box(Math.abs(r.x - l.x) - bl * 2.2, 0.016, 0.016), '#0d0d10', mat((l.x + r.x) / 2, (l.y + r.y) / 2 + bl * 0.35, zb));
      for (const [c, s] of [[l, -1], [r, 1]] as const) b.add(box(0.014, 0.014, h.R * 0.9), '#0d0d10', mat(c.x + s * bl * 1.3, c.y + bl * 0.3, c.z + bl * 0.9 - h.R * 0.45, 0, -s * 0.12, 0));
      break;
    }
    case 'pixel': {
      const p = bl * 0.36, z = Math.max(l.z, r.z) + bl * 1.02, y = Math.max(l.y, r.y) + bl * 0.55;
      const x0 = l.x - bl * 1.35, x1 = r.x + bl * 1.35;
      b.add(box(x1 - x0, p, p), '#000000', mat((x0 + x1) / 2, y, z));
      for (const c of [l, r]) {
        const w = Math.round((bl * 2.5) / p), ex = c.x - (w * p) / 2;
        for (let row = 0; row < 3; row++) {
          const a = row === 2 ? 1 : 0, bb = row === 2 ? w - 1 : row === 1 ? w : w;
          for (let k = a; k < bb; k++) {
            const white = (row === 0 && (k === 1)) || (row === 1 && k === 2);
            b.add(box(p, p, p), white ? '#ffffff' : '#000000', mat(ex + (k + 0.5) * p, y - (row + 1) * p, z));
          }
        }
      }
      for (const [c, s] of [[l, -1], [r, 1]] as const) b.add(box(p * 0.7, p * 0.7, h.R * 0.9), '#000000', mat(c.x + s * bl * 1.3, y, z - h.R * 0.45));
      break;
    }
    case 'monocle': {
      const c = r;
      b.add(torus(d, bl * 1.22, 0.009, 24), '#d4a82a', mat(c.x, c.y, c.z + bl * 0.9));
      b.add(tube([v3(c.x + bl * 0.9, c.y - bl * 0.85, c.z + bl * 0.8), v3(c.x + bl * 1.4, c.y - bl * 2.4, c.z + bl * 0.3), v3(c.x + bl * 1.2, c.y - bl * 4.2, c.z - bl * 0.6)], () => 0.005, 12, 4), '#d4a82a');
      break;
    }
    case 'eyepatch': {
      const c = l;
      b.add(sph(d, 1, 16, 10), '#111111', mat(c.x, c.y - bl * 0.05, c.z + bl * 0.55, 0, 0, 0, bl * 1.25, bl * 1.15, bl * 0.55));
      // strap round the head (the flat steak just wears the patch)
      if (h.key !== 'carnivore') b.add(torus(d, h.R * 1.03, 0.009, 40), '#111111', mat(0, (l.y + r.y) / 2 - 0.02, 0, PI / 2 - 0.12, 0, 0.42));
      break;
    }
  }
}

// ---------------------------------------------------------------- torso (body space: hips pivot at origin)
export const SHOULDER = v3(0.205, 0.42, 0);
export const NECK_Y = 0.5;
const CHEST_C = v3(0, 0.27, 0), CHEST_R = v3(0.215, 0.27, 0.155);
const chestZ = (x: number, y: number, k = 1) => ellZ(x, y, CHEST_C, CHEST_R.clone().multiplyScalar(k));

interface OutfitDef { shirt: string; sleeve: string; cuff: string; stripes?: boolean }
export function outfitOf(look: Look): OutfitDef {
  if (look.kind === 'person') return { shirt: look.color, sleeve: look.color, cuff: lerpHex(look.color, '#000000', 0.3) };
  const base = BASES.find((x) => x.id === look.base) || BASES[0];
  switch (look.outfit) {
    case 'hoodie': return { shirt: '#5b6b7a', sleeve: '#5b6b7a', cuff: '#4a5866' };
    case 'suit': return { shirt: '#24283a', sleeve: '#24283a', cuff: '#f4f1ea' };
    case 'puffer': return { shirt: '#2f2f36', sleeve: '#34343c', cuff: '#1e1e24' };
    case 'tracksuit': return { shirt: '#1f4fa8', sleeve: '#1f4fa8', cuff: '#ffffff', stripes: true };
    case 'piratecoat': return { shirt: '#9b1d22', sleeve: '#9b1d22', cuff: '#d4a82a' };
    default: return { shirt: base.shirt, sleeve: base.shirt, cuff: lerpHex(base.shirt, '#000000', 0.25) };
  }
}

function chain(b: GeoBuilder, d: Detail, drop: number) {
  const pts: V3[] = [];
  for (let i = 0; i <= 16; i++) { const u = -1 + i / 8, x = u * 0.11, y = 0.47 - drop * (1 - u * u); pts.push(v3(x, y, chestZ(x, y) + 0.012 + (Math.abs(u) > 0.85 ? -0.02 : 0))); }
  const curve = new THREE.CatmullRomCurve3(pts);
  const n = d ? 12 : 20;
  for (let i = 0; i <= n; i++) {
    const p = curve.getPointAt(i / n), t = curve.getTangentAt(i / n);
    const m = new THREE.Matrix4().lookAt(new THREE.Vector3(), t, v3(0, 0, 1)).setPosition(p);
    const link = torus(1, 0.016, 0.006, 8, PI * 2, 4);
    link.rotateY(i % 2 ? PI / 2 : 0);
    b.add(link, GOLD, m);
  }
}

function torso(b: GeoBuilder, look: Look, h: HeadDef, d: Detail) {
  const o = outfitOf(look);
  const puff = look.kind === 'char' && look.outfit === 'puffer' ? 1.1 : 1;
  b.add(sph(d, 1, 26, 18), o.shirt, mat(CHEST_C.x, CHEST_C.y, CHEST_C.z, 0, 0, 0, CHEST_R.x * puff, CHEST_R.y * puff, CHEST_R.z * puff));
  b.add(cyl(d, 0.2 * puff, 0.19, 0.34, 20), o.shirt, mat(0, 0.08, 0, 0, 0, 0, 1, 1, 0.75));
  for (const s of [-1, 1]) b.add(sph(d, 0.08 * puff, 14, 10), o.shirt, mat(s * SHOULDER.x, SHOULDER.y, 0));
  const outfit = look.kind === 'char' ? look.outfit : '';
  const front = (x: number, y: number, k = 1) => chestZ(x, y, k);
  switch (outfit) {
    case 'hoodie': {
      const pts: V3[] = []; for (let i = 0; i <= 12; i++) { const a = -0.2 * PI + (i / 12) * 1.4 * PI; pts.push(v3(Math.cos(a) * 0.14, NECK_Y - 0.02 + 0.03 * Math.sin(a), -Math.sin(a) * 0.12 - 0.02)); }
      b.add(tube(pts, (t) => 0.05 * (0.6 + 0.4 * Math.sin(PI * t)), 16, 8), '#4a5866');
      for (const s of [-1, 1]) b.add(cyl(d, 0.008, 0.008, 0.12, 6), '#e8e8e8', mat(s * 0.035, 0.39, front(s * 0.035, 0.39) + 0.01));
      b.add(box(0.2, 0.08, 0.03), '#4f5d6b', mat(0, 0.15, front(0, 0.15) - 0.005, -0.1, 0, 0));
      break;
    }
    case 'suit': {
      const v = new THREE.ConeGeometry(0.075, 0.2, 3); v.rotateZ(PI); v.scale(1, 1, 0.25);
      b.add(v, '#f4f1ea', mat(0, 0.4, front(0, 0.4) - 0.004, 0.35, 0, 0));
      b.add(box(0.034, 0.16, 0.018), '#c4302b', mat(0, 0.36, front(0, 0.36) + 0.006, -0.25, 0, 0));
      b.add(sph(d, 0.022, 8, 6), '#c4302b', mat(0, 0.455, front(0, 0.455) + 0.006));
      for (const s of [-1, 1]) b.add(box(0.035, 0.2, 0.015), '#181b28', mat(s * 0.06, 0.38, front(s * 0.06, 0.38) + 0.003, -0.25, 0, s * 0.42));
      break;
    }
    case 'goldchain': chain(b, d, 0.1); break;
    case 'btcchain': {
      chain(b, d, 0.12);
      const y = 0.32, z = front(0, y) + 0.02;
      b.add(cyl(d, 0.05, 0.05, 0.014, 24), GOLD, mat(0, y, z, PI / 2, 0, 0));
      b.add(new THREE.CircleGeometry(0.046, 24), '#ffffff', mat(0, y, z + 0.008), R_BTC);
      break;
    }
    case 'puffer':
      for (const y of [0.12, 0.24, 0.36]) {
        const k = Math.sqrt(Math.max(0.2, 1 - ((y - CHEST_C.y) / (CHEST_R.y * puff)) ** 2));
        b.add(torus(d, CHEST_R.x * puff * k, 0.026, 30), '#26262c', mat(0, y, 0, PI / 2, 0, 0, 1, 1 * CHEST_R.z / CHEST_R.x, 1));
      }
      b.add(torus(d, 0.1, 0.045, 20), '#3a3a44', mat(0, NECK_Y - 0.04, 0, PI / 2, 0, 0));
      b.add(box(0.01, 0.34, 0.01), '#9a9aa2', mat(0, 0.3, front(0, 0.3, puff) + 0.004));
      break;
    case 'tracksuit':
      b.add(box(0.012, 0.32, 0.01), '#e8e8e8', mat(0, 0.3, front(0, 0.3) + 0.004));
      b.add(torus(d, 0.08, 0.02, 20), '#ffffff', mat(0, NECK_Y - 0.04, 0, PI / 2, 0, 0));
      for (const s of [-1, 1]) for (const k of [0, 1]) b.add(box(0.012, 0.018, 0.2), '#ffffff', mat(s * (SHOULDER.x - 0.01 + k * 0.03), SHOULDER.y + 0.06, 0, 0, 0, -s * 0.5));
      break;
    case 'piratecoat':
      for (const [y, s] of [[0.44, 0.05], [0.4, 0.045], [0.36, 0.04]]) b.add(sph(d, 1, 12, 8), '#f4f1ea', mat(0, y, front(0, y) + 0.01, 0, 0, 0, s, 0.03, 0.025));
      for (const s of [-1, 1]) {
        for (const y of [0.22, 0.29, 0.36]) b.add(sph(1, 0.014, 8, 6), GOLD, mat(s * 0.08, y, front(s * 0.08, y) + 0.004));
        b.add(cyl(d, 0.075, 0.08, 0.03, 16), '#d4a82a', mat(s * (SHOULDER.x + 0.01), SHOULDER.y + 0.07, 0, 0, 0, -s * 0.25));
        for (let k = 0; k < 7; k++) { const a = (k / 6) * PI - PI / 2; b.add(cyl(1, 0.008, 0.008, 0.05, 5), '#f2c230', mat(s * (SHOULDER.x + 0.01) + s * Math.cos(a) * 0.07, SHOULDER.y + 0.035, Math.sin(a) * 0.07)); }
        b.add(box(0.03, 0.22, 0.012), '#d4a82a', mat(s * 0.05, 0.36, front(s * 0.05, 0.36) + 0.004, -0.2, 0, s * 0.3));
      }
      b.add(torus(d, 0.08, 0.02, 20), '#f4f1ea', mat(0, NECK_Y - 0.04, 0, PI / 2, 0, 0));
      break;
    default:
      b.add(torus(d, 0.078, 0.02, 20), lerpHex(o.shirt, '#ffffff', 0.3), mat(0, NECK_Y - 0.04, 0, PI / 2, 0, 0));
      if (look.kind === 'char' && look.base === 'btc') {
        const y = 0.3, z = front(0, y);
        b.add(new THREE.CircleGeometry(0.07, 28), '#ffffff', mat(0, y, z + 0.004, -0.25, 0, 0), R_BTC);
      }
  }
}

// ---------------------------------------------------------------- arms (segment frame: from origin along +y; back of the arm +z)
export const L_UP = 0.2, L_FORE = 0.2;
function upperArm(b: GeoBuilder, o: OutfitDef, puff: number, d: Detail) {
  b.add(cap(d, 0.056 * puff, L_UP, 12), o.sleeve, mat(0, L_UP / 2, 0));
  if (o.stripes) for (const s of [-1, 1]) b.add(box(0.012, L_UP, 0.012), '#ffffff', mat(s * 0.02, L_UP / 2, 0.053));
}
function forearm(b: GeoBuilder, o: OutfitDef, watchId: string, puff: number, d: Detail) {
  b.add(cap(d, 0.05 * puff, L_FORE, 12), o.sleeve, mat(0, L_FORE / 2, 0));
  b.add(torus(d, 0.05 * puff, 0.016, 18), o.cuff, mat(0, L_FORE - 0.01, 0, PI / 2, 0, 0));
  if (o.stripes) for (const s of [-1, 1]) b.add(box(0.012, L_FORE, 0.012), '#ffffff', mat(s * 0.02, L_FORE / 2, 0.047));
  const wi = WATCH_IDX.get(watchId);
  if (wi !== undefined) {
    const w = WATCHES[wi];
    const y = L_FORE + 0.035, leather = w.id === 'journe';
    b.add(torus(d, 0.044, 0.014, 20, PI * 2, 6), leather ? '#2b1d16' : '#c2c7cd', mat(0, y, 0, PI / 2, 0, 0, 1, 1, 0.9));
    const oct = w.id === 'royaloak' || w.id === 'nautilus';
    const caseG = new THREE.CylinderGeometry(0.042, 0.042, 0.022, oct ? 8 : 26);
    b.add(caseG, w.id === 'journe' ? '#d9d4cc' : '#b9bec4', mat(0, y, 0.05, PI / 2, oct ? PI / 8 : 0, 0));
    b.add(new THREE.CircleGeometry(0.04, oct ? 8 : 28), '#ffffff', mat(0, y, 0.0615, 0, 0, oct ? PI / 8 : 0), R_WATCH(wi));
  }
}
// ---------------------------------------------------------------- legs (figure root space: seated on the chair, knees under the table)
function pantsOf(look: Look) {
  const outfit = look.kind === 'char' ? look.outfit : '';
  switch (outfit) {
    case 'suit': return { pants: '#24283a', shoe: '#14110f' };
    case 'tracksuit': return { pants: '#1f4fa8', shoe: '#f2f2f2' };
    case 'puffer': return { pants: '#26262c', shoe: '#e9e4da' };
    case 'piratecoat': return { pants: '#2b2b33', shoe: '#3a2410' };
    case 'hoodie': return { pants: '#3b4250', shoe: '#e9e4da' };
    default: return { pants: '#2f3d55', shoe: '#1d1712' };
  }
}
function legsGeo(b: GeoBuilder, look: Look, d: Detail) {
  const { pants, shoe } = pantsOf(look);
  b.add(sph(d, 1, 18, 12), pants, mat(0, -0.1, 0.0, 0, 0, 0, 0.17, 0.075, 0.13));
  for (const s of [-1, 1]) {
    b.add(cap(d, 0.068, 0.3, 12), pants, mat(s * 0.088, -0.11, 0.15, PI / 2 - 0.06, 0, 0));
    b.add(cap(d, 0.056, 0.36, 12), pants, mat(s * 0.092, -0.34, 0.33, -0.08, 0, 0));
    b.add(sph(d, 1, 12, 8), shoe, mat(s * 0.094, -0.58, 0.38, 0, 0, 0, 0.062, 0.042, 0.11));
  }
}

function handGeo(b: GeoBuilder, skin: string, side: number, d: Detail) {
  // side -1 = right hand, +1 = left hand. Fingers along +y, back of the hand +z.
  b.add(sph(d, 1, 16, 12), skin, mat(0, 0.045, 0, 0, 0, 0, 0.048, 0.055, 0.03));
  for (let k = 0; k < 4; k++) {
    const x = (k - 1.5) * 0.019;
    b.add(cap(1, 0.0135, 0.028, 8), skin, mat(x, 0.1 - Math.abs(k - 1.5) * 0.006, -0.006, 0.35, 0, -x * 1.5));
  }
  b.add(cap(1, 0.015, 0.03, 8), skin, mat(side * -0.045, 0.04, -0.012, 0.2, 0, side * -0.7));
}

// ---------------------------------------------------------------- props (hand frame)
function chipGeo(color: string, d: Detail) {
  const b = new GeoBuilder();
  b.add(cyl(d, 0.04, 0.04, 0.011, 18), color);
  for (let a = 0; a < 6; a++) { const t = (a / 6) * PI * 2; b.add(box(0.014, 0.0115, 0.006), '#ffffff', mat(Math.sin(t) * 0.037, 0, Math.cos(t) * 0.037, 0, t, 0)); }
  b.add(new THREE.CircleGeometry(0.028, 16), '#ffffff', mat(0, 0.0058, 0, -PI / 2, 0, 0), R_BTC);
  return b.build();
}

// ---------------------------------------------------------------- the kit: caches + materials
export class Kit {
  readonly toon: THREE.MeshToonMaterial;
  readonly outline: THREE.MeshBasicMaterial;
  readonly laser: THREE.MeshBasicMaterial;
  readonly laserCore: THREE.MeshBasicMaterial;
  readonly glow: THREE.MeshBasicMaterial;
  readonly hidden: THREE.MeshBasicMaterial;
  readonly tear: THREE.MeshToonMaterial;
  private atlas: Atlas;
  private ramp: THREE.DataTexture;
  private cache = new Map<string, THREE.BufferGeometry>();
  constructor(private theme: 'felt' | 'boysclub', font: string, onChange: () => void) {
    this.ramp = toonRamp();
    this.atlas = new Atlas(font, onChange);
    this.toon = new THREE.MeshToonMaterial({ vertexColors: true, map: this.atlas.tex, gradientMap: this.ramp });
    this.outline = outlineMaterial(INK, 0.0085);
    this.laser = new THREE.MeshBasicMaterial({ color: '#ff2a2a', transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false });
    this.laserCore = new THREE.MeshBasicMaterial({ color: '#ffd6d0', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
    this.glow = new THREE.MeshBasicMaterial({ color: '#ff3020' });
    this.hidden = new THREE.MeshBasicMaterial({ visible: false });
    this.tear = new THREE.MeshToonMaterial({ color: '#7cc7ff', gradientMap: this.ramp, transparent: true, opacity: 0.9 });
  }
  get btcRect() { return R_BTC; }
  get dogeRect() { return R_DOGE; }

  private memo(key: string, make: () => THREE.BufferGeometry) {
    let g = this.cache.get(key);
    if (!g) { g = make(); this.cache.set(key, g); }
    return g;
  }
  private built(key: string, fill: (b: GeoBuilder) => void) { return this.memo(key, () => { const b = new GeoBuilder(); fill(b); return b.build(); }); }

  head(look: Look, d: Detail) {
    const h = headDef(look);
    const hatId = look.kind === 'char' ? look.hat : '';
    return this.built(`head:${h.key}:${hatId}:${d}`, (b) => {
      h.build(b, d);
      if (hatId) {
        const hb = new GeoBuilder(); hat(hb, hatId, d);
        const g = hb.build();
        b.addBuilt(g, mat(0, h.top, h.hatZ, -h.hatTilt, 0, 0, h.hatW));
      }
    });
  }
  mouth(look: Look, e: Expr, d: Detail) { const h = headDef(look); return this.built(`mouth:${h.key}:${e}:${d}`, (b) => h.mouth(b, e, d)); }
  lid(look: Look, d: Detail) {
    const h = headDef(look);
    return this.built(`lid:${h.key}:${d}`, (b) => {
      b.add(new THREE.SphereGeometry(h.ball * 1.12, d ? 12 : 20, d ? 5 : 8, 0, PI * 2, 0, PI / 2), h.lid);
      // a darker lash line along the lid's edge
      b.add(torus(d, h.ball * 1.12, Math.max(0.0045, h.ball * 0.07), 20), lerpHex(h.lid, '#000000', 0.55), mat(0, 0, 0, PI / 2, 0, 0));
    });
  }
  glasses(look: Look, id: string, d: Detail) { const h = headDef(look); return this.built(`gl:${h.key}:${id}:${d}`, (b) => glasses(b, id, h, d)); }
  hood(look: Look, d: Detail) {
    const h = headDef(look);
    return this.built(`hood:${h.key}:${d}`, (b) => {
      const g = new THREE.SphereGeometry(h.R * 1.2, d ? 16 : 26, d ? 10 : 16, 0.8 * PI, 1.4 * PI, 0, 0.78 * PI);
      b.add(g, '#3d4652', mat(0, 0.03, -0.04, 0, 0, 0, 1.05, 1.05, 1));
      const rim: V3[] = [];
      for (let i = 0; i <= 16; i++) { const t = (i / 16) * 0.78 * PI, R = h.R * 1.2; rim.push(v3(-Math.cos(0.8 * PI) * Math.sin(t) * R * 1.05, Math.cos(t) * R * 1.05 + 0.03, Math.sin(0.8 * PI) * Math.sin(t) * R - 0.04)); }
      b.add(tube(rim, () => 0.022, 20, 6), '#4a5866');
      b.add(tube(rim.map((p) => v3(-p.x, p.y, p.z)), () => 0.022, 20, 6), '#4a5866');
    });
  }
  torso(look: Look, d: Detail) {
    const h = headDef(look);
    const key = look.kind === 'char' ? `${look.base}:${look.outfit}` : `p:${look.color}:${h.key}`;
    return this.built(`torso:${key}:${d}`, (b) => torso(b, look, h, d));
  }
  upper(look: Look, d: Detail) { const o = outfitOf(look); const puff = look.kind === 'char' && look.outfit === 'puffer' ? 1.15 : 1; return this.built(`up:${o.sleeve}:${o.stripes}:${puff}:${d}`, (b) => upperArm(b, o, puff, d)); }
  fore(look: Look, watchId: string, d: Detail) { const o = outfitOf(look); const puff = look.kind === 'char' && look.outfit === 'puffer' ? 1.15 : 1; return this.built(`fore:${o.sleeve}:${o.cuff}:${o.stripes}:${watchId}:${puff}:${d}`, (b) => forearm(b, o, watchId, puff, d)); }
  /** The neck is its own mesh so first person can hide it along with the head. */
  neck(look: Look, d: Detail) { const h = headDef(look); return this.built(`neck:${h.hand}:${d}`, (b) => b.add(cyl(d, 0.07, 0.08, 0.14, 14), h.hand, mat(0, NECK_Y - 0.03, 0))); }
  legs(look: Look, d: Detail) { const k = pantsOf(look); return this.built(`legs:${k.pants}:${k.shoe}:${d}`, (b) => legsGeo(b, look, d)); }
  hand(look: Look, side: number, d: Detail) { const h = headDef(look); return this.built(`hand:${h.hand}:${side}:${d}`, (b) => handGeo(b, h.hand, side, d)); }
  parrot(d: Detail) {
    return this.built(`parrot:${d}`, (b) => {
      b.add(sph(d, 1, 16, 12), '#e8342c', mat(0, 0.07, 0, 0.25, 0, 0, 0.05, 0.08, 0.05));
      b.add(sph(d, 0.045, 14, 10), '#e8342c', mat(0, 0.155, 0.02));
      b.add(new THREE.ConeGeometry(0.018, 0.045, 8), '#f4d34a', mat(0, 0.145, 0.07, PI / 2 + 0.5, 0, 0));
      for (const s of [-1, 1]) { b.add(sph(1, 0.012, 8, 6), '#ffffff', mat(s * 0.03, 0.17, 0.045)); b.add(sph(1, 0.006, 6, 4), INK, mat(s * 0.034, 0.172, 0.053)); }
      for (const s of [-1, 1]) b.add(sph(d, 1, 12, 8), '#f2c230', mat(s * 0.045, 0.06, -0.005, 0.2, 0, 0, 0.015, 0.05, 0.035));
      b.add(new THREE.ConeGeometry(0.03, 0.14, 8), '#2f7fd8', mat(0, -0.03, -0.06, -0.6, 0, 0));
      b.add(new THREE.ConeGeometry(0.02, 0.12, 6), '#f2c230', mat(0, -0.02, -0.07, -0.75, 0, 0));
      for (const s of [-1, 1]) b.add(cap(1, 0.008, 0.025, 5), '#6b5b4b', mat(s * 0.02, -0.005, 0.02, PI / 2, 0, 0));
    });
  }
  chair() {
    const leather = this.theme === 'boysclub' ? '#3a2410' : '#3a2218';
    return this.built('chair', (b) => {
      b.add(new THREE.CylinderGeometry(0.28, 0.28, 0.07, 20, 1, false, -PI / 2, PI), leather, mat(0, 0.22, -0.24, -PI / 2, 0, 0));
      b.add(box(0.56, 0.4, 0.07), leather, mat(0, 0.02, -0.24));
      b.add(box(0.5, 0.08, 0.44), leather, mat(0, -0.2, -0.04));
      b.add(cyl(0, 0.035, 0.035, 0.9, 10), '#2a2a2e', mat(0, -0.65, -0.04));
      b.add(cyl(0, 0.22, 0.24, 0.03, 18), '#2a2a2e', mat(0, -1.1, -0.04));
      for (let i = 0; i < 7; i++) { const t = -0.9 + (i / 6) * 1.8; b.add(sph(1, 0.014, 6, 4), this.theme === 'boysclub' ? BTC : '#c9a15b', mat(Math.sin(t) * 0.26, 0.22 + Math.cos(t) * 0.26 - 0.02, -0.2)); }
    });
  }
  chip(color: string, d: Detail) { return this.memo(`chip:${color}:${d}`, () => chipGeo(color, d)); }
  phone() {
    return this.built('phone', (b) => {
      b.add(box(0.075, 0.14, 0.012), '#1b1b20');
      b.add(new THREE.PlaneGeometry(0.066, 0.124), '#ffffff', mat(0, 0, -0.0065, 0, PI, 0), R_SCREEN);
    });
  }
  coin(doge: boolean, r = 0.05) {
    return this.built(`coin:${doge}:${r}`, (b) => {
      b.add(cyl(0, r, r, r * 0.22, 28), doge ? '#c9a227' : '#e07f0c', mat(0, 0, 0, PI / 2, 0, 0));
      b.add(new THREE.CircleGeometry(r * 0.96, 28), '#ffffff', mat(0, 0, r * 0.111), doge ? R_DOGE : R_BTC);
      b.add(new THREE.CircleGeometry(r * 0.96, 28), '#ffffff', mat(0, 0, -r * 0.111, 0, PI, 0), doge ? R_DOGE : R_BTC);
    });
  }
  beam() {
    return this.memo('beam', () => { const g = new THREE.ConeGeometry(0.024, 1.1, 10, 1, true); g.translate(0, -0.55, 0); g.rotateX(-PI / 2); return g; });
  }
  beamCore() { return this.memo('beamcore', () => { const g = new THREE.CylinderGeometry(0.005, 0.005, 1.1, 6, 1, true); g.translate(0, 0.55, 0); g.rotateX(PI / 2); return g; }); }
  ball() { return this.memo('ball', () => new THREE.SphereGeometry(1, 14, 10)); }
  hitbox() { return this.memo('hit', () => new THREE.BoxGeometry(0.7, 1.2, 0.6).translate(0, 0.45, 0.05)); }
  dispose() {
    for (const g of this.cache.values()) g.dispose();
    this.cache.clear();
    for (const m of [this.toon, this.outline, this.laser, this.laserCore, this.glow, this.hidden, this.tear]) m.dispose();
    this.atlas.dispose(); this.ramp.dispose();
  }
}
