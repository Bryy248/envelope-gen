// Image input: segmentation, opening analysis, motif/material matching. Legacy `segmentImage`, `rgb2lab`,
// `kmeansRGB`, `analyzeMask`, `motifTemplates`, `rankMotifs`, `panelColor`, `analyzeImage`, `matSimOf`,
// `facadeMask`, `imgSim`, `ridgeRefine`, `matchImage`.
import { clamp, med } from '../../lib/math';
import type { Ctx } from '../context';
import { MATERIALS, MATERIAL_KEYS, MOTIFS, MOTIF_KEYS, type MaterialKey, type MotifKey } from '../data/tables';
import { build, shape } from '../geometry/facade';
import { hull, inPoly, parea, poly } from '../geometry/basics';
import { bayesRefine, type ParamRange } from '../ml/bo';
import { kmeans1D } from '../ml/kmeans';
import { ridgeRegress } from '../ml/regression';
import type { Build, ColorCluster, DesignParams, ImageState, MaskDesc, Pt, Rng } from '../types';

/** k-means on brightness → per-pixel rank 0..1. Legacy `segmentImage`. */
export function segmentImage(L: ArrayLike<number>, k: number): Float32Array {
  const km = kmeans1D(Array.from(L), k, 10),
    rank = new Array<number>(k);
  km.order.forEach((ci, r) => (rank[ci] = r / (k - 1 || 1)));
  const K = new Float32Array(L.length);
  for (let i = 0; i < L.length; i++) {
    let bi = 0,
      bd = 1e9;
    for (let c = 0; c < k; c++) {
      const d = Math.abs(L[i] - km.centroids[c]);
      if (d < bd) {
        bd = d;
        bi = c;
      }
    }
    K[i] = rank[bi];
  }
  return K;
}

/** Luminance per pixel from RGBA. Same weights as the legacy loader. */
export function luminance(rgb: ArrayLike<number>, w: number, h: number): Float32Array {
  const L = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) L[i] = (0.3 * rgb[i * 4] + 0.59 * rgb[i * 4 + 1] + 0.11 * rgb[i * 4 + 2]) / 255;
  return L;
}

export function hsl2rgb(h: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s,
    x = c * (1 - Math.abs(((h / 60) % 2) - 1)),
    m = l - c / 2;
  let r = 0,
    g = 0,
    b = 0;
  if (h < 60) {
    r = c;
    g = x;
  } else if (h < 120) {
    r = x;
    g = c;
  } else if (h < 180) {
    g = c;
    b = x;
  } else if (h < 240) {
    g = x;
    b = c;
  } else if (h < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }
  return [((r + m) * 255) | 0, ((g + m) * 255) | 0, ((b + m) * 255) | 0];
}

export const hex2rgb = (h: string): [number, number, number] => [
  parseInt(h.slice(1, 3), 16),
  parseInt(h.slice(3, 5), 16),
  parseInt(h.slice(5, 7), 16),
];

export function rgb2lab(r: number, g: number, b: number): [number, number, number] {
  const f = (v: number) => {
      v /= 255;
      return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    },
    R_ = f(r),
    G_ = f(g),
    B_ = f(b),
    X = (R_ * 0.4124 + G_ * 0.3576 + B_ * 0.1805) / 0.95047,
    Y = R_ * 0.2126 + G_ * 0.7152 + B_ * 0.0722,
    Z = (R_ * 0.0193 + G_ * 0.1192 + B_ * 0.9505) / 1.08883,
    q = (v: number) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
  return [116 * q(Y) - 16, 500 * (q(X) - q(Y)), 200 * (q(Y) - q(Z))];
}
export const dE = (a: number[], b: number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Farthest-point seeded k-means on RGB pixels. Legacy `kmeansRGB`. */
export function kmeansRGB(px: number[][], k: number): ColorCluster[] {
  if (px.length < k) return [{ c: px[0] || [128, 128, 128], f: 1 }];
  const C: number[][] = [px[0]];
  while (C.length < k) {
    let bi = 0,
      bd = -1;
    px.forEach((p, i) => {
      let d = 1e9;
      C.forEach((c) => {
        d = Math.min(d, Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]));
      });
      if (d > bd) {
        bd = d;
        bi = i;
      }
    });
    C.push(px[bi].slice());
  }
  const asg = new Array<number>(px.length).fill(0);
  for (let it = 0; it < 8; it++) {
    px.forEach((p, i) => {
      let bi = 0,
        bd = 1e9;
      C.forEach((c, j) => {
        const d = Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]);
        if (d < bd) {
          bd = d;
          bi = j;
        }
      });
      asg[i] = bi;
    });
    for (let j = 0; j < k; j++) {
      const s = [0, 0, 0];
      let n = 0;
      px.forEach((p, i) => {
        if (asg[i] === j) {
          s[0] += p[0];
          s[1] += p[1];
          s[2] += p[2];
          n++;
        }
      });
      if (n) C[j] = [s[0] / n, s[1] / n, s[2] / n];
    }
  }
  const cnt = new Array<number>(k).fill(0);
  asg.forEach((a) => cnt[a]++);
  return C.map((c, j) => ({ c, f: cnt[j] / px.length })).sort((a, b) => b.f - a.f);
}

interface Comp {
  a: number;
  cx: number;
  cy: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  px: number[];
  elong: number;
  ang: number;
  fill?: number;
  conv?: number;
  w?: number;
  h?: number;
  rad?: number;
  aspect?: number;
  am?: number;
}

/** Connected-component statistics of an opening mask. Legacy `analyzeMask`. */
export function analyzeMask(
  mask: Uint8Array,
  W: number,
  H: number,
  Sw: number,
  Sh: number,
  keepBig?: boolean,
): MaskDesc {
  const lab = new Int32Array(W * H).fill(-1),
    comps: Comp[] = [];
  let tot = 0;
  for (let i = 0; i < W * H; i++) tot += mask[i];
  for (let s = 0; s < W * H; s++) {
    if (!mask[s] || lab[s] >= 0) continue;
    const st = [s],
      px: number[] = [];
    lab[s] = comps.length;
    let sx = 0,
      sy = 0,
      sxx = 0,
      syy = 0,
      sxy = 0,
      x0 = 1e9,
      y0 = 1e9,
      x1 = -1,
      y1 = -1;
    while (st.length) {
      const q = st.pop()!,
        x = q % W,
        y = (q / W) | 0;
      px.push(q);
      sx += x;
      sy += y;
      sxx += x * x;
      syy += y * y;
      sxy += x * y;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (let d = 0; d < 4; d++) {
        const nx = x + (d === 0 ? 1 : d === 1 ? -1 : 0),
          ny = y + (d === 2 ? 1 : d === 3 ? -1 : 0);
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const z = ny * W + nx;
        if (mask[z] && lab[z] < 0) {
          lab[z] = comps.length;
          st.push(z);
        }
      }
    }
    const a = px.length,
      cx = sx / a,
      cy = sy / a,
      mxx = sxx / a - cx * cx + 1 / 12,
      myy = syy / a - cy * cy + 1 / 12,
      mxy = sxy / a - cx * cy,
      tr = mxx + myy,
      det = mxx * myy - mxy * mxy,
      disc = Math.sqrt(Math.max(0, (tr * tr) / 4 - det)),
      l1 = tr / 2 + disc,
      l2 = Math.max(tr / 2 - disc, 1e-6);
    comps.push({ a, cx, cy, x0, y0, x1, y1, px, elong: Math.sqrt(l1 / l2), ang: 0.5 * Math.atan2(2 * mxy, mxx - myy) });
  }
  const big = keepBig ? 1e9 : W * H * 0.35,
    valid = comps
      .filter((c) => c.a >= 3 && c.a <= big)
      .sort((p, q) => q.a - p.a)
      .slice(0, 400),
    hasBig = comps.some((c) => c.a > big);
  valid.forEach((c) => {
    c.fill = c.a / ((c.x1 - c.x0 + 1) * (c.y1 - c.y0 + 1));
    if (c.a <= 1500) {
      const pts: Pt[] = [];
      c.px.forEach((q) => {
        const x = q % W,
          y = (q / W) | 0;
        pts.push([x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]);
      });
      const hv = hull(pts);
      c.conv = Math.min(1, c.a / Math.max(parea(hv), 1e-6));
    } else c.conv = 1;
    c.w = c.x1 - c.x0 + 1;
    c.h = c.y1 - c.y0 + 1;
    {
      let rmx = 0,
        rmn = 1e9;
      if (c.a <= 1500) {
        c.px.forEach((q) => {
          const x = q % W,
            y = (q / W) | 0;
          let bd = false;
          for (let d = 0; d < 4 && !bd; d++) {
            const nx = x + (d === 0 ? 1 : d === 1 ? -1 : 0),
              ny = y + (d === 2 ? 1 : d === 3 ? -1 : 0);
            if (nx < 0 || ny < 0 || nx >= W || ny >= H || !mask[ny * W + nx]) bd = true;
          }
          if (bd) {
            const r = Math.hypot(x - c.cx, y - c.cy);
            if (r > rmx) rmx = r;
            if (r < rmn) rmn = r;
          }
        });
        c.rad = rmx / Math.max(rmn, 0.5);
      } else c.rad = 1.5;
    }
    c.aspect = ((c.x1 - c.x0 + 1) * Sw) / W / (((c.y1 - c.y0 + 1) * Sh) / H);
    c.am = c.a * (Sw / W) * (Sh / H);
  });
  const n = valid.length,
    ar = valid.map((c) => c.am!),
    mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / (a.length || 1),
    sd = (a: number[]) => {
      const m = mean(a);
      return Math.sqrt(mean(a.map((v) => (v - m) ** 2)));
    };
  const nn: number[] = [],
    nnA: number[] = [];
  valid.forEach((c, i) => {
    let bd = 1e9,
      bj = -1;
    valid.forEach((o, j) => {
      if (i === j) return;
      const d = Math.hypot(((c.cx - o.cx) * Sw) / W, ((c.cy - o.cy) * Sh) / H);
      if (d < bd) {
        bd = d;
        bj = j;
      }
    });
    if (bj >= 0) {
      nn.push(bd);
      nnA.push(valid[bj].am!);
    }
  });
  let corr = 0;
  if (nn.length > 3) {
    const a = valid.slice(0, nnA.length).map((c) => c.am!),
      ma = mean(a),
      mb = mean(nnA);
    let num = 0,
      da = 0,
      db = 0;
    a.forEach((v, i) => {
      num += (v - ma) * (nnA[i] - mb);
      da += (v - ma) ** 2;
      db += (nnA[i] - mb) ** 2;
    });
    corr = da && db ? num / Math.sqrt(da * db) : 0;
  }
  const el = valid.filter((c) => c.elong > 1.25),
    dev = el.map((c) => {
      const a = (Math.abs(c.ang) * 180) / Math.PI;
      return Math.min(a, Math.abs(90 - a));
    });
  const lng = valid.filter((c) => c.elong > 2);
  return {
    n,
    frac: tot / (W * H),
    medFill: med(valid.map((c) => c.fill!)),
    medConv: med(valid.map((c) => c.conv!)),
    medAspect: med(valid.map((c) => c.aspect!)) || 1,
    cvArea: mean(ar) ? sd(ar) / mean(ar) : 0,
    nnCV: nn.length && mean(nn) ? sd(nn) / mean(nn) : 0,
    corr,
    meanDev: dev.length ? mean(dev) : 0,
    pitch: nn.length ? mean(nn) : 0,
    hFrac: lng.length ? lng.filter((c) => Math.abs(c.ang) < Math.PI / 4).length / lng.length : 0.5,
    elongMed: med(valid.map((c) => c.elong)) || 1,
    medRad: med(valid.map((c) => c.rad!)) || 1.2,
    medW: med(valid.map((c) => c.w!)) || 6,
    medH: med(valid.map((c) => c.h!)) || 6,
    sdFill: sd(valid.map((c) => c.fill!)),
    sdConv: sd(valid.map((c) => c.conv!)),
    continuous: n < 4 || hasBig,
  };
}

/** Rasterised descriptor of each motif at a given pixel pitch. Legacy `motifTemplates`. */
export function motifTemplates(
  S: DesignParams,
  wp: number,
  hp: number,
): Record<string, { fill: number; conv: number; rad: number }> {
  const T: Record<string, { fill: number; conv: number; rad: number }> = {};
  wp = clamp(Math.round(wp), 3, 60);
  hp = clamp(Math.round(hp), 3, 60);
  const W2 = wp + 2,
    H2 = hp + 2;
  MOTIF_KEYS.forEach((m) => {
    if (m === 'mixed') return;
    const Q = shape(S, m, 0, 0, 1, 1, 0.45, 1, 0, 0, 0);
    let a = 1e9,
      b = 1e9,
      c = -1e9,
      d = -1e9;
    Q.forEach((z) => {
      a = Math.min(a, z[0]);
      c = Math.max(c, z[0]);
      b = Math.min(b, z[1]);
      d = Math.max(d, z[1]);
    });
    let fs = 0,
      cs = 0,
      rs = 0,
      k = 0;
    (
      [
        [0, 0],
        [0.5, 0],
        [0, 0.5],
        [0.5, 0.5],
      ] as const
    ).forEach(([ox, oy]) => {
      const mk = new Uint8Array(W2 * H2);
      for (let j = 0; j < H2; j++)
        for (let i = 0; i < W2; i++) {
          const u = (i + 0.5 - W2 / 2 - ox) / (wp - 0.5),
            v = (j + 0.5 - H2 / 2 - oy) / (hp - 0.5),
            x = a + (u + 0.5) * (c - a),
            y = b + (v + 0.5) * (d - b);
          mk[j * W2 + i] = inPoly(x, y, Q) ? 1 : 0;
        }
      const dd = analyzeMask(mk, W2, H2, 1, 1, true);
      if (dd.n) {
        fs += dd.medFill;
        cs += dd.medConv;
        rs += dd.medRad;
        k++;
      }
    });
    T[m] = { fill: k ? fs / k : 0, conv: k ? cs / k : 0, rad: k ? rs / k : 1 };
  });
  return T;
}

export function rankMotifs(S: DesignParams, d: MaskDesc): { m: MotifKey; dist: number }[] {
  const T = motifTemplates(S, d.medW, d.medH),
    slot = d.medFill > 0.8 && (d.medAspect > 2.4 || d.medAspect < 1 / 2.4);
  if (d.continuous && d.n < 4)
    return [
      { m: d.hFrac >= 0.5 ? 'hslot' : 'vslot', dist: 0 },
      { m: 'square', dist: 0.5 },
      { m: 'hslot', dist: 0.6 },
    ];
  let r = (Object.keys(T) as MotifKey[])
    .map((m) => ({
      m,
      dist:
        Math.pow(d.medFill - T[m].fill, 2) +
        1.5 * Math.pow(d.medConv - T[m].conv, 2) +
        8 * Math.pow(d.medRad - T[m].rad, 2),
    }))
    .sort((a, b) => a.dist - b.dist);
  {
    const pr = [
        'square',
        'circle',
        'hex',
        'diamond',
        'leaf',
        'voronoi',
        'cross',
        'folded',
        'vslot',
        'hslot',
        'kinetic',
      ],
      rk = (m: string) => {
        const i = pr.indexOf(m);
        return i < 0 ? 99 : i;
      };
    if (r.length > 1 && r[1].dist - r[0].dist < 0.03 && rk(r[1].m) < rk(r[0].m)) r = [r[1], r[0], ...r.slice(2)];
  }
  if (d.n >= 12 && d.sdFill > 0.12 && d.sdConv > 0.08) r = [{ m: 'mixed', dist: 0 }, ...r];
  if (slot)
    r = [{ m: d.medAspect > 1 ? 'hslot' : 'vslot', dist: 0 }, ...r.filter((x) => x.m !== 'hslot' && x.m !== 'vslot')];
  return r;
}

function panelColor(S: DesignParams, I: ImageState): ColorCluster[] {
  const px: number[][] = [];
  for (let i = 0; i < I.w * I.h; i += Math.max(1, Math.floor((I.w * I.h) / 3000))) {
    const r = I.K[i],
      open = S.imginv ? r < 0.5 : r >= 0.5;
    if (!open) px.push([I.rgb[i * 4], I.rgb[i * 4 + 1], I.rgb[i * 4 + 2]]);
  }
  if (px.length < 5)
    for (let i = 0; i < I.w * I.h; i += Math.max(1, Math.floor((I.w * I.h) / 3000)))
      px.push([I.rgb[i * 4], I.rgb[i * 4 + 1], I.rgb[i * 4 + 2]]);
  return kmeansRGB(px, 2);
}

/** Opening mask + descriptors + material colour ranking on S.img. Legacy `analyzeImage`. */
export function analyzeImage(S: DesignParams): void {
  const I = S.img;
  if (!I || !I.rgb) return;
  const Wa = 128,
    Ha = clamp(Math.round((128 * S.h) / S.w), 24, 160);
  I.Wa = Wa;
  I.Ha = Ha;
  const mask = new Uint8Array(Wa * Ha);
  for (let j = 0; j < Ha; j++)
    for (let i = 0; i < Wa; i++) {
      const sx = Math.min(I.w - 1, Math.floor(((i + 0.5) / Wa) * I.w)),
        sy = Math.min(I.h - 1, Math.floor(((j + 0.5) / Ha) * I.h)),
        r = I.K[sy * I.w + sx];
      mask[j * Wa + i] = (S.imginv ? r < 0.5 : r >= 0.5) ? 1 : 0;
    }
  I.mask = mask;
  I.desc = analyzeMask(mask, Wa, Ha, S.w, S.h);
  const pc = panelColor(S, I);
  I.panels = pc;
  I.panel = pc[0].c;
  I.panelLab = rgb2lab(pc[0].c[0], pc[0].c[1], pc[0].c[2]);
  const rankFor = (c: number[]) => {
    const L = rgb2lab(c[0], c[1], c[2]);
    return MATERIAL_KEYS.map((m) => ({ m, dE: dE(L, rgb2lab(...hex2rgb(MATERIALS[m][4]))) })).sort(
      (a, b) => a.dE - b.dE,
    );
  };
  I.matRank = rankFor(pc[0].c);
  I.matRank2 = pc.length > 1 && pc[1].f > 0.15 ? rankFor(pc[1].c) : null;
}

export function matSimOf(S: DesignParams, m: MaterialKey): number {
  const I = S.img;
  if (!I || !I.panelLab) return 0;
  return 1 - clamp(dE(I.panelLab, rgb2lab(...hex2rgb(MATERIALS[m][4]))) / 60, 0, 1);
}

export function facadeMask(S: DesignParams, Bt: Build, Wa: number, Ha: number): Uint8Array {
  const m = new Uint8Array(Wa * Ha);
  if (Bt.kin) m.fill(1);
  Bt.sh.forEach((q) => {
    let a = 1e9,
      b = 1e9,
      c = -1e9,
      d = -1e9;
    q.forEach((z) => {
      if (z[0] < a) a = z[0];
      if (z[0] > c) c = z[0];
      if (z[1] < b) b = z[1];
      if (z[1] > d) d = z[1];
    });
    const i0 = Math.max(0, Math.floor((a / S.w) * Wa)),
      i1 = Math.min(Wa - 1, Math.ceil((c / S.w) * Wa)),
      j0 = Math.max(0, Math.floor((b / S.h) * Ha)),
      j1 = Math.min(Ha - 1, Math.ceil((d / S.h) * Ha));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++)
        if (inPoly(((i + 0.5) / Wa) * S.w, ((j + 0.5) / Ha) * S.h, q)) m[j * Wa + i] = Bt.kin ? 0 : 1;
  });
  return m;
}

/** Opening-pattern similarity 0..1 between a build and the loaded image. Legacy `imgSim`. */
export function imgSim(S: DesignParams, Bt: Build): number {
  const I = S.img;
  if (!I || !I.desc) return 0;
  const Wa = I.Wa!,
    Ha = I.Ha!,
    mf = facadeMask(S, Bt, Wa, Ha),
    P = poly(S),
    G = 12;
  let se = 0,
    cnt = 0;
  for (let gy = 0; gy < G; gy++)
    for (let gx = 0; gx < G; gx++) {
      let a = 0,
        b = 0,
        n = 0;
      const x0 = Math.floor((gx * Wa) / G),
        x1 = Math.floor(((gx + 1) * Wa) / G),
        y0 = Math.floor((gy * Ha) / G),
        y1 = Math.floor(((gy + 1) * Ha) / G);
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          if (P && !inPoly(((x + 0.5) / Wa) * S.w, ((y + 0.5) / Ha) * S.h, P)) continue;
          a += I.mask![y * Wa + x];
          b += mf[y * Wa + x];
          n++;
        }
      if (n) {
        se += ((a - b) / n) ** 2;
        cnt++;
      }
    }
  const s1 = 1 - clamp((cnt ? Math.sqrt(se / cnt) : 0.5) / 0.5, 0, 1),
    d = analyzeMask(mf, Wa, Ha, S.w, S.h),
    t = I.desc;
  const dist =
    Math.abs(d.medFill - t.medFill) +
    Math.abs(d.medConv - t.medConv) +
    0.5 * Math.abs(Math.log(Math.max(d.medAspect, 0.05) / Math.max(t.medAspect, 0.05))) +
    0.5 * Math.abs(d.cvArea - t.cvArea) +
    0.5 * Math.abs(d.nnCV - t.nnCV) +
    2 * Math.abs(d.frac - t.frac);
  return 0.5 * s1 + 0.5 * (1 - clamp(dist / 2.5, 0, 1));
}

export const IMGKEYS: readonly ParamRange[] = [
  ['open', 15, 70],
  ['sz', 0, 100],
  ['asp', 40, 250],
  ['gv', 0, 70],
  ['cl', 0, 100],
  ['rot', 0, 60],
  ['mod', 0.4, 1.5],
];

/** Ridge-regression-guided local refinement (or GP-BO when enabled). Legacy `ridgeRefine`. */
export function ridgeRefine(
  ev: (p: Record<string, number>) => number,
  keys: readonly ParamRange[],
  start: Record<string, number>,
  nS: number,
  nStep: number,
  rng: Rng,
  useBo: boolean,
): { p: Record<string, number>; s: number } {
  if (useBo) return bayesRefine(ev, keys, start, nS, nStep, rng);
  const fix = (k: string, v: number) => (k === 'mod' ? +v.toFixed(2) : Math.round(v)),
    samples: { p: Record<string, number>; s: number }[] = [];
  for (let t = 0; t < nS; t++) {
    const p = { ...start };
    keys.forEach(([k, lo, hi]) => {
      p[k] = fix(k, clamp(start[k] + (rng() - 0.5) * 2 * 0.18 * (hi - lo), lo, hi));
    });
    samples.push({ p, s: ev(p) });
  }
  samples.push({ p: { ...start }, s: ev(start) });
  samples.sort((a, b) => b.s - a.s);
  let best = samples[0];
  const nm = (p: Record<string, number>) => keys.map(([k, lo, hi]) => (p[k] - lo) / (hi - lo)),
    beta = ridgeRegress(
      samples.map((s) => [1, ...nm(s.p)]),
      samples.map((s) => s.s),
      0.5,
    ),
    grad = beta.slice(1);
  for (let t = 0; t < nStep; t++) {
    const p = { ...best.p };
    keys.forEach(([k, lo, hi], i) => {
      p[k] = fix(
        k,
        clamp(
          p[k] + (hi - lo) * 0.12 * (rng() * 0.6 + 0.4) * (grad[i] >= 0 ? 1 : -1) * (rng() < 0.85 ? 1 : -1),
          lo,
          hi,
        ),
      );
    });
    const s = ev(p);
    if (s > best.s) best = { p, s };
  }
  return best;
}

/** Match motif, material and variation parameters to the loaded image. Legacy `matchImage`. Mutates ctx.S. */
export function matchImage(ctx: Ctx, useBo: boolean): string | null {
  const S = ctx.S;
  const I = S.img;
  if (!I || !I.desc) return null;
  const d = I.desc,
    save = { ...S },
    mr = rankMotifs(S, d),
    mat = I.matRank![0].m,
    isSlot = (m: string) => m === 'hslot' || m === 'vslot';
  let s = 0,
    n = 0;
  for (let i = 0; i < I.K.length; i += 3) {
    const r = S.imginv ? 1 - I.K[i] : I.K[i];
    s += 0.2 + 1.6 * r;
    n++;
  }
  const avgMult = s / Math.max(n, 1);
  const start: Partial<DesignParams> & Record<string, unknown> = {
    mat,
    alb: Math.round(MATERIALS[mat][1] * 100),
    motif: mr[0].m,
    open: clamp(Math.round((d.frac * 100) / avgMult), 15, 70),
    sz: clamp(Math.round(d.cvArea * 120), 0, 100),
    asp: isSlot(mr[0].m) ? 100 : clamp(Math.round(d.medAspect * 100), 40, 250),
    gv: clamp(Math.round(d.nnCV * 120), 0, 70),
    cl: clamp(Math.round(Math.max(0, d.corr) * 100), 0, 100),
    rot: clamp(Math.round(d.meanDev * 2), 0, 60),
    mod: d.n >= 6 ? clamp(+(Math.round(d.pitch / 0.05) * 0.05).toFixed(2), 0.4, 1.5) : S.mod,
  };
  const simFor = (p: Partial<DesignParams>) => {
      const sv = { ...S };
      Object.assign(S, p);
      const Bt = build(ctx),
        v = imgSim(S, Bt);
      Object.assign(S, sv);
      return v;
    },
    sim0 = simFor(start);
  let best: { p: Partial<DesignParams>; s: number } = { p: start, s: sim0 };
  let first: { p: Partial<DesignParams>; s: number } | null = null;
  mr.slice(0, 3).forEach((c, idx) => {
    const st = { ...start, motif: c.m, asp: isSlot(c.m) ? 100 : start.asp },
      r = ridgeRefine(
        (p) => simFor({ ...st, ...p }),
        IMGKEYS,
        st as unknown as Record<string, number>,
        10,
        5,
        ctx.rng,
        useBo,
      ),
      cand = { p: { ...st, ...r.p }, s: r.s };
    if (idx === 0) {
      first = cand;
      best = cand;
    } else if (cand.s > first!.s + 0.03 && cand.s > best.s) best = cand;
  });
  Object.assign(S, save);
  Object.assign(S, best.p);
  const bp = best.p as DesignParams;
  const m2 = I.matRank2
    ? ` A second material colour covers ${(I.panels![1].f * 100).toFixed(0)}% of the solid area (nearest library match: ${MATERIALS[I.matRank2[0].m][0]}). Set it manually as the second material.`
    : '';
  return `Matched to the image. Material: ${MATERIALS[mat][0]} (colour distance ΔE ${I.matRank![0].dE.toFixed(0)}; runner-up ${MATERIALS[I.matRank![1].m][0]}). Motif: ${MOTIFS[bp.motif][0]} (median opening fill ${(d.medFill * 100).toFixed(0)}%, convexity ${(d.medConv * 100).toFixed(0)}%, ${d.n} openings found). Derived variation: open ${bp.open}%, size variation ${bp.sz}%, aspect ${bp.asp}%, grid rhythm ${bp.gv}%, clustering ${bp.cl}%, rotation ±${bp.rot}°, module ${bp.mod} m. Opening-pattern similarity ${(sim0 * 100).toFixed(0)}% → ${(best.s * 100).toFixed(0)}% after ridge-guided refinement.${m2} Closest motif candidates: ${mr
    .slice(0, 3)
    .map((x) => MOTIFS[x.m][0])
    .join(
      ', ',
    )} (circle, hexagon, leaf and Voronoi look alike at low resolution).${d.continuous ? ' The openings in this image merge into one large region, so shape matching is weak; check the layers and Invert.' : ''} Limits: a single 2D photo gives no depth, fold or thickness, and perspective or shadows can shift the clusters.`;
}
