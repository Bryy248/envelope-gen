// Colour maps for the CFD layers. Default set follows AeroBIM (Turbo for speed, Inferno for temperature,
// cool–warm for pressure); the colour-blind friendly set uses Viridis and Cividis. 256-entry RGB lookup tables.
import { clamp } from '../lib/math';

export type CmapName = 'turbo' | 'inferno' | 'coolwarm' | 'viridis' | 'cividis';
export type FlowField = 'speed' | 'temp' | 'utci' | 'pres';

function stops(st: number[][]): Uint8Array {
  const l = new Uint8Array(768);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let k = 0;
    while (k < st.length - 2 && t > st[k + 1][0]) k++;
    const a = st[k],
      b = st[k + 1],
      u = clamp((t - a[0]) / (b[0] - a[0]), 0, 1);
    for (let c = 0; c < 3; c++) l[i * 3 + c] = a[c + 1] + (b[c + 1] - a[c + 1]) * u;
  }
  return l;
}

function turbo(): Uint8Array {
  // Google's Turbo polynomial approximation (as in AeroBIM)
  const l = new Uint8Array(768);
  for (let i = 0; i < 256; i++) {
    const x = i / 255;
    const r =
      0.13572138 + x * (4.6153926 + x * (-42.66032258 + x * (132.13108234 + x * (-152.94239396 + x * 59.28637943))));
    const g = 0.09140261 + x * (2.19418839 + x * (4.84296658 + x * (-14.18503333 + x * (4.27729857 + x * 2.82956604))));
    const b =
      0.1066733 + x * (12.64194608 + x * (-60.58204836 + x * (110.36276771 + x * (-89.90310912 + x * 27.34824973))));
    l[i * 3] = clamp(r, 0, 1) * 255;
    l[i * 3 + 1] = clamp(g, 0, 1) * 255;
    l[i * 3 + 2] = clamp(b, 0, 1) * 255;
  }
  return l;
}

export const CMAPS: Record<CmapName, Uint8Array> = {
  turbo: turbo(),
  inferno: stops([
    [0, 20, 11, 52],
    [0.25, 101, 21, 110],
    [0.5, 188, 55, 84],
    [0.75, 249, 142, 9],
    [1, 252, 255, 164],
  ]),
  coolwarm: stops([
    [0, 40, 70, 200],
    [0.25, 120, 170, 255],
    [0.5, 228, 230, 232],
    [0.75, 250, 150, 110],
    [1, 190, 10, 40],
  ]),
  viridis: stops([
    [0, 68, 1, 84],
    [0.25, 59, 82, 139],
    [0.5, 33, 145, 140],
    [0.75, 94, 201, 98],
    [1, 253, 231, 37],
  ]),
  cividis: stops([
    [0, 0, 34, 78],
    [0.25, 64, 77, 107],
    [0.5, 124, 123, 120],
    [0.75, 188, 175, 111],
    [1, 254, 232, 56],
  ]),
};

export const FIELD_INFO: Record<FlowField, { label: string; unit: string; sym?: boolean; cmap: [CmapName, CmapName] }> =
  {
    speed: { label: 'Wind speed', unit: 'm/s', cmap: ['turbo', 'viridis'] },
    pres: { label: 'Pressure relative to ambient', unit: 'Pa', sym: true, cmap: ['coolwarm', 'cividis'] },
    temp: { label: 'Air temperature', unit: '°C', cmap: ['inferno', 'cividis'] },
    utci: { label: 'Outdoor heat stress (UTCI)', unit: '°C', cmap: ['inferno', 'cividis'] },
  };

export const lutFor = (f: FlowField, cvd: boolean): Uint8Array => CMAPS[FIELD_INFO[f].cmap[cvd ? 1 : 0]];

/** CSS gradient of a lookup table, for legends. */
export function cssGradient(lut: Uint8Array, dir = 'to top'): string {
  const s: string[] = [];
  for (let i = 0; i <= 8; i++) {
    const t = Math.round((i / 8) * 255) * 3;
    s.push(`rgb(${lut[t]},${lut[t + 1]},${lut[t + 2]})`);
  }
  return `linear-gradient(${dir},${s.join(',')})`;
}
