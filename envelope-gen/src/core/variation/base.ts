// v5 per-zone report for the two base facade types (perforated panel, kinetic louvers): open area and the governing
// safety factor of each zone, read from the built panel grid.
import type { Ctx } from '../context';
import type { Build, Metrics } from '../types';
import { bladeSf, plateSf, type Firm } from './firmitas';
import { vxOf } from './params';
import { roughness } from './smooth';
import type { FirmSummary, ZoneResult } from './typology';
import { zoneProfile } from './zones';
import { kinVx } from './kin';
import { kinGlobal } from '../geometry/facade';

/** Blade moves per year: adaptive louvers re-aim every occupied hour, flattening adds a few more. */
export const kinCycles = (ctx: Ctx): number => {
  const S = ctx.S,
    vx = vxOf(S),
    hrs = Math.max(1, S.occE - S.occS),
    kv = vx ? kinVx(ctx, kinGlobal) : null,
    // each flatten event is a move out and back
    flat = kv ? 2 * 365 * hrs * kv.pFlatMean * 0.3 : 0,
    season = vx && vx.knSeason > 0 && !S.kadapt ? 4 : 0;
  if (!S.kadapt && S.kmode !== 'cluster') return flat + season;
  return 365 * hrs * (S.kadapt ? 1 : 0.25) + flat + season;
};

/** Energy per actuator move (Wh) and standby per control group (W): assumptions, labelled estimate. */
export const ACTUATOR = { whPerMove: 0.5, standbyW: 1.5 } as const;

export function baseZoneReport(ctx: Ctx, B: Build, r: Metrics): void {
  const S = ctx.S,
    vx = vxOf(S);
  if (!vx || (S.ftype !== 'perf' && S.ftype !== 'kin')) return;
  const P = zoneProfile(ctx),
    n = P.zones.length,
    sum = new Array(n).fill(0),
    cnt = new Array(n).fill(0),
    span = new Array(n).fill(0);
  for (const c of B.cells) {
    if (c.out) continue;
    const k = Math.min(n - 1, Math.max(0, Math.floor((1 - c.y / Math.max(S.h, 1e-6)) * n)));
    sum[k] += c.o;
    cnt[k]++;
    span[k] = Math.max(span[k], Math.max(c.cw, c.ch));
  }
  const cyc = S.ftype === 'kin' ? kinCycles(ctx) : 0;
  const zones: ZoneResult[] = P.zones.map((z, k) => {
    const open = cnt[k] ? sum[k] / cnt[k] : B.oavg,
      f: Firm = S.ftype === 'kin' ? bladeSf(S, z, cyc) : plateSf(S, open, z.p, span[k] || S.mod);
    return {
      k,
      y0: z.y0,
      y1: z.y1,
      share: z.share,
      az: z.az,
      expo: z.expo,
      ctxShade: z.ctxShade,
      selfShade: z.selfShade,
      p: z.p,
      params: { open: open * 100 },
      shade: (1 - open) * 100,
      u: 0,
      pv: 0,
      sf: f.sf,
      sfWhat: f.what,
    };
  });
  let w = 0;
  zones.forEach((z, i) => {
    if (z.sf < zones[w].sf) w = i;
  });
  const firm: FirmSummary = {
    sf: zones[w].sf,
    target: vx.sfT,
    zone: w,
    what: zones[w].sfWhat,
    rough: roughness(zones.map((z) => z.params.open)),
  };
  r.zones = zones;
  r.firm = firm;
  const live = B.cells.filter((c) => !c.out).length;
  if (S.ftype === 'kin') {
    const kv = kinVx(ctx, kinGlobal),
      groups = S.kmode === 'cluster' ? live : Math.max(1, Math.round(vx.knZones)),
      kWh = (cyc * live * ACTUATOR.whPerMove + groups * ACTUATOR.standbyW * 8760) / 1000;
    r.vxRows = [
      ['Actuator moves per blade', cyc, 'per yr'],
      ['Actuator energy (estimate)', kWh, 'kWh/yr'],
      ['Actuator electricity cost', kWh * S.tar, '$/yr'],
      ['Independent control zones', S.kmode === 'cluster' ? live : groups, ''],
      ['Time with blades flattened by wind', (kv?.pFlatMean ?? 0) * 100, '%'],
    ];
  } else {
    r.vxRows = [
      ['Mean open area', B.oavg * 100, '%'],
      ['Largest open area allowed by the ligament', (1 - vx.pfLig / 100) ** 2 * 100, '%'],
      ['Pattern rows', B.r, ''],
    ];
  }
}
