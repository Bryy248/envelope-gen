// Typology overlay geometry shared by 2D, 3D, DXF, SVG, PDF, OBJ, and the sub-frame.
// Legacy `lattice`, `pvSel`, `fxPolys` (+ v5 `FXOV`), `framePolys`, `nearCell`, `egDep`, `attrG`, `cellAt`.
import { clamp, R } from '../../lib/math';
import type { Ctx } from '../context';
import type { NewTypology } from '../data/tables';
import type { Build, Cell, DesignParams, Poly, Pt } from '../types';
import { hash, inPoly, poly } from './basics';
import { greenClimber } from '../variation/look';
import { paramAtS } from '../variation/typology';
import { vxOf } from '../variation/params';
import { etSpanOf, sideDepth } from '../variation/hooks';

const sq = Math.sqrt;
const nFl = (S: DesignParams) => Math.max(1, Math.round(S.h / 3.2));

export interface LatticeCell {
  c: Pt;
  v: Poly;
  r: number;
}

export function lattice(S: DesignParams, grid: string, p: number): LatticeCell[] {
  const W = S.w,
    H = S.h,
    P = poly(S),
    out: LatticeCell[] = [];
  let q = p;
  while ((W * H) / (q * q * 0.4) > 1500) q *= 1.1;
  p = q;
  const keep = (x: number, y: number) => x >= 0 && x <= W && y >= 0 && y <= H && (!P || inPoly(x, y, P));
  if (grid === 'tri') {
    const hh = p * 0.866;
    for (let j = 0; j <= Math.ceil(H / hh); j++)
      for (let i = -1; i <= Math.ceil(W / (p / 2)) + 1; i++) {
        const x0 = (i * p) / 2,
          y0 = j * hh,
          up = (((i + j) % 2) + 2) % 2 === 0,
          v: Poly = up
            ? [
                [x0, y0 + hh],
                [x0 + p, y0 + hh],
                [x0 + p / 2, y0],
              ]
            : [
                [x0, y0],
                [x0 + p, y0],
                [x0 + p / 2, y0 + hh],
              ],
          cx = x0 + p / 2,
          cy = up ? y0 + (hh * 2) / 3 : y0 + hh / 3;
        if (keep(cx, cy)) out.push({ c: [cx, cy], v, r: p / sq(3) });
      }
  } else if (grid === 'hex') {
    const Rr = p / sq(3);
    for (let j = 0; j <= Math.ceil(H / (1.5 * Rr)) + 1; j++)
      for (let i = -1; i <= Math.ceil(W / p) + 1; i++) {
        const cx = i * p + (j % 2 ? p / 2 : 0),
          cy = j * 1.5 * Rr;
        if (!keep(cx, cy)) continue;
        out.push({
          c: [cx, cy],
          v: [0, 1, 2, 3, 4, 5].map(
            (k) => [cx + Rr * Math.cos((30 + 60 * k) * R), cy + Rr * Math.sin((30 + 60 * k) * R)] as Pt,
          ),
          r: Rr,
        });
      }
  } else {
    const h = p / 2;
    const add = (cx: number, cy: number) => {
      if (keep(cx, cy))
        out.push({
          c: [cx, cy],
          v: [
            [cx - h, cy],
            [cx, cy - h],
            [cx + h, cy],
            [cx, cy + h],
          ],
          r: h * 1.414,
        });
    };
    for (let j = -1; j <= Math.ceil(H / p) + 1; j++)
      for (let i = -1; i <= Math.ceil(W / p) + 1; i++) {
        add(i * p, j * p);
        add((i + 0.5) * p, (j + 0.5) * p);
      }
  }
  return out;
}

/** Nearest base-pattern cell to a point. Legacy `nearCell` / `window.FXLOC` (v5). */
export function nearCell(B: Build | null, x: number, y: number): Cell | null {
  if (!B || !B.rows) return null;
  let br: Cell[] | null = null,
    bd = 1e9;
  for (const row of B.rows) {
    if (!row.length) continue;
    const d = Math.abs(row[0].y - y);
    if (d < bd) {
      bd = d;
      br = row;
    }
  }
  if (!br) return null;
  let bc: Cell | null = null,
    cd = 1e9;
  for (const c of br) {
    const d = Math.abs(c.x - x);
    if (d < cd) {
      cd = d;
      bc = c;
    }
  }
  return bc;
}

function fnd(a: { s: number; l: number }[], v: number): number {
  const n = a.length;
  let i = clamp(Math.floor((v / (a[n - 1].s + a[n - 1].l)) * n), 0, n - 1);
  while (i > 0 && v < a[i].s) i--;
  while (i < n - 1 && v >= a[i].s + a[i].l) i++;
  return i;
}

/** Cell under a point (row search + binary search). Legacy `cellAt`. */
export function cellAt(B: Build | null, x: number, y: number): Cell | null {
  if (!B || !B.rows || !B.rows.length) return null;
  const j = clamp(fnd(B.Y, y), 0, B.rows.length - 1);
  const row = B.rows[j];
  if (!row || !row.length) return null;
  let lo = 0,
    hi = row.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (x < row[mid].x0) hi = mid - 1;
    else if (x >= row[mid].x1) lo = mid + 1;
    else return row[mid];
  }
  return row[clamp(lo, 0, row.length - 1)] || null;
}

/** Attractor field for egg-crate depth. Legacy `attrG`. */
function attrG(S: DesignParams, x: number, y: number): number {
  const ax = S.w * 0.7,
    ay = S.h * 0.35,
    s = 0.28 * Math.max(S.w, S.h);
  return Math.exp(-((x - ax) ** 2 + (y - ay) ** 2) / (2 * s * s));
}
/** Egg-crate cell depth at a point. Legacy `egDep`. */
export const egDep = (S: DesignParams, B: Build | null, x: number, y: number): number => {
  const c = nearCell(B, x, y);
  // v5: the zone's own depth (massing response); the base depth without variation
  const vx = vxOf(S),
    od = vx ? sideDepth(vx, S.az) : 0,
    D = vx ? paramAtS(S, 'egDepth', y) * (od > 0 ? od / Math.max(S.egDepth, 1e-6) : 1) : S.egDepth;
  return (D / 100) * (1 + (S.egAttr / 100) * (0.9 * attrG(S, x, y) - 0.45)) * (c ? 0.8 + 0.4 * (1 - c.o) : 1);
};

/** Cells covered by PV modules. Legacy `pvSel`. */
export function pvSel(S: DesignParams, B: Build): Set<string> {
  const cs = B.cells
      .filter((q) => !q.out)
      .map((q) => ({ k: q.i + ',' + q.j, s: 0.5 * hash(S.seed, q.i, q.j, 77) + 0.5 * q.o }))
      .sort((a, b) => a.s - b.s),
    n = Math.round((cs.length * S.bvCov) / 100);
  // v5: with massing response each cell compares its rank with the coverage of its zone
  const vx = vxOf(S);
  if (vx && vx.mass > 0) {
    const at = new Map(B.cells.map((q) => [q.i + ',' + q.j, q.y]));
    return new Set(
      cs.filter((x, i) => (i + 0.5) / cs.length < paramAtS(S, 'bvCov', at.get(x.k) ?? 0) / 100).map((x) => x.k),
    );
  }
  return new Set(cs.slice(0, n).map((x) => x.k));
}

export const etLc = (S: DesignParams): number => etSpanOf(S, vxOf(S));
export const origP = (S: DesignParams): number => clamp(S.mod * 1.6, 0.6, 1.4);

export interface FxPoly {
  k: string;
  p: Poly;
  a?: number;
  c?: Pt;
  r?: number;
  d?: number;
}

/** Apply panel-editor overrides to small typology elements. Legacy `window.FXOV` (v5). */
function applyOverrides(S: DesignParams, B: Build | null, list: FxPoly[]): FxPoly[] {
  if (!S.ov || !Object.keys(S.ov).length) return list;
  return list.map((el) => {
    let x0 = 1e9,
      y0 = 1e9,
      x1 = -1e9,
      y1 = -1e9;
    el.p.forEach((q) => {
      x0 = Math.min(x0, q[0]);
      x1 = Math.max(x1, q[0]);
      y0 = Math.min(y0, q[1]);
      y1 = Math.max(y1, q[1]);
    });
    if (Math.hypot(x1 - x0, y1 - y0) > 3.2) return el;
    const cx = (x0 + x1) / 2,
      cy = (y0 + y1) / 2,
      c = nearCell(B, cx, cy),
      ov = c && S.ov ? S.ov[c.i + ',' + c.j] : null;
    if (!ov || !c) return el;
    const sc = (ov.sc || 100) / 100,
      a = (ov.rot || 0) * R,
      ca = Math.cos(a),
      sa = Math.sin(a),
      dx = (ov.dx || 0) * c.cw,
      dy = (ov.dy || 0) * c.ch;
    return {
      ...el,
      p: el.p.map((q) => {
        const X = (q[0] - cx) * sc,
          Y = (q[1] - cy) * sc;
        return [cx + dx + X * ca - Y * sa, cy + dy + X * sa + Y * ca] as Pt;
      }),
    };
  });
}

/** Polylines of the active typology layer. Legacy `fxPolys`. */
export function fxPolys(ctx: Ctx, T: NewTypology = ctx.S.ftype as NewTypology): FxPoly[] {
  const S = ctx.S,
    B = ctx.B;
  const W = S.w,
    H = S.h,
    nf = nFl(S),
    fh = H / nf,
    P = poly(S),
    out: FxPoly[] = [],
    rect = (x: number, y: number, w: number, h: number, k: string, o?: Partial<FxPoly>) =>
      out.push({
        k,
        p: [
          [x, y],
          [x + w, y],
          [x + w, y + h],
          [x, y + h],
        ],
        ...o,
      }),
    ok = (x: number, y: number) => !P || inPoly(x, y, P);
  if (T === 'dsf') {
    const bw = 1.5,
      nb = Math.max(1, Math.round(W / bw)),
      w = W / nb;
    for (let f = 0; f < nf; f++)
      for (let b = 0; b < nb; b++) {
        if (!ok((b + 0.5) * w, (f + 0.5) * fh)) continue;
        rect(b * w, f * fh, w, fh, 'skin');
        rect(b * w + w * 0.1, f * fh + 0.02, w * 0.8, 0.12 * Math.max(0.15, S.dsfBot / 100), 'dmp', {
          a: S.dsfBot / 100,
        });
        rect(b * w + w * 0.1, (f + 1) * fh - 0.14, w * 0.8, 0.12 * Math.max(0.15, S.dsfTop / 100), 'dmp', {
          a: S.dsfTop / 100,
        });
      }
  } else if (T === 'bipv') {
    const sel = pvSel(S, B!);
    B!.cells.forEach((q) => {
      if (q.out || !sel.has(q.i + ',' + q.j)) return;
      rect(q.x - q.cw * 0.47, q.y - q.ch * 0.45, q.cw * 0.94, q.ch * 0.9, 'pv');
    });
  } else if (T === 'origami') {
    lattice(S, S.orGrid, origP(S)).forEach((c) => out.push({ k: 'cell', p: c.v, c: c.c, r: c.r }));
  } else if (T === 'green') {
    if (S.grSys === 'trel') {
      for (let x = 0.5; x < W; x += 1)
        if (ok(x, H / 2))
          out.push({
            k: 'cable',
            p: [
              [x, 0],
              [x, H],
            ],
          });
    } else {
      const mw = S.grSys === 'mod' ? 0.6 : 0.6,
        mh = S.grSys === 'mod' ? 0.6 : 0.4;
      for (let y = 0, j = 0; y + mh <= H + 1e-6; y += mh, j++)
        for (let x = 0, i = 0; x + mw <= W + 1e-6; x += mw, i++) {
          if (!ok(x + mw / 2, y + mh / 2)) continue;
          // #009 species mix: a share of the modules becomes a climber strand on a cable
          if (greenClimber(S, i, j))
            out.push({
              k: 'cable',
              p: [
                [x + mw / 2, y],
                [x + mw / 2, y + mh],
              ],
            });
          else rect(x, y, mw, mh, 'mod');
        }
    }
  } else if (T === 'eggcrate') {
    B!.cells.forEach((q) => {
      if (q.out) return;
      const d = egDep(S, B, q.x, q.y);
      out.push(
        {
          k: 'fin',
          d,
          p: [
            [q.x - q.cw / 2, q.y - q.ch / 2],
            [q.x + q.cw / 2, q.y - q.ch / 2],
          ],
        },
        {
          k: 'fin',
          d,
          p: [
            [q.x - q.cw / 2, q.y - q.ch / 2],
            [q.x - q.cw / 2, q.y + q.ch / 2],
          ],
        },
      );
    });
  } else if (T === 'etfe') {
    const L = etLc(S),
      nx = Math.max(1, Math.round(W / L)),
      ny = Math.max(1, Math.round(H / L)),
      w = W / nx,
      h = H / ny;
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++)
        if (ok((i + 0.5) * w, (j + 0.5) * h)) rect(i * w, j * h, w, h, 'cush', { c: [(i + 0.5) * w, (j + 0.5) * h] });
  }
  return applyOverrides(S, B, out);
}

/** Mullions, transoms and anchor plates. Legacy `framePolys` (v3). */
export function framePolys(S: DesignParams): FxPoly[] {
  const W = S.w,
    H = S.h,
    nf = nFl(S),
    fh = H / nf,
    nV = Math.ceil(S.bay ? W / S.bay : 1) + 1,
    wh = (fh * S.wwr) / 100,
    P = poly(S),
    out: FxPoly[] = [],
    ok = (x: number, y: number) => !P || inPoly(x, y, P);
  for (let i = 0; i < nV; i++) {
    const x = (i * W) / (nV - 1);
    if (ok(x, H * 0.5) || ok(x, H * 0.25) || ok(x, H * 0.75))
      out.push({
        k: 'mull',
        p: [
          [x, 0],
          [x, H],
        ],
      });
    for (let f = 0; f < nf; f++)
      if (ok(x, (f + 0.5) * fh) || i === 0)
        out.push({
          k: 'anch',
          p: [
            [x - 0.06, f * fh - 0.06],
            [x + 0.06, f * fh - 0.06],
            [x + 0.06, f * fh + 0.06],
            [x - 0.06, f * fh + 0.06],
          ],
        });
  }
  for (let f = 0; f < nf; f++)
    [f * fh + (fh - wh) / 2, f * fh + (fh - wh) / 2 + wh].forEach((y) => {
      if (ok(W * 0.5, y) || ok(W * 0.25, y) || ok(W * 0.75, y))
        out.push({
          k: 'trans',
          p: [
            [0, y],
            [W, y],
          ],
        });
    });
  return out;
}
