// Small procedural-geometry toolkit for the 3D characters: merge many coloured primitives into one
// vertex-coloured BufferGeometry (one draw call per rigid body part), tubes with varying radius, ribbons,
// a stepped toon ramp and an inverted-hull outline material.
import * as THREE from 'three';

/** Atlas rectangle in UV space: [u0, v0, du, dv]. */
export type Rect = [number, number, number, number];

/** UV of a pure-white texel in the atlas (untextured parts sample it, so the vertex colour shows as is). */
export const WHITE_UV: [number, number] = [8 / 1024, 1 - 8 / 512];

interface Part { g: THREE.BufferGeometry; color: THREE.Color | null; rect?: Rect }

/** Collects primitives (already transformed) with a colour and an optional atlas rect, then merges them. */
export class GeoBuilder {
  private parts: Part[] = [];
  add(g: THREE.BufferGeometry, color: THREE.ColorRepresentation, m?: THREE.Matrix4, rect?: Rect) {
    if (m) g.applyMatrix4(m);
    this.parts.push({ g, color: new THREE.Color(color), rect });
    return this;
  }
  /** Add an already merged geometry (keeps its own colours and UVs). */
  addBuilt(g: THREE.BufferGeometry, m?: THREE.Matrix4) {
    if (m) g.applyMatrix4(m);
    this.parts.push({ g, color: null });
    return this;
  }
  get size() { return this.parts.length; }
  build(): THREE.BufferGeometry {
    let nv = 0, ni = 0;
    for (const p of this.parts) { const c = p.g.attributes.position.count; nv += c; ni += p.g.index ? p.g.index.count : c; }
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), col = new Float32Array(nv * 3);
    const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    let vo = 0, io = 0;
    for (const p of this.parts) {
      const g = p.g;
      if (!g.attributes.normal) g.computeVertexNormals();
      const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, Cc = g.attributes.color;
      for (let i = 0; i < P.count; i++) {
        const o = (vo + i) * 3;
        pos[o] = P.getX(i); pos[o + 1] = P.getY(i); pos[o + 2] = P.getZ(i);
        nor[o] = N.getX(i); nor[o + 1] = N.getY(i); nor[o + 2] = N.getZ(i);
        const u = (vo + i) * 2;
        if (!p.color) { col[o] = Cc.getX(i); col[o + 1] = Cc.getY(i); col[o + 2] = Cc.getZ(i); uv[u] = U.getX(i); uv[u + 1] = U.getY(i); continue; }
        col[o] = p.color.r; col[o + 1] = p.color.g; col[o + 2] = p.color.b;
        if (p.rect && U) { uv[u] = p.rect[0] + U.getX(i) * p.rect[2]; uv[u + 1] = p.rect[1] + U.getY(i) * p.rect[3]; }
        else { uv[u] = WHITE_UV[0]; uv[u + 1] = WHITE_UV[1]; }
      }
      if (g.index) for (let k = 0; k < g.index.count; k++) idx[io++] = g.index.getX(k) + vo;
      else for (let k = 0; k < P.count; k++) idx[io++] = vo + k;
      vo += P.count;
      g.dispose();
    }
    this.parts = [];
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    out.setIndex(new THREE.BufferAttribute(idx, 1));
    out.computeBoundingSphere();
    return out;
  }
}

const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
/** Transform: translate, rotate (XYZ Euler), scale. */
export function mat(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  return new THREE.Matrix4().compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
}

/** Detail level: 0 = full, 1 = reduced (big tables). */
export type Detail = 0 | 1;
export const sph = (d: Detail, r = 1, w = 22, h = 16) => new THREE.SphereGeometry(r, d ? Math.ceil(w * 0.6) : w, d ? Math.ceil(h * 0.6) : h);
export const cyl = (d: Detail, rt: number, rb: number, h: number, seg = 18, open = false) => new THREE.CylinderGeometry(rt, rb, h, d ? Math.max(6, Math.ceil(seg * 0.6)) : seg, 1, open);
export const cap = (d: Detail, r: number, len: number, seg = 14) => new THREE.CapsuleGeometry(r, len, d ? 3 : 5, d ? Math.ceil(seg * 0.6) : seg);
export const torus = (d: Detail, R: number, r: number, seg = 28, arc = Math.PI * 2, rad = 8) => new THREE.TorusGeometry(R, r, d ? 5 : rad, d ? Math.ceil(seg * 0.6) : seg, arc);
export const box = (w: number, h: number, dd: number) => new THREE.BoxGeometry(w, h, dd);

/** Tube along a Catmull-Rom curve through `pts` with radius r(t), t in 0..1. Ends taper if r does. */
export function tube(pts: THREE.Vector3[], r: (t: number) => number, seg = 20, rad = 7, closed = false) {
  const curve = new THREE.CatmullRomCurve3(pts, closed);
  const g = new THREE.TubeGeometry(curve, seg, 1, rad, closed);
  const P = g.attributes.position, c = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) {
    curve.getPointAt(Math.min(1, i / seg), c);
    const rr = r(i / seg);
    for (let j = 0; j <= rad; j++) {
      const k = i * (rad + 1) + j;
      P.setXYZ(k, c.x + (P.getX(k) - c.x) * rr, c.y + (P.getY(k) - c.y) * rr, c.z + (P.getZ(k) - c.z) * rr);
    }
  }
  g.computeVertexNormals();
  return g;
}

/** A flat strip between two polylines of equal length (mouth interiors and the like), facing +z. */
export function ribbon(a: THREE.Vector3[], b: THREE.Vector3[]) {
  const n = Math.min(a.length, b.length);
  const pos: number[] = [], idx: number[] = [], uv: number[] = [];
  for (let i = 0; i < n; i++) { pos.push(a[i].x, a[i].y, a[i].z, b[i].x, b[i].y, b[i].z); uv.push(i / (n - 1), 1, i / (n - 1), 0); }
  for (let i = 0; i < n - 1; i++) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  // face the viewer (+z) whichever way the strip was wound
  g.computeVertexNormals();
  const N = g.attributes.normal;
  let flip = 0; for (let i = 0; i < N.count; i++) flip += N.getZ(i);
  if (flip < 0) { const ix = g.index!; for (let k = 0; k < ix.count; k += 3) { const t = ix.getX(k + 1); ix.setX(k + 1, ix.getX(k + 2)); ix.setX(k + 2, t); } g.computeVertexNormals(); }
  return g;
}

/** Bend a geometry's vertices with a function (in place). */
export function warp(g: THREE.BufferGeometry, fn: (v: THREE.Vector3) => void) {
  const P = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) { v.set(P.getX(i), P.getY(i), P.getZ(i)); fn(v); P.setXYZ(i, v.x, v.y, v.z); }
  g.computeVertexNormals();
  return g;
}

/** Three-step ramp for MeshToonMaterial: flat, cartoon shading. */
export function toonRamp() {
  const t = new THREE.DataTexture(new Uint8Array([110, 190, 255]), 3, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

/** Inverted-hull outline: back faces pushed out along the normal, in a flat ink colour. */
export function outlineMaterial(color: THREE.ColorRepresentation, width: number) {
  const m = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.ow = { value: width };
    sh.vertexShader = 'uniform float ow;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed += normalize(normal) * ow;');
  };
  m.customProgramCacheKey = () => 'outline' + width;
  return m;
}
