// #013: the iOS engine bridge. The committed bundle must match the current sources, and the JSON protocol must carry
// job results to Swift without losing values.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { handle, toJson, type EngineReply, type EngineRequest } from '../../src/bridge/protocol';
import { parseColor } from '../../src/bridge/recorder';
import { FACADE_TYPES } from '../../src/core/data/tables';
import { defaultParams } from '../../src/core/data/defaults';

const root = resolve(__dirname, '../..');
const manifest = JSON.parse(readFileSync(resolve(root, '../ios/EnvelopeGen/Resources/Engine/engine.json'), 'utf8')) as {
  version: string;
  hash: string;
  files: string[];
};

const run = async (req: EngineRequest) => {
  const replies: EngineReply[] = [];
  await handle(req, (r) => replies.push(r));
  return replies;
};

describe('iOS engine bundle', () => {
  it('was rebuilt after the last source change (npm run build:engine)', () => {
    const h = createHash('sha256');
    for (const f of [...manifest.files].sort()) h.update(f + '\0' + readFileSync(join(root, f), 'utf8') + '\0');
    expect(h.digest('hex')).toBe(manifest.hash);
    expect(manifest.version).toBe(manifest.hash.slice(0, 12));
  });

  it('is built from the engine and the 2D elevation only: no UI, stores or 3D', () => {
    expect(manifest.files.filter((f) => /^src\/(features|components)\//.test(f))).toEqual([]);
    expect(manifest.files.filter((f) => f.startsWith('src/state/'))).toEqual(['src/state/theme.ts']);
    expect(manifest.files.filter((f) => /viewport3d|flow3d|photoreal/.test(f))).toEqual([]);
    expect(manifest.files).toContain('src/workers/jobs.ts');
    expect(manifest.files).toContain('src/render/elevation2d.ts');
  });
});

describe('PLN tariff', () => {
  it('the web default and the engine assumption are the same number', async () => {
    const { ASSUMPTIONS } = await import('../../src/core/physics/ottv');
    const src = readFileSync(resolve(root, 'src/state/stores.ts'), 'utf8');
    expect(src).toContain(`DEFAULT_IDR_TARIFF = ${ASSUMPTIONS.tariffIdr};`);
  });
});

describe('engine protocol', () => {
  it('writes non-finite numbers and typed arrays as JSON-safe values', () => {
    expect(toJson({ a: Infinity, b: -Infinity, c: NaN, d: new Float32Array([1.5]), f: () => 1, u: undefined })).toEqual(
      { a: 'Infinity', b: '-Infinity', c: 'NaN', d: [1.5] },
    );
    expect(toJson([undefined, new Set([1, 2])])).toEqual([null, [1, 2]]);
  });

  it('returns defaults: params, 98 cities, 8 facade types, 13 materials and 5 goals', async () => {
    const [r] = await run({ id: 1, op: 'defaults' });
    expect(r.kind).toBe('result');
    const v = (r as { value: Record<string, unknown[]> }).value;
    expect(v.cities).toHaveLength(98);
    expect(v.facadeTypes).toHaveLength(8);
    expect(v.materials).toHaveLength(13);
    expect(v.goals).toHaveLength(5);
    expect(JSON.parse(JSON.stringify(v))).toEqual(v);
  });

  it('runs a compute job with default site inputs and survives a JSON round trip', async () => {
    const replies = await run({ id: 7, op: 'run', job: { kind: 'compute' }, input: { S: defaultParams() } });
    const last = replies.at(-1)!;
    expect(last).toMatchObject({ id: 7, kind: 'result' });
    const value = JSON.parse(JSON.stringify((last as { value: unknown }).value)) as {
      result: { M: { ottv: number; sDA: number; pay: number | string } };
    };
    expect(value.result.M.ottv).toBeGreaterThan(0);
    expect(value.result.M.sDA).toBeGreaterThanOrEqual(0);
  });

  it('reports progress, then the optimized design, for Auto-design', async () => {
    const replies = await run({
      id: 3,
      op: 'run',
      job: { kind: 'optimize', useBo: false },
      input: { S: defaultParams(), seed: 1 },
    });
    expect(replies.some((r) => r.kind === 'progress')).toBe(true);
    expect(replies.at(-1)).toMatchObject({ id: 3, kind: 'result' });
  });

  it('keeps the picked material when Auto-design runs with lockMat', async () => {
    const S = { ...defaultParams(), mat: 'ceramic' as const };
    const replies = await run({
      id: 8,
      op: 'run',
      job: { kind: 'optimize', useBo: false, lockMat: true },
      input: { S, seed: 1 },
    });
    expect((replies.at(-1) as { value: { S: { mat: string } } }).value.S.mat).toBe('ceramic');
  });

  it('turns a failing job into an error reply instead of throwing', async () => {
    const replies = await run({
      id: 9,
      op: 'run',
      job: { kind: 'compute' },
      input: { S: null as unknown as ReturnType<typeof defaultParams> },
    });
    expect(replies.at(-1)).toMatchObject({ id: 9, kind: 'error' });
  });

  it('builds the Quickstart design from city, wall, type, material and goal', async () => {
    const [r] = await run({
      id: 2,
      op: 'quickstart',
      input: { city: 0, az: 90, w: 20, h: 12, ftype: 'eggcrate', mat: 'fcb', goal: 'bal' },
    });
    expect(r.kind).toBe('result');
    expect((r as { value: unknown }).value).toMatchObject({
      az: 90,
      w: 20,
      h: 12,
      ftype: 'eggcrate',
      mat: 'fcb',
      goal: 'bal',
    });
  });

  it('uses an exact site instead of the city coordinates when given', async () => {
    const [r] = await run({
      id: 15,
      op: 'quickstart',
      input: { city: 0, lat: -6.1754, lon: 106.8272, az: 270, w: 14, h: 10, ftype: 'perf', mat: 'alu', goal: 'cool' },
    });
    expect((r as { value: unknown }).value).toMatchObject({ lat: -6.1754, lon: 106.8272 });
  });

  it('adds the glance metrics with pass thresholds and rupiah savings to every result', async () => {
    const replies = await run({ id: 4, op: 'run', job: { kind: 'compute' }, input: { S: defaultParams() } });
    const v = (
      replies.at(-1) as {
        value: {
          summary: {
            metrics: { key: string; pass: boolean; target: number; value: number }[];
            savings: { idrPerYear: number; kwhSaved: number; tariffIdr: number };
          };
        };
      }
    ).value;
    expect(v.summary.metrics.map((m) => m.key)).toEqual([
      'cooling',
      'daylight',
      'glare',
      'dgp',
      'comfort',
      'wind',
      'payback',
    ]);
    const cooling = v.summary.metrics[0];
    expect(cooling.target).toBe(35);
    expect(cooling.pass).toBe(cooling.value <= 35);
    expect(v.summary.savings.idrPerYear).toBeCloseTo(v.summary.savings.kwhSaved * 1444.7, 6);
  });
});

describe('how we calculate', () => {
  it('lists the model steps by group and reproduces every final result', async () => {
    const [r] = await run({ id: 10, op: 'trace', input: { S: defaultParams() } });
    const v = (
      r as {
        value: {
          groups: { group: string; steps: unknown[] }[];
          results: number;
          matched: number;
          steps: number;
          reproduced: number;
        };
      }
    ).value;
    expect(v.groups.map((g) => g.group)).toEqual([
      'Shading',
      'Cooling (OTTV)',
      'Energy',
      'Daylight',
      'Direct sun (ASE)',
      'Wind',
      'Cost & payback',
    ]);
    expect(v.steps).toBeGreaterThan(10);
    expect(v.matched).toBe(v.results);
    expect(v.reproduced).toBe(v.steps);
  });
});

describe('layers', () => {
  it.each(['heat', 'wind', 'runoff'] as const)(
    'draws the %s layer with a legend and the wall position',
    async (layer) => {
      const S = defaultParams();
      const [plain] = await run({ id: 13, op: 'elevation', input: { S, width: 360, scheme: 'light' } });
      const [r] = await run({ id: 14, op: 'elevation', input: { S, width: 360, scheme: 'light', layer } });
      const v = (r as { value: { ops: unknown[]; view: { k: number }; legend: { stops: unknown[]; lo: string } } })
        .value;
      expect(v.legend.stops.length).toBeGreaterThanOrEqual(3);
      expect(v.view.k).toBeGreaterThan(0);
      expect(JSON.stringify(v.ops)).not.toBe(JSON.stringify((plain as { value: { ops: unknown[] } }).value.ops));
    },
  );
});

describe('3D model', () => {
  it.each(FACADE_TYPES)('sends the %s facade as OBJ with faces, size and material colour', async (t) => {
    const [q] = await run({
      id: 11,
      op: 'quickstart',
      input: { city: 0, az: 180, w: 14, h: 10, ftype: t, mat: 'alu', goal: 'cool' },
    });
    const S = (q as { value: ReturnType<typeof defaultParams> }).value;
    const [r] = await run({ id: 12, op: 'model', input: { S } });
    const v = (r as { value: { obj: string; w: number; h: number; color: string } }).value;
    expect(v.obj).toMatch(/^v /m);
    expect(v.obj).toMatch(/^f /m);
    expect([v.w, v.h]).toEqual([14, 10]);
    expect(v.color).toMatch(/^#[0-9a-f]{6}$/i);
  });
});

describe('elevation recorder', () => {
  it('parses the colour forms the drawing code uses', () => {
    expect(parseColor('#fff')).toEqual([255, 255, 255, 1]);
    expect(parseColor('#2b3550')).toEqual([43, 53, 80, 1]);
    expect(parseColor('rgba(255,255,255,.06)')).toEqual([255, 255, 255, 0.06]);
    expect(parseColor('hsl(120, 100%, 50%)')).toEqual([0, 255, 0, 1]);
  });

  it.each(FACADE_TYPES)('records a non-empty %s elevation in both palettes', async (t) => {
    const [q] = await run({
      id: 5,
      op: 'quickstart',
      input: { city: 0, az: 270, w: 14, h: 10, ftype: t, mat: 'alu', goal: 'cool' },
    });
    const S = (q as { value: ReturnType<typeof defaultParams> }).value;
    for (const scheme of ['light', 'dark'] as const) {
      const [r] = await run({ id: 6, op: 'elevation', input: { S, width: 360, scheme } });
      expect(r.kind).toBe('result');
      const rec = (r as { value: { w: number; h: number; ops: [string][] } }).value;
      expect(rec.w).toBe(360);
      expect(rec.h).toBeGreaterThan(100);
      const kinds = new Set(rec.ops.map((o) => o[0]));
      expect(kinds.has('fr') || kinds.has('f')).toBe(true);
      expect(rec.ops.length).toBeGreaterThan(20);
    }
  });
});

describe('from a photo', () => {
  // a synthetic facade: light wall, a 4 × 3 grid of dark windows
  const W = 160,
    H = 120;
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const win = x % 40 > 8 && x % 40 < 32 && y % 40 > 10 && y % 40 < 30;
      rgba.set(win ? [40, 60, 90, 255] : [214, 208, 196, 255], (y * W + x) * 4);
    }
  const photo = { w: W, h: H, rgba: Buffer.from(rgba).toString('base64') };

  it('gives exactly what the web precedent job gives for the same photo', async () => {
    const S = defaultParams();
    const replies = await run({ id: 1, op: 'precedent', input: { S, photo } });
    const last = replies.at(-1)!;
    expect(last.kind).toBe('result');
    const v = (last as { value: Record<string, unknown> }).value as {
      S: { w: number; h: number; components: unknown[]; img: unknown; imgPend: unknown };
      precedent: { clusters: unknown[]; labelMap: string; aw: number; ah: number; iou: number };
      summary: { metrics: unknown[] };
    };
    const { runJob } = await import('../../src/workers/jobs');
    const { luminance } = await import('../../src/core/image/match');
    const web = await runJob(
      { kind: 'precedent', labels: {}, floorH: 3.2 },
      {
        S: { ...S, imgPend: { w: W, h: H, L: luminance(rgba, W, H), rgb: rgba, hi: { w: W, h: H, rgb: rgba } } },
        osm: { boxes: [], src: '' },
        xt: (await import('../../src/core/context')).DEFAULT_TARGETS,
        seed: null,
      },
      () => {},
    );
    // component ids come from the clock; everything else must match
    const noIds = (S: unknown) => JSON.parse(JSON.stringify(S).replace(/"id":"c[0-9a-z]+"/g, '"id":""'));
    expect(noIds(v.S)).toEqual(noIds(toJson(web.S)));
    expect(v.S.imgPend).toBeNull();
    expect(v.S.components.length).toBeGreaterThan(0);
    expect(Buffer.from(v.precedent.labelMap, 'base64')).toEqual(Buffer.from(web.precedent!.labelMap));
    expect(v.precedent.aw * v.precedent.ah).toBe(web.precedent!.labelMap.length);
    expect(v.summary.metrics).toHaveLength(7);
    expect(replies.some((r) => r.kind === 'progress')).toBe(true);
  });

  it('refuses a photo whose pixels do not match its size', async () => {
    const replies = await run({
      id: 2,
      op: 'precedent',
      input: { S: defaultParams(), photo: { ...photo, w: W + 1 } },
    });
    expect(replies.at(-1)).toMatchObject({ kind: 'error', message: 'The photo size does not match its pixels.' });
  });
});
