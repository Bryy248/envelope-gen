// v2 Ground truth (spec v2 §5): the formulas and intermediate values of the existing physics, checked against the model.
import { Check as CheckIcon, Download, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Card, Select, Status } from '../../components/ui';
import { GROUPS, groundTruth, groundTruthCsv, groundTruthRows, type TraceStep } from '../../core/trace';
import { download } from '../../lib/storage';
import { exportBase } from '../../state/actions';
import { engine } from '../../state/engine';
import { useResult } from '../../state/stores';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_START = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
const MONTH_LEN = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const SRC: Record<string, string> = {
  design: 'your input',
  table: 'data table',
  climate: 'climate',
  geometry: 'geometry',
  step: 'step',
  constant: 'constant',
};

const num = (v: number, unit = '') => {
  if (!Number.isFinite(v)) return String(v);
  const a = Math.abs(v),
    s =
      a !== 0 && (a < 1e-3 || a >= 1e6)
        ? v.toExponential(3)
        : v.toLocaleString('en-US', { maximumSignificantDigits: 5 });
  return unit ? `${s} ${unit}` : s;
};

function Step({ s }: { s: TraceStep }) {
  return (
    <li id={'gt-' + s.id} className="gt-step">
      <div className="gt-head">
        <b>{s.label}</b>
        <span className="gt-val">
          {s.sym} = {num(s.value, s.unit)}
        </span>
        <span
          className={'gt-check' + (s.check ? ' ok' : ' bad')}
          title={s.check ? 'Recomputed from the shown inputs' : 'Does not reproduce from the rounded inputs'}
        >
          {s.check ? (
            <CheckIcon size={14} strokeWidth={2} aria-label="reproduces" />
          ) : (
            <X size={14} strokeWidth={2} aria-label="does not reproduce" />
          )}
        </span>
      </div>
      <code className="gt-formula">{s.formula}</code>
      <code className="gt-formula subst">= {s.subst}</code>
      {s.inputs.length > 0 && (
        <ul className="gt-inputs" aria-label="Inputs">
          {s.inputs.map((i) => (
            <li key={i.name}>
              {i.ref ? <a href={'#gt-' + i.ref}>{i.name}</a> : <span>{i.name}</span>} = {num(i.value, i.unit)}{' '}
              <small>({SRC[i.src]})</small>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export function GroundTruthPanel() {
  const rev = useResult((s) => s.rev);
  const composite = useResult((s) => s.M?.composite);
  const [m, setM] = useState(6),
    [d, setD] = useState(21),
    [h, setH] = useState(13);
  const day = Math.min(d, MONTH_LEN[m - 1]),
    pick = (MONTH_START[m - 1] + day - 1) * 24 + h;
  const g = useMemo(() => (engine.B && engine.M ? groundTruth(engine, pick) : null), [rev, pick]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!g) return <p className="note">Computing…</p>;
  const stepsOk = g.steps.every((s) => s.check),
    finalOk = g.final.every((f) => f.match),
    hourOk = !g.hourly || g.hourly.match;
  const base = exportBase() + '-ground-truth';
  return (
    <div className="grid">
      <Card title="What this shows" small>
        <p className="note" style={{ marginTop: 0 }}>
          Every number on the Performance tab comes from the physics model below. Each step shows its formula as the
          code computes it, the same formula with your values filled in, and where each input comes from. Nothing here
          changes the model: the breakdown is computed separately and then compared with the model.
        </p>
        <ul className="gt-summary">
          <li>
            <Status level={stepsOk ? 'g' : 'o'} text={stepsOk ? 'Pass' : 'Check'} /> {g.steps.length} steps reproduce
            from their shown (rounded) inputs
          </li>
          <li>
            <Status level={finalOk ? 'g' : 'r'} text={finalOk ? 'Exact' : 'Mismatch'} />{' '}
            {g.final.filter((f) => f.match).length} of {g.final.length} results match the model bit for bit
          </li>
          {g.hourly && (
            <li>
              <Status level={hourOk ? 'g' : 'r'} text={hourOk ? 'Exact' : 'Mismatch'} /> Hourly replay matches the
              hourly simulation
            </li>
          )}
        </ul>
        {g.env360 && (
          <p className="note">
            Whole building (360°): the steps explain the main facade; the four sides are then combined.
          </p>
        )}
        {composite && (
          <p className="note">
            Composite facade: the steps explain the base design; facade-type zones are computed the same way and blended
            by area.
          </p>
        )}
        <div className="row" style={{ gap: 8 }}>
          <button
            type="button"
            className="btn small"
            onClick={() => download(base + '.csv', groundTruthCsv(g), 'text/csv')}
          >
            <Download size={14} strokeWidth={2} aria-hidden /> CSV
          </button>
          <button
            type="button"
            className="btn small"
            onClick={() =>
              download(
                base + '.json',
                JSON.stringify(
                  { steps: groundTruthRows(g), stages: g.stages, final: g.final, hourly: g.hourly },
                  null,
                  2,
                ),
                'application/json',
              )
            }
          >
            <Download size={14} strokeWidth={2} aria-hidden /> JSON
          </button>
        </div>
      </Card>

      <Card title="Calculation order" small>
        <ol className="gt-stages">
          {g.stages.map((st) => (
            <li key={st.fn}>
              <b>{st.stage}</b> <code>{st.fn}</code>
              {st.fn === 'calcBase' ? (
                <span className="note"> sets {st.changed.length} values; see the steps below.</span>
              ) : st.changed.length ? (
                <ul>
                  {st.changed.slice(0, 8).map((c) => (
                    <li key={c.key}>
                      {c.key}: {Number.isNaN(c.before) ? 'new' : num(c.before)} → {num(c.after)}
                    </li>
                  ))}
                  {st.changed.length > 8 && <li className="note">and {st.changed.length - 8} more</li>}
                </ul>
              ) : (
                <span className="note"> no change for this design</span>
              )}
            </li>
          ))}
        </ol>
      </Card>

      <Card title="Formulas and values" small>
        {GROUPS.map((grp) => {
          const steps = g.steps.filter((s) => s.group === grp);
          if (!steps.length) return null;
          return (
            <details key={grp} className="gt-group" open={grp === 'Cooling (OTTV)'}>
              <summary>
                {grp} <span className="note">· {steps.length} steps</span>
              </summary>
              <ol className="gt-steps">
                {steps.map((s) => (
                  <Step key={s.id} s={s} />
                ))}
              </ol>
            </details>
          );
        })}
        <h3 className="subhead">Checked against the model</h3>
        <table className="gt-table">
          <thead>
            <tr>
              <th scope="col">Result</th>
              <th scope="col">Breakdown</th>
              <th scope="col">Model</th>
              <th scope="col">Match</th>
            </tr>
          </thead>
          <tbody>
            {g.final.map((f) => (
              <tr key={f.key}>
                <th scope="row">{f.key}</th>
                <td>{num(f.trace)}</td>
                <td>{num(f.model)}</td>
                <td>{f.match ? 'exact' : 'differs'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card title="Hourly simulation" small>
        {!g.hourly ? (
          <p className="note" style={{ margin: 0 }}>
            The hourly model is off, so the results use the instant model above. Turn on the hourly simulation in the
            Performance model group to see the year hour by hour.
          </p>
        ) : (
          <>
            <ul className="gt-summary">
              <li>Occupied hours: {g.hourly.occH.toLocaleString('en-US')}</li>
              <li>
                Cooling electricity: {num(g.hourly.ec, 'kWh')} (bare glazing {num(g.hourly.ec0, 'kWh')})
              </li>
              <li>Peak load: {num(g.hourly.kW, 'kW')}</li>
              <li>
                sDA {num(g.hourly.sDA, '%')} · ASE {num(g.hourly.ASE, '%')}
              </li>
            </ul>
            <table className="gt-table">
              <thead>
                <tr>
                  <th scope="col">Month</th>
                  <th scope="col">Sun-up hours</th>
                  <th scope="col">Occupied</th>
                  <th scope="col">Cooling kWh</th>
                  <th scope="col">Bare glazing kWh</th>
                  <th scope="col">Peak kW</th>
                </tr>
              </thead>
              <tbody>
                {g.hourly.months.map((r) => (
                  <tr key={r.m}>
                    <th scope="row">{MONTHS[r.m - 1]}</th>
                    <td>{r.hours}</td>
                    <td>{r.occH}</td>
                    <td>{num(r.ec)}</td>
                    <td>{num(r.ec0)}</td>
                    <td>{num(r.peak)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <h3 className="subhead">One hour, step by step</h3>
            <div className="cols-3">
              <Select label="Month" value={m} options={MONTHS.map((l, i) => [i + 1, l] as const)} onChange={setM} />
              <Select
                label="Day"
                value={day}
                options={Array.from({ length: MONTH_LEN[m - 1] }, (_v, i) => [i + 1, String(i + 1)] as const)}
                onChange={setD}
              />
              <Select
                label="Hour"
                value={h}
                options={Array.from({ length: 24 }, (_v, i) => [i, `${String(i).padStart(2, '0')}:00`] as const)}
                onChange={setH}
              />
            </div>
            {g.hourly.hour && (
              <table className="gt-table">
                <tbody>
                  {g.hourly.hour.values.map((v) => (
                    <tr key={v.name}>
                      <th scope="row">{v.name}</th>
                      <td>{v.note ?? num(v.value, v.unit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
