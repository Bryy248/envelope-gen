// v2 precedent from a photo, shape-based (spec v2 §1): read solid/void, floors, piers/fins, louver bands, frame grids,
// planting and perforated areas, then rebuild the facade as components (bare-glazing zone with the photo's openings
// and colours, accessories, facade-type zones). Pure and deterministic; runs in the worker.
import { clamp } from '../../lib/math';
import {
  decodeMask,
  DEFAULT_DEPTH,
  encodeMask,
  finXs,
  newComponent,
  zonePalette,
  type FacadeComponent,
} from '../components';
import { MATERIAL_KEYS, MATERIALS, type MaterialKey } from '../data/tables';
import type { DesignParams } from '../types';
import { analyzeMask, rankMotifs, rgb2lab } from './match';

export type PixelLabel = 'solid' | 'glass' | 'frame' | 'plant';
export const LABELS: readonly PixelLabel[] = ['solid', 'glass', 'frame', 'plant'];

export interface PhotoInput {
  w: number;
  h: number;
  rgb: Uint8ClampedArray | Uint8Array;
}

export interface Cluster {
  lab: [number, number, number];
  rgb: [number, number, number];
  share: number;
  /** share of its pixels touching another cluster (thin elements score high) */
  edge: number;
  auto: PixelLabel;
  label: PixelLabel;
}

export interface PrecedentOptions {
  k?: number;
  floorH?: number;
  /** user corrections of cluster labels, by cluster index */
  labels?: Record<number, PixelLabel>;
  /** current facade, used when the floors cannot be read */
  S: Pick<DesignParams, 'w' | 'h' | 'az'>;
}

export interface FoundElement {
  kind: string;
  detail: string;
  measured: boolean;
}

export interface PrecedentResult {
  clusters: Cluster[];
  /** facade size from the photo (floors × floor height) */
  w: number;
  h: number;
  floors: number;
  floorsFound: boolean;
  wwr: number;
  mat: MaterialKey;
  components: FacadeComponent[];
  elements: FoundElement[];
  /** front-view similarity of the rebuilt model (solid/void IoU) and median colour distance (ΔE) */
  iou: number;
  dE: number;
  warnings: string[];
  /** label map of the analysed image, for the preview */
  labelMap: Uint8Array;
  aw: number;
  ah: number;
}

const hex = (c: number[]) => '#' + c.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
const median = (a: number[]) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
};

/** Box-downsample to at most `max` pixels on the long side. */
function downsample(I: PhotoInput, max: number): PhotoInput {
  const f = Math.min(1, max / Math.max(I.w, I.h));
  if (f === 1) return I;
  const w = Math.max(1, Math.round(I.w * f)),
    h = Math.max(1, Math.round(I.h * f)),
    rgb = new Uint8Array(w * h * 3),
    stride = I.rgb.length / (I.w * I.h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x / w) * I.w),
        x1 = Math.max(x0 + 1, Math.floor(((x + 1) / w) * I.w)),
        y0 = Math.floor((y / h) * I.h),
        y1 = Math.max(y0 + 1, Math.floor(((y + 1) / h) * I.h));
      let r = 0,
        g = 0,
        b = 0,
        n = 0;
      for (let yy = y0; yy < y1; yy++)
        for (let xx = x0; xx < x1; xx++) {
          const o = (yy * I.w + xx) * stride;
          r += I.rgb[o];
          g += I.rgb[o + 1];
          b += I.rgb[o + 2];
          n++;
        }
      rgb.set([r / n, g / n, b / n], (y * w + x) * 3);
    }
  return { w, h, rgb };
}

/** k-means in Lab with farthest-point seeding (deterministic). */
function kmeansLab(lab: Float32Array, n: number, k: number): { centers: number[][]; assign: Uint8Array } {
  const step = Math.max(1, Math.floor(n / 6000)),
    sample: number[] = [];
  for (let i = 0; i < n; i += step) sample.push(i);
  const d2 = (i: number, c: number[]) =>
    (lab[i * 3] - c[0]) ** 2 + (lab[i * 3 + 1] - c[1]) ** 2 + (lab[i * 3 + 2] - c[2]) ** 2;
  // start from the median-lightness pixel, then farthest points
  const byL = [...sample].sort((a, b) => lab[a * 3] - lab[b * 3]);
  const centers: number[][] = [[...lab.subarray(byL[byL.length >> 1] * 3, byL[byL.length >> 1] * 3 + 3)]];
  while (centers.length < k) {
    let bi = sample[0],
      bd = -1;
    for (const i of sample) {
      const d = Math.min(...centers.map((c) => d2(i, c)));
      if (d > bd) {
        bd = d;
        bi = i;
      }
    }
    centers.push([...lab.subarray(bi * 3, bi * 3 + 3)]);
  }
  const assign = new Uint8Array(n);
  for (let it = 0; it < 12; it++) {
    const sum = centers.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < n; i++) {
      let best = 0,
        bd = Infinity;
      for (let c = 0; c < k; c++) {
        const d = d2(i, centers[c]);
        if (d < bd) {
          bd = d;
          best = c;
        }
      }
      assign[i] = best;
      const s = sum[best];
      s[0] += lab[i * 3];
      s[1] += lab[i * 3 + 1];
      s[2] += lab[i * 3 + 2];
      s[3]++;
    }
    centers.forEach((c, j) => {
      if (sum[j][3]) for (let q = 0; q < 3; q++) c[q] = sum[j][q] / sum[j][3];
    });
  }
  return { centers, assign };
}

type Base = Omit<Cluster, 'auto' | 'label'>;
const isPlant = (c: Base) => c.lab[1] < -8 && -c.lab[1] > Math.abs(c.lab[2]) * 0.4 && c.lab[0] > 15 && c.lab[0] < 80;

/**
 * First-pass labels relative to the wall: the wall is the largest cluster among the lighter half; glass is clearly
 * darker than it (and not more colourful), or clearly bluer. Planting is green.
 */
function colourLabels(base: Base[]): PixelLabel[] {
  const used = base.map((c, j) => ({ c, j })).filter((x) => x.c.share > 0.005 && !isPlant(x.c));
  const byL = [...used].sort((a, b) => a.c.lab[0] - b.c.lab[0]);
  let acc = 0,
    medL = byL.length ? byL[byL.length - 1].c.lab[0] : 50;
  const tot = used.reduce((s, x) => s + x.c.share, 0);
  for (const x of byL) {
    acc += x.c.share;
    if (acc >= tot / 2) {
      medL = x.c.lab[0];
      break;
    }
  }
  const wall = used.filter((x) => x.c.lab[0] >= medL).sort((a, b) => b.c.share - a.c.share)[0] ?? used[0];
  const [Lw, aw, bw] = wall ? wall.c.lab : [70, 0, 0],
    chw = Math.hypot(aw, bw);
  const out = base.map((c, j): PixelLabel => {
    if (isPlant(c)) return 'plant';
    if (wall && j === wall.j) return 'solid';
    const [L, a, b] = c.lab,
      ch = Math.hypot(a, b);
    // glass is neutral (a dark but coloured cluster is a frame or a shadowed wall)
    if ((L < Lw - 12 && ch < Math.max(14, chw * 0.6)) || (b < bw - 10 && -b > Math.abs(a) && L < Lw + 5))
      return 'glass';
    return 'solid';
  });
  if (!out.includes('glass') && byL.length) out[byL[0].j] = 'glass';
  return out;
}

/**
 * Period (px) of a profile by autocorrelation: the highest peak after the correlation first turns negative
 * (a smooth profile correlates with itself at small lags without being periodic). Null if weak.
 */
function period(p: number[], lo: number, hi: number): { lag: number; r: number } | null {
  const n = p.length,
    m = p.reduce((s, v) => s + v, 0) / n,
    d = p.map((v) => v - m),
    v0 = d.reduce((s, v) => s + v * v, 0);
  if (v0 < 1e-9) return null;
  const r = (lag: number) => {
    let s = 0;
    for (let i = 0; i + lag < n; i++) s += d[i] * d[i + lag];
    return (s / v0) * (n / (n - lag));
  };
  let lag = 1;
  while (lag < n - 2 && r(lag) > 0) lag++;
  let best: { lag: number; r: number } | null = null;
  for (let l = Math.max(lag, Math.floor(lo)); l <= Math.min(n - 2, Math.ceil(hi)); l++) {
    const v = r(l);
    if (!best || v > best.r + 1e-9) best = { lag: l, r: v };
  }
  return best && best.r > 0.3 ? best : null;
}

/** Runs of indices where pred holds: [start, endExclusive]. */
function runs(n: number, pred: (i: number) => boolean): [number, number][] {
  const out: [number, number][] = [];
  let s = -1;
  for (let i = 0; i <= n; i++) {
    const on = i < n && pred(i);
    if (on && s < 0) s = i;
    if (!on && s >= 0) {
      out.push([s, i]);
      s = -1;
    }
  }
  return out;
}

export function analyzePrecedent(input: PhotoInput, o: PrecedentOptions): PrecedentResult {
  const I = downsample(input, 720),
    { w, h } = I,
    n = w * h,
    stride = I.rgb.length / n,
    floorH = o.floorH ?? 3.2,
    k = clamp(o.k ?? 5, 3, 8);
  const lab = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) lab.set(rgb2lab(I.rgb[i * stride], I.rgb[i * stride + 1], I.rgb[i * stride + 2]), i * 3);
  const L = (i: number) => lab[i * 3];

  // 1. colour clusters and their labels
  const km = kmeansLab(lab, n, k);
  const cnt = new Array(k).fill(0),
    edge = new Array(k).fill(0),
    rgbSum = Array.from({ length: k }, () => [0, 0, 0]);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x,
        c = km.assign[i];
      cnt[c]++;
      for (let q = 0; q < 3; q++) rgbSum[c][q] += I.rgb[i * stride + q];
      if (
        (x > 0 && km.assign[i - 1] !== c) ||
        (y > 0 && km.assign[i - w] !== c) ||
        (x < w - 1 && km.assign[i + 1] !== c) ||
        (y < h - 1 && km.assign[i + w] !== c)
      )
        edge[c]++;
    }
  const base = km.centers.map((c, j) => ({
    lab: c as [number, number, number],
    rgb: rgbSum[j].map((v) => (cnt[j] ? v / cnt[j] : 0)) as [number, number, number],
    share: cnt[j] / n,
    edge: cnt[j] ? edge[j] / cnt[j] : 0,
  }));
  const first = colourLabels(base);
  // frames: non-glass clusters whose borders are largely glass (a shadowed wall borders the wall instead)
  const nbGlass = new Array(k).fill(0),
    nbAll = new Array(k).fill(0);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x,
        c = km.assign[i];
      for (const j of [i - 1, i + 1, i - w, i + w]) {
        const d = km.assign[j];
        if (d === c) continue;
        nbAll[c]++;
        if (first[d] === 'glass') nbGlass[c]++;
      }
    }
  const mainSolid = base
    .map((c, j) => ({ c, j }))
    .filter((x) => first[x.j] === 'solid')
    .sort((a, b) => b.c.share - a.c.share)[0];
  const clusters: Cluster[] = base.map((c, j) => {
    let auto = first[j];
    if (auto === 'solid' && mainSolid && j !== mainSolid.j && nbAll[j] && nbGlass[j] / nbAll[j] > 0.3 && c.share < 0.3)
      auto = 'frame';
    return { ...c, auto, label: o.labels?.[j] ?? auto };
  });
  const LBL = new Uint8Array(n);
  for (let i = 0; i < n; i++) LBL[i] = LABELS.indexOf(clusters[km.assign[i]].label);
  const is = (i: number, l: PixelLabel) => LBL[i] === LABELS.indexOf(l);
  const elements: FoundElement[] = [],
    warnings: string[] = [];

  // 2. floors from the vertical rhythm of glass
  const rowGlass = Array.from({ length: h }, (_v, y) => {
    let s = 0;
    for (let x = 0; x < w; x++) if (is(y * w + x, 'glass')) s++;
    return s / w;
  });
  const pf = period(rowGlass, h / 14, h / 1.4);
  const floorsFound = !!pf;
  // without a rhythm the facade keeps the current width and the photo's proportions
  const H = pf ? Math.max(1, Math.round(h / pf.lag)) * floorH : (o.S.w * h) / w,
    floors = Math.max(1, Math.round(H / floorH));
  const W = (H * w) / h,
    mx = W / w,
    my = H / h;
  elements.push({
    kind: 'Floors',
    detail: `${floors} floor${floors > 1 ? 's' : ''} of ${floorH} m → facade ${W.toFixed(1)} × ${H.toFixed(1)} m`,
    measured: floorsFound,
  });
  if (!floorsFound)
    warnings.push(
      'No clear floor rhythm in the photo; the facade keeps the current width and the photo’s proportions.',
    );
  const components: FacadeComponent[] = [];
  const S0 = { w: W, h: H };

  // 3. piers / fins: columns that are solid over most of the height
  const colSolid = Array.from({ length: w }, (_v, x) => {
    let s = 0;
    for (let y = 0; y < h; y++) if (is(y * w + x, 'solid')) s++;
    return s / h;
  });
  const piers = runs(w, (x) => colSolid[x] >= 0.82).filter(([a, b]) => b - a >= 2 && b - a < w * 0.4);
  let pierCols = new Uint8Array(w);
  if (piers.length >= 2) {
    // uniform spacing fitted through the first and last pier (perspective makes the middle gaps uneven)
    const centers = piers.map(([a, b]) => (a + b) / 2),
      pitch = (centers[centers.length - 1] - centers[0]) / (centers.length - 1),
      wid = median(piers.map(([a, b]) => b - a));
    // curvature reads as a light-to-dark ramp across the pier (a flat pier is evenly lit)
    const ramps = piers.map(([a, b]) => {
      const cols = [];
      for (let x = a; x < b; x++) {
        let s = 0,
          c = 0;
        for (let y = 0; y < h; y++)
          if (is(y * w + x, 'solid')) {
            s += L(y * w + x);
            c++;
          }
        cols.push(c ? s / c : 0);
      }
      return Math.max(...cols) - Math.min(...cols);
    });
    const curved = median(ramps) > 9;
    // the main wall colour away from the piers: a flat pier in that colour is just wall, not a fin
    const wallVotes = new Array(k).fill(0),
      pierVotes = new Array(k).fill(0);
    for (let y = 0; y < h; y += 2)
      for (let x = 0; x < w; x += 2) {
        const i = y * w + x;
        if (!is(i, 'solid')) continue;
        if (piers.some(([a, b]) => x >= a && x < b)) pierVotes[km.assign[i]]++;
        else wallVotes[km.assign[i]]++;
      }
    const wallC = wallVotes.indexOf(Math.max(...wallVotes)),
      pierC = pierVotes.indexOf(Math.max(...pierVotes));
    const isFin = curved || (wallC !== pierC && Math.max(...wallVotes) > 0);
    if (isFin) {
      const pr: number[][] = [];
      piers.forEach(([a, b]) => {
        for (let x = a; x < b; x++)
          for (let y = 0; y < h; y += 2)
            if (is(y * w + x, 'solid')) pr.push([...I.rgb.subarray((y * w + x) * stride, (y * w + x) * stride + 3)]);
      });
      const col = [0, 1, 2].map((q) => median(pr.map((p) => p[q])));
      components.push(
        newComponent('fin', S0, {
          region: { x0: (centers[0] - wid / 2) * mx, x1: (centers[centers.length - 1] + wid / 2) * mx, y0: 0, y1: H },
          params: {
            spacing: +(pitch * mx).toFixed(2),
            width: +(wid * mx).toFixed(2),
            profile: curved ? 'curved' : 'straight',
            xs: centers.map((c) => (c * mx).toFixed(2)).join(','),
          },
          color: hex(col),
          depth: DEFAULT_DEPTH.fin,
          assumedDepth: true,
          source: 'image',
        }),
      );
      elements.push({
        kind: 'Vertical fins',
        detail: `${piers.length} × ${(wid * mx).toFixed(2)} m wide every ${(pitch * mx).toFixed(2)} m, ${curved ? 'curved' : 'straight'} profile, colour ${hex(col)}`,
        measured: true,
      });
    }
    pierCols = new Uint8Array(w);
    piers.forEach(([a, b]) => pierCols.fill(1, a, b));
  }

  // 4. louver bands: runs of rows with dense horizontal stripes inside the bays (each band becomes one component)
  {
    const e = new Array(h).fill(0);
    for (let y = 1; y < h; y++) {
      let sum = 0,
        c = 0;
      for (let x = 0; x < w; x++) {
        if (pierCols[x]) continue;
        sum += Math.abs(L(y * w + x) - L((y - 1) * w + x));
        c++;
      }
      e[y] = c ? sum / c : 0;
    }
    const es = e.map((_v, y) => {
        let t = 0;
        for (let d = -2; d <= 2; d++) t += e[clamp(y + d, 0, h - 1)];
        return t / 5;
      }),
      med = median(es);
    const cand = runs(h, (y) => es[y] > med * 1.5 && es[y] > 1.5).filter(([a, b]) => b - a >= Math.max(4, h * 0.02));
    const bays = runs(w, (x) => !pierCols[x]);
    const bx0 = bays.length ? bays[0][0] : 0,
      bx1 = bays.length ? bays[bays.length - 1][1] : w;
    for (const [a, b] of cand.slice(0, 6)) {
      // stripes: sign changes of the vertical gradient down the band, averaged over bay columns
      let flips = 0,
        cols = 0;
      for (let x = 0; x < w; x += 3) {
        if (pierCols[x]) continue;
        let prev = 0,
          f = 0;
        for (let y = Math.max(1, a); y < b; y++) {
          const g = L(y * w + x) - L((y - 1) * w + x),
            sgn = Math.abs(g) < 2 ? 0 : Math.sign(g);
          if (sgn && prev && sgn !== prev) f++;
          if (sgn) prev = sgn;
        }
        flips += f;
        cols++;
      }
      const stripes = cols ? flips / cols / 2 : 0;
      if (stripes < 2) continue;
      const bandM = (b - a) * my,
        pitch = clamp(bandM / stripes, 0.03, 0.4);
      const pr: number[][] = [];
      for (let y = a; y < b; y++)
        for (let x = 0; x < w; x += 2)
          if (!pierCols[x]) pr.push([...I.rgb.subarray((y * w + x) * stride, (y * w + x) * stride + 3)]);
      const col = [0, 1, 2].map((q) => median(pr.map((p) => p[q])));
      components.push(
        newComponent('louver', S0, {
          region: { x0: bx0 * mx, x1: bx1 * mx, y0: a * my, y1: b * my },
          params: { band0: 0, band1: 1, pitch: +pitch.toFixed(3), angle: 0 },
          color: hex(col),
          depth: DEFAULT_DEPTH.louver,
          assumedDepth: true,
          source: 'image',
        }),
      );
      elements.push({
        kind: 'Louver band',
        detail: `${(bandM * 100).toFixed(0)} cm band at ${(a * my).toFixed(1)} m from the top, about ${Math.round(stripes)} slats (pitch ${(pitch * 100).toFixed(0)} cm), colour ${hex(col)}`,
        measured: true,
      });
    }
  }

  // 5. window frame grid from a thin, distinct colour
  if (clusters.some((c) => c.label === 'frame')) {
    const colF = Array.from({ length: w }, (_v, x) => {
        let s = 0;
        for (let y = 0; y < h; y++) if (is(y * w + x, 'frame')) s++;
        return s / h;
      }),
      rowF = Array.from({ length: h }, (_v, y) => {
        let s = 0;
        for (let x = 0; x < w; x++) if (is(y * w + x, 'frame')) s++;
        return s / w;
      });
    const vr = runs(w, (x) => colF[x] > 0.35 && !pierCols[x]),
      hr = runs(h, (y) => rowF[y] > 0.35);
    if (vr.length >= 2 || hr.length >= 2) {
      const vp =
          vr.length >= 2 ? median(vr.slice(1).map((r, i) => (r[0] + r[1]) / 2 - (vr[i][0] + vr[i][1]) / 2)) * mx : W,
        hp = hr.length >= 2 ? median(hr.slice(1).map((r, i) => (r[0] + r[1]) / 2 - (hr[i][0] + hr[i][1]) / 2)) * my : H,
        wid = median([...vr, ...hr].map(([a, b]) => b - a)) * Math.min(mx, my);
      const fc = clusters.find((c) => c.label === 'frame')!;
      components.push(
        newComponent('frame', S0, {
          params: {
            pitchX: +clamp(vp, 0.3, 12).toFixed(2),
            pitchY: +clamp(hp, 0.3, 12).toFixed(2),
            width: +clamp(wid, 0.02, 0.3).toFixed(3),
          },
          color: hex(fc.rgb),
          depth: DEFAULT_DEPTH.frame,
          assumedDepth: true,
          source: 'image',
        }),
      );
      elements.push({
        kind: 'Window frames',
        detail: `mullions every ${vp.toFixed(2)} m, transoms every ${hp.toFixed(2)} m, colour ${hex(fc.rgb)}`,
        measured: true,
      });
    }
  }

  // 6. the photo's colour clusters at their places as a bare-glazing zone over the whole facade (photo resolution, ≤ 480 px)
  const cols = Math.min(w, 480),
    rows = Math.min(h, 480),
    grid = new Uint8Array(cols * rows),
    votes = new Uint32Array(k);
  let glassCells = 0;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const x0 = Math.floor((c / cols) * w),
        x1 = Math.max(x0 + 1, Math.floor(((c + 1) / cols) * w)),
        y0 = Math.floor((r / rows) * h),
        y1 = Math.max(y0 + 1, Math.floor(((r + 1) / rows) * h));
      votes.fill(0);
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) votes[km.assign[y * w + x]]++;
      let best = 0;
      for (let q = 1; q < k; q++) if (votes[q] > votes[best]) best = q;
      grid[r * cols + c] = best;
      if (clusters[best].label === 'glass') glassCells++;
    }
  const glassPx: number[][] = [],
    wallPx: number[][] = [];
  for (let i = 0; i < n; i += 3) {
    const p = [...I.rgb.subarray(i * stride, i * stride + 3)];
    if (is(i, 'glass')) glassPx.push(p);
    else if (is(i, 'solid') && !pierCols[i % w]) wallPx.push(p);
  }
  const med3 = (a: number[][], f: number[]) => (a.length ? [0, 1, 2].map((q) => median(a.map((p) => p[q]))) : f);
  const wallCol = med3(wallPx.length ? wallPx : glassPx, [200, 194, 184]),
    glassCol = med3(glassPx, [74, 90, 104]);
  const wwr = clamp((glassCells / grid.length) * 100, 5, 95);
  components.unshift(
    newComponent('screen', S0, {
      type: 'none',
      params: {
        mask: encodeMask(grid, cols, rows),
        palette: clusters.map((c) => hex(c.rgb)).join(','),
        glassSet: clusters.flatMap((c, j) => (c.label === 'glass' ? [j] : [])).join(','),
        wwr: Math.round(wwr),
      },
      source: 'image',
    }),
  );
  elements.push({
    kind: 'Openings',
    detail: `glass ${wwr.toFixed(0)} % of the facade, wall ${hex(wallCol)}, glass ${hex(glassCol)}`,
    measured: true,
  });

  // 7. planting: large green areas become living-facade zones
  {
    const plant = new Uint8Array(n);
    for (let i = 0; i < n; i++) plant[i] = is(i, 'plant') ? 1 : 0;
    const share = plant.reduce((s, v) => s + v, 0) / n;
    if (share > 0.04) {
      let x0 = w,
        x1 = 0,
        y0 = h,
        y1 = 0;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++)
          if (plant[y * w + x]) {
            x0 = Math.min(x0, x);
            x1 = Math.max(x1, x + 1);
            y0 = Math.min(y0, y);
            y1 = Math.max(y1, y + 1);
          }
      components.push(
        newComponent('screen', S0, {
          type: 'green',
          region: { x0: x0 * mx, x1: x1 * mx, y0: y0 * my, y1: y1 * my },
          source: 'image',
        }),
      );
      elements.push({
        kind: 'Planting',
        detail: `${(share * 100).toFixed(0)} % of the photo → living green facade zone`,
        measured: true,
      });
    }
  }

  // 8. perforated screen: many small regular holes in the solid
  {
    const holes = new Uint8Array(n);
    for (let i = 0; i < n; i++) holes[i] = is(i, 'glass') && !pierCols[i % w] ? 1 : 0;
    const d = analyzeMask(holes, w, h, W, H, false);
    if (d.n >= 24 && d.frac < 0.6 && d.cvArea < 0.9 && !piers.length) {
      const S1 = { ...(o.S as DesignParams), w: W, h: H };
      const best = rankMotifs(S1, d)[0];
      components.push(
        newComponent('screen', S0, {
          type: 'perf',
          params: { motif: best.m, open: Math.round(clamp(d.frac * 100, 10, 70)) },
          source: 'image',
        }),
      );
      elements.push({
        kind: 'Perforated screen',
        detail: `${d.n} openings, ${(d.frac * 100).toFixed(0)} % open → motif ${best.m}`,
        measured: true,
      });
    }
  }

  // 9. material from the wall colour; similarity of the rebuilt front view
  const wl = rgb2lab(wallCol[0], wallCol[1], wallCol[2]);
  let mat: MaterialKey = MATERIAL_KEYS[0],
    bd = Infinity;
  for (const m of MATERIAL_KEYS) {
    const c = MATERIALS[m][4],
      v = rgb2lab(parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)),
      dd = Math.hypot(wl[0] - v[0], wl[1] - v[1], wl[2] - v[2]);
    if (dd < bd) {
      bd = dd;
      mat = m;
    }
  }
  const sim = frontSimilarity(I, LBL, components, W, H);
  if (sim.iou < 0.7)
    warnings.push('Perspective or strong shadows may have shifted the clusters; correct the labels below and rebuild.');
  warnings.push('A single front photo shows no depth: fins, louvers and frames use assumed depths you can edit.');
  return {
    clusters,
    w: W,
    h: H,
    floors,
    floorsFound,
    wwr,
    mat,
    components,
    elements,
    iou: sim.iou,
    dE: sim.dE,
    warnings,
    labelMap: LBL,
    aw: w,
    ah: h,
  };
}

/** Solid/void IoU and colour distance between the photo and the rebuilt front view, on the analysis grid. */
export function frontSimilarity(
  I: PhotoInput,
  LBL: Uint8Array,
  comps: FacadeComponent[],
  W: number,
  H: number,
): { iou: number; dE: number } {
  const { w, h } = I,
    n = w * h,
    stride = I.rgb.length / n;
  const model = new Uint8Array(n),
    colour: (number[] | null)[] = new Array(n).fill(null);
  const zone = comps.find((c) => c.kind === 'screen' && c.type === 'none'),
    dm = zone && typeof zone.params.mask === 'string' ? decodeMask(zone.params.mask) : null;
  if (zone && dm) {
    const { colours, glass } = zonePalette(zone);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const v =
          dm.m[
            Math.min(dm.rows - 1, Math.floor((y / h) * dm.rows)) * dm.cols +
              Math.min(dm.cols - 1, Math.floor((x / w) * dm.cols))
          ];
        model[y * w + x] = glass.has(v) ? 1 : 0;
        colour[y * w + x] = colours[v] ?? null;
      }
  }
  // accessories seen from the front cover the glass behind them
  for (const c of comps) {
    if (c.kind !== 'fin' && c.kind !== 'frame') continue;
    const col = c.color ? [1, 3, 5].map((i) => parseInt(c.color!.slice(i, i + 2), 16)) : null;
    const paintX = (xa: number, xb: number, ya: number, yb: number) => {
      for (let y = Math.max(0, Math.floor((ya / H) * h)); y < Math.min(h, Math.ceil((yb / H) * h)); y++)
        for (let x = Math.max(0, Math.floor((xa / W) * w)); x < Math.min(w, Math.ceil((xb / W) * w)); x++) {
          model[y * w + x] = 0;
          if (col) colour[y * w + x] = col;
        }
    };
    const r = c.region,
      num = (k: string, d: number) => (typeof c.params[k] === 'number' ? (c.params[k] as number) : d);
    if (c.kind === 'fin') {
      const wd = num('width', 0.3);
      for (const x of finXs(c, { w: W, h: H })) paintX(x - wd / 2, x + wd / 2, r.y0, r.y1);
    }
  }
  let inter = 0,
    uni = 0;
  const des: number[] = [];
  const glassIdx = LABELS.indexOf('glass');
  for (let i = 0; i < n; i++) {
    const a = LBL[i] === glassIdx ? 1 : 0,
      b = model[i];
    if (a || b) uni++;
    if (a && b) inter++;
    const c = colour[i];
    if (c && i % 3 === 0) {
      const p = rgb2lab(I.rgb[i * stride], I.rgb[i * stride + 1], I.rgb[i * stride + 2]),
        q = rgb2lab(c[0], c[1], c[2]);
      des.push(Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
    }
  }
  return { iou: uni ? inter / uni : 1, dE: median(des) };
}
