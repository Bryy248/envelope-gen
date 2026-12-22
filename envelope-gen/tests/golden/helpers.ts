import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

export * from './scenario';

const here = dirname(fileURLToPath(import.meta.url));
export const DATA = resolve(here, 'data');

export function loadGz<T>(name: string): T {
  return JSON.parse(gunzipSync(readFileSync(resolve(DATA, name + '.gz'))).toString('utf8')) as T;
}
export function physicsFiles(): string[] {
  return readdirSync(DATA)
    .filter((f) => f.startsWith('physics-') && f.endsWith('.json.gz'))
    .sort()
    .map((f) => f.replace(/\.gz$/, ''));
}
