// Multi-objective genetic search (energy, daylight, cost). Legacy `nds`, `nsgaRun`, `nsBest`.
import { clamp } from '../../lib/math';
import type { Ctx } from '../context';
import { evalFull, type EvalSummary } from '../evaluate';
import type { DesignParams } from '../types';
import { denorm, lhs, type ParamRange } from './bo';
import { checkAbort, mlParams, type JobOptions } from './doe';

export interface Individual {
  u: number[];
  p: Record<string, number>;
  m: EvalSummary;
  f: number[];
  rank?: number;
  cd?: number;
}

/** Non-dominated sort with crowding distance (mutates rank/cd). Legacy `nds`. */
export function nds(pop: { f: number[]; rank?: number; cd?: number }[]): number[][] {
  const n = pop.length,
    dom: number[][] = pop.map(() => []),
    cnt = new Array<number>(n).fill(0),
    fr: number[][] = [[]];
  const dm = (a: { f: number[] }, b: { f: number[] }) =>
    a.f.every((v, i) => v <= b.f[i]) && a.f.some((v, i) => v < b.f[i]);
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      if (dm(pop[i], pop[j])) dom[i].push(j);
      else if (dm(pop[j], pop[i])) cnt[i]++;
    }
  for (let i = 0; i < n; i++)
    if (!cnt[i]) {
      pop[i].rank = 0;
      fr[0].push(i);
    }
  let r = 0;
  while (fr[r].length) {
    const nx: number[] = [];
    fr[r].forEach((i) =>
      dom[i].forEach((j) => {
        if (--cnt[j] === 0) {
          pop[j].rank = r + 1;
          nx.push(j);
        }
      }),
    );
    r++;
    fr.push(nx);
  }
  fr.pop();
  fr.forEach((f) => {
    f.forEach((i) => (pop[i].cd = 0));
    for (let o = 0; o < pop[0].f.length; o++) {
      const s = f.slice().sort((a, b) => pop[a].f[o] - pop[b].f[o]);
      pop[s[0]].cd = pop[s[s.length - 1]].cd = 1e9;
      const rg = pop[s[s.length - 1]].f[o] - pop[s[0]].f[o] || 1;
      for (let i = 1; i < s.length - 1; i++) pop[s[i]].cd! += (pop[s[i + 1]].f[o] - pop[s[i - 1]].f[o]) / rg;
    }
  });
  return fr;
}

export interface NsgaResult {
  keys: ParamRange[];
  pop: Individual[];
  front: Individual[];
  cur: EvalSummary;
}

/** NSGA-II, population 20, 8 generations. Legacy `nsgaRun`. */
export async function nsgaRun(ctx: Ctx, o?: JobOptions): Promise<NsgaResult> {
  const rng = ctx.rng;
  const keys = mlParams(ctx.S),
    d = keys.length,
    N = 20,
    G = 8,
    ev = (u: number[]): Individual => {
      const p = denorm(u, keys),
        m = evalFull(ctx, p as Partial<DesignParams>);
      return { u, p, m, f: [m.ottv, -m.sDA, m.cost] };
    };
  let pop = lhs(N, d, rng).map(ev);
  nds(pop);
  for (let g = 0; g < G; g++) {
    checkAbort(o);
    o?.onProgress?.(
      `NSGA-II generation ${g + 1}/${G} (population ${N}, ${(g + 1) * N + N} physics evaluations so far)…`,
      (g + 1) / (G + 1),
    );
    await o?.tick?.();
    const kids: Individual[] = [],
      tour = () => {
        const a = pop[Math.floor(rng() * N)],
          b = pop[Math.floor(rng() * N)];
        return a.rank! < b.rank! || (a.rank === b.rank && a.cd! > b.cd!) ? a : b;
      };
    while (kids.length < N) {
      const p1 = tour(),
        p2 = tour(),
        al = rng();
      const u = p1.u.map((v, i) => {
        let x = al * v + (1 - al) * p2.u[i];
        if (rng() < 1 / d + 0.1) x += (rng() + rng() - 1) * 0.25;
        return clamp(x, 0, 1);
      });
      kids.push(ev(u));
    }
    const all = pop.concat(kids),
      fr = nds(all);
    pop = [];
    for (const f of fr) {
      if (pop.length + f.length <= N) f.forEach((i) => pop.push(all[i]));
      else {
        f.sort((a, b) => all[b].cd! - all[a].cd!)
          .slice(0, N - pop.length)
          .forEach((i) => pop.push(all[i]));
        break;
      }
    }
    nds(pop);
  }
  const cur = evalFull(ctx, {});
  return { keys, pop, front: pop.filter((p) => p.rank === 0), cur };
}

/** Front member with the best weighted score. Legacy `nsBest`. */
export function nsBest(front: Individual[], wE: number, wD: number, wC: number): number {
  if (!front.length) return -1;
  const rg = (k: 'ottv' | 'sDA' | 'cost') => {
      const v = front.map((p) => p.m[k]);
      return [Math.min(...v), Math.max(...v)];
    },
    [o0, o1] = rg('ottv'),
    [s0, s1] = rg('sDA'),
    [c0, c1] = rg('cost');
  let bi = -1,
    bs = -1e9;
  front.forEach((p, i) => {
    const sc =
      wE * (1 - (p.m.ottv - o0) / Math.max(o1 - o0, 1e-6)) +
      wD * ((p.m.sDA - s0) / Math.max(s1 - s0, 1e-6)) +
      wC * (1 - (p.m.cost - c0) / Math.max(c1 - c0, 1e-6));
    if (sc > bs) {
      bs = sc;
      bi = i;
    }
  });
  return bi;
}
