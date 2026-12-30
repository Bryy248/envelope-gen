import { it } from 'vitest';
import { createCtx } from '../../src/core/context';
import { defaultParams } from '../../src/core/data/defaults';
import { FACADE_TYPE_CARDS, type NewTypology } from '../../src/core/data/tables';
import { computeDesign } from '../../src/core/evaluate';
import { fxPolys } from '../../src/core/geometry/typology';
import { VX_DEFAULTS, VX_SHARED, VX_TYPE } from '../../src/core/variation/params';

const sig = (S: ReturnType<typeof defaultParams>) => {
  const ctx = createCtx(S);
  computeDesign(ctx);
  const B = ctx.B!;
  const r = (v: number) => Math.round(v * 1000);
  if (S.ftype === 'perf') return JSON.stringify(B.sh.map((p) => p.map((q) => [r(q[0]), r(q[1])])));
  if (S.ftype === 'kin') return JSON.stringify(B.cells.map((c) => [r(c.theta ?? 0), r(c.cur ?? 0), r(c.kw ?? 0)]));
  return JSON.stringify(fxPolys(ctx, S.ftype as NewTypology).map((o) => (o.p || []).map((q) => [r(q[0]), r(q[1])])));
};
it('audit', () => {
  const out: string[] = [];
  for (const [t] of FACADE_TYPE_CARDS) {
    for (const mass of [0, 60]) {
      const base = { ...defaultParams(), ftype: t, vx: { mass } } as ReturnType<typeof defaultParams>;
      const s0 = sig(base);
      const defs = [...VX_SHARED, ...VX_TYPE[t]];
      const yes: string[] = [], no: string[] = [];
      for (const d of defs) {
        const dv = VX_DEFAULTS[d.k] as number;
        const v = dv === d.max ? d.min : d.max;
        const s1 = sig({ ...base, vx: { mass, [d.k]: v } } as typeof base);
        (s1 !== s0 ? yes : no).push(d.k + (d.weight ? '(w)' : ''));
      }
      out.push(`${t} mass=${mass}\n  SHAPE: ${yes.join(' ')}\n  NONE: ${no.join(' ')}`);
    }
  }
  console.log(out.join('\n'));
});
