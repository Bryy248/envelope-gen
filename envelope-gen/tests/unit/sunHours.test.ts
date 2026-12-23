// v4 §1: direct sun hours on the ground follow the shadow of the building.
import { describe, expect, it } from 'vitest';
import { sunHours } from '../../src/core/climate/sunHours';

describe('sun hours', () => {
  // a 10 × 10 × 30 m tower at the centre, facade facing north (az 0): plan +y = north, +x = west
  const dom = { boxes: [[-5, 5, -5, 5, 30]] as [number, number, number, number, number][], L: 80, cx: 0, cy: 0 };
  const at = (r: ReturnType<typeof sunHours>, x: number, y: number) =>
    r.hours[Math.floor((x - r.x0) / r.cell) + r.n * Math.floor((y - r.y0) / r.cell)];
  it('gives full sun far away and shade on the side away from the sun', () => {
    // Jakarta in June: the sun stands in the north, so the south side (−y) is shaded most of the day
    const r = sunHours(dom, -6.2, 172, 0, 80);
    expect(r.maxH).toBeGreaterThan(10);
    expect(r.maxH).toBeLessThan(13);
    expect(at(r, 0, 0)).toBe(-1);
    expect(at(r, 0, 35)).toBeCloseTo(r.maxH, 5);
    expect(at(r, 0, -7)).toBeLessThan(r.maxH * 0.5);
    expect(at(r, 0, 7)).toBeGreaterThan(at(r, 0, -7));
    expect(r.sunrise).not.toBeNull();
    expect(r.sunset! - r.sunrise!).toBeGreaterThan(11);
  });
  it('turns with the facade direction', () => {
    // the same tower with the facade facing south: plan +y = south, so now +y is the shaded side
    const r = sunHours(dom, -6.2, 172, 180, 80);
    expect(at(r, 0, 7)).toBeLessThan(at(r, 0, -7));
  });
});
