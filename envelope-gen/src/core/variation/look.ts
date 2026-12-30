// #009: how the variation sliders show on the facade drawing. The 2D elevation and the 3D model both read these, so
// the two views always agree. Every function returns the legacy look when the design has no `S.vx`.
import { clamp, R } from '../../lib/math';
import { hash } from '../geometry/basics';
import { nFl } from '../physics/typology';
import type { DesignParams } from '../types';
import { vxOf, type VxNumKey } from './params';
import { paramAtS } from './typology';

/** Sliders that only weigh or price the result: they change the score, never the drawing. */
export const SCORE_ONLY: ReadonlySet<VxNumKey> = new Set<VxNumKey>([
  'sfT',
  'vDes',
  'noise',
  'dsfSeason',
  'bvTc',
  'bvMis',
  'orDof',
  'orSched',
  'waterP',
  'grMaintC',
  'etSched',
  'etBlow',
  'etRed',
  'etYears',
]);

/** Floor lines (index from the top, 1…nf−1) that carry a DSF fire-stop plate: one near every `dsfFire` metres. */
export function fireStopLines(S: DesignParams): number[] {
  const vx = vxOf(S);
  if (!vx || vx.dsfFire <= 0) return [];
  const nf = nFl(S),
    fh = S.h / nf,
    out = new Set<number>();
  for (let z = vx.dsfFire; z < S.h - fh / 2; z += vx.dsfFire) out.add(clamp(Math.round(z / fh), 1, nf - 1));
  return [...out].sort((a, b) => a - b);
}

/** DSF blind slat angle in radians (legacy look: the fixed half-open −0.5 rad tilt). */
export const slatTilt = (S: DesignParams): number => {
  const vx = vxOf(S);
  return vx ? vx.dsfSlat * R : -0.5;
};
/** How much of the view a blind slat covers, 0…1 (closed blinds read heavier in 2D). */
export const slatCover = (S: DesignParams): number => {
  const vx = vxOf(S);
  return vx ? Math.abs(Math.sin(vx.dsfSlat * R)) : 0.5;
};

/** Height share of a BIPV module left after the sawtooth row gap (1 = no gap). */
export const bvRowShare = (S: DesignParams): number => {
  const vx = vxOf(S);
  if (!vx || vx.bvRow <= 0) return 1;
  const gap = vx.bvRow / 100;
  return clamp(1 - (0.55 * gap) / (gap + 0.6), 0.45, 1);
};

/** BIPV module colour as rgb 0–255 for a module row (bicolour alternates). Null = legacy colour of the cell type. */
export function bvModuleRgb(S: DesignParams, row: number): [number, number, number] | null {
  const vx = vxOf(S);
  if (!vx || vx.bvLook === 'std') return null;
  if (vx.bvLook === 'black') return [17, 20, 26];
  return row % 2 ? [27, 42, 74] : [150, 92, 62];
}

/** Opacity of thin-film BIPV glass: lower visible transmittance looks darker. Legacy 0.55. */
export const bvThinOpacity = (S: DesignParams): number => {
  const vx = vxOf(S);
  return vx ? clamp(1 - (vx.bvVlt / 100) * 1.15, 0.45, 0.97) : 0.55;
};

/** Origami aperture shift as a share of the cell radius (x right, y down); [0, 0] = centred (legacy). */
export function origamiShift(S: DesignParams): [number, number] {
  const vx = vxOf(S);
  if (!vx) return [0, 0];
  // a side that blocks more closes its facets: the opening moves away from it
  return [((vx.orBalL - vx.orBalR) / 100) * 0.45, ((vx.orBalT - vx.orBalB) / 100) * 0.45];
}

/** Folds per origami module at a height from the top, capped by the zone maximum. */
export const origamiFolds = (S: DesignParams, yTop: number): number => {
  const vx = vxOf(S);
  if (!vx) return S.orFolds;
  return Math.max(3, Math.min(vx.orFmax, Math.round(paramAtS(S, 'orFolds', yTop))));
};

/** Does this origami module carry PV on its facets? */
export const origamiPv = (S: DesignParams, x: number, y: number): boolean => {
  const vx = vxOf(S);
  return !!vx && vx.orPv > 0 && hash(S.seed, Math.round(x * 10), Math.round(y * 10), 91) < vx.orPv / 100;
};

/** Green-wall module replaced by a climber strand (species mix). */
export const greenClimber = (S: DesignParams, i: number, j: number): boolean => {
  const vx = vxOf(S);
  return !!vx && vx.grMix > 0 && S.grSys !== 'trel' && hash(S.seed, i, j, 93) < vx.grMix / 100;
};

/** Leaf kept at a height: the zone's canopy cover against the densest zone (all leaves without variation). */
export function greenLeafKeep(S: DesignParams): (yTop: number, u: number) => boolean {
  const vx = vxOf(S);
  if (!vx || !vx.mass) return () => true;
  const nf = nFl(S),
    cov = Array.from({ length: nf }, (_v, f) => paramAtS(S, 'grCan', ((f + 0.5) * S.h) / nf)),
    mx = Math.max(...cov, 1e-6);
  return (y, u) => u < cov[clamp(Math.floor((y / S.h) * nf), 0, nf - 1)] / mx;
}
/** Leaf count driver: the densest zone's cover (the legacy S.grCan without variation). */
export const greenCanMax = (S: DesignParams): number => {
  const vx = vxOf(S);
  if (!vx || !vx.mass) return S.grCan;
  const nf = nFl(S);
  return Math.max(...Array.from({ length: nf }, (_v, f) => paramAtS(S, 'grCan', ((f + 0.5) * S.h) / nf)));
};

const DRY = ['#b59b3c', '#a8743a', '#c9a24a'];
/** Leaf colour: a share of deciduous leaves turns dry (null = the legacy green of the palette). */
export const greenLeafDry = (S: DesignParams, i: number): string | null => {
  const vx = vxOf(S);
  return vx && vx.grDecid > 0 && hash(S.seed, i, 11, 95) < (vx.grDecid / 100) * 0.6 ? DRY[i % 3] : null;
};

/** ETFE frit share 0…1 at a height from the top: zone fritting and the bottom ↔ top gradient. */
export const etfeFrit = (S: DesignParams, yTop: number): number => {
  const vx = vxOf(S);
  if (!vx) return S.etFrit / 100;
  const base = paramAtS(S, 'etFrit', yTop) / 100,
    t = 1 - 2 * clamp(yTop / Math.max(S.h, 1e-6), 0, 1); // +1 at the top, −1 at the base
  return clamp(base * (1 + (vx.etFritG / 100) * t), 0, 0.95);
};
