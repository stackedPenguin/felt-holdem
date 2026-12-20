// three.js renderer for the table. Loaded lazily (dynamic import) the first time a player switches to 3D.
// It only draws the View it is given; every control stays in the 2D HTML overlay.
//
// World: felt top at y = 0, table centred on the origin, my seat on the near side (+z), the camera behind and
// above my seat looking across the table (or, in first person, at my character's eyes). Seat parameters come from
// ./shape (same clockwise order as the 2D view). Every player is a procedural 3D character (./models, ./figure).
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
import { Kit, type Look, type Expr } from './models';
import { Figure, type ClipData } from './figure';
import { parseAvatar } from '../../theme/characters';

type V3 = { x: number; y: number; z: number };
const PI = Math.PI;

interface CardObj {
  root: THREE.Group; tilt: THREE.Group; flip: THREE.Group;
  face: THREE.Mesh; back: THREE.Mesh; mat: THREE.MeshStandardMaterial;
  card: number | null; up: boolean;
}

interface SeatGeo { t: number; stand: V3; cards: V3; yaw: number; bet: V3; stack: V3; cup: V3; dealer: V3; nx: number; nz: number }

interface SeatObj {
  root: THREE.Group; bill: THREE.Group;
  fig: Figure | null; figKey: string;
  ring: THREE.Mesh; ringMat: THREE.MeshBasicMaterial; glow: THREE.Mesh;
  cup: THREE.Group; protector: THREE.Mesh; empty: THREE.Mesh;
  plate: Label; tag: Label; cap: Label; amt: Label; capT: number;
  cards: [CardObj, CardObj];
  bet: Stack; stack: Stack;
  dealt: number; mucked: number; showUp: number;
  pid: string;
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
  // the canvas owns its gestures: no browser page-zoom or scroll on pinch / drag
  canvas.style.touchAction = 'none';
  const aniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  const pal: Palette = palette(opts.theme);
  let fonts: Fonts = pageFonts();

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(pal.bg);
  const fogO = new THREE.Fog(pal.bg, 10, 24);
  scene.fog = fogO;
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
  /** `edge`: pivot on the card's near (bottom) edge instead of its centre, so a tilted card stands on the felt. */
  function makeCard(geo: THREE.PlaneGeometry, edge = false): CardObj {
    const root = new THREE.Group(), tilt = new THREE.Group(), flip = new THREE.Group();
    root.add(tilt); tilt.add(flip); tilt.rotation.x = -PI / 2;
    const mat = new THREE.MeshStandardMaterial({ map: backTex, alphaTest: 0.5, roughness: 0.55 });
    const oy = edge ? geo.parameters.height / 2 : 0;
    const face = new THREE.Mesh(geo, mat); face.position.set(0, oy, 0.002);
    const back = new THREE.Mesh(geo, backMat); back.rotation.y = PI; back.position.set(0, oy, -0.002);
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
    tweens.add({ key: c.flip, dur, delay, ease: ease.inOutCubic, update: (k) => { c.flip.rotation.y = from + (to - from) * k; c.flip.position.z = Math.sin(k * PI) * 0.12; } });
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
  let fp = !!opts.firstPerson;
  const kit = new Kit(opts.theme, fonts.ui, () => { dirty = true; });
  /** Characters are modelled about 1 unit tall; they sit a little larger than that at this table. */
  const FIG_SCALE = 1.2;
  const HEAD_R = 0.36;
  const ringGeo = keep(new THREE.RingGeometry(HEAD_R + 0.02, HEAD_R + 0.06, 64, 1, PI / 2, PI * 2));
  const glowGeo = keep(new THREE.PlaneGeometry(1.3, 1.3));
  const cupGeo = keep(new THREE.CylinderGeometry(0.075, 0.06, 0.17, 20, 1, true));
  const cupBottom = keep(new THREE.CircleGeometry(0.06, 20));
  const liquidGeo = keep(new THREE.CircleGeometry(0.07, 20));
  const protGeo = keep(new THREE.CylinderGeometry(0.09, 0.09, 0.025, 28));
  const emptyGeo = keep(new THREE.RingGeometry(0.22, 0.27, 48));
  const cupMat = keep(new THREE.MeshStandardMaterial({ color: '#d9e4e8', roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.55, side: THREE.DoubleSide }));
  const liquidMat = keep(new THREE.MeshStandardMaterial({ color: pal.theme === 'boysclub' ? '#e6a23c' : '#9a4a1a', roughness: 0.2 }));
  const protMat = keep(new THREE.MeshStandardMaterial({ color: pal.accent, roughness: 0.3, metalness: 0.8 }));
  const emptyMat = keep(new THREE.MeshBasicMaterial({ color: pal.accentHi, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }));

  // a pendant lamp over the table (first person only: it would block the overhead camera)
  const lamp = new THREE.Group();
  {
    const shade = new THREE.Mesh(keep(new THREE.LatheGeometry([0.05, 0.18, 0.42, 0.62].map((r, i) => new THREE.Vector2(r, 0.36 - i * 0.12)), 32)),
      keep(new THREE.MeshStandardMaterial({ color: pal.theme === 'boysclub' ? '#1d3a1a' : '#173b33', roughness: 0.5, metalness: 0.3, side: THREE.DoubleSide, emissive: pal.theme === 'boysclub' ? '#0a1a08' : '#081a16' })));
    const bulb = new THREE.Mesh(keep(new THREE.SphereGeometry(0.1, 16, 10)), keep(new THREE.MeshBasicMaterial({ color: '#fff3cf' })));
    bulb.position.y = 0.02;
    const cord = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.012, 0.012, 3, 6)), keep(new THREE.MeshBasicMaterial({ color: '#111111' })));
    cord.position.y = 1.85;
    lamp.add(shade, bulb, cord);
    lamp.position.set(0, 2.75, 0);
    lamp.visible = false;
    scene.add(lamp);
  }
  // a dim room around the table, so looking up from the chair isn't into a void
  const wallC = newCanvas(64, 256);
  {
    const g = wallC.getContext('2d')!;
    const grd = g.createLinearGradient(0, 0, 0, 256);
    const top = pal.theme === 'boysclub' ? '#0c160b' : '#140c08', mid = pal.theme === 'boysclub' ? '#1b2e17' : '#2a1a12', low = pal.theme === 'boysclub' ? '#24361f' : '#3a2417';
    grd.addColorStop(0, top); grd.addColorStop(0.55, mid); grd.addColorStop(0.62, pal.theme === 'boysclub' ? '#f7931a' : '#c9a15b'); grd.addColorStop(0.635, low); grd.addColorStop(1, '#0a0705');
    g.fillStyle = grd; g.fillRect(0, 0, 64, 256);
    g.fillStyle = 'rgba(0,0,0,0.18)'; for (let x = 0; x < 64; x += 16) g.fillRect(x, 165, 2, 91);
  }
  const wallTex = keep(makeCanvasTexture(wallC, { mips: false }));
  wallTex.wrapS = THREE.RepeatWrapping; wallTex.repeat.set(24, 1);
  const walls = new THREE.Mesh(keep(new THREE.CylinderGeometry(10, 10, 7, 48, 1, true)), keep(new THREE.MeshBasicMaterial({ map: wallTex, side: THREE.BackSide, fog: false })));
  walls.position.y = 1.85; walls.visible = false;
  scene.add(walls);
  const lampLight = new THREE.PointLight(0xffe2b0, 0, 9, 1.6);
  lampLight.position.set(0, 2.6, 0);
  scene.add(lampLight);
  // first person: a mirror on the far wall, so you can see your own face, hat and glasses from your eyes. It is a
  // small render target filmed from in front of my face (a flat mirror that far away would show a speck), flipped.
  const mirrorRT = keep(new THREE.WebGLRenderTarget(coarse ? 256 : 360, coarse ? 256 : 360, { colorSpace: THREE.SRGBColorSpace }));
  const mirrorCam = new THREE.PerspectiveCamera(36, 1, 0.05, 30);
  const mirror = new THREE.Group();
  {
    const glassMat = keep(new THREE.MeshBasicMaterial({ map: mirrorRT.texture, fog: false }));
    mirrorRT.texture.wrapS = THREE.RepeatWrapping; mirrorRT.texture.repeat.x = -1;
    const glass = new THREE.Mesh(keep(new THREE.PlaneGeometry(1, 1)), glassMat);
    const frameMat = keep(new THREE.MeshStandardMaterial({ color: pal.theme === 'boysclub' ? '#f7931a' : '#c9a15b', roughness: 0.35, metalness: 0.7 }));
    const bar = (w: number, h: number, x: number, y: number) => { const m = new THREE.Mesh(keep(new THREE.BoxGeometry(w, h, 0.05)), frameMat); m.position.set(x, y, -0.01); mirror.add(m); };
    bar(1.12, 0.06, 0, 0.53); bar(1.12, 0.06, 0, -0.53); bar(0.06, 1.12, 0.53, 0); bar(0.06, 1.12, -0.53, 0);
    mirror.add(glass);
    mirror.visible = false;
    scene.add(mirror);
  }
  let mirrorAt = 0;
  const mirV = new THREE.Vector3(), mirH = new THREE.Vector3();
  /** Film my own face for the mirror (first person only; a few times a second is plenty). */
  function renderMirror(now: number) {
    const f = !spectator ? seats[anchor]?.fig : null;
    if (!mirror.visible || !f || now - mirrorAt < (coarse ? 90 : 60)) return;
    mirrorAt = now;
    f.headWorld(mirH); mirH.y += 0.06;
    mirV.subVectors(mirror.position, mirH).setY(0).normalize();
    mirrorCam.position.copy(mirH).addScaledVector(mirV, 1.75); mirrorCam.position.y += 0.15;
    mirrorCam.lookAt(mirH.x, mirH.y - 0.02, mirH.z);
    f.setFirstPerson(false); mirror.visible = false;
    const lbl: THREE.Object3D[] = [];
    scene.traverse((o) => { if ((o as THREE.Sprite).isSprite && o.visible) { lbl.push(o); o.visible = false; } });
    renderer.setRenderTarget(mirrorRT);
    renderer.render(scene, mirrorCam);
    renderer.setRenderTarget(null);
    for (const o of lbl) o.visible = true;
    mirror.visible = true; f.setFirstPerson(true);
  }

  let geo: SeatGeo[] = [];
  let seatCount = 0, anchor = 0, spectator = false;
  const seats: SeatObj[] = [];
  const mine: [CardObj, CardObj] = [makeCard(geoMine, true), makeCard(geoMine, true)];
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
    const root = new THREE.Group(), bill = new THREE.Group();
    scene.add(root, bill);
    const ringMat = new THREE.MeshBasicMaterial({ color: pal.accentHi, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(ringGeo, ringMat); ring.visible = false;
    const glow = new THREE.Mesh(glowGeo, new THREE.MeshBasicMaterial({ map: glowTex, color: pal.accentHi, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.85 }));
    glow.position.z = -0.32; glow.visible = false;
    ring.position.z = -0.2;
    bill.add(glow, ring);
    const cup = makeCup();
    const protector = new THREE.Mesh(protGeo, protMat); protector.visible = false; scene.add(protector);
    const empty = new THREE.Mesh(emptyGeo, emptyMat); empty.rotation.x = -PI / 2; empty.visible = false; scene.add(empty);
    const plate = new Label('plate', 0.4, pal, fonts), tag = new Label('tag', 0.26, pal, fonts), cap = new Label('cap', 0.24, pal, fonts), amt = new Label('amount', 0.21, pal, fonts);
    for (const l of [plate, tag, cap, amt]) { l.sprite.renderOrder = 11; (l.sprite.material as THREE.SpriteMaterial).depthTest = false; scene.add(l.sprite); l.sprite.visible = false; }
    const s: SeatObj = {
      root, bill, fig: null, figKey: '', ring, ringMat, glow, cup, protector, empty,
      plate, tag, cap, amt, capT: 0, cards: [makeCard(geoSeat), makeCard(geoSeat)], bet: newStack(), stack: newStack(),
      dealt: -1, mucked: -1, showUp: -1, pid: '',
    };
    empty.userData.seat = seats.length;
    return s;
  }

  // ---------- characters ----------
  const hash = (str: string) => { let x = 2166136261; for (let i = 0; i < str.length; i++) { x ^= str.charCodeAt(i); x = Math.imul(x, 16777619); } return x >>> 0; };
  const chipColor = pal.theme === 'boysclub' ? '#f7931a' : '#b3261e';
  let detail: 0 | 1 = 0;
  function lookOf(i: number, sv: SeatView): Look {
    if (opts.theme === 'boysclub') {
      const a = parseAvatar(opts.avatar(i)) || { base: 'pepe', hat: '', glasses: '', outfit: '', extra: '', watch: '' };
      return { kind: 'char', ...a };
    }
    return { kind: 'person', color: opts.avatarColor(i), seed: hash(sv.pid || sv.name), initials: opts.initials(sv.name) };
  }
  function setFigure(i: number, sv: SeatView) {
    const s = seats[i];
    const look = lookOf(i, sv);
    const key = JSON.stringify(look) + detail;
    if (s.figKey === key && s.fig) return;
    const keepShades = s.fig?.shades && s.pid === sv.pid, keepHood = s.fig?.hood && s.pid === sv.pid;
    s.fig?.dispose();
    s.figKey = key;
    const f = new Figure(kit, look, detail, chipColor, FIG_SCALE);
    f.hit.userData.seat = i;
    s.root.add(f.root);
    f.setOutline(detail === 0);
    if (keepShades) f.setShades(true);
    if (keepHood) f.setHood(true);
    s.fig = f;
    spotsFor(i);
  }
  /** Hand targets for seat i, in world space. */
  function spotsFor(i: number) {
    const s = seats[i], f = s.fig, g = G(i);
    if (!f || !g) return;
    s.root.updateMatrixWorld(true);
    const me = isMe(i);
    const c0 = me ? MY.cards[0] : cardSpot(i, 0), c1 = me ? MY.cards[1] : cardSpot(i, 1);
    const V = (p: V3) => new THREE.Vector3(p.x, p.y, p.z);
    f.setSpots({
      cards: new THREE.Vector3((c0.x + c1.x) / 2, 0.03, (c0.z + c1.z) / 2), stack: V({ ...(me ? MY.stack : g.stack), y: 0.04 }), bet: V({ ...(me ? MY.bet : g.bet), y: 0.04 }),
      cup: V(me ? MY.cup : g.cup), pot: V(POT), dealer: new THREE.Vector3(0, 0.05, -B - 0.1),
    });
  }

  function computeGeo(n: number) {
    const ts = seatParams(A, B, n, spectator ? 0.5 : 0, fp && !spectator ? 0.2 : 0);
    geo = ts.map((t) => {
      const o = ovalOff(t, A, B, 0);
      const at = (off: number, tan = 0, y = 0.015): V3 => { const p = ovalOff(t, A, B, off); return { x: p.x + p.tx * tan, y, z: p.z + p.tz * tan }; };
      return {
        t, nx: o.nx, nz: o.nz, yaw: Math.atan2(o.nx, o.nz),
        stand: at(0.8, 0, 0), cards: at(-0.3, 0, 0.02), bet: at(-0.72, 0.12), stack: at(-0.2, -0.42), cup: at(0.3, 0.5, 0.33), dealer: at(-0.55, 0.42, 0.035),
      };
    });
    const me = ovalOff(PI / 2, A, B, 0);
    MY = fp ? {
      // first person: cards just inside the rail in front of my hands, chips to the right, drink on the rail to the left
      // MY.cards are the card centres on the felt; myCardRoot() turns them into near-edge pivots (cards stand on the felt)
      cards: [{ x: -0.13, y: 0.03, z: me.z - 0.42 }, { x: 0.13, y: 0.035, z: me.z - 0.42 }],
      bet: { x: 0.0, y: 0.015, z: me.z - 1.0 }, stack: { x: 0.5, y: 0.015, z: me.z - 0.32 }, cup: { x: -0.5, y: 0.33, z: me.z + 0.42 },
      cap: { x: 0, y: 0.95, z: me.z - 1.3 },
    } : {
      cards: [{ x: -0.27, y: 0.06, z: me.z - 0.55 }, { x: 0.27, y: 0.07, z: me.z - 0.55 }],
      bet: { x: 0.0, y: 0.015, z: me.z - 1.15 }, stack: { x: 0.95, y: 0.015, z: me.z - 0.38 }, cup: { x: -1.0, y: 0.33, z: me.z + 0.3 },
      cap: { x: 0, y: 1.05, z: me.z - 0.9 },
    };
    for (const c of mine) c.tilt.scale.setScalar(fp ? 0.5 : 1);
    // labels near the camera would be huge in first person
    for (const l of [myLabel, myCap]) l.setScale(fp ? 0.45 : 1);
    for (const st of seats) { st.tag.setScale(fp ? 0.8 : 1); st.cap.setScale(fp ? 0.8 : 1); }
    POT = { x: 0, y: 0.015, z: portrait ? 0.55 : 0.42 };
    {
      // far wall behind the table, a little above the opposite players' heads as seen from my chair
      const zM = -B - 1.7, dist = me.z + 0.8 - zM, e = portrait ? 0.165 : 0.075, sc = portrait ? 1.0 : 0.75;
      mirror.position.set(portrait ? 0 : A * 0.62, 0.95 + Math.tan(e) * dist, zM);
      mirror.scale.setScalar(sc);
    }
    myGlow.position.set(0, 0.012, me.z - 0.55);
    myCup.position.set(MY.cup.x, MY.cup.y, MY.cup.z);
  }

  /** My hole card k at rest: yaw, tilt towards me, and the root (= near-edge pivot) that puts its centre over MY.cards[k]. */
  function myCardRoot(k: number) {
    const c = MY.cards[k], yaw = k ? -0.08 : 0.08, tilt = fp ? 0.3 : 0.55;
    const r = (geoMine.parameters.height / 2) * (fp ? 0.5 : 1) * Math.cos(tilt);
    return { p: { x: c.x + Math.sin(yaw) * r, y: 0.008 + k * 0.004, z: c.z + Math.cos(yaw) * r }, yaw, tilt };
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
      // overhead, my own character sits a little further back so its hat stays clear of my hole cards
      if (isMe(i) && !fp) s.root.position.set(g.stand.x + g.nx * 0.32, 0, g.stand.z + g.nz * 0.32);
      // facing the table; in the overhead view they turn partly towards the camera so faces stay visible
      let yaw = g.yaw + PI;
      if (!fp && !isMe(i)) { const toCam = Math.atan2(-g.stand.x, B + 6 - g.stand.z); let d = toCam - yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); yaw += Math.max(-1.0, Math.min(1.0, d * 0.55)); }
      s.root.rotation.y = yaw;
      s.cup.position.set(g.cup.x, g.cup.y, g.cup.z);
      s.empty.position.set(g.stand.x - g.nx * 0.35, 0.02, g.stand.z - g.nz * 0.35);
      s.stack.x = g.stack.x; s.stack.y = g.stack.y; s.stack.z = g.stack.z;
      s.bet.x = g.bet.x; s.bet.y = g.bet.y; s.bet.z = g.bet.z;
      if (isMe(i)) { s.stack.x = MY.stack.x; s.stack.z = MY.stack.z; s.bet.x = MY.bet.x; s.bet.z = MY.bet.z; }
      for (let k = 0; k < 2; k++) {
        const c = s.cards[k];
        tweens.finish(c.root);
        if (!c.root.visible) continue;
        const p = cardSpot(i, k);
        place(c, p, s.showUp === lastHandId ? Math.atan2(-p.x, B + 6 - p.z) : g.yaw, s.showUp === lastHandId ? 1.05 : 0);
      }
      spotsFor(i);
    }
    if (!spectator) for (let k = 0; k < 2; k++) { tweens.finish(mine[k].root); if (mine[k].root.visible) { const m = myCardRoot(k); place(mine[k], m.p, m.yaw, m.tilt); } }
    myCup.position.set(MY.cup.x, MY.cup.y, MY.cup.z);
    dirty = true;
  }

  /** Resting spot for an opponent's hole card k. */
  function cardSpot(i: number, k: number): V3 {
    const g = G(i), tx = -g.nz, tz = g.nx;
    const s = seats[i], up = s.showUp === lastHandId;
    const spread = up ? 0.17 : 0.1;
    return { x: g.cards.x + tx * (k ? spread : -spread) + (up ? g.nx * 0.1 : 0), y: g.cards.y + k * 0.004 + (up ? 0.22 : 0), z: g.cards.z + tz * (k ? spread : -spread) + (up ? g.nz * 0.1 : 0) };
  }

  // ---------- camera ----------
  let yawOff = 0, pitchOff = 0, dist = 7, fitDist = 7, basePitch = 0.68, target = new THREE.Vector3(0, 0, -0.35);
  let introK = 1;
  /** Zoom in from the default framing (0 = default, the furthest out; 1 = closest). zoomK eases towards zoomT. */
  let zoomT = 0, zoomK = 0;
  const ZOOM_DIST = 0.45, ZOOM_FOV = 0.4;
  /** Camera has left its resting framing (orbited or zoomed): shows the re-centre button. */
  const isAway = () => Math.abs(yawOff) > 0.04 || Math.abs(pitchOff) > 0.04 || zoomT > 0.02;
  /** First-person resting pitch: a touch lower on wide screens so your hands are in the frame. */
  let FP_PITCH = -0.26;
  /** Projection of the current table view (overhead or first person); the view-yourself camera blends away from it. */
  const proj = { fov: 50, near: 0.1, offY: 0 };
  let projK = -1, projZ = 0;
  function applyProj() {
    const w = container.clientWidth || 1, h = container.clientHeight || 1, k = meK;
    const meFov = camera.aspect < 0.8 ? 50 : 38, meOff = camera.aspect < 0.8 ? h * 0.05 : 0;
    const fov = fp ? proj.fov * (1 - (1 - ZOOM_FOV) * zoomK) : proj.fov;
    camera.fov = fov + (meFov - fov) * k;
    camera.near = proj.near + (0.08 - proj.near) * k;
    camera.setViewOffset(w, h, 0, proj.offY + (meOff - proj.offY) * k, w, h);
    camera.updateProjectionMatrix();
    projK = k; projZ = zoomK;
  }
  function fit() {
    const w = container.clientWidth || 1, h = container.clientHeight || 1;
    camera.aspect = w / h;
    if (fp) {
      // first person: a ~90 degree horizontal field of view (narrower on tall phones, where it is capped vertically)
      const wide = camera.aspect > 1.2;
      FP_PITCH = wide ? -0.3 : -0.26;
      proj.fov = Math.max(50, Math.min(84, (2 * Math.atan(Math.tan(wide ? 0.86 : 0.72) / camera.aspect) * 180) / PI));
      proj.near = 0.04;
      // the action dock covers the bottom of tall screens: lift the picture a little
      proj.offY = h * (camera.aspect < 0.8 ? 0.07 : 0.06);
      applyProj();
      return;
    }
    camera.near = 0.1;
    camera.fov = camera.aspect < 0.8 ? 52 : camera.aspect < 1.2 ? 48 : 40;
    target.set(0, 0, portrait ? -0.35 : -0.25);
    camera.clearViewOffset();
    camera.updateProjectionMatrix();
    const pts: THREE.Vector3[] = [];
    for (let v = 0; v < geo.length; v++) {
      if (!spectator && v === 0) continue;
      const g = geo[v];
      for (const dx of [-0.36, 0.36]) pts.push(new THREE.Vector3(g.stand.x + dx, 1.25, g.stand.z), new THREE.Vector3(g.stand.x + dx, 0.15, g.stand.z));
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
    proj.fov = camera.fov; proj.near = 0.1; proj.offY = ((mid - want) / 2) * -h;
    applyProj();
  }
  function placeCam(d: number, pitch: number, yaw: number) {
    camera.position.set(target.x + d * Math.sin(yaw) * Math.cos(pitch), target.y + d * Math.sin(pitch), target.z + d * Math.cos(yaw) * Math.cos(pitch));
    camera.lookAt(target);
  }
  const eyeV = new THREE.Vector3(), eyeD = new THREE.Vector3();
  function applyCam() {
    // the table view's own camera: when the view-yourself camera is on, its orbit offsets belong to that one
    const oy = meView ? 0 : yawOff, op = meView ? 0 : pitchOff;
    if (fp) {
      const f = !spectator ? seats[anchor]?.fig : null;
      // a little behind and above the eyes when looking across the table (hands and cards in frame); right at the
      // eyes when looking down at yourself, so you see your own chest, arms and lap rather than your shoulders
      const down = Math.max(0, Math.min(1, (-(FP_PITCH + op) - 0.35) / 0.6));
      if (f) {
        f.eyeWorld(eyeV); eyeV.y += 0.12; eyeV.z += 0.26;
        // looking down: from just in front of the chest, so you see down your own front (outfit, buttons, lap)
        if (down > 0) eyeV.lerp(f.root.localToWorld(eyeD.set(0, f.headY - 0.02, 0.24)), down);
      }
      else { const me = ovalOff(PI / 2, A, B, 0.7); eyeV.set(me.x, 0.82, me.z); }
      const k = introK;
      camera.position.set(eyeV.x, eyeV.y + (1 - k) * 1.2, eyeV.z + (1 - k) * 1.0);
      camera.rotation.set(FP_PITCH + op - (1 - k) * 0.5, oy, 0, 'YXZ');
    } else {
      const k = introK;
      const pitch = basePitch + op + (1 - k) * (1.42 - basePitch);
      const d = dist * (1 - (1 - ZOOM_DIST) * zoomK) * (1 + (1 - k) * 0.55);
      placeCam(d, Math.min(1.5, pitch), oy + (1 - k) * 0.5);
    }
    if (meK > 0) blendMe();
    if (projK !== meK || (fp && zoomK !== projZ)) applyProj();
    // figures face the camera (screen-aligned, but kept upright)
    camera.updateMatrixWorld();
    for (const s of seats) s.bill.quaternion.copy(camera.quaternion);
  }

  // ---------- view yourself: the camera swings round to face my own character ----------
  let meView = false, meK = 0;
  const meL = new THREE.Vector3(), meP = new THREE.Vector3(), meN = new THREE.Vector3(), meT = new THREE.Vector3(), meD = new THREE.Vector3();
  /** Where the view-yourself camera sits (meP) and what it looks at (meL), for my seat. */
  function meCam() {
    const s = seats[anchor], f = s?.fig;
    if (!f || spectator) return false;
    const P = s.root.position, yaw = s.root.rotation.y + yawOff * (meView ? 1 : 0);
    const portraitCam = camera.aspect < 0.8;
    const headY = (f.headY + f.h.lift * 0.5) * FIG_SCALE;
    meL.set(P.x, headY - (portraitCam ? 0.2 : 0.12), P.z);
    const d = portraitCam ? 2.75 : 2.4, elev = 0.2 + (meView ? pitchOff : 0);
    meP.set(P.x + Math.sin(yaw) * Math.cos(elev) * d, meL.y + Math.sin(elev) * d, P.z + Math.cos(yaw) * Math.cos(elev) * d);
    return true;
  }
  function blendMe() {
    if (!meCam()) return;
    const k = meK;
    if (k >= 1) { camera.position.copy(meP); camera.lookAt(meL); return; }
    // from the table camera, swing on an arc around my character (never through it) while turning to look at it
    meN.copy(camera.position);
    meD.set(0, 0, -1).applyQuaternion(camera.quaternion);
    meT.copy(meN).addScaledVector(meD, meN.distanceTo(meL));
    const nx = meN.x - meL.x, nz = meN.z - meL.z, mx = meP.x - meL.x, mz = meP.z - meL.z;
    const an = Math.atan2(nx, nz), am = Math.atan2(mx, mz);
    let da = am - an; da = Math.atan2(Math.sin(da), Math.cos(da));
    if (Math.abs(da) > PI - 0.05) da = PI - 0.05;
    const rn = Math.hypot(nx, nz), rm = Math.hypot(mx, mz);
    const a = an + da * k, r = rn + (rm - rn) * k + Math.sin(k * PI) * Math.abs(da) * 0.35;
    camera.position.set(meL.x + Math.sin(a) * r, meN.y + (meP.y - meN.y) * k + Math.sin(k * PI) * 0.25, meL.z + Math.cos(a) * r);
    meT.lerp(meL, ease.inOutCubic(Math.min(1, k * 1.3)));
    camera.lookAt(meT);
  }
  function setMe(on: boolean, instant = false) {
    if (on && (spectator || !seats[anchor]?.fig)) on = false;
    if (on === meView && !instant) return;
    const changed = on !== meView;
    meView = on;
    zoomT = 0;
    const k0 = meK, y0 = yawOff, p0 = pitchOff;
    if (instant) { tweens.finish('me'); meK = on ? 1 : 0; yawOff = pitchOff = 0; }
    else tweens.add({ key: 'me', dur: 1.1, ease: ease.inOutCubic, update: (k) => { meK = k0 + ((on ? 1 : 0) - k0) * k; yawOff = y0 * (1 - k); pitchOff = p0 * (1 - k); } });
    opts.onOrbit(false);
    if (prev) sync(prev, peekedNow);
    if (changed) opts.onMeView?.(on);
    dirty = true;
  }

  // ---------- size ----------
  let builtFp = fp;
  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    const p = w / h < 1.05;
    if (p !== portrait || fp !== builtFp || !tableGroup.children.length) {
      portrait = p; builtFp = fp;
      // first person uses a rounder table so more of the players sit in front of you
      if (fp) { if (portrait) { A = 1.7; B = 2.1; } else { A = 2.3; B = 1.7; } }
      else if (portrait) { A = 1.55; B = 2.85; } else { A = 2.8; B = 1.85; }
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
      if (spectator && meView) setMe(false, true);
    }
    const hand = v.hand;
    const live = !!hand && hand.street !== 'done';
    const r = hand?.result || null;
    const ph = prev?.hand && hand && prev.hand.id === hand.id ? prev.hand : null;
    const newHand = !!hand && hand.id !== lastHandId;
    const animate = !!prev;
    const winners = new Set<number>(r ? Object.entries(r.payouts).filter(([s, a]) => a > 0 && r.pots.some((p) => p.winners.includes(+s) && (p.eligible > 1 || r.uncontested))).map(([s]) => +s) : []);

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
        c.up = false; c.flip.rotation.y = PI; c.flip.position.z = 0; setFace(c, null); c.root.scale.setScalar(1);
        const m = isMe(i) ? myCardRoot(round) : null;
        const to = m ? m.p : cardSpot(i, round);
        const yaw = m ? m.yaw : G(i).yaw;
        const tilt = m ? m.tilt : 0;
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
    // simpler models (no ink outlines, fewer segments) for big tables
    const occupied = v.seats.filter(Boolean).length;
    detail = occupied > 6 ? 1 : 0;
    const actor = live && hand!.toAct >= 0 && v.seats[hand!.toAct] ? hand!.toAct : -1;
    for (let i = 0; i < n; i++) {
      const s = seats[i], sv = v.seats[i], g = G(i), me = isMe(i);
      const pv = prev?.seats[i] || null;
      if (sv && sv.pid !== s.pid && s.fig) { s.fig.dispose(); s.fig = null; s.figKey = ''; }
      s.pid = sv?.pid || '';
      const acting = live && hand!.toAct === i && !!sv;
      // my own character is drawn in every view (from behind overhead, from the front in the view-yourself camera)
      s.root.visible = !!sv;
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
      setFigure(i, sv);
      const f = s.fig!;
      f.setFirstPerson(me && fp && meK < 0.15);
      f.setMood(winners.has(i) ? 'happy' : sv.busted ? 'sad' : null);
      f.setState({ folded: sv.folded && live, out: sv.sittingOut || sv.busted, acting });
      lookTargets[i] = actor === i ? -2 : actor;
      if (animate && pv && ph && live) {
        if (sv.bet > pv.bet) f.play(sv.allIn ? 'allin' : 'bet');
        else if (sv.folded && !pv.folded) f.play('fold');
        else if (sv.last === 'Check' && pv.last !== 'Check') f.play('check');
      }
      if (animate && r && ph && !ph.result && winners.has(i)) f.play('win');
      const dim = (sv.folded && live) || sv.sittingOut || sv.busted;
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
      } else if (tagText) { s.tag.set({ style: 'tag', line1: tagText, tone }); label3(s.tag, { x: head.x, y: 1.5, z: head.z }, true); }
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
          label3(myLabel, fp ? { x: 0, y: 0.15, z: MY.cards[0].z - 0.17 } : { x: 0, y: 0.22, z: MY.cards[0].z + 0.42 }, showHint && !meView);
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
    const f = seats[i].fig;
    const p = me && meView && f ? { x: sp.x - Math.sin(seats[i].root.rotation.y) * 0.1, y: (f.headY + f.h.lift) * FIG_SCALE + 0.62, z: sp.z - Math.cos(seats[i].root.rotation.y) * -0.1 } : me ? MY.cap : { x: sp.x * 0.5, y: 1.4, z: sp.z * 0.8 };
    label3(l, p, true);
    const mat = l.sprite.material as THREE.SpriteMaterial;
    tweens.add({ key: l, dur: 2.6, ease: ease.linear, update: (k) => { mat.opacity = k < 0.08 ? k / 0.08 : k > 0.82 ? (1 - k) / 0.18 : 1; l.sprite.position.y = p.y + k * 0.12; }, done: () => { l.sprite.visible = false; mat.opacity = 1; } });
  }
  const env = (k: number) => Math.sin(k * PI);
  const lookTargets: number[] = [];
  const BOARD_C = new THREE.Vector3(0, 0.05, -0.1);
  const tmpW = new THREE.Vector3();
  /** Where seat i's face is (world). */
  function faceOf(i: number, out: THREE.Vector3) {
    const f = seats[i]?.fig;
    return f ? f.headWorld(out) : out.copy(BOARD_C);
  }

  function coinFly(from: THREE.Vector3, coin: 'btc' | 'doge') {
    const m = new THREE.Mesh(kit.coin(coin === 'doge', 0.12), kit.toon);
    m.visible = false;
    scene.add(m);
    const to = { x: 0, y: 0.05, z: -B - 0.1 };
    tweens.add({ dur: 1.1, ease: ease.inOutSine, begin: () => { m.visible = true; }, update: (k) => {
      m.position.set(from.x + (to.x - from.x) * k, from.y + (to.y - from.y) * k + Math.sin(k * PI) * 0.9, from.z + (to.z - from.z) * k);
      m.rotation.set(PI / 2 * Math.min(1, k * 3), k * 10, 0);
      m.scale.setScalar(k > 0.85 ? (1 - k) / 0.15 + 0.01 : 0.4 + 0.6 * Math.min(1, k * 4));
    }, done: () => { scene.remove(m); } });
  }

  function emote(i: number, id: EmoteAnim, text: string, extra: { target?: number; coin?: 'btc' | 'doge'; toggled?: boolean } = {}) {
    if (i < 0 || i >= seats.length || !prev?.seats[i]) return;
    const s = seats[i], me = isMe(i), f = s.fig;
    caption(i, text);
    const cards = me ? mine : s.cards;
    const stack = s.stack;
    const wobble = (dur: number, amp = 1, delay = 0) => tweens.add({ key: stack, dur, delay, ease: ease.linear, update: (k) => { stack.wob = env(k) * amp; }, done: () => { stack.wob = 0; } });
    const cardsVisible = cards.some((c) => c.root.visible) && !cards.some((c) => c.up && !me);
    const cardLift = (dur: number, amp: number, osc2 = false, delay = 0.25) => { if (!cardsVisible) return; cards.forEach((c, k) => { const t0 = c.tilt.rotation.x, y0 = c.root.position.y; tweens.add({ key: c.tilt, dur, delay: delay + k * 0.05, ease: ease.linear, update: (q) => { c.tilt.rotation.x = t0 + env(q) * amp * (osc2 ? Math.abs(Math.sin(q * PI * 3)) : 1); c.root.position.y = y0 + env(q) * 0.03; } }); }); };
    const d: ClipData = {};
    switch (id) {
      case 'riffle': wobble(1.3, 0.5, 0.2); break;
      case 'restack': wobble(1.2, 0.6, 0.2); tweens.add({ key: 'rs' + i, dur: 1.2, delay: 0.2, ease: ease.linear, update: (k) => { stack.scale = 1 - env(k) * 0.12; }, done: () => { stack.scale = 1; } }); break;
      case 'splash': flyStack({ ...stack, y: 0.015 }, POT, Math.max(1, Math.round(stack.amount / 10)), 0.15, 0.9, { max: 4 }, true); break;
      case 'tip': {
        d.doge = extra.coin === 'doge';
        // the coin leaves the hand on the flick
        tweens.add({ dur: 0.01, delay: 0.5, update: () => {}, done: () => { const from = f ? f.handWorld(0, new THREE.Vector3()) : new THREE.Vector3(stack.x, 0.1, stack.z); coinFly(from, extra.coin || 'btc'); } });
        break;
      }
      case 'recheck': cardLift(0.7, 0.45); break;
      case 'hover': cardLift(1.5, 0.25, true, 0.3); break;
      case 'cardshuffle': if (cardsVisible) { const [a, b] = cards; const pa = a.root.position.clone(), pb = b.root.position.clone(); tweens.add({ key: a.tilt, dur: 0.8, delay: 0.2, ease: ease.linear, update: (k) => { const q = (1 - Math.cos(k * PI * 2)) / 2; a.root.position.lerpVectors(pa, pb, q); b.root.position.lerpVectors(pb, pa, q); a.root.position.y = pa.y + env(k * 2 % 1) * 0.02; } }); } break;
      case 'protector': if (cardsVisible && !me) { const p = cards[0].root.position, q = cards[1].root.position; s.protector.position.set((p.x + q.x) / 2, 0.06, (p.z + q.z) / 2); s.protector.visible = false; const y0 = 0.06; tweens.add({ dur: 0.3, delay: 0.5, begin: () => { s.protector.visible = true; }, update: (k) => { s.protector.position.y = y0 + (1 - k) * 0.06; } }); } break;
      case 'knock': wobble(0.5, 0.3, 0.2); break;
      case 'slam': for (const t of [...seats.map((x) => x.stack), pot]) tweens.add({ key: t, dur: 0.6, delay: 0.4, ease: ease.linear, update: (k) => { t.wob = env(k) * 0.8; }, done: () => { t.wob = 0; } }); tweens.add({ dur: 0.01, delay: 0.4, update: () => {}, done: () => { shake = 0.6; } }); break;
      case 'sip': {
        const cup = me ? myCup : s.cup, home = cup.position.clone();
        d.cup = (w, tilt) => { if (w) { cup.position.copy(w); cup.rotation.z = tilt; } else { cup.position.copy(home); cup.rotation.z = 0; } };
        break;
      }
      case 'stare': if (extra.target != null && seats[extra.target]) { d.target = faceOf(extra.target, new THREE.Vector3()); } break;
      case 'shades': { const on = extra.toggled ?? !f?.shades; d.toggle = () => f?.setShades(on); break; }
      case 'hoodie': { const on = extra.toggled ?? !f?.hood; d.toggle = () => f?.setHood(on); break; }
      case 'hodl': wobble(1.4, 0.4); break;
    }
    f?.play(id, d);
    dirty = true;
  }
  let shake = 0;

  // ---------- input: drag to orbit, tap to peek / seat ----------
  const ray = new THREE.Raycaster();
  let down: { x: number; y: number; yaw: number; pitch: number; id: number } | null = null, moved = false;
  // two fingers on the canvas pinch-zoom; while they are down there is no drag and no tap
  const touches = new Map<number, { x: number; y: number }>();
  let pinch: { d0: number; z0: number } | null = null;
  const spread = () => { const [a, b] = [...touches.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
  const setZoom = (z: number) => {
    if (meView) return;
    const was = isAway();
    zoomT = Math.max(0, Math.min(1, z));
    if (isAway() !== was) opts.onOrbit(!was);
    dirty = true;
  };
  const onDown = (e: PointerEvent) => {
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size >= 2) {
      // second finger: cancel the one-finger drag / tap and start a pinch
      if (down) { try { canvas.releasePointerCapture(down.id); } catch { /* ignore */ } }
      down = null; moved = true;
      pinch = { d0: spread(), z0: zoomT };
      return;
    }
    down = { x: e.clientX, y: e.clientY, yaw: yawOff, pitch: pitchOff, id: e.pointerId }; moved = false;
  };
  const onMove = (e: PointerEvent) => {
    const t = touches.get(e.pointerId);
    if (t) { t.x = e.clientX; t.y = e.clientY; }
    if (pinch && touches.size >= 2) {
      // spreading the fingers by ~2.3x goes from the default framing to the closest
      setZoom(pinch.z0 + Math.log(spread() / pinch.d0) / Math.log(2.3));
      return;
    }
    if (!down || e.pointerId !== down.id) return;
    const dx = e.clientX - down.x, dy = e.clientY - down.y;
    if (!moved && Math.hypot(dx, dy) < 8) return;
    if (!moved) { moved = true; try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ } }
    const was = isAway();
    if (meView) {
      // orbit round my character
      yawOff = Math.max(-1.3, Math.min(1.3, down.yaw - dx * 0.007));
      pitchOff = Math.max(-0.25, Math.min(0.7, down.pitch + dy * 0.004));
    } else if (fp) {
      // look around from the chair
      yawOff = Math.max(-1.5, Math.min(1.5, down.yaw + dx * 0.005));
      // down far enough to see your own chest and lap
      pitchOff = Math.max(-1.1, Math.min(0.6, down.pitch + dy * 0.004));
    } else {
      yawOff = Math.max(-0.9, Math.min(0.9, down.yaw - dx * 0.006));
      pitchOff = Math.max(-0.3, Math.min(0.55, down.pitch + dy * 0.004));
    }
    const away = isAway();
    if (away !== was) opts.onOrbit(away);
    dirty = true;
  };
  const onUp = (e: PointerEvent) => {
    touches.delete(e.pointerId);
    if (touches.size < 2) pinch = null;
    if (!down || e.pointerId !== down.id) return;
    const wasTap = !moved;
    down = null;
    if (!wasTap) return;
    // view yourself: any tap goes back to the table
    if (meView) { setMe(false); return; }
    const rect = canvas.getBoundingClientRect();
    const p = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(p, camera);
    const targets: THREE.Object3D[] = [...mine.filter((c) => c.root.visible).flatMap((c) => [c.face, c.back])];
    const hitMine = ray.intersectObjects(targets, false)[0];
    if (hitMine) { opts.onPeek(); return; }
    const seatT = seats.flatMap((s, i) => [s.root.visible && s.fig && !isMe(i) ? s.fig.hit : null, s.empty.visible ? s.empty : null]).filter(Boolean) as THREE.Object3D[];
    const hit = ray.intersectObjects(seatT, false)[0];
    if (hit) opts.onSeatTap(hit.object.userData.seat);
  };
  // mouse wheel / trackpad (a trackpad pinch arrives as a ctrl+wheel): zoom, never page-zoom
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const px = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
    setZoom(zoomT - px * (e.ctrlKey ? 0.01 : 0.0015));
  };
  const onGesture = (e: Event) => e.preventDefault();
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('gesturestart', onGesture);
  canvas.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
  const onLost = (e: Event) => { e.preventDefault(); opts.onLost(); };
  canvas.addEventListener('webglcontextlost', onLost);

  // ---------- loop ----------
  let raf = 0, lastRender = 0, lastFig = 0, lastZoom = 0, disposed = false;
  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    const anim = tweens.tick(now);
    // light damping on the zoom
    const zdt = Math.min(0.1, Math.max(0, (now - (lastZoom || now)) / 1000));
    lastZoom = now;
    if (zoomK !== zoomT) { zoomK += (zoomT - zoomK) * (1 - Math.exp(-zdt * 14)); if (Math.abs(zoomT - zoomK) < 1e-3) zoomK = zoomT; dirty = true; }
    // characters breathe and blink: 30 fps when nothing else moves, full rate while a clip plays
    let figs = false, busy = false;
    for (const s of seats) if (s.fig && s.root.visible) { figs = true; if (s.fig.busy) busy = true; }
    const idleDue = figs && now - lastRender > 32;
    if (!dirty && !anim && !busy && !idleDue && !(timerOn && now - lastRender > 66) && shake <= 0) return;
    lastRender = now;
    const dt = Math.min(0.1, Math.max(0, (now - (lastFig || now)) / 1000));
    lastFig = now;
    applyCam();
    walls.visible = fp || meK > 0.5;
    mirror.visible = fp && !spectator && meK < 0.5 && !!seats[anchor]?.fig;
    lampLight.intensity = fp ? 6 : 6 * meK;
    for (let i = 0; i < seatCount; i++) {
      const s = seats[i], f = s.fig;
      if (!f || !s.root.visible) continue;
      const t = lookTargets[i];
      if (isMe(i)) {
        f.setFirstPerson(fp && meK < 0.15);
        // looking at me, I look back
        if (meK > 0.6) { f.lookAt(camera.position); f.update(dt); continue; }
      }
      f.lookAt(t === undefined || t < 0 || t === i ? (t === -2 ? tmpW.set(0, 0.05, 0.2) : BOARD_C) : faceOf(t, tmpW));
      f.update(dt);
      if (s.ring.visible || s.glow.visible) { f.headWorld(s.bill.position); }
    }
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
    renderMirror(now);
    renderer.render(scene, camera);
    dirty = false;
  };

  // ---------- fonts may arrive after first draw ----------
  document.fonts?.ready.then(() => {
    if (disposed) return;
    fonts = pageFonts();
    drawCardBack(backCanvas, pal, fonts); backTex.needsUpdate = true;
    for (const [card, f] of faceCache) { drawCardFace(f.c, card, pal, fonts); f.t.needsUpdate = true; }
    for (const s of seats) { for (const l of [s.plate, s.tag, s.cap, s.amt]) { l.setFonts(fonts); l.redraw(); } }
    potLabel.setFonts(fonts); myLabel.setFonts(fonts); myCap.setFonts(fonts);
    if (prev) sync(prev, peekedNow);
    dirty = true;
  }).catch(() => {});

  lamp.visible = walls.visible = fp; lampLight.intensity = fp ? 6 : 0; scene.fog = fp ? null : fogO;
  if (import.meta.env.DEV) (window as unknown as { __s3d: unknown }).__s3d = { mine, seats, my: () => MY, geo: () => geo, anchor: () => anchor };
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
      zoomT = 0; dirty = true;
      tweens.add({ key: 'recenter', dur: 0.6, ease: ease.inOutCubic, update: (k) => { yawOff = y0 * (1 - k); pitchOff = p0 * (1 - k); }, done: () => opts.onOrbit(false) });
    },
    resize() { if (!disposed) resize(); },
    setMeView(on: boolean) { if (!disposed) setMe(on); },
    setFirstPerson(on: boolean) {
      if (disposed || on === fp) return;
      if (meView) setMe(false, true);
      fp = on;
      yawOff = 0; pitchOff = 0; zoomT = zoomK = 0; opts.onOrbit(false);
      lamp.visible = walls.visible = fp; lampLight.intensity = fp ? 6 : 0; scene.fog = fp ? null : fogO;
      resize();
      if (prev) sync(prev, peekedNow);
      introK = 0;
      tweens.add({ key: 'intro', dur: 0.9, ease: ease.inOutCubic, update: (k) => { introK = k; } });
      dirty = true;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(raf);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('gesturestart', onGesture);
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
      for (const s of seats) { s.plate.dispose(); s.tag.dispose(); s.cap.dispose(); s.amt.dispose(); s.fig?.dispose(); }
      kit.dispose();
      potLabel.dispose(); myLabel.dispose(); myCap.dispose();
      chips.dispose();
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
