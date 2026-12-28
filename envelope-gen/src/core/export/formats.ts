// File writers. Hand-written like the legacy file so the output stays byte-identical.
// Legacy composed `dxfStr`, `svgStr`, `jsonStr`, `pdf`, `objStr` (+ `kinObjStr`), `csvStr`, `panelCsv`.
import { accessoryMeshes } from '../geometry/components';
import * as THREE from 'three';
import { R } from '../../lib/math';
import type { Ctx } from '../context';
import { MATERIALS, MOTIFS, ORIENTATIONS, TYPOLOGY_NAMES, type NewTypology } from '../data/tables';
import { TYPOLOGY_DEFAULT_KEYS } from '../data/defaults';
import { poly } from '../geometry/basics';
import { framePolys, fxPolys, type FxPoly } from '../geometry/typology';
import { glazingOf } from '../physics/building';
import { LAYER_KEYS, layerVal } from '../physics/layers';
import { isFX } from '../physics/typology';
import { heatVal, runoffVal, windVal } from '../physics/wind';
import type { Build, Cell, DesignParams, Metrics, Poly } from '../types';
import { CMP, delta, perfRows, type Variant } from './tables';

const mmf = (v: number) => (v * 1000).toFixed(1);
const outlineOf = (S: DesignParams): Poly =>
  poly(S) || [
    [0, 0],
    [S.w, 0],
    [S.w, S.h],
    [0, S.h],
  ];
const FXL = (S: DesignParams) => 'FX_' + S.ftype.toUpperCase();
const typologyPolys = (ctx: Ctx): FxPoly[] => (isFX(ctx.S) ? fxPolys(ctx) : []);

// ------------------------------------------------------------------ DXF
/** v5 zone table for fabrication: band position in mm, its own parameters, wind suction and safety factor. */
export function zoneTable(S: DesignParams, M: Metrics): Record<string, number | string>[] {
  return (M.zones ?? []).map((z) => ({
    zone: z.k + 1,
    y0_mm: Math.round(z.y0 * 1000),
    y1_mm: Math.round(z.y1 * 1000),
    width_mm: Math.round(S.w * 1000 * (z.share * (M.zones!.length || 1))),
    facing_deg: +z.az.toFixed(1),
    sun_exposure_pct: +(z.expo * 100).toFixed(1),
    ...Object.fromEntries(Object.entries(z.params).map(([k, v]) => [k, +v.toFixed(2)])),
    suction_kpa: +z.p.toFixed(3),
    safety_factor: +z.sf.toFixed(2),
    governs: z.sfWhat,
  }));
}

export function dxfStr(ctx: Ctx): string {
  const S = ctx.S,
    B = ctx.B!;
  let d = '0\nSECTION\n2\nENTITIES\n';
  const pl = (L: string, q: Poly) => {
    d += `0\nLWPOLYLINE\n8\n${L}\n90\n${q.length}\n70\n1\n`;
    q.forEach((z) => (d += `10\n${mmf(z[0])}\n20\n${mmf(S.h - z[1])}\n`));
  };
  pl('OUTLINE', outlineOf(S));
  B.sh.forEach((q) => pl('CUT', q));
  d += '0\nENDSEC\n0\nEOF\n';
  const layer = (name: string, list: FxPoly[]) => {
    let add = '';
    list.forEach((o) => {
      const closed = o.p.length > 2;
      add += `0\nLWPOLYLINE\n8\n${name}\n90\n${o.p.length}\n70\n${closed ? 1 : 0}\n`;
      o.p.forEach((z) => (add += `10\n${mmf(z[0])}\n20\n${mmf(S.h - z[1])}\n`));
    });
    d = d.replace('0\nENDSEC\n0\nEOF', add + '0\nENDSEC\n0\nEOF');
  };
  if (isFX(S)) layer(FXL(S), fxPolys(ctx));
  layer('SUBFRAME', framePolys(S));
  // v5: zone bands of the variation (one closed rectangle per zone)
  const Z = ctx.M?.zones;
  if (Z)
    layer(
      'ZONES',
      Z.map((z) => ({
        k: 'zone',
        p: [
          [0, S.h - z.y1],
          [S.w, S.h - z.y1],
          [S.w, S.h - z.y0],
          [0, S.h - z.y0],
        ],
      })),
    );
  return d;
}

// ------------------------------------------------------------------ SVG
export function svgStr(ctx: Ctx): string {
  const S = ctx.S,
    B = ctx.B!;
  const f = (q: Poly) => 'M' + q.map((z) => mmf(z[0]) + ' ' + mmf(z[1])).join('L') + 'Z';
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${S.w * 1000}mm" height="${S.h * 1000}mm" viewBox="0 0 ${S.w * 1000} ${S.h * 1000}"><path d="${f(outlineOf(S))}" fill="none" stroke="#000" stroke-width="2"/><path d="${B.sh.map(f).join('')}" fill="none" stroke="#000" stroke-width="1.5"/></svg>`;
  if (isFX(S)) {
    const g = (q: Poly) => 'M' + q.map((z) => mmf(z[0]) + ' ' + mmf(z[1])).join('L') + (q.length > 2 ? 'Z' : '');
    s = s.replace(
      '</svg>',
      `<g id="${FXL(S)}" fill="none" stroke="#1d6fb8" stroke-width="1">${fxPolys(ctx)
        .map((o) => `<path d="${g(o.p)}"/>`)
        .join('')}</g></svg>`,
    );
  }
  return s;
}

// ------------------------------------------------------------------ JSON (Grasshopper)
export function jsonStr(ctx: Ctx): string {
  const S = ctx.S,
    B = ctx.B!,
    M = ctx.M!;
  const base = JSON.stringify(
    {
      generator: 'Envelope G',
      units: 'm',
      origin: 'top-left, y down',
      facade: { width: S.w, height: S.h, azimuth_deg: S.az, outline: outlineOf(S) },
      location: { lat: S.lat, lon: S.lon, epw: S.epw ? S.epw.name : null },
      params: { ...S, img: null, epw: null },
      panels: B.sh.map((q) => q.map((z) => [+z[0].toFixed(4), +z[1].toFixed(4)])),
      kinetic: B.kin
        ? B.cells
            .filter((c) => !c.out)
            .map((c) => ({
              i: c.i,
              j: c.j,
              x: +c.x.toFixed(3),
              y: +c.y.toFixed(3),
              w: +c.cw.toFixed(3),
              h: +c.ch.toFixed(3),
              depth_ratio: +c.kw!.toFixed(2),
              angle_deg: +c.theta!.toFixed(1),
            }))
        : null,
      performance: { ottv: M.ottv, reduction_pct: M.red, net_kwh_per_yr: M.net, sDA_proxy: M.sDA, ASE_proxy: M.ASE },
    },
    null,
    1,
  );
  const o = JSON.parse(base) as Record<string, unknown>;
  if (M.zones) o.zones = zoneTable(S, M);
  if (isFX(S) && M.fx) {
    o.typology = {
      type: S.ftype,
      name: M.fx.name,
      params: Object.fromEntries(TYPOLOGY_DEFAULT_KEYS.map((k) => [k, S[k]])),
      metrics: Object.fromEntries(M.fx.rows.map((r) => [r[0] + ' [' + r[2] + ']', +(+r[1]).toFixed(3)])),
    };
  }
  if (M.str) {
    const g = glazingOf(S);
    o.building = {
      envelope: S.env360 ? 'full 360° (4 sides)' : 'single facade',
      glazing: { type: g.n, U: g.U, SHGC: g.S, VLT: g.V },
      eui_total_kWh_m2_yr: M.euiNet,
      dgp_proxy_pct: M.dgp,
      osm_context: S.useOsm ? { source: ctx.osm.src, boxes: ctx.osm.boxes.length } : null,
      structure: {
        mullion_m: M.str.mull,
        transom_m: M.str.trans,
        anchors: M.str.anch,
        expansion_gap_h_mm: M.str.gapH,
        expansion_gap_v_mm: M.str.gapV,
        dead_load_kPa: M.str.kPa,
        dead_load_ton: M.str.ton,
      },
      sides: M.env360 || null,
    };
  }
  o.schema = {
    name: 'envelope-g',
    version: '1.3',
    units: {
      length: 'm',
      area: 'm²',
      energy: 'kWh',
      eui: 'kWh/m²·yr',
      ottv: 'W/m²',
      pressure: 'kPa',
      temperature: '°C',
      cost: 'USD',
      mass: 'ton',
    },
    note: 'building.* holds envelope, glazing, structure and 360° data; typology.* holds the active facade typology.',
  };
  if (M.comfort) {
    o.comfort = {
      operative_temp_C: M.comfort.top,
      PMV: M.comfort.pmv,
      PPD_pct: M.comfort.ppd,
      PMV_bare_glazing: M.comfortBare!.pmv,
      DGP_pct: M.dgp,
    };
    o.urban = { reflected_solar_W_m2: M.uhi!.q, local_air_warming_C: M.uhi!.dTa };
    o.wind = { peak_Cp: M.wpk, peak_pressure_Pa: M.wkpa! * 1000 };
    if (M.day2d)
      o.daylight_grid = {
        nx: M.day2d.nx,
        ny: M.day2d.ny,
        threshold_DF_pct: M.day2d.dft,
        df_pct: Array.from(M.day2d.df, (v) => +v.toFixed(2)),
      };
  }
  return JSON.stringify(o, null, 1);
}

// ------------------------------------------------------------------ PDF (vector, hand-written)
export function pdfStr(ctx: Ctx): string {
  const S = ctx.S,
    B = ctx.B!;
  const s = 1000 / Math.max(S.w, S.h),
    W = S.w * s + 40,
    H = S.h * s + 40,
    f = (n: number) => n.toFixed(2);
  let c = '0.4 w\n';
  [outlineOf(S)].concat(B.sh).forEach((p) => {
    c += p.map((q, i) => f(20 + q[0] * s) + ' ' + f(20 + (S.h - q[1]) * s) + (i ? ' l' : ' m')).join('\n') + '\nh S\n';
  });
  const add = (list: FxPoly[], rg: string) => {
    c += rg + '\n';
    list.forEach((o) => {
      c +=
        o.p.map((q, i) => f(20 + q[0] * s) + ' ' + f(20 + (S.h - q[1]) * s) + (i ? ' l' : ' m')).join('\n') +
        (o.p.length > 2 ? '\nh S\n' : '\nS\n');
    });
  };
  add(typologyPolys(ctx), '0 0.45 0.8 RG');
  if (S.showFr)
    add(
      framePolys(S).filter((o) => o.k !== 'anch'),
      '0.9 0.66 0.2 RG',
    );
  const o = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${f(W)} ${f(H)}]/Contents 4 0 R>>`,
    `<</Length ${c.length}>>\nstream\n${c}endstream`,
  ];
  let out = '%PDF-1.4\n';
  const off: number[] = [];
  o.forEach((b, i) => {
    off.push(out.length);
    out += `${i + 1} 0 obj\n${b}\nendobj\n`;
  });
  const xr = out.length;
  return (
    out +
    `xref\n0 5\n0000000000 65535 f \n` +
    off.map((n) => String(n).padStart(10, '0') + ' 00000 n \n').join('') +
    `trailer\n<</Size 5/Root 1 0 R>>\nstartxref\n${xr}\n%%EOF`
  );
}

// ------------------------------------------------------------------ OBJ (Three.js r128 triangulation)
/** Facade outline as a Three.js shape (y up). Legacy `outlineShape`. */
export function outlineShape(S: DesignParams): THREE.Shape {
  const sh = new THREE.Shape(),
    p = poly(S);
  if (p) p.forEach((q, i) => (i ? sh.lineTo(q[0], S.h - q[1]) : sh.moveTo(q[0], S.h - q[1])));
  else {
    sh.moveTo(0, 0);
    sh.lineTo(S.w, 0);
    sh.lineTo(S.w, S.h);
    sh.lineTo(0, S.h);
  }
  sh.closePath();
  return sh;
}

/** Perforated screen as an extruded mesh. Legacy `mkGeo`. */
export function screenGeometry(S: DesignParams, B: Build): THREE.ExtrudeGeometry {
  const sh = outlineShape(S);
  B.sh.forEach((p) => {
    const h = new THREE.Path();
    p.forEach((q, i) => (i ? h.lineTo(q[0], S.h - q[1]) : h.moveTo(q[0], S.h - q[1])));
    h.closePath();
    sh.holes.push(h);
  });
  return new THREE.ExtrudeGeometry(sh, { depth: Math.max(S.thick / 1000, S.depth / 100), bevelEnabled: false });
}

/** One kinetic blade. Legacy `bladeGeo`. */
export function bladeGeometry(S: DesignParams, q: Cell): THREE.BufferGeometry {
  const chord = Math.max(0.04, q.kw! * q.ch),
    th = Math.max(0.012, (S.thick / 1000) * 2);
  if (S.kshape !== 'motif') return new THREE.BoxGeometry(q.wv!, chord, th);
  const sh = new THREE.Shape();
  q.poly!.forEach((z, i) => (i ? sh.lineTo(z[0] * q.wv!, -z[1] * chord) : sh.moveTo(z[0] * q.wv!, -z[1] * chord)));
  sh.closePath();
  if (S.kaper > 0 && q.holeN) {
    const h = new THREE.Path();
    q.holeN.forEach((z, i) => (i ? h.lineTo(z[0] * q.wv!, -z[1] * chord) : h.moveTo(z[0] * q.wv!, -z[1] * chord)));
    h.closePath();
    sh.holes.push(h);
  }
  const g = new THREE.ExtrudeGeometry(sh, { depth: th, bevelEnabled: false });
  g.translate(0, 0, -th / 2);
  return g;
}

function kinObjStr(S: DesignParams, B: Build): string {
  const o = [
    '# Envelope G kinetic louvers (metres): one extruded blade per panel at the current design-sun angle',
    'o louvers',
  ];
  let n = 0;
  B.cells.forEach((q) => {
    if (q.out) return;
    const cx = q.x - S.w / 2,
      cy = S.h / 2 - q.y;
    const g = bladeGeometry(S, q);
    g.rotateX(-q.theta! * R);
    g.translate(cx, cy, 0.18);
    const ps = g.attributes.position;
    for (let i = 0; i < ps.count; i++)
      o.push(`v ${ps.getX(i).toFixed(4)} ${ps.getY(i).toFixed(4)} ${ps.getZ(i).toFixed(4)}`);
    for (let i = 0; i < ps.count; i += 3) o.push(`f ${n + i + 1} ${n + i + 2} ${n + i + 3}`);
    n += ps.count;
    g.dispose();
  });
  return o.join('\n');
}

export function objStr(ctx: Ctx): string {
  const S = ctx.S,
    B = ctx.B!;
  let s: string;
  if (B.kin) s = kinObjStr(S, B);
  else {
    const o = ['# Envelope G facade (metres)', 'o facade'];
    const g = screenGeometry(S, B),
      p = g.attributes.position;
    for (let i = 0; i < p.count; i++)
      o.push(`v ${p.getX(i).toFixed(4)} ${p.getY(i).toFixed(4)} ${p.getZ(i).toFixed(4)}`);
    for (let i = 0; i < p.count; i += 3) o.push(`f ${i + 1} ${i + 2} ${i + 3}`);
    g.dispose();
    s = o.join('\n');
  }
  let n = (s.match(/^v /gm) || []).length;
  const z = (S.depth / 100).toFixed(4),
    out = [s],
    emit = (name: string, list: FxPoly[]) => {
      if (!list.length) return;
      out.push('o ' + name);
      list.forEach((o) => {
        o.p.forEach((q) => out.push(`v ${q[0].toFixed(4)} ${(S.h - q[1]).toFixed(4)} ${z}`));
        const ix = o.p.map((_q, i) => n + i + 1);
        out.push((o.p.length > 2 ? 'f ' : 'l ') + ix.join(' '));
        n += o.p.length;
      });
    };
  emit('FX_' + String(S.ftype).toUpperCase(), typologyPolys(ctx));
  emit(
    'SUBFRAME',
    framePolys(S).filter((o) => o.k !== 'anch'),
  );
  // v2 accessory components (only present on composite designs, so legacy exports are unchanged)
  for (const m of accessoryMeshes(S)) {
    out.push('o COMPONENT_' + m.kind.toUpperCase() + '_' + m.id);
    for (let i = 0; i < m.pos.length; i += 3)
      out.push(`v ${m.pos[i].toFixed(4)} ${(S.h - m.pos[i + 1]).toFixed(4)} ${m.pos[i + 2].toFixed(4)}`);
    for (let i = 0; i < m.pos.length / 3; i += 3) out.push(`f ${n + i + 1} ${n + i + 2} ${n + i + 3}`);
    n += m.pos.length / 3;
  }
  return out.join('\n');
}

// ------------------------------------------------------------------ CSV
const q = (x: unknown) => '"' + String(x).replace(/"/g, '""') + '"';

export function csvStr(ctx: Ctx, variants: Variant[] = []): string {
  const S = ctx.S,
    M = ctx.M as Metrics;
  let s = `Envelope G performance\nLocation,${S.lat},${S.lon}\nFacade,${S.w}x${S.h} m,${ORIENTATIONS[S.az]}\nMotif,${q(MOTIFS[S.motif][0])}\nMaterial,${q(MATERIALS[S.mat][0])}\n\nMetric,Bare glazing,This design,Saving/change,Saving %\n`;
  perfRows(S, M).forEach((r) => {
    const d = delta(r);
    s += `${q(r[0])},${typeof r[1] === 'number' ? r[1].toFixed(3) : r[1]},${r[2].toFixed(3)},${d[0] === '' ? '' : d[0].toFixed(3)},${d[1] === '' ? '' : d[1].toFixed(2)}\n`;
  });
  if (M.zones) {
    const zt = zoneTable(S, M),
      cols = Object.keys(zt[0] ?? {});
    s += '\nZONES (variation; mm from the bottom-left of the flat facade)\n' + cols.join(',') + '\n';
    zt.forEach((r) => (s += cols.map((c) => q(String(r[c]))).join(',') + '\n'));
  }
  const vs = variants.filter((v) => v.sel);
  if (vs.length) {
    s += '\nCOMPARISON\nMetric,' + vs.map((v) => q(v.name)).join(',') + '\n';
    CMP.forEach(([l, f]) => (s += q(l) + ',' + vs.map((v) => q(f(v))).join(',') + '\n'));
  }
  return s;
}

export function panelCsv(ctx: Ctx): string {
  const B = ctx.B;
  if (!B || !B.cells) return 'No facade built yet.';
  const extra: [string, (c: Cell) => number][] = [
    ['heat', (c) => heatVal(ctx, c)],
    ['wind', (c) => windVal(ctx, c)],
    ['runoff', (c) => runoffVal(ctx, c)],
  ];
  let s =
    'panel_i,panel_j,x_m,y_m,open_frac,out,' + (LAYER_KEYS as string[]).concat(extra.map((e) => e[0])).join(',') + '\n';
  B.cells.forEach((c) => {
    const row: (string | number)[] = [
      c.i,
      c.j,
      c.x.toFixed(3),
      c.y.toFixed(3),
      c.out ? '' : (1 - (c.o || 0)).toFixed(3),
      c.out ? 1 : 0,
    ];
    LAYER_KEYS.forEach((k) => row.push(c.out ? '' : layerVal(ctx, k, c).toFixed(3)));
    extra.forEach(([, f]) => row.push(c.out ? '' : f(c).toFixed(3)));
    s += row.map(q).join(',') + '\n';
  });
  return s;
}

export const typologyName = (S: DesignParams): string =>
  isFX(S) ? TYPOLOGY_NAMES[S.ftype as NewTypology] : S.ftype === 'kin' ? 'Kinetic louvers' : 'Perforated panel';
