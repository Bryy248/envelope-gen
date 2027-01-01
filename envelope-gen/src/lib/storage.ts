// Local persistence. Every access is wrapped: if the browser blocks storage the app keeps working without saving.
// Keys are the legacy ones so data from the HTML version is still read.
import { createStore, get, set } from 'idb-keyval';

export const KEYS = {
  lib: 'envgen_lib',
  mode: 'envgen_mode',
  xt: 'envgen_xt',
  base: 'envgen_base',
  tour: 'envgen_tour',
  prefs: 'envgen_prefs',
  lscale: 'envgen_lscale',
  studioBg: 'envgen_studio_bg',
} as const;

export function lsGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
export function lsSet(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* storage blocked: keep going without persistence */
  }
}
export function lsJson<T>(key: string, fallback: T): T {
  const s = lsGet(key);
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

let idbStore: ReturnType<typeof createStore> | null = null;
const store = () => {
  if (!idbStore) idbStore = createStore('envelope-gen', 'kv');
  return idbStore;
};

/** Read the variant library: IndexedDB first, then migrate the legacy localStorage copy once. */
export async function loadLibrary<T>(): Promise<T[]> {
  try {
    const v = await get<T[]>(KEYS.lib, store());
    if (Array.isArray(v)) return v;
  } catch {
    /* IndexedDB unavailable */
  }
  const legacy = lsJson<T[]>(KEYS.lib, []);
  if (legacy.length) {
    try {
      await set(KEYS.lib, legacy, store());
      lsSet(KEYS.lib, null);
    } catch {
      /* keep the localStorage copy */
    }
  }
  return legacy;
}

export async function saveLibrary<T>(items: T[]): Promise<boolean> {
  try {
    await set(KEYS.lib, items, store());
    return true;
  } catch {
    try {
      localStorage.setItem(KEYS.lib, JSON.stringify(items));
      return true;
    } catch {
      return false;
    }
  }
}

/** Trigger a browser download of text or bytes. */
export function download(name: string, data: string | Uint8Array | Blob, type = 'application/octet-stream'): void {
  const blob = data instanceof Blob ? data : new Blob([data as BlobPart], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1500);
}
