import { Check as CheckIcon, RotateCcw, Sparkles, Square } from 'lucide-react';
import { Check, Dialog, Status } from '../../components/ui';
import { FIX, FIX_KEYS, passes, type FixMetric, type FixPoint } from '../../core/fixMetric';
import { thumbUrl } from '../../render/thumb';
import { cancelWorker } from '../../workers/client';
import { applyOption, closeFix, MAX_OPTIONS, restoreOriginal, searchOption, setFixPrefs, useFix } from './store';

const fmt = (k: FixMetric, v: number) =>
  (Number.isFinite(v) && v < 1e5 ? v.toFixed(FIX[k].digits) : 'n/a') + ' ' + FIX[k].unit;

/** Value per tried design (dots), best so far (line) and the target with its pass band. */
function FixChart({
  k,
  target,
  points,
  start,
  rounds,
}: {
  k: FixMetric;
  target: number;
  points: FixPoint[];
  start: number | null;
  rounds: number;
}) {
  const W = 640,
    H = 220,
    L = 44,
    R = 12,
    T = 12,
    B = 26;
  const def = FIX[k];
  const ref = [target, ...(start != null ? [start] : []), ...points.map((p) => p.best)];
  const lo0 = Math.min(...ref, ...points.map((p) => p.v)),
    hi0 = Math.max(...ref);
  // cap wild candidates (e.g. infinite payback) at twice the span of the interesting values
  const span = Math.max(hi0 - lo0, Math.abs(target) * 0.2, 1e-3),
    lo = Math.max(lo0, Math.min(...ref) - span) - span * 0.08,
    hi = Math.min(Math.max(hi0, ...points.map((p) => p.v)), Math.max(...ref) + span) + span * 0.08;
  const n = Math.max(points.length, 36 * Math.max(1, rounds));
  const x = (i: number) => L + (i / Math.max(1, n - 1)) * (W - L - R),
    y = (v: number) => T + (1 - (Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * (H - T - B);
  const ty = y(target),
    band = def.lowGood ? [ty, H - B] : [T, ty];
  const best = points.map((p) => `${x(p.i).toFixed(1)},${y(p.best).toFixed(1)}`).join(' ');
  const last = points[points.length - 1];
  const label = last
    ? `${def.label}: ${points.length} designs tried, best ${fmt(k, last.best)}, target ${fmt(k, target)}.`
    : `${def.label}: waiting for the first tried design.`;
  return (
    <svg className="fix-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
      <rect x={L} y={band[0]} width={W - L - R} height={Math.max(0, band[1] - band[0])} className="fix-pass" />
      {Array.from({ length: Math.ceil(n / 36) - 1 }, (_, r) => (
        <line key={r} x1={x((r + 1) * 36)} x2={x((r + 1) * 36)} y1={T} y2={H - B} className="fix-round" />
      ))}
      <line x1={L} x2={W - R} y1={ty} y2={ty} className="fix-target" />
      <text x={W - R - 4} y={ty - 6} textAnchor="end" className="fix-tl">
        Target {fmt(k, target)}
      </text>
      {start != null && <line x1={L} x2={W - R} y1={y(start)} y2={y(start)} className="fix-start" />}
      {points.map((p) => (
        <circle
          key={p.i}
          cx={x(p.i)}
          cy={y(p.v)}
          r={2.2}
          className={passes(k, p.v, target) ? 'fix-dot ok' : 'fix-dot'}
        />
      ))}
      {points.length > 1 && <polyline points={best} className="fix-best" />}
      <text x={L - 6} y={T + 10} textAnchor="end" className="fix-ax">
        {hi.toFixed(def.digits)}
      </text>
      <text x={L - 6} y={H - B} textAnchor="end" className="fix-ax">
        {lo.toFixed(def.digits)}
      </text>
      <text x={L} y={H - 6} className="fix-ax">
        Tried designs →{rounds > 1 ? ` (${rounds} rounds of 36)` : ''}
      </text>
    </svg>
  );
}

export function FixDialog() {
  const st = useFix();
  const { key: k, target, options, active, running, points } = st;
  const def = FIX[k];
  const shown = active >= 0 ? options[active] : null;
  const res = running ? null : shown?.res;
  const last = points[points.length - 1];
  const round = last ? last.round : 0;
  const status = running
    ? last
      ? `Round ${round} of ${st.maxRounds} · best ${fmt(k, last.best)} · target ${def.lowGood ? '≤' : '≥'} ${fmt(k, target)}`
      : 'Starting the search…'
    : (res?.message ?? (active < 0 && options.length ? 'Showing your original design.' : ''));
  const level = res
    ? res.status === 'pass' || res.status === 'already'
      ? 'g'
      : res.status === 'limit'
        ? 'o'
        : 'r'
    : null;
  return (
    <Dialog open={st.open} onClose={closeFix} title={'Find a passing option · ' + def.label}>
      <div className="fix">
        {!st.introSeen && (
          <div className="callout row" style={{ justifyContent: 'space-between' }}>
            <span style={{ flex: '1 1 240px' }}>
              We keep your facade type, motif, material and massing, and tune openings, shading and surface. Each dot is
              one tried design; the line is the best so far. The search repeats in rounds until the metric is in the
              green band.
            </span>
            <button type="button" className="btn small" onClick={() => setFixPrefs({ introSeen: true })}>
              Got it
            </button>
          </div>
        )}
        <FixChart
          k={k}
          target={target}
          points={points}
          start={shown?.res.start ?? options[0]?.res.start ?? null}
          rounds={Math.max(round, res?.rounds ?? 0)}
        />
        <p className="fix-status" role="status" aria-live="polite">
          {level && <Status level={level} text={level === 'g' ? 'Pass' : level === 'o' ? 'Not yet' : 'Stuck'} />}{' '}
          {status}
        </p>
        <div className="row fix-settings">
          <label className="fix-rounds">
            Round limit
            <input
              type="number"
              min={1}
              max={30}
              value={st.maxRounds}
              disabled={running}
              onChange={(e) => setFixPrefs({ maxRounds: Math.max(1, Math.min(30, Math.round(+e.target.value || 1))) })}
            />
          </label>
          <Check
            label="Don't make other passing metrics fail"
            checked={st.protect}
            onChange={(v) => setFixPrefs({ protect: v })}
          />
        </div>
        {res && res.status !== 'already' && (
          <div className="fix-side">
            <span className="lbl">Effect on the other metrics</span>
            <ul>
              {FIX_KEYS.filter((m) => m !== k).map((m) => {
                const b = res.before[m],
                  a = res.after[m],
                  was = passes(m, b, FIX[m].target),
                  now = passes(m, a, FIX[m].target);
                return (
                  <li key={m} className={was && !now ? 'worse' : undefined}>
                    <span>{FIX[m].label}</span>
                    <span>
                      {fmt(m, b)} → {fmt(m, a)}
                    </span>
                    <Status level={now ? 'g' : 'r'} text={now ? 'Pass' : was ? 'Now fails' : 'Fail'} />
                  </li>
                );
              })}
            </ul>
            {!st.protect &&
              FIX_KEYS.some(
                (m) => m !== k && passes(m, res.before[m], FIX[m].target) && !passes(m, res.after[m], FIX[m].target),
              ) && (
                <p className="note">
                  Another metric now fails. Tick “Don&apos;t make other passing metrics fail” and press Try another
                  option for a balanced result.
                </p>
              )}
          </div>
        )}
        {options.length > 0 && (
          <div className="fix-opts" role="group" aria-label="Options found">
            {options.map((o, i) => {
              const ok = passes(k, o.res.final, target);
              return (
                <div key={i} className={'fix-opt' + (i === active ? ' on' : '')}>
                  <img src={thumbUrl(o.S)} alt="" width={120} />
                  <b>Option {i + 1}</b>
                  <span>
                    {fmt(k, o.res.final)} <Status level={ok ? 'g' : 'r'} text={ok ? 'Pass' : 'Fail'} />
                  </span>
                  <button
                    type="button"
                    className="btn small"
                    aria-pressed={i === active}
                    disabled={running}
                    onClick={() => applyOption(i)}
                  >
                    {i === active ? (
                      <>
                        <CheckIcon size={14} strokeWidth={2} aria-hidden /> In use
                      </>
                    ) : (
                      'Use this'
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        )}
        <div className="row" style={{ justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
          {running ? (
            <button type="button" className="btn small" onClick={cancelWorker}>
              <Square size={14} strokeWidth={2} aria-hidden /> Stop
            </button>
          ) : (
            <>
              <button type="button" className="btn small" onClick={restoreOriginal} disabled={active < 0}>
                <RotateCcw size={14} strokeWidth={2} aria-hidden /> Restore original
              </button>
              <button
                type="button"
                className="btn small"
                onClick={() => void searchOption()}
                disabled={options.length >= MAX_OPTIONS}
              >
                <Sparkles size={14} strokeWidth={2} aria-hidden />{' '}
                {options.length >= MAX_OPTIONS ? `${MAX_OPTIONS} options found` : 'Try another option'}
              </button>
              <button type="button" className="btn small primary" onClick={closeFix}>
                Done
              </button>
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}
