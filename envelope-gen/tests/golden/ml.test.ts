// Golden test for the ML modules and optimizers in Node (tolerance 1e-6).
// The bit-exact gate runs in Chrome (tests/e2e/golden-browser.spec.ts). Two captures are engine-dependent by
// design of the legacy code: `lhs` shuffles with `.sort(() => rng() - 0.5)`, whose permutation depends on the
// engine's sort implementation (see BUGS.md #1), so in Node they are checked for shape only.
import { describe, expect, it } from 'vitest';
import { CAL_TEXT, syntheticEPW, syntheticImage } from './fixtures.mjs';
import { loadGz } from './helpers';
import { runMlGolden } from './ml-cases';

const ENGINE_DEPENDENT = new Set(['bo', 'prim']);

describe('golden · ML + optimizers (Node, tolerance 1e-6)', () => {
  it('matches the legacy captures', async () => {
    const g = loadGz<Record<string, unknown>>('ml.json');
    const res = await runMlGolden(g, { epwText: syntheticEPW(), img: syntheticImage(), calText: CAL_TEXT }, 1e-6);
    const hard = Object.keys(res).filter((k) => !ENGINE_DEPENDENT.has(k));
    const soft = Object.keys(res).filter((k) => ENGINE_DEPENDENT.has(k));
    if (hard.length) console.log(hard.map((k) => `${k}: ${res[k].slice(0, 3).join(' | ')}`).join('\n'));
    expect(hard).toEqual([]);
    // prim: everything except the LHS matrix must still match
    if (soft.includes('prim')) expect(res.prim.every((d) => d.startsWith('prim.L'))).toBe(true);
  });
});
