// Synthesised table sounds (no audio files): card snaps, chip clicks, a turn chime and a win flourish.
let ctx: AudioContext | null = null;
let on = (() => { try { return localStorage.getItem('felt.sound') !== '0'; } catch { return true; } })();
export const soundOn = () => on;
export function setSound(v: boolean) { on = v; try { localStorage.setItem('felt.sound', v ? '1' : '0'); } catch { /* ignore */ } if (v) unlock(); }
export function unlock() {
  if (!ctx) { try { ctx = new AudioContext(); } catch { return; } }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
}

function noise(dur: number, freq: number, gain: number, when = 0, q = 1.2) {
  if (!ctx) return;
  const t = ctx.currentTime + when;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const src = ctx.createBufferSource(); src.buffer = buf;
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain(); g.gain.value = gain;
  src.connect(f).connect(g).connect(ctx.destination);
  src.start(t);
}
function tone(freq: number, dur: number, gain: number, when = 0, type: OscillatorType = 'sine') {
  if (!ctx) return;
  const t = ctx.currentTime + when;
  const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t); o.stop(t + dur + 0.02);
}

export const sfx = {
  deal(n = 1) { if (!on) return; for (let i = 0; i < n; i++) noise(0.06, 2600, 0.5, i * 0.09, 0.8); },
  flip() { if (on) noise(0.08, 1800, 0.55, 0, 0.7); },
  chips() { if (!on) return; for (let i = 0; i < 3; i++) { tone(3200 + Math.random() * 900, 0.04, 0.08, i * 0.035, 'triangle'); noise(0.03, 5000, 0.25, i * 0.035, 3); } },
  check() { if (!on) return; noise(0.05, 300, 0.9, 0, 2); noise(0.05, 300, 0.7, 0.11, 2); },
  fold() { if (on) noise(0.18, 900, 0.3, 0, 0.5); },
  turn() { if (!on) return; tone(660, 0.18, 0.12); tone(990, 0.28, 0.12, 0.12); },
  win() { if (!on) return; [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.35, 0.1, i * 0.09, 'triangle')); },
};
