// v2 shape-based precedent: what was read from the photo, how close the rebuild is, and label corrections.
import { RotateCcw } from 'lucide-react';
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

export function PrecedentReport() {
  const st = usePrecedent();
  const r = st.report;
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
        <span className="lbl">Colour clusters: correct a label if the photo was misread, then rebuild.</span>
        {r.clusters
          .map((c, j) => ({ c, j }))
          .filter(({ c }) => c.share > 0.005)
          .map(({ c, j }) => (
            <div key={j} className="precedent-cluster">
              <i style={{ background: hex(c.rgb) }} aria-hidden />
              <span>{(c.share * 100).toFixed(0)} %</span>
              <Select<PixelLabel>
                label={`Cluster ${j + 1} (${hex(c.rgb)})`}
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
