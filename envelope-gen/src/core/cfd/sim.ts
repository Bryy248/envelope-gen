// One CFD run: grid, solver, heat sources, field slices for display and the KPIs that feed the Performance page.
import { clamp } from '../../lib/math';
import { layerOf, voxelize, windProfile, type CfdInput, type Grid } from './domain';
import { computeHeat, groundExcess, litFrom, pedestrianUtci, personMrt } from './heat';
import { LBM } from './lbm';
import { utciBand } from './utci';

/** A 2D slice of the solution, row-major (a along the slice, b up the slice). Values in SI units. */
export interface CfdSlice {
  kind: 'plan' | 'section';
  w: number;
  h: number;
  /** in-plane velocity (m/s) */
  u: Float32Array;
  v: Float32Array;
  speed: Float32Array;
  /** air temperature (°C) */
  temp: Float32Array;
  /** pressure relative to ambient (Pa) */
  pres: Float32Array;
  /** UTCI (°C), plan only */
  utci: Float32Array | null;
  solid: Uint8Array;
  /** world placement: plan = cell (a, b) at x0 + (a + .5)·dx, y0 + (b + .5)·dx; section = along its axis at offset */
  x0: number;
  y0: number;
  dx: number;
  /** plan: height; section: axis ('x' = slice of constant plan y) and plan offset */
  z: number;
  axis: 'x' | 'y';
  offset: number;
}

export interface CfdKpi {
  steps: number;
  steady: boolean;
  /** stopped at the step limit: values are time averages over a still-unsteady wake */
  capped: boolean;
  residual: number;
  /** pedestrian-level wind around the building (m/s), and p95 over the free-stream speed at that height */
  pedMean: number;
  pedP95: number;
  pedRatio: number;
  /** mean pressure difference front − back of the facade (Pa) and the resulting wind load (kPa) */
  faceDp: number;
  load: number;
  /** air temperature rise near the ground (K) */
  airMean: number;
  airMax: number;
  utciMean: number;
  utciP95: number;
  utciBand: string;
  /** share of the area around the building at strong heat stress or worse (UTCI ≥ 32 °C) */
  hotShare: number;
  /** v3 §6.7: pressure coefficient on the facade face from the solver */
  cp?: FacadeCp;
}

/** settled: relative change of the averaged velocity per 100 steps below this, after MIN_STEPS */
/** Cp over the facade: row-major, row 0 at the ground, columns left → right along the facade (width x0…x1, height h). */
export interface FacadeCp {
  nx: number;
  nz: number;
  cp: number[];
  /** 3D: one row per solver layer; 2D: the pedestrian slice spread over the height with the inflow power law */
  d3: boolean;
}

/**
 * v4: the 3D velocity field for particles in the page, 8 bits per component. Cell (i, j, k) is at plan
 * x0 + (i + .5)·dx, y0 + (j + .5)·dx and height (k − .5)·dx (layer 0 is the ground); m/s = q · scale.
 */
export interface FlowVolume {
  nx: number;
  ny: number;
  nz: number;
  dx: number;
  x0: number;
  y0: number;
  /** building height (m), for spawning particles up to about 1.35 × it */
  hmax: number;
  /** interleaved u, v, w per cell */
  q: Int8Array;
  scale: number;
  solid: Uint8Array;
}

export const STEADY_RESIDUAL = 4e-3;
export const MIN_STEPS = 1500;
/** stop anyway after this many steps; the result is then the time average (the wake keeps shedding vortices) */
export const MAX_STEPS = 4000;

const q = (a: number[], p: number) => (a.length ? a[Math.min(a.length - 1, Math.floor(p * a.length))] : 0);

export class CfdSim {
  readonly G: Grid;
  readonly lbm: LBM;
  readonly velScale: number;
  residual = 0;
  private prevSample: Float32Array | null = null;
  private prevSteps = 0;
  /** plan cells around the building used for KPIs */
  private ring: Int32Array;
  /** per plan cell: person in sun at zs, ground in sun */
  private litP: Float32Array;
  private litG: Float32Array;

  constructor(readonly I: CfdInput) {
    const G = (this.G = voxelize(I));
    this.lbm = new LBM(G);
    const { prof, velScale } = windProfile(I, G);
    this.velScale = velScale;
    this.lbm.setWind(I.wdx, I.wdy, prof);
    this.lbm.init();
    computeHeat(G, this.lbm, I, velScale);
    const { nx, ny, dx, x0, y0 } = G,
      b = I.bld,
      reach = Math.max(10, 0.75 * Math.max(b.x1 - b.x0, b.yFront - b.yBack, b.h)),
      ring: number[] = [];
    this.litP = new Float32Array(nx * ny);
    this.litG = new Float32Array(nx * ny);
    const base = this.planBase();
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const c = i + nx * j,
          x = x0 + (i + 0.5) * dx,
          y = y0 + (j + 0.5) * dx;
        if (G.solid[base + c]) continue;
        this.litP[c] = litFrom(G, I, x, y, I.zs);
        this.litG[c] = litFrom(G, I, x, y, 0.05);
        const ddx = Math.max(b.x0 - x, 0, x - b.x1),
          ddy = Math.max(b.yBack - y, 0, y - b.yFront);
        if (Math.hypot(ddx, ddy) <= reach) ring.push(c);
      }
    this.ring = Int32Array.from(ring);
  }

  private planBase(): number {
    return this.G.d3 ? layerOf(this.G, this.I.zs) * this.G.NL : 0;
  }

  get steps(): number {
    return this.lbm.steps;
  }

  /** Advance n steps; restarts with more damping if the solution blows up. Returns false after a restart. */
  run(n: number): boolean {
    const s = this.lbm;
    for (let i = 0; i < n; i++) {
      s.step();
      s.stepT();
    }
    if (s.bad()) {
      s.tau0 = Math.min(0.6, s.tau0 + 0.03);
      s.cs2 *= 1.5;
      s.init();
      this.prevSample = null;
      return false;
    }
    return true;
  }

  /** Relative change of the averaged velocity per 100 steps since the last call (call about once a second). */
  updateResidual(): number {
    const { mx, my } = this.lbm,
      N = this.G.N,
      st = Math.max(1, Math.floor(N / 4000)),
      cur = new Float32Array(Math.ceil(N / st) * 2);
    let o = 0;
    for (let c = 0; c < N; c += st) {
      cur[o++] = mx[c];
      cur[o++] = my[c];
    }
    const p = this.prevSample,
      dn = this.lbm.steps - this.prevSteps;
    if (p && p.length === cur.length && dn > 0) {
      let a = 0,
        b = 0;
      for (let i = 0; i < cur.length; i++) {
        a += Math.abs(cur[i] - p[i]);
        b += Math.abs(cur[i]);
      }
      this.residual = b > 0 ? ((a / b) * 100) / dn : 0;
    }
    this.prevSample = cur;
    this.prevSteps = this.lbm.steps;
    return this.residual;
  }

  /** settled, or stopped at MAX_STEPS with a time-averaged result */
  get steady(): boolean {
    const n = this.lbm.steps;
    return n >= MAX_STEPS || (n >= MIN_STEPS && this.residual > 0 && this.residual < STEADY_RESIDUAL);
  }
  get capped(): boolean {
    return this.lbm.steps >= MAX_STEPS && !(this.residual > 0 && this.residual < STEADY_RESIDUAL);
  }

  /** Averaged fields once the average has settled (as in AeroBIM). */
  private F() {
    const s = this.lbm,
      a = s.steps > 150;
    return {
      ux: a ? s.mx : s.ux,
      uy: a ? s.my : s.uy,
      uz: a ? s.mz : s.uz,
      r: a ? s.mr : s.rho,
      T: s.T,
      psc: (1.2 * this.velScale * this.velScale) / 3,
    };
  }

  plan(withUtci: boolean): CfdSlice {
    const G = this.G,
      I = this.I,
      F = this.F(),
      vs = this.velScale,
      { nx, ny } = G,
      n = nx * ny,
      b0 = this.planBase();
    const sl = this.alloc('plan', nx, ny, withUtci);
    for (let c = 0; c < n; c++) {
      const k = b0 + c;
      sl.solid[c] = G.solid[k];
      if (G.solid[k]) continue;
      const u = F.ux[k] * vs,
        v = F.uy[k] * vs;
      sl.u[c] = u;
      sl.v[c] = v;
      sl.speed[c] = Math.hypot(F.ux[k], F.uy[k], F.uz[k]) * vs;
      sl.temp[c] = F.T[k] + I.ta;
      sl.pres[c] = (F.r[k] - 1) * F.psc;
      if (sl.utci) {
        const tg = I.ta + groundExcess(I, this.litG[c]);
        sl.utci[c] = pedestrianUtci(I, sl.temp[c], personMrt(I, sl.temp[c], this.litP[c], tg), sl.speed[c]);
      }
    }
    sl.x0 = G.x0;
    sl.y0 = G.y0;
    sl.dx = G.dx;
    sl.z = this.G.d3 ? (layerOf(G, I.zs) - 0.5) * G.dx : I.zs;
    return sl;
  }

  /**
   * v4 §1: 3D streamlines (3D volume mode only), seeded upstream across the domain at several heights up to about 1.5 ×
   * the building and integrated through the solved field (trilinear velocity, midpoint steps). Returns line segments in
   * plan coordinates (x, y, height) with the speed (m/s) at each vertex, or null in 2D mode.
   */
  streams3d(perRow = 16): { pos: Float32Array; spd: Float32Array } | null {
    const G = this.G,
      I = this.I;
    if (!G.d3) return null;
    const F = this.F(),
      vs = this.velScale,
      { nx, ny, nz, NL, dx } = G,
      L = nx * dx,
      cx = G.x0 + L / 2,
      cy = G.y0 + (ny * dx) / 2,
      Htop = Math.max(dx * 2, Math.min(G.H * 0.85, Math.max(I.bld.h * 1.5, I.zs * 3))),
      heights = [0.6, 0.3, 0.6, 0.9, 1.15, 1.4].map((f, i) =>
        i === 0 ? Math.min(f, Htop) : f * Math.min(I.bld.h, Htop),
      ),
      qx = -I.wdy,
      qy = I.wdx;
    const vel = (x: number, y: number, z: number, out: number[]): boolean => {
      const fx = (x - G.x0) / dx - 0.5,
        fy = (y - G.y0) / dx - 0.5,
        fz = z / dx + 0.5;
      const i = Math.floor(fx),
        j = Math.floor(fy),
        k = Math.floor(fz);
      if (i < 1 || j < 1 || k < 1 || i >= nx - 2 || j >= ny - 2 || k >= nz - 2) return false;
      const ax = fx - i,
        ay = fy - j,
        az = fz - k;
      let u = 0,
        v = 0,
        w = 0;
      for (let c = 0; c < 8; c++) {
        const di = c & 1,
          dj = (c >> 1) & 1,
          dk = c >> 2,
          q = i + di + nx * (j + dj) + NL * (k + dk);
        if (G.solid[q]) return false;
        const wt = (di ? ax : 1 - ax) * (dj ? ay : 1 - ay) * (dk ? az : 1 - az);
        u += F.ux[q] * wt;
        v += F.uy[q] * wt;
        w += F.uz[q] * wt;
      }
      out[0] = u;
      out[1] = v;
      out[2] = w;
      return true;
    };
    const pos: number[] = [],
      spd: number[] = [],
      a = [0, 0, 0],
      b = [0, 0, 0],
      st = dx * 0.7,
      // inside the boundary cells and above the ground layer
      half = L / 2 - 3 * dx,
      zMin = dx * 0.6;
    for (const z0 of heights)
      for (let r = 0; r < perRow; r++) {
        const t = ((r + 0.5) / perRow - 0.5) * L * 0.9;
        // start at the upstream edge of the domain
        let x = cx - I.wdx * half + qx * t,
          y = cy - I.wdy * half + qy * t,
          z = Math.max(z0, zMin);
        if (!vel(x, y, z, a)) continue;
        for (let s = 0; s < 700; s++) {
          const m = Math.hypot(a[0], a[1], a[2]);
          if (m * vs < 0.03) break;
          // midpoint step along the local direction
          const hx = x + (a[0] / m) * st * 0.5,
            hy = y + (a[1] / m) * st * 0.5,
            hz = z + (a[2] / m) * st * 0.5;
          if (!vel(hx, hy, hz, b)) break;
          const mb = Math.hypot(b[0], b[1], b[2]) || 1e-9,
            nx2 = x + (b[0] / mb) * st,
            ny2 = y + (b[1] / mb) * st,
            nz2 = Math.max(zMin, z + (b[2] / mb) * st);
          pos.push(x, y, z, nx2, ny2, nz2);
          spd.push(m * vs, mb * vs);
          x = nx2;
          y = ny2;
          z = nz2;
          if (!vel(x, y, z, a)) break;
        }
      }
    return { pos: Float32Array.from(pos), spd: Float32Array.from(spd) };
  }

  /** v4: the whole 3D velocity field, quantised to 8 bits (3D volume mode only). */
  volume(): FlowVolume | null {
    const G = this.G;
    if (!G.d3) return null;
    const F = this.F(),
      vs = this.velScale,
      N = G.N;
    let mx = 1e-6;
    for (let c = 0; c < N; c++)
      if (!G.solid[c]) mx = Math.max(mx, Math.abs(F.ux[c]), Math.abs(F.uy[c]), Math.abs(F.uz[c]));
    const scale = (mx * vs) / 127,
      k = 127 / mx,
      q = new Int8Array(N * 3);
    for (let c = 0; c < N; c++) {
      if (G.solid[c]) continue;
      q[c * 3] = Math.round(F.ux[c] * k);
      q[c * 3 + 1] = Math.round(F.uy[c] * k);
      q[c * 3 + 2] = Math.round(F.uz[c] * k);
    }
    return {
      nx: G.nx,
      ny: G.ny,
      nz: G.nz,
      dx: G.dx,
      x0: G.x0,
      y0: G.y0,
      hmax: G.Hmax,
      q,
      scale,
      solid: G.solid.slice(),
    };
  }

  /** Vertical slice (3D only): axis 'x' runs along the facade at plan y = offset; 'y' runs across it at x = offset. */
  section(axis: 'x' | 'y', offset: number): CfdSlice | null {
    const G = this.G;
    if (!G.d3) return null;
    const F = this.F(),
      vs = this.velScale,
      { nx, ny, nz, NL } = G,
      h = nz - 1;
    const w = axis === 'x' ? nx : ny,
      idx =
        axis === 'x'
          ? clamp(Math.floor((offset - G.y0) / G.dx), 1, ny - 2)
          : clamp(Math.floor((offset - G.x0) / G.dx), 1, nx - 2),
      b0 = axis === 'x' ? nx * idx + NL : idx + NL,
      sa = axis === 'x' ? 1 : nx,
      U = axis === 'x' ? F.ux : F.uy;
    const sl = this.alloc('section', w, h, false);
    for (let b = 0, o = 0; b < h; b++)
      for (let a = 0; a < w; a++, o++) {
        const c = b0 + a * sa + b * NL;
        sl.solid[o] = G.solid[c];
        if (G.solid[c]) continue;
        sl.u[o] = U[c] * vs;
        sl.v[o] = F.uz[c] * vs;
        sl.speed[o] = Math.hypot(F.ux[c], F.uy[c], F.uz[c]) * vs;
        sl.temp[o] = F.T[c] + this.I.ta;
        sl.pres[o] = (F.r[c] - 1) * F.psc;
      }
    sl.x0 = axis === 'x' ? G.x0 : G.y0;
    sl.y0 = 0;
    sl.dx = G.dx;
    sl.axis = axis;
    sl.offset = (axis === 'x' ? G.y0 : G.x0) + (idx + 0.5) * G.dx;
    return sl;
  }

  private alloc(kind: CfdSlice['kind'], w: number, h: number, withUtci: boolean): CfdSlice {
    const n = w * h,
      f = () => new Float32Array(n);
    return {
      kind,
      w,
      h,
      u: f(),
      v: f(),
      speed: f(),
      temp: f(),
      pres: f(),
      utci: withUtci ? f() : null,
      solid: new Uint8Array(n),
      x0: 0,
      y0: 0,
      dx: 0,
      z: 0,
      axis: 'x',
      offset: 0,
    };
  }

  kpi(): CfdKpi {
    const I = this.I,
      b = I.bld,
      P = this.plan(true),
      sp: number[] = [],
      air: number[] = [],
      uc: number[] = [];
    let hot = 0;
    for (const c of this.ring) {
      sp.push(P.speed[c]);
      air.push(P.temp[c] - I.ta);
      const u = P.utci![c];
      uc.push(u);
      if (u >= 32) hot++;
    }
    sp.sort((x, y) => x - y);
    air.sort((x, y) => x - y);
    uc.sort((x, y) => x - y);
    const mean = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
    const vRef = I.ws * Math.pow(Math.max(I.zs, 0.5) / 10, I.alpha);
    const dp = this.facePressure();
    // same porosity and massing factors as the quick model, so the two loads are comparable
    const load = (Math.abs(dp) / 1000) * (0.5 + 0.5 * (1 - b.oavg)) * (1 - b.windMit);
    const um = mean(uc);
    return {
      steps: this.lbm.steps,
      steady: this.steady,
      capped: this.capped,
      residual: this.residual,
      pedMean: mean(sp),
      pedP95: q(sp, 0.95),
      pedRatio: vRef > 0 ? q(sp, 0.95) / vRef : 0,
      faceDp: dp,
      load,
      airMean: mean(air),
      airMax: q(air, 0.99),
      utciMean: um,
      utciP95: q(uc, 0.95),
      utciBand: utciBand(um),
      hotShare: this.ring.length ? hot / this.ring.length : 0,
      cp: this.facadeCp(),
    };
  }

  /**
   * Pressure coefficient on the facade face: pressure of the first fluid cell in front of the facade, per column and
   * layer, over the dynamic pressure of the inflow at roof height (Cp = p / ½ρU_h²).
   */
  facadeCp(): FacadeCp | undefined {
    const G = this.G,
      I = this.I,
      b = I.bld,
      F = this.F(),
      { nx, ny, NL, dx } = G;
    const i0 = clamp(Math.ceil((b.x0 - G.x0) / dx - 0.5), 1, nx - 2),
      i1 = clamp(Math.floor((b.x1 - G.x0) / dx - 0.5), 1, nx - 2),
      jMid = clamp(Math.floor(((b.yFront + b.yBack) / 2 - G.y0) / dx), 1, ny - 2),
      Uh = I.ws * Math.pow(Math.max(b.h, 1) / 10, I.alpha),
      q = 0.5 * 1.2 * Uh * Uh;
    if (i1 < i0 || q <= 0) return undefined;
    const front = (k: number, i: number): number | null => {
      let j = jMid;
      while (j < ny - 1 && G.solid[k * NL + i + nx * j]) j++;
      return j < ny - 1 && j !== jMid ? (F.r[k * NL + i + nx * j] - 1) * F.psc : null;
    };
    const cols = i1 - i0 + 1,
      cp: number[] = [];
    if (G.d3) {
      const layers: number[] = [];
      for (let k = 1; k < G.nz - 1 && (k - 0.5) * dx < b.h; k++) layers.push(k);
      for (const k of layers)
        for (let i = i0; i <= i1; i++) {
          const p = front(k, i);
          cp.push(p == null ? 0 : p / q);
        }
      return { nx: cols, nz: layers.length, cp, d3: true };
    }
    // 2D: the slice at zs, scaled to each height band with the inflow power law (pressure ∝ U²)
    const nz = 8,
      row: number[] = [];
    for (let i = i0; i <= i1; i++) row.push(front(0, i) ?? 0);
    for (let r = 0; r < nz; r++) {
      const z = ((r + 0.5) / nz) * b.h,
        f = Math.pow(Math.max(z, 0.5) / Math.max(I.zs, 0.5), 2 * I.alpha);
      for (const p of row) cp.push((p * f) / q);
    }
    return { nx: cols, nz, cp, d3: false };
  }

  /**
   * Mean pressure in front of the facade minus behind the building (Pa), over the facade width.
   * 3D: all layers up to the roof. 2D: the slice at zs, scaled to mid-height with the inflow power law.
   */
  facePressure(): number {
    const G = this.G,
      I = this.I,
      b = I.bld,
      F = this.F(),
      { nx, ny, NL, dx } = G;
    const i0 = clamp(Math.ceil((b.x0 - G.x0) / dx - 0.5), 1, nx - 2),
      i1 = clamp(Math.floor((b.x1 - G.x0) / dx - 0.5), 1, nx - 2),
      jMid = clamp(Math.floor(((b.yFront + b.yBack) / 2 - G.y0) / dx), 1, ny - 2);
    const layers: number[] = [];
    if (G.d3) for (let k = 1; k < G.nz - 1 && (k - 0.5) * dx < b.h; k++) layers.push(k);
    else layers.push(0);
    let front = 0,
      nf = 0,
      back = 0,
      nb = 0;
    for (const k of layers)
      for (let i = i0; i <= i1; i++) {
        let j = jMid;
        while (j < ny - 1 && G.solid[k * NL + i + nx * j]) j++;
        if (j < ny - 1 && j !== jMid) {
          front += F.r[k * NL + i + nx * j] - 1;
          nf++;
        }
        j = jMid;
        while (j > 0 && G.solid[k * NL + i + nx * j]) j--;
        if (j > 0 && j !== jMid) {
          back += F.r[k * NL + i + nx * j] - 1;
          nb++;
        }
      }
    if (!nf || !nb) return 0;
    let dp = (front / nf - back / nb) * F.psc;
    if (!G.d3) dp *= Math.pow(Math.max(b.h / 2, 1) / Math.max(I.zs, 0.5), 2 * I.alpha);
    return dp;
  }
}
