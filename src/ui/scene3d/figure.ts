// A seated 3D character: rig, idle life (breathing, blinking, looking at the action) and a clip for every
// table action and game move. Arms are solved with two-bone IK towards hand targets in figure space, so
// a clip only says where the hands, head and torso should be; everything is blended smoothly.
import * as THREE from 'three';
import { Kit, headDef, SHOULDER, NECK_Y, L_UP, L_FORE, type Look, type Expr, type HeadDef } from './models';
import type { Detail } from './geom';

type V3 = THREE.Vector3;
const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const PI = Math.PI;
const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const ss = (a: number, b: number, k: number) => { const t = clamp((k - a) / (b - a)); return t * t * (3 - 2 * t); };
/** 0 -> 1 between a and b, 1 -> 0 between c and d. */
const bell = (k: number, a: number, b: number, c: number, d: number) => ss(a, b, k) * (1 - ss(c, d, k));
const env = (k: number) => Math.sin(PI * clamp(k));

export const HIP_Y = -0.05;
/** Height of the rail top in world units (hands rest on it). */
const RAIL_Y = 0.268;

export interface Pose {
  lean: number; twist: number; roll: number; dy: number; shrug: number; breath: number;
  hy: number; hp: number; hr: number;
  hand: [V3, V3]; hroll: [number, number]; hbend: [number, number];
  squint: number;
}
const newPose = (): Pose => ({ lean: 0, twist: 0, roll: 0, dy: 0, shrug: 0, breath: 0, hy: 0, hp: 0, hr: 0, hand: [v3(-0.16, RAIL_Y, 0.3), v3(0.16, RAIL_Y, 0.3)], hroll: [0, 0], hbend: [0, 0], squint: 0 });
function copyPose(o: Pose, a: Pose) {
  o.lean = a.lean; o.twist = a.twist; o.roll = a.roll; o.dy = a.dy; o.shrug = a.shrug; o.breath = a.breath; o.hy = a.hy; o.hp = a.hp; o.hr = a.hr;
  o.hand[0].copy(a.hand[0]); o.hand[1].copy(a.hand[1]); o.hroll[0] = a.hroll[0]; o.hroll[1] = a.hroll[1]; o.hbend[0] = a.hbend[0]; o.hbend[1] = a.hbend[1]; o.squint = a.squint;
}
function lerpPose(o: Pose, b: Pose, t: number) {
  const l = (x: number, y: number) => x + (y - x) * t;
  o.lean = l(o.lean, b.lean); o.twist = l(o.twist, b.twist); o.roll = l(o.roll, b.roll); o.dy = l(o.dy, b.dy); o.shrug = l(o.shrug, b.shrug); o.breath = l(o.breath, b.breath);
  o.hy = l(o.hy, b.hy); o.hp = l(o.hp, b.hp); o.hr = l(o.hr, b.hr); o.squint = l(o.squint, b.squint);
  for (const i of [0, 1]) { o.hand[i].lerp(b.hand[i], t); o.hroll[i] = l(o.hroll[i], b.hroll[i]); o.hbend[i] = l(o.hbend[i], b.hbend[i]); }
}

/** Figure-space spots on the table the hands reach for. */
export interface Spots { cards: V3; stack: V3; bet: V3; cup: V3; pot: V3; dealer: V3 }

export interface ClipData {
  /** Stare target (world). */
  target?: V3;
  /** Called at the midpoint of shades / hoodie. */
  toggle?: () => void;
  /** Sip: where the cup should be this frame (world), or null to put it back. */
  cup?: (world: V3 | null, tilt: number) => void;
  doge?: boolean;
}

interface Clip {
  dur: number;
  expr?: Expr;
  frame(p: Pose, k: number, t: number, f: Figure, d: ClipData): void;
  start?(f: Figure, d: ClipData): void;
  end?(f: Figure, d: ClipData): void;
}

const tmp = v3(), tmp2 = v3();
const toward = (out: V3, from: V3, to: V3, k: number) => out.copy(from).lerp(to, k);

export class Figure {
  readonly root = new THREE.Group();
  readonly look: Look;
  readonly h: HeadDef;
  private body = new THREE.Group();
  private neck = new THREE.Group();
  private head = new THREE.Group();
  private torso: THREE.Mesh;
  private neckMesh: THREE.Mesh;
  private headMesh: THREE.Mesh;
  private headGeo: THREE.BufferGeometry;
  private headGeoBare: THREE.BufferGeometry | null = null;
  private lids: THREE.Mesh[] = [];
  private mouth: THREE.Mesh;
  private glassesMesh: THREE.Mesh | null = null;
  private shadesMesh: THREE.Mesh | null = null;
  private hoodMesh: THREE.Mesh | null = null;
  private laser: THREE.Group | null = null;
  private arms: { up: THREE.Mesh; fore: THREE.Mesh; hand: THREE.Mesh }[] = [];
  private parrot: THREE.Mesh | null = null;
  private outlines: THREE.Mesh[] = [];
  readonly props = new Map<string, THREE.Object3D>();
  private beams: THREE.Object3D[] = [];
  private badge: { tex: THREE.CanvasTexture; mat: THREE.MeshToonMaterial; geo: THREE.BufferGeometry } | null = null;
  readonly hit: THREE.Mesh;
  /** Root-local spots for the hands. */
  spots: Spots = { cards: v3(0, 0.03, 0.9), stack: v3(-0.35, 0.03, 0.8), bet: v3(0, 0.03, 1.3), cup: v3(0.45, 0.33, 0.35), pot: v3(0, 0.03, 2), dealer: v3(0, 0.03, 2.5) };
  readonly headY: number;
  /** Rail top in figure units, and the resting hand spots on it ([right, left]; the figure faces +z, so its right is -x). */
  readonly ty: number;
  readonly rest: [V3, V3];

  // state
  private cur = newPose();
  private tgt = newPose();
  private exprBase: Expr;
  private exprMood: Expr | null = null;
  private exprShown: Expr | null = null;
  private clip: { c: Clip; id: string; t0: number; d: ClipData } | null = null;
  private lookW: V3 | null = null;
  private yawS = 0; pitchS = 0;
  private blinkAt = 0; private blinkEnd = 0;
  private folded = false; private out = false; private acting = 0;
  private phase = Math.random() * 10;
  private fp = false;
  private laserOn = false;
  private shadesOn = false; private hoodOn = false;
  private time = 0;

  constructor(private kit: Kit, look: Look, private detail: Detail, private chipColor: string, scale = 1) {
    this.look = look;
    this.root.scale.setScalar(scale);
    this.ty = RAIL_Y / scale;
    this.rest = [v3(-0.16, this.ty, 0.3), v3(0.16, this.ty, 0.3)];
    this.h = headDef(look);
    this.exprBase = this.h.def;
    const T = kit.toon;
    this.root.add(this.body);
    this.body.position.y = HIP_Y;
    this.torso = this.mesh(kit.torso(look, detail), this.body, true);
    this.neckMesh = this.mesh(kit.neck(look, detail), this.body, true);
    this.body.add(this.neck); this.neck.position.y = NECK_Y;
    this.neck.add(this.head); this.head.position.y = this.h.lift;
    this.headY = HIP_Y + NECK_Y + this.h.lift;
    this.headGeo = kit.head(look, detail);
    this.headMesh = this.mesh(this.headGeo, this.head, true);
    for (const c of this.h.eyes) { const l = this.mesh(kit.lid(look, detail), this.head, true); l.position.copy(c); l.rotation.order = 'ZXY'; this.lids.push(l); }
    this.mouth = this.mesh(kit.mouth(look, this.exprBase, detail), this.head, true);
    if (look.kind === 'char' && look.glasses && look.glasses !== 'laser') this.glassesMesh = this.mesh(kit.glasses(look, look.glasses, detail), this.head, true);
    if (look.kind === 'char' && look.glasses === 'laser') { this.ensureLaser(); this.laserOn = true; }
    const watch = look.kind === 'char' ? look.watch : '';
    for (const side of [-1, 1]) {
      const up = this.mesh(kit.upper(look, detail), this.root, true);
      const fore = this.mesh(kit.fore(look, side === 1 ? watch : '', detail), this.root, true);
      const hand = this.mesh(kit.hand(look, side, detail), this.root, true);
      this.arms.push({ up, fore, hand });
    }
    if (look.kind === 'char' && look.extra === 'parrot') { this.parrot = this.mesh(kit.parrot(detail), this.body, true); this.parrot.position.set(SHOULDER.x + 0.01, SHOULDER.y + 0.06, -0.02); }
    this.mesh(kit.legs(look, detail), this.root, true);
    const chair = new THREE.Mesh(kit.chair(), T); this.root.add(chair);
    if (look.kind === 'person') this.makeBadge(look.initials, look.color);
    this.hit = new THREE.Mesh(kit.hitbox(), kit.hidden);
    this.root.add(this.hit);
    this.blinkAt = 1 + Math.random() * 3;
    this.apply();
  }

  private mesh(g: THREE.BufferGeometry, parent: THREE.Object3D, outline: boolean) {
    const m = new THREE.Mesh(g, this.kit.toon);
    parent.add(m);
    if (outline) { const o = new THREE.Mesh(g, this.kit.outline); m.add(o); this.outlines.push(o); }
    return m;
  }

  private makeBadge(initials: string, color: string) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d')!;
    g.fillStyle = '#fbf6e9'; g.beginPath(); g.arc(64, 64, 62, 0, PI * 2); g.fill();
    g.lineWidth = 8; g.strokeStyle = color; g.beginPath(); g.arc(64, 64, 54, 0, PI * 2); g.stroke();
    g.fillStyle = '#201814'; g.font = '800 54px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(initials.slice(0, 2), 64, 68);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshToonMaterial({ map: tex });
    const geo = new THREE.CircleGeometry(0.055, 24);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(-0.09, 0.33, 0.158); m.rotation.set(-0.2, -0.4, 0);
    this.body.add(m);
    this.badge = { tex, mat, geo };
  }

  private ensureLaser() {
    if (this.laser) return this.laser;
    const g = new THREE.Group();
    for (const c of this.h.eyes) {
      const glow = new THREE.Mesh(this.kit.ball(), this.kit.glow); glow.position.copy(c); glow.scale.setScalar(this.h.ball * 1.04);
      const beam = new THREE.Mesh(this.kit.beam(), this.kit.laser); beam.position.copy(c); beam.position.z += this.h.ball;
      beam.rotation.set(0.04, Math.sign(c.x) * 0.07, 0);
      const core = new THREE.Mesh(this.kit.beamCore(), this.kit.laserCore); core.position.copy(beam.position); core.rotation.copy(beam.rotation);
      g.add(glow, beam, core);
      this.beams.push(beam, core);
    }
    g.visible = false;
    this.head.add(g);
    this.laser = g;
    return g;
  }

  private prop(name: string): THREE.Object3D {
    let p = this.props.get(name);
    if (p) return p;
    const hand = this.arms[0].hand;
    switch (name) {
      case 'chips': {
        p = new THREE.Group();
        const g = this.kit.chip(this.chipColor, this.detail);
        for (let i = 0; i < 6; i++) { const m = new THREE.Mesh(g, this.kit.toon); m.position.y = i * 0.012; p.add(m); }
        p.position.set(0, 0.05, -0.06); p.rotation.x = PI / 2;
        hand.add(p); break;
      }
      case 'chip': { p = new THREE.Mesh(this.kit.chip(this.chipColor, this.detail), this.kit.toon); p.position.set(0, 0.07, 0.045); p.rotation.x = PI / 2; hand.add(p); break; }
      case 'coin': { p = new THREE.Mesh(this.kit.coin(false, 0.04), this.kit.toon); p.position.set(0, 0.09, -0.03); hand.add(p); break; }
      case 'doge': { p = new THREE.Mesh(this.kit.coin(true, 0.04), this.kit.toon); p.position.set(0, 0.09, -0.03); hand.add(p); break; }
      case 'phone': { p = new THREE.Mesh(this.kit.phone(), this.kit.toon); p.position.set(0, 0.07, -0.04); p.rotation.set(0, 0, 0); hand.add(p); break; }
      case 'bigcoin': { p = new THREE.Mesh(this.kit.coin(false, 0.13), this.kit.toon); p.position.set(0, 0.3, 0.24); p.rotation.x = -0.15; this.body.add(p); break; }
      case 'tear': { p = new THREE.Mesh(this.kit.ball(), this.kit.tear); p.scale.set(0.016, 0.022, 0.016); this.head.add(p); break; }
      default: p = new THREE.Group();
    }
    p.visible = false;
    this.props.set(name, p);
    return p;
  }
  showProp(name: string, on: boolean) { if (on || this.props.has(name)) this.prop(name).visible = on; }

  // ---------------------------------------------------------------- public API
  /** World-space spots for the hands (cards, chips, bet line, cup, pot, dealer). */
  setSpots(w: Spots) {
    this.root.updateMatrixWorld(true);
    for (const k of Object.keys(w) as (keyof Spots)[]) this.spots[k] = this.root.worldToLocal(w[k].clone());
  }
  setMood(e: Expr | null) { this.exprMood = e; }
  setState(s: { folded: boolean; out: boolean; acting: boolean }) {
    this.folded = s.folded; this.out = s.out;
    if (s.acting && !this.acting) this.acting = this.time;
    if (!s.acting) this.acting = 0;
  }
  lookAt(w: V3 | null) { this.lookW = w ? (this.lookW || v3()).copy(w) : null; }
  setShades(on: boolean) {
    this.shadesOn = on;
    if (on && !this.shadesMesh) this.shadesMesh = this.mesh(this.kit.glasses(this.look, 'shades', this.detail), this.head, true);
    if (this.shadesMesh) this.shadesMesh.visible = on;
    if (this.glassesMesh) this.glassesMesh.visible = !on;
  }
  setHood(on: boolean) {
    this.hoodOn = on;
    if (on && !this.hoodMesh) this.hoodMesh = this.mesh(this.kit.hood(this.look, this.detail), this.head, true);
    if (this.hoodMesh) this.hoodMesh.visible = on;
    // hats come off under the hood
    if (this.look.kind === 'char' && this.look.hat) {
      if (!this.headGeoBare) this.headGeoBare = this.kit.head({ ...this.look, hat: '' }, this.detail);
      this.setHeadGeo(on ? this.headGeoBare : this.headGeo);
    }
  }
  private setHeadGeo(g: THREE.BufferGeometry) { this.headMesh.geometry = g; (this.headMesh.children[0] as THREE.Mesh).geometry = g; }
  get shades() { return this.shadesOn; }
  get hood() { return this.hoodOn; }
  /** First-person owner: hide only the head (the camera sits inside it); the body, arms, outfit and watch stay,
   *  so looking down from the eyes shows your own chest, lap and hands. */
  setFirstPerson(on: boolean) {
    if (on === this.fp) return;
    this.fp = on; this.head.visible = this.neckMesh.visible = !on;
  }
  setOutline(on: boolean) { for (const o of this.outlines) o.visible = on; }
  handWorld(i: 0 | 1, out = v3()) { return this.arms[i].hand.getWorldPosition(out); }
  headWorld(out = v3()) { return this.head.getWorldPosition(out); }
  /** Eye point for a first-person camera (world). */
  eyeWorld(out = v3()) {
    const e = this.h.eyes;
    out.set(0, (e[0].y + e[1].y) / 2, Math.max(e[0].z, e[1].z) * 0.4);
    return this.head.localToWorld(out);
  }
  get busy() { return !!this.clip; }

  play(id: string, d: ClipData = {}) {
    const c = CLIPS[id];
    if (!c) return;
    if (this.clip) this.clip.c.end?.(this, this.clip.d);
    this.clip = { c, id, t0: this.time, d };
    c.start?.(this, d);
  }

  // ---------------------------------------------------------------- per frame
  update(dt: number) {
    this.time += dt;
    const t = this.time + this.phase, p = this.tgt;
    // idle
    const idle = newPoseInto(p, this.rest);
    idle.breath = 0.012 * Math.sin(t * 1.7);
    idle.dy = 0.004 * Math.sin(t * 1.7 + 0.6);
    idle.hand[0].x += 0.006 * Math.sin(t * 0.7); idle.hand[1].z += 0.006 * Math.sin(t * 0.9 + 1);
    if (this.folded) { idle.lean = -0.12; idle.hand[0].set(-0.13, this.ty - 0.005, 0.24); idle.hand[1].set(0.13, this.ty - 0.005, 0.24); }
    if (this.out) { idle.lean = -0.16; idle.hp = 0.22; idle.hand[0].set(-0.12, this.ty - 0.15, 0.16); idle.hand[1].set(0.12, this.ty - 0.15, 0.16); }
    if (this.acting && !this.out) {
      idle.lean = 0.07;
      const th = ss(0, 1, this.time - this.acting - 1.2);
      if (th > 0 && !this.fp) {
        // thinking: right hand to the chin
        toward(idle.hand[0], idle.hand[0], tmp.set(-0.03, this.headY - this.h.lift * 0.55 - 0.08, 0.26 + this.h.R * 0.25), th);
        idle.hbend[0] = -0.5 * th; idle.hroll[0] = 0.6 * th; idle.hr = 0.12 * th;
      }
    }
    // look
    if (this.lookW && !this.fp) {
      this.root.worldToLocal(tmp.copy(this.lookW));
      tmp.y -= this.headY;
      const yaw = clamp(Math.atan2(tmp.x, tmp.z), -1.05, 1.05), pitch = clamp(Math.atan2(-tmp.y, Math.hypot(tmp.x, tmp.z)), -0.35, 0.45);
      const r = 1 - Math.exp(-dt * 5);
      this.yawS += (yaw - this.yawS) * r; this.pitchS += (pitch - this.pitchS) * r;
      idle.hy += this.yawS * 0.8; idle.hp += this.pitchS * 0.7; idle.twist = this.yawS * 0.18;
    }
    // clip
    let expr: Expr | null = null;
    if (this.clip) {
      const { c, t0, d } = this.clip;
      const k = (this.time - t0) / c.dur;
      if (k >= 1) { c.end?.(this, d); this.clip = null; }
      else { c.frame(p, k, this.time - t0, this, d); if (c.expr) expr = c.expr; }
    }
    // seen from my own eyes: keep my hands out in front and below the camera
    if (this.fp) for (const h of p.hand) { h.z = Math.max(h.z, 0.36); h.y = Math.min(h.y, this.headY - 0.26); }
    // blend towards the target
    lerpPose(this.cur, p, 1 - Math.exp(-dt * 16));
    // expression + lids
    const e = expr || this.exprMood || this.exprBase;
    if (e !== this.exprShown) { this.exprShown = e; this.mouth.geometry = this.kit.mouth(this.look, e, this.detail); (this.mouth.children[0] as THREE.Mesh).geometry = this.mouth.geometry; }
    if (this.time > this.blinkAt) { this.blinkEnd = this.time + 0.13; this.blinkAt = this.time + 2 + Math.random() * 3.5; }
    const blink = this.time < this.blinkEnd;
    const closed = blink ? 1 : clamp(this.h.rest[e] + this.cur.squint);
    const droop = this.h.droop[e];
    this.lids.forEach((l, i) => { l.rotation.x = -0.85 + closed * (PI / 2 + 0.85); l.rotation.z = (i ? -1 : 1) * droop; });
    // laser
    if (this.laser) {
      const on = this.laserOn || (this.clip?.id === 'laser');
      this.laser.visible = on && !this.fp;
      if (on) { const s = 0.85 + 0.25 * Math.sin(this.time * 18) + (this.clip?.id === 'laser' ? 0.5 : 0); for (const b of this.beams) b.scale.set(s, s, 1); }
    }
    if (this.parrot) { this.parrot.rotation.x = 0.08 * Math.sin(t * 2.3); this.parrot.rotation.y = 0.25 * Math.sin(t * 0.6); }
    this.apply();
  }

  private apply() {
    const p = this.cur;
    this.body.position.y = HIP_Y + p.dy;
    this.body.rotation.set(p.lean, p.twist, p.roll, 'YXZ');
    this.torso.scale.set(1 + p.breath, 1 + p.breath * 0.4, 1 + p.breath);
    this.neck.rotation.set(p.hp, p.hy, p.hr, 'YXZ');
    this.body.updateMatrix();
    for (const i of [0, 1] as const) this.placeArm(i);
  }

  private placeArm(i: 0 | 1) {
    const side = i === 0 ? -1 : 1, p = this.cur, a = this.arms[i];
    const S = tmpS.set(side * SHOULDER.x, SHOULDER.y + p.shrug, 0).applyMatrix4(this.body.matrix);
    const W = tmpW.copy(p.hand[i]);
    // keep the hand within a stretchy (toy) reach
    const max = (L_UP + L_FORE) * 1.55;
    tmpD.subVectors(W, S);
    let dist = tmpD.length();
    if (dist > max) { W.copy(S).addScaledVector(tmpD, max / dist); dist = max; }
    const stretch = Math.max(1, dist / ((L_UP + L_FORE) * 0.985));
    const l1 = L_UP * stretch, l2 = L_FORE * stretch;
    const dir = tmpD.subVectors(W, S).normalize();
    const a1 = (l1 * l1 - l2 * l2 + dist * dist) / (2 * Math.max(dist, 1e-4));
    const hh = Math.sqrt(Math.max(0, l1 * l1 - a1 * a1));
    const pole = tmpP.set(side * 0.9, -0.7, -0.35);
    pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    const E = tmpE.copy(S).addScaledVector(dir, a1).addScaledVector(pole, hh);
    seg(a.up, S, E, L_UP);
    seg(a.fore, E, W, L_FORE);
    a.hand.position.copy(W);
    a.hand.quaternion.copy(a.fore.quaternion).multiply(qTmp.setFromEuler(eTmp.set(p.hbend[i], p.hroll[i] * -side, 0, 'YXZ')));
  }

  dispose() {
    this.root.removeFromParent();
    if (this.badge) { this.badge.tex.dispose(); this.badge.mat.dispose(); this.badge.geo.dispose(); }
  }
}

const tmpS = v3(), tmpW = v3(), tmpD = v3(), tmpP = v3(), tmpE = v3();
const qTmp = new THREE.Quaternion(), eTmp = new THREE.Euler();
const mB = new THREE.Matrix4(), bx = v3(), by = v3(), bz = v3();
/** Put a segment mesh (built along +y with the given length) from a to b, its +z side facing up-ish. */
function seg(m: THREE.Object3D, a: V3, b: V3, len: number) {
  by.subVectors(b, a);
  const d = by.length() || 1e-4;
  by.divideScalar(d);
  bz.set(0, 1, -2 * by.y);
  bz.addScaledVector(by, -bz.dot(by));
  if (bz.lengthSq() < 1e-6) bz.set(0, 0, 1);
  bz.normalize();
  bx.crossVectors(by, bz);
  mB.makeBasis(bx, by, bz);
  m.quaternion.setFromRotationMatrix(mB);
  m.position.copy(a);
  m.scale.set(1, d / len, 1);
}

function newPoseInto(p: Pose, rest: [V3, V3]) {
  p.lean = 0; p.twist = 0; p.roll = 0; p.dy = 0; p.shrug = 0; p.breath = 0; p.hy = 0; p.hp = 0; p.hr = 0; p.squint = 0;
  p.hand[0].copy(rest[0]); p.hand[1].copy(rest[1]); p.hroll[0] = p.hroll[1] = 0; p.hbend[0] = p.hbend[1] = 0;
  return p;
}

// ---------------------------------------------------------------- clips
const above = (v: V3, y: number) => tmp2.set(v.x, v.y + y, v.z);
/** Hand i to a spot, weighted by w. */
function reach(p: Pose, i: 0 | 1, to: V3, w: number) { p.hand[i].lerp(to, w); }
/** Head turns towards a figure-space point. */
function face(p: Pose, f: Figure, at: V3, w: number) {
  const dx = at.x, dz = at.z, dy = at.y - f.headY;
  p.hy += (clamp(Math.atan2(dx, dz), -1.1, 1.1) - p.hy) * w;
  p.hp += (clamp(Math.atan2(-dy, Math.hypot(dx, dz)), -0.4, 0.6) - p.hp) * w;
}
const mouthAt = (f: Figure) => v3(f.h.mouthAt.x - 0.02, f.headY + f.h.mouthAt.y, f.h.mouthAt.z + 0.06);

const CLIPS: Record<string, Clip> = {
  riffle: {
    dur: 1.7,
    start: (f) => f.showProp('chips', true), end: (f) => f.showProp('chips', false),
    frame(p, k, t, f) {
      const w = bell(k, 0, 0.18, 0.85, 1);
      reach(p, 0, above(f.spots.stack, 0.1), w); p.hroll[0] = 0.2 * w; p.hbend[0] = 0.3 * w;
      face(p, f, f.spots.stack, w * 0.6);
      const chips = f.props.get('chips');
      if (chips) chips.children.forEach((c, i) => { const half = i % 2 ? 1 : -1; const s = Math.max(0, Math.sin(t * 9)); c.position.set(half * 0.02 * s, i * 0.012 * (1 - 0.3 * s) + (half > 0 ? 0.004 : 0), 0); });
    },
  },
  restack: {
    dur: 1.5,
    start: (f) => f.showProp('chips', true), end: (f) => f.showProp('chips', false),
    frame(p, k, t, f) {
      const w = bell(k, 0, 0.18, 0.82, 1);
      reach(p, 0, above(f.spots.stack, 0.08 + 0.05 * Math.max(0, Math.sin(t * 8))).add(tmp.set(-0.05, 0, 0)), w);
      reach(p, 1, above(f.spots.stack, 0.06 + 0.05 * Math.max(0, Math.sin(t * 8 + PI))).add(tmp.set(0.07, 0, 0)), w);
      face(p, f, f.spots.stack, w * 0.7); p.lean += 0.08 * w;
    },
  },
  trick: {
    dur: 1.6,
    start: (f) => f.showProp('chip', true), end: (f) => f.showProp('chip', false),
    frame(p, k, t, f) {
      const w = bell(k, 0, 0.15, 0.85, 1);
      reach(p, 0, tmp.set(-0.1, 0.46, 0.32), w); p.hroll[0] = -0.2 * w; p.hbend[0] = 0.25 * w;
      face(p, f, tmp.set(-0.1, 0.46, 0.32), w * 0.7);
      const c = f.props.get('chip');
      if (c) { c.position.set(Math.sin(t * 7) * 0.035, 0.075, 0.045); c.rotation.set(PI / 2, 0, t * 14); }
    },
  },
  glance: { dur: 1.4, frame(p, k, _t, f) { const w = bell(k, 0, 0.2, 0.7, 1); face(p, f, f.spots.stack, w); p.lean += 0.05 * w; } },
  splash: {
    dur: 1.3,
    frame(p, k, _t, f) {
      const w = bell(k, 0, 0.4, 0.5, 1);
      reach(p, 0, above(toward(tmp, f.spots.stack, f.spots.pot, 0.65), 0.06), w); p.lean += 0.2 * w; face(p, f, f.spots.pot, w * 0.8);
    },
  },
  tip: {
    dur: 1.2,
    start: (f, d) => f.showProp(d.doge ? 'doge' : 'coin', true),
    end: (f) => { f.showProp('coin', false); f.showProp('doge', false); },
    frame(p, k, _t, f, d) {
      const grab = bell(k, 0, 0.25, 0.35, 0.5), flick = bell(k, 0.3, 0.42, 0.55, 0.9);
      reach(p, 0, above(f.spots.stack, 0.06), grab);
      const r0 = f.rest[0], dir = tmp.copy(f.spots.dealer).sub(r0).normalize();
      reach(p, 0, tmp.set(r0.x + dir.x * 0.25, f.ty + 0.23, r0.z + dir.z * 0.25), flick);
      p.hbend[0] = -0.6 * flick; face(p, f, f.spots.dealer, Math.max(grab, flick) * 0.8);
      if (k > 0.42) { f.showProp('coin', false); f.showProp('doge', false); }
      void d;
    },
  },
  recheck: {
    dur: 1.1,
    frame(p, k, _t, f) {
      const w = bell(k, 0, 0.25, 0.75, 1);
      reach(p, 0, above(f.spots.cards, 0.03).add(tmp.set(-0.05, 0, -0.06)), w); reach(p, 1, above(f.spots.cards, 0.03).add(tmp.set(0.06, 0, -0.06)), w);
      p.hbend[0] = -0.5 * bell(k, 0.3, 0.45, 0.6, 0.75); face(p, f, f.spots.cards, w); p.lean += 0.12 * w;
    },
  },
  protector: {
    dur: 1.0,
    start: (f) => f.showProp('chip', true), end: (f) => f.showProp('chip', false),
    frame(p, k, _t, f) {
      const w = bell(k, 0, 0.4, 0.65, 1);
      reach(p, 0, above(f.spots.cards, 0.05), w); face(p, f, f.spots.cards, w * 0.8); p.lean += 0.12 * w;
      if (k > 0.5) f.showProp('chip', false);
    },
  },
  cardshuffle: {
    dur: 1.1,
    frame(p, k, t, f) {
      const w = bell(k, 0, 0.2, 0.8, 1);
      reach(p, 0, above(f.spots.cards, 0.035).add(tmp.set(Math.cos(t * 12) * 0.04, 0, Math.sin(t * 12) * 0.03)), w); face(p, f, f.spots.cards, w); p.lean += 0.12 * w;
    },
  },
  hover: {
    dur: 1.9,
    frame(p, k, t, f) {
      const w = bell(k, 0, 0.25, 0.8, 1);
      reach(p, 0, above(f.spots.cards, 0.14 + 0.03 * Math.sin(t * 7)), w); face(p, f, f.spots.cards, w); p.lean += 0.1 * w; p.hbend[0] = 0.4 * w;
    },
  },
  knock: {
    dur: 0.9,
    frame(p, k, _t, f) {
      const w = bell(k, 0, 0.15, 0.85, 1);
      reach(p, 0, tmp.set(-0.06, f.ty + 0.07 * Math.abs(Math.sin(clamp((k - 0.15) / 0.7) * PI * 2)), 0.36), w); p.hbend[0] = 0.9 * w; p.hp += 0.12 * w;
    },
  },
  drum: {
    dur: 1.5,
    frame(p, k, t, f) {
      const w = bell(k, 0, 0.12, 0.88, 1);
      reach(p, 0, tmp.set(-0.1, f.ty + 0.006 * Math.sin(t * 30), 0.34), w); p.hbend[0] = (0.25 + 0.25 * Math.sin(t * 28)) * w; p.hy += -0.2 * w;
    },
  },
  slam: {
    dur: 1.0,
    frame(p, k, _t, f) {
      const up = bell(k, 0, 0.3, 0.34, 0.42), down = ss(0.34, 0.42, k) * (1 - ss(0.75, 1, k));
      for (const i of [0, 1] as const) { const s = i ? 1 : -1; reach(p, i, tmp.set(s * 0.15, f.ty + 0.35, 0.26), up); reach(p, i, tmp.set(s * 0.15, f.ty, 0.38), down); p.hbend[i] = 0.9 * (up + down); }
      p.lean += 0.1 * up + 0.16 * down; p.dy -= 0.025 * bell(k, 0.36, 0.42, 0.5, 0.65); p.hp -= 0.1 * up;
    },
  },
  clap: {
    dur: 1.4,
    expr: 'happy',
    frame(p, k, t) {
      const w = bell(k, 0, 0.15, 0.85, 1), gap = 0.025 + 0.06 * Math.abs(Math.cos(t * 11));
      reach(p, 0, tmp.set(-gap, 0.44, 0.3), w); reach(p, 1, tmp.set(gap, 0.44, 0.3), w);
      p.hroll[0] = p.hroll[1] = 1.45 * w; p.hbend[0] = p.hbend[1] = -0.5 * w;
    },
  },
  sip: {
    dur: 2.0,
    end: (_f, d) => d.cup?.(null, 0),
    frame(p, k, _t, f, d) {
      const toCup = bell(k, 0, 0.22, 0.85, 1), lift = bell(k, 0.25, 0.45, 0.65, 0.82);
      const cup = f.spots.cup;
      reach(p, 1, tmp.set(cup.x - 0.02, cup.y - 0.02, cup.z - 0.06), toCup);
      reach(p, 1, mouthAt(f).add(tmp2.set(0.06, -0.03, 0.04)), lift);
      p.hroll[1] = 1.3 * toCup; p.hp -= 0.3 * bell(k, 0.4, 0.5, 0.6, 0.7); p.hy += 0.15 * lift;
      if (k > 0.22 && k < 0.86 && d.cup) {
        const hw = f.handWorld(1, tmp);
        d.cup(hw.add(tmp2.set(0, 0.02, 0)), 0.9 * bell(k, 0.4, 0.5, 0.6, 0.7));
      } else d.cup?.(null, 0);
    },
  },
  phone: {
    dur: 2.4,
    start: (f) => f.showProp('phone', true), end: (f) => f.showProp('phone', false),
    frame(p, k) {
      const w = bell(k, 0, 0.2, 0.8, 1);
      reach(p, 0, tmp.set(-0.05, 0.42, 0.3), w); p.hbend[0] = -1.0 * w; p.hroll[0] = 0.2 * w; p.hp += 0.4 * w; p.hy -= 0.15 * w;
    },
  },
  stare: {
    dur: 2.2,
    frame(p, k, _t, f, d) {
      const w = bell(k, 0, 0.15, 0.8, 1);
      if (d.target) { const lt = f.root.worldToLocal(tmp.copy(d.target)); face(p, f, lt, w); p.twist += Math.atan2(lt.x, lt.z) * 0.25 * w; }
      p.lean += 0.14 * w; p.squint += 0.32 * w;
      reach(p, 0, tmp.set(-0.08, f.ty, 0.36), w); reach(p, 1, tmp.set(0.08, f.ty, 0.36), w);
    },
  },
  shades: {
    dur: 0.8,
    frame(p, k, _t, f, d) {
      const w = bell(k, 0, 0.35, 0.6, 1);
      reach(p, 0, tmp.set(-0.08, f.headY + 0.07, 0.3), w); p.hbend[0] = -0.4 * w; p.hp -= 0.1 * w;
      if (k > 0.45 && d.toggle) { d.toggle(); d.toggle = undefined; }
    },
  },
  hoodie: {
    dur: 0.9,
    frame(p, k, _t, f, d) {
      const w = bell(k, 0, 0.4, 0.6, 1);
      reach(p, 0, tmp.set(-0.15, f.headY + 0.18, 0.0), w); reach(p, 1, tmp.set(0.15, f.headY + 0.18, 0.0), w); p.hp += 0.15 * w;
      if (k > 0.45 && d.toggle) { d.toggle(); d.toggle = undefined; }
    },
  },
  nod: { dur: 1.0, frame(p, k) { p.hp += Math.sin(k * PI * 4) * 0.2 * env(k); } },
  headshake: { dur: 1.0, frame(p, k) { p.hy += Math.sin(k * PI * 4) * 0.38 * env(k); } },
  shrug: {
    dur: 1.1,
    frame(p, k) {
      const w = bell(k, 0, 0.3, 0.65, 1);
      p.shrug += 0.06 * w; p.hr += 0.16 * w;
      reach(p, 0, tmp.set(-0.32, 0.34, 0.22), w); reach(p, 1, tmp.set(0.32, 0.34, 0.22), w);
      p.hroll[0] = p.hroll[1] = 2.6 * w;
    },
  },
  sigh: {
    dur: 1.7,
    frame(p, k) {
      const inh = bell(k, 0, 0.3, 0.35, 0.5), slump = bell(k, 0.4, 0.6, 0.8, 1);
      p.breath += 0.06 * inh; p.shrug += 0.05 * inh - 0.03 * slump; p.lean += 0.12 * slump; p.hp += 0.25 * slump - 0.1 * inh;
    },
  },
  cover: {
    dur: 1.7,
    frame(p, k, _t, f) {
      const w = bell(k, 0, 0.25, 0.75, 1);
      reach(p, 0, mouthAt(f), w); p.hbend[0] = -0.3 * w; p.hroll[0] = 0.4 * w; p.hp += 0.06 * w;
    },
  },
  leanback: {
    dur: 2.2,
    frame(p, k, _t, f) {
      const w = bell(k, 0, 0.25, 0.75, 1);
      p.lean -= 0.22 * w; p.hp -= 0.15 * w;
      reach(p, 0, tmp.set(-0.13, f.headY + 0.02, -0.12), w); reach(p, 1, tmp.set(0.13, f.headY + 0.02, -0.12), w);
      p.hroll[0] = p.hroll[1] = 1.5 * w;
    },
  },
  leanin: {
    dur: 2.2,
    frame(p, k, _t, f) {
      const w = bell(k, 0, 0.25, 0.75, 1);
      p.lean += 0.28 * w;
      reach(p, 0, tmp.set(-0.06, f.headY - 0.18, 0.38), w); reach(p, 1, tmp.set(0.06, f.headY - 0.18, 0.38), w);
      p.hbend[0] = p.hbend[1] = -0.9 * w; p.hroll[0] = p.hroll[1] = 0.6 * w; p.squint += 0.2 * w;
    },
  },
  stretch: {
    dur: 1.8,
    frame(p, k) {
      const w = bell(k, 0, 0.35, 0.7, 1);
      reach(p, 0, tmp.set(-0.16, 1.02, 0.05), w); reach(p, 1, tmp.set(0.16, 1.02, 0.05), w);
      p.lean -= 0.1 * w; p.hp -= 0.25 * w; p.breath += 0.04 * w; p.squint += 0.4 * w;
    },
  },
  smug: {
    dur: 2.2, expr: 'smug',
    frame(p, k) {
      const w = bell(k, 0, 0.2, 0.8, 1);
      p.hr += 0.14 * w; p.hp -= 0.12 * w; p.lean -= 0.06 * w; p.squint += 0.1 * w;
      reach(p, 0, tmp.set(0.12, 0.28, 0.2), w); reach(p, 1, tmp.set(-0.12, 0.31, 0.21), w);
    },
  },
  feels: {
    dur: 2.6, expr: 'sad',
    start(f) { f.showProp('tear', true); },
    end(f) { f.showProp('tear', false); },
    frame(p, k, _t, f) {
      const w = bell(k, 0, 0.2, 0.8, 1);
      p.hp += 0.3 * w; p.shrug -= 0.03 * w; p.lean += 0.06 * w; p.hr -= 0.08 * w;
      const tear = f.props.get('tear');
      if (tear) { const e = f.h.eyes[0], q = clamp((k - 0.15) / 0.7); tear.position.set(e.x - 0.01, e.y - f.h.ball * 0.8 - q * 0.16, e.z + 0.01 - q * 0.04); tear.visible = k > 0.15 && k < 0.88; }
    },
  },
  laser: { dur: 1.5, frame(p, k) { const w = bell(k, 0, 0.1, 0.85, 1); p.hp -= 0.08 * w; p.lean += 0.06 * w; } },
  hodl: {
    dur: 1.8,
    start: (f) => f.showProp('bigcoin', true), end: (f) => f.showProp('bigcoin', false),
    frame(p, k, t) {
      const w = bell(k, 0, 0.2, 0.8, 1);
      reach(p, 0, tmp.set(-0.12, 0.33, 0.3), w); reach(p, 1, tmp.set(0.12, 0.33, 0.3), w);
      p.hroll[0] = p.hroll[1] = 1.3 * w; p.roll += 0.08 * Math.sin(t * 6) * w; p.hp += 0.12 * w; p.squint += 0.5 * w;
    },
  },
  // ----- game moves
  bet: {
    dur: 0.8,
    frame(p, k, _t, f) {
      const g = bell(k, 0, 0.25, 0.3, 0.42), push = bell(k, 0.3, 0.6, 0.7, 1);
      reach(p, 0, above(f.spots.stack, 0.05), g); reach(p, 0, above(f.spots.bet, 0.05), push); p.lean += 0.15 * push; face(p, f, f.spots.bet, push * 0.6);
    },
  },
  allin: {
    dur: 1.1,
    frame(p, k, _t, f) {
      const g = bell(k, 0, 0.2, 0.25, 0.35), push = bell(k, 0.25, 0.6, 0.75, 1);
      for (const i of [0, 1] as const) { const s = i ? 0.08 : -0.08; reach(p, i, above(f.spots.stack, 0.05), g); reach(p, i, above(f.spots.bet, 0.05).add(tmp.set(s, 0, 0)), push); }
      p.lean += 0.25 * push;
    },
  },
  fold: {
    dur: 0.8,
    frame(p, k, _t, f) {
      const g = bell(k, 0, 0.25, 0.3, 0.45), toss = bell(k, 0.3, 0.5, 0.6, 1);
      reach(p, 0, above(f.spots.cards, 0.04), g); reach(p, 0, above(toward(tmp2.set(0, 0, 0), f.spots.cards, f.spots.pot, 0.3), 0.12), toss); p.hbend[0] = -0.6 * toss;
    },
  },
  check: {
    dur: 0.65,
    frame(p, k, _t, f) {
      const w = bell(k, 0, 0.15, 0.8, 1);
      reach(p, 0, tmp.set(-0.08, f.ty + 0.007 + 0.05 * Math.abs(Math.sin(clamp((k - 0.15) / 0.65) * PI * 2)), 0.38), w); p.hbend[0] = 0.2 * w;
    },
  },
  win: {
    dur: 1.9, expr: 'happy',
    frame(p, k, t) {
      const w = bell(k, 0, 0.2, 0.8, 1), pump = 0.06 * Math.sin(t * 11);
      reach(p, 0, tmp.set(-0.24, 0.86 + pump, 0.12), w); reach(p, 1, tmp.set(0.24, 0.86 - pump, 0.12), w);
      p.hbend[0] = p.hbend[1] = 0.9 * w; p.dy += 0.02 * Math.abs(Math.sin(t * 11)) * w; p.hp -= 0.15 * w;
    },
  },
};
export const CLIP_IDS = Object.keys(CLIPS);
