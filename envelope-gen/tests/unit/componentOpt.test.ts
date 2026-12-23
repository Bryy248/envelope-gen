// v3 §2: optimising facade components changes only their sizes, within limits, and never makes the goal worse.
import { describe, expect, it } from 'vitest';
import { createCtx } from '../../src/core/context';
import { defaultParams } from '../../src/core/data/defaults';
import { computeDesign } from '../../src/core/evaluate';
import { newComponent } from '../../src/core/components';
import { DEFAULT_LIMITS, goalScore, optimizeComponents } from '../../src/core/componentOpt';
import { mulberry32 } from '../../src/lib/math';

describe('component optimisation', () => {
  const S0 = defaultParams();
  const comps = [
    newComponent('fin', S0, { depth: 0.3, params: { spacing: 3, width: 0.3, profile: 'curved', xs: '1.5,4.5,7.5' } }),
    newComponent('louver', S0, { depth: 0.2 }),
    newComponent('screen', S0, { type: 'green', region: { x0: 0, x1: 4, y0: 0, y1: S0.h } }),
  ];
  it.each(['cooling', 'balanced'] as const)('improves %s without touching anything else', (goal) => {
    const ctx = createCtx({ ...S0, components: comps }, mulberry32(11));
    const start = goalScore(goal, computeDesign(ctx));
    const r = optimizeComponents(ctx, { goal, limits: DEFAULT_LIMITS, maxRounds: 3, protect: false });
    expect(r.final).toBeGreaterThanOrEqual(start);
    expect(r.components.length).toBe(comps.length);
    r.components.forEach((c, i) => {
      expect(c.kind).toBe(comps[i].kind);
      expect(c.region).toEqual(comps[i].region);
      expect(c.color).toBe(comps[i].color);
      expect(c.depth).toBeLessThanOrEqual(DEFAULT_LIMITS.maxDepth + 1e-9);
    });
    // fin positions read from a photo stay; the zone keeps its type
    expect(r.components[0].params.xs).toBe('1.5,4.5,7.5');
    expect(r.components[2].type).toBe('green');
    if (r.status === 'improved') expect(r.changed.length).toBeGreaterThan(0);
  });
});
