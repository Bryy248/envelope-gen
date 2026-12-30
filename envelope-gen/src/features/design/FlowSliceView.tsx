// v4 §1: Plan and Section tabs of the wind & heat studio. Draws a solver slice in 2D with the same colours and range
// as the 3D legend, the building in dark grey, a scale bar, a north arrow (plan) and the value under the pointer.
import { lawson } from '../../core/cfd/lawson';
import { useEffect, useRef, useState } from 'react';
import type { CfdSlice } from '../../core/cfd/sim';
import { FIELD_INFO, lutFor, type FlowField } from '../../render/colormap';

const valuesOf = (s: CfdSlice, f: FlowField): Float32Array | null =>
  f === 'speed' ? s.speed : f === 'pres' ? s.pres : f === 'temp' ? s.temp : s.utci;

const niceStep = (L: number) => {
  const raw = L / 5,
    p = Math.pow(10, Math.floor(Math.log10(raw))),
    r = raw / p;
  return (r < 1.5 ? 1 : r < 3.5 ? 2 : r < 7.5 ? 5 : 10) * p;
};

export function FlowSliceView({
  slice,
  field,
  cvd,
  lo,
  hi,
  north,
  caption,
}: {
  slice: CfdSlice;
  field: FlowField;
  cvd: boolean;
  lo: number;
  hi: number;
  /** plan only: angle of north on the canvas, radians clockwise from up */
  north?: number;
  caption: string;
}) {
  const cv = useRef<HTMLCanvasElement>(null);
  const [tip, setTip] = useState<{ x: number; y: number; t: string } | null>(null);
  const vals = valuesOf(slice, field),
    section = slice.kind === 'section',
    info = FIELD_INFO[field];
  useEffect(() => {
    const c = cv.current;
    if (!c || !vals) return;
    const lut = lutFor(field, cvd),
      { w, h } = slice,
      img = new ImageData(w, h);
    for (let b = 0; b < h; b++)
      for (let a = 0; a < w; a++) {
        const i = a + w * b,
          // sections: row 0 is the ground, drawn at the bottom
          o = (a + w * (section ? h - 1 - b : b)) * 4;
        if (slice.solid[i]) {
          img.data.set([58, 66, 76, 255], o);
          continue;
        }
        const t = (Math.max(0, Math.min(1, (vals[i] - lo) / Math.max(hi - lo, 1e-9))) * 255) | 0;
        img.data.set([lut[t * 3], lut[t * 3 + 1], lut[t * 3 + 2], 255], o);
      }
    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    off.getContext('2d')!.putImageData(img, 0, 0);
    const box = c.parentElement!.getBoundingClientRect(),
      dpr = Math.min(2, window.devicePixelRatio || 1),
      k = Math.min((box.width - 24) / w, (box.height - 24) / h),
      W = Math.max(1, Math.floor(w * k)),
      H = Math.max(1, Math.floor(h * k));
    c.width = W * dpr;
    c.height = H * dpr;
    c.style.width = W + 'px';
    c.style.height = H + 'px';
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.imageSmoothingEnabled = true;
    g.drawImage(off, 0, 0, W, H);
    // scale bar
    const L = w * slice.dx,
      st = niceStep(L),
      px = (st / L) * W;
    g.fillStyle = 'rgba(14,20,27,0.75)';
    g.fillRect(10, H - 30, px + 16, 22);
    g.fillStyle = '#fff';
    g.fillRect(18, H - 16, px, 3);
    g.font = '11px Inter, system-ui, sans-serif';
    g.fillText(`${st} m`, 18, H - 20);
    if (north != null) {
      const cx = W - 26,
        cy = 28;
      g.save();
      g.translate(cx, cy);
      g.rotate(north);
      g.fillStyle = 'rgba(14,20,27,0.75)';
      g.beginPath();
      g.arc(0, 0, 18, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#ffd166';
      g.beginPath();
      g.moveTo(0, -13);
      g.lineTo(6, 6);
      g.lineTo(0, 2);
      g.lineTo(-6, 6);
      g.closePath();
      g.fill();
      g.restore();
      g.fillStyle = '#ffd166';
      g.font = '600 11px Inter, system-ui, sans-serif';
      g.textAlign = 'center';
      g.fillText('N', cx + Math.sin(north) * 30, cy - Math.cos(north) * 30 + 4);
      g.textAlign = 'start';
    }
  }, [slice, vals, field, cvd, lo, hi, north, section]);

  if (!vals) return <p className="studio-empty">This quantity is not available on this slice.</p>;
  let mn = Infinity,
    mx = -Infinity;
  for (let i = 0; i < vals.length; i++)
    if (!slice.solid[i]) {
      mn = Math.min(mn, vals[i]);
      mx = Math.max(mx, vals[i]);
    }
  return (
    <figure className="studio-slice">
      <canvas
        ref={cv}
        role="img"
        aria-label={`${caption}. ${info.label} from ${mn.toFixed(1)} to ${mx.toFixed(1)} ${info.unit}. Point at the map to read a value.`}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect(),
            a = Math.floor(((e.clientX - r.left) / r.width) * slice.w),
            bb = Math.floor(((e.clientY - r.top) / r.height) * slice.h),
            b = section ? slice.h - 1 - bb : bb,
            i = a + slice.w * b;
          if (a < 0 || b < 0 || a >= slice.w || b >= slice.h) return setTip(null);
          // the tip is placed in the figure, which centres the canvas
          const f = e.currentTarget.parentElement!.getBoundingClientRect();
          setTip({
            x: e.clientX - f.left,
            y: e.clientY - f.top,
            t: slice.solid[i]
              ? 'building'
              : `${vals[i].toFixed(field === 'speed' ? 2 : 1)} ${info.unit}${field === 'speed' ? ` · ${lawson(vals[i])}` : ''}`,
          });
        }}
        onPointerLeave={() => setTip(null)}
      />
      {tip && (
        <span className="studio-tip" style={{ left: tip.x + 12, top: tip.y - 10 }}>
          {tip.t}
        </span>
      )}
      <figcaption>{caption}</figcaption>
    </figure>
  );
}
