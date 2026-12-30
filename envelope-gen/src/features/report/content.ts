// Report content: everything a client needs to check the result — the design, verdicts against targets, every metric
// with its unit and basis, the site CFD preview, and (optionally) the Ground truth breakdown with its model checks.
import { ALL_CITIES } from '../../core/data/cities';
import { zoneTypeName } from '../../core/components';
import { nearest } from '../../core/climate/irradiance';
import { utciBand } from '../../core/cfd/utci';
import {
  FACADE_TYPE_NAMES,
  MATERIAL_INFO,
  materialPriceText,
  MATERIALS,
  MOTIFS,
  ORIENTATIONS,
} from '../../core/data/tables';
import { glazingOf } from '../../core/physics/building';
import { ASSUMPTIONS } from '../../core/physics/ottv';
import { GROUPS, groundTruth } from '../../core/trace';
import type { Metrics } from '../../core/types';
import { drawElevation } from '../../render/elevation2d';
import { withPalette } from '../../render/theme';
import { presetFx } from '../../render/photoreal';
import { useRender } from '../../state/render';
import { Viewport3D, webglAvailable } from '../../render/viewport3d';
import { validKpi } from '../../state/cfd';
import { engine } from '../../state/engine';
import { useResult, useUi } from '../../state/stores';
import { siteName } from '../../state/site';
import { savingsInputs } from '../../state/savings';
import { savingsOf } from './savings';
import { complianceReport, type BuildingCode } from '../../core/quality/compliance';
import { conditionOf, MODEL_NOTES, uncertaintyOf, VALIDATION } from '../../core/quality/validation';
import { PANEL_SIZES } from '../../core/catalog';
import { thumbUrl as thumbUrlFor } from '../../render/thumb';
import { KIND_LABEL, type FacadeComponent } from '../../core/components';
import { C, LEVEL_TEXT, type Block, type Cell, type Level } from './layout';

export interface ReportOptions {
  groundTruth: boolean;
  /** add the savings comparison and the facade components (full report) */
  full?: boolean;
  /** only the savings comparison (Savings page export) */
  savingsOnly?: boolean;
}

const f = (v: number | undefined, d = 1) =>
  v == null || !Number.isFinite(v)
    ? '—'
    : v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const lvl = (v: number, pass: number, check: number, lowGood: boolean): Level =>
  lowGood ? (v <= pass ? 'pass' : v <= check ? 'check' : 'fail') : v >= pass ? 'pass' : v >= check ? 'check' : 'fail';
const st = (l: Level): Cell => ({ s: LEVEL_TEXT[l], level: l });

// ------------------------------------------------------------------ images and charts (white paper, 2× resolution)
function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const cv = document.createElement('canvas');
  cv.width = w * 2;
  cv.height = h * 2;
  const g = cv.getContext('2d')!;
  g.scale(2, 2);
  g.fillStyle = '#fff';
  g.fillRect(0, 0, w, h);
  g.font = '11px ReportInter';
  return [cv, g];
}

function elevationImage(): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  withPalette('light', () =>
    drawElevation(cv, engine, { width: 900, kind: 'plain', selection: new Set(), selRect: null }),
  );
  return cv;
}

function snapshot3d(): string | null {
  if (!webglAvailable()) return null;
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-10000px;top:0;width:900px;height:560px';
  document.body.appendChild(host);
  const v = new Viewport3D(host);
  try {
    // #007: the client report shows the High preset (no motion blur on a still), in the user's environment mood
    v.setRender({ env: useRender.getState().env, fx: { ...presetFx('high'), motion: false } });
    v.update(engine, 'plain');
    v.preset('oblique', engine.S);
    return v.snapshot();
  } catch {
    return null;
  } finally {
    v.dispose();
    host.remove();
  }
}

/** Horizontal bars with an optional limit line. */
function barChart(
  rows: [string, number, string][],
  fmt: (v: number) => string,
  limit?: { v: number; label: string },
  w = 640,
): HTMLCanvasElement {
  const rh = 30,
    h = rows.length * rh + 40,
    [cv, g] = canvas(w, h),
    L = 150,
    R = 70,
    mx = Math.max(...rows.map((r) => r[1]), limit?.v ?? 0) * 1.1 || 1,
    x = (v: number) => L + (v / mx) * (w - L - R);
  rows.forEach(([label, v, col], i) => {
    const y = 14 + i * rh;
    g.fillStyle = C.ink;
    g.textAlign = 'right';
    g.fillText(label, L - 8, y + 15);
    g.fillStyle = col;
    g.fillRect(L, y + 4, Math.max(1, x(v) - L), rh - 12);
    g.fillStyle = C.ink;
    g.textAlign = 'left';
    g.fillText(fmt(v), x(v) + 6, y + 15);
  });
  if (limit) {
    g.strokeStyle = C.red;
    g.setLineDash([4, 3]);
    g.beginPath();
    g.moveTo(x(limit.v), 8);
    g.lineTo(x(limit.v), h - 22);
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = C.red;
    g.textAlign = 'center';
    g.fillText(limit.label, x(limit.v), h - 8);
  }
  return cv;
}

function lineChart(
  series: { name: string; v: number[]; col: string }[],
  labels: string[],
  unit: string,
  limit?: number,
  w = 640,
  h = 220,
): HTMLCanvasElement {
  const [cv, g] = canvas(w, h),
    L = 50,
    R = 16,
    T = 16,
    B = 40,
    all = series.flatMap((s) => s.v).concat(limit ?? []),
    lo = Math.min(0, ...all),
    hi = Math.max(...all) * 1.1 || 1,
    n = Math.max(...series.map((s) => s.v.length)),
    x = (i: number) => L + (n > 1 ? (i / (n - 1)) * (w - L - R) : (w - L - R) / 2),
    y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (h - T - B);
  g.strokeStyle = C.line;
  g.fillStyle = C.mut;
  g.textAlign = 'right';
  for (let k = 0; k <= 4; k++) {
    const v = lo + ((hi - lo) * k) / 4;
    g.beginPath();
    g.moveTo(L, y(v));
    g.lineTo(w - R, y(v));
    g.stroke();
    g.fillText(f(v, v < 10 ? 1 : 0), L - 6, y(v) + 4);
  }
  g.textAlign = 'center';
  labels.forEach((l, i) => (n <= 14 || i % Math.ceil(n / 12) === 0) && g.fillText(l, x(i), h - B + 16));
  if (limit != null) {
    g.strokeStyle = C.red;
    g.setLineDash([4, 3]);
    g.beginPath();
    g.moveTo(L, y(limit));
    g.lineTo(w - R, y(limit));
    g.stroke();
    g.setLineDash([]);
  }
  series.forEach((s) => {
    g.strokeStyle = s.col;
    g.lineWidth = 2;
    g.beginPath();
    s.v.forEach((v, i) => (i ? g.lineTo(x(i), y(v)) : g.moveTo(x(i), y(v))));
    g.stroke();
    s.v.forEach((v, i) => {
      g.fillStyle = s.col;
      g.beginPath();
      g.arc(x(i), y(v), 2.5, 0, 7);
      g.fill();
    });
  });
  g.textAlign = 'left';
  let lx = L;
  series.forEach((s) => {
    g.fillStyle = s.col;
    g.fillRect(lx, h - 12, 10, 3);
    g.fillStyle = C.ink;
    g.fillText(s.name, lx + 14, h - 8);
    lx += g.measureText(s.name).width + 34;
  });
  g.fillStyle = C.mut;
  g.textAlign = 'right';
  g.fillText(unit, w - R, h - 8);
  return cv;
}

const ratio = (cv: HTMLCanvasElement) => cv.height / cv.width;

// ------------------------------------------------------------------ the report
export async function buildReport(o: ReportOptions): Promise<{ blocks: Block[]; title: string }> {
  const S = engine.S,
    M = engine.M as Metrics,
    B = engine.B!,
    ui = useUi.getState(),
    hist = useResult.getState().hist,
    cfd = validKpi(),
    city = siteName(),
    station = S.epw ? S.epw.name : ALL_CITIES[nearest(S).i][0],
    g = glazingOf(S),
    now = new Date(),
    title = o.savingsOnly ? 'Energy and cost savings report' : o.full ? 'Facade report' : 'Facade performance report';
  const tariff = ui.currency === 'IDR' ? ui.idrTariff : S.tar;
  // energy at the user's tariff (Rp or US$); capital costs are in the model's US$
  const energy = (kwh: number) =>
    (ui.currency === 'IDR' ? 'Rp ' : 'US$') + Math.round(kwh * tariff).toLocaleString('en-US');
  const usd = (v: number) => (v < 0 ? '−US$' : 'US$') + Math.round(Math.abs(v)).toLocaleString('en-US');
  const ftype = M.composite
    ? M.composite.parts
        .map((p) => `${zoneTypeName(p.type, FACADE_TYPE_NAMES)} ${(p.share * 100).toFixed(0)} %`)
        .join(' + ')
    : FACADE_TYPE_NAMES[S.ftype];
  const blocks: Block[] = [];
  blocks.push({
    t: 'title',
    title,
    sub: `${ftype} facade, ${S.w.toFixed(1)} × ${S.h.toFixed(1)} m, facing ${ORIENTATIONS[S.az] ?? S.az + '°'}, ${city}. Computed with Envelope Gen on ${now.toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short' })}.`,
    meta: [
      ['Location', `${city} (${S.lat.toFixed(2)}°, ${S.lon.toFixed(2)}°)`],
      ['Climate data', S.epw ? `EPW weather file: ${S.epw.name}` : `Built-in climate, nearest station ${station}`],
      ['Facade type', ftype],
      ['Screen', `${MATERIALS[S.mat][0]} · ${MOTIFS[S.motif]?.[0] ?? S.motif} · ${(B.oavg * 100).toFixed(0)} % open`],
      // #010: the material's market price with its source, fire class and life
      [
        'Material',
        `${MATERIALS[S.mat][0]} · ${materialPriceText(S.mat)} (${MATERIAL_INFO[S.mat].src}) · fire class ${MATERIAL_INFO[S.mat].fire} · ${MATERIAL_INFO[S.mat].life} yr life`,
      ],
      ['Glazing', `${g.n} · WWR ${S.wwr} %`],
      ['Model', M.hourly ? 'Hourly simulation (8,760 h)' : 'Instant OTTV model (SNI 6389)'],
    ],
  });

  if (o.savingsOnly) {
    blocks.push(...savingsBlocks());
    blocks.push(...methodBlocks());
    return { blocks, title };
  }

  // --- verdicts
  const ov = lvl(M.ottv, 35, 45, true),
    sv = lvl(M.sDA, 55, 40, false),
    av = lvl(M.ASE, 10, 20, true),
    gv = lvl(M.dgp ?? 0, 35, 45, true),
    cv = M.comfort ? lvl(M.comfort.ppd, 10, 20, true) : 'info',
    load = cfd ? cfd.load : M.load,
    wv = lvl(load, 1, 2, true),
    pv: Level = !Number.isFinite(M.pay) ? 'fail' : lvl(M.pay, 10, 20, true);
  const verdicts: [string, string, string, Level, string][] = [
    [
      'Cooling: OTTV',
      `${f(M.ottv)} W/m²`,
      '≤ 35 W/m² (SNI 6389:2020)',
      ov,
      `bare glazing ${f(M.base)} W/m², ${f(M.red, 0)} % lower`,
    ],
    [
      'Daylight: sDA',
      `${f(M.sDA, 0)} %`,
      '≥ 55 % (LEED v4)',
      sv,
      'share of floor with ≥ 300 lx for half the occupied hours',
    ],
    [
      'Direct sun: ASE',
      `${f(M.ASE, 0)} %`,
      '≤ 10 % (LEED v4)',
      av,
      'share of floor with > 1000 lx direct sun for > 250 h',
    ],
    [
      'Glare: DGP',
      `${f(M.dgp ?? 0, 0)} %`,
      '< 35 % imperceptible',
      gv,
      'daylight glare probability at the design hour',
    ],
    [
      'Thermal comfort: PPD',
      M.comfort ? `${f(M.comfort.ppd, 0)} %` : '—',
      '≤ 10 % (ISO 7730 cat. B)',
      cv,
      'people dissatisfied near the window',
    ],
    [
      'Wind load on the screen',
      `${f(load, 3)} kPa`,
      '≤ 1 kPa',
      wv,
      cfd ? 'from the CFD preview solver' : 'quick model (run the CFD preview for site figures)',
    ],
    [
      'Payback',
      Number.isFinite(M.pay) ? `${f(M.pay)} yr` : 'none',
      '≤ 10 yr',
      pv,
      'capital cost over annual energy savings',
    ],
  ];
  const passed = verdicts.filter((v) => v[3] === 'pass').length;
  blocks.push({ t: 'h1', s: 'Summary' });
  blocks.push({
    t: 'p',
    s: `${passed} of ${verdicts.length} indicators meet their target. The facade cuts the overall thermal transfer value from ${f(M.base)} to ${f(M.ottv)} W/m² (${f(M.red, 0)} % lower than bare glazing) and saves ${f(M.kWh, 0)} kWh of cooling electricity a year (${energy(M.kWh)}), about ${f(M.co2 / 1000, 1)} t CO₂.`,
  });
  blocks.push({
    t: 'table',
    cols: [
      { label: 'Indicator', w: 26 },
      { label: 'Result', w: 14, align: 'right' },
      { label: 'Target', w: 22 },
      { label: 'Status', w: 10 },
      { label: 'Basis', w: 34 },
    ],
    rows: verdicts.map(([a, b, c, l, d]) => [{ s: a, weight: 600 }, b, c, st(l), d]),
  });
  // --- pictures
  const elev = elevationImage(),
    shot = snapshot3d();
  blocks.push({
    t: 'images',
    items: [
      { src: elev, ratio: ratio(elev), caption: 'Facade elevation' },
      ...(shot ? [{ src: shot, ratio: 560 / 900, caption: '3D view (oblique)' }] : []),
    ],
  });
  const oc = barChart(
    [
      ['Bare glazing', M.base, '#9aa3ad'],
      ['This design', M.ottv, ov === 'pass' ? C.green : ov === 'check' ? C.amber : C.red],
    ],
    (v) => `${f(v)} W/m²`,
    { v: 35, label: 'SNI limit 35' },
  );
  blocks.push({
    t: 'image',
    src: oc,
    ratio: ratio(oc),
    caption: 'Overall thermal transfer value against the SNI 6389 limit',
  });
  if (hist.length >= 2) {
    const tc = lineChart(
      [{ name: 'OTTV', v: hist, col: C.accent }],
      hist.map((_v, i) => String(i + 1)),
      'W/m² per change',
      35,
      640,
      180,
    );
    blocks.push({
      t: 'image',
      src: tc,
      ratio: ratio(tc),
      caption: `OTTV over the last ${hist.length} design changes (dashed: SNI limit)`,
    });
  }

  // --- detailed metrics
  blocks.push({ t: 'h1', s: 'Detailed results' });
  const kv = (rows: [string, string, string?][]): Block => ({
    t: 'table',
    cols: [
      { label: 'Metric', w: 46 },
      { label: 'Value', w: 22, align: 'right' },
      { label: 'Note', w: 32 },
    ],
    rows: rows.map(([a, b, c]) => [a, { s: b, weight: 600 }, c ?? '']),
  });
  blocks.push({ t: 'h2', s: 'Solar control and cooling' });
  blocks.push(
    kv([
      ['OTTV, this design', `${f(M.ottv, 2)} W/m²`, 'SNI 6389:2020, wall + glass conduction + solar'],
      ['OTTV, bare glazing', `${f(M.base, 2)} W/m²`, 'same facade without screen'],
      ['Reduction', `${f(M.red, 1)} %`],
      ['Total shading block', `${f(M.block * 100, 1)} %`, 'share of solar radiation stopped by screen and add-ons'],
      ['Solar factor at the facade', `${f(M.sf, 1)} W/m²`, 'orientation, latitude and context shading'],
      ['Shading coefficient (SHGC)', f(M.shgc, 3)],
      ['Peak cooling load', `${f(M.kW, 1)} kW`, `bare glazing ${f(M.kW0, 1)} kW`],
      ['Cooling electricity', `${f(M.ec, 0)} kWh/yr`, `bare glazing ${f(M.ec0, 0)} kWh/yr`],
      ['Cooling electricity saved', `${f(M.kWh, 0)} kWh/yr`, energy(M.kWh) + ' per year'],
      ['Energy use intensity', `${f(M.eui, 1)} kWh/m²·yr`, `bare glazing ${f(M.eui0, 1)}`],
      ['CO₂ avoided', `${f(M.co2, 0)} kg/yr`, `${ASSUMPTIONS.co2PerKwh} kg CO₂/kWh grid factor`],
      ...(M.accBlock
        ? ([['Shading from facade components', `${f(M.accBlock * 100, 1)} %`, 'fins, louvers, frames']] as [
            string,
            string,
            string,
          ][])
        : []),
    ]),
  );
  blocks.push({ t: 'h2', s: 'Daylight, glare and comfort' });
  blocks.push(
    kv([
      ['Spatial daylight autonomy sDA', `${f(M.sDA, 0)} %`, `bare glazing ${f(M.sDA0, 0)} %`],
      ['Annual sunlight exposure ASE', `${f(M.ASE, 0)} %`, `bare glazing ${f(M.ASE0, 0)} %`],
      ['Daylight glare probability DGP', `${f(M.dgp ?? 0, 0)} %`],
      ['Lighting electricity', `${f(M.L1, 0)} kWh/yr`, `bare glazing ${f(M.L0, 0)} kWh/yr`],
      ...(M.comfort
        ? ([
            ['Operative temperature near the window', `${f(M.comfort.top, 1)} °C`],
            ['Mean radiant temperature', `${f(M.comfort.mrt, 1)} °C`],
            ['Inner glass surface', `${f(M.comfort.tg, 1)} °C`],
            [
              'PMV / PPD',
              `${f(M.comfort.pmv, 2)} / ${f(M.comfort.ppd, 0)} %`,
              M.comfortBare ? `bare glazing PPD ${f(M.comfortBare.ppd, 0)} %` : '',
            ],
          ] as [string, string, string?][])
        : []),
    ]),
  );
  blocks.push({ t: 'h2', s: 'Wind, heat island and site' });
  blocks.push(
    kv([
      ['Wind load on the screen (quick model)', `${f(M.load, 3)} kPa`, `pressure coefficient Cp ${f(M.Cp, 2)}`],
      ['Wind speed at mid-height', `${f(M.v, 1)} m/s`],
      ...(M.wkpa != null
        ? ([['Peak local pressure / suction', `${f(M.wkpa * 1000, 1)} Pa`, `peak Cp ${f(M.wpk ?? 0, 2)}`]] as [
            string,
            string,
            string?,
          ][])
        : []),
      ...(M.uhi
        ? ([
            ['Reflected solar to the street', `${f(M.uhi.q, 1)} W/m²`],
            ['Local air warming (quick model)', `${f(M.uhi.dTa, 2)} °C`],
          ] as [string, string, string?][])
        : []),
    ]),
  );
  if (cfd) {
    blocks.push({ t: 'h2', s: 'Site wind and heat · CFD preview (lattice Boltzmann)' });
    blocks.push(
      kv([
        ['Pedestrian wind, mean / fastest 5 %', `${f(cfd.pedMean, 1)} / ${f(cfd.pedP95, 1)} m/s`],
        ['Corner speed-up', `${f(cfd.pedRatio * 100, 0)} %`, 'of the free stream at that height'],
        ['Facade pressure difference', `${f(cfd.faceDp, 1)} Pa`],
        ['Wind load on the screen (CFD)', `${f(cfd.load, 3)} kPa`],
        ['Near-ground air warming', `+${f(cfd.airMean, 1)} K`, `up to +${f(cfd.airMax, 1)} K`],
        ['UTCI around the building', `${f(cfd.utciMean, 1)} °C`, utciBand(cfd.utciMean)],
        ['Area at strong heat stress or worse', `${f(cfd.hotShare * 100, 0)} %`],
        [
          'Solver',
          `${cfd.steps.toLocaleString('en-US')} iterations`,
          cfd.capped ? 'time-averaged (the wake keeps shedding)' : 'settled',
        ],
      ]),
    );
  }
  blocks.push({ t: 'h2', s: 'Cost and economics (US$)' });
  const capexRows = Object.entries(M.capex)
    .filter(([, v]) => (v ?? 0) > 0.5)
    .map(
      ([k, v]) =>
        [
          {
            screen: 'Screen panels',
            fab: 'Fabrication',
            act: 'Actuators',
            fin: 'Fins',
            oh: 'Overhangs',
            pl: 'Planters',
            fx: 'Typology system',
            glz: 'Glazing upgrade',
            frame: 'Sub-frame and anchors',
            acc: 'Facade components',
          }[k] ?? k,
          v as number,
        ] as const,
    );
  blocks.push(
    kv([
      ...capexRows.map(([k, v]) => [k, usd(v)] as [string, string]),
      ['Capital cost, total', usd(M.cost), 'embodied carbon ' + f(M.embC / 1000, 1) + ' t CO₂e'],
      [
        'Annual energy savings',
        energy(M.net),
        `cooling + lighting, ${ui.currency === 'IDR' ? 'Rp ' + tariff.toLocaleString('en-US') : 'US$' + tariff}/kWh`,
      ],
      ['Simple payback', Number.isFinite(M.pay) ? `${f(M.pay, 1)} yr` : 'none'],
      ['Net present value', usd(M.npv), `${S.life} yr at ${S.disc} % discount rate`],
      ['Internal rate of return', `${f(M.irr, 1)} %`],
    ]),
  );
  if (capexRows.length > 1) {
    const cc = barChart(
      capexRows.map(([k, v]) => [k, v, C.accent]),
      usd,
    );
    blocks.push({ t: 'image', src: cc, ratio: ratio(cc), caption: 'Capital cost by item' });
  }
  if (M.str) {
    blocks.push({ t: 'h2', s: 'Structure' });
    blocks.push(
      kv([
        ['Screen weight', `${f(M.str.kg, 0)} kg`, `${f(M.str.ton, 2)} t`],
        ['Mullions / transoms / anchors', `${M.str.mull} / ${M.str.trans} / ${M.str.anch}`],
        ['Design wind pressure', `${f(M.str.kPa, 2)} kPa`],
        ['Thermal movement gap', `${f(M.str.gapH, 1)} / ${f(M.str.gapV, 1)} mm`, `ΔT ${f(M.str.dT, 0)} K`],
      ]),
    );
  }
  if (M.fx && M.fx.rows.length) {
    blocks.push({ t: 'h2', s: `${M.fx.name} specifics` });
    blocks.push(kv(M.fx.rows.map(([l, v, u]) => [l, `${f(v, Math.abs(v) < 10 ? 2 : 0)} ${u}`])));
  }

  if (o.full) {
    blocks.push(...componentBlocks());
    blocks.push(...savingsBlocks());
  }

  // --- ground truth
  if (o.groundTruth) {
    const gt = groundTruth(engine);
    blocks.push({ t: 'break' });
    blocks.push({ t: 'h1', s: 'Ground truth: how the numbers are calculated' });
    blocks.push({
      t: 'p',
      s: `Every result above comes from the physics model below. Each step lists its formula as the software computes it and the same formula with this design's values. The breakdown is computed separately from the model and then compared with it: ${gt.final.filter((x) => x.match).length} of ${gt.final.length} results match bit for bit, and ${gt.steps.filter((s) => s.check).length} of ${gt.steps.length} steps reproduce from their rounded inputs.`,
    });
    blocks.push({ t: 'h2', s: 'Calculation order' });
    blocks.push({
      t: 'table',
      cols: [
        { label: 'Stage', w: 24 },
        { label: 'Function', w: 24 },
        { label: 'What it changes for this design', w: 52 },
      ],
      rows: gt.stages.map((s) => [
        s.stage,
        s.fn,
        s.fn === 'calcBase'
          ? `sets ${s.changed.length} values (see the steps below)`
          : s.changed.length
            ? s.changed
                .slice(0, 6)
                .map((c) => `${c.key} ${Number.isNaN(c.before) ? 'new' : f(c.before, 2)} → ${f(c.after, 2)}`)
                .join('; ') + (s.changed.length > 6 ? `; and ${s.changed.length - 6} more` : '')
            : 'no change',
      ]),
    });
    for (const grp of GROUPS) {
      const steps = gt.steps.filter((s) => s.group === grp);
      if (!steps.length) continue;
      blocks.push({ t: 'h2', s: grp });
      blocks.push({
        t: 'table',
        size: 7.5,
        cols: [
          { label: 'Step', w: 22 },
          { label: 'Formula, and with this design’s values', w: 56 },
          { label: 'Result', w: 15, align: 'right' },
          { label: 'Check', w: 7 },
        ],
        rows: steps.map((s) => [
          { s: `${s.label} (${s.sym})`, weight: 600 },
          `${s.formula}\n= ${s.subst}`,
          `${f(s.value, Math.abs(s.value) < 10 ? 4 : 2)} ${s.unit}`,
          s.check ? { s: 'OK', level: 'pass' } : { s: 'Check', level: 'check' },
        ]),
      });
    }
    blocks.push({ t: 'h2', s: 'Breakdown compared with the model' });
    blocks.push({
      t: 'table',
      cols: [
        { label: 'Result', w: 30 },
        { label: 'Breakdown', w: 25, align: 'right' },
        { label: 'Model', w: 25, align: 'right' },
        { label: 'Match', w: 20 },
      ],
      rows: gt.final.map((x) => [
        x.key,
        String(x.trace),
        String(x.model),
        x.match ? { s: 'exact', level: 'pass' } : { s: 'differs', level: 'fail' },
      ]),
    });
    if (gt.hourly) {
      const h = gt.hourly,
        mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      blocks.push({ t: 'h2', s: 'Hourly simulation by month' });
      const mc = lineChart(
        [
          { name: 'This design', v: h.months.map((m) => m.ec), col: C.accent },
          { name: 'Bare glazing', v: h.months.map((m) => m.ec0), col: '#9aa3ad' },
        ],
        mon,
        'kWh cooling',
      );
      blocks.push({
        t: 'image',
        src: mc,
        ratio: ratio(mc),
        caption: 'Monthly cooling electricity from the hourly simulation',
      });
      blocks.push({
        t: 'table',
        cols: [
          { label: 'Month', w: 16 },
          { label: 'Occupied h', w: 18, align: 'right' },
          { label: 'Cooling kWh', w: 22, align: 'right' },
          { label: 'Bare glazing kWh', w: 24, align: 'right' },
          { label: 'Peak kW', w: 20, align: 'right' },
        ],
        rows: h.months.map((m) => [mon[m.m - 1], String(m.occH), f(m.ec, 0), f(m.ec0, 0), f(m.peak, 1)]),
      });
    }
  }

  blocks.push(...methodBlocks());
  return { blocks, title };
}

function methodBlocks(): Block[] {
  const S = engine.S,
    M = engine.M as Metrics,
    ui = useUi.getState(),
    tariff = ui.currency === 'IDR' ? ui.idrTariff : S.tar,
    out: Block[] = [];
  out.push({ t: 'h1', s: 'Method and assumptions' });
  out.push({
    t: 'table',
    cols: [
      { label: 'Item', w: 30 },
      { label: 'Basis used in this report', w: 70 },
    ],
    rows: (
      [
        [
          'Cooling model',
          (M.hourly ? 'Hourly heat balance, 8,760 h. ' : 'OTTV, SNI 6389:2020. ') +
            'Uw 2.2, Uf 5.8 W/m²K, ΔT 15 / 5 K, SC₀ 0.64',
        ],
        ['Chiller efficiency', `COP ${ASSUMPTIONS.COP}`],
        ['Electricity tariff', ui.currency === 'IDR' ? `Rp ${tariff.toLocaleString('en-US')}/kWh` : `US$${tariff}/kWh`],
        ['Grid emission factor', `${ASSUMPTIONS.co2PerKwh} kg CO₂/kWh`],
        [
          'Daylight thresholds',
          '300 lx for half of the occupied hours (sDA); 1000 lx direct sun for more than 250 h (ASE)',
        ],
        ['Comfort', `Fanger PMV/PPD, ${S.clo} clo, ${S.met} met, ${S.rh} % relative humidity`],
        ['Room depth / setpoint', `${S.fd} m / ${S.tset} °C`],
        ['Economics', `${S.life} years, ${S.disc} % discount rate; capital costs in US$`],
      ] as [string, string][]
    ).map(([a, b]) => [{ s: a, weight: 600 }, b] as Cell[]),
  });
  out.push({
    t: 'p',
    size: 8,
    color: C.mut,
    s: 'These are design-stage estimates from simplified physics. They are suitable for comparing options and demonstrating compliance trends; final compliance should be confirmed with a detailed simulation of the whole building.',
  });
  out.push(...validationBlocks());
  return out;
}

/** Model notes and validation status (v3 §6.1): honest about what has and has not been checked. */
function validationBlocks(): Block[] {
  const S = engine.S,
    cond = conditionOf(S);
  return [
    { t: 'h2', s: 'Model notes and validation' },
    {
      t: 'table',
      size: 8,
      cols: [
        { label: 'Topic', w: 22 },
        { label: 'Assumption', w: 78 },
      ],
      rows: MODEL_NOTES.map(([a, b]) => [{ s: a, weight: 600 }, b] as Cell[]),
    },
    {
      t: 'table',
      size: 8,
      cols: [
        { label: 'Metric', w: 14 },
        { label: 'Reference tool', w: 30 },
        { label: 'Error range', w: 20 },
        { label: 'Note', w: 36 },
      ],
      rows: VALIDATION.map((v) => {
        const u = uncertaintyOf(v.metric, S).pct;
        return [
          { s: v.label, weight: 600 },
          v.reference,
          u == null ? { s: 'not yet validated', level: 'check' } : `± ${u} %`,
          v.note,
        ] as Cell[];
      }),
    },
    { t: 'p', size: 8, color: C.mut, s: `Model condition for this design: ${cond.text}` },
  ];
}

/** Building code compliance sheet (v3 §6.3). */
export function buildComplianceReport(code?: BuildingCode): { blocks: Block[]; title: string } {
  const S = engine.S,
    M = engine.M as Metrics,
    rep = complianceReport(S, M, code),
    title = 'Building code compliance (screening)';
  return {
    title,
    blocks: [
      {
        t: 'title',
        title,
        sub: `${rep.code} for ${siteName()}, facade facing ${ORIENTATIONS[S.az] ?? S.az + '°'}. ${rep.scope}`,
        meta: [
          ['Code', rep.edition],
          ['Result', rep.pass ? 'PASS for the items assessed' : 'FAIL'],
          ['Location', `${S.lat.toFixed(2)}°, ${S.lon.toFixed(2)}°`],
        ],
      },
      {
        t: 'table',
        cols: [
          { label: 'Requirement', w: 24 },
          { label: 'Value', w: 14, align: 'right' },
          { label: 'Limit', w: 14 },
          { label: 'Result', w: 14 },
          { label: 'Note', w: 34 },
        ],
        rows: rep.items.map(
          (i) =>
            [
              { s: i.metric, weight: 600 },
              i.value == null ? '—' : `${f(i.value)} ${i.unit}`,
              i.limit,
              i.pass == null
                ? { s: 'not assessed', level: 'check' }
                : { s: i.pass ? 'PASS' : 'FAIL', level: i.pass ? 'pass' : 'fail' },
              i.note,
            ] as Cell[],
        ),
      },
      {
        t: 'p',
        size: 8,
        color: C.mut,
        s: 'Screening only: an early-design check from simplified physics, not an official compliance document. Submit the calculation required by the authority (for SNI 6389, the full OTTV/RTTV calculation of all facades and the roof).',
      },
      ...validationBlocks(),
    ],
  };
}

function componentBlocks(): Block[] {
  const S = engine.S,
    comps = (S.components ?? []).filter((c) => !c.hidden);
  if (!comps.length) return [];
  const label = (c: FacadeComponent) =>
    c.kind === 'screen' ? `Zone: ${zoneTypeName(c.type ?? 'perf', FACADE_TYPE_NAMES)}` : KIND_LABEL[c.kind];
  const size = (c: FacadeComponent) =>
    Object.entries(c.params)
      .filter(([k, v]) => typeof v === 'number' && !['wwr'].includes(k))
      .map(([k, v]) => `${k} ${f(v as number, 2)}`)
      .concat(typeof c.params.profile === 'string' ? [`${c.params.profile} profile`] : [])
      .join(', ');
  return [
    { t: 'h1', s: 'Facade components' },
    {
      t: 'p',
      s: 'Elements added to the facade, or read from a photo of the existing facade. Depths that a photo cannot show are marked as assumed.',
    },
    {
      t: 'table',
      size: 8,
      cols: [
        { label: 'Component', w: 22 },
        { label: 'Where (m from top-left)', w: 22 },
        { label: 'Sizes', w: 30 },
        { label: 'Depth', w: 12, align: 'right' },
        { label: 'Source', w: 14 },
      ],
      rows: comps.map((c) => [
        { s: label(c), weight: 600 },
        `x ${f(c.region.x0, 1)}–${f(c.region.x1, 1)}, y ${f(c.region.y0, 1)}–${f(c.region.y1, 1)}`,
        size(c) || '—',
        c.kind === 'screen' ? '—' : `${f(c.depth, 2)} m${c.assumedDepth ? ' (assumed)' : ''}`,
        c.source === 'image' ? (c.edited ? 'Photo, enhanced' : 'Photo') : 'Added',
      ]),
    },
  ];
}

function savingsBlocks(): Block[] {
  const S = engine.S,
    M = engine.M as Metrics,
    o = savingsInputs(),
    sv = savingsOf(S, M, o),
    cur = o.currency === 'IDR' ? 'Rp' : 'US$',
    money = (v: number) => (v < 0 ? '−' : '') + cur + ' ' + Math.round(Math.abs(v)).toLocaleString('en-US');
  const chart = lineChart(
    [
      { name: 'Cumulative savings minus capital cost', v: sv.cumulative, col: C.accent },
      { name: 'Discounted', v: sv.discounted, col: '#9aa3ad' },
    ],
    sv.cumulative.map((_v, i) => String(i)),
    cur + ', years →',
    0,
  );
  return [
    { t: 'h1', s: 'Savings: bare glazing vs this facade' },
    {
      t: 'p',
      s: `The facade saves ${money(sv.yearly)} a year at ${cur} ${o.tariff.toLocaleString('en-US')}/kWh${o.escalation ? `, rising ${o.escalation} % a year` : ''}. Against a capital cost of ${money(sv.capex)}${o.currency === 'IDR' ? ` (US$ ${Math.round(M.cost).toLocaleString('en-US')} at Rp ${o.fx.toLocaleString('en-US')}/US$)` : ''}, it pays back ${sv.payback == null ? `beyond the ${o.life}-year horizon` : `in ${f(sv.payback, 1)} years`}; the net present value over ${o.life} years at ${o.disc} % is ${money(sv.npv)}.`,
    },
    {
      t: 'table',
      cols: [
        { label: 'Per year', w: 30 },
        { label: 'Bare glazing', w: 20, align: 'right' },
        { label: 'With facade', w: 20, align: 'right' },
        { label: 'Saved', w: 18, align: 'right' },
        { label: '%', w: 12, align: 'right' },
      ],
      rows: sv.rows.map((r) => {
        const d = r.bare - r.facade,
          pct = r.bare ? (d / r.bare) * 100 : 0,
          dig = r.unit.startsWith('k') || r.unit.includes('/yr') ? 0 : 1;
        return [
          { s: `${r.label} (${r.unit})`, weight: 600 },
          f(r.bare, dig),
          f(r.facade, dig),
          { s: f(d, dig), level: d > 0 ? 'pass' : d < 0 ? 'fail' : 'info' },
          `${f(pct, 0)} %`,
        ];
      }),
    },
    {
      t: 'image',
      src: chart,
      ratio: ratio(chart),
      caption: 'Cumulative position over the design life (dashed: break-even)',
    },
  ];
}

/** Catalog sheet: per facade type, the best design for each market panel size. */
export function buildCatalogReport(entries: import('../../core/catalog').CatalogEntry[]): {
  blocks: Block[];
  title: string;
} {
  const S = engine.S,
    title = 'Facade catalog';
  const blocks: Block[] = [
    {
      t: 'title',
      title,
      sub: `Best design per facade type and market panel size for ${siteName()}, facade facing ${ORIENTATIONS[S.az] ?? S.az + '°'}, ${S.w.toFixed(1)} × ${S.h.toFixed(1)} m. Each entry is the auto-design for the chosen goal with the grid fixed to the stock panel size.`,
      meta: [
        ['Location', `${siteName()} (${S.lat.toFixed(2)}°, ${S.lon.toFixed(2)}°)`],
        ['Entries', String(entries.length)],
      ],
    },
  ];
  const types = [...new Set(entries.map((e) => e.type))];
  for (const t of types) {
    const es = entries.filter((e) => e.type === t);
    blocks.push({ t: 'h2', s: FACADE_TYPE_NAMES[t] });
    blocks.push({
      t: 'images',
      items: es.slice(0, 6).map((e) => ({
        src: thumbUrlFor(e.S),
        ratio: Math.max(0.42, Math.min(1.2, e.S.h / e.S.w)),
        caption: e.size.label,
      })),
    });
    blocks.push({
      t: 'table',
      size: 8,
      cols: [
        { label: 'Panel', w: 16 },
        { label: 'Panels', w: 10, align: 'right' },
        { label: 'OTTV W/m²', w: 13, align: 'right' },
        { label: 'sDA %', w: 10, align: 'right' },
        { label: 'ASE %', w: 10, align: 'right' },
        { label: 'DGP %', w: 10, align: 'right' },
        { label: 'Cost US$', w: 14, align: 'right' },
        { label: 'Targets met', w: 17 },
      ],
      rows: es.map((e) => [
        { s: e.size.label, weight: 600 },
        String(e.panels.count),
        f(e.m.ottv),
        f(e.m.sDA, 0),
        f(e.m.ASE, 0),
        f(e.m.dgp, 0),
        Math.round(e.m.cost).toLocaleString('en-US'),
        { s: `${e.passes} of 4`, level: e.passes === 4 ? 'pass' : e.passes >= 2 ? 'check' : 'fail' },
      ]),
    });
  }
  blocks.push({ t: 'h2', s: 'Panel formats' });
  blocks.push({
    t: 'table',
    cols: [
      { label: 'Panel', w: 18 },
      { label: 'Where the format comes from', w: 82 },
    ],
    rows: PANEL_SIZES.map((p) => [
      { s: p.label, weight: 600 },
      p.source + '. Confirm with the supplier before ordering.',
    ]),
  });
  return { blocks, title };
}
