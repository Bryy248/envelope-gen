// #013: pick 60 physics golden scenarios for the iOS parity test (Swift Testing, EngineParityTests).
//   npm run ios:fixture
// Each scenario is replayed here first through the same engine protocol the app uses (Node/V8). Only scenarios that
// match the golden metrics when computed on their own are written, so an iOS failure means JavaScriptCore differs,
// not that the scenario needed the legacy call history.
import { build } from 'esbuild';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(root, '../ios/EnvelopeGenTests/Fixtures/parity.json');
const WANT = 60,
  REL = 1e-9;

const tmp = join(tmpdir(), `envgen-protocol-${process.pid}.mjs`);
await build({
  entryPoints: [join(root, 'src/bridge/protocol.ts')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: tmp,
});
const { handle } = await import(pathToFileURL(tmp).href);
rmSync(tmp);

/** Numeric leaves that differ by more than REL (relative, with an absolute floor of REL). */
function diffs(a, b, path, acc) {
  if (acc.length > 3) return acc;
  if (typeof b === 'number' || typeof a === 'number') {
    const ok = typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= REL * Math.max(1, Math.abs(b));
    if (!ok) acc.push(`${path}: ${a} vs ${b}`);
  } else if (b && typeof b === 'object') {
    for (const k of Object.keys(b)) diffs(a?.[k], b[k], `${path}.${k}`, acc);
  } else if (a !== b && !(a == null && b == null)) acc.push(`${path}: ${a} vs ${b}`);
  return acc;
}

const dir = join(root, 'tests/golden/data');
const recs = readdirSync(dir)
  .filter((f) => f.startsWith('physics-'))
  .sort()
  .flatMap((f) => JSON.parse(gunzipSync(readFileSync(join(dir, f))).toString()));

const picked = [],
  skipped = [];
const step = recs.length / WANT;
// an even spread over presets, typologies, cities and orientations; walk forward past scenarios that need history
for (let i = 0; i < recs.length && picked.length < WANT; i = Math.max(i + 1, Math.round(picked.length * step))) {
  const rec = recs[i];
  let reply;
  await handle({ id: i, op: 'run', job: { kind: 'compute' }, input: { S: rec.Sin } }, (r) => (reply = r));
  if (reply.kind !== 'result') throw new Error(`${rec.id}: ${reply.message}`);
  const M = reply.value.result.M,
    SUN = reply.value.result.SUN;
  const d = diffs(M, rec.M, 'M', []);
  diffs({ al: SUN.al, az: SUN.az }, rec.sun, 'SUN', d);
  if (d.length) {
    skipped.push(`${rec.id}: ${d.join(' | ')}`);
    continue;
  }
  picked.push({ id: rec.id, S: rec.Sin, M: rec.M, sun: rec.sun });
}

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ tolerance: REL, source: 'tests/golden/data/physics-*.json.gz', scenarios: picked }));
console.log(`${picked.length} scenarios written, ${skipped.length} skipped (need the legacy call history)`);
for (const s of skipped.slice(0, 5)) console.log('  skipped', s);
if (picked.length < WANT) process.exitCode = 1;
