import { describe, expect, it } from 'vitest';
import { createCtx } from '../../src/core/context';
import { parseEPW } from '../../src/core/climate/epw';
import { defaultParams } from '../../src/core/data/defaults';
import { computeDesign } from '../../src/core/evaluate';
import { applyPoly } from '../../src/core/geometry/basics';
import { packMetrics, unpackMetrics } from '../../src/core/serialize';
import { crc, zip } from '../../src/core/export/zip';
import { mulberry32 } from '../../src/lib/math';
import { lhs } from '../../src/core/ml/bo';
import { syntheticEPW } from '../golden/fixtures.mjs';

const finite = (o: Record<string, unknown>) =>
  Object.entries(o)
    .filter(([, v]) => typeof v === 'number' && !Number.isFinite(v))
    .map(([k]) => k);

describe('core edge cases', () => {
  it.each([0, 100])('WWR %i gives finite results', (wwr) => {
    const ctx = createCtx({ ...defaultParams(), wwr });
    const M = computeDesign(ctx);
    expect(finite(M as unknown as Record<string, unknown>).filter((k) => k !== 'irr')).toEqual([]);
  });
  it('rejects a degenerate outline and keeps the params', () => {
    const S = defaultParams();
    expect(
      applyPoly(S, [
        [0, 0],
        [0.5, 0],
        [0.5, 0.5],
      ]),
    ).toBe(false);
    expect(S.polyN).toBeNull();
    expect(
      applyPoly(S, [
        [0, 0],
        [10, 0],
        [5, 8],
      ]),
    ).toBe(true);
    expect(computeDesign(createCtx(S)).ottv).toBeGreaterThan(0);
  });
  it('rejects broken EPW files with a clear message', () => {
    expect(() => parseEPW('hello')).toThrow('not an EPW file');
    const cut = syntheticEPW().split('\n').slice(0, 500).join('\n');
    expect(() => parseEPW(cut)).toThrow(/only \d+ hourly rows/);
  });
  it('metrics survive the worker boundary bit-exactly', () => {
    const ctx = createCtx();
    const M = computeDesign(ctx);
    const back = unpackMetrics(structuredClone(packMetrics(M)));
    for (const x of [0, 0.37, 2.5, 7.9]) expect(back.df(x)).toBe(M.df(x));
    expect(back.ottv).toBe(M.ottv);
  });
  it('same seed gives the same samples', () => {
    expect(lhs(10, 3, mulberry32(5))).toEqual(lhs(10, 3, mulberry32(5)));
  });
  it('zip writer produces a valid store-only archive', () => {
    const z = zip([['a.txt', 'hello']]);
    expect([...z.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
    expect(crc(new TextEncoder().encode('hello'))).toBe(0x3610a686);
  });
});
