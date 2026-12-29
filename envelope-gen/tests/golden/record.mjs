// Records the legacy HTML's outputs as golden JSON files in tests/golden/data/.
// Usage: node tests/golden/record.mjs            (all)
//        node tests/golden/record.mjs physics    (physics + exports only)
//        node tests/golden/record.mjs ml         (ML only)
import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync as writeRaw } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CAL_TEXT, physicsScenarios, syntheticEPW, syntheticImage } from './fixtures.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const HTML = resolve(root, '../legacy/Envelope G Alpha – Building Envelope & Facade Studio.html');
const THREE_JS = readFileSync(resolve(root, 'node_modules/three/build/three.min.js'), 'utf8');
const OUT = resolve(here, 'data');
mkdirSync(OUT, { recursive: true });
const only = process.argv[2] || 'all';
// Golden files are stored gzipped (physics is ~65 MB as plain JSON).
const writeFileSync = (file, text) => writeRaw(file + '.gz', gzipSync(text, { level: 9 }));
const sha = (s) => createHash('sha256').update(s).digest('hex');

// Seeded Math.random, page-side. Reseed with window.__seed(n) before each stochastic capture.
const INIT = `(() => {
  function mulberry32(seed){let a=seed>>>0;return function(){a=(a+0x6d2b79f5)>>>0;let t=a;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return((t^(t>>>14))>>>0)/4294967296}}
  let r = mulberry32(1);
  Math.random = () => r();
  window.__seed = (s) => { r = mulberry32(s) };
  window.confirm = () => true;
  try { localStorage.clear() } catch (e) {}
})();`;

// Page-side helpers injected after load.
const HELPERS = `(() => {
  const clone = (v) => JSON.parse(JSON.stringify(v));
  window.__S0 = JSON.parse(JSON.stringify(S, (k, v) => (k === 'epw' || k === 'img' || k === 'imgPend') ? null : v));
  const ser = (v, depth = 0) => {
    if (depth > 6) return null;
    if (typeof v === 'number') return Number.isFinite(v) ? v : String(v);
    if (typeof v === 'function' || v === undefined) return undefined;
    if (v === null || typeof v !== 'object') return v;
    if (ArrayBuffer.isView(v)) return Array.from(v, (x) => (Number.isFinite(x) ? x : String(x)));
    if (Array.isArray(v)) return v.map((x) => { const s = ser(x, depth + 1); return s === undefined ? null : s });
    const o = {};
    for (const k of Object.keys(v)) { const s = ser(v[k], depth + 1); if (s !== undefined) o[k] = s }
    return o;
  };
  window.__ser = ser;
  window.__snapS = () => JSON.parse(JSON.stringify(S, (k, v) => k === 'epw' ? (v ? { name: v.name } : null) : (k === 'img' || k === 'imgPend') ? (v ? '[img]' : null) : v));
  window.__reset = () => {
    for (const k of Object.keys(S)) delete S[k];
    Object.assign(S, clone(window.__S0));
    S.split = false; S.view = 'geo';
    try { window.OSMCTX.boxes = []; window.OSMCTX.src = '' } catch (e) {}
  };
  window.__apply = (sc) => {
    window.__reset();
    if (sc.preset != null) Object.assign(S, { ftype: 'perf' }, clone(PRE[sc.preset][1]));
    if (sc.type === 'perf' || sc.type === 'kin') S.ftype = sc.type;
    else { if (S.ftype !== sc.type) Object.assign(S, clone(window.FXPRE[sc.type])); S.ftype = sc.type }
    S.lat = D[sc.city][1]; S.lon = D[sc.city][2]; S.epw = null; S.az = sc.az;
    if (sc.extra) Object.assign(S, clone(sc.extra));
  };
  window.__exports = () => ({ dxf: dxfStr(), svg: svgStr(), json: jsonStr(), csv: csvStr(), obj: objStr(), pdf: pdf(), panels: panelCsv() });
  window.__rank = () => { const hs0 = S.hourly, ks0 = KSTRIDE; S.hourly = false; KSTRIDE = 40;
    const rows = D.map((d, i) => { const m = calc(B, SFof(d[1], S.az, d[3]), d[1]); return { i, r: m.red, k: m.kWh } });
    S.hourly = hs0; KSTRIDE = ks0; return rows };
  window.__build = () => ({ oavg: B.oavg, r: B.r, c: B.c, kin: !!B.kin, nCells: B.cells.length, nSh: B.sh.length,
    cells: B.cells.map((c) => [c.i, c.j, c.x, c.y, c.cw, c.ch, c.o, c.out ? 1 : 0, c.theta ?? null, c.kw ?? null]),
    sh: B.sh.map((q) => q.map((z) => [z[0], z[1]])) });
  window.__sun = () => ({ al: SUN.al, az: SUN.az });
})();`;

async function main() {
  const browser = await chromium.launch({
    channel: process.env.PW_CHANNEL || 'chrome',
    headless: true,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const ctx = await browser.newContext({
    locale: 'en-US',
    deviceScaleFactor: 1,
    viewport: { width: 1400, height: 1000 },
  });
  await ctx.route('**/three.min.js', (r) =>
    r.fulfill({ status: 200, contentType: 'application/javascript', body: THREE_JS }),
  );
  await ctx.route('https://fonts.googleapis.com/**', (r) => r.abort());
  await ctx.route('https://fonts.gstatic.com/**', (r) => r.abort());
  await ctx.addInitScript(INIT);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(pathToFileURL(HTML).href, { waitUntil: 'load' });
  await page.waitForTimeout(500);
  await page.evaluate(HELPERS);
  const S0 = await page.evaluate(() => window.__S0);
  writeFileSync(resolve(OUT, 'S0.json'), JSON.stringify(S0, null, 1));
  console.log('page errors at load:', errors.length ? errors : 'none');

  if (only === 'all' || only === 'physics') await recordPhysics(page);
  if (only === 'all' || only === 'ml') await recordML(page);
  if (errors.length) console.log('page errors:', errors);
  await browser.close();
}

async function recordPhysics(page) {
  const scen = physicsScenarios();
  const out = [];
  const t0 = Date.now();
  for (const sc of scen) {
    const r = await page.evaluate((sc) => {
      window.__apply(sc);
      const Sin = window.__snapS();
      run();
      const ex = window.__exports();
      return {
        Sin,
        Sout: window.__snapS(),
        M: window.__ser(M),
        build: window.__build(),
        sun: window.__sun(),
        rank: sc.az === 270 ? window.__rank() : null,
        ex,
      };
    }, sc);
    const hashes = Object.fromEntries(Object.entries(r.ex).map(([k, v]) => [k, sha(v)]));
    const keepFull =
      sc.id === 'case-jakarta-west' ||
      sc.id === 'p4-kin-c0-az270' ||
      sc.id === 'p0-dsf-c0-az270' ||
      sc.id === 'edge-env360-bipv';
    out.push({
      ...sc,
      Sin: r.Sin,
      Sout: r.Sout,
      M: r.M,
      build: r.build,
      sun: r.sun,
      rank: r.rank,
      hashes,
      exports: keepFull ? r.ex : undefined,
    });
    if (out.length % 40 === 0)
      console.log(`physics ${out.length}/${scen.length} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  }
  // Split into files to keep each one manageable.
  const chunk = 60;
  for (let i = 0; i < out.length; i += chunk)
    writeFileSync(
      resolve(OUT, `physics-${String(i / chunk).padStart(2, '0')}.json`),
      JSON.stringify(out.slice(i, i + chunk)),
    );
  console.log(`physics: ${out.length} scenarios recorded`);
}

async function recordML(page) {
  const EPW = syntheticEPW();
  const IMG = syntheticImage();
  const ml = {};
  const base = { preset: null, type: 'perf', city: 0, az: 270 };
  // Reload before each capture so cache history (wind field, sun samples) is always "fresh load + scenario".
  const prep = async (sc, seed) => {
    await page.goto(pathToFileURL(HTML).href, { waitUntil: 'load' });
    await page.waitForTimeout(300);
    await page.evaluate(HELPERS);
    await page.evaluate(
      ([sc, seed]) => {
        window.__apply(sc);
        run();
        window.__seed(seed);
      },
      [sc, seed],
    );
  };
  const snapAll = () => page.evaluate(() => ({ S: window.__snapS(), M: window.__ser(M) }));
  const sleep = (ms) => page.waitForTimeout(ms);

  // --- optimizers ---
  await prep(base, 7);
  ml.optPerf = { msg: await page.evaluate(() => runOptimize()), ...(await snapAll()) };
  await prep(base, 7);
  ml.optPerfBo = await page.evaluate(() => {
    ML.bo = true;
    const msg = runOptimize();
    ML.bo = false;
    return { msg };
  });
  Object.assign(ml.optPerfBo, await snapAll());
  await prep({ ...base, preset: 4, type: 'kin' }, 7);
  ml.optKin = { msg: await page.evaluate(() => runOptimizeKinetic()), ...(await snapAll()) };
  await prep({ ...base, type: 'dsf' }, 7);
  ml.optDsf = { msg: await page.evaluate(() => runOptimize()), ...(await snapAll()) };
  await prep({ ...base, type: 'bipv', extra: { goal: 'day' } }, 9);
  ml.optBipvGoal = { msg: await page.evaluate(() => runOptimize()), ...(await snapAll()) };
  await prep(base, 11);
  ml.cmpTypes = { msg: await page.evaluate(() => compareTypes()), ...(await snapAll()) };
  await prep(base, 13);
  await page.evaluate(() => $('massShuf').onclick());
  ml.massShuf = { note: await page.evaluate(() => $('massN').textContent), ...(await snapAll()) };
  await prep(base, 17);
  await page.evaluate(() => $('shuf').onclick());
  ml.shuf = { note: await page.evaluate(() => $('optn').textContent), ...(await snapAll()) };
  for (const key of ['cooling', 'daylight', 'glare', 'wind', 'payback']) {
    await prep(base, 19);
    await page.evaluate((key) => document.dispatchEvent(new CustomEvent('noop', { detail: key })), key);
    await page.evaluate((key) => {
      const b = document.createElement('button');
      b.className = 'xl-qt';
      b.dataset.opt = key;
      $('kpi').appendChild(b);
      b.click();
    }, key);
    await sleep(250);
    ml['metric_' + key] = await snapAll();
  }
  await prep({ ...base, preset: 4, type: 'kin' }, 19);
  await page.evaluate(() => {
    const b = document.createElement('button');
    b.className = 'xl-qt';
    b.dataset.opt = 'cooling';
    $('kpi').appendChild(b);
    b.click();
  });
  await sleep(250);
  ml.metric_kin_cooling = await snapAll();

  // --- Insights: sensitivity, BO, PCA, NSGA-II, KNN, surrogate ---
  await prep(base, 23);
  await page.evaluate(() => sensRun());
  ml.sens = await page.evaluate(() => ({
    doe: ML.doe.map((r) => ({ u: r.u, p: r.p, m: r.m })),
    oat: ML.oat,
    reg: MET.map(([k]) => ({
      k,
      ...mlStdReg(
        ML.doe.map((r) => r.u),
        ML.doe.map((r) => r.m[k]),
      ),
    })),
    ctx: ML.ctx,
  }));
  await page.evaluate(() => {
    $('pca_doe').checked = true;
    $('pca_k').value = '3';
    window.__seed(29);
    pcaRun();
  });
  ml.pca = await page.evaluate(() => ({
    pc: ML.pca.pc,
    asg: ML.pca.asg,
    vals: ML.pca.E.vals,
    ord: ML.pca.ord,
    cols: ML.pca.cols.map((c) => c.n),
    note: $('pca_note').textContent,
  }));
  await prep(base, 31);
  await page.evaluate(() => {
    $('bo_n').value = '6';
    return boRun();
  });
  ml.bo = await page.evaluate(() => {
    const b = ML.boS;
    return {
      X: b.X,
      y: b.y,
      P: b.P,
      hist: b.hist,
      bi: b.bi,
      nextU: b.nextU,
      ls: b.model.ls,
      nz: b.model.nz,
      note: $('bo_note').textContent,
    };
  });
  await prep(base, 37);
  await page.evaluate(() => nsgaRun());
  ml.nsga = await page.evaluate(() => ({
    pop: ML.par.pop.map((p) => ({ u: p.u, f: p.f, rank: p.rank, cd: p.cd })),
    front: ML.par.front.length,
    best: nsBest(),
    note: $('ns_note').textContent,
  }));
  await prep(base, 41);
  await page.evaluate(() => {
    $('knn_k').value = '4';
    return knnRun();
  });
  ml.knn = await page.evaluate(() => ({
    rows: ML.knn.rows.map((r) => ({ i: r.i, dist: r.dist, sim: r.sim })),
    nb: ML.knn.nb.map((r) => ({ i: r.i, motif: r.motif, open: r.open })),
    sm: ML.knn.sm,
    so: ML.knn.so,
  }));
  await prep(base, 43);
  await page.evaluate(() => {
    ML.doe = [];
    return surTrain();
  });
  ml.sur = await page.evaluate(() => ({
    err: ML.sur.err,
    pred: surPredict(),
    ls: Object.fromEntries(Object.entries(ML.sur.mods).map(([k, m]) => [k, [m.ls, m.nz]])),
  }));
  await prep(base, 47);
  await page.evaluate(() => {
    $('par_n').value = '36';
    return window.XLAYER.parRun();
  });
  ml.par = await page.evaluate(() => window.XLAYER.PAR.c);
  await prep(base, 53);
  await page.evaluate(() => window.XUI.compareAll());
  ml.cmpAll = await page.evaluate(() =>
    window.__cmpRows.map((r) => ({ T: r.T, sc: r.sc, p: r.p, ottv: r.m.ottv, sDA: r.m.sDA, cost: r.m.cost })),
  );
  ml.cmpAll_after = await snapAll();

  // --- image pipeline ---
  await prep(base, 59);
  ml.image = await page.evaluate((IMG) => {
    const { w, h } = IMG,
      d = IMG.rgb,
      L = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) L[i] = (0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2]) / 255;
    S.img = { w, h, L, rgb: Uint8ClampedArray.from(d), K: segmentImage(L, S.segk) };
    analyzeImage();
    window.__seed(59);
    const info = matchImage();
    run();
    const I = S.img;
    return {
      info,
      desc: window.__ser(I.desc),
      matRank: I.matRank,
      panel: I.panel,
      K: Array.from(I.K),
      mask: Array.from(I.mask),
      sim: imgSim(B),
    };
  }, IMG);
  Object.assign(ml.image, await snapAll());
  ml.gmm = await page.evaluate(() => {
    gmmRun();
    const A = ML.gmm;
    return { mu: A.G.mu, lab: Array.from(A.G.lab), rank: A.rank };
  });
  await page.evaluate(() => window.__seed(61));
  ml.imageScore = await page.evaluate(() => scoreParams({ open: 33, motif: 'circle' }));

  // --- EPW + hourly + outliers ---
  await prep(base, 67);
  ml.epw = await page.evaluate((txt) => {
    S.epw = parseEPW(txt);
    S.lat = S.epw.lat;
    S.lon = S.epw.lon;
    S.wauto = true;
    run();
    const e = S.epw;
    return {
      name: e.name,
      lat: e.lat,
      lon: e.lon,
      tz: e.tz,
      ghiA: e.ghiA,
      wdp: e.wdp,
      wsm: e.wsm,
      E50: e.E50,
      n: e.d.length,
      d0: e.d.slice(0, 30),
      d4000: e.d.slice(4000, 4030),
      M: window.__ser(M),
      S: window.__snapS(),
    };
  }, EPW);
  ml.epwHourly = await page.evaluate(() => {
    S.hourly = true;
    run();
    return { M: window.__ser(M), ex: { json: jsonStr(), csv: csvStr() } };
  });
  ml.epwKinHourly = await page.evaluate(() => {
    Object.assign(S, { ftype: 'kin' }, PRE[4][1]);
    S.hourly = true;
    run();
    return { M: window.__ser(M) };
  });
  await page.evaluate(() => {
    window.__seed(71);
    outRun();
  });
  ml.outliers = await page.evaluate(() => $('out_note').textContent);

  // --- calibration, direct ML primitives ---
  await prep(base, 73);
  ml.calib = await page.evaluate((txt) => {
    $('cal_txt').value = txt;
    calFit();
    return $('cal_note').textContent;
  }, CAL_TEXT);
  ml.prim = await page.evaluate(() => {
    window.__seed(79);
    const pts = Array.from({ length: 40 }, (_, i) => [Math.sin(i) * 3 + (i % 3) * 4, Math.cos(i * 1.7) * 2 + (i % 3)]);
    const km = kmeansND(pts, 3, 4);
    window.__seed(83);
    const L = lhs(10, 3);
    const X = L.map((r) => r.slice()),
      y = X.map((r) => Math.sin(r[0] * 3) + r[1] * r[1] - 0.5 * r[2]);
    const gp = gpFit(X, y);
    const pred = [
      [0.2, 0.4, 0.6],
      [0.9, 0.1, 0.5],
    ].map((u) => gpPred(gp, u));
    window.__seed(89);
    const iso = isoForest(pts, 20, 16);
    const J = jacobi([
      [4, 1, 0.5],
      [1, 3, 0.2],
      [0.5, 0.2, 2],
    ]);
    const rr = ridgeRegress(
      [
        [1, 0.1, 0.2],
        [1, 0.5, 0.9],
        [1, 0.8, 0.3],
        [1, 0.3, 0.7],
      ],
      [1, 2, 1.5, 1.8],
      0.5,
    );
    const k1 = kmeans1D([0.1, 0.15, 0.5, 0.52, 0.9, 0.95, 0.3], 3, 10);
    const lab = rgb2lab(120, 60, 200);
    const hl = hull([
      [0, 0],
      [2, 0],
      [1, 1],
      [2, 2],
      [0, 2],
      [1, 0.5],
    ]);
    return {
      km: { asg: km.asg, C: km.C, inertia: km.inertia },
      L,
      gp: { ls: gp.ls, nz: gp.nz, ll: gp.ll },
      pred,
      iso,
      J,
      rr,
      k1,
      lab,
      hl,
    };
  });
  ml.objImport = await page.evaluate(() => {
    const V3 = [
      [0, 0, 0],
      [12, 0, 0],
      [12, 9, 0],
      [6, 12, 0],
      [0, 9, 0],
      [0, 0, 5],
      [12, 9, 5],
    ];
    const pr = V3.map((v) => [v[0], -v[1]]),
      H = hull(pr);
    applyPoly(H.map((q) => [q[0], q[1]]));
    return { polyN: S.polyN, w: S.w, h: S.h };
  });

  writeFileSync(resolve(OUT, 'ml.json'), JSON.stringify(ml));
  console.log('ml: recorded', Object.keys(ml).length, 'captures');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
