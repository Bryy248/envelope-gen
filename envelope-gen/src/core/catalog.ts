// v3 §3: catalog of the best design per facade type and market panel size for the current site, orientation and goal.
// Each entry is the existing auto-design (runOptimize, which follows "What matters most?") with the panel grid fixed
// to a standard size and no grid rhythm variation, so every panel is a stock format.
import { createCtx, type Ctx } from './context';
import { switchFacadeType } from './data/defaults';
import { FACADE_TYPES, type FacadeType } from './data/tables';
import { computeDesign } from './evaluate';
import { runOptimize } from './optimize';
import type { DesignParams, Metrics } from './types';

export interface PanelSize {
  /** metres */
  w: number;
  h: number;
  label: string;
  /** where the format comes from (checked Dec 23, 2026; confirm with the supplier before ordering) */
  source: string;
}

/** Market formats, all multiples of 30 cm. */
export const PANEL_SIZES: readonly PanelSize[] = [
  {
    w: 0.3,
    h: 0.6,
    label: '30 × 60 cm',
    source: 'Clay terracotta rainscreen panels, 300 mm wide (e.g. Tonality terracotta, NBS Source)',
  },
  { w: 0.6, h: 1.2, label: '60 × 120 cm', source: 'GRC wall panels, 600 × 1200 mm listed size (NBS Source)' },
  { w: 0.9, h: 1.8, label: '90 × 180 cm', source: 'GRC wall panels, 900 mm width listed (NBS Source)' },
  {
    w: 1.2,
    h: 2.4,
    label: '120 × 240 cm',
    source: 'ACP and perforated sheet 1220 × 2440 mm (4 × 8 ft), the most common stock sheet',
  },
  { w: 1.2, h: 3.0, label: '120 × 300 cm', source: 'ACP 1220 × 3050 mm (4 × 10 ft) stock length' },
  { w: 1.5, h: 3.0, label: '150 × 300 cm', source: 'Perforated metal sheet 1500 × 3000 mm commercial format' },
];

export interface CatalogEntry {
  type: FacadeType;
  size: PanelSize;
  S: DesignParams;
  m: { ottv: number; sDA: number; ASE: number; dgp: number; cost: number; pay: number; ppd: number };
  /** of OTTV ≤ 35, sDA ≥ 55, ASE ≤ 10, DGP < 35 */
  passes: number;
  /** panels on the facade and the actual cell size after fitting the facade (m) */
  panels: { count: number; cellW: number; cellH: number };
}

const summary = (m: Metrics) => ({
  ottv: m.ottv,
  sDA: m.sDA,
  ASE: m.ASE,
  dgp: m.dgp ?? 0,
  cost: m.cost,
  pay: m.pay,
  ppd: m.comfort?.ppd ?? 0,
});
const passCount = (m: CatalogEntry['m']) => [m.ottv <= 35, m.sDA >= 55, m.ASE <= 10, m.dgp < 35].filter(Boolean).length;

/** What a cached catalog depends on: the site, the facade size and the goal (not the parameters an entry changes). */
export const catalogKey = (S: DesignParams): string =>
  JSON.stringify([S.lat, S.lon, S.az, S.w, S.h, S.fd, S.goal, S.epw ? S.epw.name : null, S.useOsm]);

export async function buildCatalog(
  base: Ctx,
  o: {
    types?: readonly FacadeType[];
    sizes?: readonly PanelSize[];
    onProgress?: (msg: string, f: number) => void;
    tick?: () => Promise<void>;
  } = {},
): Promise<CatalogEntry[]> {
  const types = o.types ?? FACADE_TYPES,
    sizes = o.sizes ?? PANEL_SIZES,
    out: CatalogEntry[] = [],
    total = types.length * sizes.length;
  let k = 0;
  for (const type of types)
    for (const size of sizes) {
      const S: DesignParams = {
        ...base.S,
        ov: {},
        img: null,
        imgPend: null,
        components: undefined,
        panel: { w: size.w, h: size.h, label: size.label },
        gv: 0,
      };
      switchFacadeType(S, type);
      const c = createCtx(S, base.rng);
      c.osm = base.osm;
      c.xt = base.xt;
      computeDesign(c);
      runOptimize(c, { useBo: false });
      // stock panels: keep the grid regular after the optimiser
      c.S.gv = 0;
      c.S.panel = { w: size.w, h: size.h, label: size.label };
      const m = summary(computeDesign(c));
      const B = c.B!,
        live = B.cells.filter((q) => !q.out);
      out.push({
        type,
        size,
        S: { ...c.S, epw: null, img: null, imgPend: null },
        m,
        passes: passCount(m),
        panels: { count: live.length, cellW: live[0]?.cw ?? size.w, cellH: live[0]?.ch ?? size.h },
      });
      k++;
      o.onProgress?.(`${type} · ${size.label}`, k / total);
      await o.tick?.();
    }
  return out;
}
