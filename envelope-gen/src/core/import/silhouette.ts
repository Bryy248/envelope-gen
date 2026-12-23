// v3 §6.6: the outline of a set of projected triangles, keeping concave shapes (setbacks, L and U plans).
// Triangles are rasterised onto a grid, the outside is flood-filled from the border (so window openings inside the
// walls count as facade), and the boundary of the inside is traced as directed pixel edges, chained into loops and
// simplified. The largest loop is the facade outline.
import type { Pt } from '../types';

export interface Silhouette {
  /** outline in metres, x to the right and y downwards (like drawn outlines); empty when nothing was found */
  pts: Pt[];
  w: number;
  h: number;
  /** grid cell size used (m) */
  cell: number;
}

/** Douglas–Peucker on a closed ring. */
function simplify(ring: Pt[], tol: number): Pt[] {
  if (ring.length < 4) return ring;
  const closed = [...ring, ring[0]];
  const dp = (a: number, b: number, keep: boolean[]) => {
    const [ax, ay] = closed[a],
      [bx, by] = closed[b],
      L = Math.hypot(bx - ax, by - ay) || 1e-9;
    let best = -1,
      bd = tol;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((bx - ax) * (ay - closed[i][1]) - (ax - closed[i][0]) * (by - ay)) / L;
      if (d > bd) {
        bd = d;
        best = i;
      }
    }
    if (best >= 0) {
      keep[best] = true;
      dp(a, best, keep);
      dp(best, b, keep);
    }
  };
  // split the ring at its farthest point from the first vertex
  let far = 1,
    fd = 0;
  for (let i = 1; i < ring.length; i++) {
    const d = Math.hypot(ring[i][0] - ring[0][0], ring[i][1] - ring[0][1]);
    if (d > fd) {
      fd = d;
      far = i;
    }
  }
  const keep = closed.map(() => false);
  keep[0] = keep[far] = keep[closed.length - 1] = true;
  dp(0, far, keep);
  dp(far, closed.length - 1, keep);
  return closed.filter((_p, i) => keep[i]).slice(0, -1);
}

const ringArea = (r: Pt[]) => {
  let a = 0;
  for (let i = 0; i < r.length; i++) {
    const q = r[(i + 1) % r.length];
    a += r[i][0] * q[1] - q[0] * r[i][1];
  }
  return a / 2;
};

/**
 * @param tris flat [u0, v0, u1, v1, u2, v2, …] in metres, u to the right and v up
 * @param maxCells longest side of the grid, in cells
 */
export function silhouette(tris: ArrayLike<number>, maxCells = 320): Silhouette {
  let u0 = Infinity,
    v0 = Infinity,
    u1 = -Infinity,
    v1 = -Infinity;
  for (let i = 0; i < tris.length; i += 2) {
    u0 = Math.min(u0, tris[i]);
    u1 = Math.max(u1, tris[i]);
    v0 = Math.min(v0, tris[i + 1]);
    v1 = Math.max(v1, tris[i + 1]);
  }
  const W = u1 - u0,
    H = v1 - v0;
  if (!(W > 0.05 && H > 0.05)) return { pts: [], w: 0, h: 0, cell: 0 };
  const cell = Math.max(W, H) / maxCells,
    nx = Math.ceil(W / cell) + 2,
    ny = Math.ceil(H / cell) + 2,
    g = new Uint8Array(nx * ny);
  // grid cell (i, j) covers u0 + (i − 1)·cell …, v from the top: v1 − (j − 1)·cell …; one empty cell of border
  const cu = (i: number) => u0 + (i - 0.5) * cell,
    cv = (j: number) => v1 - (j - 0.5) * cell;
  for (let t = 0; t + 5 < tris.length; t += 6) {
    const ax = tris[t],
      ay = tris[t + 1],
      bx = tris[t + 2],
      by = tris[t + 3],
      qx = tris[t + 4],
      qy = tris[t + 5],
      d = (by - qy) * (ax - qx) + (qx - bx) * (ay - qy);
    const i0 = Math.max(1, Math.floor((Math.min(ax, bx, qx) - u0) / cell) + 1),
      i1 = Math.min(nx - 2, Math.ceil((Math.max(ax, bx, qx) - u0) / cell) + 1),
      j0 = Math.max(1, Math.floor((v1 - Math.max(ay, by, qy)) / cell) + 1),
      j1 = Math.min(ny - 2, Math.ceil((v1 - Math.min(ay, by, qy)) / cell) + 1);
    // degenerate (edge-on) triangles still mark the cells along their longest edge
    if (Math.abs(d) < 1e-12) {
      const n =
        Math.ceil(Math.max(Math.abs(ax - qx), Math.abs(ay - qy), Math.abs(bx - qx), Math.abs(by - qy)) / cell) + 1;
      for (const [px, py, rx, ry] of [
        [ax, ay, bx, by],
        [bx, by, qx, qy],
        [qx, qy, ax, ay],
      ])
        for (let s = 0; s <= n; s++) {
          const x = px + ((rx - px) * s) / n,
            y = py + ((ry - py) * s) / n,
            i = Math.floor((x - u0) / cell) + 1,
            j = Math.floor((v1 - y) / cell) + 1;
          if (i > 0 && j > 0 && i < nx - 1 && j < ny - 1) g[i + nx * j] = 1;
        }
      continue;
    }
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        // cell centre inside, or any corner of the triangle inside the cell (thin parts)
        const x = cu(i),
          y = cv(j),
          l1 = ((by - qy) * (x - qx) + (qx - bx) * (y - qy)) / d,
          l2 = ((qy - ay) * (x - qx) + (ax - qx) * (y - qy)) / d,
          l3 = 1 - l1 - l2,
          e = 0.75 * (cell / Math.max(1e-9, Math.sqrt(Math.abs(d))));
        if (l1 >= -e && l2 >= -e && l3 >= -e) g[i + nx * j] = 1;
      }
  }
  // outside = flood fill from the border; everything else is the facade
  const out = new Uint8Array(nx * ny),
    st: number[] = [0];
  out[0] = 1;
  while (st.length) {
    const c = st.pop()!,
      i = c % nx,
      j = (c - i) / nx;
    for (const n of [i > 0 ? c - 1 : -1, i < nx - 1 ? c + 1 : -1, j > 0 ? c - nx : -1, j < ny - 1 ? c + nx : -1])
      if (n >= 0 && !out[n] && !g[n]) {
        out[n] = 1;
        st.push(n);
      }
  }
  const inside = (i: number, j: number) => i >= 0 && j >= 0 && i < nx && j < ny && !out[i + nx * j];
  // directed boundary edges between grid corners (corner (i, j) = top-left of cell (i, j)), inside on the right
  // when walking in screen space (x right, y down): top edge → +x, right edge → +y, bottom → −x, left → −y
  const next = new Map<number, number[]>(),
    key = (i: number, j: number) => i + (nx + 1) * j,
    add = (a: number, b: number) => {
      const l = next.get(a);
      if (l) l.push(b);
      else next.set(a, [b]);
    };
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      if (!inside(i, j)) continue;
      if (!inside(i, j - 1)) add(key(i, j), key(i + 1, j));
      if (!inside(i + 1, j)) add(key(i + 1, j), key(i + 1, j + 1));
      if (!inside(i, j + 1)) add(key(i + 1, j + 1), key(i, j + 1));
      if (!inside(i - 1, j)) add(key(i, j + 1), key(i, j));
    }
  const loops: Pt[][] = [];
  for (const [start] of next) {
    while (next.get(start)?.length) {
      const ring: Pt[] = [];
      let a = start,
        prev = -1;
      for (let guard = 0; guard < 4 * nx * ny; guard++) {
        const l = next.get(a);
        if (!l || !l.length) break;
        // at a pinch point take the turn that keeps the loop tight (prefer turning right)
        let k = 0;
        if (l.length > 1 && prev >= 0) {
          const px = (a % (nx + 1)) - (prev % (nx + 1)),
            py = Math.floor(a / (nx + 1)) - Math.floor(prev / (nx + 1));
          k = l.findIndex((b) => {
            const bx = (b % (nx + 1)) - (a % (nx + 1)),
              by = Math.floor(b / (nx + 1)) - Math.floor(a / (nx + 1));
            return px * by - py * bx > 0;
          });
          if (k < 0) k = 0;
        }
        const b = l.splice(k, 1)[0];
        ring.push([a % (nx + 1), Math.floor(a / (nx + 1))]);
        prev = a;
        a = b;
        if (a === start) break;
      }
      if (ring.length >= 4) loops.push(ring);
    }
  }
  if (!loops.length) return { pts: [], w: 0, h: 0, cell };
  // outer boundaries wind one way and holes the other; the largest by area is the outline
  const best = loops.reduce((m, r) => (Math.abs(ringArea(r)) > Math.abs(ringArea(m)) ? r : m));
  // drop collinear corners, then simplify to about one cell
  const ring = best.filter((p, i) => {
    const a = best[(i - 1 + best.length) % best.length],
      b = best[(i + 1) % best.length];
    return (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]) !== 0;
  });
  const pts = simplify(ring, 0.9).map((p) => [(p[0] - 1) * cell, (p[1] - 1) * cell] as Pt);
  return { pts, w: W, h: H, cell };
}
