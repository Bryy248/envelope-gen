// OTTV over the last changes (legacy sparkline under the big OTTV number), with the direction of the last change.
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { useResult } from '../../state/stores';

export function OttvTrend() {
  const hist = useResult((s) => s.hist);
  if (hist.length < 2)
    return (
      <div className="trend">
        <svg viewBox="0 0 240 40" className="trend-svg" aria-hidden>
          <line x1="0" x2="240" y1="20" y2="20" className="trend-empty" />
        </svg>
        <span className="note trend-note">The trend appears after your next change.</span>
      </div>
    );
  const W = 240,
    H = 40,
    P = 4,
    mn = Math.min(...hist, 35),
    mx = Math.max(...hist, 35),
    rg = mx - mn || 1,
    x = (i: number) => P + (i / (hist.length - 1)) * (W - 2 * P),
    y = (v: number) => P + (1 - (v - mn) / rg) * (H - 2 * P),
    pts = hist.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const last = hist[hist.length - 1],
    d = last - hist[hist.length - 2],
    dir = Math.abs(d) < 0.05 ? 0 : d < 0 ? -1 : 1;
  const label = `OTTV over the last ${hist.length} changes, from ${hist[0].toFixed(1)} to ${last.toFixed(1)} W/m². Last change ${
    dir === 0 ? 'none' : (d > 0 ? 'up ' : 'down ') + Math.abs(d).toFixed(1) + ' W/m²'
  }.`;
  return (
    <div className="trend">
      <svg viewBox={`0 0 ${W} ${H}`} className="trend-svg" role="img" aria-label={label}>
        <line x1="0" x2={W} y1={y(35)} y2={y(35)} className="trend-limit" />
        <polygon points={`${x(0)},${H} ${pts} ${x(hist.length - 1)},${H}`} className="trend-area" />
        <polyline points={pts} className="trend-line" />
        <circle cx={x(hist.length - 1)} cy={y(last)} r="3" className="trend-dot" />
      </svg>
      <span className={'trend-chg ' + (dir < 0 ? 'down' : dir > 0 ? 'up' : 'flat')} aria-hidden>
        {dir < 0 ? (
          <ArrowDownRight size={14} strokeWidth={2} />
        ) : dir > 0 ? (
          <ArrowUpRight size={14} strokeWidth={2} />
        ) : (
          <Minus size={14} strokeWidth={2} />
        )}
        {dir === 0 ? 'no change' : `${d > 0 ? '+' : '−'}${Math.abs(d).toFixed(1)} vs previous`}
      </span>
    </div>
  );
}
