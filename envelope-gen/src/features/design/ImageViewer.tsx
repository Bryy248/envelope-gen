// Large view of preview images (segmentation layers, precedent masks): step through them, overlay on the photo, zoom.
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Dialog, PillTabs } from '../../components/ui';

export interface ViewerTile {
  title: string;
  canvas: HTMLCanvasElement;
  /** masks and label maps are shown without smoothing */
  crisp?: boolean;
}

type Zoom = 'fit' | '1' | '2';

export function ImageViewer({
  tiles,
  index,
  base,
  onClose,
}: {
  tiles: ViewerTile[];
  index: number | null;
  base?: number;
  onClose: () => void;
}) {
  const [i, setI] = useState(0);
  const [mode, setMode] = useState<'tile' | 'overlay'>('tile');
  const [zoom, setZoom] = useState<Zoom>('fit');
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (index != null) setI(index);
  }, [index]);
  const t = tiles[i];
  const canOverlay = base != null && base !== i && !!tiles[base];
  useEffect(() => {
    const cv = ref.current;
    if (!cv || !t) return;
    const src = t.canvas;
    cv.width = src.width;
    cv.height = src.height;
    const g = cv.getContext('2d')!;
    g.imageSmoothingEnabled = !t.crisp;
    g.clearRect(0, 0, cv.width, cv.height);
    if (mode === 'overlay' && canOverlay) {
      g.drawImage(tiles[base!].canvas, 0, 0, cv.width, cv.height);
      g.globalAlpha = 0.55;
    }
    g.drawImage(src, 0, 0);
    g.globalAlpha = 1;
  }, [t, mode, canOverlay, base, tiles]);
  const n = tiles.length;
  // arrow keys anywhere in the open dialog (focus starts on its close button)
  useEffect(() => {
    if (index == null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if ((e.target as HTMLElement).closest?.('input, select, textarea, [role="group"]')) return;
      e.preventDefault();
      setI((v) => (v + (e.key === 'ArrowLeft' ? -1 : 1) + n) % n);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [index, n]);
  if (!t) return null;
  const go = (d: number) => setI((v) => (v + d + n) % n);
  // fit: scale up small source images to the dialog width; 1× / 2× show source pixels
  const scale = zoom === 'fit' ? undefined : +zoom * Math.max(1, Math.round(480 / Math.max(t.canvas.width, 1)));
  return (
    <Dialog open={index != null} onClose={onClose} title="Preview">
      <div className="viewer">
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <span className="row" style={{ gap: 6 }}>
            <button type="button" className="btn small icon" aria-label="Previous image" onClick={() => go(-1)}>
              <ChevronLeft size={18} strokeWidth={1.5} />
            </button>
            <b aria-live="polite">
              {t.title}{' '}
              <span className="note">
                ({i + 1} of {tiles.length})
              </span>
            </b>
            <button type="button" className="btn small icon" aria-label="Next image" onClick={() => go(1)}>
              <ChevronRight size={18} strokeWidth={1.5} />
            </button>
          </span>
          <span className="row" style={{ gap: 6 }}>
            {canOverlay && (
              <PillTabs
                small
                label="Show"
                items={[
                  ['tile', 'Layer'],
                  ['overlay', 'Overlay on photo'],
                ]}
                value={mode}
                onChange={setMode}
              />
            )}
            <PillTabs
              small
              label="Zoom"
              items={[
                ['fit', 'Fit'],
                ['1', '1×'],
                ['2', '2×'],
              ]}
              value={zoom}
              onChange={setZoom}
            />
          </span>
        </div>
        <div className="viewer-stage" tabIndex={0} aria-label="Image, scroll to pan">
          <canvas
            ref={ref}
            role="img"
            aria-label={t.title}
            className={t.crisp ? 'crisp' : ''}
            style={scale ? { width: t.canvas.width * scale, maxWidth: 'none' } : { width: '100%' }}
          />
        </div>
        <p className="note" style={{ margin: 0 }}>
          Arrow keys step through the images. Esc or a click outside closes this view.
        </p>
      </div>
    </Dialog>
  );
}
