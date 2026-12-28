// Savings charts (v3 §4): paired bars per metric (each its own scale) and the cumulative position over the design life,
// with hover/keyboard readouts. Series colours: bare glazing = orange, this facade = blue (validated for CVD, both modes).
import { useId, useState } from 'react';
import type { Savings, SavingsRow } from '../report/savings';

const fmt = (v: number, d = 0) =>
  Number.isFinite(v) ? v.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d }) : '—';
const dig = (r: SavingsRow) => (Math.max(Math.abs(r.bare), Math.abs(r.facade)) >= 100 ? 0 : 1);

/** One small chart per metric: bare glazing vs this facade on that metric's own scale. */
export function PairBars({ rows }: { rows: SavingsRow[] }) {
  const [hover, setHover] = useState<string | null>(null);
  return (
    <div className="pairs" role="list">
      {rows.map((r) => {
        const mx = Math.max(r.bare, r.facade, 1e-9),
          d = r.bare - r.facade,
          pct = r.bare ? (d / r.bare) * 100 : 0,
          k = dig(r);
        return (
          <div
            key={r.key}
            className={'pair' + (hover === r.key ? ' on' : '')}
            role="listitem"
            tabIndex={0}
            aria-label={`${r.label}: bare glazing ${fmt(r.bare, k)} ${r.unit}, this facade ${fmt(r.facade, k)} ${r.unit}, ${d >= 0 ? 'saves' : 'adds'} ${fmt(Math.abs(d), k)} (${fmt(Math.abs(pct), 0)} %)`}
            onPointerEnter={() => setHover(r.key)}
            onPointerLeave={() => setHover(null)}
            onFocus={() => setHover(r.key)}
            onBlur={() => setHover(null)}
          >
            <div className="pair-head">
              <b>{r.label}</b>
              <span className={'pair-delta ' + (d > 0 ? 'good' : d < 0 ? 'bad' : '')}>
                {d === 0
                  ? 'no change'
                  : r.bare
                    ? `${d > 0 ? '−' : '+'}${fmt(Math.abs(pct), 0)} %`
                    : `+${fmt(Math.abs(d), k)} ${r.unit}`}
              </span>
            </div>
            {(
              [
                ['bare', 'Bare glazing', r.bare],
                ['facade', 'This facade', r.facade],
              ] as const
            ).map(([s, l, v]) => (
              <div key={s} className="pair-row">
                <span className="pair-name">{l}</span>
                <span className="pair-track">
                  <i className={'pair-bar ' + s} style={{ width: `${Math.max(0.5, (v / mx) * 100)}%` }} />
                </span>
                <span className="pair-val">
                  {fmt(v, k)} <small>{r.unit}</small>
                </span>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

/** Cumulative position (savings minus capital cost) per year, with break-even, payback marker and a crosshair readout. */
export function CumulativeChart({ sv, currency }: { sv: Savings; currency: string }) {
  const id = useId();
  const n = sv.cumulative.length - 1;
  const [cur, setCur] = useState<number | null>(null);
  const W = 960,
    H = 300,
    L = 70,
    R = 16,
    T = 14,
    B = 34;
  const all = [...sv.cumulative, ...sv.discounted, 0],
    lo = Math.min(...all),
    hi = Math.max(...all),
    pad = (hi - lo || 1) * 0.08,
    x = (i: number) => L + (i / Math.max(1, n)) * (W - L - R),
    y = (v: number) => T + (1 - (v - lo + pad) / (hi - lo + 2 * pad)) * (H - T - B);
  const line = (a: number[]) => a.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  // round tick values (1, 2 or 5 × 10ⁿ apart)
  const raw = (hi - lo || 1) / 4,
    p10 = Math.pow(10, Math.floor(Math.log10(raw))),
    stepV = (raw / p10 < 1.5 ? 1 : raw / p10 < 3.5 ? 2 : raw / p10 < 7.5 ? 5 : 10) * p10,
    ticks: number[] = [];
  for (let t = Math.ceil((lo - pad) / stepV) * stepV; t <= hi + pad; t += stepV) ticks.push(t);
  const money = (v: number) => `${v < 0 ? '−' : ''}${currency} ${fmt(Math.abs(v))}`;
  const pick = (clientX: number, el: SVGSVGElement) => {
    const r = el.getBoundingClientRect(),
      px = ((clientX - r.left) / r.width) * W;
    setCur(Math.max(0, Math.min(n, Math.round(((px - L) / (W - L - R)) * n))));
  };
  const c = cur ?? null;
  return (
    <figure className="cum">
      <div className="cum-legend" aria-hidden>
        <span>
          <i className="key facade" /> Savings minus capital cost
        </span>
        <span>
          <i className="key facade dashed" /> Discounted at the design rate
        </span>
        <span>
          <i className="key zero" /> Break-even
        </span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="cum-svg"
        role="img"
        tabIndex={0}
        aria-labelledby={id}
        onPointerMove={(e) => pick(e.clientX, e.currentTarget)}
        onPointerLeave={() => setCur(null)}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
          e.preventDefault();
          setCur((v) =>
            e.key === 'Home'
              ? 0
              : e.key === 'End'
                ? n
                : Math.max(0, Math.min(n, (v ?? 0) + (e.key === 'ArrowLeft' ? -1 : 1))),
          );
        }}
      >
        <title id={id}>
          {`Cumulative position over ${n} years: starts at ${money(sv.cumulative[0])}, ends at ${money(sv.cumulative[n])}; ${sv.payback == null ? 'no payback within the horizon' : `pays back in ${fmt(sv.payback, 1)} years`}. Use the arrow keys to read each year.`}
        </title>
        {ticks.map((t, k) => (
          <g key={k}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className="cum-grid" />
            <text x={L - 8} y={y(t) + 4} textAnchor="end" className="cum-ax">
              {fmt(t / (Math.abs(hi - lo) > 1e6 ? 1e6 : 1), Math.abs(hi - lo) > 1e6 ? 1 : 0)}
              {Math.abs(hi - lo) > 1e6 ? 'M' : ''}
            </text>
          </g>
        ))}
        {Array.from({ length: n + 1 }, (_v, i) => i)
          .filter((i) => n <= 12 || i % Math.ceil(n / 10) === 0)
          .map((i) => (
            <text key={i} x={x(i)} y={H - B + 18} textAnchor="middle" className="cum-ax">
              {i}
            </text>
          ))}
        <text x={W - R} y={H - 4} textAnchor="end" className="cum-ax">
          years · {currency}
        </text>
        <line x1={L} x2={W - R} y1={y(0)} y2={y(0)} className="cum-zero" />
        <polygon points={`${x(0)},${y(0)} ${line(sv.cumulative)} ${x(n)},${y(0)}`} className="cum-area" />
        <polyline points={line(sv.discounted)} className="cum-line dashed" />
        <polyline points={line(sv.cumulative)} className="cum-line" />
        {sv.payback != null && sv.payback <= n && (
          <g>
            <circle cx={x(sv.payback)} cy={y(0)} r={5} className="cum-pay" />
            <text x={x(sv.payback)} y={y(0) - 10} textAnchor="middle" className="cum-label">
              payback {fmt(sv.payback, 1)} yr
            </text>
          </g>
        )}
        {c != null && (
          <g className="cum-cursor">
            <line x1={x(c)} x2={x(c)} y1={T} y2={H - B} />
            <circle cx={x(c)} cy={y(sv.cumulative[c])} r={4} className="cum-dot" />
            <circle cx={x(c)} cy={y(sv.discounted[c])} r={4} className="cum-dot hollow" />
          </g>
        )}
      </svg>
      <p className="cum-readout" aria-live="polite">
        {c == null ? (
          'Hover or use the arrow keys to read a year.'
        ) : (
          <>
            <b>Year {c}</b> · <strong>{money(sv.cumulative[c])}</strong> net ·{' '}
            <strong>{money(sv.discounted[c])}</strong> discounted
          </>
        )}
      </p>
    </figure>
  );
}
