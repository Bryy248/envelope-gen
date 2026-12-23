// v3 §6: model notes & validation (1.1/1.2), the optional Wienold glare model (1.5) and the code compliance screen (2.5).
import { BookOpenCheck, FileImage, FileText, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { Card, Dialog, Select, Status } from '../../components/ui';
import { CODES, complianceReport, defaultCode, dgpCategory } from '../../core/quality/compliance';
import { conditionOf, MODEL_NOTES, uncertaintyOf, VALIDATION, type UMetric } from '../../core/quality/validation';
import { change } from '../../state/actions';
import { useDesign, useResult } from '../../state/stores';
import { exportCompliance } from '../report/export';

/** "(± x %)" when a validation study filled the range, else "not yet validated"; the tooltip names the model condition. */
export function Uncertainty({ m }: { m: UMetric }) {
  const S = useDesign((s) => s.params);
  const { pct, condition } = uncertaintyOf(m, S);
  return (
    <span className="uncert" title={condition.text}>
      {pct == null ? 'not yet validated' : `± ${pct} %`}
    </span>
  );
}

export function ModelNotesCard() {
  const S = useDesign((s) => s.params);
  const M = useResult((s) => s.M);
  const [open, setOpen] = useState(false);
  if (!M) return null;
  const cat = dgpCategory(M.dgp || 0);
  return (
    <Card title="Model notes & validation" small action={<BookOpenCheck size={18} strokeWidth={1.5} aria-hidden />}>
      <p className="note" style={{ marginTop: 0 }}>
        {conditionOf(S).text} Results are design-stage estimates; none of the error ranges below has been measured
        against a reference tool yet.
      </p>
      <div className="table-wrap">
        <table className="table">
          <caption className="sr-only">Error against reference tools</caption>
          <thead>
            <tr>
              <th scope="col">Metric</th>
              <th scope="col">Error vs reference</th>
              <th scope="col">Reference tool</th>
            </tr>
          </thead>
          <tbody>
            {VALIDATION.map((v) => (
              <tr key={v.metric}>
                <th scope="row">{v.label}</th>
                <td>
                  <Uncertainty m={v.metric} />
                </td>
                <td>{v.reference}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <details className="notes-details">
        <summary>Main assumptions</summary>
        <dl className="notes-dl">
          {MODEL_NOTES.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </details>
      <div className="row" style={{ gap: 12, alignItems: 'flex-end', flexWrap: 'wrap', marginTop: 12 }}>
        <Select
          label="Glare model"
          value={S.dgpMode ?? 'default'}
          options={[
            ['default', 'Default (ported estimate)'],
            ['wienold', 'Simplified Wienold DGP'],
          ]}
          onChange={(v) => change({ dgpMode: v === 'wienold' ? 'wienold' : undefined })}
        />
        <span className="row" style={{ gap: 6 }}>
          DGP {(M.dgp || 0).toFixed(0)} % <Status level={cat.level} text={cat.label} />
        </span>
        <button type="button" className="btn small" onClick={() => setOpen(true)}>
          How we validate this
        </button>
      </div>
      {S.dgpMode === 'wienold' && (
        <p className="note">
          Simplified Wienold: DGP = 5.87·10⁻⁵·Ev + 9.18·10⁻²·log₁₀(1 + Σ Ls²·ωs / (Ev¹·⁸⁷·P²)) + 0.16, with each open
          panel in the window band as a source and the vertical irradiance converted to lux. A simplification, not
          ray-tracing. The glare layer is coloured by category.
        </p>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} title="How we validate this">
        <div className="prose">
          <p>
            Envelope Gen uses simplified physics so that a design updates instantly. That makes it good for comparing
            options and weak at absolute numbers. We say so plainly:
          </p>
          <ol>
            <li>
              <b>No metric is validated yet.</b> Every error range shows “not yet validated” until a study fills it in.
              Ranges are never estimated or copied from other tools.
            </li>
            <li>
              <b>The study we plan.</b> A set of reference rooms (orientations, WWR, screens) is simulated in EnergyPlus
              (heat gains), Radiance/Daysim (sDA, ASE), Evalglare (DGP) and CFD or wind-tunnel data (pressure). The same
              rooms run here; the error is the spread between the two.
            </li>
            <li>
              <b>Per condition.</b> The error is reported separately for the instant model, the hourly model and
              parametric massing, because each simplifies different things.
            </li>
            <li>
              <b>Until then.</b> Use the results to rank options and to see trends. Confirm the final design with a
              detailed whole-building simulation and the calculation the authority requires.
            </li>
          </ol>
        </div>
      </Dialog>
    </Card>
  );
}

export function ComplianceCard() {
  const S = useDesign((s) => s.params);
  const M = useResult((s) => s.M);
  const [codeId, setCodeId] = useState<string>(() => defaultCode(S).id);
  if (!M) return null;
  const code = CODES.find((c) => c.id === codeId) ?? defaultCode(S),
    rep = complianceReport(S, M, code);
  return (
    <Card
      title="Building code compliance"
      small
      action={<Status level={rep.pass ? 'g' : 'r'} text={rep.pass ? 'PASS' : 'FAIL'} />}
    >
      <div className="row" style={{ gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <Select
          label="Building code"
          value={code.id}
          options={CODES.map((c) => [c.id, c.name] as const)}
          onChange={setCodeId}
        />
        <span className="note" style={{ margin: 0 }}>
          {code.edition}. Default follows the site location.
        </span>
      </div>
      <div className="table-wrap" style={{ marginTop: 12 }}>
        <table className="table">
          <caption className="sr-only">Requirements of {code.name}</caption>
          <thead>
            <tr>
              <th scope="col">Requirement</th>
              <th scope="col" className="num">
                Value
              </th>
              <th scope="col">Limit</th>
              <th scope="col">Result</th>
            </tr>
          </thead>
          <tbody>
            {rep.items.map((i) => (
              <tr key={i.metric} title={i.note}>
                <th scope="row">{i.metric}</th>
                <td className="num">{i.value == null ? '—' : `${i.value.toFixed(1)} ${i.unit}`}</td>
                <td>{i.limit}</td>
                <td>
                  {i.pass == null ? (
                    <span className="note" style={{ margin: 0 }}>
                      not assessed
                    </span>
                  ) : (
                    <Status level={i.pass ? 'g' : 'r'} text={i.pass ? 'PASS' : 'FAIL'} />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="callout" role="note">
        <ShieldCheck size={16} strokeWidth={1.5} aria-hidden /> Screening only: an early-design check, not an official
        compliance document.
      </p>
      <div className="row" style={{ gap: 8 }}>
        <button type="button" className="btn small" onClick={() => void exportCompliance('pdf', code)}>
          <FileText size={16} strokeWidth={1.5} aria-hidden /> Compliance check (PDF)
        </button>
        <button type="button" className="btn small" onClick={() => void exportCompliance('png', code)}>
          <FileImage size={16} strokeWidth={1.5} aria-hidden /> Compliance check (PNG)
        </button>
      </div>
    </Card>
  );
}
