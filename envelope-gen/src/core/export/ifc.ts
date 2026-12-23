// IFC4 export (v3 §5, prompt 2.2), written directly as STEP text: project → site (with coordinates) → building →
// storey, holding the building body (IfcWall), the screen (IfcPlate, triangulated so the perforations survive), one
// window band per floor (IfcWindow) and the facade components (IfcMember), plus a property set with the main metrics.
// Axes: x along the facade, y into the building, z up (metres). The facade faces the design azimuth.
import type { Ctx } from '../context';
import { MATERIALS } from '../data/tables';
import { floorsOf } from '../components';
import { accessoryMeshes } from '../geometry/components';
import { screenGeometry } from './formats';

const B64 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';
/** 22-character IFC GlobalId: 128 bits from a seed string (stable per design and element), IFC base-64 encoded. */
function guid(seed: string): string {
  let n = 0n;
  for (let b = 0; b < 16; b++) {
    let h = 0x811c9dc5 ^ b;
    for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
    n = (n << 8n) | BigInt((h ^ (h >>> 13)) & 255);
  }
  let out = '';
  for (let i = 0; i < 22; i++) {
    out = B64[Number(n % 64n)] + out;
    n /= 64n;
  }
  return out;
}
const str = (s: string) =>
  `'${s
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "''")
    .replace(/[^\x20-\x7e]/g, '?')}'`;
const num = (v: number) => {
  const s = (Math.round(v * 1e6) / 1e6).toString();
  return s.includes('.') || s.includes('e') ? s : s + '.';
};
/** Latitude/longitude as IfcCompoundPlaneAngleMeasure (degrees, minutes, seconds, millionths). */
function dms(v: number): string {
  const sg = v < 0 ? -1 : 1,
    a = Math.abs(v),
    d = Math.floor(a),
    m = Math.floor((a - d) * 60),
    s = Math.floor(((a - d) * 60 - m) * 60),
    u = Math.floor((((a - d) * 60 - m) * 60 - s) * 1e6);
  return `(${sg * d},${sg * m},${sg * s},${sg * u})`;
}

export function ifcStr(ctx: Ctx, siteName: string): string {
  const S = ctx.S,
    M = ctx.M!,
    B = ctx.B!,
    W = S.w,
    H = S.h,
    D = Math.max(3, S.fd),
    nf = floorsOf(S),
    fh = H / nf,
    wh = (fh * S.wwr) / 100,
    key = `${S.seed}-${W}-${H}-${S.motif}-${S.lat}-${S.lon}`;
  const L: string[] = [];
  let id = 0;
  const add = (e: string) => {
    L.push(`#${++id}=${e};`);
    return '#' + id;
  };
  const origin = add('IFCCARTESIANPOINT((0.,0.,0.))'),
    zDir = add('IFCDIRECTION((0.,0.,1.))'),
    xDir = add('IFCDIRECTION((1.,0.,0.))'),
    world = add(`IFCAXIS2PLACEMENT3D(${origin},${zDir},${xDir})`),
    // true north: the facade (−y side of the model) faces the design azimuth
    north = add(
      `IFCDIRECTION((${num(-Math.sin(((S.az + 180) * Math.PI) / 180))},${num(Math.cos(((S.az + 180) * Math.PI) / 180))}))`,
    ),
    context = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,${world},${north})`),
    body = add(`IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,${context},$,.MODEL_VIEW.,$)`);
  const units = add(
    `IFCUNITASSIGNMENT((${add('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)')},${add('IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)')},${add('IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)')},${add('IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)')}))`,
  );
  const project = add(
    `IFCPROJECT('${guid(key + 'project')}',$,${str('Envelope Gen facade')},$,$,$,$,(${context}),${units})`,
  );
  const place = (rel: string | null, x = 0, y = 0, z = 0) => {
    const p = add(`IFCCARTESIANPOINT((${num(x)},${num(y)},${num(z)}))`);
    return add(`IFCLOCALPLACEMENT(${rel ?? '$'},${add(`IFCAXIS2PLACEMENT3D(${p},$,$)`)})`);
  };
  const sitePl = place(null),
    site = add(
      `IFCSITE('${guid(key + 'site')}',$,${str(siteName)},$,$,${sitePl},$,$,.ELEMENT.,${dms(S.lat)},${dms(S.lon)},0.,$,$)`,
    ),
    bldPl = place(sitePl),
    bld = add(`IFCBUILDING('${guid(key + 'building')}',$,${str('Building')},$,$,${bldPl},$,$,.ELEMENT.,$,$,$)`),
    stPl = place(bldPl),
    storey = add(`IFCBUILDINGSTOREY('${guid(key + 'storey')}',$,${str('Facade')},$,$,${stPl},$,$,.ELEMENT.,0.)`);
  add(`IFCRELAGGREGATES('${guid(key + 'r1')}',$,$,$,${project},(${site}))`);
  add(`IFCRELAGGREGATES('${guid(key + 'r2')}',$,$,$,${site},(${bld}))`);
  add(`IFCRELAGGREGATES('${guid(key + 'r3')}',$,$,$,${bld},(${storey}))`);

  /** Box from x0..x1, y0..y1, z0..z1 as an extruded rectangle. */
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => {
    const c = add(`IFCCARTESIANPOINT((${num((x0 + x1) / 2)},${num((y0 + y1) / 2)}))`),
      prof = add(
        `IFCRECTANGLEPROFILEDEF(.AREA.,$,${add(`IFCAXIS2PLACEMENT2D(${c},$)`)},${num(x1 - x0)},${num(y1 - y0)})`,
      ),
      pos = add(`IFCAXIS2PLACEMENT3D(${add(`IFCCARTESIANPOINT((0.,0.,${num(z0)}))`)},$,$)`);
    return add(`IFCEXTRUDEDAREASOLID(${prof},${pos},${zDir},${num(z1 - z0)})`);
  };
  /** Triangle soup as an IfcTriangulatedFaceSet (vertices shared by exact position). */
  const mesh = (tris: number[]) => {
    const idx = new Map<string, number>(),
      pts: string[] = [],
      faces: string[] = [];
    for (let i = 0; i < tris.length; i += 9) {
      const f: number[] = [];
      for (let k = 0; k < 3; k++) {
        const x = tris[i + k * 3],
          y = tris[i + k * 3 + 1],
          z = tris[i + k * 3 + 2],
          kk = `${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)}`;
        let j = idx.get(kk);
        if (j == null) {
          j = pts.length + 1;
          idx.set(kk, j);
          pts.push(`(${num(x)},${num(y)},${num(z)})`);
        }
        f.push(j);
      }
      if (f[0] !== f[1] && f[1] !== f[2] && f[0] !== f[2]) faces.push(`(${f.join(',')})`);
    }
    if (!faces.length) return null;
    const pl = add(`IFCCARTESIANPOINTLIST3D((${pts.join(',')}),$)`);
    return add(`IFCTRIANGULATEDFACESET(${pl},$,.T.,(${faces.join(',')}),$)`);
  };
  const shape = (item: string, kind = 'SweptSolid') =>
    add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${add(`IFCSHAPEREPRESENTATION(${body},'Body','${kind}',(${item}))`)}))`);
  const contained: string[] = [];
  const element = (type: string, name: string, item: string | null, kind: string, extra = '$') => {
    if (!item) return null;
    const e = add(`${type}('${guid(key + name)}',$,${str(name)},$,$,${place(stPl)},${shape(item, kind)},$,${extra})`);
    contained.push(e);
    return e;
  };

  const wall = element('IFCWALL', 'Building body', box(0, W, 0.6, 0.6 + D, 0, H), 'SweptSolid', '.SOLIDWALL.');
  // the screen: facade coordinates (x right, y up, z out) → model (x, −z, y)
  const sg = screenGeometry(S, B),
    p = sg.attributes.position,
    tris: number[] = [];
  for (let i = 0; i < p.count; i++) tris.push(p.getX(i), -p.getZ(i), p.getY(i));
  sg.dispose();
  const plate = element('IFCPLATE', `Screen (${MATERIALS[S.mat][0]})`, mesh(tris), 'Tessellation', '.CURTAIN_PANEL.');
  for (let f = 0; f < nf; f++) {
    const z0 = f * fh + (fh - wh) / 2;
    const e = add(
      `IFCWINDOW('${guid(key + 'win' + f)}',$,${str('Window band, floor ' + (f + 1))},$,$,${place(stPl)},${shape(box(0, W, 0.36, 0.4, z0, z0 + wh))},$,${num(wh)},${num(W)},.WINDOW.,.SINGLE_PANEL.,$)`,
    );
    contained.push(e);
  }
  for (const a of accessoryMeshes(S)) {
    // accessories: facade coordinates (x right, y down from the top, z out) → model (x, −z, H − y)
    const t: number[] = [];
    for (let i = 0; i < a.pos.length; i += 3) t.push(a.pos[i], -a.pos[i + 2], H - a.pos[i + 1]);
    element(
      'IFCMEMBER',
      `Facade component ${a.kind} ${a.id}`,
      mesh(t),
      'Tessellation',
      a.kind === 'fin' ? '.MULLION.' : '.MEMBER.',
    );
  }
  add(`IFCRELCONTAINEDINSPATIALSTRUCTURE('${guid(key + 'contain')}',$,$,$,(${contained.join(',')}),${storey})`);

  // metrics on the screen (and the wall for tools that only read walls)
  const prop = (n: string, v: number) => add(`IFCPROPERTYSINGLEVALUE(${str(n)},$,IFCREAL(${num(v)}),$)`);
  const pset = add(
    `IFCPROPERTYSET('${guid(key + 'pset')}',$,${str('EnvelopeGen_Performance')},$,(${[
      prop('OTTV_W_m2', M.ottv),
      prop('OTTV_BareGlazing_W_m2', M.base),
      prop('ShadingBlock', M.block),
      prop('SHGC_WithScreen', M.shgc),
      prop('WWR', S.wwr / 100),
      prop('OpenArea', B.oavg),
      prop('sDA_percent', M.sDA),
      prop('ASE_percent', M.ASE),
      prop('CapitalCost_USD', M.cost),
    ].join(',')}))`,
  );
  add(`IFCRELDEFINESBYPROPERTIES('${guid(key + 'relp')}',$,$,$,(${[plate, wall].filter(Boolean).join(',')}),${pset})`);

  const now = new Date().toISOString().slice(0, 19);
  return `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [ReferenceView_V1.2]'),'2;1');
FILE_NAME(${str(siteName + '.ifc')},'${now}',('Envelope Gen'),('Envelope Gen'),'Envelope Gen','Envelope Gen','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
${L.join('\n')}
ENDSEC;
END-ISO-10303-21;
`;
}
