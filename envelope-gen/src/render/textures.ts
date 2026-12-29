// Spec #007: procedural normal maps (no downloads). A seeded height field per finish is turned into a tangent-space
// normal map with central differences; 256² tiles, repeated per metre by the caller.
import * as THREE from 'three';
import { mulberry32 } from '../lib/math';

export type Finish = 'brushed' | 'porous' | 'fine';
const N = 256;

function heightField(kind: Finish): Float32Array {
  const rnd = mulberry32(kind === 'brushed' ? 11 : kind === 'porous' ? 23 : 37),
    h = new Float32Array(N * N);
  if (kind === 'brushed') {
    // long horizontal streaks: each row is a random walk, rows nearly independent
    for (let y = 0; y < N; y++) {
      let v = rnd();
      for (let x = 0; x < N; x++) {
        v += (rnd() - 0.5) * 0.08;
        h[y * N + x] = v + (rnd() - 0.5) * 0.15;
      }
    }
  } else {
    // value noise at two scales; "porous" adds small pits
    const grid = (cells: number) => {
      const g = Array.from({ length: (cells + 1) * (cells + 1) }, () => rnd());
      return (x: number, y: number) => {
        const fx = (x / N) * cells,
          fy = (y / N) * cells,
          ix = Math.floor(fx),
          iy = Math.floor(fy),
          tx = fx - ix,
          ty = fy - iy,
          at = (a: number, b: number) => g[(b % cells) * (cells + 1) + (a % cells)],
          s = (t: number) => t * t * (3 - 2 * t);
        const top = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * s(tx),
          bot = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * s(tx);
        return top + (bot - top) * s(ty);
      };
    };
    const a = grid(8),
      b = grid(32);
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) h[y * N + x] = a(x, y) * 0.6 + b(x, y) * 0.4 + (rnd() - 0.5) * 0.1;
    if (kind === 'porous')
      for (let k = 0; k < 900; k++) {
        const cx = Math.floor(rnd() * N),
          cy = Math.floor(rnd() * N),
          r = 1 + rnd() * 2;
        for (let y = -3; y <= 3; y++)
          for (let x = -3; x <= 3; x++) {
            const d = Math.hypot(x, y);
            if (d < r) h[((cy + y + N) % N) * N + ((cx + x + N) % N)] -= 0.4 * (1 - d / r);
          }
      }
  }
  return h;
}

/** A tiling normal map for one finish. The caller owns (and disposes) the texture. */
export function normalTexture(kind: Finish): THREE.DataTexture {
  const h = heightField(kind),
    k = kind === 'brushed' ? 3 : 2,
    data = new Uint8Array(N * N * 4),
    at = (x: number, y: number) => h[((y + N) % N) * N + ((x + N) % N)];
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * k,
        dy = (at(x, y + 1) - at(x, y - 1)) * k,
        l = Math.hypot(dx, dy, 1),
        i = (y * N + x) * 4;
      data[i] = Math.round(((-dx / l) * 0.5 + 0.5) * 255);
      data[i + 1] = Math.round(((-dy / l) * 0.5 + 0.5) * 255);
      data[i + 2] = Math.round(((1 / l) * 0.5 + 0.5) * 255);
      data[i + 3] = 255;
    }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}
