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

// ------------------------------------------------------------------ #010 material colour textures
export type MaterialTex = 'brushed' | 'smooth' | 'grain' | 'stone' | 'clay' | 'concrete' | 'glaze';
const texCache = new Map<string, HTMLCanvasElement>();

/**
 * A 128² tiling colour tile for a material: the material colour modulated by a pattern whose mean is ~1, so the
 * average colour stays the material colour (data and image matching are unaffected). One tile ≈ 1 m in the 3D view.
 */
export function materialTile(tex: MaterialTex, hex: string): HTMLCanvasElement {
  const key = tex + hex;
  const hit = texCache.get(key);
  if (hit) return hit;
  const M = 128,
    cv = document.createElement('canvas');
  cv.width = cv.height = M;
  const g = cv.getContext('2d')!,
    img = g.createImageData(M, M),
    d = img.data,
    n = parseInt(hex.slice(1), 16),
    base = [(n >> 16) & 255, (n >> 8) & 255, n & 255],
    rnd = mulberry32(tex.length * 97 + n),
    noise = Array.from({ length: 17 * 17 }, () => rnd()),
    vn = (x: number, y: number, c: number) => {
      const fx = (x / M) * c,
        fy = (y / M) * c,
        ix = Math.floor(fx),
        iy = Math.floor(fy),
        tx = fx - ix,
        ty = fy - iy,
        at = (a: number, b: number) => noise[(b % c) * 17 + (a % c)];
      const top = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * tx,
        bot = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * tx;
      return top + (bot - top) * ty;
    };
  for (let y = 0; y < M; y++)
    for (let x = 0; x < M; x++) {
      let f = 1;
      const r = rnd() - 0.5;
      switch (tex) {
        case 'brushed':
          f = 1 + 0.05 * Math.sin(y * 1.7 + vn(x, y, 4) * 6) + 0.03 * r;
          break;
        case 'grain': {
          // timber grain: wavy bands along x, a few darker growth lines
          const w = y / M + 0.012 * Math.sin((x / M) * Math.PI * 2) + 0.02 * vn(x, y, 4);
          f = 1 + 0.07 * Math.sin(w * Math.PI * 2 * 11) + 0.05 * (vn(x, y, 16) - 0.5) + 0.03 * r;
          break;
        }
        case 'stone':
          f = 1 + 0.22 * (vn(x, y, 4) - 0.5) + 0.14 * (vn(x, y, 16) - 0.5) + 0.1 * r;
          break;
        case 'clay':
          f = 1 + 0.12 * (vn(x, y, 8) - 0.5) + 0.05 * r;
          break;
        case 'concrete':
          f = 1 + 0.08 * (vn(x, y, 8) - 0.5) + 0.07 * r + (rnd() < 0.004 ? -0.25 : 0);
          break;
        case 'glaze':
          f = 1 + 0.04 * (vn(x, y, 4) - 0.5);
          break;
        default:
          f = 1 + 0.02 * r;
      }
      const o = (y * M + x) * 4;
      for (let c = 0; c < 3; c++) d[o + c] = Math.max(0, Math.min(255, Math.round(base[c] * f)));
      d[o + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  // joints: board, stone and porcelain cladding is laid in courses
  if (tex === 'grain' || tex === 'stone' || tex === 'glaze' || tex === 'clay') {
    g.fillStyle = 'rgba(0,0,0,.18)';
    const rows = tex === 'grain' ? 4 : 2;
    for (let i = 0; i < rows; i++) g.fillRect(0, (i * M) / rows, M, 1);
    if (tex !== 'grain') for (let i = 0; i < rows; i++) g.fillRect(((i % 2) * M) / 2, (i * M) / rows, 1, M / rows);
  }
  texCache.set(key, cv);
  return cv;
}
