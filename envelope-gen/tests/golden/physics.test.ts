// Golden test: TS core vs the legacy HTML for 493 physics scenarios (5 presets × 8 typologies × 3 cities × 4
// orientations, the deck case study and edge cases). Runs in recording order on one engine so that the legacy
// caches (wind field, sun samples) see the same call history.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { csvStr, dxfStr, jsonStr, objStr, panelCsv, pdfStr, svgStr } from '../../src/core/export/formats';
import { calc } from '../../src/core/physics/calc';
import { SFof } from '../../src/core/climate/irradiance';
import { CITIES } from '../../src/core/data/tables';
import { computeDesign } from '../../src/core/evaluate';
import { applyScenario, diff, freshLoadedCtx, loadGz, physicsFiles, ser, snapS, type Scenario } from './helpers';

interface Rec extends Scenario {
  Sin: unknown;
  Sout: unknown;
  M: Record<string, unknown>;
  build: {
    oavg: number;
    r: number;
    c: number;
    kin: boolean;
    nCells: number;
    nSh: number;
    cells: unknown[];
    sh: unknown[];
  };
  sun: { al: number; az: number };
  rank: { i: number; r: number; k: number }[] | null;
  hashes: Record<string, string>;
  exports?: Record<string, string>;
}

/**
 * OBJ equality up to triangulation: same line/face counts and the same set of distinct vertices (1 mm).
 * Earcut may pick a different (equally valid) triangulation when coordinates differ in the last ulp.
 */
const objDiff = (a: string, b: string): string[] => {
  const parse = (t: string) => {
    const L = t.split('\n');
    const v = new Set(
      L.filter((l) => l.startsWith('v ')).map((l) =>
        l
          .split(' ')
          .slice(1)
          .map((x) => (+x).toFixed(3))
          .join(' '),
      ),
    );
    return { n: L.length, v, f: L.filter((l) => /^[fl] /.test(l)).length };
  };
  const A = parse(a),
    B = parse(b);
  if (A.n !== B.n || A.f !== B.f) return [`obj counts ${A.n}/${A.f} vs ${B.n}/${B.f}`];
  let bad = 0;
  A.v.forEach((v) => (B.v.has(v) ? 0 : bad++));
  return bad || A.v.size !== B.v.size ? [`obj ${bad} distinct vertices differ (${A.v.size} vs ${B.v.size})`] : [];
};
const sha = (t: string) => createHash('sha256').update(t).digest('hex');
const firstDiff = (a: string, b: string) => {
  const A = a.split('\n'),
    B = b.split('\n');
  for (let i = 0; i < Math.max(A.length, B.length); i++)
    if (A[i] !== B[i]) return `line ${i + 1}: ${JSON.stringify(A[i])} vs ${JSON.stringify(B[i])}`;
  return 'equal';
};

const recs: Rec[] = physicsFiles().flatMap((f) => loadGz<Rec[]>(f));
const { ctx, S0 } = freshLoadedCtx();
const S0legacy = loadGz<Record<string, unknown>>('S0.json');

describe('golden · physics', () => {
  it('starts from the same state as the legacy page', () => {
    expect(diff({ ...S0 }, S0legacy)).toEqual([]);
  });

  it(`matches all ${recs.length} scenarios`, () => {
    const failures: string[] = [];
    for (const rec of recs) {
      applyScenario(ctx, S0, rec);
      const din = diff(snapS(ctx.S), rec.Sin, 0);
      if (din.length) {
        failures.push(`${rec.id} Sin ${din.join('; ')}`);
        continue;
      }
      const M = computeDesign(ctx);
      const B = ctx.B!;
      const d = [
        ...diff(snapS(ctx.S), rec.Sout, 0, 'S'),
        ...diff(ser(M), rec.M, 1e-9, 'M'),
        ...diff({ al: ctx.SUN.al, az: ctx.SUN.az }, rec.sun, 1e-12, 'SUN'),
        ...diff(
          {
            oavg: B.oavg,
            r: B.r,
            c: B.c,
            kin: !!B.kin,
            nCells: B.cells.length,
            nSh: B.sh.length,
            cells: B.cells.map((c) => [
              c.i,
              c.j,
              c.x,
              c.y,
              c.cw,
              c.ch,
              c.o,
              c.out ? 1 : 0,
              c.theta ?? null,
              c.kw ?? null,
            ]),
            sh: B.sh,
          },
          rec.build,
          1e-9,
          'B',
        ),
      ];
      const ex: Record<string, string> = {
        dxf: dxfStr(ctx),
        svg: svgStr(ctx),
        json: jsonStr(ctx),
        csv: csvStr(ctx),
        obj: objStr(ctx),
        pdf: pdfStr(ctx),
        panels: panelCsv(ctx),
      };
      // Rounded formats must be byte-identical even across JS engines.
      for (const k of ['dxf', 'svg', 'pdf', 'csv', 'panels'])
        if (sha(ex[k]) !== rec.hashes[k])
          d.push(`export ${k} differs` + (rec.exports ? ` (${firstDiff(ex[k], rec.exports[k])})` : ''));
      // JSON/OBJ print full-precision floats; Node and Chrome differ in the last ulp of sin/cos/pow, so compare
      // structurally here. tests/e2e/golden-browser.spec.ts checks these byte for byte in Chrome.
      if (rec.exports) {
        d.push(...diff(JSON.parse(ex.json), JSON.parse(rec.exports.json), 1e-9, 'json'));
        d.push(...objDiff(ex.obj, rec.exports.obj));
      }
      if (rec.rank) {
        const hs0 = ctx.S.hourly,
          ks0 = ctx.KSTRIDE;
        ctx.S.hourly = false;
        ctx.KSTRIDE = 40;
        const rows = CITIES.map((c, i) => {
          const m = calc(ctx, B, SFof(c[1], ctx.S.az, c[3]), c[1]);
          return { i, r: m.red, k: m.kWh };
        });
        ctx.S.hourly = hs0;
        ctx.KSTRIDE = ks0;
        d.push(...diff(rows, rec.rank, 1e-9, 'rank'));
      }
      if (d.length) failures.push(`${rec.id}: ${d.slice(0, 6).join(' | ')}`);
    }
    if (failures.length) console.log(failures.slice(0, 25).join('\n'));
    expect(failures.length, `${failures.length} scenarios differ`).toBe(0);
  });
});

describe('golden · harness sanity', () => {
  it('detects a deliberate mismatch', () => {
    const a = recs[0],
      b = recs[1];
    expect(diff(a.M, b.M, 1e-9).length).toBeGreaterThan(0);
    const tweaked = { ...a.M, ottv: (a.M.ottv as number) * (1 + 1e-7) };
    expect(diff(tweaked, a.M, 1e-9).length).toBe(1);
    expect(Object.keys(a.M).length).toBeGreaterThan(40);
    expect((a.build.cells as unknown[]).length).toBeGreaterThan(50);
  });
});
