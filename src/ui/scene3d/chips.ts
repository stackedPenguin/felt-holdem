// All chips on the table in one InstancedMesh (3 draw calls: side, top, bottom).
// Per-instance colour tints the chip body; the textures' alpha paints the edge stripes / inlays on top.
import * as THREE from 'three';
import { drawChipSide, drawChipTop, makeCanvasTexture, type Palette, type Fonts } from './textures';

export const CHIP_R = 0.13, CHIP_H = 0.032;
const CAP = 700;

const FELT_DENOMS: [number, string][] = [
  [1, '#efe8d8'], [5, '#b3261e'], [25, '#2a7a45'], [100, '#222226'], [500, '#6b3fa0'], [1000, '#d9a93a'],
  [5000, '#c8642a'], [25000, '#3567b0'], [100000, '#8b1f4a'], [500000, '#1f7f7a'], [1e6, '#7a7a80'],
];
const COIN_DENOMS: [number, string][] = [
  [1, '#f2c27a'], [5, '#ffb547'], [25, '#f7931a'], [100, '#e07f0c'], [500, '#ffa733'], [1000, '#f7931a'],
  [5000, '#d9770a'], [25000, '#ffbe5c'], [100000, '#f08a12'], [500000, '#ffb547'], [1e6, '#f7931a'],
];

export interface Stack {
  x: number; y: number; z: number;
  amount: number;
  visible: boolean;
  /** 0..1 shrink, used for fades. */
  scale: number;
  /** 0..1 riffle/jiggle strength (chip actions). */
  wob?: number;
  /** Tilt of every chip about X (a flipped/tossed chip), radians. */
  spin?: number;
  /** Maximum number of chips drawn (a single flying coin = 1). */
  max?: number;
}

export function newStack(): Stack { return { x: 0, y: 0, z: 0, amount: 0, visible: false, scale: 1 }; }

const COLS: [number, number][] = [[0, 0], [1, 0], [0.5, 0.86], [-0.5, 0.86], [-1, 0], [-0.5, -0.86], [0.5, -0.86], [1.5, 0.86], [-1.5, 0.86], [0, 1.72]];

export class Chips {
  readonly mesh: THREE.InstancedMesh;
  private side: THREE.CanvasTexture;
  private top: THREE.CanvasTexture;
  private mats: THREE.MeshStandardMaterial[];
  private geo: THREE.CylinderGeometry;
  private denoms: [number, string][];
  private colors: THREE.Color[];
  private breakCache = new Map<number, number[]>();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();

  constructor(pal: Palette, fonts: Fonts, aniso: number) {
    const sc = document.createElement('canvas'); sc.width = 256; sc.height = 16;
    drawChipSide(sc, pal);
    const tc = document.createElement('canvas'); tc.width = tc.height = 128;
    drawChipTop(tc, pal, fonts);
    this.side = makeCanvasTexture(sc);
    this.top = makeCanvasTexture(tc, { aniso });
    const coin = pal.theme === 'boysclub';
    const mk = (map: THREE.Texture) => {
      const mat = new THREE.MeshStandardMaterial({ map, roughness: coin ? 0.4 : 0.55, metalness: coin ? 0.15 : 0.0, ...(coin ? { emissive: new THREE.Color('#3a1a00'), emissiveIntensity: 0.35 } : {}) });
      mat.onBeforeCompile = (sh) => {
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <map_fragment>', '')
          .replace('#include <color_fragment>', '#include <color_fragment>\n vec4 chipTx = texture2D( map, vMapUv );\n diffuseColor.rgb = mix( diffuseColor.rgb, chipTx.rgb, chipTx.a );');
      };
      mat.customProgramCacheKey = () => 'chip';
      return mat;
    };
    this.mats = [mk(this.side), mk(this.top), mk(this.top)];
    this.geo = new THREE.CylinderGeometry(CHIP_R, CHIP_R, CHIP_H, 28, 1);
    this.mesh = new THREE.InstancedMesh(this.geo, this.mats, CAP);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.denoms = coin ? COIN_DENOMS : FELT_DENOMS;
    this.colors = this.denoms.map(([, c]) => new THREE.Color(c));
    // allocate the colour buffer up front
    this.mesh.setColorAt(0, this.colors[0]);
  }

  /** Denomination indices, largest first. Keeps stacks readable: no single-chip pots, capped height. */
  private breakdown(amount: number) {
    const hit = this.breakCache.get(amount);
    if (hit) return hit;
    const out: number[] = [];
    let left = Math.round(amount);
    const maxDen = Math.max(1, amount / 3);
    for (let i = this.denoms.length - 1; i >= 0 && out.length < 40; i--) {
      const d = this.denoms[i][0];
      if (d > maxDen && i > 0) continue;
      while (left >= d && out.length < 40) { out.push(i); left -= d; }
    }
    if (!out.length && amount > 0) out.push(0);
    // trim the smallest chips past a readable height
    const res = out.slice(0, 24);
    if (this.breakCache.size > 400) this.breakCache.clear();
    this.breakCache.set(amount, res);
    return res;
  }

  layout(stacks: Iterable<Stack>, time = 0) {
    let n = 0;
    for (const st of stacks) {
      if (!st.visible || st.amount <= 0 || st.scale <= 0.01) continue;
      let chips = this.breakdown(st.amount);
      if (st.max && chips.length > st.max) chips = chips.slice(0, st.max);
      const wob = st.wob || 0;
      const perCol = chips.length > 16 ? 8 : chips.length > 8 ? 6 : 8;
      for (let j = 0; j < chips.length && n < CAP; j++) {
        const col = Math.floor(j / perCol), h = j % perCol;
        const [cx, cz] = COLS[col % COLS.length];
        const jitter = ((j * 7919) % 13) / 13 - 0.5;
        const k = st.scale;
        const wx = wob ? Math.sin(time * 0.021 + j * 1.3) * 0.035 * wob : 0;
        const wy = wob ? Math.max(0, Math.sin(time * 0.016 - h * 0.7)) * 0.05 * wob : 0;
        this.v.set(st.x + cx * CHIP_R * 2.05 * k + jitter * 0.012 + wx, st.y + (h + 0.5) * CHIP_H * k + wy, st.z + cz * CHIP_R * 2.05 * k + jitter * 0.01);
        this.e.set(st.spin || 0, j * 1.7 + col, 0);
        this.q.setFromEuler(this.e);
        this.s.setScalar(k);
        this.m.compose(this.v, this.q, this.s);
        this.mesh.setMatrixAt(n, this.m);
        this.mesh.setColorAt(n, this.colors[chips[j]]);
        n++;
      }
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  dispose() {
    this.geo.dispose();
    this.mats.forEach((m) => m.dispose());
    this.side.dispose();
    this.top.dispose();
    this.mesh.dispose();
  }
}
