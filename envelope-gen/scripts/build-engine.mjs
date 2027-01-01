// #013: build the calculation engine for the iOS app.
//   npm run build:engine
// Writes ios/EnvelopeGen/Resources/Engine/engine.html (host page with the worker inlined) and engine.json (version
// and the source files it was built from, with their combined hash). tests/unit/iosEngine.test.ts fails when the
// sources change without a rebuild, so the app never ships a stale engine unnoticed.
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(root, '../ios/EnvelopeGen/Resources/Engine');

/** sha256 over the sorted source paths and their contents. Exported shape is mirrored by the Vitest check. */
export function sourceHash(files) {
  const h = createHash('sha256');
  for (const f of [...files].sort()) h.update(f + '\0' + readFileSync(join(root, f), 'utf8') + '\0');
  return h.digest('hex');
}

const common = { bundle: true, format: 'iife', platform: 'browser', target: 'safari18', minify: true, write: false };

const w = await build({ ...common, entryPoints: [join(root, 'src/bridge/worker.ts')], metafile: true });
const files = Object.keys(w.metafile.inputs)
  .map((f) => relative(root, resolve(root, f)))
  .filter((f) => f.startsWith('src/'));
files.push('src/bridge/host.ts');
const hash = sourceHash(files),
  version = hash.slice(0, 12);

const h = await build({
  ...common,
  entryPoints: [join(root, 'src/bridge/host.ts')],
  define: { WORKER_SOURCE: JSON.stringify(w.outputFiles[0].text), ENGINE_VERSION: JSON.stringify(version) },
});
// a literal "</script" would end the inline script early; "<\/script" is the same string in JS
const host = h.outputFiles[0].text.replaceAll('</script', '<\\/script');

mkdirSync(out, { recursive: true });
writeFileSync(
  join(out, 'engine.html'),
  `<!doctype html><html><head><meta charset="utf-8"><title>Envelope Gen engine</title></head><body><script>${host}</script></body></html>\n`,
);
writeFileSync(join(out, 'engine.json'), JSON.stringify({ version, hash, files: [...files].sort() }, null, 2) + '\n');
console.log(`engine ${version}: ${files.length} source files, ${(host.length / 1024).toFixed(0)} KB`);
