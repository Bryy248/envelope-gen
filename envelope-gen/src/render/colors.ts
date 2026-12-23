// Per-cell colours for every overlay mode, shared by the 2D elevation and the 3D model.
// Legacy `matCol`, `cellCol`, `FV`, `colOf`, `XL[k].col`.
import { clamp, R } from '../lib/math';
import type { Ctx } from '../core/context';
import { MATERIALS } from '../core/data/tables';
import { nearCell } from '../core/geometry/typology';
import { layerColor, OK_COLOR, WORST_COLORS, worstOf, type LayerKey } from '../core/physics/layers';
import { greenRet, nFl } from '../core/physics/typology';
import { heatCol, heatVal, runoffCol, runoffVal, windVal } from '../core/physics/wind';
import type { Cell } from '../core/types';
import type { OverlayMode } from '../state/view';

export const matCol = (ctx: Ctx, c: { x: number; y: number }): string => {
  const S = ctx.S;
  if (S.mat2 === 'none') return MATERIALS[S.mat][4];
  const t = S.msplit / 100,
    side = S.msplitDir === 'h' ? c.x / S.w : c.y / S.h;
  return side < t ? MATERIALS[S.mat][4] : MATERIALS[S.mat2][4];
};

const LAYER_MODES = new Set<OverlayMode>(['daylight', 'glare', 'sky', 'shadow', 'surface', 'pressure', 'carbon']);

export function cellCol(ctx: Ctx, c: Cell, kind: OverlayMode): string {
  if (kind === 'worst') return c.out ? OK_COLOR : WORST_COLORS[worstOf(ctx, c) as LayerKey] || OK_COLOR;
  if (LAYER_MODES.has(kind)) return layerColor(ctx, kind as LayerKey, c);
  if (kind === 'heat') return heatCol(heatVal(ctx, c));
  if (kind === 'wind') return heatCol(windVal(ctx, c));
  return runoffCol(runoffVal(ctx, c));
}

const rowv = (ctx: Ctx, n: string) => {
  const r = ctx.M && ctx.M.fx && ctx.M.fx.rows.find((x) => x[0].startsWith(n));
  return r ? r[1] : 0;
};
/** Origami opening at the current design sun (v5 `eoNow`). */
export const eoNow = (ctx: Ctx): number => {
  const S = ctx.S,
    SUN = ctx.SUN;
  if (!S.orAdapt) return S.orOpen / 100;
  const inc = SUN && SUN.al > 0 ? Math.max(0, Math.cos(SUN.az - S.az * R)) * Math.cos(SUN.al) : 0;
  return clamp(1 - 0.95 * inc, 0.05, 1);
};

export interface FvElement {
  x?: number;
  y?: number;
  c?: [number, number];
  k?: string;
  d?: number;
  p?: [number, number][];
  sx?: number;
  sy?: number;
}

/** Heat / wind / runoff index of a typology element. Legacy `FV` (v5). Non heat/wind kinds use the runoff branch. */
export function typologyValue(ctx: Ctx, T: string, el: FvElement, kd: OverlayMode): number {
  const S = ctx.S,
    B = ctx.B!;
  const x = el.c ? el.c[0] : el.x!,
    y = el.c ? el.c[1] : el.y!,
    c = nearCell(B, x, y);
  if (!c) return 0.5;
  const H = S.h,
    oa = B.oavg != null ? B.oavg : 0.4,
    k = el.k || '',
    hB = heatVal(ctx, c),
    wB = windVal(ctx, c),
    rB = runoffVal(ctx, c),
    fh = H / nFl(S);
  if (kd === 'heat') {
    switch (T) {
      case 'dsf': {
        if (k === 'dmp') return 0.12 + 0.25 * (1 - S.dsfTop / 100);
        const vent = rowv(ctx, 'Solar heat vented') / 100,
          rise = S.dsfVent === 'multi' ? 1 - y / H : 1 - (y % fh) / fh;
        return clamp(hB * (1 - 0.5 * vent) + 0.35 * rise * (1 - 0.6 * vent), 0, 1);
      }
      case 'bipv':
        return clamp(0.5 + 0.5 * hB - S.bvEff / 100, 0, 1);
      case 'origami':
        return clamp(hB * (1 - 0.55 * (1 - eoNow(ctx))), 0, 1);
      case 'green':
        return clamp(
          hB * (1 - 0.6 * (1 - Math.exp((-0.68 * S.grLAI * S.grCan) / 100))) * (1 - (0.3 * S.grIrr) / 100),
          0,
          1,
        );
      case 'eggcrate':
        return clamp(hB * (1.1 - 0.7 * (el.d || S.egDepth / 100)), 0, 1);
      case 'etfe':
        return clamp(((hB * rowv(ctx, 'Solar transmission')) / 100) * 1.4, 0, 1);
    }
  } else if (kd === 'wind') {
    const p = wB * 2 - 0.9;
    let q = p;
    switch (T) {
      case 'dsf':
        q = k === 'dmp' ? p * 1.2 : (p / Math.max(0.2, 1 - 0.6 * oa)) * 0.95;
        break;
      case 'bipv':
        q = p * (1 + 0.6 * Math.sin(S.bvTilt * R));
        break;
      case 'origami':
        q = p * (1 + (0.5 * S.orDepth) / 100);
        break;
      case 'green':
        q = p * (1 - 0.45 * (1 - Math.exp((-0.68 * S.grLAI * S.grCan) / 100)));
        break;
      case 'eggcrate': {
        const a = S.egDepth / (S.mod * 100);
        q = p * (1 - (0.35 * a) / (a + 1));
        break;
      }
      case 'etfe':
        q = p - (0.175 * (S.etPa - 200)) / 400;
    }
    return clamp((q + 0.9) / 2, 0, 1);
  } else {
    switch (T) {
      case 'dsf':
        return clamp(rB * 0.3 + 0.9 * Math.pow(clamp(y / H, 0, 1), 1.3), 0, 1);
      case 'bipv':
        return clamp(rB * 0.5 + 0.5 * (1 - Math.exp(-S.bvTilt / 25)) * (0.4 + 0.6 * clamp(y / H, 0, 1)), 0, 1);
      case 'origami':
        return clamp(rB * 0.6 + 0.45 * (1 - eoNow(ctx)), 0, 1);
      case 'green':
        return clamp(rB * (1 - greenRet(S) / 100) + 0.05, 0, 1);
      case 'eggcrate': {
        const hz = el.p ? el.p[0][1] === el.p[1][1] : (el.sx || 0) > (el.sy || 0) * 3;
        return clamp(hz ? 0.45 + 0.4 * rB : 0.15 + 0.3 * rB, 0, 1);
      }
      case 'etfe': {
        let fr = 0.5;
        if (el.p && el.p.length > 3) fr = (y - el.p[0][1]) / Math.max(1e-6, el.p[2][1] - el.p[0][1]);
        else {
          const L = clamp(S.mod * 2.5, 1, 2.5),
            h = H / Math.max(1, Math.round(H / L));
          fr = (y % h) / h;
        }
        return clamp(rB * 0.4 + 0.6 * clamp(fr, 0, 1), 0, 1);
      }
    }
  }
  return 0.5;
}
export const typologyColor = (v: number, kd: OverlayMode): string => (kd === 'runoff' ? runoffCol(v) : heatCol(v));
