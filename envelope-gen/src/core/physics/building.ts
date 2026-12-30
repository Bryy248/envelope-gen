// Glazing library, structure/dead load, 360° aggregation and economics (v3 extension).
import { clamp } from '../../lib/math';
import { GLAZING, type Glazing } from '../data/tables';
import { area } from '../geometry/basics';
import type { Build, DesignParams, Metrics, StructResult } from '../types';
import { nFl } from './typology';

/** Active glazing spec. Legacy `gl`. */
export const glazingOf = (S: DesignParams): Glazing => {
  const g = GLAZING[S.glz] || GLAZING.legacy;
  return S.glz === 'cus' ? { ...g, U: S.gU, S: S.gSHGC, V: S.gVLT } : g;
};

/** Replace the fixed glass constants with the chosen glazing. Legacy `window.GLZ`. */
export function applyGlazing(S: DesignParams, r: Metrics): void {
  const g = glazingOf(S),
    A = area(S),
    wwr = S.wwr / 100;
  r.gU = g.U;
  r.gS = g.S;
  r.gV = g.V;
  if (S.glz === 'legacy') return;
  const wc = (b: number) => 0.7 * 2.2 * (1 - wwr) * 15 * (1 - 0.4 * b),
    tr = r.shgc / (0.64 * 0.87),
    ottN = wc(r.block) + g.U * wwr * 5 + (g.S / 0.87) * tr * wwr * r.sf,
    baseN = wc(0) + g.U * wwr * 5 + (g.S / 0.87) * wwr * r.sf,
    rho = ottN / Math.max(1e-6, r.ottv),
    rb = baseN / Math.max(1e-6, r.base);
  r.ec *= rho;
  r.kW *= rho;
  r.ec0 *= rb;
  r.kW0 *= rb;
  r.ottv = ottN;
  r.base = baseN;
  r.red = ((baseN - ottN) / baseN) * 100;
  r.shgc = g.S * tr;
  const fa = S.w * S.fd * nFl(S),
    dv = (g.V - 0.7) * 45;
  r.sDA = clamp(r.sDA + dv, 0, 100);
  r.sDA0 = clamp(r.sDA0 + dv, 0, 100);
  r.ASE = Math.min(100, (r.ASE * g.V) / 0.7);
  r.ASE0 = Math.min(100, (r.ASE0 * g.V) / 0.7);
  r.L0 = fa * 25 * (1 - 0.005 * r.sDA0);
  r.L1 = fa * 25 * (1 - 0.005 * r.sDA);
  r.kWh = r.ec0 - r.ec;
  r.net = r.kWh + r.L0 - r.L1;
  const gc = A * wwr * g.c;
  r.cost += gc;
  r.capex = { ...r.capex, glz: gc };
}

const DENSITY: Record<string, number> = {
  alu: 2700,
  steel: 7850,
  terra: 1900,
  hdpe: 950,
  wood: 600,
  gfrc: 2100,
  bronze: 2700,
  // #010 market materials
  acp: 1380,
  fcb: 1400,
  hpl: 1350,
  wpc: 1200,
  stone: 2600,
  ceramic: 2300,
};

/** Sub-frame, anchors, expansion gaps and dead load. Legacy `structOf`. */
export function structOf(S: DesignParams, Bq: Build | null, r: Metrics | null, n: number): StructResult {
  const W = S.w,
    H = S.h,
    nf = nFl(S),
    fh = H / nf,
    A = area(S),
    bay = S.bay,
    nV = Math.ceil(W / bay) + 1,
    mull = nV * H,
    trans = 2 * nf * W,
    anch = nV * nf * 2,
    alb = S.alb / 100,
    dT = clamp(20 + 55 * (1 - alb), 20, 80),
    al = 23.6e-6,
    rho = DENSITY[S.mat] || 2700,
    g = glazingOf(S),
    wwr = S.wwr / 100,
    oa = Bq && Bq.oavg != null ? Bq.oavg : 0.4;
  const parts: Record<string, number> = {
    Glazing: g.m * wwr * A,
    'Screen / cladding': rho * (S.thick / 1000) * (1 - oa) * A * (S.motif === 'folded' ? 1.2 : 1),
    'Typology layer': r && r.fx ? r.fx.kg * A : 0,
    Fins: S.fin > 0 ? (((S.w / S.fin) * S.h * S.finD) / 100) * 0.006 * 2700 : 0,
    Overhangs: S.oh > 0 ? ((S.w * nf * S.oh) / 100) * 0.006 * 2700 : 0,
    'Planters (wet soil)': S.pl > 0 ? ((S.w * nf * S.pl) / 100) * 0.3 * 1400 : 0,
    'Sub-frame + anchors': mull * 7.5 + trans * 5.5 + anch * 2.8,
  };
  const KM = S.kMass || 1;
  let kg = 0;
  for (const k in parts) {
    parts[k] *= KM;
    kg += parts[k];
  }
  return {
    mull: mull * n,
    trans: trans * n,
    anch: anch * n,
    gapH: al * bay * dT * 1000,
    gapV: al * fh * dT * 1000,
    dT,
    kg: kg * n,
    kPa: (kg * 9.81) / 1000 / A,
    ton: (kg * n) / 1000,
    capex: (mull * 42 + trans * 34 + anch * 24) * n,
    opex: 0,
    parts,
  };
}

/** Zone floor area for n sides. Legacy `zoneArea`. */
export const zoneArea = (S: DesignParams, n: number): number => n * S.w * S.fd * nFl(S);

/** Recompute economics after capex changes. Legacy `reecon`. */
export function reecon(S: DesignParams, r: Metrics, n: number): void {
  const fa = zoneArea(S, n),
    pv = r.pv || 0;
  r.kWh = r.ec0 - r.ec;
  r.net = r.kWh + (r.L0 - r.L1) + pv;
  let cost = 0;
  for (const k in r.capex) cost += r.capex[k] as number;
  r.cost = cost;
  const an = r.net * S.tar - (r.fx ? r.fx.opex * n : 0),
    ds = S.disc / 100;
  r.pay = cost / Math.max(1, an);
  let npv = -cost;
  for (let y = 1; y <= S.life; y++) npv += an / Math.pow(1 + ds, y);
  r.npv = npv;
  let lo = -0.5,
    hi = 2;
  for (let it = 0; it < 40; it++) {
    const m = (lo + hi) / 2;
    let v = -cost;
    for (let y = 1; y <= S.life; y++) v += an / Math.pow(1 + m, y);
    if (v > 0) lo = m;
    else hi = m;
  }
  r.irr = lo * 100;
  r.co2 = (r.kWh + pv) * 0.8;
  r.eff = cost ? r.kWh / (cost / 1000) : 0;
  r.embC = cost * S.emb;
  r.eui = r.ec / fa;
  r.eui0 = r.ec0 / fa;
  r.euiNet = (r.ec + r.L1 - pv) / fa;
  r.fa = fa;
}

/** Combine four sides of the 360° envelope. Legacy `aggregate`. */
export function aggregate(res: [number, Metrics][]): Metrics {
  const r: Metrics = { ...res[0][1] },
    sum = (k: keyof Metrics) => res.reduce((a, x) => a + ((x[1][k] as number) || 0), 0),
    avg = (k: keyof Metrics) => sum(k) / res.length;
  (['kW', 'kW0', 'kWh', 'ec', 'ec0', 'L0', 'L1', 'net', 'co2', 'cost', 'embC', 'pv'] as const).forEach(
    (k) => ((r as unknown as Record<string, number>)[k] = sum(k)),
  );
  (['ottv', 'base', 'sDA', 'sDA0', 'ASE', 'ASE0', 'shgc', 'block'] as const).forEach((k) => (r[k] = avg(k)));
  r.red = ((r.base - r.ottv) / r.base) * 100;
  r.load = Math.max(...res.map((x) => x[1].load));
  r.capex = { screen: 0, fab: 0, act: 0, fin: 0, oh: 0, pl: 0 };
  const cap: Record<string, number> = {};
  Object.keys(res[0][1].capex).forEach((k) => (cap[k] = res.reduce((a, x) => a + (x[1].capex[k] || 0), 0)));
  r.capex = cap as Metrics['capex'];
  r.env360 = res.map(([az, x]) => ({
    az,
    ottv: x.ottv,
    ec: x.ec,
    L1: x.L1,
    sDA: x.sDA,
    ASE: x.ASE,
    net: x.net,
    load: x.load,
  }));
  return r;
}

/** Rough DGP proxy (overwritten by the v4 model). Legacy `dgpOf`. */
export const dgpOf = (r: Metrics, Bq: Build | null): number => {
  const o = Bq && Bq.oavg != null ? Bq.oavg : 0.4;
  return clamp(
    20 + 34 * Math.pow(clamp(r.ASE, 0, 100) / 100, 0.55) + 12 * 4 * o * (1 - o) + 10 * ((r.gV || 0.7) - 0.5),
    20,
    85,
  );
};
