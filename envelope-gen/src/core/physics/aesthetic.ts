// Aesthetic score: box-counting fractal dimension, area-entropy perplexity and massing harmony. Legacy `aestheticOf`.
import { clamp } from '../../lib/math';
import { bbox, inPoly, parea, poly } from '../geometry/basics';
import type { AestheticResult, Build, DesignParams } from '../types';

export function aestheticOf(S: DesignParams, Bt: Build): AestheticResult {
  const N = 32,
    P = poly(S),
    W = S.w,
    Hh = S.h,
    bb = Bt.sh.map((q) => bbox(q));
  const solid = new Uint8Array(N * N);
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const x = ((i + 0.5) / N) * W,
        y = ((j + 0.5) / N) * Hh;
      const inF = P ? inPoly(x, y, P) : true;
      let hit = false;
      if (inF)
        for (let k = 0; k < bb.length && !hit; k++) {
          const q = bb[k];
          if (x < q[0] || x > q[2] || y < q[1] || y > q[3]) continue;
          if (inPoly(x, y, Bt.sh[k])) hit = true;
        }
      solid[j * N + i] = inF && (Bt.kin ? hit : !hit) ? 1 : 0;
    }
  const bnd: [number, number][] = [];
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      if (!solid[j * N + i]) continue;
      const nb: [number, number][] = [
        [i - 1, j],
        [i + 1, j],
        [i, j - 1],
        [i, j + 1],
      ];
      if (nb.some(([a, b]) => a < 0 || b < 0 || a >= N || b >= N || !solid[b * N + a])) bnd.push([i, j]);
    }
  const Ls: number[] = [],
    Ys: number[] = [];
  [2, 4, 8, 16, 32].forEach((s) => {
    const set = new Set<string>();
    bnd.forEach(([i, j]) => set.add(Math.floor(i / s) + ',' + Math.floor(j / s)));
    if (set.size) {
      Ls.push(Math.log(1 / s));
      Ys.push(Math.log(set.size));
    }
  });
  let D = 1.5;
  if (Ls.length >= 2) {
    const n = Ls.length,
      mx = Ls.reduce((a, b) => a + b) / n,
      my = Ys.reduce((a, b) => a + b) / n;
    let num = 0,
      den = 0;
    for (let k = 0; k < n; k++) {
      num += (Ls[k] - mx) * (Ys[k] - my);
      den += (Ls[k] - mx) ** 2;
    }
    if (den) D = num / den;
  }
  const ar = Bt.sh.map(parea),
    mxA = Math.max(1e-9, ...ar),
    bins = new Array<number>(8).fill(0);
  ar.forEach((a) => bins[Math.min(7, Math.floor((a / mxA) * 8))]++);
  const tot = ar.length || 1;
  let H = 0;
  bins.forEach((c) => {
    if (c) {
      const pr = c / tot;
      H -= pr * Math.log2(pr);
    }
  });
  const PP = Math.pow(2, H);
  const mass =
      (Math.abs(S.taper) +
        Math.abs(S.twist) +
        Math.abs(S.shear) +
        S.setback +
        S.chamfer +
        Math.abs(S.bow) / 2 +
        S.wave / 2) /
      200,
    rhythm = 1 - S.gv / 200,
    harm = clamp(0.5 * (1 - mass) + 0.5 * rhythm, 0, 1);
  const sD = Math.exp(-Math.pow((D - 1.65) / 0.25, 2)),
    sP = Math.exp(-Math.pow((PP - 6) / 4, 2)),
    score = 0.5 * sD + 0.3 * sP + 0.2 * harm;
  return { D, PP, harm, sD, sP, score };
}
