// v3 §6.6: the IFC outline keeps concave shapes and fills window openings.
import { describe, expect, it } from 'vitest';
import { silhouette } from '../../src/core/import/silhouette';
import { inPoly, parea } from '../../src/core/geometry/basics';

/** Two triangles per rectangle [u0, v0, u1, v1]. */
const rects = (...rs: [number, number, number, number][]) =>
  rs.flatMap(([a, b, c, d]) => [a, b, c, b, c, d, a, b, c, d, a, d]);

describe('silhouette', () => {
  it('traces a rectangle', () => {
    const s = silhouette(rects([0, 0, 20, 12]));
    expect(s.pts).toHaveLength(4);
    expect(s.w).toBeCloseTo(20, 6);
    expect(parea(s.pts)).toBeCloseTo(240, -1);
  });

  it('keeps a U-shaped (concave) outline', () => {
    // two 6 m towers on a 24 × 6 m podium, 12 m gap between them above 6 m
    const s = silhouette(rects([0, 0, 24, 6], [0, 6, 6, 20], [18, 6, 24, 20]));
    expect(s.pts.length).toBeGreaterThanOrEqual(8);
    expect(parea(s.pts)).toBeCloseTo(24 * 6 + 2 * 6 * 14, -1);
    // y is downwards from the top (20 m): the gap at 12 m across and 5 m down is outside, a tower is inside
    expect(inPoly(12, 5, s.pts)).toBe(false);
    expect(inPoly(3, 5, s.pts)).toBe(true);
    expect(inPoly(12, 17, s.pts)).toBe(true);
  });

  it('fills window openings inside a wall', () => {
    // a 10 × 6 wall made of four strips around a 4 × 2 window
    const s = silhouette(rects([0, 0, 10, 2], [0, 4, 10, 6], [0, 2, 3, 4], [7, 2, 10, 4]));
    expect(s.pts).toHaveLength(4);
    expect(inPoly(5, 3, s.pts)).toBe(true);
  });

  it('returns nothing for empty input', () => {
    expect(silhouette([]).pts).toEqual([]);
  });
});
