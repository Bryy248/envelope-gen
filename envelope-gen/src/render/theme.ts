// Canvas colours = the design tokens of the scheme on screen (mirrors src/styles/tokens.css).
import { renderedScheme } from '../state/theme';

const DARK = {
  page: '#0f1a2e',
  card: '#172238',
  raised: '#2b3550',
  line: 'rgba(160,185,240,.18)',
  ink: '#e8eefc',
  mut: '#9aa9c7',
  blue: '#7fa8ff',
  green: '#6fd6a8',
  amber: '#f2c14e',
  red: '#e0452f',
  wall: '#2b3550',
  glass: 'rgba(255,255,255,.06)',
  font: '"Inter", system-ui, sans-serif',
  display: '"Instrument Sans", system-ui, sans-serif',
};
type Palette = { readonly [K in keyof typeof DARK]: string };
const LIGHT: Palette = {
  page: '#f4f5f3',
  card: '#ffffff',
  raised: '#eef0ed',
  line: '#dfe2df',
  ink: '#14181c',
  mut: '#5d656d',
  blue: '#2438d6',
  green: '#1a7f52',
  amber: '#8a5a00',
  red: '#c0352a',
  // mid-grey wall: light screen materials (aluminium, GFRC) must still stand out against it
  wall: '#7f8790',
  glass: 'rgba(20,40,80,.22)',
  font: DARK.font,
  display: DARK.display,
};

let forced: 'light' | 'dark' | null = null;
/** Draw with a fixed palette regardless of the screen (reports are always printed light). */
export function withPalette<R>(scheme: 'light' | 'dark', f: () => R): R {
  const prev = forced;
  forced = scheme;
  try {
    return f();
  } finally {
    forced = prev;
  }
}

/** Read at draw time, so every canvas picks the palette of the current scheme. */
export const T: Palette = new Proxy(DARK, {
  get: (_t, k: string) =>
    ((forced ?? (typeof document !== 'undefined' ? renderedScheme() : 'dark')) === 'light' ? LIGHT : DARK)[
      k as keyof Palette
    ],
});

/** Sequential palette for ML charts (legacy `mlSeq`). */
export const seqCol = (t: number): string => {
  const c = Math.max(0, Math.min(1, t));
  return `hsl(${Math.round(255 - 205 * c)},70%,${Math.round(28 + 32 * c)}%)`;
};
/** Diverging palette for correlations (legacy `mlDiv`). */
export const divCol = (v: number): string => {
  const m = Math.min(1, Math.abs(v));
  return v >= 0
    ? `hsl(24,${Math.round(35 + 50 * m)}%,${Math.round(90 - 40 * m)}%)`
    : `hsl(214,${Math.round(35 + 50 * m)}%,${Math.round(90 - 40 * m)}%)`;
};
/** Cluster colours: design spec order blue, green, amber, muted, then legacy extras. */
export const CLUSTER = [T.blue, T.green, T.amber, T.mut, '#9b6bd6', '#d9503a'];

/** Prepare a HiDPI canvas of CSS size w×h and return its 2D context in CSS pixels. */
export function prepCanvas(cv: HTMLCanvasElement, w: number, h: number): CanvasRenderingContext2D {
  const dpr = window.devicePixelRatio || 1;
  cv.style.width = w + 'px';
  cv.style.height = h + 'px';
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(h * dpr);
  const g = cv.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  g.font = `11px ${T.font}`;
  return g;
}
