// Table outline maths: a superellipse ("rounded oval") in the XZ plane, centred on the origin.
// Parameter t runs like an ellipse angle: t = PI/2 is the near side (+z, where my seat is),
// increasing t goes to my left (-x), then the far side, then my right.

export const OVAL_P = 2.5;

export interface Oval { a: number; b: number }

export function ovalPt(t: number, a: number, b: number, out = { x: 0, z: 0 }) {
  const c = Math.cos(t), s = Math.sin(t), e = 2 / OVAL_P;
  out.x = a * Math.sign(c) * Math.pow(Math.abs(c), e);
  out.z = b * Math.sign(s) * Math.pow(Math.abs(s), e);
  return out;
}

/** Closed outline as an array of points, optionally offset outward along the normal by `off`. */
export function ovalPoints(a: number, b: number, n: number, off = 0) {
  const pts: { x: number; z: number }[] = [];
  const p = { x: 0, z: 0 }, q = { x: 0, z: 0 };
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    ovalPt(t, a, b, p);
    if (off) {
      ovalPt(t + 1e-3, a, b, q);
      const dx = q.x - p.x, dz = q.z - p.z, len = Math.hypot(dx, dz) || 1;
      // counter-clockwise in (x, z) => outward normal is (dz, -dx)
      pts.push({ x: p.x + (dz / len) * off, z: p.z - (dx / len) * off });
    } else pts.push({ x: p.x, z: p.z });
  }
  return pts;
}

/** `count` parameters spaced at equal arc length, starting at the near side (t = PI/2) and going clockwise from above.
 *  With `gap` (fraction of the perimeter) the first seat keeps the near side and the others spread over the rest,
 *  leaving that much room on either side of it (first person: everyone else in front of you). */
export function seatParams(a: number, b: number, count: number, phase = 0, gap = 0) {
  const steps = 720, cum = [0];
  const p = { x: 0, z: 0 }, q = { x: 0, z: 0 };
  for (let i = 1; i <= steps; i++) {
    ovalPt(Math.PI / 2 + ((i - 1) / steps) * Math.PI * 2, a, b, p);
    ovalPt(Math.PI / 2 + (i / steps) * Math.PI * 2, a, b, q);
    cum.push(cum[i - 1] + Math.hypot(q.x - p.x, q.z - p.z));
  }
  const total = cum[steps], out: number[] = [];
  const g = Math.max(gap, 1 / count);
  for (let k = 0; k < count; k++) {
    const target = gap && count > 1 ? (k === 0 ? 0 : count === 2 ? total / 2 : (g + ((k - 1) * (1 - 2 * g)) / (count - 2)) * total) : (((k + phase) / count) % 1) * total;
    let i = 0;
    while (i < steps && cum[i + 1] < target) i++;
    const f = (target - cum[i]) / Math.max(1e-6, cum[i + 1] - cum[i]);
    out.push(Math.PI / 2 + ((i + f) / steps) * Math.PI * 2);
  }
  return out;
}

/** Point at parameter t pushed along the outward normal by `off` (negative = inward). */
export function ovalOff(t: number, a: number, b: number, off: number) {
  const p = ovalPt(t, a, b, { x: 0, z: 0 });
  const q = ovalPt(t + 1e-3, a, b, { x: 0, z: 0 });
  const dx = q.x - p.x, dz = q.z - p.z, len = Math.hypot(dx, dz) || 1;
  const nx = dz / len, nz = -dx / len;
  return { x: p.x + nx * off, z: p.z + nz * off, nx, nz, tx: -nz, tz: nx };
}
