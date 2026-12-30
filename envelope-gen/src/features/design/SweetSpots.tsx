// #012 Find sweet spots: the primary action of Results at a glance. Runs the sweet-spot search in the worker, then
// lists the current design and three balanced alternatives over the six glance metrics, with Apply per row.
import { useState } from 'react';
import { Dialog } from '../../components/ui';
import { FIX, type FixMetric } from '../../core/fixMetric';
import { PAYBACK_CAP, SWEET_KEYS, type SweetResult, type SweetRow } from '../../core/sweetSpot';
import { applyFromInsights } from '../../state/applyPatch';
import { runJob } from '../../state/engine';
import { useUi } from '../../state/stores';

const SHORT: Record<FixMetric, string> = {
  cooling: 'Cooling',
  daylight: 'Daylight',
  glare: 'Direct sun',
  dgp: 'Glare',
  comfort: 'Comfort',
  payback: 'Payback',
  wind: 'Wind',
};
const fmt = (k: FixMetric, v: number) =>
  k === 'payback' && v >= PAYBACK_CAP ? `> ${PAYBACK_CAP}` : v.toFixed(FIX[k].digits);

/** "lowers cooling 41.2 → 33.8 W/m² and payback 18.4 → 14.9 yr; daylight drops 62 → 57 %" */
export function sweetSummary(cur: SweetRow, r: SweetRow): string {
  // only changes that still show after rounding to the displayed digits
  const d = SWEET_KEYS.filter((k) => fmt(k, cur.values[k]) !== fmt(k, r.values[k])).map((k) => ({
      k,
      gain: cur.norm[k] - r.norm[k],
    })),
    up = d.filter((x) => x.gain > 0).sort((a, b) => b.gain - a.gain),
    down = d.filter((x) => x.gain < 0).sort((a, b) => a.gain - b.gain),
    say = (k: FixMetric) =>
      `${SHORT[k].toLowerCase()} ${fmt(k, cur.values[k])} → ${fmt(k, r.values[k])} ${FIX[k].unit}`;
  const better = up.slice(0, 3).map((x) => say(x.k));
  let s = better.length
    ? `improves ${better.length > 1 ? better.slice(0, -1).join(', ') + ' and ' + better[better.length - 1] : better[0]}`
    : 'keeps every metric about the same';
  if (down.length) s += `; ${say(down[0].k)} gets worse`;
  return s;
}

export function SweetSpots() {
  const [res, setRes] = useState<SweetResult | null>(null);
  const [open, setOpen] = useState(false);
  const busy = useUi((s) => !!s.job);
  const find = async () => {
    const out = await runJob('Find sweet spots', { kind: 'sweetSpot' }, { apply: false });
    if (!out?.sweet) return;
    setRes(out.sweet);
    setOpen(true);
  };
  const cur = res?.current,
    already = !!res && !!cur && (!res.spots.length || cur.score <= res.spots[0].score + 1e-9);
  return (
    <>
      <button
        type="button"
        className="btn primary block"
        disabled={busy}
        onClick={() => void find()}
        title="Search for designs where no glance metric is far from its best"
      >
        Find sweet spots
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Sweet spots">
        {res && cur && (
          <div className="sweet">
            <p className="note" style={{ margin: 0 }}>
              {already
                ? `Your design is already the most balanced of the ${res.evals} options tried.`
                : `Tried ${res.evals} designs of this facade type. Each metric is scored against the best and worst value found; a sweet spot has the smallest worst score, so no metric is traded away far for another.`}
            </p>
            <div className="table-wrap">
              <table className="sweet-table">
                <caption className="sr-only">The current design and the three most balanced alternatives</caption>
                <thead>
                  <tr>
                    <th scope="col">Design</th>
                    {SWEET_KEYS.map((k) => (
                      <th key={k} scope="col">
                        {SHORT[k]}
                        <small>{FIX[k].unit}</small>
                      </th>
                    ))}
                    <th scope="col">Worst</th>
                    <th scope="col">
                      <span className="sr-only">Apply</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {[cur, ...res.spots].map((r, i) => {
                    const worst = SWEET_KEYS.reduce((a, k) => (r.norm[k] > r.norm[a] ? k : a), SWEET_KEYS[0]);
                    return (
                      <tr key={i} className={i === 0 ? 'current' : ''}>
                        <th scope="row">{i === 0 ? 'Current' : `Sweet spot ${i}`}</th>
                        {SWEET_KEYS.map((k) => {
                          const dv = r.values[k] - cur.values[k],
                            better = FIX[k].lowGood ? dv < 0 : dv > 0;
                          return (
                            <td key={k}>
                              <span className="v">{fmt(k, r.values[k])}</span>
                              {i > 0 && Math.abs(dv) > 10 ** -FIX[k].digits / 2 && (
                                <span className={'d ' + (better ? 'up' : 'down')}>
                                  {dv > 0 ? '▲' : '▼'}
                                  <span className="sr-only">{better ? ' better' : ' worse'}</span>
                                </span>
                              )}
                              {/* position between the best (empty bar) and the worst (full bar) found */}
                              <i className="bar" style={{ ['--t' as string]: r.norm[k] }} aria-hidden />
                            </td>
                          );
                        })}
                        <td>
                          {SHORT[worst]} {Math.round(r.score * 100)} %
                        </td>
                        <td>
                          {i > 0 && (
                            <button
                              type="button"
                              className="btn small primary"
                              onClick={() => {
                                applyFromInsights(`Sweet spot ${i}`, r.patch as Record<string, unknown>);
                                setOpen(false);
                              }}
                            >
                              Apply
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {!already &&
              res.spots.map((r, i) => (
                <p key={i} className="note" style={{ margin: 0 }}>
                  Sweet spot {i + 1} {sweetSummary(cur, r)}.
                </p>
              ))}
            <p className="note" style={{ margin: 0 }}>
              Worst = the metric furthest from its best, as a share of the range found (0 % = the best value found).
              Payback above {PAYBACK_CAP} years counts as {PAYBACK_CAP}.
            </p>
          </div>
        )}
      </Dialog>
    </>
  );
}
