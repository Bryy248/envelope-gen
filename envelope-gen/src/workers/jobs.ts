// Heavy jobs, runnable in the worker or (fallback) on the main thread. Pure: input params in, new params + data out.
import { createCtx, type Box6, type LayerTargets } from '../core/context';
import { computeDesign } from '../core/evaluate';
import { fixMetric, type FixMetric, type FixResult } from '../core/fixMetric';
import { buildCatalog, type CatalogEntry } from '../core/catalog';
import { optimizeComponents, type CompGoal, type CompLimits, type CompOptResult } from '../core/componentOpt';
import { analyzePrecedent, type PixelLabel, type PrecedentResult } from '../core/image/precedent';
import { analyzeImage, matchImage } from '../core/image/match';
import { boRun, sensitivityRun, type BoState, type Doe, type Sensitivity } from '../core/ml/doe';
import { epwOutliers, type OutlierResult } from '../core/ml/isoforest';
import { knnRun, type KnnResult } from '../core/ml/knn';
import { nsgaRun, type NsgaResult } from '../core/ml/nsga2';
import { surTrain, type Surrogate } from '../core/ml/surrogate';
import {
  compareAll,
  compareTypes,
  optimizeMetric,
  paretoSample,
  runOptimize,
  runOptimizeKinetic,
  shuffleMassing,
  shuffleSeed,
  type CompareAllRow,
  type ParetoPoint,
  type TuneMetric,
} from '../core/optimize';
import { packBuild, packMetrics, type PackedMetrics } from '../core/serialize';
import { compareVariation, runOptimizeVx, type VxCompareRow } from '../core/variation/optimize';
import { autoMixed } from '../core/variation/mixed';
import { sweetSpots, type SweetResult } from '../core/sweetSpot';
import type { FacadeType } from '../core/data/tables';
import type { Build, DesignParams, ImageState, SunPos } from '../core/types';
import { mulberry32 } from '../lib/math';

export type Job =
  | { kind: 'compute' }
  | { kind: 'optimize'; useBo: boolean; allMat?: boolean; lockMat?: boolean }
  | { kind: 'kinetic'; useBo: boolean; allMat?: boolean; lockMat?: boolean }
  | { kind: 'compareTypes'; useBo: boolean }
  | { kind: 'massShuffle' }
  | { kind: 'seedShuffle' }
  | { kind: 'metric'; key: TuneMetric }
  | { kind: 'compareAll' }
  | { kind: 'pareto'; n: number }
  | { kind: 'sensitivity' }
  | { kind: 'bo'; nIt: number }
  | { kind: 'nsga' }
  | { kind: 'knn'; k: number }
  | { kind: 'surrogate'; doe: Doe | null }
  | { kind: 'matchImage'; useBo: boolean }
  | { kind: 'outliers' }
  | { kind: 'fix'; key: FixMetric; target: number; maxRounds: number; protect: boolean }
  | { kind: 'precedent'; labels: Record<number, PixelLabel>; floorH: number }
  | { kind: 'optComponents'; goal: CompGoal; limits: CompLimits; maxRounds: number; protect: boolean }
  | { kind: 'catalog' }
  | { kind: 'vxOptimize' }
  | { kind: 'vxCompare'; other: FacadeType | null }
  | { kind: 'mixed' }
  | { kind: 'sweetSpot' };

export interface JobInput {
  S: DesignParams;
  osm: { boxes: Box6[]; src: string };
  xt: LayerTargets;
  seed?: number | null;
}

export interface Computed {
  B: Build;
  M: PackedMetrics;
  SUN: SunPos;
}

export interface JobOutput {
  /** params after the job (without epw/img payloads); undefined when the job does not change the design */
  S?: DesignParams;
  img?: ImageState | null;
  result?: Computed;
  message?: string;
  compareAll?: CompareAllRow[];
  pareto?: ParetoPoint[];
  sensitivity?: Sensitivity;
  bo?: BoState;
  nsga?: NsgaResult;
  knn?: KnnResult;
  surrogate?: { sur: Surrogate; doe: Doe };
  outliers?: OutlierResult;
  fix?: FixResult;
  precedent?: PrecedentResult;
  compOpt?: CompOptResult;
  catalog?: CatalogEntry[];
  vxCompare?: VxCompareRow[];
  /** #012 */
  sweet?: SweetResult;
}

/** `data` carries live points for jobs that chart their progress (fix). */
export type Progress = (fraction: number, message?: string, data?: unknown) => void;

/** Expected physics evaluations per job, for progress bars. */
const EXPECTED: Partial<Record<Job['kind'], number>> = {
  optimize: 37,
  kinetic: 43,
  compareTypes: 84,
  massShuffle: 9,
  seedShuffle: 5,
  metric: 38,
  compareAll: 129,
  sensitivity: 130,
  nsga: 181,
  surrogate: 70,
  vxOptimize: 22,
  vxCompare: 30,
};

export async function runJob(job: Job, input: JobInput, progress: Progress): Promise<JobOutput> {
  const ctx = createCtx(
    { ...input.S, ov: { ...input.S.ov } },
    input.seed != null ? mulberry32(input.seed) : Math.random,
  );
  ctx.osm = { boxes: input.osm.boxes.map((b) => [...b] as Box6), src: input.osm.src };
  ctx.xt = input.xt;
  computeDesign(ctx);
  const expected =
    job.kind === 'pareto'
      ? job.n
      : job.kind === 'bo'
        ? 9 + job.nIt
        : job.kind === 'knn'
          ? job.k * 17
          : job.kind === 'fix'
            ? 0
            : EXPECTED[job.kind] || 0;
  let calls = 0;
  if (expected) ctx.onCalc = () => progress(Math.min(0.99, ++calls / expected));
  const o = { onProgress: (m: string, f: number) => progress(f, m) };
  const done = (extra: Partial<JobOutput> = {}): JobOutput => ({
    S: { ...ctx.S, epw: null, img: null, imgPend: null },
    result: ctx.B && ctx.M ? { B: packBuild(ctx.B), M: packMetrics(ctx.M), SUN: ctx.SUN } : undefined,
    ...extra,
  });
  switch (job.kind) {
    case 'compute':
      return done();
    case 'optimize':
      return done({ message: runOptimize(ctx, { useBo: job.useBo, allMat: job.allMat, lockMat: job.lockMat }) });
    case 'kinetic':
      return done({ message: runOptimizeKinetic(ctx, { useBo: job.useBo, allMat: job.allMat, lockMat: job.lockMat }) });
    case 'compareTypes':
      return done({ message: compareTypes(ctx, { useBo: job.useBo }) });
    case 'vxOptimize':
      return done({ message: runOptimizeVx(ctx) });
    case 'mixed':
      ctx.onCalc = undefined;
      return done({ message: autoMixed(ctx, undefined, (f) => progress(Math.min(0.99, f), 'Trying types per zone…')) });
    case 'vxCompare':
      return {
        vxCompare: compareVariation(ctx, job.other, (S) => {
          const c = createCtx({ ...S, ov: { ...S.ov } }, ctx.rng);
          c.osm = ctx.osm;
          c.xt = ctx.xt;
          return c;
        }),
      };
    case 'massShuffle':
      return done({ message: shuffleMassing(ctx) });
    case 'seedShuffle':
      return done({ message: shuffleSeed(ctx) });
    case 'metric':
      return done({ message: optimizeMetric(ctx, job.key) });
    case 'compareAll':
      // Metrics carry a closure (df); pack them so they survive structured clone.
      return {
        compareAll: (await compareAll(ctx, o)).map((r) => ({
          ...r,
          m: packMetrics(r.m) as unknown as CompareAllRow['m'],
        })),
      };
    case 'pareto':
      return { pareto: await paretoSample(ctx, job.n, o) };
    case 'sweetSpot':
      return { sweet: await sweetSpots(ctx, {}, o) };
    case 'sensitivity':
      return { sensitivity: await sensitivityRun(ctx, o) };
    case 'bo':
      return { bo: await boRun(ctx, job.nIt, o) };
    case 'nsga':
      return { nsga: await nsgaRun(ctx, o) };
    case 'knn':
      return { knn: await knnRun(ctx, job.k, o) };
    case 'surrogate':
      return { surrogate: await surTrain(ctx, job.doe, o) };
    case 'matchImage': {
      if (!ctx.S.img) return { message: 'Load an image first.' };
      analyzeImage(ctx.S);
      progress(0.2, 'Matching motif and material to the image…');
      const msg = matchImage(ctx, job.useBo) || 'Image analysed.';
      const img = ctx.S.img;
      computeDesign(ctx);
      return { ...done({ message: msg }), img };
    }
    case 'fix': {
      const max = job.maxRounds * 36;
      const fix = fixMetric(ctx, {
        key: job.key,
        target: job.target,
        maxRounds: job.maxRounds,
        protect: job.protect,
        onEval: (p) => progress(Math.min(0.99, (p.i + 1) / max), 'Round ' + p.round + ' of ' + job.maxRounds, p),
      });
      return done({ fix, message: fix.message });
    }
    case 'precedent': {
      const src = ctx.S.imgPend ?? ctx.S.img;
      if (!src) return { message: 'Load a photo first.' };
      progress(0.1, 'Reading the facade structure…');
      const r = analyzePrecedent(src.hi ?? src, { labels: job.labels, floorH: job.floorH, S: ctx.S });
      progress(0.7, 'Rebuilding the facade…');
      Object.assign(ctx.S, {
        w: +r.w.toFixed(2),
        h: +r.h.toFixed(2),
        polyN: null,
        mat: r.mat,
        components: r.components,
        ov: {},
      });
      computeDesign(ctx);
      const kept = r.elements.map((e) => e.kind.toLowerCase()).join(', ');
      return done({
        precedent: r,
        message: `Rebuilt from the photo: ${kept}. Front-view match: openings ${(r.iou * 100).toFixed(0)} %, colour ΔE ${r.dE.toFixed(1)}.`,
      });
    }
    case 'optComponents': {
      const max = job.maxRounds * 24;
      const r = optimizeComponents(ctx, {
        goal: job.goal,
        limits: job.limits,
        maxRounds: job.maxRounds,
        protect: job.protect,
        onEval: (p) => progress(Math.min(0.99, (p.i + 1) / max), 'Round ' + p.round, p),
      });
      ctx.S.components = r.components;
      computeDesign(ctx);
      return done({
        compOpt: r,
        message:
          r.status === 'improved'
            ? 'Facade components optimised.'
            : 'The components are already near their best for this goal.',
      });
    }
    case 'catalog':
      return {
        catalog: await buildCatalog(ctx, { onProgress: (m, f) => progress(Math.min(0.99, f), 'Best design for ' + m) }),
      };
    case 'outliers':
      if (!ctx.S.epw) return { message: 'Load a .epw weather file first.' };
      return { outliers: epwOutliers(ctx.S.epw, ctx.rng) };
  }
}
