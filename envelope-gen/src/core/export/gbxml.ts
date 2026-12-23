// gbXML 7.03 export (v3 §5, prompt 2.2): the zone behind the facade as a closed box for energy tools — the facade wall
// with one window band per floor, three other walls, roof and ground slab. Metrics go where the schema allows them:
// the campus description, and the windows' U-value / SHGC / transmittance.
import type { Ctx } from '../context';
import { MATERIALS } from '../data/tables';
import { glazingOf } from '../physics/building';
import { floorsOf } from '../components';

const n = (v: number) => (Math.round(v * 10000) / 10000).toString();
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
type V3 = [number, number, number];
const pt = (p: V3) =>
  `<CartesianPoint><Coordinate>${n(p[0])}</Coordinate><Coordinate>${n(p[1])}</Coordinate><Coordinate>${n(p[2])}</Coordinate></CartesianPoint>`;
const loop = (ps: V3[]) => `<PlanarGeometry><PolyLoop>${ps.map(pt).join('')}</PolyLoop></PlanarGeometry>`;
const rect = (az: number, origin: V3, tilt: number, w: number, h: number) =>
  `<RectangularGeometry><Azimuth>${n(az)}</Azimuth>${pt(origin)}<Tilt>${n(tilt)}</Tilt><Width>${n(w)}</Width><Height>${n(h)}</Height></RectangularGeometry>`;

export function gbxmlStr(ctx: Ctx, siteName: string): string {
  const S = ctx.S,
    M = ctx.M!,
    W = S.w,
    H = S.h,
    D = Math.max(3, S.fd),
    nf = floorsOf(S),
    fh = H / nf,
    wh = (fh * S.wwr) / 100,
    g = glazingOf(S),
    az = S.az,
    mat = MATERIALS[S.mat];
  // local axes: x along the facade, y into the building, z up; the facade (y = 0) faces the design azimuth
  const az2 = (k: number) => (az + k) % 360;
  const surfaces: string[] = [];
  const surface = (
    id: string,
    type: string,
    cons: string,
    azim: number,
    tilt: number,
    origin: V3,
    w: number,
    h: number,
    ps: V3[],
    openings = '',
  ) =>
    surfaces.push(
      `<Surface id="${id}" surfaceType="${type}" constructionIdRef="${cons}"><Name>${id}</Name><AdjacentSpaceId spaceIdRef="sp-1"/>${rect(azim, origin, tilt, w, h)}${loop(ps)}${openings}</Surface>`,
    );
  const windows = Array.from({ length: nf }, (_v, f) => {
    const z0 = f * fh + (fh - wh) / 2,
      z1 = z0 + wh;
    return `<Opening id="op-${f + 1}" openingType="FixedWindow" windowTypeIdRef="wt-1"><Name>Window band, floor ${f + 1}</Name>${rect(az, [0, 0, z0], 90, W, wh)}${loop(
      [
        [0, 0, z0],
        [W, 0, z0],
        [W, 0, z1],
        [0, 0, z1],
      ],
    )}</Opening>`;
  }).join('');
  surface(
    's-facade',
    'ExteriorWall',
    'c-wall',
    az2(0),
    90,
    [0, 0, 0],
    W,
    H,
    [
      [0, 0, 0],
      [W, 0, 0],
      [W, 0, H],
      [0, 0, H],
    ],
    windows,
  );
  surface('s-right', 'ExteriorWall', 'c-wall', az2(90), 90, [W, 0, 0], D, H, [
    [W, 0, 0],
    [W, D, 0],
    [W, D, H],
    [W, 0, H],
  ]);
  surface('s-back', 'ExteriorWall', 'c-wall', az2(180), 90, [W, D, 0], W, H, [
    [W, D, 0],
    [0, D, 0],
    [0, D, H],
    [W, D, H],
  ]);
  surface('s-left', 'ExteriorWall', 'c-wall', az2(270), 90, [0, D, 0], D, H, [
    [0, D, 0],
    [0, 0, 0],
    [0, 0, H],
    [0, D, H],
  ]);
  surface('s-roof', 'Roof', 'c-roof', 0, 0, [0, 0, H], W, D, [
    [0, 0, H],
    [W, 0, H],
    [W, D, H],
    [0, D, H],
  ]);
  surface('s-slab', 'SlabOnGrade', 'c-slab', 0, 180, [0, 0, 0], W, D, [
    [0, 0, 0],
    [0, D, 0],
    [W, D, 0],
    [W, 0, 0],
  ]);
  const area = W * D * nf,
    desc = `Envelope Gen facade: ${mat[0]} screen, ${(ctx.B!.oavg * 100).toFixed(0)} % open, WWR ${S.wwr} %. OTTV ${M.ottv.toFixed(2)} W/m2 (bare glazing ${M.base.toFixed(2)}), shading block ${(M.block * 100).toFixed(1)} %, sDA ${M.sDA.toFixed(0)} %, ASE ${M.ASE.toFixed(0)} %. The window SHGC below includes the external screen.`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<gbXML xmlns="http://www.gbxml.org/schema" version="7.03" temperatureUnit="C" lengthUnit="Meters" areaUnit="SquareMeters" volumeUnit="CubicMeters" useSIUnitsForResults="true">
<Campus id="campus-1"><Name>${esc(siteName)}</Name><Description>${esc(desc)}</Description><Location><Name>${esc(siteName)}</Name><ZipcodeOrPostalCode>unknown</ZipcodeOrPostalCode><Longitude>${n(S.lon)}</Longitude><Latitude>${n(S.lat)}</Latitude><CADModelAzimuth>${n(az)}</CADModelAzimuth></Location>
<Building id="bldg-1" buildingType="Office"><Name>Envelope Gen facade zone</Name><Area>${n(area)}</Area><Space id="sp-1"><Name>Perimeter zone behind the facade</Name><Area>${n(area)}</Area><Volume>${n(W * D * H)}</Volume></Space></Building>
${surfaces.join('\n')}
</Campus>
<Construction id="c-wall"><U-value unit="WPerSquareMeterK">${n(2.2 * 0.7)}</U-value><Name>Opaque facade wall</Name></Construction>
<Construction id="c-roof"><U-value unit="WPerSquareMeterK">0.6</U-value><Name>Roof</Name></Construction>
<Construction id="c-slab"><U-value unit="WPerSquareMeterK">0.8</U-value><Name>Ground slab</Name></Construction>
<WindowType id="wt-1"><Name>${esc(g.n)} with external screen</Name><U-value unit="WPerSquareMeterK">${n(g.U)}</U-value><SolarHeatGainCoeff unit="Fraction">${n(Math.min(1, Math.max(0, M.shgc)))}</SolarHeatGainCoeff><Transmittance unit="Fraction" type="Visible" surfaceType="Both">${n(g.V)}</Transmittance></WindowType>
<DocumentHistory><ProgramInfo id="envelope-gen"><CompanyName>Envelope Gen</CompanyName><ProductName>Envelope Gen</ProductName><Platform>Web browser</Platform></ProgramInfo><CreatedBy programId="envelope-gen" date="${new Date().toISOString().slice(0, 19)}" personId="user"/><PersonInfo id="user"><FirstName>Envelope</FirstName><LastName>Gen</LastName></PersonInfo></DocumentHistory>
</gbXML>
`;
}
