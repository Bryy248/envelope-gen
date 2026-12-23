// ML / optimizer golden cases, shared by the Node test (tolerance) and the Chrome runner (bit-exact).
// Each case mirrors one capture in record.mjs: fresh page load → scenario → seed → call → snapshot.
import { createCtx, type Ctx } from '../../src/core/context';
import { defaultParams, PRESETS } from '../../src/core/data/defaults';
import { computeDesign, scoreParams } from '../../src/core/evaluate';
import { parseEPW } from '../../src/core/climate/epw';
import { analyzeImage, luminance, matchImage, rgb2lab, segmentImage, imgSim } from '../../src/core/image/match';
import { boRun, MET, sensitivityRun } from '../../src/core/ml/doe';
import { gpFit, gpPred } from '../../src/core/ml/gp';
import { gmmRun } from '../../src/core/ml/gmm';
import { epwOutliers, isoForest } from '../../src/core/ml/isoforest';
import { kmeans1D, kmeansND } from '../../src/core/ml/kmeans';
import { knnRun } from '../../src/core/ml/knn';
import { lhs } from '../../src/core/ml/bo';
import { nsBest, nsgaRun } from '../../src/core/ml/nsga2';
import { jacobi, pcaItems, pcaRun } from '../../src/core/ml/pca';
import { calFitNumbers, mlStdReg, parseCalibration, ridgeRegress } from '../../src/core/ml/regression';
import { surPredict, surTrain } from '../../src/core/ml/surrogate';
import {
  compareAll,
  compareTypes,
  optimizeMetric,
  paretoSample,
  runOptimize,
  runOptimizeKinetic,
  shuffleMassing,
  shuffleSeed,
  type TuneMetric,
} from '../../src/core/optimize';
import { applyPoly, hull } from '../../src/core/geometry/basics';
import { csvStr, jsonStr } from '../../src/core/export/formats';
import { mulberry32 } from '../../src/lib/math';
import type { Pt } from '../../src/core/types';
import { applyScenario, diff, ser, snapS, type Scenario } from './scenario';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Golden = Record<string, any>;

const base: Scenario = { id: 'base', preset: null, type: 'perf', city: 0, az: 270 };

/** Fresh page load (defaults run once), then the scenario, then the seed. */
function prep(sc: Scenario, seed: number): Ctx {
  const ctx = createCtx(defaultParams());
  computeDesign(ctx);
  const S0 = JSON.parse(JSON.stringify({ ...ctx.S, epw: null, img: null, imgPend: null }));
  applyScenario(ctx, S0, sc);
  computeDesign(ctx);
  ctx.rng = mulberry32(seed);
  return ctx;
}
const snapAll = (ctx: Ctx) => ({ S: snapS(ctx.S), M: ser(ctx.M) });

export interface MlInputs {
  epwText: string;
  img: { w: number; h: number; rgb: number[] };
  calText: string;
}

export async function runMlGolden(g: Golden, inp: MlInputs, tol: number): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  const check = (name: string, actual: unknown, expected: unknown) => {
    const d = diff(actual, expected, tol, name, [], 8);
    if (d.length) out[name] = d;
  };
  const noBo = { useBo: false };

  let ctx = prep(base, 7);
  runOptimize(ctx, noBo);
  check('optPerf', snapAll(ctx), { S: g.optPerf.S, M: g.optPerf.M });

  ctx = prep(base, 7);
  runOptimize(ctx, { useBo: true });
  check('optPerfBo', snapAll(ctx), { S: g.optPerfBo.S, M: g.optPerfBo.M });

  ctx = prep({ ...base, preset: 4, type: 'kin' }, 7);
  runOptimizeKinetic(ctx, noBo);
  check('optKin', snapAll(ctx), { S: g.optKin.S, M: g.optKin.M });

  ctx = prep({ ...base, type: 'dsf' }, 7);
  runOptimize(ctx, noBo);
  check('optDsf', snapAll(ctx), { S: g.optDsf.S, M: g.optDsf.M });

  ctx = prep({ ...base, type: 'bipv', extra: { goal: 'day' } }, 9);
  runOptimize(ctx, noBo);
  check('optBipvGoal', snapAll(ctx), { S: g.optBipvGoal.S, M: g.optBipvGoal.M });

  ctx = prep(base, 11);
  compareTypes(ctx, noBo);
  check('cmpTypes', snapAll(ctx), { S: g.cmpTypes.S, M: g.cmpTypes.M });

  ctx = prep(base, 13);
  shuffleMassing(ctx);
  check('massShuf', snapAll(ctx), { S: g.massShuf.S, M: g.massShuf.M });

  ctx = prep(base, 17);
  shuffleSeed(ctx);
  check('shuf', snapAll(ctx), { S: g.shuf.S, M: g.shuf.M });

  for (const key of ['cooling', 'daylight', 'glare', 'wind', 'payback'] as TuneMetric[]) {
    ctx = prep(base, 19);
    optimizeMetric(ctx, key);
    check('metric_' + key, snapAll(ctx), { S: g['metric_' + key].S, M: g['metric_' + key].M });
  }
  ctx = prep({ ...base, preset: 4, type: 'kin' }, 19);
  optimizeMetric(ctx, 'cooling');
  check('metric_kin_cooling', snapAll(ctx), { S: g.metric_kin_cooling.S, M: g.metric_kin_cooling.M });

  // Insights
  ctx = prep(base, 23);
  const sens = await sensitivityRun(ctx);
  check(
    'sens.doe',
    sens.doe.rows.map((r) => ({ u: r.u, p: r.p, m: r.m })),
    g.sens.doe,
  );
  check('sens.oat', sens.oat, g.sens.oat);
  check(
    'sens.reg',
    MET.map(([k]) => ({
      k,
      ...mlStdReg(
        sens.doe.rows.map((r) => r.u),
        sens.doe.rows.map((r) => r.m[k]),
      ),
    })),
    g.sens.reg,
  );
  ctx.rng = mulberry32(29);
  const pca = pcaRun(pcaItems([], sens.doe.rows, true, ctx.S), 3, ctx.rng)!;
  check(
    'pca',
    { pc: pca.pc, asg: pca.asg, vals: pca.E.vals, ord: pca.ord, cols: pca.cols.map((c) => c.n) },
    {
      pc: g.pca.pc,
      asg: g.pca.asg,
      vals: g.pca.vals,
      ord: g.pca.ord,
      cols: g.pca.cols,
    },
  );

  ctx = prep(base, 31);
  const bo = await boRun(ctx, 6);
  check(
    'bo',
    { X: bo.X, y: bo.y, P: bo.P, hist: bo.hist, bi: bo.bi, nextU: bo.nextU, ls: bo.model.ls, nz: bo.model.nz },
    {
      X: g.bo.X,
      y: g.bo.y,
      P: g.bo.P,
      hist: g.bo.hist,
      bi: g.bo.bi,
      nextU: g.bo.nextU,
      ls: g.bo.ls,
      nz: g.bo.nz,
    },
  );

  ctx = prep(base, 37);
  const ns = await nsgaRun(ctx);
  check(
    'nsga',
    {
      pop: ns.pop.map((p) => ({ u: p.u, f: p.f, rank: p.rank, cd: p.cd })),
      front: ns.front.length,
      best: nsBest(ns.front, 50, 50, 50),
    },
    { pop: g.nsga.pop, front: g.nsga.front, best: g.nsga.best },
  );

  ctx = prep(base, 41);
  const knn = await knnRun(ctx, 4);
  check(
    'knn',
    {
      rows: knn.rows.map((r) => ({ i: r.i, dist: r.dist, sim: r.sim })),
      nb: knn.nb.map((r) => ({ i: r.i, motif: r.motif, open: r.open })),
      sm: knn.sm,
      so: knn.so,
    },
    g.knn,
  );

  ctx = prep(base, 43);
  const sur = await surTrain(ctx, null);
  check(
    'sur',
    {
      err: sur.sur.err,
      pred: surPredict(sur.sur, ctx.S),
      ls: Object.fromEntries(Object.entries(sur.sur.mods).map(([k, m]) => [k, [m.ls, m.nz]])),
    },
    g.sur,
  );

  ctx = prep(base, 47);
  check('par', await paretoSample(ctx, 36), g.par);

  ctx = prep(base, 53);
  const rows = await compareAll(ctx);
  check(
    'cmpAll',
    rows.map((r) => ({ T: r.T, sc: r.sc, p: r.p, ottv: r.m.ottv, sDA: r.m.sDA, cost: r.m.cost })),
    g.cmpAll,
  );
  check('cmpAll_after', snapAll(ctx), { S: g.cmpAll_after.S, M: g.cmpAll_after.M });

  // Image pipeline
  ctx = prep(base, 59);
  {
    const { w, h } = inp.img,
      rgb = Uint8ClampedArray.from(inp.img.rgb),
      L = luminance(rgb, w, h);
    ctx.S.img = { w, h, L, rgb, K: segmentImage(L, ctx.S.segk) };
    analyzeImage(ctx.S);
    ctx.rng = mulberry32(59);
    matchImage(ctx, false);
    computeDesign(ctx);
    const I = ctx.S.img!;
    check(
      'image',
      {
        desc: ser(I.desc),
        matRank: I.matRank,
        panel: I.panel,
        K: Array.from(I.K),
        mask: Array.from(I.mask!),
        sim: imgSim(ctx.S, ctx.B!),
        ...snapAll(ctx),
      },
      {
        desc: g.image.desc,
        matRank: g.image.matRank,
        panel: g.image.panel,
        K: g.image.K,
        mask: g.image.mask,
        sim: g.image.sim,
        S: g.image.S,
        M: g.image.M,
      },
    );
    const gm = gmmRun(I.L, I.w, I.h, ctx.S.segk);
    check('gmm', { mu: gm.G.mu, lab: Array.from(gm.G.lab), rank: gm.rank }, g.gmm);
    ctx.rng = mulberry32(61);
    check('imageScore', scoreParams(ctx, { open: 33, motif: 'circle' }), g.imageScore);
  }

  // EPW, hourly, outliers
  ctx = prep(base, 67);
  {
    const S = ctx.S;
    S.epw = parseEPW(inp.epwText);
    S.lat = S.epw.lat;
    S.lon = S.epw.lon;
    S.wauto = true;
    computeDesign(ctx);
    const e = S.epw;
    check(
      'epw',
      {
        name: e.name,
        lat: e.lat,
        lon: e.lon,
        tz: e.tz,
        ghiA: e.ghiA,
        wdp: e.wdp,
        wsm: e.wsm,
        E50: e.E50,
        n: e.d.length,
        d0: e.d.slice(0, 30),
        d4000: e.d.slice(4000, 4030),
        M: ser(ctx.M),
        S: snapS(S),
      },
      g.epw,
    );
    S.hourly = true;
    computeDesign(ctx);
    check('epwHourly', { M: ser(ctx.M) }, { M: g.epwHourly.M });
    const jt = jsonStr(ctx),
      ct = csvStr(ctx);
    if (tol === 0) {
      if (jt !== g.epwHourly.ex.json) out['epwHourly.json'] = ['not byte-identical'];
      if (ct !== g.epwHourly.ex.csv) out['epwHourly.csv'] = ['not byte-identical'];
    }
    Object.assign(S, { ftype: 'kin' }, JSON.parse(JSON.stringify(PRESETS[4][1])));
    S.hourly = true;
    computeDesign(ctx);
    check('epwKinHourly', { M: ser(ctx.M) }, { M: g.epwKinHourly.M });
    ctx.rng = mulberry32(71);
    const o = epwOutliers(S.epw, ctx.rng);
    const m = /(\d+) hours flagged \((\d+) rows have/.exec(g.outliers as string)!;
    check('outliers', { n: o.n, flagged: o.flagged, extreme: o.extreme }, { n: 8760, flagged: +m[1], extreme: +m[2] });
  }

  // Calibration
  {
    const rows = parseCalibration(inp.calText),
      c = calFitNumbers(
        rows.map((r) => r[0]),
        rows.map((r) => r[1]),
      );
    const note = `Calibration measured ≈ ${c.a.toFixed(2)} + ${c.b.toFixed(3)} × model · R² ${c.r2.toFixed(2)} · RMSE ${c.rmse.toFixed(2)} (n=${rows.length}).`;
    if (!(g.calib as string).startsWith(note)) out.calib = [note + ' vs ' + g.calib];
  }

  // Primitives
  {
    const rng79 = mulberry32(79);
    const pts = Array.from({ length: 40 }, (_v, i) => [Math.sin(i) * 3 + (i % 3) * 4, Math.cos(i * 1.7) * 2 + (i % 3)]);
    const km = kmeansND(pts, 3, 4, rng79);
    const L = lhs(10, 3, mulberry32(83));
    const X = L.map((r) => r.slice()),
      y = X.map((r) => Math.sin(r[0] * 3) + r[1] * r[1] - 0.5 * r[2]);
    const gp = gpFit(X, y);
    const pred = [
      [0.2, 0.4, 0.6],
      [0.9, 0.1, 0.5],
    ].map((u) => gpPred(gp, u));
    const iso = isoForest(pts, 20, 16, mulberry32(89));
    const J = jacobi([
      [4, 1, 0.5],
      [1, 3, 0.2],
      [0.5, 0.2, 2],
    ]);
    const rr = ridgeRegress(
      [
        [1, 0.1, 0.2],
        [1, 0.5, 0.9],
        [1, 0.8, 0.3],
        [1, 0.3, 0.7],
      ],
      [1, 2, 1.5, 1.8],
      0.5,
    );
    const k1 = kmeans1D([0.1, 0.15, 0.5, 0.52, 0.9, 0.95, 0.3], 3, 10);
    const lab = rgb2lab(120, 60, 200);
    const hl = hull([
      [0, 0],
      [2, 0],
      [1, 1],
      [2, 2],
      [0, 2],
      [1, 0.5],
    ]);
    check(
      'prim',
      {
        km: { asg: km.asg, C: km.C, inertia: km.inertia },
        L,
        gp: { ls: gp.ls, nz: gp.nz, ll: gp.ll },
        pred,
        iso,
        J,
        rr,
        k1,
        lab,
        hl,
      },
      g.prim,
    );
  }
  {
    const c2 = prep(base, 1);
    const V3 = [
      [0, 0, 0],
      [12, 0, 0],
      [12, 9, 0],
      [6, 12, 0],
      [0, 9, 0],
      [0, 0, 5],
      [12, 9, 5],
    ];
    const H = hull(V3.map((v) => [v[0], -v[1]] as Pt));
    applyPoly(c2.S, H);
    check('objImport', { polyN: c2.S.polyN, w: c2.S.w, h: c2.S.h }, g.objImport);
  }
  return out;
}
