// v2 composite facade in the 2D elevation: facade-type zones (their own elevation, clipped) and accessories.
import {
  activeComponents,
  clipRect,
  finXs,
  floorsOf,
  hasComponents,
  maskCanvas,
  zoneParts,
  zoneTypeName,
} from '../core/components';
import type { Ctx } from '../core/context';
import { FACADE_TYPE_NAMES } from '../core/data/tables';
import { computeDesign } from '../core/evaluate';
import { KIND_COLOR } from '../core/geometry/components';
import { clamp } from '../lib/math';
import type { ElevationView } from './elevation2d';

const num = (p: Record<string, number | string>, k: string, d: number) =>
  typeof p[k] === 'number' ? (p[k] as number) : d;

export function drawComponents(
  cv: HTMLCanvasElement,
  ctx: Ctx,
  v: ElevationView,
  drawBase: (off: HTMLCanvasElement, sub: Ctx) => void,
): void {
  const S = ctx.S;
  if (!hasComponents(S)) return;
  const g = cv.getContext('2d')!,
    dpr = cv.width / v.W,
    X = (x: number) => v.ox + x * v.k,
    Y = (y: number) => v.oy + y * v.k;
  g.save();
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  for (const part of zoneParts(ctx, computeDesign)) {
    if (!part.zone) continue;
    const z = clipRect(part.zone.region, S),
      none = part.zone.type === 'none',
      mask = none ? maskCanvas(part.zone) : null,
      off = none ? null : document.createElement('canvas');
    if (off) drawBase(off, part.ctx);
    for (const r of part.rects) {
      g.save();
      g.beginPath();
      g.rect(X(r.x0), Y(r.y0), (r.x1 - r.x0) * v.k, (r.y1 - r.y0) * v.k);
      g.clip();
      if (off) g.drawImage(off, 0, 0, off.width, off.height, 0, 0, v.W, v.H);
      else if (mask) {
        // the photo's openings, stretched over the zone's own region
        g.imageSmoothingEnabled = false;
        g.drawImage(
          mask,
          X(part.zone.region.x0),
          Y(part.zone.region.y0),
          (part.zone.region.x1 - part.zone.region.x0) * v.k,
          (part.zone.region.y1 - part.zone.region.y0) * v.k,
        );
      }
      g.restore();
    }
    g.setLineDash([5, 4]);
    g.strokeStyle = 'rgba(255,255,255,.85)';
    g.lineWidth = 1.5;
    g.strokeRect(X(z.x0), Y(z.y0), (z.x1 - z.x0) * v.k, (z.y1 - z.y0) * v.k);
    g.setLineDash([]);
    g.font = '600 11px Inter, system-ui, sans-serif';
    const label = zoneTypeName(part.zone.type ?? S.ftype, FACADE_TYPE_NAMES);
    g.fillStyle = 'rgba(15,26,46,.8)';
    g.fillRect(X(z.x0) + 4, Y(z.y0) + 4, g.measureText(label).width + 10, 18);
    g.fillStyle = '#fff';
    g.fillText(label, X(z.x0) + 9, Y(z.y0) + 17);
  }
  const nf = floorsOf(S),
    fh = S.h / nf;
  for (const c of activeComponents(S)) {
    if (c.kind === 'screen') continue;
    const r = clipRect(c.region, S),
      col = c.color ?? KIND_COLOR[c.kind];
    g.fillStyle = col;
    g.strokeStyle = col;
    if (c.kind === 'fin') {
      const sp = Math.max(0.2, num(c.params, 'spacing', 3)),
        w = clamp(num(c.params, 'width', 0.3), 0.02, sp);
      for (const x of finXs(c, S)) {
        g.fillRect(X(x - w / 2), Y(r.y0), Math.max(1, w * v.k), (r.y1 - r.y0) * v.k);
        if (c.params.profile === 'curved') {
          // highlight down the middle reads as a rounded fin
          g.fillStyle = 'rgba(255,255,255,.18)';
          g.fillRect(X(x - w / 6), Y(r.y0), Math.max(1, (w / 3) * v.k), (r.y1 - r.y0) * v.k);
          g.fillStyle = col;
        }
      }
    } else if (c.kind === 'louver') {
      const b0 = num(c.params, 'band0', 0.55),
        b1 = num(c.params, 'band1', 0.75),
        pitch = Math.max(0.03, num(c.params, 'pitch', 0.1));
      g.lineWidth = Math.max(1, 0.03 * v.k);
      for (let f = 0; f < nf; f++)
        for (let y = f * fh + b0 * fh + pitch / 2; y < f * fh + b1 * fh; y += pitch) {
          if (y < r.y0 || y > r.y1) continue;
          g.beginPath();
          g.moveTo(X(r.x0), Y(y));
          g.lineTo(X(r.x1), Y(y));
          g.stroke();
        }
    } else if (c.kind === 'frame') {
      const px = Math.max(0.3, num(c.params, 'pitchX', 1.5)),
        py = Math.max(0.3, num(c.params, 'pitchY', 1.6)),
        w = Math.max(1, num(c.params, 'width', 0.08) * v.k);
      for (let x = r.x0; x <= r.x1 + 1e-6; x += px) g.fillRect(X(x) - w / 2, Y(r.y0), w, (r.y1 - r.y0) * v.k);
      for (let y = r.y0; y <= r.y1 + 1e-6; y += py) g.fillRect(X(r.x0), Y(y) - w / 2, (r.x1 - r.x0) * v.k, w);
    }
  }
  g.restore();
}
