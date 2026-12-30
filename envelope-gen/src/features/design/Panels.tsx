import { Pause, Play } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Card, PillTabs, Slider, Status, Stepper, type Level } from '../../components/ui';
import { DEFAULT_TARGETS, type LayerTargets } from '../../core/context';
import { DESIGN_DAYS, ORIENTATIONS } from '../../core/data/tables';
import { baseIndexMean, insightText, LAYER_KEYS, LAYERS, layerStat, layerVal } from '../../core/physics/layers';
import { R } from '../../lib/math';
import { drawSection } from '../../render/section';
import { facadeSunGrid, MONTHS, rampColor, SUN_HOURS } from '../../render/sunpath';
import { adjustShading, change, go, setTargets } from '../../state/actions';
import { engine } from '../../state/engine';
import { useDesign, useResult, useUi } from '../../state/stores';
import { makeView, viewDim, viewMode, type OverlayMode } from '../../state/view';
import { HOUR } from './sliderDefs';
import type { FixMetric } from '../../core/fixMetric';
import { openFix } from '../fix/store';
import { SweetSpots } from './SweetSpots';

const lvl = (v: number, g: number, o: number, lowGood: boolean): Level =>
  lowGood ? (v <= g ? 'g' : v <= o ? 'o' : 'r') : v >= g ? 'g' : v >= o ? 'o' : 'r';

/** Results at a glance with one-click fixes. Legacy `glance` (v5). */
export function Glance() {
  const M = useResult((s) => s.M);
  const ftype = useDesign((s) => s.params.ftype);
  if (!M || !M.comfort) return null;
  // [label, value, level, caption, metric to fix, its pass threshold]
  const chips: [string, string, Level, string, FixMetric, number][] = [
    ['Cooling', M.ottv.toFixed(1) + ' W/m²', lvl(M.ottv, 35, 45, true), 'SNI limit 35', 'cooling', 35],
    ['Daylight', M.sDA.toFixed(0) + ' %', lvl(M.sDA, 55, 40, false), 'sDA, goal ≥ 55', 'daylight', 55],
    ['Direct sun', M.ASE.toFixed(0) + ' %', lvl(M.ASE, 10, 20, true), 'ASE, goal ≤ 10', 'glare', 10],
    ['Glare', (M.dgp || 0).toFixed(0) + ' %', lvl(M.dgp || 0, 35, 45, true), 'DGP, goal < 35', 'dgp', 35],
    [
      'Comfort',
      M.comfort.ppd.toFixed(0) + ' %',
      lvl(M.comfort.ppd, 10, 20, true),
      'people dissatisfied',
      'comfort',
      10,
    ],
    [
      'Payback',
      M.pay > 99 ? '> 99 yr' : M.pay.toFixed(1) + ' yr',
      lvl(M.pay, 8, 15, true),
      'cost recovery',
      'payback',
      8,
    ],
  ];
  const tips: [string, string, () => void][] = [];
  const has = (l: string) => tips.some((t) => t[1] === l);
  if (M.ottv > 35)
    tips.push([
      `Cooling load is ${M.ottv.toFixed(1)} W/m², above the 35 W/m² SNI limit.`,
      'More shading',
      () => adjustShading(1),
    ]);
  if (M.ASE > 20 && !has('More shading'))
    tips.push([`Direct sun reaches ${M.ASE.toFixed(0)} % of the room.`, 'More shading', () => adjustShading(1)]);
  if (M.sDA < 40 && !has('More shading'))
    tips.push([
      `Only ${M.sDA.toFixed(0)} % of the floor gets enough daylight.`,
      'More daylight',
      () => adjustShading(-1),
    ]);
  if ((M.dgp || 0) > 45)
    tips.push([`Glare probability is ${(M.dgp || 0).toFixed(0)} %.`, 'Tinted glass', () => change({ glz: 'dt' })]);
  if (M.comfort.ppd > 15)
    tips.push([
      `${M.comfort.ppd.toFixed(0)} % of people near the window would feel uncomfortable.`,
      'Low-E glass',
      () => change({ glz: 'dle' }),
    ]);
  if (M.pay > 15)
    tips.push([
      `Payback is over ${Math.floor(M.pay)} years. Try a cheaper material or fewer panels.`,
      'Open Pareto',
      () => {
        go('performance');
        setTimeout(() => document.getElementById('pareto')?.scrollIntoView({ behavior: 'smooth' }), 150);
      },
    ]);
  void ftype;
  return (
    <Card title="Results at a glance" small>
      <div className="tiles">
        {chips.map(([t, v, l, cap, fk, tg]) =>
          l === 'g' ? (
            <div key={t} className="tile" style={{ cursor: 'default' }}>
              <span className="lbl">{t}</span>
              <b>{v}</b>
              <span className="row" style={{ gap: 6 }}>
                <Status level={l} />
                <span className="lbl">{cap}</span>
              </span>
            </div>
          ) : (
            <button
              key={t}
              type="button"
              className="tile fail"
              onClick={() => openFix(fk, tg)}
              title="Search for a passing option without changing the facade type"
            >
              <span className="lbl">{t}</span>
              <b>{v}</b>
              <span className="row" style={{ gap: 6 }}>
                <Status level={l} />
                <span className="lbl">{cap}</span>
              </span>
              <span className="fix-go">Find a passing option →</span>
            </button>
          ),
        )}
      </div>
      <div style={{ marginTop: 12 }}>
        <SweetSpots />
      </div>
      <div style={{ display: 'grid', gap: 8, marginTop: 12 }}>
        {tips.length ? (
          tips.slice(0, 3).map(([t, b, f]) => (
            <div key={t} className="callout row" style={{ justifyContent: 'space-between' }}>
              <span style={{ flex: '1 1 160px' }}>{t}</span>
              <button type="button" className="btn small primary" onClick={f}>
                {b}
              </button>
            </div>
          ))
        ) : (
          <div className="callout">All indicators are in range. Try Pareto to push further, then export.</div>
        )}
      </div>
    </Card>
  );
}

/** Next-step guidance. Legacy `updateNext`. */
export function NextStep() {
  const M = useResult((s) => s.M);
  const edited = useDesign((s) => Object.keys(s.params.ov).length > 0);
  const auto = useUi((s) => !!s.notes.autoDone);
  if (!M) return null;
  let msg: React.ReactNode;
  if (!auto && !edited)
    msg = (
      <>
        Next: choose a facade type and a goal, then press <b>Auto-design</b>. You can also set the sliders by hand.
      </>
    );
  else if (M.sDA < 40 || M.ASE > 25 || M.ottv > 45)
    msg = (
      <>
        Next: <b>tune the weakest metric</b>. Click its red or amber tile in Performance to improve that one metric and
        keep the design.
      </>
    );
  else
    msg = (
      <>
        Next: <b>save a variant</b> to keep this design, then <b>export</b> it.
      </>
    );
  return <p className="next-step">{msg}</p>;
}

/** Analysis-layer summary table with editable targets. Legacy `panel()` (analysis layers). */
export function LayersPanel() {
  const rev = useResult((s) => s.rev);
  const view = useDesign((s) => s.params.view);
  const sel = useDesign((s) => s.params.sel);
  const xt = useUi((s) => s.xt);
  const [, force] = useState(0);
  void rev;
  if (!engine.B || !engine.M) return null;
  const kind = viewMode(view),
    dim = viewDim(view);
  const selc = sel ? engine.B.cells.find((q) => q.i + ',' + q.j === sel && !q.out) : undefined;
  const cur = (LAYER_KEYS as string[]).includes(kind) ? (kind as keyof LayerTargets) : null;
  const tl = (p: number): Level => (p >= 0.7 ? 'g' : p >= 0.4 ? 'o' : 'r');
  const setView = (k: OverlayMode) => useDesign.getState().set({ view: makeView(dim, k) });
  return (
    <Card title="Analysis layers" small>
      <p className="note" style={{ marginTop: 0 }}>
        {insightText(engine)}
      </p>
      {cur && (
        <div className="callout" style={{ display: 'grid', gap: 8, margin: '12px 0' }}>
          <b style={{ fontWeight: 500 }}>{LAYERS[cur].n}</b>
          <span className="note" style={{ margin: 0 }}>
            {LAYERS[cur].info}
          </span>
          <span className="note" style={{ margin: 0, color: 'var(--amber)' }}>
            {LAYERS[cur].conf}
          </span>
          <div className="row">
            {Object.keys(xt[cur]).map((p) => (
              <Stepper
                key={p}
                inline
                label={p === 'min' ? 'Target min' : 'Target max'}
                commit="blur"
                value={(xt[cur] as Record<string, number>)[p]}
                step={
                  (DEFAULT_TARGETS[cur] as Record<string, number>)[p] < 1
                    ? 0.05
                    : (DEFAULT_TARGETS[cur] as Record<string, number>)[p] < 10
                      ? 0.5
                      : 1
                }
                onChange={(v) => {
                  if (v == null) return;
                  setTargets({ ...xt, [cur]: { ...xt[cur], [p]: v } });
                  force((n) => n + 1);
                }}
              />
            ))}
            <button
              type="button"
              className="btn small"
              onClick={() => setTargets({ ...xt, [cur]: { ...DEFAULT_TARGETS[cur] } })}
            >
              Reset
            </button>
          </div>
        </div>
      )}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Layer</th>
              <th>Facade average</th>
              <th>Status</th>
              <th>{selc ? `Panel ${selc.i} · ${selc.j}` : 'Selected panel'}</th>
            </tr>
          </thead>
          <tbody>
            {LAYER_KEYS.map((k) => {
              const l = LAYERS[k],
                s = layerStat(engine, k),
                t = tl(s.ok);
              return (
                <tr key={k} className={'click' + (kind === k ? ' hl' : '')} onClick={() => setView(k)}>
                  <td>{l.n}</td>
                  <td className="num">{l.fmt(s.mean)}</td>
                  <td>
                    <Status
                      level={t}
                      text={`${{ g: 'Pass', o: 'Check', r: 'Review' }[t]} · ${(s.ok * 100).toFixed(0)} % in range`}
                    />
                  </td>
                  <td className="num">{selc ? l.fmt(layerVal(engine, k, selc)) : '–'}</td>
                </tr>
              );
            })}
            {(['heat', 'wind', 'runoff'] as const).map((k) => (
              <tr key={k} className={'click' + (kind === k ? ' hl' : '')} onClick={() => setView(k)}>
                <td>{k[0].toUpperCase() + k.slice(1)}</td>
                <td className="num">{baseIndexMean(engine, k).toFixed(0)} / 100</td>
                <td>
                  <span className="note">index</span>
                </td>
                <td className="num">–</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="note">
        Click a row to show that layer in 2D and 3D. Click a panel in the elevation to compare it across all layers.
      </p>
    </Card>
  );
}

/** Top-down site plan with context blocks and north arrow. Legacy `sitePlanSVG`. */
export function SitePlan() {
  const S = useDesign((s) => s.params);
  const bx = (
    [
      [S.c1h, S.c1d, S.c1w, S.c1x],
      [S.c2h, S.c2d, S.c2w, S.c2x],
    ] as const
  ).filter((b) => b[0] > 0);
  const W = 220,
    H = 150,
    pad = 26,
    extY = 20 + Math.max(0, ...bx.map((b) => b[1] + 15), 10),
    sc = (W - 2 * pad) / Math.max(S.w + 6, (2 * extY) / 2.2),
    cx = W / 2,
    fy = H - pad,
    fw = S.w * sc,
    fh = 6;
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      width="100%"
      height={H}
      role="img"
      aria-label={`Site plan: facade faces ${ORIENTATIONS[S.az]}, ${bx.length} context blocks.`}
    >
      <rect x="2" y="2" width={W - 4} height={H - 4} fill="none" stroke="var(--line)" rx="8" />
      {bx.map(([, d, w, x], i) => {
        const bw = w * sc,
          bh = Math.min(34, d * sc * 0.6 + 10),
          bx0 = cx + x * sc - bw / 2,
          by0 = fy - fh - bh - d * sc * 0.22;
        return (
          <rect key={i} x={bx0} y={by0} width={bw} height={bh} fill="var(--bg-raised)" stroke="var(--line)" rx="2" />
        );
      })}
      <rect x={cx - fw / 2} y={fy - fh} width={fw} height={fh} fill="var(--blue)" rx="2" />
      <text x={cx} y={fy + 12} textAnchor="middle" fontSize="9.5" fill="var(--text-muted)">
        Facade · faces {ORIENTATIONS[S.az]}
      </text>
      <g transform={`translate(${W - 22},22)`}>
        <g transform={`rotate(${-S.az})`}>
          <line x1="0" y1="9" x2="0" y2="-9" stroke="var(--text)" strokeWidth="1.4" />
          <polygon points="0,-12 -4,-4 4,-4" fill="var(--text)" />
        </g>
        <text x="0" y="22" textAnchor="middle" fontSize="9" fill="var(--text)">
          N
        </text>
      </g>
    </svg>
  );
}

/** One typical floor in profile with overhang and fin depth. Legacy `sectionSVG`. */
export function TypicalSection() {
  const S = useDesign((s) => s.params);
  const nf = Math.max(1, Math.round(S.h / 3.2)),
    fb = S.h / nf,
    W = 240,
    H = 140,
    sc = 90 / Math.max(fb, 1),
    slab = 8,
    wall = 6,
    oh = Math.min(50, ((S.oh || 0) / 150) * 50),
    finD = Math.min(40, ((S.finD || 0) / 100) * 40),
    hasFin = S.fin > 0 && S.finD > 0,
    fy = H - 20,
    ty = fy - fb * sc,
    wx = 70;
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      width="100%"
      height={H}
      role="img"
      aria-label={`Typical floor section, ${fb.toFixed(2)} m floor to floor.`}
    >
      <rect x={wx} y={ty} width={wall} height={fy - ty} fill="var(--text)" />
      <rect x={wx} y={fy} width="90" height={slab} fill="var(--bg-raised)" stroke="var(--line)" />
      <rect x={wx} y={ty - slab} width="90" height={slab} fill="var(--bg-raised)" stroke="var(--line)" />
      <rect x={wx + wall} y={ty} width="3" height={fy - ty} fill="var(--blue)" opacity=".85" />
      {oh > 1 && <rect x={wx - oh} y={ty - slab - 4} width={oh + wall} height="4" fill="var(--amber)" />}
      {hasFin && <rect x={wx + wall + 3} y={ty + 6} width={finD} height="3" fill="var(--green)" />}
      <line x1={wx - 14} y1={ty} x2={wx - 14} y2={fy} stroke="var(--text-muted)" strokeWidth=".7" />
      <text
        x={wx - 18}
        y={(ty + fy) / 2}
        textAnchor="end"
        fontSize="9"
        fill="var(--text-muted)"
        transform={`rotate(-90 ${wx - 18} ${(ty + fy) / 2})`}
      >
        {fb.toFixed(2)} m floor-to-floor
      </text>
      {oh > 1 && (
        <text x={wx - oh / 2} y={ty - slab - 7} textAnchor="middle" fontSize="8" fill="var(--amber)">
          {S.oh} cm
        </text>
      )}
      {hasFin && (
        <text x={wx + wall + 3 + finD / 2} y={ty + 3} textAnchor="middle" fontSize="8" fill="var(--green)">
          {S.finD} cm
        </text>
      )}
    </svg>
  );
}

/** Design sun, daylight section and hourly sun-path grid. */
export function SunAndSection() {
  const S = useDesign((s) => s.params);
  const SUN = useResult((s) => s.SUN);
  const rev = useResult((s) => s.rev);
  const dayMap = useUi((s) => s.dayMap);
  const timeline = useUi((s) => s.timeline);
  const box = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const [w, setW] = useState(600);
  const [cap, setCap] = useState('');
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    if (cv.current && engine.M && engine.B) setCap(drawSection(cv.current, engine, w, dayMap));
  }, [w, dayMap, rev]);
  const grid = facadeSunGrid(S),
    mx = Math.max(1, ...grid.flat());
  const designMonth = [2, 5, 8, 11][S.mon];
  return (
    <div className="cols-2">
      <Card title="Design sun" small>
        <PillTabs
          small
          label="Design day"
          items={DESIGN_DAYS.map((d, i) => [i, d[0]] as const)}
          value={S.mon}
          onChange={(i) => change({ mon: i, doy: undefined })}
        />
        <div style={{ marginTop: 12 }}>
          <Slider def={HOUR} />
        </div>
        <div className="row" style={{ marginTop: 8 }}>
          <button type="button" className="btn small" onClick={() => useUi.getState().set({ timeline: !timeline })}>
            {timeline ? <Pause size={16} strokeWidth={1.5} /> : <Play size={16} strokeWidth={1.5} />}
            {timeline ? 'Pause timeline' : 'Play sun & glare timeline'}
          </button>
        </div>
        <p className="note">
          {SUN && SUN.al > 0
            ? `Sun altitude ${(SUN.al / R).toFixed(0)}°, azimuth ${(SUN.az / R).toFixed(0)}° (design day).`
            : 'The sun is below the horizon at this hour.'}
        </p>
        <h3 className="subhead">Sun path per hour</h3>
        <div
          className="heatgrid"
          style={{ gridTemplateColumns: `28px repeat(${SUN_HOURS.length}, 1fr)` }}
          role="img"
          aria-label={`Irradiance on the ${ORIENTATIONS[S.az]}-facing facade by month and hour. Peak ${mx.toFixed(0)} W/m².`}
        >
          <span />
          {SUN_HOURS.map((h) => (
            <span key={h} className="note" style={{ margin: 0, textAlign: 'center', fontSize: 10 }}>
              {h % 3 === 0 ? h : ''}
            </span>
          ))}
          {grid.map((row, m) => (
            <div key={m} style={{ display: 'contents' }}>
              <span className="note" style={{ margin: 0, fontSize: 10 }}>
                {MONTHS[m]}
              </span>
              {row.map((v, i) => (
                <span
                  key={i}
                  className={'cell' + (m === designMonth && Math.round(S.hr) === SUN_HOURS[i] ? ' sun' : '')}
                  style={{ background: rampColor(v / mx) }}
                  title={`${MONTHS[m]} ${SUN_HOURS[i]}:00 · ${v.toFixed(0)} W/m²`}
                />
              ))}
            </div>
          ))}
        </div>
        <p className="note">
          {S.epw
            ? 'Average irradiance on the facade from the EPW, per month and hour.'
            : 'Clear-sky irradiance on the facade, mid-month, per hour. Load an .epw for real hourly data. Outlined cell = design sun.'}
        </p>
      </Card>
      <Card
        title="2D section · daylight depth"
        small
        action={
          <PillTabs
            small
            label="Floor-plan map"
            items={[
              ['df', 'Daylight factor'],
              ['ase', 'Direct-sun hours'],
            ]}
            value={dayMap}
            onChange={(v) => useUi.getState().set({ dayMap: v })}
          />
        }
      >
        <div ref={box}>
          <canvas ref={cv} role="img" aria-label={cap} />
        </div>
        <p className="note">{cap}</p>
      </Card>
    </div>
  );
}
