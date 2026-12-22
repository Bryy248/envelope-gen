// 16 × 12 daylight sensor grid with inter-reflection and the DGP glare model (v4). Legacy `DAY2D`, `dgp2`.
import { clamp } from '../../lib/math';
import { MATERIALS } from '../data/tables';
import type { Build, DesignParams, Metrics } from '../types';

const NX = 16,
  NY = 12;
const sq = Math.sqrt;

export function applyDaylightGrid(S: DesignParams, r: Metrics): void {
  const W = S.w,
    fd = S.fd,
    wwr = S.wwr / 100,
    wh = wwr * 3.2,
    gs = (r.gV || 0.7) / 0.7,
    dft = r.dft,
    D0 = 28 * 0.7 * wwr * 0.8,
    d00 = Math.max(1e-6, r.df(0)),
    tv = d00 / Math.max(1e-6, D0);
  const Af = W * fd,
    Awall = 2 * (W + fd) * 3.2 - W * wh,
    Atot = 2 * Af + Awall + W * wh,
    Rav = (0.8 * Af + 0.2 * Af + 0.5 * Awall + 0.1 * W * wh) / Atot,
    Rfw = (0.2 * Af + (0.5 * Awall) / 2) / (Af + Awall / 2),
    Rcw = (0.8 * Af + (0.5 * Awall) / 2) / (Af + Awall / 2),
    ircBare = ((0.85 * W * wh) / (Atot * (1 - Rav))) * (35 * Rfw + 5 * Rcw),
    lat = (y: number) => 1 - 0.5 * Math.exp(-Math.min(y, W - y) / 1.2);
  const grid = (f0: number, ircv: number, gain: number) => {
      const out = new Float32Array(NX * NY);
      for (let j = 0; j < NY; j++) {
        const x = ((j + 0.5) / NY) * fd;
        for (let i = 0; i < NX; i++) {
          const y = ((i + 0.5) / NX) * W;
          out[j * NX + i] = (r.df(x) * f0 * lat(y) + ircv * (0.55 + (0.9 * x) / fd)) * gain;
        }
      }
      return out;
    },
    pct = (a: Float32Array) => {
      let n = 0;
      for (let q = 0; q < a.length; q++) if (a[q] >= dft) n++;
      return (n / a.length) * 100;
    },
    one = (f0: number) => {
      let n = 0;
      for (let q = 0; q < 40; q++) if (r.df(((q + 0.5) / 40) * fd) * f0 * gs >= dft) n++;
      return (n / 40) * 100;
    };
  const dfG = grid(1, ircBare * tv, gs),
    s2 = pct(dfG),
    s1 = one(1);
  if (r.hourly) r.sDA = clamp(s1 > 0 ? (r.sDA * s2) / s1 : s2, 0, 100);
  else r.sDA = s2;
  const f0 = D0 / d00,
    dfB = grid(f0, ircBare, gs);
  r.sDA0 = pct(dfB);
  const ase = r.ASE,
    lam = fd * 0.4,
    h0 = ase > 0.01 ? 250 * Math.exp(Math.min(40, (fd * ase) / 100 / lam)) : 0,
    aG = new Float32Array(NX * NY);
  let na = 0;
  for (let j = 0; j < NY; j++) {
    const x = ((j + 0.5) / NY) * fd;
    for (let i = 0; i < NX; i++) {
      const y = ((i + 0.5) / NX) * W,
        h = h0 * Math.exp(-x / lam) * (1 - 0.15 * Math.exp(-Math.min(y, W - y)));
      aG[j * NX + i] = h;
      if (h >= 250) na++;
    }
  }
  r.ASE = ase > 0.01 ? (na / (NX * NY)) * 100 : 0;
  r.day2d = { nx: NX, ny: NY, df: dfG, ase: aG, dft, irc: ircBare * tv * gs, sda1: s1, sda2: s2 };
}

/** Daylight glare probability from perforation-vs-panel luminance contrast. Legacy `dgp2`. */
export function dgp2(S: DesignParams, r: Metrics, Bq: Build | null): number {
  const Eh = S.epw ? S.epw.E50 : 20000,
    wh = (S.wwr / 100) * 3.2,
    gV = r.gV || 0.7,
    gs = gV / 0.7,
    oa = Bq && Bq.oavg != null ? Bq.oavg : 0.4,
    d = 2,
    sunf = clamp(r.ASE / 100, 0, 1),
    Ev = (Eh * ((r.df ? r.df(1.5) : 4) * gs + (r.day2d ? r.day2d.irc * 0.8 : 0))) / 100 + 6000 * sunf * (1 - r.block),
    a = S.w,
    b = wh,
    Om = 4 * Math.asin(clamp((a * b) / sq((a * a + 4 * d * d) * (b * b + 4 * d * d)), 0, 1)),
    Lo = (Eh / Math.PI) * 0.9 * gV + 25000 * sunf,
    Ls = (((Eh * 0.5 * MATERIALS[S.mat][1]) / Math.PI) * gV),
    term = (Lo * Lo * Om * oa + Ls * Ls * Om * (1 - oa)) / (Math.pow(Math.max(Ev, 50), 1.87) * 2.56);
  return clamp(100 * (5.87e-5 * Ev + 0.0918 * Math.log10(1 + term) + 0.16), 20, 90);
}
