// Put a result patch (Insights analyses, #012 sweet spots) on the facade and say what changed, in a toast. Shared so
// the Design page does not load the Insights code.
import { GLAZING, MATERIALS, MOTIFS, type GlazingKey, type MaterialKey } from '../core/data/tables';
import { mlParams, TYML } from '../core/ml/doe';
import type { DesignParams } from '../core/types';
import { change } from './actions';
import { useDesign, useUi } from './stores';

/** Labels and ranges of every parameter an analysis can write (both base types plus the typology keys). */
export const PARAM_INFO: Record<string, { label: string; span: number }> = Object.fromEntries(
  [
    ...mlParams({ ftype: 'perf' } as DesignParams),
    ...mlParams({ ftype: 'kin' } as DesignParams),
    ...Object.values(TYML).flat(),
  ].map(([k, lo, hi, l]) => [k, { label: l || k, span: hi - lo }]),
);
PARAM_INFO.motif = { label: 'Motif', span: 0 };
// #012: sweet spots also change the material, glass and the shading accessories
PARAM_INFO.mat = { label: 'Material', span: 0 };
PARAM_INFO.glz = { label: 'Glass', span: 0 };
PARAM_INFO.oh = { label: 'Overhang', span: 150 };
PARAM_INFO.fin = { label: 'Fin spacing', span: 6 };
PARAM_INFO.finD = { label: 'Fin depth', span: 90 };
PARAM_INFO.pl = { label: 'Planter', span: 80 };

const fmtParam = (k: string, v: unknown) =>
  k === 'motif'
    ? (MOTIFS[v as keyof typeof MOTIFS]?.[0] ?? String(v))
    : k === 'mat'
      ? (MATERIALS[v as MaterialKey]?.[0] ?? String(v))
      : k === 'glz'
        ? (GLAZING[v as GlazingKey]?.n ?? String(v))
        : typeof v === 'number'
          ? String(+v.toFixed((PARAM_INFO[k]?.span ?? 100) <= 20 ? 1 : 0))
          : String(v);

/** Keys of `patch` that differ from the current design (numbers within 0.5 % of their range count as equal). */
export function changedKeys(patch: Record<string, unknown>): string[] {
  const S = useDesign.getState().params as unknown as Record<string, unknown>;
  return Object.keys(patch).filter((k) => {
    const a = patch[k],
      b = S[k];
    if (typeof a === 'number' && typeof b === 'number')
      return Math.abs(a - b) > 0.005 * (PARAM_INFO[k]?.span || Math.max(1, Math.abs(b)));
    return a !== b;
  });
}

/**
 * Put an analysis result on the facade and say what changed, in a toast that stays visible on the Design page.
 * Returns the message, or null when the design already matches (nothing is recorded in the undo history then).
 */
export function applyFromInsights(source: string, patch: Record<string, unknown>): string | null {
  const keys = changedKeys(patch);
  if (!keys.length) {
    useUi.getState().toast(`${source}: your design already matches this result, so nothing changed.`, 'warn');
    return null;
  }
  const S = useDesign.getState().params as unknown as Record<string, unknown>,
    parts = keys.map((k) => `${PARAM_INFO[k]?.label ?? k} ${fmtParam(k, S[k])} → ${fmtParam(k, patch[k])}`),
    what = parts.slice(0, 4).join(', ') + (parts.length > 4 ? ` and ${parts.length - 4} more` : ''),
    msg = `${source} applied: ${what}. Undo reverts it.`;
  change(patch as Partial<DesignParams>);
  useUi.getState().toast(msg);
  return msg;
}
