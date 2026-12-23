// Sun-heated surfaces as heat sources for the temperature scalar (sol-air approach), ported from AeroBIM
// `computeHeat`, plus a simplified mean radiant temperature for a standing person and UTCI per plan cell.
import type { CfdInput, Grid } from './domain';
import type { LBM } from './lbm';
import { utci } from './utci';

const SIGMA = 5.67e-8;

/** Fill sim.g (exchange rate) and sim.Tt (target excess temperature) next to sunlit and shaded surfaces. */
export function computeHeat(G: Grid, sim: LBM, I: CfdInput, velScale: number): void {
  const { nx, ny, nz, dx, solid, hmap, NL } = G,
    g = sim.g,
    Tt = sim.Tt;
  g.fill(0);
  Tt.fill(0);
  const s = I.sun,
    up = s[2] > 0.02,
    ho = 5.7 + 3.8 * I.ws,
    vs = Math.max(velScale, 2),
    hk = ho / 1206 / vs,
    F = 0.6;
  const dTs = (a: number, cos: number, lit: number, sky: number) => (F * a * (I.dni * cos * lit + I.dhi * sky)) / ho;
  const sinA = Math.max(0, s[2]);
  if (!G.d3) {
    const gG = Math.min(0.2, (hk * dx) / 2.0),
      gR = Math.min(0.2, ((I.roofU / 1206 / vs) * dx) / 2.8);
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const c = i + nx * j;
        if (solid[c]) continue;
        const x = G.x0 + (i + 0.5) * dx,
          y = G.y0 + (j + 0.5) * dx;
        let gs: number, ts: number;
        if (hmap[c] > I.zs + 0.25) {
          const lit = litFrom(G, I, x, y, hmap[c] + 0.05);
          gs = gR;
          ts = gR * dTs(I.aRoof, sinA, lit, 1);
        } else {
          const lit = litFrom(G, I, x, y, 0.05);
          gs = gG;
          ts = gG * dTs(I.aGround, sinA, lit, 1);
          const lw = litFrom(G, I, x, y, I.zs),
            gw = Math.min(0.2, hk);
          if (solid[c - 1]) {
            gs += gw;
            ts += gw * dTs(I.aWall, Math.max(0, s[0]), lw, 0.5);
          }
          if (solid[c + 1]) {
            gs += gw;
            ts += gw * dTs(I.aWall, Math.max(0, -s[0]), lw, 0.5);
          }
          if (solid[c - nx]) {
            gs += gw;
            ts += gw * dTs(I.aWall, Math.max(0, s[1]), lw, 0.5);
          }
          if (solid[c + nx]) {
            gs += gw;
            ts += gw * dTs(I.aWall, Math.max(0, -s[1]), lw, 0.5);
          }
        }
        g[c] = Math.min(gs, 0.25);
        Tt[c] = gs > 0 ? ts / gs : 0;
      }
    return;
  }
  const gw = Math.min(0.2, hk);
  const litV = (i: number, j: number, k: number) => {
    if (!up) return 0;
    for (let t = 0.8; t < 400; t += 0.7) {
      const X = Math.floor(i + 0.5 + s[0] * t),
        Y = Math.floor(j + 0.5 + s[1] * t),
        Z = Math.floor(k + 0.5 + s[2] * t);
      if (X < 0 || Y < 0 || X >= nx || Y >= ny || Z >= nz) return 1;
      if (solid[X + nx * (Y + ny * Z)]) return 0;
    }
    return 1;
  };
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const c = i + nx * (j + ny * k);
        if (solid[c]) continue;
        const w = solid[c - 1],
          e = solid[c + 1],
          so = solid[c - nx],
          no = solid[c + nx],
          b = solid[c - NL],
          tp = solid[c + NL];
        if (!(w || e || so || no || b || tp)) continue;
        const lit = litV(i, j, k);
        let gs = 0,
          ts = 0;
        if (b) {
          gs += gw;
          ts += gw * dTs(k === 1 ? I.aGround : I.aRoof, sinA, lit, 1);
        }
        if (w) {
          gs += gw;
          ts += gw * dTs(I.aWall, Math.max(0, s[0]), lit, 0.5);
        }
        if (e) {
          gs += gw;
          ts += gw * dTs(I.aWall, Math.max(0, -s[0]), lit, 0.5);
        }
        if (so) {
          gs += gw;
          ts += gw * dTs(I.aWall, Math.max(0, s[1]), lit, 0.5);
        }
        if (no) {
          gs += gw;
          ts += gw * dTs(I.aWall, Math.max(0, -s[1]), lit, 0.5);
        }
        if (tp) {
          const gr = Math.min(0.2, I.roofU / 1206 / vs);
          gs += gr;
          ts += gr * dTs(I.aRoof, sinA, up ? 1 : 0, 1) * 0.8;
        }
        g[c] = Math.min(gs, 0.3);
        Tt[c] = gs > 0 ? ts / gs : 0;
      }
}

/** 1 when the point (plan x, y, height z) sees the sun past the height map, else 0. */
export function litFrom(G: Grid, I: CfdInput, x: number, y: number, z: number): number {
  const s = I.sun;
  if (s[2] <= 0.02) return 0;
  const { nx, ny, dx, hmap } = G,
    st = dx * 0.8;
  for (let t = st; t < 6000; t += st) {
    const X = x + s[0] * t,
      Y = y + s[1] * t,
      Z = z + s[2] * t;
    if (Z > G.Hmax) return 1;
    const i = Math.floor((X - G.x0) / dx),
      j = Math.floor((Y - G.y0) / dx);
    if (i < 0 || j < 0 || i >= nx || j >= ny) return 1;
    if (hmap[i + nx * j] > Z) return 0;
  }
  return 1;
}

/** Ground surface temperature excess (K) for a sunlit or shaded paved cell (steady sol-air, no conduction). */
export const groundExcess = (I: CfdInput, lit: number): number =>
  (0.6 * I.aGround * (I.dni * Math.max(0, I.sun[2]) * lit + I.dhi)) / (5.7 + 3.8 * I.ws);

/**
 * Mean radiant temperature (°C) of a standing person: absorbed short-wave (direct on the projected area,
 * half of the diffuse sky and of the ground reflection) plus long-wave from half air-temperature sky/walls and half ground.
 * Projected area factor after Underwood and Ward; a_k = 0.7, ε_p = 0.97.
 */
export function personMrt(I: CfdInput, ta: number, lit: number, tGround: number): number {
  const altDeg = (Math.asin(Math.max(-1, Math.min(1, I.sun[2]))) * 180) / Math.PI,
    fp = altDeg > 0 ? 0.308 * Math.cos((altDeg * (1 - (altDeg * altDeg) / 48402) * Math.PI) / 180) : 0,
    ghi = I.dni * Math.max(0, I.sun[2]) + I.dhi,
    rhoG = 1 - I.aGround,
    sw = 0.7 * (fp * I.dni * lit + 0.5 * I.dhi + 0.5 * rhoG * ghi),
    TaK = ta + 273.15,
    TgK = tGround + 273.15,
    lw = 0.5 * TaK ** 4 + 0.5 * TgK ** 4;
  return Math.pow(lw + sw / (0.97 * SIGMA), 0.25) - 273.15;
}

/** UTCI at pedestrian height from local air temperature, MRT and the local speed at zs (converted to 10 m). */
export const pedestrianUtci = (I: CfdInput, ta: number, mrt: number, vLocal: number): number =>
  utci(ta, mrt, vLocal * Math.pow(10 / Math.max(I.zs, 0.5), I.alpha), I.rh);
