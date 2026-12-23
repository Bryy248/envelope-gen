// v2 shape-based precedent: what was read from the photo, how close the rebuild is, and label corrections.
import { Eye, RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useDesign } from '../../state/stores';
import { ImageViewer, type ViewerTile } from './ImageViewer';
import { Select, Status } from '../../components/ui';
import { LABELS, type PixelLabel } from '../../core/image/precedent';
import { rebuildFromPhoto, usePrecedent } from '../../state/precedent';

const LABEL_TEXT: Record<PixelLabel, string> = {
  solid: 'Wall / solid',
  glass: 'Glass / opening',
  frame: 'Frame / louver',
  plant: 'Planting',
};
const hex = (c: number[]) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

const LABEL_RGB: Record<PixelLabel, [number, number, number]> = {
  solid: [205, 200, 190],
  glass: [40, 70, 120],
  frame: [190, 60, 50],
  plant: [60, 150, 80],
};

function canvasOf(w: number, h: number, px: (i: number) => [number, number, number]): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d')!,
    img = g.createImageData(w, h);
  for (let i = 0; i < w * h; i++) img.data.set([...px(i), 255], i * 4);
  g.putImageData(img, 0, 0);
  return cv;
}

export function PrecedentReport() {
  const st = usePrecedent();
  const r = st.report;
  const photo = useDesign((s) => s.params.img?.hi ?? s.params.imgPend?.hi ?? null);
  const [open, setOpen] = useState<number | null>(null);
  // what the reader saw: the photo at analysis size, the label per pixel, and the openings it kept
  const tiles = useMemo<ViewerTile[]>(() => {
    if (!r) return [];
    const { aw, ah, labelMap } = r,
      out: ViewerTile[] = [];
    if (photo) {
      const src = document.createElement('canvas');
      src.width = photo.w;
      src.height = photo.h;
      src.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(photo.rgb), photo.w, photo.h), 0, 0);
      const cv = document.createElement('canvas');
      cv.width = aw;
      cv.height = ah;
      cv.getContext('2d')!.drawImage(src, 0, 0, aw, ah);
      out.push({ title: 'Photo', canvas: cv });
    }
    out.push({
      title: 'Read as: wall, glass, frame / louver, planting',
      canvas: canvasOf(aw, ah, (i) => LABEL_RGB[LABELS[labelMap[i]]]),
      crisp: true,
    });
    const gi = LABELS.indexOf('glass');
    out.push({
      title: 'Openings kept in the model',
      canvas: canvasOf(aw, ah, (i) => (labelMap[i] === gi ? [40, 70, 120] : [240, 240, 236])),
      crisp: true,
    });
    return out;
  }, [r, photo]);
  if (!r) return null;
  const ok = r.iou >= 0.85 && r.dE <= 10;
  const changed = Object.keys(st.labels).length > 0;
  return (
    <div className="precedent">
      <p className="row" style={{ gap: 8, margin: 0 }}>
        <Status level={ok ? 'g' : r.iou >= 0.7 ? 'o' : 'r'} text={ok ? 'Close match' : 'Partial match'} />
        <span>
          Front view: openings {(r.iou * 100).toFixed(0)} % overlap, colour ΔE {r.dE.toFixed(1)} (targets ≥ 85 %, ≤ 10)
        </span>
      </p>
      <button
        type="button"
        className="btn small"
        style={{ justifySelf: 'start' }}
        onClick={() => setOpen(tiles.length > 2 ? 1 : 0)}
      >
        <Eye size={14} strokeWidth={2} aria-hidden /> Preview what was read
      </button>
      <ImageViewer tiles={tiles} index={open} base={tiles.length > 2 ? 0 : undefined} onClose={() => setOpen(null)} />
      <ul className="precedent-list">
        {r.elements.map((e) => (
          <li key={e.kind + e.detail}>
            <b>{e.kind}</b> {e.detail}
            {!e.measured && <span className="chip">assumed</span>}
          </li>
        ))}
      </ul>
      {r.warnings.map((w) => (
        <p key={w} className="note" style={{ margin: 0 }}>
          {w}
        </p>
      ))}
      <div className="precedent-clusters">
        <span className="lbl">Colour groups: correct a label if the photo was misread, then rebuild.</span>
        {r.clusters
          .map((c, j) => ({ c, j }))
          .filter(({ c }) => c.share > 0.005)
          .map(({ c, j }) => (
            <div key={j} className="precedent-cluster">
              <i style={{ background: hex(c.rgb) }} aria-hidden />
              <span>{(c.share * 100).toFixed(0)} %</span>
              <Select<PixelLabel>
                label={`Colour group ${j + 1} (${hex(c.rgb)})`}
                hideLabel
                value={st.labels[j] ?? c.label}
                options={LABELS.map((l) => [l, LABEL_TEXT[l]] as const)}
                onChange={(l) => st.set({ labels: { ...st.labels, [j]: l } })}
              />
            </div>
          ))}
      </div>
      <div className="row" style={{ gap: 8 }}>
        <label className="comp-num" style={{ maxWidth: 140 }}>
          Floor height (m)
          <input
            type="number"
            min={2.4}
            max={6}
            step={0.1}
            value={st.floorH}
            onChange={(e) => st.set({ floorH: Math.min(6, Math.max(2.4, +e.target.value || 3.2)) })}
          />
        </label>
        <button type="button" className="btn small" onClick={() => void rebuildFromPhoto()}>
          <RotateCcw size={14} strokeWidth={2} aria-hidden /> Rebuild{changed ? ' with corrected labels' : ''}
        </button>
      </div>
    </div>
  );
}
