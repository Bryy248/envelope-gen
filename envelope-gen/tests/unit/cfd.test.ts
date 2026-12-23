// v2 CFD preview solver (spec v2 §4): sanity of the flow, heat and UTCI, and the link to the design.
import { describe, expect, it } from 'vitest';
import { createCtx } from '../../src/core/context';
import { defaultParams } from '../../src/core/data/defaults';
import { computeDesign } from '../../src/core/evaluate';
import { cfdInput, type CfdInput } from '../../src/core/cfd/domain';
import { CfdSim } from '../../src/core/cfd/sim';
import { utci, utciBand } from '../../src/core/cfd/utci';

const base = (o: Partial<CfdInput> = {}): CfdInput => ({
  mode: '2d',
  n: 96,
  L: 96,
  cx: 0,
  cy: 0,
  zs: 1.2,
  boxes: [],
  bld: { x0: -8, x1: 8, yFront: 4, yBack: -4, h: 12, oavg: 0.4, windMit: 0 },
  ws: 4,
  wdx: 0,
  wdy: -1,
  alpha: 0.22,
  ta: 30,
  rh: 70,
  sun: [0.3, 0.3, 0.9],
  dni: 700,
  dhi: 100,
  aGround: 0.65,
  aWall: 0.6,
  aRoof: 0.75,
  roofU: 3.2,
  ...o,
});
const at = (s: CfdSim, x: number, y: number) => {
  const P = s.plan(false),
    i = Math.floor((x - P.x0) / P.dx),
    j = Math.floor((y - P.y0) / P.dx);
  return P.speed[i + P.w * j];
};

describe('UTCI', () => {
  // reference values from pythermalcomfort's polynomial (MIT), computed in Python
  it.each([
    [25, 25, 1, 50, 24.61212626034633],
    [30, 50, 0.5, 70, 37.31362361769163],
    [35, 60, 2, 60, 42.94578595321242],
    [10, 5, 6, 80, -3.485002069307545],
  ])('utci(%d, %d, %d, %d) = %f', (ta, tr, v, rh, ref) => expect(utci(ta, tr, v, rh)).toBeCloseTo(ref, 9));
  it('names the stress band', () => {
    expect(utciBand(24.6)).toBe('No thermal stress');
    expect(utciBand(37.3)).toBe('Strong heat stress');
  });
});

describe('CFD preview solver', () => {
  it('keeps the inflow speed in an empty domain', () => {
    const s = new CfdSim(base());
    s.run(400);
    const vRef = 4 * Math.pow(1.2 / 10, 0.22);
    expect(at(s, 0, 0)).toBeGreaterThan(vRef * 0.9);
    expect(at(s, 0, 0)).toBeLessThan(vRef * 1.1);
  });
  it('slows the wake and speeds up the corners of a block', () => {
    const s = new CfdSim(base({ boxes: [[-8, 8, -4, 4, 12]] }));
    s.run(900);
    const vRef = 4 * Math.pow(1.2 / 10, 0.22);
    // wind blows towards −y: the wake is at −y, the corners at x = ±8
    expect(at(s, 0, -8)).toBeLessThan(vRef * 0.6);
    const k = s.kpi();
    // flow accelerates around the block: the fastest 5 % near it beats the free stream
    expect(k.pedRatio).toBeGreaterThan(1.05);
    expect(k.faceDp).toBeGreaterThan(0);
    expect(k.load).toBeGreaterThan(0);
    expect(Number.isFinite(k.utciMean)).toBe(true);
  });
  it('warms the air over sunlit ground and not at night', () => {
    const day = new CfdSim(base({ boxes: [[-8, 8, -4, 4, 12]] }));
    day.run(600);
    const night = new CfdSim(base({ boxes: [[-8, 8, -4, 4, 12]], sun: [0, 0, -1], dni: 0, dhi: 0 }));
    night.run(600);
    expect(day.kpi().airMean).toBeGreaterThan(0.05);
    expect(night.kpi().airMean).toBeCloseTo(0, 6);
    expect(day.kpi().utciMean).toBeGreaterThan(night.kpi().utciMean);
  });
  it('builds a domain from the design and runs 3D', () => {
    const ctx = createCtx(defaultParams());
    computeDesign(ctx);
    const I = cfdInput(ctx, { mode: '3d', n: 32, zs: 1.2, ground: 'concrete' });
    expect(I.boxes[0][4]).toBe(ctx.S.h);
    const s = new CfdSim(I);
    expect(s.G.nz).toBeGreaterThan(3);
    expect(s.run(50)).toBe(true);
    expect(s.section('y', 0)!.h).toBe(s.G.nz - 1);
  });
});

describe('facade Cp from the solver (v3 §6.7)', () => {
  const mid = (s: CfdSim) => {
    const m = s.facadeCp()!,
      r = Math.floor(m.nz / 2);
    return m.cp[r * m.nx + Math.floor(m.nx / 2)];
  };
  it('is positive on the windward face and negative on the leeward face', () => {
    const box: CfdInput['boxes'] = [[-8, 8, -4, 4, 12]],
      wind = new CfdSim(base({ boxes: box })),
      lee = new CfdSim(base({ boxes: box, wdy: 1 }));
    wind.run(1200);
    lee.run(1200);
    const m = wind.facadeCp()!;
    expect(m.nx).toBeGreaterThan(5);
    expect(m.nz).toBe(8);
    expect(m.d3).toBe(false);
    expect(mid(wind)).toBeGreaterThan(0.1);
    expect(mid(wind)).toBeLessThan(1.5);
    expect(mid(lee)).toBeLessThan(0);
    // the KPIs carry the map for the 2D wind layer
    expect(wind.kpi().cp?.nx).toBe(m.nx);
  }, 60_000);
});

describe('3D streamlines (v4 §1)', () => {
  it('rise over the roof of a block and come down in the wake', () => {
    const s = new CfdSim(
      base({
        mode: '3d',
        n: 48,
        L: 64,
        boxes: [[-8, 8, -4, 4, 12]],
        bld: { x0: -8, x1: 8, yFront: 4, yBack: -4, h: 12, oavg: 0.4, windMit: 0 },
      }),
    );
    s.run(600);
    const r = s.streams3d()!;
    expect(r.pos.length).toBeGreaterThan(600);
    expect(r.spd.length * 3).toBe(r.pos.length);
    // some line passes above the 12 m roof while crossing the building footprint
    let over = false;
    for (let i = 0; i < r.pos.length; i += 3)
      if (Math.abs(r.pos[i]) < 8 && Math.abs(r.pos[i + 1]) < 4 && r.pos[i + 2] > 12) over = true;
    expect(over).toBe(true);
    // never inside the building
    for (let i = 0; i < r.pos.length; i += 3)
      expect(Math.abs(r.pos[i]) < 7.5 && Math.abs(r.pos[i + 1]) < 3.5 && r.pos[i + 2] < 11).toBe(false);
    expect(new CfdSim(base()).streams3d()).toBeNull();
  }, 60_000);
});

describe('3D field for volume particles (v4)', () => {
  it('quantises the velocity to 8 bits within one step of the largest speed', () => {
    const s = new CfdSim(
      base({
        mode: '3d',
        n: 48,
        L: 64,
        boxes: [[-8, 8, -4, 4, 12]],
        bld: { x0: -8, x1: 8, yFront: 4, yBack: -4, h: 12, oavg: 0.4, windMit: 0 },
      }),
    );
    s.run(300);
    const v = s.volume()!;
    expect(v.q.length).toBe(v.nx * v.ny * v.nz * 3);
    expect(v.hmax).toBe(12);
    // the wind is mostly along −y here: above the roof the flow is strong, inside the block it is zero
    const cell = (x: number, y: number, z: number) =>
      Math.floor((x - v.x0) / v.dx) + v.nx * Math.floor((y - v.y0) / v.dx) + v.nx * v.ny * Math.floor(z / v.dx + 0.5);
    const up = cell(0, 20, 18);
    expect(v.q[up * 3 + 1] * v.scale).toBeLessThan(-1);
    expect(v.solid[cell(0, 0, 5)]).toBe(1);
    expect(v.q.reduce((m, x) => Math.max(m, Math.abs(x)), 0)).toBe(127);
    expect(new CfdSim(base()).volume()).toBeNull();
  }, 60_000);
});
