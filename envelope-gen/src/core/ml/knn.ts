// K-nearest climates over the 28 cities, each with a quick physics search. Legacy `cityFeat`, `curFeat`, `knnRun`.
import { ALL_CITIES } from '../data/cities';
import { clamp } from '../../lib/math';
import type { Ctx } from '../context';
import { autoWind, nearest } from '../climate/irradiance';
import { CITIES, MOTIF_KEYS, type MotifKey } from '../data/tables';
import { compScore, evalFull } from '../evaluate';
import { checkAbort, type JobOptions } from './doe';

export const cityFeat = (lat: number, ghi: number, ws: number): number[] => [Math.abs(lat) / 60, ghi / 2300, ws / 5];
export function curFeat(ctx: Ctx): number[] {
  const S = ctx.S,
    ci = nearest(S).i;
  return cityFeat(S.lat, S.epw ? S.epw.ghiA : ALL_CITIES[ci][3], S.ws);
}

export interface KnnRow {
  i: number;
  n: string;
  dist: number;
  sim: number;
  motif?: MotifKey;
  open?: number;
}
export interface KnnResult {
  rows: KnnRow[];
  nb: KnnRow[];
  sm: MotifKey;
  so: number;
  cf: number[];
}

export async function knnRun(ctx: Ctx, kWanted: number, o?: JobOptions): Promise<KnnResult> {
  const cf = curFeat(ctx),
    K = clamp(kWanted || 4, 3, 5),
    rows: KnnRow[] = CITIES.map((d, i) => {
      const f = cityFeat(d[1], d[3], autoWind(d[1]).ws),
        dist = Math.hypot(...f.map((v, j) => v - cf[j]));
      return { i, n: d[0], dist, sim: 0 };
    }).sort((a, b) => a.dist - b.dist),
    dmax = rows[rows.length - 1].dist || 1;
  rows.forEach((r) => (r.sim = 100 * (1 - r.dist / dmax)));
  const nb = rows.slice(0, K);
  o?.onProgress?.('Evaluating a quick motif/opening search at each neighbour climate with the physics model…', 0.05);
  await o?.tick?.();
  nb.forEach((r, idx) => {
    checkAbort(o);
    let bm: MotifKey = MOTIF_KEYS[0],
      bs = -1e9;
    MOTIF_KEYS.forEach((mo) => {
      const m = evalFull(ctx, { motif: mo, open: 40 }, r.i),
        s = compScore(m);
      if (s > bs) {
        bs = s;
        bm = mo;
      }
    });
    let bo = 40,
      bos = -1e9;
    [25, 35, 45, 55, 65].forEach((op) => {
      const s = compScore(evalFull(ctx, { motif: bm, open: op }, r.i));
      if (s > bos) {
        bos = s;
        bo = op;
      }
    });
    r.motif = bm;
    r.open = bo;
    o?.onProgress?.(`Neighbour ${idx + 1}/${K} searched`, (idx + 1) / K);
  });
  const wsum = nb.reduce((a, r) => a + r.sim, 0),
    mv: Record<string, number> = {};
  nb.forEach((r) => (mv[r.motif!] = (mv[r.motif!] || 0) + r.sim));
  const sm = Object.entries(mv).sort((a, b) => b[1] - a[1])[0][0] as MotifKey,
    so = Math.round(nb.reduce((a, r) => a + r.open! * r.sim, 0) / wsum / 5) * 5;
  return { rows, nb, sm, so, cf };
}
