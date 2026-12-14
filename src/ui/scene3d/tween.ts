// Tiny tween runner driven by the scene's RAF loop (no deps).

export type Ease = (t: number) => number;

export const ease = {
  linear: (t: number) => t,
  outCubic: (t: number) => 1 - Math.pow(1 - t, 3),
  inOutCubic: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outBack: (t: number) => {
    const c1 = 1.4, c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
  inOutSine: (t: number) => -(Math.cos(Math.PI * t) - 1) / 2,
} satisfies Record<string, Ease>;

interface Tween {
  key: unknown;
  start: number;
  dur: number;
  ease: Ease;
  update: (k: number) => void;
  done?: () => void;
  begun: boolean;
  begin?: () => void;
}

export interface TweenOpts {
  /** Seconds. */
  dur: number;
  /** Seconds. */
  delay?: number;
  ease?: Ease;
  /** Tweens sharing a key cancel each other (the old one is finished instantly). */
  key?: unknown;
  /** Runs once when the delay has elapsed. */
  begin?: () => void;
  update: (k: number) => void;
  done?: () => void;
}

export class Tweens {
  private list: Tween[] = [];
  private now = 0;

  add(o: TweenOpts) {
    if (o.key !== undefined) this.finish(o.key);
    this.list.push({
      key: o.key, start: this.now + (o.delay || 0) * 1000, dur: Math.max(1, o.dur * 1000), ease: o.ease || ease.outCubic,
      update: o.update, done: o.done, begin: o.begin, begun: false,
    });
  }

  /** Jump a keyed tween to its end state. */
  finish(key: unknown) {
    const hit = this.list.filter((t) => t.key === key);
    if (!hit.length) return;
    this.list = this.list.filter((t) => t.key !== key);
    for (const t of hit) { if (!t.begun) t.begin?.(); t.update(1); t.done?.(); }
  }

  /** Drop a keyed tween where it is. */
  cancel(key: unknown) { this.list = this.list.filter((t) => t.key !== key); }

  clear() { this.list = []; }

  get active() { return this.list.length > 0; }

  /** Advance to `now` (ms). Returns true while anything is running. */
  tick(now: number) {
    this.now = now;
    if (!this.list.length) return false;
    const finished: Tween[] = [];
    for (const t of this.list.slice()) {
      if (now < t.start) continue;
      if (!t.begun) { t.begun = true; t.begin?.(); }
      const k = Math.min(1, (now - t.start) / t.dur);
      t.update(t.ease(k));
      if (k >= 1) finished.push(t);
    }
    if (finished.length) {
      this.list = this.list.filter((t) => !finished.includes(t));
      for (const t of finished) t.done?.();
    }
    return true;
  }

  /** Seed the clock before the first tick. */
  setNow(now: number) { this.now = now; }
}
