import { useEffect, useRef, useState } from 'react';
import { facadeMask, hsl2rgb, segmentImage } from '../../core/image/match';
import { clamp } from '../../lib/math';
import { T } from '../../render/theme';
import { engine } from '../../state/engine';
import { useDesign, useResult } from '../../state/stores';
import { ImageViewer, type ViewerTile } from './ImageViewer';

type RGB = [number, number, number];

function tileCanvas(w: number, h: number, fn: (i: number) => RGB): HTMLCanvasElement {
  const off = document.createElement('canvas');
  off.width = w;
  off.height = h;
  const c2 = off.getContext('2d')!,
    id = c2.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const v = fn(i);
    id.data[i * 4] = v[0];
    id.data[i * 4 + 1] = v[1];
    id.data[i * 4 + 2] = v[2];
    id.data[i * 4 + 3] = 255;
  }
  c2.putImageData(id, 0, 0);
  return off;
}

/** Segmentation preview before generating, match preview after. Legacy `renderSegPreview` / `renderMatchPreview`. */
export function SegPreview() {
  const S = useDesign((s) => s.params);
  const rev = useResult((s) => s.rev);
  const ref = useRef<HTMLCanvasElement>(null);
  const [caption, setCaption] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  // tiles drawn into the strip and where they sit, so a click can open the right one large
  const tiles = useRef<(ViewerTile & { x: number; y: number; w: number; h: number })[]>([]);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const g = cv.getContext('2d')!;
    tiles.current = [];
    const place = (cols: number, tw: number, th: number, idx: number, title: string, off: HTMLCanvasElement) => {
      const col = idx % cols,
        row = Math.floor(idx / cols),
        x = col * (tw + 10),
        y = row * (th + 26);
      g.imageSmoothingEnabled = true;
      g.drawImage(off, x, y, tw, th);
      tiles.current.push({ title, canvas: off, crisp: !title.startsWith('1 ·'), x, y, w: tw, h: th });
      g.strokeStyle = T.line;
      g.strokeRect(x, y, tw, th);
      g.fillStyle = T.ink;
      g.font = `10px ${T.font}`;
      g.fillText(title, x, y + th + 13);
    };
    if (S.imgPend) {
      const P = S.imgPend,
        k = S.segk,
        K = segmentImage(P.L, k),
        W = P.w,
        Hh = P.h,
        pal: RGB[] = [];
      for (let c = 0; c < k; c++) pal.push(hsl2rgb(((c * 300) / k + 20) % 360, 0.7, 0.55));
      const tw = 112,
        th = Math.max(40, Math.round((tw * S.h) / S.w)),
        cols = 4,
        rows = Math.ceil((k + 4) / cols);
      cv.width = cols * (tw + 10);
      cv.height = rows * (th + 26);
      g.fillStyle = T.card;
      g.fillRect(0, 0, cv.width, cv.height);
      const cl = (i: number) => Math.round(K[i] * (k - 1));
      place(
        cols,
        tw,
        th,
        0,
        '1 · Original',
        tileCanvas(W, Hh, (i) => [P.rgb[i * 4], P.rgb[i * 4 + 1], P.rgb[i * 4 + 2]]),
      );
      place(
        cols,
        tw,
        th,
        1,
        `2 · ${k} zones`,
        tileCanvas(W, Hh, (i) => pal[cl(i)]),
      );
      place(
        cols,
        tw,
        th,
        2,
        '3 · Opening density',
        tileCanvas(W, Hh, (i) => {
          const r = S.imginv ? 1 - K[i] : K[i],
            o = clamp((0.2 + 1.6 * r) / 1.8, 0, 1) * 255;
          return [o, o, o];
        }),
      );
      const mapping: string[] = [];
      for (let c = 0; c < k; c++) {
        const rk = c / (k - 1 || 1),
          r = S.imginv ? 1 - rk : rk,
          mult = 0.2 + 1.6 * r;
        mapping.push(`zone ${c + 1} ×${mult.toFixed(2)}`);
        place(
          cols,
          tw,
          th,
          4 + c,
          `Zone ${c + 1} · ×${mult.toFixed(2)}`,
          tileCanvas(W, Hh, (i) => (cl(i) === c ? pal[c] : [235, 235, 235])),
        );
      }
      setCaption(
        `Preview: the image is stretched to the facade (${S.w}×${S.h} m) and split into ${k} zones, darkest first. Each zone scales the base open area (${S.open}%): ${mapping.join(' · ')}. If a zone looks wrong, change the number of zones or tick Invert before generating.`,
      );
    } else if (S.img && S.img.desc && engine.B && S.img.mask) {
      const I = S.img,
        Wa = I.Wa!,
        Ha = I.Ha!,
        mf = facadeMask(engine.S, engine.B, Wa, Ha),
        tw = 150,
        th = Math.max(40, Math.round((tw * Ha) / Wa));
      cv.width = 3 * (tw + 10);
      cv.height = th + 26;
      g.fillStyle = T.card;
      g.fillRect(0, 0, cv.width, cv.height);
      const mask = I.mask!;
      place(
        3,
        tw,
        th,
        0,
        'Image: opening mask',
        tileCanvas(Wa, Ha, (i) => (mask[i] ? [40, 60, 90] : [235, 235, 235])),
      );
      place(
        3,
        tw,
        th,
        1,
        'Model: openings now',
        tileCanvas(Wa, Ha, (i) => (mf[i] ? [40, 60, 90] : [235, 235, 235])),
      );
      place(
        3,
        tw,
        th,
        2,
        'Difference (red = mismatch)',
        tileCanvas(Wa, Ha, (i) => (mask[i] === mf[i] ? (mf[i] ? [40, 60, 90] : [245, 245, 245]) : [220, 70, 50])),
      );
      setCaption('');
    } else {
      cv.width = 0;
      cv.height = 0;
      setCaption('');
    }
  }, [S, rev]);
  if (!S.imgPend && !S.img) return null;
  return (
    <div>
      <canvas
        ref={ref}
        className="seg-strip"
        style={{ width: '100%', borderRadius: 12 }}
        role="button"
        tabIndex={0}
        aria-label="Image segmentation preview. Press Enter to open it large."
        title="Click an image to see it large"
        onClick={(e) => {
          const cv = ref.current!,
            r = cv.getBoundingClientRect(),
            x = ((e.clientX - r.left) / r.width) * cv.width,
            y = ((e.clientY - r.top) / r.height) * cv.height,
            hit = tiles.current.findIndex((t) => x >= t.x && x <= t.x + t.w && y >= t.y && y <= t.y + t.h + 20);
          setOpen(hit >= 0 ? hit : 0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setOpen(0);
          }
        }}
      />
      {caption && <p className="note">{caption}</p>}
      <p className="note" style={{ marginTop: 4 }}>
        Click any image to see it large.
      </p>
      <ImageViewer tiles={tiles.current} index={open} base={S.imgPend ? 0 : undefined} onClose={() => setOpen(null)} />
    </div>
  );
}
