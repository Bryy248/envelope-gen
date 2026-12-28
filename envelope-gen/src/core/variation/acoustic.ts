// v5 acoustic check (spec v5 decision 13): outdoor noise minus the facade's composite sound insulation, against an
// indoor target for the building use. Rw values are typical laboratory ratings (estimate): single glazing ≈ 30 dB,
// double ≈ 33, triple ≈ 35, solid wall ≈ 45; an ETFE cushion is acoustically light (≈ 8 dB for a two-layer cushion).
import type { DesignParams, Metrics } from '../types';
import { vxOf, type VxParams } from './params';

/** Indoor background targets, dB(A) (typical design values for each use). */
export const NOISE_TARGET: Record<VxParams['use'], number> = {
  office: 40,
  residential: 35,
  school: 35,
  retail: 45,
  hospital: 35,
};

const GLASS_RW: Record<string, number> = { legacy: 30, sc: 30, dc: 33, dt: 33, dle: 33, tle: 35, cus: 32 };

export interface AcousticResult {
  out: number;
  /** composite Rw of wall + window (or the typology's own rating) */
  rw: number;
  inside: number;
  target: number;
}

export function acousticOf(S: DesignParams, M: Metrics): AcousticResult | null {
  const vx = vxOf(S);
  if (!vx || vx.noise <= 0) return null;
  const typ = M.fx?.rows.find((r) => /Acoustic insulation Rw/.test(r[0]))?.[1],
    glass = typ ?? GLASS_RW[S.glz] ?? 30,
    w = Math.min(0.95, Math.max(0.05, S.wwr / 100)),
    rw = -10 * Math.log10(w * Math.pow(10, -glass / 10) + (1 - w) * Math.pow(10, -45 / 10));
  return { out: vx.noise, rw, inside: vx.noise - rw, target: NOISE_TARGET[vx.use] };
}
