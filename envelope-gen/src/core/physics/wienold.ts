// v3 §6.4 (prompt 1.5): optional "Simplified Wienold DGP". The default DGP (ported from the HTML) stays unchanged;
// this mode treats every open screen cell in the window band as a glare source seen from a seated eye 2 m inside.
//   DGP = 5.87e-5·Ev + 9.18e-2·log10(1 + Σ Ls²·ωs / (Ev^1.87·P²)) + 0.16
// Ev is the vertical illuminance at the eye: vertical irradiance on the facade (W/m²) converted to lux with luminous
// efficacies of 93 lm/W (direct) and 120 lm/W (diffuse), through the glass and the screen. A simplification, not
// ray-tracing.
import type { Ctx } from '../context';
import { clamp } from '../../lib/math';
import type { Build, Metrics } from '../types';

const R = Math.PI / 180,
  EFF_DIR = 93,
  EFF_DIF = 120;

/** Guth position index (as in evalglare), angles in degrees: tau from the vertical plane, sigma from the line of sight. */
export function guthP(tauDeg: number, sigmaDeg: number): number {
  const t = tauDeg,
    s = sigmaDeg;
  return Math.exp(
    (35.2 - 0.31889 * t - 1.22 * Math.exp((-2 * t) / 9)) * 1e-3 * s +
      (21 + 0.26667 * t - 0.002963 * t * t) * 1e-5 * s * s,
  );
}

export function dgpFormula(Ev: number, sources: { L: number; w: number; P: number }[]): number {
  const E = Math.max(Ev, 50),
    sum = sources.reduce((a, q) => a + (q.L * q.L * q.w) / Math.pow(q.P, 2), 0);
  return 5.87e-5 * E + 9.18e-2 * Math.log10(1 + sum / Math.pow(E, 1.87)) + 0.16;
}

/** DGP in % (same scale as Metrics.dgp), for the design sun. */
export function dgpWienold(ctx: Ctx, r: Metrics, B: Build | null): number {
  const S = ctx.S,
    sun = ctx.SUN,
    gV = r.gV || 0.7,
    // design-hour irradiance (clear sky unless a weather file is loaded)
    dni = S.epw ? Math.max(...S.epw.d.map((h) => h.dni)) * 0.85 : 750,
    dhi = S.epw ? 130 : 120,
    ghi = dni * Math.max(0, Math.sin(sun.al)) + dhi,
    inc = sun.al > 0 ? Math.max(0, Math.cos(sun.al) * Math.cos(sun.az - S.az * R)) : 0,
    oavg = B?.oavg ?? 0.4,
    unblocked = clamp(1 - r.block, 0, 1);
  const Idir = dni * inc * unblocked,
    Idif = dhi / 2 + (ghi * 0.2) / 2,
    // vertical illuminance at the facade, then through glass and screen to the eye (window fills ~ half the view)
    Evf = Idir * EFF_DIR + Idif * EFF_DIF,
    wwr = S.wwr / 100,
    Ev = Evf * gV * (0.35 * oavg + 0.15) * wwr * 1.6 + 300;
  // glare sources: open cells of the window band on the floor in front of the eye
  const d = 2,
    eyeZ = 1.2,
    nf = Math.max(1, Math.round(S.h / 3.2)),
    fh = S.h / nf,
    floor = Math.min(nf - 1, Math.floor(nf / 2)),
    z0 = floor * fh + (fh * (1 - wwr)) / 2,
    z1 = z0 + fh * wwr,
    Lsky = (Idif * EFF_DIF) / Math.PI,
    sources: { L: number; w: number; P: number }[] = [];
  for (const c of B?.cells ?? []) {
    if (c.out) continue;
    const top = S.h - (c.y - c.ch / 2),
      bot = S.h - (c.y + c.ch / 2),
      lo = Math.max(bot, z0),
      hi = Math.min(top, z1);
    if (hi <= lo) continue;
    const dx = c.x - S.w / 2,
      dz = (lo + hi) / 2 - floor * fh - eyeZ;
    if (Math.abs(dx) > 6) continue;
    const dist2 = d * d + dx * dx + dz * dz,
      cosT = d / Math.sqrt(dist2),
      A = c.cw * (hi - lo) * clamp(c.o, 0, 1),
      w = (A * cosT) / dist2,
      sigma = Math.acos(cosT) / R,
      tau = Math.abs(Math.atan2(dz, dx) / R),
      L = (Lsky + (Idir * EFF_DIR) / Math.PI) * gV * (c.o > 0.5 ? 1 : 0.6);
    if (w > 1e-5 && L > 500) sources.push({ L, w, P: guthP(clamp(tau, 0, 90), clamp(sigma, 0, 85)) });
  }
  return clamp(100 * dgpFormula(Ev, sources), 20, 90);
}
