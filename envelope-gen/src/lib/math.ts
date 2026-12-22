export const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x));
/** degrees → radians factor (legacy `R`) */
export const R = Math.PI / 180;

export const mean = (a: readonly number[]): number => a.reduce((s, v) => s + v, 0) / (a.length || 1);
/** population SD, never 0 (legacy `mlSd`) */
export const sdNZ = (a: readonly number[]): number => {
  const m = mean(a);
  return Math.sqrt(mean(a.map((v) => (v - m) ** 2))) || 1e-9;
};
/** median by upper-middle element (legacy `med`) */
export const med = (a: readonly number[]): number => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[s.length >> 1];
};

/** mulberry32 seeded PRNG; identical to the one used to record the golden files. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
