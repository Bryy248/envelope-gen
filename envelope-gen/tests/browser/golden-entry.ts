// Runs the physics golden scenarios inside a real browser, where Math.sin/cos/pow match the legacy HTML bit for bit.
import { csvStr, dxfStr, jsonStr, objStr, panelCsv, pdfStr, svgStr } from '../../src/core/export/formats';
import { computeDesign } from '../../src/core/evaluate';
import { calc } from '../../src/core/physics/calc';
import { SFof } from '../../src/core/climate/irradiance';
import { CITIES } from '../../src/core/data/tables';
import { applyScenario, diff, freshLoadedCtx, ser, snapS, type Scenario } from '../golden/scenario';

interface Rec extends Scenario {
  Sin: unknown;
  Sout: unknown;
  M: unknown;
  build: unknown;
  sun: unknown;
  rank: unknown;
  hashes: Record<string, string>;
}

async function loadGz<T>(url: string): Promise<T> {
  const buf = new Uint8Array(await (await fetch(url)).arrayBuffer());
  if (buf[0] === 0x1f && buf[1] === 0x8b) {
    const ds = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
    return JSON.parse(await new Response(ds).text()) as T;
  }
  return JSON.parse(new TextDecoder().decode(buf)) as T;
}
async function sha(t: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

declare global {
  interface Window {
    runPhysicsGolden: (files: string[]) => Promise<{ n: number; failures: string[] }>;
  }
}

window.runPhysicsGolden = async (files) => {
  const recs: Rec[] = [];
  for (const f of files) recs.push(...(await loadGz<Rec[]>('/tests/golden/data/' + f)));
  const { ctx, S0 } = freshLoadedCtx();
  const failures: string[] = [];
  for (const rec of recs) {
    applyScenario(ctx, S0, rec);
    const M = computeDesign(ctx),
      B = ctx.B!;
    const d = [
      ...diff(snapS(ctx.S), rec.Sout, 0, 'S'),
      ...diff(ser(M), rec.M, 0, 'M'),
      ...diff({ al: ctx.SUN.al, az: ctx.SUN.az }, rec.sun, 0, 'SUN'),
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
        0,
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
    for (const k of Object.keys(rec.hashes))
      if ((await sha(ex[k])) !== rec.hashes[k]) d.push(`export ${k} not byte-identical`);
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
      d.push(...diff(rows, rec.rank, 0, 'rank'));
    }
    if (d.length) failures.push(`${rec.id}: ${d.slice(0, 4).join(' | ')}`);
  }
  return { n: recs.length, failures };
};

declare global {
  interface Window {
    tsObj: (sc: Scenario) => string;
  }
}
window.tsObj = (sc) => {
  const { ctx, S0 } = freshLoadedCtx();
  applyScenario(ctx, S0, sc);
  computeDesign(ctx);
  return objStr(ctx);
};

declare global {
  interface Window {
    tsSh: (sc: Scenario) => { sh: number[][][]; S: unknown };
  }
}
window.tsSh = (sc) => {
  const { ctx, S0 } = freshLoadedCtx();
  applyScenario(ctx, S0, sc);
  computeDesign(ctx);
  return { sh: ctx.B!.sh, S: { w: ctx.S.w, h: ctx.S.h, thick: ctx.S.thick, depth: ctx.S.depth } };
};

// ---- ML / optimizer captures (bit-exact in Chrome)
import { runMlGolden } from '../golden/ml-cases';
import { CAL_TEXT, syntheticEPW, syntheticImage } from '../golden/fixtures.mjs';
declare global {
  interface Window {
    runMlGolden: () => Promise<Record<string, string[]>>;
  }
}
window.runMlGolden = async () => {
  const g = await loadGz<Record<string, unknown>>('/tests/golden/data/ml.json.gz');
  return runMlGolden(g, { epwText: syntheticEPW(), img: syntheticImage(), calText: CAL_TEXT }, 0);
};
