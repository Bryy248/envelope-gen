// OTTV over the last changes (legacy sparkline under the big OTTV number), with the direction of the last change.
// #012: pointing at, clicking or focusing the chart shows a bullet per change; the bullet under the pointer (or chosen
// with the arrow keys) shows its value, so earlier values can be read back.
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useResult } from '../../state/stores';

export function OttvTrend() {
  const hist = useResult((s) => s.hist);
  const [pin, setPin] = useState(false);
  const [idx, setIdx] = useState<number | null>(null);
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
  const n = hist.length,
    at = idx != null && idx < n ? idx : null,
    show = pin || at != null;
  // nearest change to the pointer: each point owns the vertical band around it (a hit area wider than the bullet)
  const pick = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect(),
      vx = ((e.clientX - r.left) / Math.max(r.width, 1)) * W;
    setIdx(Math.max(0, Math.min(n - 1, Math.round(((vx - P) / (W - 2 * P)) * (n - 1)))));
  };
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const cur = at ?? n - 1;
    if (e.key === 'ArrowLeft') setIdx(Math.max(0, cur - 1));
    else if (e.key === 'ArrowRight') setIdx(Math.min(n - 1, cur + 1));
    else if (e.key === 'Home') setIdx(0);
    else if (e.key === 'End') setIdx(n - 1);
    else if (e.key === 'Escape') {
      setIdx(null);
      setPin(false);
    } else return;
    e.preventDefault();
  };
  const tip =
    at != null
      ? `Change ${at + 1} of ${n}: ${hist[at].toFixed(1)} W/m²${
          at > 0 ? ` (${hist[at] - hist[at - 1] >= 0 ? '+' : '−'}${Math.abs(hist[at] - hist[at - 1]).toFixed(1)})` : ''
        }`
      : '';
  return (
    <div className="trend">
      <div
        className={'trend-plot' + (show ? ' on' : '')}
        tabIndex={0}
        role="group"
        aria-label={`${label} Use the left and right arrow keys to read each change.`}
        onPointerMove={pick}
        onPointerLeave={() => setIdx(null)}
        onClick={(e) => {
          setPin((p) => !p);
          pick(e as unknown as PointerEvent<HTMLDivElement>);
        }}
        onFocus={() => setIdx((i) => i ?? n - 1)}
        onBlur={() => {
          setIdx(null);
          setPin(false);
        }}
        onKeyDown={key}
      >
        <svg viewBox={`0 0 ${W} ${H}`} className="trend-svg" aria-hidden>
          <line x1="0" x2={W} y1={y(35)} y2={y(35)} className="trend-limit" />
          <polygon points={`${x(0)},${H} ${pts} ${x(hist.length - 1)},${H}`} className="trend-area" />
          <polyline points={pts} className="trend-line" />
          {show &&
            hist.map((v, i) => (
              <circle
                key={i}
                cx={x(i)}
                cy={y(v)}
                r={i === at ? 4 : 2.5}
                className={'trend-bullet' + (i === at ? ' at' : '')}
              />
            ))}
          {!show && <circle cx={x(hist.length - 1)} cy={y(last)} r="3" className="trend-dot" />}
        </svg>
        {at != null && (
          <span
            className="trend-tip"
            style={{
              left: `${(x(at) / W) * 100}%`,
              top: `${(y(hist[at]) / H) * 100}%`,
              // keep the label inside the rail at either end of the chart
              transform: `translate(${x(at) / W < 0.2 ? '-10%' : x(at) / W > 0.8 ? '-90%' : '-50%'}, calc(-100% - 8px))`,
            }}
          >
            {tip}
          </span>
        )}
        <span className="sr-only" aria-live="polite">
          {tip}
        </span>
      </div>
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
