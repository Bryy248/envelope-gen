// v5 type-specific variation physics (spec v5 phases 3–5). PRE hooks change a zone's parameters before the type's
// physics runs; HOOKS adjust the zone's result afterwards. Every adjustment is neutral at the slider defaults.
import { clamp, R } from '../../lib/math';
import { hvOf } from '../climate/irradiance';
import { sunSamples } from '../climate/sun';
import type { NewTypology } from '../data/tables';
import type { HookArgs, PreHook, TyRes, TypeHook } from './typology';
import type { VxParams } from './params';

/** Scale the result rows whose label matches. */
export const scaleRows = (d: TyRes, re: RegExp, f: number): void =>
  d.rows.forEach((r) => {
    if (re.test(r[0])) r[1] *= f;
  });
const addRow = (d: TyRes, label: string, v: number, unit: string) => d.rows.push([label, v, unit]);

/** Depth set for the side nearest to a compass azimuth (0 = use the cell depth). */
export const sideDepth = (vx: VxParams, az: number): number =>
  [vx.egN, vx.egE, vx.egS, vx.egW][Math.round((((az % 360) + 360) % 360) / 90) % 4];

// ------------------------------------------------------------------ BIPV
function bipv({ S, vx, z, P, d }: HookArgs) {
  const T = S.bvTilt;
  let f = 1;
  // explicit row self-shading replaces the built-in tilt loss (12 % at 60°)
  let rowLoss = 0;
  if (vx.bvRow > 0 && T > 0) {
    const Lm = 1.0,
      rise = Lm * Math.sin((T * Math.PI) / 180),
      gap = vx.bvRow / 100 / Math.max(rise, 1e-3);
    rowLoss = clamp(0.3 * (T / 60) * (1 - gap / 3), 0, 0.3);
    f *= (1 - rowLoss) / (1 - (0.12 * T) / 60);
  }
  // module temperature: facade modules run ~25 K over ambient; all-black ones ~5 K more
  const dT = vx.bvLook === 'black' ? 30 : 25,
    temp = (1 - (vx.bvTc / 100) * dT) / (1 - (0.4 / 100) * 25);
  f *= temp;
  if (vx.bvLook === 'black') f *= 0.98;
  if (vx.bvLook === 'bicolor') f *= 0.96;
  // mismatch: the slider plus strings that cross zones with different sun
  const spread = Math.abs(z.expo - P.eMean) / Math.max(P.eMean, 0.05),
    mis = ((1 - vx.bvMis / 100) / (1 - 0.02)) * (vx.mass > 0 ? 1 - 0.1 * clamp(spread, 0, 1) : 1);
  f *= mis;
  // thin-film transparency
  if (S.bvTech === 'thin' && vx.bvVlt !== 22) {
    const k = (1 - vx.bvVlt / 100) / (1 - 0.22);
    f *= k;
    d.s *= k;
    d.dS *= k;
    d.dA *= k;
  }
  d.pv *= f;
  scaleRows(d, /PV generation|Specific yield|PV income/, f);
  addRow(d, 'Row self-shading loss', rowLoss * 100, '%');
  addRow(d, 'Temperature derating', (1 - (vx.bvTc / 100) * dT) * 100, '% of rated');
  addRow(d, 'Mismatch loss (strings across zones)', (1 - mis) * 100, '%');
  addRow(d, 'Colour match with the facade', vx.bvLook === 'bicolor' ? 90 : vx.bvLook === 'black' ? 70 : 50, '/100');
}

// ------------------------------------------------------------------ egg-crate
const eggPre: PreHook = (S, vx, z, base) => {
  const od = sideDepth(vx, z.az);
  if (od > 0) S.egDepth = clamp((S.egDepth * od) / Math.max(base.egDepth, 1e-6), 10, 100);
};
function egg({ S, d, A }: HookArgs) {
  const heavy = clamp((S.egDepth / (S.mod * 100)) * 55 + S.egThk * 2.5, 0, 100);
  addRow(d, 'Visual heaviness (aesthetic penalty)', heavy, '/100');
  addRow(d, 'Bracket cost (estimate)', A * (12 + 0.08 * S.egDepth * S.egThk), '$');
  addRow(d, 'Energy saving vs bare glazing', d.s * 100, '% of solar gain');
}

// ------------------------------------------------------------------ double-skin facade
const rowOf = (d: TyRes, re: RegExp) => d.rows.find((r) => re.test(r[0]));
function dsf({ S, vx, d }: HookArgs) {
  const fvRow = rowOf(d, /Solar heat vented/),
    fv = fvRow ? fvRow[1] / 100 : 0,
    bl = S.dsfBlind / 100;
  let fv2 = fv;
  // fire-stops split a multi-storey cavity into shorter stacks (airflow ∝ √height)
  if (S.dsfVent === 'multi' && vx.dsfFire > 0) {
    const q = Math.sqrt(Math.min(1, vx.dsfFire / Math.max(3.2, S.h)));
    fv2 = 1 - Math.pow(1 - fv2, q);
    scaleRows(d, /DSF stack airflow/, q);
  }
  // closed buffer for part of the year: no venting, better insulation
  const share = vx.dsfSeason / 100;
  fv2 *= share;
  d.u += (1 - share) * 0.05;
  d.s += (fv2 - fv) * (0.34 + 0.12 * bl);
  // slat angle: 45° is the built-in blind; flatter slats block less sun and admit more daylight
  const g = (a: number) => 0.55 + 0.45 * Math.abs(Math.sin((a * Math.PI) / 180)),
    k = g(vx.dsfSlat) / g(45),
    sBl = 0.3 * bl * (0.6 + 0.4 * fv2);
  d.s += sBl * (k - 1);
  d.dS += -14 * bl * (k - 1);
  if (fvRow) fvRow[1] = fv2 * 100;
  const bay = S.bay || 1.5,
    fit = 100 * (1 - Math.abs(1.5 / bay - Math.round(1.5 / bay)) / 0.5);
  addRow(d, 'Vented share of the year', share * 100, '%');
  addRow(d, 'Fire-stop interval', S.dsfVent === 'multi' ? vx.dsfFire : 0, 'm');
  addRow(d, 'Glass module fit with the mullion grid', clamp(fit, 0, 100), '%');
  if (S.dsfVent === 'multi' && !vx.dsfFire) addRow(d, 'Warning: multi-storey cavity without fire-stops', 1, '');
}

// ------------------------------------------------------------------ green wall
const SYS = {
  sf: { mod: 1, trel: 0.78, hyd: 0.9 },
  cx: { mod: 420, trel: 140, hyd: 360 },
  kg: { mod: 95, trel: 25, hyd: 42 },
  ox: { mod: 6.5, trel: 2.2, hyd: 5 },
} as const;
function green({ S, vx, d, A }: HookArgs) {
  const m = vx.grMix / 100,
    sys = S.grSys,
    mix = (k: keyof typeof SYS) => 1 - m + (m * SYS[k].trel) / SYS[k][sys];
  if (m > 0 && sys !== 'trel') {
    d.s *= mix('sf');
    d.u *= mix('sf');
    d.capex *= mix('cx');
    d.kg *= mix('kg');
    d.opex *= mix('ox');
  }
  // deciduous plants drop leaves part of the year: less shade and evaporation on average
  const dc = vx.grDecid / 100;
  d.s *= 1 - 0.3 * dc;
  d.dS += 6 * dc;
  scaleRows(d, /Evapotranspiration|Seasonal solar shading/, 1 - 0.25 * dc);
  const et = rowOf(d, /Evapotranspiration rate/)?.[1] ?? 0,
    m3 = (et * A * 365) / 1000;
  // literature benchmark for wall-mounted greenery: €50–150 /m²·yr (fassadengruen.de); 0 keeps the model's estimate
  if (vx.grMaintC > 0) d.opex = A * vx.grMaintC;
  addRow(d, 'Irrigation water (from climate)', et, 'L/m²·day');
  addRow(d, 'Irrigation water per year', m3, 'm³/yr');
  addRow(d, 'Irrigation water cost', m3 * vx.waterP, '$/yr');
  addRow(d, 'Seasonal colour variety', clamp(30 + 50 * dc + 20 * m, 0, 100), '/100');
}

// ------------------------------------------------------------------ origami
/** Share of the facet bias: how much of the annual sun comes from above, the left and the right. */
function balance(S: { lat: number; az: number }, vx: VxParams): number {
  let up = 0,
    left = 0,
    right = 0;
  for (const s of sunSamples(S.lat, S.az)) {
    const dz = s.az - S.az * R,
      inc = Math.cos(s.al) * Math.cos(dz);
    if (inc <= 0) continue;
    up += inc * Math.sin(s.al);
    const h = inc * Math.abs(Math.sin(dz)) * Math.cos(s.al);
    if (Math.sin(dz) < 0) left += h;
    else right += h;
  }
  const down = 0.1 * (up + left + right),
    tot = up + left + right + down || 1;
  return (vx.orBalT * up + vx.orBalL * left + vx.orBalR * right + vx.orBalB * down) / (50 * tot);
}
function origami({ ctx, S, vx, d, A }: HookArgs) {
  const dof = vx.orDof / 100,
    sch = vx.orSched / 100,
    bal = balance(S, vx);
  // multi-DOF petals and a seasonal schedule block more sun for the same view
  const gain = (1 + 0.15 * dof) * (1 + 0.08 * sch) * (0.75 + 0.25 * bal);
  if (Math.abs(gain - 1) > 1e-12) d.s = clamp(d.s * gain, 0, 0.92);
  d.dS += 4 * sch + 3 * dof;
  d.capex += A * 60 * dof + (sch > 0 && !S.orAdapt ? A * 25 : 0);
  d.opex += A * 0.3 * dof;
  scaleRows(d, /View-out/, 1 - 0.1 * (bal - 1));
  const moving = S.orAdapt || dof > 0 || sch > 0,
    cyc = moving ? (S.orAdapt ? 730 : 4) * (1 + 2 * dof) : 0;
  // PV on the sun-facing facets
  if (vx.orPv > 0) {
    const eo = S.orOpen / 100,
      Apv = A * (vx.orPv / 100) * (1 - 0.6 * eo) * 0.5,
      G = hvOf(ctx, null, S.lat) * 1.1,
      E = Apv * G * 0.18 * 0.75;
    d.pv += E;
    d.capex += Apv * 250;
    addRow(d, 'PV on facets', E, 'kWh/yr');
  }
  addRow(d, 'Crease cycles per year', cyc, 'per yr');
  addRow(d, 'Facet blocking balance (1 = even)', bal, '×');
}

// ------------------------------------------------------------------ ETFE
const etPre: PreHook = (S, vx, z) => {
  if (vx.etFritG) S.etFrit = clamp(S.etFrit * (1 + (vx.etFritG / 100) * (z.t - 0.5)), 10, 80);
};
export const etSpanOf = (S: { mod: number }, vx: VxParams | null): number =>
  vx && vx.etSpan > 0 ? vx.etSpan : clamp(S.mod * 2.5, 1, 2.5);
function etfe({ S, vx, z, d, A }: HookArgs) {
  const n = S.etLay,
    fr = S.etFrit / 100,
    mid = S.etMid / 100,
    k = vx.etSched / 100,
    tau = (m: number) => Math.pow(0.93, n) * (1 - fr * (0.42 + 0.4 * m)),
    vis = (m: number) => Math.pow(0.93, n) * (1 - fr * (0.5 + 0.35 * m) * 0.8);
  // switchable middle layer: closed in sun hours, open otherwise (Flor 2021: savings come from the dynamic control)
  const tauE = (1 - k) * tau(mid) + k * (0.6 * tau(1) + 0.4 * tau(0)),
    visE = (1 - k) * vis(mid) + k * (0.5 * vis(1) + 0.5 * vis(0));
  if (k > 0) {
    d.s = clamp(1 - (0.87 * tauE) / 0.64, -0.1, 0.85);
    d.dS = clamp((visE - 0.64) * 60 + 8 * fr, -35, 10);
    d.dA = -(1 - visE) * 0.9;
    d.capex += A * 35 * k;
  }
  // UV ageing over the horizon (half-way average): frit fades, film yellows slightly
  if (vx.etYears > 0) {
    const y = vx.etYears / 2;
    d.s *= 1 - 0.006 * y;
    d.dS -= 0.15 * y;
  }
  // cushion span: smaller cushions on curved zones; frames cost more per m² as cushions shrink
  const L0 = clamp(S.mod * 2.5, 1, 2.5),
    L = etSpanOf(S, vx) * (1 - 0.5 * (vx.mass / 100) * z.curv);
  if (Math.abs(L - L0) > 1e-9) {
    d.capex += A * 30 * (2 / L - 2 / L0);
    const b = d.rows.find((r) => /Cushion bulge/.test(r[0]));
    if (b) b[1] = 100 * 0.15 * L * Math.sqrt(S.etPa / 300);
  }
  const p = z.p * 1000,
    deflate = Math.log(Math.max(1.0001, S.etPa / Math.max(1, 0.4 * p))) / 0.5,
    outage = 0.5 * 48 * Math.pow(0.05, vx.etRed);
  addRow(
    d,
    'View clarity (estimate)',
    clamp(100 * visE * (1 - 0.9 * fr) * (1 - 0.08 * (n - 2)) * (1 - 0.35 * k), 0, 100),
    '/100',
  );
  addRow(d, 'Acoustic insulation Rw (glass ≈ 30)', 8 + 2 * (n - 2), 'dB');
  addRow(d, 'Time to deflate below wind suction after a blower stop', deflate, 'h');
  addRow(d, 'Expected hours a year without inflation', outage, 'h/yr');
  addRow(d, 'Cushion span', L, 'm');
  // one air-handling unit per ~1000 m², < 60 W in normal operation (Architen data sheet); backups idle
  const units = Math.max(1, Math.ceil(A / 1000));
  addRow(d, 'Blower electricity (estimate)', (units * 60 * 8760) / 1000, 'kWh/yr');
}

export const HOOKS: Partial<Record<NewTypology, TypeHook>> = { bipv, eggcrate: egg, dsf, green, origami, etfe };
export const PRE: Partial<Record<NewTypology, PreHook>> = { eggcrate: eggPre, etfe: etPre };
