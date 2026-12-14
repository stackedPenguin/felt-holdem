// three.js renderer for the table. Loaded lazily (dynamic import) the first time a player switches to 3D.
// It only draws the View it is given; every control stays in the 2D HTML overlay.
//
// World: felt top at y = 0, table centred on the origin, my seat on the near side (+z), the camera behind and
// above my seat looking across the table. Seat parameters come from ./shape (same clockwise order as the 2D view).
import * as THREE from 'three';
import type { SeatView, View } from '../../game/types';
import type { EmoteAnim } from '../../game/emotes';
import type { Mood, Scene3D, Scene3DOptions } from './types';
import {
  palette, pageFonts, drawFelt, drawCardFace, drawCardBack, drawAvatar, drawGlow, drawBlob, drawFloor, makeCanvasTexture,
  newCanvas, rrect, CARD_W, CARD_H, type Palette, type Fonts,
} from './textures';
import { ovalPoints, ovalOff, seatParams } from './shape';
import { Tweens, ease } from './tween';
import { Chips, newStack, type Stack } from './chips';
import { Label } from './labels';

type V3 = { x: number; y: number; z: number };
const PI = Math.PI;

interface CardObj {
  root: THREE.Group; tilt: THREE.Group; flip: THREE.Group;
  face: THREE.Mesh; back: THREE.Mesh; mat: THREE.MeshStandardMaterial;
  card: number | null; up: boolean;
}

interface SeatGeo { t: number; stand: V3; cards: V3; yaw: number; bet: V3; stack: V3; cup: V3; dealer: V3; nx: number; nz: number }

interface SeatObj {
  root: THREE.Group; bill: THREE.Group; pose: THREE.Group;
  ava: THREE.Mesh; avaMat: THREE.MeshBasicMaterial; avaCanvas: HTMLCanvasElement; avaTex: THREE.CanvasTexture; avaKey: string; avaLoad: number;
  body: THREE.Mesh; bodyMat: THREE.MeshStandardMaterial;
  ring: THREE.Mesh; ringMat: THREE.MeshBasicMaterial; glow: THREE.Mesh;
  shades: THREE.Mesh; hood: THREE.Mesh;
  cup: THREE.Group; protector: THREE.Mesh; empty: THREE.Mesh;
  plate: Label; tag: Label; cap: Label; amt: Label; capT: number;
  cards: [CardObj, CardObj];
  bet: Stack; stack: Stack;
  dealt: number; mucked: number; showUp: number;
  moodOverride: Mood | null; moodUntil: number;
  pid: string; shadesOn: boolean; hoodOn: boolean;
}

export function mount(container: HTMLElement, opts: Scene3DOptions): Scene3D {
  // ---------- renderer ----------
  const probe = document.createElement('canvas');
  if (!(probe.getContext('webgl2') || probe.getContext('webgl'))) throw new Error('WebGL unavailable');
  const coarse = matchMedia('(pointer: coarse)').matches;
  const dpr = Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'default' });
  renderer.setPixelRatio(dpr);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const canvas = renderer.domElement;
  container.append(canvas);
  const aniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  const pal: Palette = palette(opts.theme);
  let fonts: Fonts = pageFonts();

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(pal.bg);
  scene.fog = new THREE.Fog(pal.bg, 10, 24);
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 60);
  const tweens = new Tweens();
  const disposables: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T) => { disposables.push(x); return x; };

  // ---------- lights ----------
  scene.add(new THREE.HemisphereLight(pal.theme === 'boysclub' ? 0xfff4dc : 0xffeacc, 0x1a120c, 1.35));
  const key = new THREE.DirectionalLight(0xfff1d6, 1.6);
  key.position.set(1.5, 6, 3);
  scene.add(key);
  const rim = new THREE.DirectionalLight(pal.theme === 'boysclub' ? 0xffb15c : 0xc9a15b, 0.5);
  rim.position.set(-3, 2, -5);
  scene.add(rim);

  // ---------- shared textures ----------
  const backCanvas = newCanvas(CARD_W, CARD_H);
  drawCardBack(backCanvas, pal, fonts);
  const backTex = keep(makeCanvasTexture(backCanvas, { aniso }));
  const backMat = keep(new THREE.MeshStandardMaterial({ map: backTex, alphaTest: 0.5, roughness: 0.6 }));
  const faceCache = new Map<number, { c: HTMLCanvasElement; t: THREE.CanvasTexture }>();
  const faceTex = (card: number) => {
    let f = faceCache.get(card);
    if (!f) {
      const c = newCanvas(CARD_W, CARD_H);
      drawCardFace(c, card, pal, fonts);
      f = { c, t: makeCanvasTexture(c, { aniso }) };
      faceCache.set(card, f);
    }
    return f.t;
  };
  const glowC = newCanvas(128, 128); drawGlow(glowC);
  const glowTex = keep(makeCanvasTexture(glowC, { mips: false }));
  const blobC = newCanvas(64, 64); drawBlob(blobC);
  const blobTex = keep(makeCanvasTexture(blobC, { mips: false }));

  // ---------- table (rebuilt when the screen flips between portrait and landscape) ----------
  let A = 2.0, B = 2.6, portrait = true;
  const tableGroup = new THREE.Group();
  scene.add(tableGroup);
  const floorC = newCanvas(512, 512); drawFloor(floorC, pal);
  const floorTex = keep(makeCanvasTexture(floorC, { aniso }));
  floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
  floorTex.repeat.set(10, 10);
  const floor = new THREE.Mesh(keep(new THREE.PlaneGeometry(48, 48)), keep(new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.95 })));
  floor.rotation.x = -PI / 2; floor.position.y = -1.15;
  scene.add(floor);

  const shapeOf = (pts: { x: number; z: number }[]) => new THREE.Shape(pts.map((p) => new THREE.Vector2(p.x, -p.z)));
  function buildTable() {
    tableGroup.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); const mm = m.material as THREE.MeshStandardMaterial; mm.map?.dispose(); mm.dispose(); } });
    tableGroup.clear();
    // felt top with a canvas texture (UVs mapped to the table's bounding box)
    const feltGeo = new THREE.ShapeGeometry(shapeOf(ovalPoints(A, B, 160)), 1);
    feltGeo.rotateX(-PI / 2);
    const pos = feltGeo.attributes.position, uv = feltGeo.attributes.uv;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / (2 * A) + 0.5, 1 - (pos.getZ(i) / (2 * B) + 0.5));
    const fc = newCanvas(1024, Math.round(1024 * B / A));
    drawFelt(fc, A, B, pal, fonts);
    const felt = new THREE.Mesh(feltGeo, new THREE.MeshStandardMaterial({ map: makeCanvasTexture(fc, { aniso }), roughness: 0.92 }));
    tableGroup.add(felt);
    // racetrack (wood / dark inlay) between the felt and the rail
    const race = shapeOf(ovalPoints(A, B, 160, 0.2));
    race.holes.push(new THREE.Path(ovalPoints(A, B, 160).map((p) => new THREE.Vector2(p.x, -p.z)).reverse()));
    const raceGeo = new THREE.ShapeGeometry(race, 1); raceGeo.rotateX(-PI / 2); raceGeo.translate(0, 0.012, 0);
    tableGroup.add(new THREE.Mesh(raceGeo, new THREE.MeshStandardMaterial({ color: pal.race, roughness: 0.45, metalness: pal.theme === 'boysclub' ? 0.1 : 0.05 })));
    // brass / gold inlay line
    const line = new THREE.CatmullRomCurve3(ovalPoints(A, B, 120, 0.035).map((p) => new THREE.Vector3(p.x, 0.016, p.z)), true);
    tableGroup.add(new THREE.Mesh(new THREE.TubeGeometry(line, 240, 0.014, 6, true), new THREE.MeshStandardMaterial({ color: pal.inlay, roughness: 0.3, metalness: 0.75 })));
    // padded rail
    const railCurve = new THREE.CatmullRomCurve3(ovalPoints(A, B, 120, 0.42).map((p) => new THREE.Vector3(p.x, 0, p.z)), true);
    const railGeo = new THREE.TubeGeometry(railCurve, 240, 0.24, 14, true);
    railGeo.scale(1, 0.62, 1); railGeo.translate(0, 0.1, 0);
    tableGroup.add(new THREE.Mesh(railGeo, new THREE.MeshStandardMaterial({
      color: pal.rail, roughness: pal.theme === 'boysclub' ? 0.42 : 0.5, metalness: 0.0,
      ...(pal.theme === 'boysclub' ? { emissive: new THREE.Color('#5a2a00'), emissiveIntensity: 0.25 } : {}),
    })));
    // rail stitching / highlight ring
    const stitch = new THREE.CatmullRomCurve3(ovalPoints(A, B, 120, 0.42).map((p) => new THREE.Vector3(p.x, 0.248, p.z)), true);
    tableGroup.add(new THREE.Mesh(new THREE.TubeGeometry(stitch, 240, 0.008, 4, true), new THREE.MeshStandardMaterial({ color: pal.railLine, roughness: 0.6 })));
    // apron
    const apron = new THREE.ExtrudeGeometry(shapeOf(ovalPoints(A, B, 120, 0.56)), { depth: 0.36, bevelEnabled: false, curveSegments: 4 });
    apron.rotateX(-PI / 2); apron.translate(0, -0.42, 0);
    tableGroup.add(new THREE.Mesh(apron, new THREE.MeshStandardMaterial({ color: pal.skirt, roughness: 0.7 })));
    // pedestal + floor shadow
    const ped = new THREE.CylinderGeometry(0.7, 1.1, 0.75, 32); ped.translate(0, -0.79, 0);
    tableGroup.add(new THREE.Mesh(ped, new THREE.MeshStandardMaterial({ color: pal.skirt, roughness: 0.8 })));
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(2 * A + 3, 2 * B + 3), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, opacity: 0.9 }));
    sh.rotation.x = -PI / 2; sh.position.y = -1.14;
    (sh.material as THREE.MeshBasicMaterial).map = blobTex.clone(); (sh.material as THREE.MeshBasicMaterial).map!.needsUpdate = true;
    tableGroup.add(sh);
  }

  // ---------- cards ----------
  const geoBoard = keep(new THREE.PlaneGeometry(0.42, 0.588));
  const geoSeat = keep(new THREE.PlaneGeometry(0.3, 0.42));
  const geoMine = keep(new THREE.PlaneGeometry(0.5, 0.7));
  const cardObjs: CardObj[] = [];
  function makeCard(geo: THREE.PlaneGeometry): CardObj {
    const root = new THREE.Group(), tilt = new THREE.Group(), flip = new THREE.Group();
    root.add(tilt); tilt.add(flip); tilt.rotation.x = -PI / 2;
    const mat = new THREE.MeshStandardMaterial({ map: backTex, alphaTest: 0.5, roughness: 0.55 });
    const face = new THREE.Mesh(geo, mat); face.position.z = 0.002;
    const back = new THREE.Mesh(geo, backMat); back.rotation.y = PI; back.position.z = -0.002;
    flip.add(face, back);
    flip.rotation.y = PI;
    root.visible = false;
    scene.add(root);
    const c: CardObj = { root, tilt, flip, face, back, mat, card: null, up: false };
    cardObjs.push(c);
    return c;
  }
  const setFace = (c: CardObj, card: number | null) => {
    if (c.card === card) return;
    c.card = card;
    c.mat.map = card == null ? backTex : faceTex(card);
    c.mat.needsUpdate = true;
  };
  const flipTo = (c: CardObj, up: boolean, delay = 0, dur = 0.38) => {
    if (c.up === up) return;
    c.up = up;
    const from = c.flip.rotation.y, to = up ? 0 : PI;
    tweens.add({ key: c.flip, dur, delay, ease: ease.inOutCubic, update: (k) => { c.flip.rotation.y = from + (to - from) * k; c.flip.position.y = Math.sin(k * PI) * 0.12; } });
  };
  const place = (c: CardObj, p: V3, yaw: number, tilt = 0) => {
    c.root.position.set(p.x, p.y, p.z); c.root.rotation.y = yaw; c.tilt.rotation.x = -PI / 2 + tilt;
  };
  const DECK: V3 = { x: 0, y: 0.35, z: -0.4 };
  const flyCard = (c: CardObj, to: V3, yaw: number, tilt: number, delay: number, dur = 0.42, done?: () => void) => {
    const from = { ...DECK }, y0 = 0;
    tweens.add({
      key: c.root, dur, delay, ease: ease.outCubic,
      begin: () => { c.root.visible = true; },
      update: (k) => {
        c.root.position.set(from.x + (to.x - from.x) * k, from.y + (to.y - from.y) * k + Math.sin(k * PI) * 0.25, from.z + (to.z - from.z) * k);
        c.root.rotation.y = y0 + (yaw - y0) * k + (1 - k) * 1.4;
        c.tilt.rotation.x = -PI / 2 + tilt * k;
      },
      done,
    });
  };
  const muckCard = (c: CardObj, delay = 0) => {
    const from = c.root.position.clone();
    tweens.add({ key: c.root, dur: 0.38, delay, ease: ease.inOutCubic, update: (k) => {
      c.root.position.set(from.x * (1 - k) + DECK.x * k, from.y + Math.sin(k * PI) * 0.15, from.z * (1 - k) + DECK.z * k);
      c.root.scale.setScalar(1 - k * 0.6);
    }, done: () => { c.root.visible = false; c.root.scale.setScalar(1); } });
  };

  const board: CardObj[] = Array.from({ length: 5 }, () => makeCard(geoBoard));
  const boardPos = (k: number): V3 => ({ x: (k - 2) * 0.47, y: 0.02, z: -0.1 });
  let boardShown = 0;

  // ---------- chips, pot, dealer button ----------
  const chips = new Chips(pal, fonts, aniso);
  scene.add(chips.mesh);
  const pot = newStack();
  const flyers: Stack[] = [];
  let POT: V3 = { x: 0, y: 0.015, z: 0.62 };
  const potLabel = new Label('pot', 0.26, pal, fonts);
  potLabel.sprite.renderOrder = 10; (potLabel.sprite.material as THREE.SpriteMaterial).depthTest = false;
  scene.add(potLabel.sprite);

  const dbC = newCanvas(128, 128);
  {
    const g = dbC.getContext('2d')!;
    g.fillStyle = '#fbf6e9'; g.beginPath(); g.arc(64, 64, 62, 0, PI * 2); g.fill();
    g.lineWidth = 6; g.strokeStyle = pal.theme === 'boysclub' ? '#f7931a' : '#c9a15b'; g.beginPath(); g.arc(64, 64, 52, 0, PI * 2); g.stroke();
    g.fillStyle = '#201814'; g.font = `800 64px ${fonts.ui}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('D', 64, 68);
  }
  const dbTop = keep(makeCanvasTexture(dbC, { aniso }));
  const dealerBtn = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.13, 0.13, 0.04, 32)), [
    keep(new THREE.MeshStandardMaterial({ color: '#e9e1cc', roughness: 0.5 })), keep(new THREE.MeshStandardMaterial({ map: dbTop, roughness: 0.45 })), keep(new THREE.MeshStandardMaterial({ color: '#e9e1cc' })),
  ]);
  dealerBtn.position.y = 0.035; dealerBtn.visible = false;
  scene.add(dealerBtn);
  let dealerSeat = -1;

  // ---------- seats ----------
  const AVA_W = 0.78, AVA_H = AVA_W * 352 / 256, AVA_Y = 0.5, HEAD_Y = AVA_Y + (176 - 124) / 352 * AVA_H, HEAD_R = 120 / 256 * AVA_W;
  const avaGeo = keep(new THREE.PlaneGeometry(AVA_W, AVA_H));
  const ringGeo = keep(new THREE.RingGeometry(HEAD_R + 0.02, HEAD_R + 0.06, 64, 1, PI / 2, PI * 2));
  const glowGeo = keep(new THREE.PlaneGeometry(1.3, 1.3));
  const bodyGeo = keep(new THREE.CapsuleGeometry(0.22, 0.26, 6, 16));
  const cupGeo = keep(new THREE.CylinderGeometry(0.075, 0.06, 0.17, 20, 1, true));
  const cupBottom = keep(new THREE.CircleGeometry(0.06, 20));
  const liquidGeo = keep(new THREE.CircleGeometry(0.07, 20));
  const protGeo = keep(new THREE.CylinderGeometry(0.09, 0.09, 0.025, 28));
  const emptyGeo = keep(new THREE.RingGeometry(0.22, 0.27, 48));
  const cupMat = keep(new THREE.MeshStandardMaterial({ color: '#d9e4e8', roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.55, side: THREE.DoubleSide }));
  const liquidMat = keep(new THREE.MeshStandardMaterial({ color: pal.theme === 'boysclub' ? '#e6a23c' : '#9a4a1a', roughness: 0.2 }));
  const protMat = keep(new THREE.MeshStandardMaterial({ color: pal.accent, roughness: 0.3, metalness: 0.8 }));
  const emptyMat = keep(new THREE.MeshBasicMaterial({ color: pal.accentHi, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }));

  const shadesC = newCanvas(256, 96);
  {
    const g = shadesC.getContext('2d')!;
    g.fillStyle = '#0c0c0e';
    for (const x of [20, 136]) { rrect(g, x, 18, 100, 58, 26); g.fill(); }
    g.fillRect(112, 30, 32, 10);
    g.fillStyle = 'rgba(255,255,255,0.35)';
    for (const x of [36, 152]) { rrect(g, x, 26, 34, 12, 6); g.fill(); }
  }
  const shadesTex = keep(makeCanvasTexture(shadesC, { mips: false }));
  const hoodC = newCanvas(256, 256);
  {
    const g = hoodC.getContext('2d')!;
    const grd = g.createLinearGradient(0, 0, 0, 256);
    grd.addColorStop(0, '#3a3d44'); grd.addColorStop(1, '#202227');
    g.fillStyle = grd;
    g.beginPath(); g.moveTo(20, 256); g.bezierCurveTo(0, 60, 70, 0, 128, 0); g.bezierCurveTo(186, 0, 256, 60, 236, 256); g.closePath(); g.fill();
  }
  const hoodTex = keep(makeCanvasTexture(hoodC, { mips: false }));

  let geo: SeatGeo[] = [];
  let seatCount = 0, anchor = 0, spectator = false;
  const seats: SeatObj[] = [];
  const mine: [CardObj, CardObj] = [makeCard(geoMine), makeCard(geoMine)];
  let MY: { cards: V3[]; bet: V3; stack: V3; cup: V3; cap: V3 } = { cards: [], bet: { x: 0, y: 0, z: 0 }, stack: { x: 0, y: 0, z: 0 }, cup: { x: 0, y: 0, z: 0 }, cap: { x: 0, y: 0, z: 0 } };
  const myLabel = new Label('hint', 0.22, pal, fonts);
  const myCap = new Label('cap', 0.24, pal, fonts);
  for (const l of [myLabel, myCap]) { l.sprite.renderOrder = 12; (l.sprite.material as THREE.SpriteMaterial).depthTest = false; scene.add(l.sprite); l.sprite.visible = false; }
  let myCapT = 0;
  const myGlow = new THREE.Mesh(glowGeo, new THREE.MeshBasicMaterial({ map: glowTex, color: pal.accentHi, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.7 }));
  myGlow.rotation.x = -PI / 2; myGlow.scale.set(1.3, 0.8, 1); myGlow.visible = false;
  scene.add(myGlow);
  const myCup = makeCup();

  function makeCup() {
    const g = new THREE.Group();
    const glass = new THREE.Mesh(cupGeo, cupMat);
    const bottom = new THREE.Mesh(cupBottom, cupMat); bottom.rotation.x = -PI / 2; bottom.position.y = -0.085;
    const liq = new THREE.Mesh(liquidGeo, liquidMat); liq.rotation.x = -PI / 2; liq.position.y = 0.02; liq.scale.setScalar(0.92);
    const ice = new THREE.Mesh(liquidGeo, cupMat); ice.rotation.x = -PI / 2; ice.position.set(0.01, 0.025, 0.01); ice.scale.setScalar(0.4);
    g.add(glass, bottom, liq, ice);
    scene.add(g);
    return g;
  }

  function makeSeat(): SeatObj {
    const root = new THREE.Group(), bill = new THREE.Group(), pose = new THREE.Group();
    root.add(bill); bill.add(pose);
    scene.add(root);
    const avaCanvas = newCanvas(256, 352);
    const avaTex = makeCanvasTexture(avaCanvas);
    const avaMat = new THREE.MeshBasicMaterial({ map: avaTex, transparent: true, alphaTest: 0.04 });
    const ava = new THREE.Mesh(avaGeo, avaMat); ava.position.y = AVA_Y;
    // chair back behind the figure
    const bodyMat = new THREE.MeshStandardMaterial({ color: pal.theme === 'boysclub' ? '#3a2410' : '#3a2218', roughness: 0.55, transparent: true });
    const body = new THREE.Mesh(bodyGeo, bodyMat); body.position.set(0, 0.36, -0.2); body.scale.set(1.55, 1.05, 0.35);
    const ringMat = new THREE.MeshBasicMaterial({ color: pal.accentHi, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(ringGeo, ringMat); ring.position.set(0, HEAD_Y, 0.004); ring.visible = false;
    const glow = new THREE.Mesh(glowGeo, new THREE.MeshBasicMaterial({ map: glowTex, color: pal.accentHi, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.85 }));
    glow.position.set(0, HEAD_Y, -0.02); glow.visible = false;
    const shades = new THREE.Mesh(keep(new THREE.PlaneGeometry(0.4, 0.15)), new THREE.MeshBasicMaterial({ map: shadesTex, transparent: true }));
    shades.position.set(0, HEAD_Y + 0.03, 0.01); shades.visible = false;
    const hood = new THREE.Mesh(keep(new THREE.PlaneGeometry(0.84, 0.84)), new THREE.MeshStandardMaterial({ map: hoodTex, transparent: true, roughness: 0.9 }));
    hood.position.set(0, HEAD_Y - 0.05, -0.03); hood.visible = false;
    pose.add(glow, body, hood, ava, ring, shades);
    const cup = makeCup();
    const protector = new THREE.Mesh(protGeo, protMat); protector.visible = false; scene.add(protector);
    const empty = new THREE.Mesh(emptyGeo, emptyMat); empty.rotation.x = -PI / 2; empty.visible = false; scene.add(empty);
    const plate = new Label('plate', 0.4, pal, fonts), tag = new Label('tag', 0.26, pal, fonts), cap = new Label('cap', 0.24, pal, fonts), amt = new Label('amount', 0.21, pal, fonts);
    for (const l of [plate, tag, cap, amt]) { l.sprite.renderOrder = 11; (l.sprite.material as THREE.SpriteMaterial).depthTest = false; scene.add(l.sprite); l.sprite.visible = false; }
    const s: SeatObj = {
      root, bill, pose, ava, avaMat, avaCanvas, avaTex, avaKey: '', avaLoad: 0, body, bodyMat, ring, ringMat, glow, shades, hood, cup, protector, empty,
      plate, tag, cap, amt, capT: 0, cards: [makeCard(geoSeat), makeCard(geoSeat)], bet: newStack(), stack: newStack(),
      dealt: -1, mucked: -1, showUp: -1, moodOverride: null, moodUntil: 0, pid: '', shadesOn: false, hoodOn: false,
    };
    ava.userData.seat = seats.length; empty.userData.seat = seats.length;
    return s;
  }

  function computeGeo(n: number) {
    const ts = seatParams(A, B, n, spectator ? 0.5 : 0);
    geo = ts.map((t) => {
      const o = ovalOff(t, A, B, 0);
      const at = (off: number, tan = 0, y = 0.015): V3 => { const p = ovalOff(t, A, B, off); return { x: p.x + p.tx * tan, y, z: p.z + p.tz * tan }; };
      return {
        t, nx: o.nx, nz: o.nz, yaw: Math.atan2(o.nx, o.nz),
        stand: at(0.78, 0, 0), cards: at(-0.42, 0, 0.02), bet: at(-0.72, 0.12), stack: at(-0.2, -0.42), cup: at(0.3, 0.5, 0.33), dealer: at(-0.55, 0.42, 0.035),
      };
    });
    const me = ovalOff(PI / 2, A, B, 0);
    MY = {
      cards: [{ x: -0.27, y: 0.06, z: me.z - 0.55 }, { x: 0.27, y: 0.07, z: me.z - 0.55 }],
      bet: { x: 0.0, y: 0.015, z: me.z - 1.15 }, stack: { x: 0.95, y: 0.015, z: me.z - 0.38 }, cup: { x: -1.0, y: 0.33, z: me.z + 0.3 },
      cap: { x: 0, y: 1.05, z: me.z - 0.9 },
    };
    POT = { x: 0, y: 0.015, z: portrait ? 0.55 : 0.42 };
    myGlow.position.set(0, 0.012, me.z - 0.55);
    myCup.position.set(MY.cup.x, MY.cup.y, MY.cup.z);
  }

  const visOf = (i: number) => (i - anchor + seatCount) % seatCount;
  /** Geometry for the seat index `i` (actual seat), by its visual slot. */
  const G = (i: number) => geo[visOf(i)];
  const isMe = (i: number) => !spectator && i === anchor;

  function positionSeats() {
    for (let i = 0; i < seats.length; i++) {
      const s = seats[i], g = G(i);
      if (!g) continue;
      s.root.position.set(g.stand.x, 0, g.stand.z);
      s.cup.position.set(g.cup.x, g.cup.y, g.cup.z);
      s.empty.position.set(g.stand.x - g.nx * 0.35, 0.02, g.stand.z - g.nz * 0.35);
      s.stack.x = g.stack.x; s.stack.y = g.stack.y; s.stack.z = g.stack.z;
      s.bet.x = g.bet.x; s.bet.y = g.bet.y; s.bet.z = g.bet.z;
      if (isMe(i)) { s.stack.x = MY.stack.x; s.stack.z = MY.stack.z; s.bet.x = MY.bet.x; s.bet.z = MY.bet.z; }
      for (let k = 0; k < 2; k++) {
        const c = s.cards[k];
        if (!c.root.visible) continue;
        const p = cardSpot(i, k);
        place(c, p, s.showUp === lastHandId ? Math.atan2(-p.x, B + 6 - p.z) : g.yaw, s.showUp === lastHandId ? 1.05 : 0);
      }
    }
    dirty = true;
  }

  /** Resting spot for an opponent's hole card k. */
  function cardSpot(i: number, k: number): V3 {
    const g = G(i), tx = -g.nz, tz = g.nx;
    const s = seats[i], up = s.showUp === lastHandId;
    const spread = up ? 0.17 : 0.1;
    return { x: g.cards.x + tx * (k ? spread : -spread) + (up ? g.nx * 0.1 : 0), y: g.cards.y + k * 0.004 + (up ? 0.22 : 0), z: g.cards.z + tz * (k ? spread : -spread) + (up ? g.nz * 0.1 : 0) };
  }

  // ---------- avatar textures ----------
  const headC = newCanvas(256, 256);
  /** Seated figure: shoulders in the player's colour with the round portrait (Pepe character / initials) as the head. */
  function drawFigure(c: HTMLCanvasElement, img: HTMLImageElement | null, color: string, initials: string) {
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, 256, 352);
    const base = new THREE.Color(color), dark = base.clone().multiplyScalar(0.55), mid = base.clone().multiplyScalar(0.8);
    const grd = g.createLinearGradient(0, 220, 0, 352);
    grd.addColorStop(0, '#' + mid.getHexString()); grd.addColorStop(1, '#' + dark.getHexString());
    g.fillStyle = grd;
    g.beginPath();
    g.moveTo(8, 352); g.bezierCurveTo(8, 262, 40, 226, 128, 222); g.bezierCurveTo(216, 226, 248, 262, 248, 352); g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 3; g.stroke();
    // collar
    g.fillStyle = 'rgba(255,255,255,0.18)';
    g.beginPath(); g.moveTo(98, 226); g.lineTo(128, 268); g.lineTo(158, 226); g.closePath(); g.fill();
    drawAvatar(headC, pal, fonts, img, color, initials);
    g.drawImage(headC, 4, 176 - 124 - 4 - 0, 248, 248);
  }
  const imgCache = new Map<string, HTMLImageElement>();
  function setAvatar(i: number, sv: SeatView, mood: Mood) {
    const s = seats[i];
    const svg = opts.avatarSvg(i, mood);
    const color = opts.avatarColor(i);
    const k = (svg ? svg.length + ':' + svg.slice(-80) : 'i' + sv.name) + color + mood;
    if (s.avaKey === k) return;
    s.avaKey = k;
    const draw = (img: HTMLImageElement | null) => {
      if (s.avaKey !== k) return;
      drawFigure(s.avaCanvas, img, color, opts.initials(sv.name));
      s.avaTex.needsUpdate = true; dirty = true;
    };
    if (!svg) { draw(null); return; }
    const hit = imgCache.get(svg);
    if (hit?.complete && hit.naturalWidth) { draw(hit); return; }
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => { imgCache.set(svg, img); if (imgCache.size > 80) imgCache.delete(imgCache.keys().next().value!); draw(img); };
    img.onerror = () => draw(null);
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.replace('<svg ', '<svg width="256" height="256" '));
    if (!s.avaLoad) { s.avaLoad = 1; draw(null); }
  }

  // ---------- camera ----------
  let yawOff = 0, pitchOff = 0, dist = 7, fitDist = 7, basePitch = 0.68, target = new THREE.Vector3(0, 0, -0.35);
  let introK = 1;
  function fit() {
    const w = container.clientWidth || 1, h = container.clientHeight || 1;
    camera.aspect = w / h;
    camera.fov = camera.aspect < 0.8 ? 52 : camera.aspect < 1.2 ? 48 : 40;
    target.set(0, 0, portrait ? -0.35 : -0.25);
    camera.clearViewOffset();
    camera.updateProjectionMatrix();
    const pts: THREE.Vector3[] = [];
    for (let v = 0; v < geo.length; v++) {
      if (!spectator && v === 0) continue;
      const g = geo[v];
      for (const dx of [-0.36, 0.36]) pts.push(new THREE.Vector3(g.stand.x + dx, 1.08, g.stand.z), new THREE.Vector3(g.stand.x + dx, 0.15, g.stand.z));
    }
    for (const c of MY.cards) pts.push(new THREE.Vector3(c.x, 0.05, c.z + 0.32));
    pts.push(new THREE.Vector3(-A - 0.3, 0, 0), new THREE.Vector3(A + 0.3, 0, 0));
    const X = 0.94, YT = 0.84, YB = -0.9;
    const extents = (d: number, pitch: number) => {
      placeCam(d, pitch, 0); camera.updateMatrixWorld();
      let x = 0, y0 = 1e9, y1 = -1e9, behind = false;
      for (const p of pts) { const q = p.clone().project(camera); if (q.z > 1) behind = true; x = Math.max(x, Math.abs(q.x)); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); }
      return { x, y0, y1, behind };
    };
    // a lower camera feels more "at the table"; in tall screens raise it until the table fills the height
    let best = { d: 8, pitch: 0.5 };
    const p0 = camera.aspect < 0.8 ? 0.6 : 0.5, p1 = camera.aspect < 0.8 ? 0.92 : 0.72;
    for (let pitch = p0; pitch <= p1 + 1e-6; pitch += 0.05) {
      let lo = 2, hi = 30;
      for (let it = 0; it < 20; it++) {
        const d = (lo + hi) / 2, e = extents(d, pitch);
        if (!e.behind && e.x <= X && e.y1 - e.y0 <= YT - YB) hi = d; else lo = d;
      }
      best = { d: hi, pitch };
      const e = extents(hi, pitch);
      if (e.y1 - e.y0 >= (YT - YB) * 0.9) break;
    }
    basePitch = best.pitch;
    fitDist = dist = best.d;
    // centre the content vertically (in the band between the top messages and the dock)
    const e = extents(dist, basePitch);
    const mid = (e.y0 + e.y1) / 2, want = (YT + YB) / 2;
    camera.setViewOffset(w, h, 0, ((mid - want) / 2) * -h, w, h);
    camera.updateProjectionMatrix();
  }
  function placeCam(d: number, pitch: number, yaw: number) {
    camera.position.set(target.x + d * Math.sin(yaw) * Math.cos(pitch), target.y + d * Math.sin(pitch), target.z + d * Math.cos(yaw) * Math.cos(pitch));
    camera.lookAt(target);
  }
  function applyCam() {
    const k = introK;
    const pitch = basePitch + pitchOff + (1 - k) * (1.42 - basePitch);
    const d = dist * (1 + (1 - k) * 0.55);
    placeCam(d, Math.min(1.5, pitch), yawOff + (1 - k) * 0.5);
    // figures face the camera (screen-aligned, but kept upright)
    camera.updateMatrixWorld();
    const e = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
    for (const s of seats) s.bill.rotation.set(e.x * 0.85, e.y, 0, 'YXZ');
  }

  // ---------- size ----------
  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    const p = w / h < 1.05;
    if (p !== portrait || !tableGroup.children.length) {
      portrait = p;
      if (portrait) { A = 1.55; B = 2.85; } else { A = 2.8; B = 1.85; }
      buildTable();
      if (seatCount) { computeGeo(seatCount); positionSeats(); }
      boardShown = Math.min(boardShown, 5);
      for (let k = 0; k < boardShown; k++) place(board[k], boardPos(k), 0);
    }
    fit();
    dirty = true;
  }

  // ---------- state sync ----------
  let prev: View | null = null;
  let lastHandId = -1;
  let dirty = true;
  let peekedNow = false;
  let potShown = 0;
  const label3 = (l: Label, p: V3, visible: boolean) => { l.sprite.visible = visible; if (visible) l.sprite.position.set(p.x, p.y, p.z); };

  function sync(v: View, peeked: boolean) {
    const n = v.settings.maxSeats;
    const newSpect = v.mySeat < 0;
    const newAnchor = v.mySeat >= 0 ? v.mySeat : 0;
    if (n !== seatCount || newAnchor !== anchor || newSpect !== spectator) {
      seatCount = n; anchor = newAnchor; spectator = newSpect;
      while (seats.length < n) seats.push(makeSeat());
      for (let i = n; i < seats.length; i++) { seats[i].root.visible = false; seats[i].plate.sprite.visible = seats[i].tag.sprite.visible = false; seats[i].cup.visible = false; seats[i].empty.visible = false; for (const c of seats[i].cards) c.root.visible = false; }
      computeGeo(n);
      positionSeats();
      fit();
    }
    const hand = v.hand;
    const live = !!hand && hand.street !== 'done';
    const r = hand?.result || null;
    const ph = prev?.hand && hand && prev.hand.id === hand.id ? prev.hand : null;
    const newHand = !!hand && hand.id !== lastHandId;
    const animate = !!prev;
    const winners = new Set<number>(r ? Object.entries(r.payouts).filter(([s, a]) => a > 0 && r.pots.some((p) => p.winners.includes(+s) && (p.eligible > 1 || r.uncontested))).map(([s]) => +s) : []);
    const now = performance.now();

    // ----- new hand: clear the table and deal -----
    if (newHand) {
      lastHandId = hand!.id;
      boardShown = 0;
      for (const c of board) { tweens.finish(c.root); c.root.visible = false; c.up = false; c.flip.rotation.y = PI; setFace(c, null); }
      const order: number[] = [];
      for (let k = 1; k <= n; k++) { const i = (hand!.button + k) % n; if (v.seats[i]?.hasCards || (v.seats[i]?.inHand)) order.push(i); }
      let d = 0;
      for (let round = 0; round < 2; round++) for (const i of order) {
        const s = seats[i];
        s.protector.visible = false;
        const c = isMe(i) ? mine[round] : s.cards[round];
        tweens.finish(c.root);
        c.up = false; c.flip.rotation.y = PI; c.flip.position.y = 0; setFace(c, null); c.root.scale.setScalar(1);
        const to = isMe(i) ? MY.cards[round] : cardSpot(i, round);
        const yaw = isMe(i) ? (round ? -0.08 : 0.08) : G(i).yaw;
        const tilt = isMe(i) ? 0.55 : 0;
        if (animate) { flyCard(c, to, yaw, tilt, d * 0.09); d++; }
        else { place(c, to, yaw, tilt); c.root.visible = true; }
        s.dealt = hand!.id; s.mucked = -1; s.showUp = -1;
      }
      for (let i = 0; i < n; i++) if (!order.includes(i)) { for (const c of (isMe(i) ? mine : seats[i].cards)) { tweens.finish(c.root); c.root.visible = false; } seats[i].protector.visible = false; }
      if (spectator) for (const c of mine) c.root.visible = false;
    }
    if (!hand) {
      for (const c of [...board, ...mine, ...seats.flatMap((s) => s.cards)]) { tweens.finish(c.root); c.root.visible = false; }
      for (const s of seats) s.protector.visible = false;
      boardShown = 0; lastHandId = -1;
    }

    // ----- board -----
    if (hand) {
      const showdown = r && !r.uncontested;
      const best = new Set<number>();
      if (showdown) for (const p of r!.pots.filter((p) => p.eligible > 1).slice(0, 1)) for (const w of p.winners) (r!.best[w] || []).forEach((c) => best.add(c));
      for (let k = 0; k < 5; k++) {
        const c = board[k];
        if (k < hand.board.length) {
          setFace(c, hand.board[k]);
          if (k >= boardShown) {
            const delay = (k - boardShown) * 0.14 + (newHand ? 0.8 : 0.15);
            if (animate) { flyCard(c, boardPos(k), 0, 0, delay, 0.36); c.up = false; c.flip.rotation.y = PI; flipTo(c, true, delay + 0.3); }
            else { place(c, boardPos(k), 0); c.root.visible = true; c.up = true; c.flip.rotation.y = 0; }
          }
          if (showdown) c.mat.color.set(best.has(hand.board[k]) ? '#ffffff' : '#8d8d8d'); else c.mat.color.set('#ffffff');
        } else { c.root.visible = false; c.mat.color.set('#ffffff'); }
      }
      boardShown = hand.board.length;
    }

    // ----- seats -----
    let actingDeadline = false;
    for (let i = 0; i < n; i++) {
      const s = seats[i], sv = v.seats[i], g = G(i), me = isMe(i);
      const pv = prev?.seats[i] || null;
      if (sv?.pid !== s.pid) { s.pid = sv?.pid || ''; s.shadesOn = s.hoodOn = false; s.shades.visible = s.hood.visible = false; }
      const acting = live && hand!.toAct === i && !!sv;
      // avatar standee (not for my own seat: that's the camera)
      s.root.visible = !!sv && !me;
      s.cup.visible = !!sv && !me;
      const emptyAct = !sv ? opts.emptyAction(i) : null;
      s.empty.visible = !sv && !me && !!emptyAct;
      if (!sv) {
        s.plate.sprite.visible = false; s.tag.sprite.visible = false;
        if (emptyAct && !me) { s.tag.set({ style: 'tag', line1: emptyAct }); label3(s.tag, { x: s.empty.position.x, y: 0.28, z: s.empty.position.z }, true); }
        s.bet.visible = false; s.stack.visible = false;
        for (const c of s.cards) c.root.visible = false;
        continue;
      }
      const mood: Mood = s.moodOverride && now < s.moodUntil ? s.moodOverride : winners.has(i) ? 'happy' : sv.busted ? 'sad' : 'normal';
      if (!me) setAvatar(i, sv, mood);
      const dim = (sv.folded && live) || sv.sittingOut || sv.busted;
      s.avaMat.opacity = dim ? 0.5 : 1; s.bodyMat.opacity = dim ? 0.5 : 1;
      s.ring.visible = acting && !me && !!hand!.deadline;
      s.glow.visible = acting && !me;
      if (acting && hand!.deadline) actingDeadline = true;
      // plate + tag
      const head = { x: s.root.position.x, y: 0, z: s.root.position.z };
      if (!me) {
        s.plate.set({ style: 'plate', line1: sv.name, line2: sv.busted ? 'Out' : opts.short(sv.stack), tone: acting ? 'turn' : sv.allIn ? 'allin' : dim ? 'dim' : 'normal' });
        label3(s.plate, { x: head.x - g.nx * 0.32, y: 0.16, z: head.z - g.nz * 0.32 }, true);
      }
      const lab = sv.sittingOut && !sv.busted ? 'Sitting out' : sv.allIn ? 'All-in' : hand?.street !== 'done' ? sv.last : '';
      let tagText = '', tone: 'normal' | 'win' | 'allin' | 'dim' = 'normal';
      if (winners.has(i) && r) { tagText = '+' + opts.short(r.payouts[i]); tone = 'win'; }
      else if (sv.away) { tagText = 'Offline'; tone = 'dim'; }
      else if (lab && lab !== 'Small blind' && lab !== 'Big blind') { tagText = lab; tone = lab === 'All-in' ? 'allin' : lab === 'Fold' ? 'dim' : 'normal'; }
      if (me) {
        if (tagText && tone === 'win') { s.tag.set({ style: 'tag', line1: tagText, tone }); label3(s.tag, { x: 0, y: 0.5, z: MY.cards[0].z - 0.15 }, true); }
        else s.tag.sprite.visible = false;
      } else if (tagText) { s.tag.set({ style: 'tag', line1: tagText, tone }); label3(s.tag, { x: head.x, y: 1.3, z: head.z }, true); }
      else s.tag.sprite.visible = false;

      // hole cards
      const cards = me ? mine : s.cards;
      if (hand && s.dealt === hand.id) {
        if (sv.folded && live && s.mucked !== hand.id) {
          s.mucked = hand.id; s.protector.visible = false;
          if (animate) cards.forEach((c, k) => muckCard(c, k * 0.06)); else cards.forEach((c) => { c.root.visible = false; });
        }
        if (me) {
          const myCards = sv.cards;
          if (myCards) { setFace(cards[0], myCards[0]); setFace(cards[1], myCards[1]); }
          const up = !!myCards && (peeked || sv.shown);
          if (cards[0].root.visible || cards[1].root.visible) { flipTo(cards[0], up); flipTo(cards[1], up, 0.06); }
          else { cards[0].up = cards[1].up = up; cards[0].flip.rotation.y = cards[1].flip.rotation.y = up ? 0 : PI; }
          const showHint = !!myCards && !up && !sv.folded && live && !spectator;
          myLabel.set({ style: 'hint', line1: 'Tap to peek' });
          label3(myLabel, { x: 0, y: 0.22, z: MY.cards[0].z + 0.42 }, showHint);
        } else if (sv.cards && s.showUp !== hand.id && s.mucked !== hand.id) {
          s.showUp = hand.id;
          setFace(cards[0], sv.cards[0]); setFace(cards[1], sv.cards[1] ?? null);
          s.protector.visible = false;
          cards.forEach((c, k) => {
            c.root.visible = true;
            const from = c.root.position.clone(), to = cardSpot(i, k), t0 = c.tilt.rotation.x;
            const y0 = c.root.rotation.y, y1 = Math.atan2(0 - to.x, B + 6 - to.z);
            tweens.add({ key: c.root, dur: animate ? 0.5 : 0.01, delay: k * 0.08, ease: ease.outCubic, update: (q) => {
              c.root.position.set(from.x + (to.x - from.x) * q, from.y + (to.y - from.y) * q, from.z + (to.z - from.z) * q);
              c.tilt.rotation.x = t0 + (-PI / 2 + 1.05 - t0) * q;
              c.root.rotation.y = y0 + (y1 - y0) * q;
            } });
            flipTo(c, true, k * 0.08, animate ? 0.45 : 0.01);
          });
        }
        if (!me && r && sv.cards) { const best = r.best[i] || []; cards.forEach((c) => c.mat.color.set(winners.has(i) && c.card != null && best.includes(c.card) ? '#ffffff' : winners.size && !winners.has(i) ? '#b5b5b5' : '#ffffff')); }
        else cards.forEach((c) => c.mat.color.set('#ffffff'));
      }

      // chips: behind-stack and bet
      s.stack.visible = !sv.busted && sv.stack > 0;
      s.stack.amount = sv.stack;
      const pb = ph ? pv?.bet || 0 : 0;
      const bet = live ? sv.bet : 0;
      if (bet > 0 && bet !== pb && animate && ph) {
        // push chips from the player's stack to the betting line
        const st = s.bet, from = { x: s.stack.x, z: s.stack.z }, to = me ? MY.bet : g.bet;
        st.amount = bet; st.visible = true;
        tweens.add({ key: st, dur: 0.35, ease: ease.outCubic, update: (k) => { st.x = from.x + (to.x - from.x) * k; st.z = from.z + (to.z - from.z) * k; st.y = 0.015 + Math.sin(k * PI) * 0.12; } });
      } else if (bet > 0) { s.bet.amount = bet; s.bet.visible = true; }
      else if (pb > 0 && animate && hand) {
        // street over: sweep this bet into the pot
        s.bet.visible = false;
        flyStack({ ...(me ? MY.bet : g.bet) }, POT, pb, 0.05, 0.4);
      } else s.bet.visible = false;
      if (s.bet.visible) s.amt.set({ style: 'amount', line1: opts.short(bet), tone: sv.allIn ? 'allin' : 'normal' });
    }

    // ----- pot -----
    const potNow = live ? hand!.pot : 0;
    if (r && (!ph || !ph.result) && animate) {
      // pay the winners
      const total = r.pots.reduce((a, p) => a + p.amount, 0) || potShown;
      potShown = total; pot.amount = total; pot.visible = total > 0;
      let d = 0.45;
      tweens.add({ key: 'potpay', dur: 0.01, delay: d, update: () => {}, done: () => { pot.visible = false; } });
      for (const w of winners) {
        const to = isMe(w) ? MY.stack : G(w).stack;
        flyStack({ ...POT }, to, r.payouts[w], d, 0.6);
        d += 0.12;
      }
    } else if (!r) {
      if (potNow !== potShown) {
        const delay = potNow > potShown && animate ? 0.42 : 0;
        const val = potNow;
        tweens.add({ key: 'pot', dur: 0.01, delay, update: () => {}, done: () => { potShown = val; pot.amount = val; pot.visible = val > 0; dirty = true; } });
      }
    }
    pot.x = POT.x; pot.y = POT.y; pot.z = POT.z;
    if (!live && !r) { pot.visible = false; potShown = 0; }

    // ----- dealer button -----
    if (hand && hand.button >= 0 && v.seats[hand.button]) {
      const to = isMe(hand.button) ? { x: -0.75, y: 0.035, z: MY.cards[0].z + 0.05 } : G(hand.button).dealer;
      if (!dealerBtn.visible || !animate) { dealerBtn.position.set(to.x, to.y, to.z); dealerBtn.visible = true; }
      else if (dealerSeat !== hand.button) {
        const from = dealerBtn.position.clone();
        tweens.add({ key: dealerBtn, dur: 0.6, ease: ease.inOutCubic, update: (k) => dealerBtn.position.set(from.x + (to.x - from.x) * k, 0.035 + Math.sin(k * PI) * 0.18, from.z + (to.z - from.z) * k) });
      }
      dealerSeat = hand.button;
    } else { dealerBtn.visible = false; dealerSeat = -1; }

    // my turn glow
    myGlow.visible = !spectator && live && hand!.toAct === anchor;
    timerOn = actingDeadline;
    prev = v; peekedNow = peeked;
    dirty = true;
  }
  let timerOn = false;

  function flyStack(from: V3, to: V3, amount: number, delay: number, dur: number, extra: Partial<Stack> = {}, back = false) {
    if (amount <= 0) return;
    const st: Stack = { ...newStack(), ...from, amount, visible: false, ...extra };
    flyers.push(st);
    tweens.add({
      dur, delay, ease: back ? ease.inOutSine : ease.inOutCubic,
      begin: () => { st.visible = true; },
      update: (k) => {
        const q = back ? Math.sin(k * PI) * 0.6 : k;
        st.x = from.x + (to.x - from.x) * q; st.z = from.z + (to.z - from.z) * q; st.y = from.y + (to.y - from.y) * q + Math.sin(k * PI) * 0.18;
      },
      done: () => { flyers.splice(flyers.indexOf(st), 1); dirty = true; },
    });
  }

  // ---------- table actions ----------
  function caption(i: number, text: string) {
    const me = isMe(i);
    const l = me ? myCap : seats[i].cap;
    l.set({ style: 'cap', line1: text });
    const sp = seats[i].root.position;
    // pulled in towards the middle so captions of side seats stay on screen
    const p = me ? MY.cap : { x: sp.x * 0.5, y: 1.25, z: sp.z * 0.8 };
    label3(l, p, true);
    const mat = l.sprite.material as THREE.SpriteMaterial;
    tweens.add({ key: l, dur: 2.6, ease: ease.linear, update: (k) => { mat.opacity = k < 0.08 ? k / 0.08 : k > 0.82 ? (1 - k) / 0.18 : 1; l.sprite.position.y = p.y + k * 0.12; }, done: () => { l.sprite.visible = false; mat.opacity = 1; } });
  }
  const osc = (pose: THREE.Object3D, dur: number, fn: (k: number) => void) =>
    tweens.add({ key: pose, dur, ease: ease.linear, update: (k) => { pose.rotation.set(0, 0, 0); pose.position.set(0, 0, 0); pose.scale.set(1, 1, 1); fn(k); } });
  const env = (k: number) => Math.sin(k * PI);

  function coinFly(i: number, coin: 'btc' | 'doge') {
    const c = newCanvas(128, 128), g = c.getContext('2d')!;
    const doge = coin === 'doge';
    const grd = g.createRadialGradient(48, 44, 6, 64, 64, 64);
    grd.addColorStop(0, doge ? '#fff2b8' : '#ffd08a'); grd.addColorStop(1, doge ? '#c9a227' : '#e07f0c');
    g.fillStyle = grd; g.beginPath(); g.arc(64, 64, 62, 0, PI * 2); g.fill();
    g.lineWidth = 6; g.strokeStyle = doge ? '#a8841a' : '#b35f00'; g.beginPath(); g.arc(64, 64, 52, 0, PI * 2); g.stroke();
    g.fillStyle = '#fff8e6'; g.font = `800 70px ${fonts.ui}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.save(); g.translate(64, 68); if (!doge) g.rotate(0.2); g.fillText(doge ? 'Ð' : '₿', 0, 0); g.restore();
    const tex = makeCanvasTexture(c, { mips: false });
    const side = new THREE.MeshStandardMaterial({ color: doge ? '#c9a227' : '#e07f0c', metalness: 0.6, roughness: 0.3 });
    const face = new THREE.MeshStandardMaterial({ map: tex, metalness: 0.4, roughness: 0.35 });
    const geoC = new THREE.CylinderGeometry(0.12, 0.12, 0.025, 28);
    const m = new THREE.Mesh(geoC, [side, face, face]);
    scene.add(m);
    const from = isMe(i) ? { x: MY.stack.x, y: 0.1, z: MY.stack.z } : { x: G(i).stack.x, y: 0.1, z: G(i).stack.z };
    const to = { x: 0, y: 0.05, z: -B - 0.1 };
    tweens.add({ dur: 1.1, ease: ease.inOutSine, update: (k) => {
      m.position.set(from.x + (to.x - from.x) * k, from.y + Math.sin(k * PI) * 0.9, from.z + (to.z - from.z) * k);
      m.rotation.set(PI / 2 * Math.min(1, k * 3), k * 10, 0);
      m.scale.setScalar(k > 0.85 ? (1 - k) / 0.15 + 0.01 : 1);
    }, done: () => { scene.remove(m); geoC.dispose(); side.dispose(); face.dispose(); tex.dispose(); } });
  }

  function emote(i: number, id: EmoteAnim, text: string, extra: { target?: number; coin?: 'btc' | 'doge'; toggled?: boolean } = {}) {
    if (i < 0 || i >= seats.length || !prev?.seats[i]) return;
    const s = seats[i], me = isMe(i), pose = s.pose;
    caption(i, text);
    const cards = me ? mine : s.cards;
    const stack = s.stack;
    const wobble = (dur: number, amp = 1) => tweens.add({ key: stack, dur, ease: ease.linear, update: (k) => { stack.wob = env(k) * amp; }, done: () => { stack.wob = 0; } });
    const cardsVisible = cards.some((c) => c.root.visible) && !cards.some((c) => c.up && !me);
    const cardLift = (dur: number, amp: number, osc2 = false) => { if (!cardsVisible) return; cards.forEach((c, k) => { const t0 = c.tilt.rotation.x, y0 = c.root.position.y; tweens.add({ key: c.tilt, dur, delay: k * 0.05, ease: ease.linear, update: (q) => { c.tilt.rotation.x = t0 + env(q) * amp * (osc2 ? Math.abs(Math.sin(q * PI * 3)) : 1); c.root.position.y = y0 + env(q) * 0.03; } }); }); };
    switch (id) {
      case 'riffle': wobble(1.6, 1); break;
      case 'restack': wobble(1.2, 0.6); tweens.add({ key: 'rs' + i, dur: 1.4, ease: ease.linear, update: (k) => { stack.scale = 1 - env(k) * 0.12; }, done: () => { stack.scale = 1; } }); break;
      case 'trick': flyStack({ x: stack.x, y: stack.y + 0.15, z: stack.z }, { x: stack.x, y: stack.y + 0.15, z: stack.z }, 1, 0, 1.2, { max: 1, spin: 0 }); { const f = flyers[flyers.length - 1]; tweens.add({ dur: 1.2, ease: ease.linear, update: (k) => { f.spin = k * PI * 6; f.y = stack.y + 0.15 + env(k) * 0.25; } }); } break;
      case 'glance': if (!me) osc(pose, 1.4, (k) => { pose.rotation.x = env(k) * 0.35; }); break;
      case 'splash': flyStack({ ...stack, y: 0.015 }, POT, Math.max(1, Math.round(stack.amount / 10)), 0, 0.9, { max: 4 }, true); break;
      case 'tip': coinFly(i, extra.coin || 'btc'); break;
      case 'recheck': cardLift(0.9, 0.45); break;
      case 'hover': cardLift(1.8, 0.25, true); break;
      case 'cardshuffle': if (cardsVisible) { const [a, b] = cards; const pa = a.root.position.clone(), pb = b.root.position.clone(); tweens.add({ key: a.tilt, dur: 1.0, ease: ease.linear, update: (k) => { const q = (1 - Math.cos(k * PI * 2)) / 2; a.root.position.lerpVectors(pa, pb, q); b.root.position.lerpVectors(pb, pa, q); a.root.position.y = pa.y + env(k * 2 % 1) * 0.02; } }); } break;
      case 'protector': if (cardsVisible && !me) { const p = cards[0].root.position, q = cards[1].root.position; s.protector.position.set((p.x + q.x) / 2, 0.06, (p.z + q.z) / 2); s.protector.visible = true; const y0 = 0.06; tweens.add({ dur: 0.4, update: (k) => { s.protector.position.y = y0 + (1 - k) * 0.3; } }); } break;
      case 'knock': if (!me) osc(pose, 0.7, (k) => { pose.position.y = -Math.abs(Math.sin(k * PI * 2)) * 0.06; }); wobble(0.5, 0.3); break;
      case 'drum': if (!me) osc(pose, 1.4, (k) => { pose.rotation.z = Math.sin(k * PI * 14) * 0.03 * env(k); }); break;
      case 'slam': if (!me) osc(pose, 0.9, (k) => { pose.position.y = k < 0.3 ? env(k / 0.3 / 2) * 0.18 : -env((k - 0.3) / 0.7) * 0.08; }); for (const t of [...seats.map((x) => x.stack), pot]) tweens.add({ key: t, dur: 0.6, delay: 0.25, ease: ease.linear, update: (k) => { t.wob = env(k) * 0.8; }, done: () => { t.wob = 0; } }); shake = 0.6; break;
      case 'clap': if (!me) osc(pose, 1.2, (k) => { pose.scale.setScalar(1 + Math.abs(Math.sin(k * PI * 4)) * 0.06 * env(k)); }); break;
      case 'sip': { const cup = me ? myCup : s.cup, home = cup.position.clone(), up = me ? new THREE.Vector3(home.x + 0.3, home.y + 0.6, home.z + 0.2) : new THREE.Vector3(s.root.position.x, 0.62, s.root.position.z); tweens.add({ key: cup, dur: 1.8, ease: ease.linear, update: (k) => { const q = ease.inOutCubic(Math.min(1, env(k) * 1.4)); cup.position.lerpVectors(home, up, q); cup.rotation.z = q * 0.5; }, done: () => { cup.position.copy(home); cup.rotation.z = 0; } }); break; }
      case 'phone': if (!me) osc(pose, 2.2, (k) => { pose.rotation.x = Math.min(1, env(k) * 2) * 0.3; }); break;
      case 'stare': if (!me && extra.target != null && seats[extra.target]) { const tp = isMe(extra.target) ? camera.position : seats[extra.target].root.position; const dx = tp.x - s.root.position.x, dz = tp.z - s.root.position.z; const want = Math.atan2(dx, dz) - s.bill.rotation.y; osc(pose, 2.0, (k) => { pose.rotation.y = Math.min(1, env(k) * 2.5) * Math.atan2(Math.sin(want), Math.cos(want)); pose.position.y = Math.min(1, env(k) * 2.5) * 0.04; }); } break;
      case 'shades': if (!me) { s.shadesOn = extra.toggled ?? !s.shadesOn; s.shades.visible = s.shadesOn; osc(pose, 0.6, (k) => { pose.rotation.x = -env(k) * 0.15; }); } break;
      case 'hoodie': if (!me) { s.hoodOn = extra.toggled ?? !s.hoodOn; s.hood.visible = s.hoodOn; osc(pose, 0.6, (k) => { pose.position.y = -env(k) * 0.05; }); } break;
      case 'nod': if (!me) osc(pose, 1.0, (k) => { pose.rotation.x = Math.sin(k * PI * 4) * 0.22 * env(k); }); break;
      case 'headshake': if (!me) osc(pose, 1.0, (k) => { pose.rotation.y = Math.sin(k * PI * 4) * 0.4 * env(k); }); break;
      case 'shrug': if (!me) osc(pose, 1.0, (k) => { pose.position.y = env(k) * 0.08; pose.rotation.z = Math.sin(k * PI * 2) * 0.08; }); break;
      case 'sigh': if (!me) osc(pose, 1.6, (k) => { pose.scale.y = 1 - env(k) * 0.08; pose.position.y = -env(k) * 0.04; }); break;
      case 'cover': if (!me) osc(pose, 1.6, (k) => { pose.rotation.x = env(k) * 0.12; pose.rotation.z = Math.sin(k * PI * 3) * 0.05; }); break;
      case 'leanback': if (!me) osc(pose, 2.0, (k) => { const q = Math.min(1, env(k) * 2); pose.position.z = -q * 0.25; pose.rotation.x = -q * 0.18; }); break;
      case 'leanin': if (!me) osc(pose, 2.0, (k) => { const q = Math.min(1, env(k) * 2); pose.position.z = q * 0.25; pose.rotation.x = q * 0.15; }); break;
      case 'stretch': if (!me) osc(pose, 1.6, (k) => { pose.scale.set(1 - env(k) * 0.06, 1 + env(k) * 0.18, 1); }); break;
      case 'smug': case 'feels': if (!me) { s.moodOverride = id === 'smug' ? 'happy' : 'sad'; s.moodUntil = performance.now() + 2600; refreshMood(i); setTimeout(() => refreshMood(i), 2700); osc(pose, 0.8, (k) => { pose.rotation.z = Math.sin(k * PI * 2) * 0.1 * env(k); }); } break;
      case 'laser': if (!me) { const gm = s.glow.material as THREE.MeshBasicMaterial; const c0 = gm.color.clone(); s.glow.visible = true; tweens.add({ key: gm, dur: 1.4, ease: ease.linear, update: (k) => { gm.color.set('#ff2a2a'); gm.opacity = Math.abs(Math.sin(k * PI * 4)); }, done: () => { gm.color.copy(c0); gm.opacity = 0.85; s.glow.visible = !!(prev?.hand && prev.hand.street !== 'done' && prev.hand.toAct === i); } }); } break;
      case 'hodl': if (!me) osc(pose, 1.4, (k) => { pose.scale.set(1 - env(k) * 0.1, 1 - env(k) * 0.04, 1); }); wobble(1.4, 0.4); break;
    }
    dirty = true;
  }
  function refreshMood(i: number) { if (prev?.seats[i] && !isMe(i)) { const s = seats[i], sv = prev.seats[i]!; const now = performance.now(); setAvatar(i, sv, s.moodOverride && now < s.moodUntil ? s.moodOverride : 'normal'); } }
  let shake = 0;

  // ---------- input: drag to orbit, tap to peek / seat ----------
  const ray = new THREE.Raycaster();
  let down: { x: number; y: number; yaw: number; pitch: number; id: number } | null = null, moved = false;
  const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY, yaw: yawOff, pitch: pitchOff, id: e.pointerId }; moved = false; };
  const onMove = (e: PointerEvent) => {
    if (!down || e.pointerId !== down.id) return;
    const dx = e.clientX - down.x, dy = e.clientY - down.y;
    if (!moved && Math.hypot(dx, dy) < 8) return;
    if (!moved) { moved = true; try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ } }
    const was = Math.abs(yawOff) > 0.04 || Math.abs(pitchOff) > 0.04;
    yawOff = Math.max(-0.9, Math.min(0.9, down.yaw - dx * 0.006));
    pitchOff = Math.max(-0.3, Math.min(0.55, down.pitch + dy * 0.004));
    const away = Math.abs(yawOff) > 0.04 || Math.abs(pitchOff) > 0.04;
    if (away !== was) opts.onOrbit(away);
    dirty = true;
  };
  const onUp = (e: PointerEvent) => {
    if (!down || e.pointerId !== down.id) return;
    const wasTap = !moved;
    down = null;
    if (!wasTap) return;
    const rect = canvas.getBoundingClientRect();
    const p = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(p, camera);
    const targets: THREE.Object3D[] = [...mine.filter((c) => c.root.visible).flatMap((c) => [c.face, c.back])];
    const hitMine = ray.intersectObjects(targets, false)[0];
    if (hitMine) { opts.onPeek(); return; }
    const seatT = seats.flatMap((s) => [s.root.visible ? s.ava : null, s.empty.visible ? s.empty : null]).filter(Boolean) as THREE.Object3D[];
    const hit = ray.intersectObjects(seatT, false)[0];
    if (hit) opts.onSeatTap(hit.object.userData.seat);
  };
  canvas.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
  const onLost = (e: Event) => { e.preventDefault(); opts.onLost(); };
  canvas.addEventListener('webglcontextlost', onLost);

  // ---------- loop ----------
  let raf = 0, lastRender = 0, disposed = false;
  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    const anim = tweens.tick(now);
    if (!dirty && !anim && !(timerOn && now - lastRender > 66) && shake <= 0) return;
    lastRender = now;
    applyCam();
    if (shake > 0) { camera.position.x += (Math.random() - 0.5) * 0.04 * shake; camera.position.y += (Math.random() - 0.5) * 0.03 * shake; shake = Math.max(0, shake - 0.04); }
    // turn timers
    const v = prev;
    if (v?.hand && v.hand.deadline) {
      const i = v.hand.toAct, s = seats[i];
      if (s && s.ring.visible) {
        const left = Math.max(0, Math.min(1, (v.hand.deadline - opts.clock()) / (v.hand.turnMs || 1)));
        (s.ring.geometry as THREE.BufferGeometry).setDrawRange(0, Math.ceil(64 * left) * 6);
        s.ringMat.color.set(left < 0.3 ? '#e2553f' : pal.accentHi);
      }
    }
    // chips
    chips.layout([pot, ...flyers, ...seats.slice(0, seatCount).flatMap((s) => [s.stack, s.bet])], now);
    potLabel.set({ style: 'pot', line1: 'Pot ' + opts.fmt(pot.amount) });
    label3(potLabel, { x: POT.x + (portrait ? 0 : 0.62), y: 0.05, z: POT.z + (portrait ? 0.36 : 0.05) }, pot.visible && pot.amount > 0);
    for (let i = 0; i < seatCount; i++) { const st = seats[i].bet; label3(seats[i].amt, { x: st.x, y: st.y + 0.36, z: st.z }, st.visible && st.amount > 0); }
    renderer.render(scene, camera);
    dirty = false;
  };

  // ---------- fonts may arrive after first draw ----------
  document.fonts?.ready.then(() => {
    if (disposed) return;
    fonts = pageFonts();
    drawCardBack(backCanvas, pal, fonts); backTex.needsUpdate = true;
    for (const [card, f] of faceCache) { drawCardFace(f.c, card, pal, fonts); f.t.needsUpdate = true; }
    for (const s of seats) { for (const l of [s.plate, s.tag, s.cap, s.amt]) { l.setFonts(fonts); l.redraw(); } s.avaKey = ''; }
    potLabel.setFonts(fonts); myLabel.setFonts(fonts); myCap.setFonts(fonts);
    if (prev) sync(prev, peekedNow);
    dirty = true;
  }).catch(() => {});

  resize();
  tweens.setNow(performance.now());
  introK = 0;
  tweens.add({ key: 'intro', dur: 1.5, delay: 0.1, ease: ease.inOutCubic, update: (k) => { introK = k; } });
  raf = requestAnimationFrame(loop);

  return {
    update(v, peeked) { if (!disposed) sync(v, peeked); },
    emote(seat, id, text, extra) { if (!disposed) emote(seat, id, text, extra); },
    recenter() {
      const y0 = yawOff, p0 = pitchOff;
      tweens.add({ key: 'recenter', dur: 0.6, ease: ease.inOutCubic, update: (k) => { yawOff = y0 * (1 - k); pitchOff = p0 * (1 - k); }, done: () => opts.onOrbit(false) });
    },
    resize() { if (!disposed) resize(); },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(raf);
      canvas.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('webglcontextlost', onLost);
      tweens.clear();
      const mats = new Set<THREE.Material>(), geos = new Set<THREE.BufferGeometry>(), texs = new Set<THREE.Texture>();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) geos.add(m.geometry);
        const mm = m.material as THREE.Material | THREE.Material[] | undefined;
        for (const x of mm ? (Array.isArray(mm) ? mm : [mm]) : []) { mats.add(x); const map = (x as THREE.MeshStandardMaterial).map; if (map) texs.add(map); }
      });
      geos.forEach((g) => g.dispose()); mats.forEach((m) => m.dispose()); texs.forEach((t) => t.dispose());
      for (const f of faceCache.values()) f.t.dispose();
      for (const s of seats) { s.plate.dispose(); s.tag.dispose(); s.cap.dispose(); s.amt.dispose(); s.avaTex.dispose(); }
      potLabel.dispose(); myLabel.dispose(); myCap.dispose();
      chips.dispose();
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
