// Canvas colours = the design tokens (dark theme, values from the legacy HTML). Mirrors src/styles/tokens.css.
export const T = {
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
} as const;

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
