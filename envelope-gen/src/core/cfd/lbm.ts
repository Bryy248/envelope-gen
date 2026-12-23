// Lattice Boltzmann preview solver (D2Q9 / D3Q19, BGK with Smagorinsky turbulence) plus a passive temperature
// scalar. Ported from AeroBIM (`aerobim.html`, class LBM) with types; the numerics are unchanged.
import type { Grid } from './domain';

const LAT2 = {
  Q: 9,
  cx: [0, 1, 0, -1, 0, 1, -1, -1, 1],
  cy: [0, 0, 1, 0, -1, 1, 1, -1, -1],
  cz: [0, 0, 0, 0, 0, 0, 0, 0, 0],
  w: [4 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 36, 1 / 36, 1 / 36, 1 / 36],
};
const LAT3 = {
  Q: 19,
  cx: [0, 1, -1, 0, 0, 0, 0, 1, -1, 1, -1, 1, -1, 1, -1, 0, 0, 0, 0],
  cy: [0, 0, 0, 1, -1, 0, 0, 1, -1, -1, 1, 0, 0, 0, 0, 1, -1, 1, -1],
  cz: [0, 0, 0, 0, 0, 1, -1, 0, 0, 0, 0, 1, -1, -1, 1, 1, -1, -1, 1],
  w: [
    1 / 3,
    1 / 18,
    1 / 18,
    1 / 18,
    1 / 18,
    1 / 18,
    1 / 18,
    1 / 36,
    1 / 36,
    1 / 36,
    1 / 36,
    1 / 36,
    1 / 36,
    1 / 36,
    1 / 36,
    1 / 36,
    1 / 36,
    1 / 36,
    1 / 36,
  ],
};

export class LBM {
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly N: number;
  readonly d3: boolean;
  readonly Q: number;
  readonly solid: Uint8Array;
  private cx: Float32Array;
  private cy: Float32Array;
  private cz: Float32Array;
  private w: Float32Array;
  private opp: Int32Array;
  private off: Int32Array;
  private f: Float32Array;
  private f2: Float32Array;
  ux: Float32Array;
  uy: Float32Array;
  uz: Float32Array;
  rho: Float32Array;
  /** time-averaged velocity and density (exponential moving average) */
  mx: Float32Array;
  my: Float32Array;
  mz: Float32Array;
  mr: Float32Array;
  /** temperature excess over ambient (K) */
  T: Float32Array;
  private T2: Float32Array;
  /** surface heat exchange coefficient and target temperature per cell (from heat.ts) */
  g: Float32Array;
  Tt: Float32Array;
  private fl: Float32Array;
  private fe: Float32Array;
  tau0 = 0.51;
  cs2 = 0.032;
  steps = 0;
  prof: Float32Array;
  private wdx = 1;
  private wdy = 0;
  private bi = new Int32Array(0);
  private bn = new Int32Array(0);
  private bk = new Int32Array(0);

  constructor(G: Grid) {
    const d3 = G.nz > 1,
      LT = d3 ? LAT3 : LAT2,
      N = G.N;
    this.nx = G.nx;
    this.ny = G.ny;
    this.nz = G.nz;
    this.N = N;
    this.d3 = d3;
    this.Q = LT.Q;
    this.solid = G.solid;
    this.cx = Float32Array.from(LT.cx);
    this.cy = Float32Array.from(LT.cy);
    this.cz = Float32Array.from(LT.cz);
    this.w = Float32Array.from(LT.w);
    this.opp = new Int32Array(LT.Q);
    this.off = new Int32Array(LT.Q);
    for (let q = 0; q < LT.Q; q++) {
      this.off[q] = LT.cx[q] + G.nx * (LT.cy[q] + G.ny * LT.cz[q]);
      for (let p = 0; p < LT.Q; p++)
        if (LT.cx[p] === -LT.cx[q] && LT.cy[p] === -LT.cy[q] && LT.cz[p] === -LT.cz[q]) this.opp[q] = p;
    }
    this.f = new Float32Array(LT.Q * N);
    this.f2 = new Float32Array(LT.Q * N);
    const a = () => new Float32Array(N);
    this.ux = a();
    this.uy = a();
    this.uz = a();
    this.rho = a();
    this.mx = a();
    this.my = a();
    this.mz = a();
    this.mr = a();
    this.T = a();
    this.T2 = a();
    this.g = a();
    this.Tt = a();
    this.fl = new Float32Array(LT.Q);
    this.fe = new Float32Array(LT.Q);
    this.prof = new Float32Array(G.nz);
  }

  /** Inflow direction (unit vector in the plan) and the vertical velocity profile in lattice units. */
  setWind(wdx: number, wdy: number, prof: Float32Array): void {
    this.wdx = wdx;
    this.wdy = wdy;
    this.prof.set(prof);
    const { nx, ny, nz, d3, solid } = this,
      bi: number[] = [],
      bn: number[] = [],
      bk: number[] = [];
    for (let k = d3 ? 1 : 0; k < nz; k++)
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) {
          const ox = i === 0 ? -1 : i === nx - 1 ? 1 : 0,
            oy = j === 0 ? -1 : j === ny - 1 ? 1 : 0,
            top = d3 && k === nz - 1;
          if (!ox && !oy && !top) continue;
          const c = i + nx * (j + ny * k);
          if (solid[c]) continue;
          let nb = -1;
          if (!top && (ox || oy)) {
            // outflow faces copy the inner neighbour; inflow faces impose the profile
            const dot = (wdx * ox + wdy * oy) / Math.hypot(ox, oy);
            if (dot > 0.3) {
              nb = c - ox - oy * nx;
              if (solid[nb]) nb = -1;
            }
          }
          bi.push(c);
          bn.push(nb);
          bk.push(k);
        }
    this.bi = Int32Array.from(bi);
    this.bn = Int32Array.from(bn);
    this.bk = Int32Array.from(bk);
  }

  private eqAt(arr: Float32Array, c: number, ux: number, uy: number, uz: number): void {
    const { Q, N, cx, cy, cz, w } = this,
      us = 1.5 * (ux * ux + uy * uy + uz * uz);
    for (let q = 0; q < Q; q++) {
      const cu = 3 * (cx[q] * ux + cy[q] * uy + cz[q] * uz);
      arr[q * N + c] = w[q] * (1 + cu + 0.5 * cu * cu - us);
    }
  }

  init(): void {
    const { nx, ny, nz, solid } = this;
    this.steps = 0;
    for (let k = 0; k < nz; k++) {
      const u = this.prof[k] * this.wdx,
        v = this.prof[k] * this.wdy;
      for (let c = k * nx * ny, e = c + nx * ny; c < e; c++) {
        const s = solid[c];
        this.eqAt(this.f, c, s ? 0 : u, s ? 0 : v, 0);
        this.ux[c] = this.mx[c] = s ? 0 : u;
        this.uy[c] = this.my[c] = s ? 0 : v;
        this.uz[c] = this.mz[c] = 0;
        this.rho[c] = this.mr[c] = 1;
        this.T[c] = 0;
      }
    }
    this.f2.set(this.f);
  }

  step(): void {
    const { nx, ny, nz, N, Q, cx, cy, cz, w, opp, off, solid, fl, fe, d3 } = this;
    const f = this.f,
      f2 = this.f2;
    const ux_ = this.ux,
      uy_ = this.uy,
      uz_ = this.uz,
      rho_ = this.rho,
      mx = this.mx,
      my = this.my,
      mz = this.mz,
      mr = this.mr;
    const tau0 = this.tau0,
      t2 = tau0 * tau0,
      kc = 18 * 1.41421356 * this.cs2,
      // AeroBIM uses a fixed 0.012 after warm-up; here the average becomes cumulative (window up to 4000 steps)
      // so that it settles despite vortex shedding in the wake, which the KPIs need.
      ema = this.steps < 300 ? 0.08 : Math.max(1 / (this.steps - 299), 1 / 4000);
    const k0 = d3 ? 1 : 0,
      k1 = d3 ? nz - 2 : 0;
    for (let k = k0; k <= k1; k++)
      for (let j = 1; j < ny - 1; j++) {
        let c = 1 + nx * (j + ny * k);
        for (let i = 1; i < nx - 1; i++, c++) {
          if (solid[c]) continue;
          let r = 0,
            ux = 0,
            uy = 0,
            uz = 0;
          for (let q = 0; q < Q; q++) {
            const s = c - off[q];
            // pull streaming with half-way bounce-back at solid cells
            const v = solid[s] ? f[opp[q] * N + c] : f[q * N + s];
            fl[q] = v;
            r += v;
            ux += cx[q] * v;
            uy += cy[q] * v;
            uz += cz[q] * v;
          }
          const ir = 1 / r;
          ux *= ir;
          uy *= ir;
          uz *= ir;
          const us = 1.5 * (ux * ux + uy * uy + uz * uz);
          let pxx = 0,
            pyy = 0,
            pzz = 0,
            pxy = 0,
            pxz = 0,
            pyz = 0;
          for (let q = 0; q < Q; q++) {
            const X = cx[q],
              Y = cy[q],
              Z = cz[q],
              cu = 3 * (X * ux + Y * uy + Z * uz),
              e = w[q] * r * (1 + cu + 0.5 * cu * cu - us),
              d = fl[q] - e;
            fe[q] = e;
            pxx += X * X * d;
            pyy += Y * Y * d;
            pzz += Z * Z * d;
            pxy += X * Y * d;
            pxz += X * Z * d;
            pyz += Y * Z * d;
          }
          // Smagorinsky: effective relaxation time from the non-equilibrium stress
          const qn = Math.sqrt(pxx * pxx + pyy * pyy + pzz * pzz + 2 * (pxy * pxy + pxz * pxz + pyz * pyz));
          const om = 1 / (0.5 * (tau0 + Math.sqrt(t2 + kc * qn * ir)));
          for (let q = 0; q < Q; q++) f2[q * N + c] = fl[q] - om * (fl[q] - fe[q]);
          ux_[c] = ux;
          uy_[c] = uy;
          uz_[c] = uz;
          rho_[c] = r;
          mx[c] += ema * (ux - mx[c]);
          my[c] += ema * (uy - my[c]);
          mz[c] += ema * (uz - mz[c]);
          mr[c] += ema * (r - mr[c]);
        }
      }
    const { bi, bn, bk, prof, wdx, wdy } = this;
    for (let b = 0; b < bi.length; b++) {
      const c = bi[b],
        n = bn[b];
      let u: number,
        v: number,
        z = 0;
      if (n >= 0) {
        u = ux_[n];
        v = uy_[n];
        z = uz_[n];
        const sp = Math.hypot(u, v, z);
        if (sp > 0.25) {
          const s = 0.25 / sp;
          u *= s;
          v *= s;
          z *= s;
        }
      } else {
        u = prof[bk[b]] * wdx;
        v = prof[bk[b]] * wdy;
      }
      this.eqAt(f2, c, u, v, z);
      ux_[c] = mx[c] = u;
      uy_[c] = my[c] = v;
      uz_[c] = mz[c] = z;
      rho_[c] = mr[c] = 1;
    }
    this.f = f2;
    this.f2 = f;
    this.steps++;
  }

  /** Advect and diffuse the temperature excess; surfaces relax nearby air towards their target temperature. */
  stepT(): void {
    const { nx, ny, nz, solid, d3 } = this,
      T = this.T,
      T2 = this.T2,
      ux = this.ux,
      uy = this.uy,
      uz = this.uz,
      g = this.g,
      Tt = this.Tt,
      D = 0.006,
      nxy = nx * ny;
    const k0 = d3 ? 1 : 0,
      k1 = d3 ? nz - 2 : 0;
    for (let k = k0; k <= k1; k++)
      for (let j = 1; j < ny - 1; j++) {
        let c = 1 + nx * (j + ny * k);
        for (let i = 1; i < nx - 1; i++, c++) {
          if (solid[c]) {
            T2[c] = 0;
            continue;
          }
          const t = T[c],
            u = ux[c],
            v = uy[c];
          const tw = solid[c - 1] ? t : T[c - 1],
            te = solid[c + 1] ? t : T[c + 1],
            ts = solid[c - nx] ? t : T[c - nx],
            tn = solid[c + nx] ? t : T[c + nx];
          let a = (u > 0 ? u * (t - tw) : u * (te - t)) + (v > 0 ? v * (t - ts) : v * (tn - t)),
            l = tw + te + ts + tn - 4 * t;
          if (d3) {
            const wv = uz[c],
              tb = solid[c - nxy] ? t : T[c - nxy],
              tt = solid[c + nxy] ? t : T[c + nxy];
            a += wv > 0 ? wv * (t - tb) : wv * (tt - t);
            l += tb + tt - 2 * t;
          }
          T2[c] = t - a + D * l + g[c] * (Tt[c] - t);
        }
      }
    const { bi, bn } = this;
    for (let b = 0; b < bi.length; b++) T2[bi[b]] = bn[b] >= 0 ? T2[bn[b]] : 0;
    this.T = T2;
    this.T2 = T;
  }

  /** True when the solution has blown up (NaN/Infinity). */
  bad(): boolean {
    const c = (this.nx >> 1) + this.nx * ((this.ny >> 1) + this.ny * (this.nz >> 1));
    let s = 0;
    for (let i = 0; i < this.N; i += 97) s += this.ux[i];
    return !Number.isFinite(s) || !Number.isFinite(this.rho[c]);
  }
}
