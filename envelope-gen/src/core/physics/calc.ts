// The composed physics model, in the same order the legacy extensions wrapped `calc`:
//   base → (glazing, daylight grid, typology) [v2] → (360°, structure, economics) [v3] → (DGP, comfort, UHI, wind) [v4].
import { dgpWienold } from './wienold';
import type { Ctx } from '../context';
import { sfFor } from '../climate/irradiance';
import { accCapex, hasComponents } from '../components';
import type { BlockFn, Build, Metrics } from '../types';
import { aggregate, applyGlazing, dgpOf, reecon, structOf } from './building';
import { comfortOf, uhiOf } from './comfort';
import { applyDaylightGrid, dgp2 } from './daylight';
import { calcBase } from './ottv';
import { applyTypology } from './typology';
import { windField } from './wind';
import { baseZoneReport } from '../variation/base';
import { acousticOf } from '../variation/acoustic';

/** v2 layer: base result + glazing + daylight grid + typology. */
function calcV2(ctx: Ctx, Bq: Build, sf0: number, lat: number, blkG: BlockFn | null | undefined): Metrics {
  const r = calcBase(ctx, Bq, sf0, lat, blkG);
  applyGlazing(ctx.S, r);
  applyDaylightGrid(ctx.S, r);
  return applyTypology(ctx, r, blkG, lat);
}

/** v3 layer: optional 360° envelope, structure and economics. */
function calcV3(ctx: Ctx, Bq: Build, sf0: number, lat: number, blkG: BlockFn | null | undefined): Metrics {
  const S = ctx.S;
  let r: Metrics,
    n = 1;
  if (S.env360) {
    n = 4;
    const az0 = S.az,
      res: [number, Metrics][] = [];
    try {
      for (let k = 0; k < 4; k++) {
        const az = (az0 + 90 * k) % 360;
        S.az = az;
        res.push([az, calcV2(ctx, Bq, k === 0 ? sf0 : sfFor(ctx, az, null, lat), lat, k === 0 ? blkG : null)]);
      }
    } finally {
      S.az = az0;
    }
    r = aggregate(res);
  } else r = calcV2(ctx, Bq, sf0, lat, blkG);
  const st = structOf(S, Bq, r, n);
  r.str = st;
  r.capex = { ...r.capex, frame: st.capex };
  if (hasComponents(S)) {
    const acc = accCapex(S) * n;
    if (acc > 0) r.capex = { ...r.capex, acc };
  }
  reecon(S, r, n);
  r.dgp = dgpOf(r, Bq);
  r.n = n;
  return r;
}

/**
 * Full physics for a build. Legacy `calc(B, sf, lat, blk)` after all wrappers.
 * Reads ctx.B through matShare exactly like the legacy global; callers set ctx.B = Bq first.
 */
export function calc(ctx: Ctx, Bq: Build, sf0: number, lat: number, blkG?: BlockFn | null): Metrics {
  const S = ctx.S;
  ctx.onCalc?.();
  const r = calcV3(ctx, Bq, sf0, lat, blkG);
  // v5: per-zone report for the perforated and kinetic types (the v2 typologies fill it in applyTypology)
  if (S.vx) baseZoneReport(ctx, Bq, r);
  try {
    r.dgp = dgp2(S, r, Bq);
    if (S.dgpMode === 'wienold') r.dgp = dgpWienold(ctx, r, Bq);
    r.comfort = comfortOf(S, r, false);
    r.comfortBare = comfortOf(S, r, true);
    r.uhi = uhiOf(S, r, Bq);
    const f = windField(ctx, r.Cp == null ? 0.5 : r.Cp, Bq && Bq.oavg != null ? Bq.oavg : 0.4);
    r.wpk = f.peak;
    r.wkpa = (0.5 * 1.2 * Math.pow(r.v || S.ws * 1.5, 2) * Math.abs(f.peak)) / 1000;
    if (S.vx) r.acoustic = acousticOf(S, r) ?? undefined;
  } catch (e) {
    console.warn('ext3 calc', e);
  }
  ctx.lastCalc = r;
  return r;
}
