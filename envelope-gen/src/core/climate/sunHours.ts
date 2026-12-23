// v4 §1 (Sun path tab): hours of direct sun on the ground around the building for one day, after AeroBIM
// `sunAnalysis`. Each ground cell casts a ray to the sun every 15 minutes and checks it against the building and context
// boxes (plan coordinates of the CFD domain: x along the facade, y out of the facade, heights from the ground).
import type { PlanBox } from '../cfd/domain';
import { R } from '../../lib/math';
import { sunPos } from './sun';

export interface SunHours {
  /** n × n cells, row-major from (x0, y0); −1 inside a building */
  hours: Float32Array;
  n: number;
  x0: number;
  y0: number;
  cell: number;
  /** daylight hours with the sun more than 1° up */
  maxH: number;
  sunrise: number | null;
  sunset: number | null;
}

/** Ray from (x, y, z) along d hits an axis-aligned box [x0, x1, y0, y1, h] (slab test). */
function hits(x: number, y: number, z: number, d: readonly number[], b: PlanBox): boolean {
  let t0 = 0,
    t1 = Infinity;
  const lo = [b[0], b[2], 0],
    hi = [b[1], b[3], b[4]],
    o = [x, y, z];
  for (let k = 0; k < 3; k++) {
    if (Math.abs(d[k]) < 1e-12) {
      if (o[k] < lo[k] || o[k] > hi[k]) return false;
      continue;
    }
    let a = (lo[k] - o[k]) / d[k],
      c = (hi[k] - o[k]) / d[k];
    if (a > c) [a, c] = [c, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, c);
    if (t0 > t1) return false;
  }
  return true;
}

export function sunHours(
  dom: { boxes: readonly PlanBox[]; L: number; cx: number; cy: number },
  lat: number,
  doy: number,
  facadeAz: number,
  n = 96,
): SunHours {
  const dt = 0.25,
    dirs: number[][] = [];
  let sunrise: number | null = null,
    sunset: number | null = null;
  for (let h = 0; h <= 24; h += dt) {
    const p = sunPos(lat, doy, h);
    if (p.al > 0) {
      sunrise ??= h;
      sunset = h;
    }
    if (p.al <= 1 * R) continue;
    const sr = p.az - facadeAz * R;
    dirs.push([-Math.sin(sr) * Math.cos(p.al), Math.cos(sr) * Math.cos(p.al), Math.sin(p.al)]);
  }
  const cell = dom.L / n,
    x0 = dom.cx - dom.L / 2,
    y0 = dom.cy - dom.L / 2,
    hours = new Float32Array(n * n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = x0 + (i + 0.5) * cell,
        y = y0 + (j + 0.5) * cell;
      if (dom.boxes.some((b) => x >= b[0] && x <= b[1] && y >= b[2] && y <= b[3] && b[4] > 0.3)) {
        hours[i + n * j] = -1;
        continue;
      }
      let c = 0;
      for (const d of dirs) if (!dom.boxes.some((b) => hits(x, y, 0.05, d, b))) c++;
      hours[i + n * j] = c * dt;
    }
  return { hours, n, x0, y0, cell, maxH: dirs.length * dt, sunrise, sunset };
}
