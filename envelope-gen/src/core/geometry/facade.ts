// Panel-grid geometry for the perforated base and kinetic louvers. Legacy `shape`, `dens`, `fitCell`, `build`,
// `buildKin`, `bladeShape`, `kinPose`.
import { clamp, R } from '../../lib/math';
import type { Ctx } from '../context';
import { designIrr } from '../climate/sun';
import { ctxBlock } from '../climate/irradiance';
import { kmeans1D } from '../ml/kmeans';
import type { BlockFn, Build, Cell, DesignParams, Poly, Pt } from '../types';
import { ax, bbox, hash, inPoly, ng, parea, poly, spanAt, vn } from './basics';
import { perfVx } from '../variation/perf';
import { kinVx } from '../variation/kin';
import { vxOf } from '../variation/params';

const MIX = ['square', 'circle', 'hex', 'diamond', 'leaf', 'cross'] as const;

/**
 * One opening (or blade) outline centred at (x, y) in a cw × ch cell with open ratio o and aspect a.
 * Legacy `shape`; `angle` replaces the legacy trick of temporarily setting S.angle = 0.
 */
export function shape(
  S: DesignParams,
  t: string,
  x: number,
  y: number,
  cw: number,
  ch: number,
  o: number,
  a: number,
  i: number,
  j: number,
  angle: number = S.angle,
): Poly {
  const seed = S.seed;
  const A = o * cw * ch,
    rw = Math.min(Math.sqrt(A * a), cw * 0.94),
    rh = Math.min(Math.sqrt(A / a), ch * 0.94);
  let P: Poly;
  const T = t === 'mixed' ? MIX[Math.floor(hash(seed, i, j, 5) * 6)] : t;
  if (T === 'square') {
    const th = angle * R * 0.5,
      c = Math.cos(th),
      s = Math.sin(th);
    P = (
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as Pt[]
    ).map(([u, v]) => [((u * rw) / 2) * c - ((v * rh) / 2) * s, ((u * rw) / 2) * s + ((v * rh) / 2) * c] as Pt);
  } else if (T === 'circle')
    P = ng(18, (q) => [
      Math.cos(q) * Math.min(Math.sqrt((A * a) / Math.PI), cw * 0.47),
      Math.sin(q) * Math.min(Math.sqrt(A / a / Math.PI), ch * 0.47),
    ]);
  else if (T === 'hex') {
    const ex = Math.sqrt((A * a) / 2.598),
      ey = Math.sqrt(A / a / 2.598);
    P = ng(6, (q) => [Math.cos(q) * Math.min(ex, cw * 0.48), Math.sin(q) * Math.min(ey, ch * 0.48)]);
  } else if (T === 'diamond') {
    const ex = Math.min(Math.sqrt((A * a) / 2), cw * 0.48),
      ey = Math.min(Math.sqrt(A / a / 2), ch * 0.48);
    P = [
      [0, -ey],
      [ex, 0],
      [0, ey],
      [-ex, 0],
    ];
  } else if (T === 'leaf') {
    const ex = Math.min(Math.sqrt((A * a) / 1.6), cw * 0.48),
      ey = Math.min(Math.sqrt(A / a / 1.6), ch * 0.48);
    P = ng(20, (q) => {
      const c = Math.cos(q);
      return [ex * Math.sign(c) * Math.pow(Math.abs(c), 1.7), ey * Math.sin(q)];
    });
  } else if (T === 'cross') {
    const e = Math.min(rw * 0.75, cw * 0.47),
      f = Math.min(rh * 0.75, ch * 0.47),
      u = e * 0.36,
      v = f * 0.36;
    P = [
      [-u, -f],
      [u, -f],
      [u, -v],
      [e, -v],
      [e, v],
      [u, v],
      [u, f],
      [-u, f],
      [-u, v],
      [-e, v],
      [-e, -v],
      [-u, -v],
    ];
  } else if (T === 'vslot') {
    const h = ch * 0.9,
      w = Math.min(A / h, cw * 0.95);
    P = [
      [-w / 2, -h / 2],
      [w / 2, -h / 2],
      [w / 2, h / 2],
      [-w / 2, h / 2],
    ];
  } else if (T === 'hslot' || T === 'kinetic') {
    const w = cw * (T === 'kinetic' ? 1 : 0.9),
      h = Math.min(A / w, ch * 0.95);
    P = [
      [-w / 2, -h / 2],
      [w / 2, -h / 2],
      [w / 2, h / 2],
      [-w / 2, h / 2],
    ];
  } else if (T === 'voronoi')
    P = ng(6, (q) => {
      const k = Math.round(q / (Math.PI / 3)),
        r = 0.8 + 0.4 * hash(seed, i, j, k + 4);
      return [
        Math.cos(q + hash(seed, i, j, 3) * 0.5) * Math.min(Math.sqrt((A * a) / 2.598) * r, cw * 0.48),
        Math.sin(q + hash(seed, i, j, 3) * 0.5) * Math.min(Math.sqrt(A / a / 2.598) * r, ch * 0.48),
      ];
    });
  else {
    const b = cw * 0.9,
      h = clamp((2 * A) / b, 0, ch * 0.95),
      up = (i + j) % 2 === 0;
    P = up
      ? [
          [-b / 2, h / 2],
          [b / 2, h / 2],
          [0, -h / 2],
        ]
      : [
          [-b / 2, -h / 2],
          [b / 2, -h / 2],
          [0, h / 2],
        ];
  }
  return P.map((p) => [x + p[0], y + p[1]] as Pt);
}

/** Gradient position 0..1 for a cell. Shared by `dens` and `kinGradT`. */
function gradT(S: DesignParams, i: number, j: number, c: number, r: number): number {
  let t = 0.5;
  if (S.gdir === 'right') t = 1 - i / (c - 1 || 1);
  else if (S.gdir === 'left') t = i / (c - 1 || 1);
  else if (S.gdir === 'top') t = j / (r - 1 || 1);
  else if (S.gdir === 'bottom') t = 1 - j / (r - 1 || 1);
  return t;
}
/** Density with gradient. Legacy `dens`. */
export const dens = (S: DesignParams, i: number, j: number, c: number, r: number): number =>
  clamp((S.open / 100) * (1 + (((gradT(S, i, j, c, r) - 0.5) * 2 * S.gstr) / 100) * 0.8), 0.08, 0.85);
/** Legacy `kinGradT`. */
export const kinGradT = gradT;

/** Scale/offset a transformed opening back inside its cell. Legacy `fitCell`. */
export function fitCell(Q: Poly, x: number, y: number, cw: number, ch: number, P: Poly | null): Poly | null {
  const G = Math.min(cw, ch) * 0.07,
    hw = cw / 2 - G,
    hh = ch / 2 - G;
  if (hw <= 0 || hh <= 0) return null;
  let minX = 1e9,
    minY = 1e9,
    maxX = -1e9,
    maxY = -1e9;
  Q.forEach((q) => {
    if (q[0] < minX) minX = q[0];
    if (q[0] > maxX) maxX = q[0];
    if (q[1] < minY) minY = q[1];
    if (q[1] > maxY) maxY = q[1];
  });
  const cx = (minX + maxX) / 2,
    cy = (minY + maxY) / 2,
    halfW = (maxX - minX) / 2,
    halfH = (maxY - minY) / 2,
    f = Math.min(1, hw / Math.max(halfW, 1e-9), hh / Math.max(halfH, 1e-9));
  const mx = Math.max(0, hw - halfW * f),
    my = Math.max(0, hh - halfH * f),
    ox = clamp(cx - x, -mx, mx),
    oy = clamp(cy - y, -my, my);
  const Rr = Q.map((q) => [x + ox + (q[0] - cx) * f, y + oy + (q[1] - cy) * f] as Pt);
  if (P && Rr.some((q) => !inPoly(q[0], q[1], P))) return null;
  return Rr;
}

/** Build the facade geometry for the current params. Legacy `build`. */
export function build(ctx: Ctx): Build {
  const S = ctx.S;
  if (S.ftype === 'kin') return buildKin(ctx);
  const seed = S.seed;
  const P = poly(S);
  let m = S.mod;
  while (Math.round(S.w / m) * Math.round(S.h / m) > 900) m *= 1.1;
  // v3: a rectangular market panel sets rows and columns on its own (scaled up together past 900 cells)
  let pw = S.panel ? Math.max(0.1, S.panel.w) : 0,
    ph = S.panel ? Math.max(0.1, S.panel.h) : 0;
  if (S.panel)
    while (Math.round(S.w / pw) * Math.round(S.h / ph) > 900) {
      pw *= 1.1;
      ph *= 1.1;
    }
  // v5: perforated variation (absent = legacy)
  const pv = perfVx(ctx),
    Sg: DesignParams = pv ? { ...S, gdir: pv.gdir } : S;
  const r0 = Math.max(1, Math.round(S.h / (S.panel ? ph : m))),
    r = pv ? pv.rows(r0) : r0,
    Y = ax(seed, r, S.h, pv ? pv.gv : S.gv / 100, 2),
    sh: Poly[] = [],
    cells: Cell[] = [],
    rows: Cell[][] = [],
    sv = S.sz / 100,
    cl = S.cl / 100;
  let sum = 0,
    sa = 0,
    maxc = 1;
  for (let j = 0; j < r; j++) {
    const ch = Y[j].l,
      y = Y[j].s + ch / 2;
    let x0 = 0,
      w0 = S.w;
    if (P) {
      const sp = spanAt(S, y);
      x0 = sp[0];
      w0 = Math.max(0, sp[1] - sp[0]);
    }
    if (w0 < 0.05) {
      rows.push([]);
      continue;
    }
    const c = Math.max(1, Math.round(w0 / (S.panel ? pw : m)));
    maxc = Math.max(maxc, c);
    const X = ax(seed, c, w0, pv ? pv.gv : S.gv / 100, 1),
      rowArr: Cell[] = [];
    for (let i = 0; i < c; i++) {
      const cw = X[i].l,
        x = x0 + X[i].s + cw / 2,
        x0c = x0 + X[i].s,
        x1c = x0c + cw;
      if (P && !inPoly(x, y, P)) {
        const cell: Cell = { i, j, o: 0.5, x, y, cw, ch, out: true, x0: x0c, x1: x1c };
        cells.push(cell);
        rowArr.push(cell);
        continue;
      }
      const gt = pv ? pv.zoneT(gradT(Sg, i, j, c, r)) : 0,
        d0 = pv
          ? clamp((S.open / 100) * (1 + (((gt - 0.5) * 2 * S.gstr * pv.gGain) / 100) * 0.8) * pv.mass(y), 0.08, 0.85)
          : dens(S, i, j, c, r);
      let o = d0 * (1 + sv * (hash(seed, i, j, 11) - 0.5) * 1.8) * (1 + cl * (vn(seed, x, y) - 0.5) * 1.8);
      if (S.img) {
        const I = S.img,
          idx = Math.min(I.h - 1, ((y / S.h) * I.h) | 0) * I.w + Math.min(I.w - 1, ((x / S.w) * I.w) | 0),
          rankv = I.K ? I.K[idx] : I.L[idx];
        o *= 0.2 + 1.6 * (S.imginv ? 1 - rankv : rankv);
      }
      o = clamp(o, 0.06, 0.9);
      if (pv) o = Math.max(0.06, Math.min(o, pv.cap(y, Math.max(cw, ch))));
      const a = clamp(
        (S.asp / 100) * (1 + sv * (hash(seed, i, j, 12) - 0.5) * 0.8) * (1 + cl * (vn(seed, y + 9, x) - 0.5) * 0.6),
        0.3,
        3,
      );
      let Q = shape(S, pv ? pv.motif(x, y, gt) : S.motif, x, y, cw, ch, o, a, i, j);
      const ov = S.ov[i + ',' + j] || {},
        rn = (k: number) => hash(seed, i, j, k) - 0.5,
        rot = (ov.rot || 0) + S.rot * 2 * rn(31),
        sc = ((ov.sc || 100) / 100) * (1 + (S.rsc / 100) * 2 * rn(32)),
        mx = (ov.dx || 0) + (S.rmv / 100) * 2 * rn(33),
        my = (ov.dy || 0) + (S.rmv / 100) * 2 * rn(34),
        fo = ov.fold != null ? ov.fold : S.fold * (0.5 + 0.5 * hash(seed, i, j, 35)),
        cy = Math.cos(fo * R),
        cr = Math.cos(rot * R),
        sr = Math.sin(rot * R);
      Q = Q.map((q) => {
        const u = (q[0] - x) * sc,
          v = (q[1] - y) * sc * cy;
        return [x + mx * cw + u * cr - v * sr, y + my * ch + u * sr + v * cr] as Pt;
      });
      const Qf = fitCell(Q, x, y, cw, ch, P);
      if (!Qf) {
        const cell: Cell = { i, j, o: 0, x, y, cw, ch, x0: x0c, x1: x1c };
        cells.push(cell);
        rowArr.push(cell);
        sa += cw * ch;
        continue;
      }
      const ae = parea(Qf);
      sum += ae;
      sa += cw * ch;
      const cell: Cell = { i, j, o: ae / (cw * ch), x, y, cw, ch, x0: x0c, x1: x1c };
      cells.push(cell);
      rowArr.push(cell);
      sh.push(Qf);
    }
    rows.push(rowArr);
  }
  return { sh, cells, oavg: sa ? clamp(sum / sa, 0.03, 0.92) : 0.3, rows, Y, r, c: maxc };
}

// ---------------------------------------------------------------- kinetic louvers

const KANG = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90];
export const kap = (S: DesignParams): number => (S.kaper / 100) * 0.8;
export const kfb = (th: number, phi: number, kw: number, ap: number): number =>
  clamp(kw * Math.abs(Math.cos((th - phi) * R)) * (1 - ap), 0, 0.97);
export const kfd = (th: number, kw: number, ap: number): number => clamp(kw * Math.cos(th * R) * (1 - ap), 0, 0.97);

/** Global blade angle for an hour (adaptive) or the fixed angle. Legacy `kinGlobal`. */
export function kinGlobal(
  S: DesignParams,
  al: number,
  az: number,
  dni: number,
  dhi: number,
  ghi: number,
  blk: BlockFn | null | undefined,
): number {
  if (!S.kadapt) return S.kang;
  if (al <= 0) return 90;
  const cs = Math.cos(az - S.az * R),
    kw = S.kdepth / 100,
    ap = kap(S);
  let beam = 0,
    phi = 0;
  if (cs > 0) {
    phi = Math.min(90, Math.atan(Math.tan(al) / cs) / R);
    beam = blk && blk({ al, az }) ? 0 : Math.cos(al) * cs * dni;
  }
  const dif = 0.5 * dhi + 0.1 * ghi,
    lam = (S.kdl / 100) * (3 * dif + 0.4 * beam + 1);
  let best = 90,
    bj = 1e18;
  KANG.forEach((th) => {
    const jv = beam * (1 - kfb(th, phi, kw, ap)) + dif * (1 - kfd(th, kw, ap)) + lam * kfd(th, kw, ap);
    if (jv < bj) {
      bj = jv;
      best = th;
    }
  });
  return best;
}

const kinThetaFor = (S: DesignParams, q: Cell, tg: number): number =>
  clamp((S.kmode === 'cluster' ? (1 - S.kcl / 100) * tg + (S.kcl / 100) * 90 * q.open0! : tg) + q.jit!, 0, 90);

const RECT_N: Poly = [
  [-0.5, -0.5],
  [0.5, -0.5],
  [0.5, 0.5],
  [-0.5, 0.5],
];

/** Normalised blade outline (and optional aperture hole). Legacy `bladeShape`. */
export function bladeShape(S: DesignParams, i: number, j: number): { poly: Poly; fill: number; holeN: Poly | null } {
  let pl = RECT_N,
    fill = 1,
    holeN: Poly | null = null;
  if (S.kshape === 'motif') {
    const P = shape(S, S.motif, 0, 0, 1, 1, 0.88, 1, i, j, 0);
    const [a, b, c, d] = bbox(P);
    const w = c - a,
      h = d - b;
    if (w > 1e-6 && h > 1e-6) {
      const sx = S.motif === 'vslot' ? 0.35 : 1,
        sy = S.motif === 'hslot' ? 0.5 : 1;
      pl = P.map((z) => [((z[0] - a) / w - 0.5) * sx, ((z[1] - b) / h - 0.5) * sy] as Pt);
      fill = Math.abs(parea(pl));
    }
  }
  if (S.kaper > 0) {
    for (const f of [1, 0.8, 0.6]) {
      const H = shape(S, S.kshape === 'motif' ? S.motif : 'square', 0, 0, 0.9 * f, 0.9 * f, S.kaper / 100, 1, i, j, 0);
      if (H.every((z) => inPoly(z[0], z[1], pl))) {
        holeN = H;
        break;
      }
    }
  }
  return { poly: pl, fill: Math.max(0.05, fill), holeN };
}

/** Build kinetic blades. Legacy `buildKin`. */
export function buildKin(ctx: Ctx): Build {
  const S = ctx.S;
  const seed = S.seed;
  const P = poly(S),
    r = Math.max(1, Math.round(S.kr)),
    Y = ax(seed, r, S.h, S.gv / 100, 2),
    cells: Cell[] = [],
    rows: Cell[][] = [],
    sv = S.sz / 100,
    cl = S.cl / 100;
  let maxc = 1;
  for (let j = 0; j < r; j++) {
    const ch = Y[j].l,
      y = Y[j].s + ch / 2;
    let x0 = 0,
      w0 = S.w;
    if (P) {
      const sp = spanAt(S, y);
      x0 = sp[0];
      w0 = Math.max(0, sp[1] - sp[0]);
    }
    if (w0 < 0.05) {
      rows.push([]);
      continue;
    }
    const c = Math.max(1, Math.round((S.kc * w0) / S.w));
    maxc = Math.max(maxc, c);
    const X = ax(seed, c, w0, S.gv / 100, 1),
      row: Cell[] = [];
    for (let i = 0; i < c; i++) {
      const cw = X[i].l,
        x = x0 + X[i].s + cw / 2,
        x0c = x0 + X[i].s,
        x1c = x0c + cw;
      if (P && !inPoly(x, y, P)) {
        const cell: Cell = { i, j, o: 0.5, x, y, cw, ch, out: true, x0: x0c, x1: x1c };
        cells.push(cell);
        row.push(cell);
        continue;
      }
      const ov = S.ov[i + ',' + j] || {},
        kw = Math.max(
          0.15,
          (S.kdepth / 100) *
            (1 + sv * (hash(seed, i, j, 41) - 0.5) * 0.9) *
            (1 + (S.rsc / 100) * 2 * (hash(seed, i, j, 42) - 0.5)) *
            ((ov.sc || 100) / 100),
        ),
        ex = 0.5 + 0.5 * (1 - y / S.h) + (((1 - kinGradT(S, i, j, c, r)) * S.gstr) / 100) * 0.5;
      const bs = bladeShape(S, i, j),
        cell: Cell = {
          i,
          j,
          o: 0.5,
          x,
          y,
          cw,
          ch,
          kw,
          ex,
          x0: x0c,
          x1: x1c,
          poly: bs.poly,
          fill: bs.fill,
          holeN: bs.holeN,
          jit: S.rot * 2 * (hash(seed, i, j, 43) - 0.5) + cl * (vn(seed, x, y) - 0.5) * 60 + (ov.rot || 0),
          theta: 45,
          cur: 45,
          open0: 0.5,
        };
      cells.push(cell);
      row.push(cell);
    }
    rows.push(row);
  }
  const live = cells.filter((q) => !q.out),
    k = clamp(S.segk, 2, 6);
  if (S.img && S.img.K) {
    live.forEach((q) => {
      const I = S.img!,
        idx = Math.min(I.h - 1, ((q.y / S.h) * I.h) | 0) * I.w + Math.min(I.w - 1, ((q.x / S.w) * I.w) | 0),
        rk = I.K[idx];
      q.open0 = S.imginv ? 1 - rk : rk;
    });
  } else if (live.length) {
    const km = kmeans1D(
        live.map((q) => q.ex!),
        k,
        10,
      ),
      rank = new Array<number>(k);
    km.order.forEach((ci, rr) => (rank[ci] = rr / (k - 1 || 1)));
    live.forEach((q) => {
      let bi = 0,
        bd = 1e9;
      km.centroids.forEach((cn, ci) => {
        const d = Math.abs(q.ex! - cn);
        if (d < bd) {
          bd = d;
          bi = ci;
        }
      });
      q.open0 = 1 - rank[bi];
    });
  }
  const Bk: Build = { kin: true, sh: [], cells, rows, Y, r, c: maxc, oavg: 0.5 };
  kinPose(ctx, Bk, false);
  return Bk;
}

/** Pose every blade for the design sun. Legacy `kinPose`. */
export function kinPose(ctx: Ctx, Bk: Build, ease: boolean): void {
  const S = ctx.S,
    SUN = ctx.SUN;
  const I = designIrr(SUN),
    blk = ctxBlock(ctx),
    kv = kinVx(ctx, kinGlobal),
    // v5: per-zone angles, flattened where the design gust beats the threshold
    za = kv ? kv.angles({ ...SUN, ...I }, blk).map((a, k) => (1.5 * kv.P.zones[k].v > kv.vx.knFlat ? 90 : a)) : null,
    tg = za
      ? za.reduce((a, v, k) => a + v * kv!.P.zones[k].share, 0)
      : kinGlobal(S, SUN.al, SUN.az, I.dni, I.dhi, I.ghi, blk),
    ap = kap(S),
    ez = (vxOf(S)?.knEase ?? 0) / 100;
  let so = 0,
    sa = 0;
  Bk.sh = [];
  Bk.cells.forEach((q) => {
    if (q.out) return;
    q.theta = kinThetaFor(S, q, za ? za[kv!.zoneOf(q.y)] : tg);
    if (ease && ez > 0) {
      // v5 motion easing: a damped spring accelerates and settles instead of the constant-rate approach
      q.kv = (q.kv ?? 0) * (1 - 0.3 * ez) + (q.theta - q.cur!) * 0.04 * ez;
      q.cur = q.cur! + (1 - ez) * (q.theta - q.cur!) * 0.1 + q.kv;
    } else q.cur = ease ? q.cur! + (q.theta - q.cur!) * 0.1 : q.theta;
    const th = q.cur,
      hv = Math.max(0.02, Math.min(q.ch, q.kw! * q.ch * Math.cos(th * R))),
      wv = q.cw * 0.88,
      dx = (Math.tan(S.kskew * R) * hv) / 2,
      tf = (z: Pt): Pt => [q.x + z[0] * wv - 2 * dx * z[1], q.y + z[1] * hv];
    q.hv = hv;
    q.wv = wv;
    q.o = 1 - clamp(q.kw! * q.fill! * Math.cos(th * R) * (1 - ap), 0, 0.95);
    const ar = q.cw * q.ch;
    so += q.o * ar;
    sa += ar;
    Bk.sh.push(q.poly!.map(tf));
    if (S.kaper > 0 && q.holeN) Bk.sh.push(q.holeN.map(tf));
  });
  Bk.oavg = sa ? clamp(so / sa, 0.03, 0.97) : 0.5;
  Bk.tg = tg;
}
