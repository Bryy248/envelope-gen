// v5 perforated panel variation (roadmap §1): open area per zone follows sun exposure, multi-zone and
// orientation-aware gradients, a second motif blended in, a minimum ligament, an optional per-zone safety cap from the
// local wind pressure, and rows aligned to floors. Used by `build` only when `S.vx` is set.
import { clamp } from '../../lib/math';
import type { Ctx } from '../context';
import type { MotifKey } from '../data/tables';
import { vn } from '../geometry/basics';
import type { DesignParams } from '../types';
import { STRENGTH_MPA } from './firmitas';
import { vxOf, type VxParams } from './params';
import { fieldAt } from './smooth';
import { zoneValues, type ModSpec } from './typology';
import { zoneProfile, type ZoneProfile } from './zones';

const OPEN: ModSpec = { key: 'open', by: 'expo', dir: -1, gain: 0.5, lo: 10, hi: 80 };

export interface PerfVx {
  vx: VxParams;
  /** gradient direction actually used (orientation-aware may pick it) */
  gdir: DesignParams['gdir'];
  /** gradient strength multiplier */
  gGain: number;
  /** open-area multiplier at a height from the top (massing response) */
  mass: (yTop: number) => number;
  /** map the gradient position into the zones (sawtooth ↔ triangle by smoothing) */
  zoneT: (t: number) => number;
  /** largest open ratio allowed for a cell (ligament, safety cap) */
  cap: (yTop: number, span: number) => number;
  /** motif of a cell */
  motif: (x: number, y: number, t: number) => MotifKey;
  /** row count aligned to floors */
  rows: (r: number) => number;
  /** grid-rhythm variation after floor alignment */
  gv: number;
}

export function perfVx(ctx: Ctx): PerfVx | null {
  const S = ctx.S,
    vx = vxOf(S);
  if (!vx) return null;
  const P: ZoneProfile = zoneProfile(ctx),
    Z = P.zones,
    open = zoneValues(S, vx, P, OPEN),
    sm = vx.smooth;
  let gdir = S.gdir,
    gGain = 1;
  if (vx.pfOrient) {
    const top = Z[Z.length - 1].expo,
      bot = Z[0].expo,
      spread = Math.max(...Z.map((z) => z.expo)) - Math.min(...Z.map((z) => z.expo));
    // the screen gets denser where the sun lands; low east/west sun strengthens the gradient
    if (Math.abs(top - bot) > 0.02 || gdir === 'none') gdir = top >= bot ? 'top' : 'bottom';
    const lowSun = Math.abs(Math.sin((S.az * Math.PI) / 180));
    gGain = clamp(0.7 + 2 * spread + 0.3 * lowSun, 0.6, 1.6);
  }
  const n = Math.max(1, Math.round(vx.pfZones)),
    s = sm / 100,
    ligCap = (1 - vx.pfLig / 100) ** 2,
    t = Math.max(0.5, S.thick) / 1000,
    allow = STRENGTH_MPA[S.mat] / Math.max(1, vx.sfT),
    nf = Math.max(1, Math.round(S.h / 3.2));
  return {
    vx,
    gdir,
    gGain,
    mass: (yTop) =>
      vx.mass ? fieldAt(open, clamp(1 - yTop / Math.max(S.h, 1e-6), 0, 1), sm) / Math.max(S.open, 1e-6) : 1,
    zoneT: (g) => {
      if (n < 2) return g;
      const u = g * n,
        saw = u - Math.min(n - 1, Math.floor(u)),
        tri = 1 - Math.abs(2 * (u / 2 - Math.floor(u / 2)) - 1);
      return (1 - s) * saw + s * tri;
    },
    cap: (yTop, span) => {
      let c = ligCap;
      if (vx.pfSafe) {
        const z = Z[clamp(Math.floor((1 - yTop / Math.max(S.h, 1e-6)) * Z.length), 0, Z.length - 1)],
          a = clamp(span, 0.2, 1.5),
          etaMin = (0.287 * z.p * 1000 * a * a) / (t * t) / (allow * 1e6);
        c = Math.min(c, etaMin >= 1 ? 0.06 : (Math.PI / 4) * (1 - etaMin) ** 2);
      }
      return c;
    },
    motif: (x, y, g) =>
      vx.pfBlend > 0 && 0.5 * vn(S.seed, x * 0.5 + 7, y * 0.5) + 0.5 * g < vx.pfBlend / 100 ? vx.pfMotifB : S.motif,
    rows: (r) => {
      if (!vx.pfRhythm || S.panel) return r;
      const snapped = nf * Math.max(1, Math.round(r / nf));
      return Math.max(1, Math.round(r + ((snapped - r) * vx.pfRhythm) / 100));
    },
    gv: (S.gv / 100) * (1 - vx.pfRhythm / 100),
  };
}
