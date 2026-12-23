// CFD domain: the design's building, context blocks and OSM boxes voxelised into a square grid.
// Plan coordinates follow the 3D viewport: x along the facade, y = viewport z (out of the facade is +y),
// heights measured from the ground. Wind and sun directions are taken relative to the facade azimuth, like the viewport.
import type { Ctx } from '../context';
import { contextBoxes } from '../climate/irradiance';
import { designIrr } from '../climate/sun';
import { massingFactors } from '../physics/ottv';
import { clamp, R } from '../../lib/math';

/** Plan box: x0, x1, y0, y1, height. */
export type PlanBox = [number, number, number, number, number];

export type CfdMode = '2d' | '3d';

export interface CfdInput {
  mode: CfdMode;
  /** cells along each side */
  n: number;
  /** domain side (m) and centre */
  L: number;
  cx: number;
  cy: number;
  /** analysis height (m) */
  zs: number;
  boxes: PlanBox[];
  /** the design building, for KPIs */
  bld: { x0: number; x1: number; yFront: number; yBack: number; h: number; oavg: number; windMit: number };
  /** wind: reference speed at 10 m (m/s), unit flow direction in the plan, power-law exponent */
  ws: number;
  wdx: number;
  wdy: number;
  alpha: number;
  /** air temperature (°C), relative humidity (%) */
  ta: number;
  rh: number;
  /** unit vector towards the sun (plan x, plan y, up) and irradiance (W/m²) */
  sun: [number, number, number];
  dni: number;
  dhi: number;
  /** solar absorptance of ground, walls and roofs; roof U-value */
  aGround: number;
  aWall: number;
  aRoof: number;
  roofU: number;
}

export interface Grid {
  nx: number;
  ny: number;
  nz: number;
  dx: number;
  x0: number;
  y0: number;
  L: number;
  /** domain height (3D) */
  H: number;
  N: number;
  NL: number;
  solid: Uint8Array;
  /** roof height per plan cell */
  hmap: Float32Array;
  Hmax: number;
  d3: boolean;
}

export const RES_2D = [128, 192, 256] as const;
export const RES_3D = [48, 64, 80] as const;
export const GROUND_ABSORPTANCE = { asphalt: 0.9, concrete: 0.65, grass: 0.5 } as const;
export type GroundKind = keyof typeof GROUND_ABSORPTANCE;

export interface CfdOptions {
  mode: CfdMode;
  n: number;
  zs: number;
  ground: GroundKind;
}

/** Build the solver input from the current design (wind, sun and climate as in the design hour). */
export function cfdInput(ctx: Ctx, o: CfdOptions): CfdInput {
  const S = ctx.S,
    W = S.w,
    H = S.h;
  // building footprint as drawn by the viewport: facade at y = 0, body behind it (360°: a W × W core)
  const yBack = S.env360 ? -0.6 - W - 0.6 : -0.6 - S.fd,
    x0 = S.env360 ? -W / 2 - 0.6 : -W / 2,
    x1 = -x0;
  const boxes: PlanBox[] = [[x0, x1, yBack, 0, H]];
  // context boxes are [x0, x1, y0, y1, z0, z1] in viewport space (y up from -H/2, z out of the facade)
  for (const b of contextBoxes(S)) boxes.push([b[0], b[1], b[4], b[5], b[3] - b[2]]);
  if (S.useOsm) for (const b of ctx.osm.boxes) boxes.push([b[0], b[1], b[4], b[5], b[3] + H / 2]);
  const span = Math.max(x1 - x0, -yBack, H * 0.6);
  let L = clamp(span * 4, 48, 240);
  for (const b of contextBoxes(S))
    L = Math.max(L, Math.min(240, 2 * Math.max(Math.abs(b[0]), Math.abs(b[1]), Math.abs(b[5])) + 16));
  const wr = (S.wd - S.az) * R,
    sr = ctx.SUN.az - S.az * R,
    al = ctx.SUN.al,
    irr = designIrr(ctx.SUN),
    MF = massingFactors(S);
  return {
    mode: o.mode,
    n: o.n,
    L,
    cx: 0,
    cy: yBack / 2,
    zs: o.zs,
    boxes,
    bld: { x0, x1, yFront: 0, yBack, h: H, oavg: ctx.B?.oavg ?? 0.4, windMit: MF.windMit },
    ws: Math.max(S.ws, 0.05),
    // the viewport's upwind vector is (−sin wr, cos wr); the flow goes the other way
    wdx: Math.sin(wr),
    wdy: -Math.cos(wr),
    alpha: 0.22,
    ta: S.toD,
    rh: S.rh,
    sun: [-Math.sin(sr) * Math.cos(al), Math.cos(sr) * Math.cos(al), Math.sin(al)],
    dni: irr.dni,
    dhi: irr.dhi,
    aGround: GROUND_ABSORPTANCE[o.ground],
    aWall: clamp(1 - S.alb / 100, 0.1, 0.95),
    aRoof: 0.75,
    roofU: 3.2,
  };
}

/** Stable key of everything the solution depends on. */
export const cfdKey = (I: CfdInput): string => JSON.stringify(I);

/** Rasterise the boxes into a height map, then into solid cells (2D: one slice at zs; 3D: layers of dx). */
export function voxelize(I: CfdInput, maxNz = 40): Grid {
  const nx = I.n,
    ny = I.n,
    L = I.L,
    dx = L / nx,
    x0 = I.cx - L / 2,
    y0 = I.cy - L / 2,
    NL = nx * ny,
    hmap = new Float32Array(NL);
  for (const [bx0, bx1, by0, by1, h] of I.boxes) {
    const i0 = Math.max(0, Math.ceil((bx0 - x0) / dx - 0.5)),
      i1 = Math.min(nx - 1, Math.floor((bx1 - x0) / dx - 0.5)),
      j0 = Math.max(0, Math.ceil((by0 - y0) / dx - 0.5)),
      j1 = Math.min(ny - 1, Math.floor((by1 - y0) / dx - 0.5));
    // thin boxes still block at least one cell
    const ia = i1 < i0 ? clamp(Math.floor(((bx0 + bx1) / 2 - x0) / dx), 0, nx - 1) : i0,
      ib = i1 < i0 ? ia : i1,
      ja = j1 < j0 ? clamp(Math.floor(((by0 + by1) / 2 - y0) / dx), 0, ny - 1) : j0,
      jb = j1 < j0 ? ja : j1;
    for (let j = ja; j <= jb; j++) for (let i = ia; i <= ib; i++) if (h > hmap[i + nx * j]) hmap[i + nx * j] = h;
  }
  let Hmax = 0;
  for (let c = 0; c < NL; c++) if (hmap[c] > Hmax) Hmax = hmap[c];
  const d3 = I.mode === '3d';
  let nz = 1,
    H = 0;
  if (d3) {
    H = Math.max(2.4 * Hmax, Hmax + 10 * dx, 10 * dx);
    nz = Math.min(Math.ceil(H / dx) + 1, maxNz);
    H = (nz - 1) * dx;
  }
  const solid = new Uint8Array(NL * nz);
  if (!d3) {
    for (let c = 0; c < NL; c++) if (hmap[c] > I.zs) solid[c] = 1;
  } else {
    // layer 0 is the ground; layer k covers heights ((k − 1)·dx, k·dx], sampled at its centre
    for (let c = 0; c < NL; c++) solid[c] = 1;
    for (let k = 1; k < nz - 1; k++) {
      const z = (k - 0.5) * dx,
        base = k * NL;
      for (let c = 0; c < NL; c++) if (hmap[c] > z) solid[base + c] = 1;
    }
  }
  return { nx, ny, nz, dx, x0, y0, L, H, N: NL * nz, NL, solid, hmap, Hmax, d3 };
}

/** Inflow profile in lattice units and the factor from lattice to m/s. */
export function windProfile(I: CfdInput, G: Grid): { prof: Float32Array; velScale: number } {
  const prof = new Float32Array(G.nz);
  if (!G.d3) {
    prof[0] = 0.08;
    return { prof, velScale: (I.ws * Math.pow(Math.max(I.zs, 0.5) / 10, I.alpha)) / 0.08 };
  }
  const p = (k: number) => Math.pow(Math.max((k - 0.5) * G.dx, 0.3 * G.dx) / 10, I.alpha),
    top = p(G.nz - 1);
  for (let k = 0; k < G.nz; k++) prof[k] = (0.1 * p(k)) / top;
  return { prof, velScale: (I.ws * top) / 0.1 };
}

/** 3D layer index of a height. */
export const layerOf = (G: Grid, z: number): number => clamp(1 + Math.floor(z / G.dx), 1, G.nz - 2);
