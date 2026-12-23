// v3 §2: "Optimize components for performance" (sizes only, buildable limits) and the comparison with the photo's original.
import { RotateCcw, Sparkles, Square, Wand2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Check, Dialog, Select } from '../../components/ui';
import {
  COMP_GOALS,
  DEFAULT_LIMITS,
  type CompGoal,
  type CompLimits,
  type CompOptResult,
  type CompPoint,
} from '../../core/componentOpt';
import { createCtx } from '../../core/context';
import { computeDesign } from '../../core/evaluate';
import type { DesignParams } from '../../core/types';
import { thumbUrl } from '../../render/thumb';
import { change, record } from '../../state/actions';
import { engine, runJob } from '../../state/engine';
import { usePrecedent } from '../../state/precedent';
import { useDesign, useResult, useUi } from '../../state/stores';
import { cancelWorker } from '../../workers/client';

const MAX_OPTIONS = 3;
const f = (v: number, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '—');

function Chart({ goal, points }: { goal: CompGoal; points: CompPoint[] }) {
  const W = 600,
    H = 180,
    L = 46,
    R = 10,
    T = 10,
    B = 24;
  // cooling is shown as OTTV (lower is better); the other goals as their score (higher is better)
  const disp = (v: number) => (goal === 'cooling' ? -v : v);
  const vals = points.flatMap((p) => [disp(p.v), disp(p.best)]);
  if (!vals.length) return <p className="note">Starting…</p>;
  const lo = Math.min(...vals),
    hi = Math.max(...vals),
    pad = (hi - lo || 1) * 0.08,
    y = (v: number) => T + (1 - (v - lo + pad) / (hi - lo + 2 * pad)) * (H - T - B),
    x = (i: number) => L + (i / Math.max(1, points.length - 1)) * (W - L - R);
  const label = goal === 'cooling' ? 'OTTV (W/m²), lower is better' : 'Goal score, higher is better';
  return (
    <svg
      className="fix-chart"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`${label}: ${points.length} tried sizes, best ${f(disp(points[points.length - 1].best), 2)}`}
    >
      {points.map((p) => (
        <circle key={p.i} cx={x(p.i)} cy={y(disp(p.v))} r={2.2} className="fix-dot" />
      ))}
      <polyline points={points.map((p) => `${x(p.i)},${y(disp(p.best))}`).join(' ')} className="fix-best" />
      <text x={L - 6} y={T + 10} textAnchor="end" className="fix-ax">
        {f(hi, 1)}
      </text>
      <text x={L - 6} y={H - B} textAnchor="end" className="fix-ax">
        {f(lo, 1)}
      </text>
      <text x={L} y={H - 6} className="fix-ax">
        {label} · tried sizes →
      </text>
    </svg>
  );
}

const ROWS: [key: keyof CompOptResult['before'], label: string, unit: string, lowGood: boolean, d: number][] = [
  ['ottv', 'OTTV', 'W/m²', true, 1],
  ['sDA', 'Daylight sDA', '%', false, 0],
  ['ASE', 'Direct sun ASE', '%', true, 0],
  ['dgp', 'Glare DGP', '%', true, 0],
  ['cost', 'Capital cost', 'US$', true, 0],
];

function BeforeAfter({
  a,
  b,
  titleA,
  titleB,
}: {
  a: CompOptResult['before'];
  b: CompOptResult['before'];
  titleA: string;
  titleB: string;
}) {
  return (
    <table className="gt-table">
      <thead>
        <tr>
          <th scope="col">Metric</th>
          <th scope="col">{titleA}</th>
          <th scope="col">{titleB}</th>
          <th scope="col">Change</th>
        </tr>
      </thead>
      <tbody>
        {ROWS.map(([k, l, u, low, d]) => {
          const dv = b[k] - a[k],
            better = Math.abs(dv) < 1e-9 ? null : low ? dv < 0 : dv > 0;
          return (
            <tr key={k}>
              <th scope="row">{l}</th>
              <td>
                {f(a[k], d)} {u}
              </td>
              <td>
                {f(b[k], d)} {u}
              </td>
              <td className={better == null ? '' : better ? 'good' : 'bad'}>
                {better == null ? '—' : `${dv > 0 ? '+' : '−'}${f(Math.abs(dv), d)}`}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function CompOptimize() {
  const [open, setOpen] = useState(false);
  const [goal, setGoal] = useState<CompGoal>('balanced');
  const [limits, setLimits] = useState<CompLimits>(DEFAULT_LIMITS);
  const [rounds, setRounds] = useState(6);
  const [protect, setProtect] = useState(true);
  const [running, setRunning] = useState(false);
  const [points, setPoints] = useState<CompPoint[]>([]);
  const [origin, setOrigin] = useState<DesignParams | null>(null);
  const [options, setOptions] = useState<{ S: DesignParams; res: CompOptResult }[]>([]);
  const [active, setActive] = useState(-1);
  const hasAcc = useDesign((s) => (s.params.components ?? []).some((c) => !c.hidden && c.kind !== 'screen'));

  const run = async () => {
    const first = !options.length;
    const o = first ? useDesign.getState().params : origin!;
    if (first) {
      setOrigin(o);
      record();
    } else useDesign.getState().replace(o);
    setRunning(true);
    setPoints([]);
    const pts: CompPoint[] = [];
    let raf = 0;
    const out = await runJob(
      'Optimising facade components',
      { kind: 'optComponents', goal, limits, maxRounds: rounds, protect },
      {
        seed: first ? undefined : Math.floor(Math.random() * 2 ** 31),
        onData: (d) => {
          pts.push(d as CompPoint);
          if (!raf) raf = requestAnimationFrame(() => ((raf = 0), setPoints(pts.slice())));
        },
      },
    );
    cancelAnimationFrame(raf);
    setRunning(false);
    if (out?.compOpt) {
      const next = [...options, { S: useDesign.getState().params, res: out.compOpt }];
      setOptions(next);
      setActive(next.length - 1);
      setPoints(out.compOpt.points);
    } else if (!first && active >= 0) useDesign.getState().replace(options[active].S);
  };
  const res = active >= 0 ? options[active]?.res : null;
  return (
    <>
      <button
        type="button"
        className="btn small primary"
        disabled={!hasAcc}
        title={hasAcc ? 'Tune component sizes for performance' : 'Add fins, louvers or frames first'}
        onClick={() => {
          setOptions([]);
          setActive(-1);
          setPoints([]);
          setOrigin(null);
          setOpen(true);
        }}
      >
        <Wand2 size={16} strokeWidth={1.5} aria-hidden /> Optimize components for performance
      </button>
      <Dialog
        open={open}
        onClose={() => (running ? cancelWorker() : undefined, setOpen(false))}
        title="Optimize facade components"
      >
        <div className="fix">
          <p className="note" style={{ margin: 0 }}>
            Only component sizes change: depth, fin spacing and width, louver pitch and angle, frame width. The facade
            type, the openings and colours read from a photo, fin positions from a photo, and the number of components
            stay as they are.
          </p>
          <div className="cols-3">
            <Select label="Goal" value={goal} options={COMP_GOALS} onChange={setGoal} />
            <label className="fix-rounds">
              Max depth (m)
              <input
                type="number"
                min={0.2}
                max={3}
                step={0.1}
                value={limits.maxDepth}
                disabled={running}
                onChange={(e) => setLimits({ ...limits, maxDepth: Math.min(3, Math.max(0.2, +e.target.value || 1.2)) })}
              />
            </label>
            <label className="fix-rounds">
              Round limit
              <input
                type="number"
                min={1}
                max={15}
                value={rounds}
                disabled={running}
                onChange={(e) => setRounds(Math.min(15, Math.max(1, Math.round(+e.target.value || 1))))}
              />
            </label>
            <label className="fix-rounds">
              Min fin spacing (m)
              <input
                type="number"
                min={0.2}
                max={3}
                step={0.1}
                value={limits.minSpacing}
                disabled={running}
                onChange={(e) =>
                  setLimits({ ...limits, minSpacing: Math.min(3, Math.max(0.2, +e.target.value || 0.6)) })
                }
              />
            </label>
            <label className="fix-rounds">
              Min louver pitch (m)
              <input
                type="number"
                min={0.03}
                max={0.4}
                step={0.01}
                value={limits.minPitch}
                disabled={running}
                onChange={(e) =>
                  setLimits({ ...limits, minPitch: Math.min(0.4, Math.max(0.03, +e.target.value || 0.06)) })
                }
              />
            </label>
          </div>
          <Check label="Don't make other passing metrics fail" checked={protect} onChange={setProtect} />
          <Chart goal={goal} points={points} />
          <p className="fix-status" role="status" aria-live="polite">
            {running
              ? `Trying sizes… ${points.length} so far`
              : res
                ? res.status === 'improved'
                  ? `Improved: ${res.changed.length} values changed. ${res.changed
                      .slice(0, 4)
                      .map((c) => `${c.label} ${f(c.from, 2)} → ${f(c.to, 2)}`)
                      .join('; ')}${res.changed.length > 4 ? '…' : ''}`
                  : 'Already near the best sizes for this goal.'
                : 'Press Optimize to start.'}
          </p>
          {res && <BeforeAfter a={res.before} b={res.after} titleA="Before" titleB="Optimised" />}
          {options.length > 0 && (
            <div className="fix-opts" role="group" aria-label="Options found">
              {options.map((o, i) => (
                <div key={i} className={'fix-opt' + (i === active ? ' on' : '')}>
                  <img src={thumbUrl(o.S)} alt="" width={120} />
                  <b>Option {i + 1}</b>
                  <span>OTTV {f(o.res.after.ottv)} W/m²</span>
                  <button
                    type="button"
                    className="btn small"
                    aria-pressed={i === active}
                    disabled={running}
                    onClick={() => {
                      useDesign.getState().replace(o.S);
                      setActive(i);
                      setPoints(o.res.points);
                    }}
                  >
                    {i === active ? 'In use' : 'Use this'}
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="row" style={{ justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
            {running ? (
              <button type="button" className="btn small" onClick={cancelWorker}>
                <Square size={14} strokeWidth={2} aria-hidden /> Stop
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="btn small"
                  disabled={!origin || active < 0}
                  onClick={() => {
                    useDesign.getState().replace(origin!);
                    setActive(-1);
                  }}
                >
                  <RotateCcw size={14} strokeWidth={2} aria-hidden /> Restore original
                </button>
                <button
                  type="button"
                  className="btn small primary"
                  disabled={options.length >= MAX_OPTIONS || !!useUi.getState().job}
                  onClick={() => void run()}
                >
                  <Sparkles size={14} strokeWidth={2} aria-hidden />{' '}
                  {options.length
                    ? options.length >= MAX_OPTIONS
                      ? `${MAX_OPTIONS} options found`
                      : 'Try another option'
                    : 'Optimize'}
                </button>
                <button type="button" className="btn small" onClick={() => setOpen(false)}>
                  Done
                </button>
              </>
            )}
          </div>
        </div>
      </Dialog>
    </>
  );
}

/** Before/after against the components read from the photo, once any of them was enhanced. */
export function PhotoComparison() {
  const report = usePrecedent((s) => s.report);
  const comps = useDesign((s) => s.params.components);
  const rev = useResult((s) => s.rev);
  const M = useResult((s) => s.M);
  const edited = !!comps?.some((c) => c.source === 'image' && c.edited);
  const original = useMemo(() => {
    if (!report || !edited || !engine.B) return null;
    const c = createCtx({ ...engine.S, ov: { ...engine.S.ov }, components: report.components }, engine.rng);
    c.osm = engine.osm;
    c.xt = engine.xt;
    const m = computeDesign(c);
    return { ottv: m.ottv, sDA: m.sDA, ASE: m.ASE, dgp: m.dgp ?? 0, cost: m.cost };
  }, [report, edited, rev]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!original || !M) return null;
  return (
    <div className="precedent">
      <b>Enhanced vs the facade in the photo</b>
      <BeforeAfter
        a={original}
        b={{ ottv: M.ottv, sDA: M.sDA, ASE: M.ASE, dgp: M.dgp ?? 0, cost: M.cost }}
        titleA="Photo"
        titleB="Now"
      />
      <button
        type="button"
        className="btn small"
        style={{ justifySelf: 'start' }}
        onClick={() => change({ components: report!.components })}
      >
        <RotateCcw size={14} strokeWidth={2} aria-hidden /> Back to the photo's components
      </button>
    </div>
  );
}
