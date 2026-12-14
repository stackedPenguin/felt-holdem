// Canvas-texture text sprites. Each label owns one fixed-size canvas + texture that is redrawn in place
// only when its content changes, so labels never allocate GPU memory after creation.
import * as THREE from 'three';
import { rrect, makeCanvasTexture, type Palette, type Fonts } from './textures';

export type LabelStyle = 'plate' | 'amount' | 'pot' | 'hint' | 'win' | 'tag' | 'cap';

export interface LabelContent {
  style: LabelStyle;
  line1: string;
  line2?: string;
  /** Accent for line2 / pill. */
  tone?: 'normal' | 'dim' | 'allin' | 'win' | 'turn';
}

const SIZES: Record<LabelStyle, [number, number]> = {
  plate: [512, 176], amount: [320, 96], pot: [512, 128], hint: [384, 96], win: [384, 112], tag: [320, 88], cap: [768, 104],
};

export class Label {
  readonly sprite: THREE.Sprite;
  private canvas: HTMLCanvasElement;
  private tex: THREE.CanvasTexture;
  private key = '';
  /** World height of the whole canvas. */
  height: number;

  constructor(style: LabelStyle, height: number, private pal: Palette, private fonts: Fonts) {
    const [w, h] = SIZES[style];
    this.canvas = document.createElement('canvas');
    this.canvas.width = w; this.canvas.height = h;
    this.tex = makeCanvasTexture(this.canvas, { mips: false });
    const mat = new THREE.SpriteMaterial({ map: this.tex, transparent: true, depthWrite: false });
    this.sprite = new THREE.Sprite(mat);
    this.height = height;
    this.setScale(1);
  }

  setScale(k: number) {
    const h = this.height * k;
    this.sprite.scale.set((h * this.canvas.width) / this.canvas.height, h, 1);
  }

  setFonts(f: Fonts) { this.fonts = f; this.key = ''; }

  /** Returns true when redrawn. */
  set(c: LabelContent) {
    const key = JSON.stringify(c);
    if (key === this.key) return false;
    this.key = key;
    this.draw(c);
    this.tex.needsUpdate = true;
    return true;
  }

  redraw() {
    if (!this.key) return;
    this.draw(JSON.parse(this.key));
    this.tex.needsUpdate = true;
  }

  private draw(c: LabelContent) {
    const g = this.canvas.getContext('2d')!, W = this.canvas.width, H = this.canvas.height, P = this.pal, F = this.fonts;
    g.clearRect(0, 0, W, H);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const pill = (w: number, h: number, fill: string, stroke?: string, lw = 4) => {
      const x = (W - w) / 2, y = (H - h) / 2;
      rrect(g, x, y, w, h, h / 2);
      g.fillStyle = fill;
      g.fill();
      if (stroke) { g.lineWidth = lw; g.strokeStyle = stroke; g.stroke(); }
    };
    const fit = (text: string, weight: number, size: number, maxW: number, family = F.ui) => {
      let s = size;
      g.font = `${weight} ${s}px ${family}`;
      while (g.measureText(text).width > maxW && s > 12) { s -= 2; g.font = `${weight} ${s}px ${family}`; }
      return g.measureText(text).width;
    };
    if (c.style === 'plate') {
      const name = c.line1, sub = c.line2 || '';
      const w1 = fit(name, 800, 56, W - 80);
      g.font = `800 50px ${F.ui}`;
      const w2 = g.measureText(sub).width;
      const w = Math.min(W - 8, Math.max(w1, w2) + 76);
      const turn = c.tone === 'turn';
      pill(w, H - 12, P.plate, turn ? P.accentHi : 'rgba(255,255,255,0.14)', turn ? 7 : 3);
      g.fillStyle = c.tone === 'dim' ? 'rgba(246,240,225,0.55)' : P.ivory;
      fit(name, 800, 56, W - 80);
      g.fillText(name, W / 2, H * 0.34);
      g.font = `800 50px ${F.ui}`;
      g.fillStyle = c.tone === 'allin' ? '#ff6a4d' : c.tone === 'dim' ? 'rgba(246,240,225,0.5)' : c.tone === 'win' ? P.win : P.accentHi;
      g.fillText(sub, W / 2, H * 0.69);
    } else if (c.style === 'amount' || c.style === 'tag') {
      const tw = fit(c.line1, 800, H * 0.56, W - 40);
      pill(tw + 44, H - 14, 'rgba(10,8,6,0.72)', c.tone === 'win' ? P.win : 'rgba(255,255,255,0.18)', 3);
      g.fillStyle = c.tone === 'win' ? P.win : c.tone === 'allin' ? '#ff8a6d' : P.ivory;
      g.fillText(c.line1, W / 2, H / 2 + 2);
    } else if (c.style === 'pot') {
      g.font = `800 ${H * 0.44}px ${F.ui}`;
      const label = c.line1;
      const tw = fit(label, 800, H * 0.46, W - 60);
      pill(tw + 64, H - 16, 'rgba(10,8,6,0.66)', 'rgba(255,255,255,0.16)', 3);
      g.fillStyle = P.ivory;
      g.fillText(label, W / 2, H / 2 + 2);
    } else if (c.style === 'hint' || c.style === 'cap') {
      const cap = c.style === 'cap';
      const tw = fit(c.line1, 700, H * (cap ? 0.46 : 0.42), W - 40);
      pill(tw + 48, H - 20, cap ? 'rgba(10,8,6,0.8)' : 'rgba(10,8,6,0.62)', cap ? P.accent : 'rgba(255,255,255,0.22)', 3);
      g.fillStyle = P.ivory;
      g.fillText(c.line1, W / 2, H / 2 + 2);
    } else if (c.style === 'win') {
      const tw = fit(c.line1, 800, H * 0.5, W - 50);
      const grd = g.createLinearGradient(0, 0, 0, H);
      grd.addColorStop(0, P.accentHi);
      grd.addColorStop(1, P.win);
      pill(tw + 56, H - 14, 'rgba(30,20,6,0.9)', P.win, 5);
      g.fillStyle = grd;
      g.fillText(c.line1, W / 2, H / 2 + 2);
    }
  }

  dispose() {
    this.tex.dispose();
    (this.sprite.material as THREE.SpriteMaterial).dispose();
  }
}
