import { useEffect, useRef, useState } from 'react';
import { Dialog } from '../../components/ui';
import { OUTLINE_SHAPES } from '../../core/data/tables';
import { poly } from '../../core/geometry/basics';
import type { Pt } from '../../core/types';
import { T } from '../../render/theme';
import { applyOutline } from '../../state/actions';
import { useDesign, useUi } from '../../state/stores';

const PS = 12,
  CW = 600,
  CH = 440;

/** Draw the facade outline on a 0.5 m snap grid. Legacy `#pdlg`. */
export function OutlineDialog() {
  const S = useDesign((s) => s.params);
  const init = S.polyN ? (poly(S) || []).map((q) => [q[0], q[1]] as Pt) : [];
  const [pts, setPts] = useState<Pt[]>(init);
  const [closed, setClosed] = useState(init.length > 2);
  const ref = useRef<HTMLCanvasElement>(null);
  const close = () => useUi.getState().set({ outlineOpen: false });
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const g = cv.getContext('2d')!;
    g.clearRect(0, 0, CW, CH);
    g.fillStyle = T.raised;
    g.fillRect(0, 0, CW, CH);
    g.strokeStyle = T.line;
    g.lineWidth = 1;
    for (let x = 0; x <= CW; x += PS * 2) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, CH);
      g.stroke();
    }
    for (let y = 0; y <= CH; y += PS * 2) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(CW, y);
      g.stroke();
    }
    if (pts.length) {
      g.strokeStyle = T.blue;
      g.fillStyle = 'rgba(127,168,255,.25)';
      g.lineWidth = 2;
      g.beginPath();
      pts.forEach((q, i) => (i ? g.lineTo(q[0] * PS, q[1] * PS) : g.moveTo(q[0] * PS, q[1] * PS)));
      if (closed) g.closePath();
      g.fill();
      g.stroke();
      g.fillStyle = T.ink;
      pts.forEach((q) => g.fillRect(q[0] * PS - 3, q[1] * PS - 3, 6, 6));
    }
  }, [pts, closed]);
  return (
    <Dialog open onClose={close} title="Draw facade outline">
      <canvas
        ref={ref}
        width={CW}
        height={CH}
        style={{ width: '100%', touchAction: 'none', cursor: 'crosshair', borderRadius: 12 }}
        aria-label="Outline drawing grid"
        onClick={(e) => {
          if (closed) return;
          const r = e.currentTarget.getBoundingClientRect(),
            x = Math.round(((((e.clientX - r.left) / r.width) * CW) / PS) * 2) / 2,
            y = Math.round(((((e.clientY - r.top) / r.height) * CH) / PS) * 2) / 2;
          if (pts.length >= 3 && Math.hypot(x - pts[0][0], y - pts[0][1]) < 1.2) setClosed(true);
          else setPts([...pts, [x, y]]);
        }}
      />
      <p className="note">Click to add vertices (0.5 m snap, grid = 2 m). Click the first point to close the shape.</p>
      <div className="row" style={{ marginTop: 12 }}>
        {(
          [
            ['rect', 'Rectangle'],
            ['trap', 'Trapezoid'],
            ['L', 'L-shape'],
            ['pent', 'Pentagon'],
          ] as const
        ).map(([k, l]) => (
          <button
            key={k}
            type="button"
            className="btn small"
            onClick={() => {
              setPts(OUTLINE_SHAPES[k].map((q) => [q[0] + 10, q[1] + 5] as Pt));
              setClosed(true);
            }}
          >
            {l}
          </button>
        ))}
        <button
          type="button"
          className="btn small"
          onClick={() => {
            setClosed(false);
            setPts(pts.slice(0, -1));
          }}
        >
          Undo
        </button>
        <button
          type="button"
          className="btn small"
          onClick={() => {
            setPts([]);
            setClosed(false);
          }}
        >
          Clear
        </button>
        <button
          type="button"
          className="btn small primary"
          onClick={() => {
            if (applyOutline(pts)) close();
          }}
        >
          Apply
        </button>
      </div>
    </Dialog>
  );
}
