// "Client report": the Performance results (and optionally the Ground truth breakdown) as a PDF or PNG.
import { FileDown, FileImage } from 'lucide-react';
import { useState } from 'react';
import { Card, Check } from '../../components/ui';
import { useUi } from '../../state/stores';
import { exportReport } from './export';

export function ReportCard() {
  const [gt, setGt] = useState(true);
  const busy = useUi((s) => !!s.job);
  return (
    <Card title="Client report" small>
      <p className="note" style={{ marginTop: 0 }}>
        A printable report of this design: verdicts against SNI 6389 / LEED / ISO 7730 targets, every metric with its
        unit and basis, the elevation and 3D view, cost and payback, the CFD preview when it has run, and the method and
        assumptions.
      </p>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <Check label="Include Ground truth (formulas, values and model checks)" checked={gt} onChange={setGt} />
        <span style={{ flex: 1 }} />
        <button
          type="button"
          className="btn small primary"
          disabled={busy}
          onClick={() => void exportReport('pdf', { groundTruth: gt })}
        >
          <FileDown size={16} strokeWidth={1.5} aria-hidden /> PDF report
        </button>
        <button
          type="button"
          className="btn small"
          disabled={busy}
          onClick={() => void exportReport('png', { groundTruth: gt })}
        >
          <FileImage size={16} strokeWidth={1.5} aria-hidden /> PNG report
        </button>
      </div>
    </Card>
  );
}
