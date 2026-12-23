// Structured-clone-safe transport of results between the worker and the main thread.
// Metrics carry one closure, `df(x)` (daylight factor vs depth). It is rebuilt bit-exactly from df(0) and M.head:
// df(x) = Dpf(block)·exp(−x/Lc) with Lc = 2.2·max(0.3, head − 0.76), and df(0) = Dpf(block)·exp(−0) = Dpf(block).
import type { Build, DesignParams, Metrics } from './types';

export type PackedMetrics = Omit<Metrics, 'df'> & { dfA: number };

export function packMetrics(M: Metrics): PackedMetrics {
  const { df, ...rest } = M;
  return { ...rest, dfA: df(0) };
}

export function unpackMetrics(P: PackedMetrics): Metrics {
  const { dfA, ...rest } = P;
  const Lc = 2.2 * Math.max(0.3, P.head - 0.76);
  return { ...rest, df: (x: number) => dfA * Math.exp(-x / Lc) } as Metrics;
}

/** Build without per-cell caches (they are recomputed on demand). */
export function packBuild(B: Build): Build {
  return { ...B, _a: undefined, _xs: undefined, cells: B.cells.map((c) => ({ ...c, _x: undefined })) };
}

/** Params safe to persist (no image pixels, no EPW rows). Legacy `{...S, img:null, epw:null}`. */
export const persistableParams = (S: DesignParams): DesignParams => ({
  ...S,
  img: null,
  epw: null,
  imgPend: null,
  kplay: false,
});
