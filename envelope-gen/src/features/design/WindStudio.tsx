// v4 §1: wind & heat studio overlays around the full-width 3D view: condition title, solver HUD and the time bar
// (date, hour, Play day). Play day only moves the sun and the shadows; the hour is committed when it stops, so the
// solver restarts once instead of on every step.
import { Pause, Play } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { sunPos } from '../../core/climate/sun';
import { drivingRain, rainAngle, rainLabel } from '../../core/climate/rain';
import { designDoy, doyLabel } from '../../core/climate/windSource';
import { record } from '../../state/actions';
import type { CfdFrame } from '../../state/cfd';
import { engine } from '../../state/engine';
import { siteName } from '../../state/site';
import { useDesign, useUi } from '../../state/stores';
import { cssGradient, FIELD_INFO, type FlowField } from '../../render/colormap';
import type { Viewport3D } from '../../render/viewport3d';

const hhmm = (h: number) =>
  `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;
const SRC: Record<string, string> = { month: 'design month', hour: 'design hour', year: 'year-round' };

export function StudioTitle({
  field,
  zs,
  view = 'plane',
  rain,
}: {
  field: FlowField;
  zs: number;
  view?: 'plane' | 'section' | 'sun';
  /** #011 rain mode: intensity, mm/h */
  rain?: number;
}) {
  const S = useDesign((s) => s.params);
  const src = S.wauto ? SRC[S.wsrc ?? 'year'] : 'manual';
  const dr = rain != null ? drivingRain(S.ws, rain, S.wd, S.az) : 0;
  return (
    <div className="studio-title">
      <b>
        {view === 'sun'
          ? 'Hours of direct sun on the ground'
          : rain != null
            ? `Wind-driven rain, ${rain} mm/h (${rainLabel(rain).toLowerCase()}, est.): ${dr.toFixed(1)} l/m²·h on the facade, rain ${Math.round((rainAngle(S.ws, rain) * 180) / Math.PI)}° from vertical`
            : `${FIELD_INFO[field].label}, ${view === 'section' ? 'vertical section' : `${zs.toFixed(1)} m plane`}`}
      </b>
      <span>
        {siteName()}, {doyLabel(designDoy(S))} {hhmm(S.hr)} · wind {S.ws.toFixed(1)} m/s from {Math.round(S.wd)}° ({src}
        ) · air {S.toD.toFixed(1)} °C
      </span>
    </div>
  );
}

export function StudioHud({ frame, paused, capped }: { frame: CfdFrame | null; paused: boolean; capped: boolean }) {
  return (
    <div className="studio-hud" role="status" aria-live="off">
      {frame ? (
        <>
          <span>
            Iterations <b>{frame.steps.toLocaleString('en-US')}</b>
          </span>
          <span>
            <b>{Math.round(frame.sps)}</b> steps/s
          </span>
          <span>
            Change <b>{frame.residual ? frame.residual.toExponential(1) : '–'}</b>
          </span>
          <b>
            {paused
              ? 'Paused'
              : !frame.steady
                ? 'Settling…'
                : capped
                  ? 'Step limit reached · time-averaged'
                  : 'Flow settled'}
          </b>
        </>
      ) : (
        <span>Starting the solver…</span>
      )}
    </div>
  );
}

export function StudioTimeBar({ v3 }: { v3: Viewport3D | null }) {
  const S = useDesign((s) => s.params);
  const doyId = useId(),
    hrId = useId();
  const [play, setPlay] = useState(false);
  const [hr, setHr] = useState(S.hr);
  useEffect(() => setHr(S.hr), [S.hr]);
  const doy = designDoy(S),
    sun = sunPos(S.lat, doy, hr);
  useEffect(() => {
    if (!play) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setPlay(false);
      useUi.getState().toast('Play day is off because your system prefers reduced motion. Drag the hour instead.');
      return;
    }
    const t = setInterval(() => {
      const s = engine.S;
      s.hr = s.hr >= 19 ? 5 : Math.round((s.hr + 0.25) * 100) / 100;
      engine.SUN = sunPos(s.lat, s.doy ?? doy, s.hr);
      v3?.sunTo(engine);
      setHr(s.hr);
    }, 180);
    return () => {
      clearInterval(t);
      useDesign.getState().set({ hr: engine.S.hr });
    };
  }, [play, v3, doy]);
  return (
    <div className="studio-time" role="group" aria-label="Date and time">
      <button
        type="button"
        className={'btn small' + (play ? ' on' : '')}
        aria-pressed={play}
        onClick={() => setPlay((p) => !p)}
        title="Move the sun through the day; heat updates when you stop"
      >
        {play ? <Pause size={14} strokeWidth={2} aria-hidden /> : <Play size={14} strokeWidth={2} aria-hidden />} Play
        day
      </button>
      <label htmlFor={doyId}>Date</label>
      <input
        id={doyId}
        type="range"
        min={1}
        max={365}
        step={1}
        value={doy}
        disabled={play}
        aria-valuetext={doyLabel(doy)}
        style={{ ['--pct' as string]: ((doy - 1) / 364) * 100 + '%' }}
        onPointerDown={record}
        onChange={(e) => useDesign.getState().set({ doy: +e.target.value }, 'slider', 'doy')}
      />
      <output htmlFor={doyId}>{doyLabel(doy)}</output>
      <label htmlFor={hrId}>Hour</label>
      <input
        id={hrId}
        type="range"
        min={5}
        max={19}
        step={0.25}
        value={hr}
        disabled={play}
        aria-valuetext={hhmm(hr)}
        style={{ ['--pct' as string]: ((hr - 5) / 14) * 100 + '%' }}
        onPointerDown={record}
        onChange={(e) => useDesign.getState().set({ hr: +e.target.value }, 'slider', 'hr')}
      />
      <output htmlFor={hrId}>{hhmm(hr)}</output>
      <span className="studio-sun">
        {sun.al > 0
          ? `Sun ${((sun.al * 180) / Math.PI).toFixed(1)}° above the horizon, azimuth ${Math.round((sun.az * 180) / Math.PI)}°`
          : 'Sun below the horizon'}
      </span>
    </div>
  );
}

/**
 * Sun path diagram, stereographic (north up): the design day bright, the solstices and the equinox faint, hour marks on
 * the design day and the sun at the design hour. Zenith angle z maps to r = tan(z / 2), so the horizon is the rim.
 */
export function SunDiagram({ hours }: { hours: { maxH: number; sunrise: number | null; sunset: number | null } }) {
  const S = useDesign((s) => s.params);
  const doy = designDoy(S),
    R0 = 92,
    C = 110,
    xy = (al: number, az: number): [number, number] => {
      const r = R0 * Math.tan((Math.PI / 2 - al) / 2);
      return [C + r * Math.sin(az), C - r * Math.cos(az)];
    };
  const arc = (d: number) => {
    const pts: string[] = [];
    for (let h = 4; h <= 20; h += 0.25) {
      const p = sunPos(S.lat, d, h);
      if (p.al > 0)
        pts.push(
          xy(p.al, p.az)
            .map((v) => v.toFixed(1))
            .join(','),
        );
    }
    return pts.join(' ');
  };
  const now = sunPos(S.lat, doy, S.hr),
    marks = Array.from({ length: 15 }, (_v, i) => 5 + i)
      .map((h) => ({ h, p: sunPos(S.lat, doy, h) }))
      .filter((m) => m.p.al > 0);
  const deg = (r: number) => (r * 180) / Math.PI;
  return (
    <div className="sun-panel">
      <svg
        viewBox="0 0 220 220"
        role="img"
        aria-label={`Sun path diagram for ${doyLabel(doy)}: the sun is ${deg(now.al).toFixed(0)}° high at azimuth ${Math.round(deg(now.az))}° at ${hhmm(S.hr)}.`}
      >
        <circle cx={C} cy={C} r={R0} className="sd-rim" />
        {[30, 60].map((a) => (
          <circle key={a} cx={C} cy={C} r={R0 * Math.tan(((90 - a) * Math.PI) / 360)} className="sd-ring" />
        ))}
        {(['N', 'E', 'S', 'W'] as const).map((t, i) => {
          const [x, y] = xy(-0.13, (i * Math.PI) / 2);
          return (
            <text key={t} x={x} y={y + 4} textAnchor="middle" className="sd-lbl">
              {t}
            </text>
          );
        })}
        {[172, 80, 355].map((d) => (
          <polyline key={d} points={arc(d)} className="sd-faint" />
        ))}
        <polyline points={arc(doy)} className="sd-day" />
        {marks.map(({ h, p }) => {
          const [x, y] = xy(p.al, p.az);
          return (
            <g key={h}>
              <circle cx={x} cy={y} r={1.6} className="sd-mark" />
              {h % 2 === 0 && (
                <text x={x} y={y - 4} textAnchor="middle" className="sd-hr">
                  {h}
                </text>
              )}
            </g>
          );
        })}
        {now.al > 0 && <circle cx={xy(now.al, now.az)[0]} cy={xy(now.al, now.az)[1]} r={5} className="sd-sun" />}
      </svg>
      <dl className="sd-facts">
        <dt>Date</dt>
        <dd>{doyLabel(doy)}</dd>
        <dt>Altitude / azimuth</dt>
        <dd>{now.al > 0 ? `${deg(now.al).toFixed(1)}° / ${Math.round(deg(now.az))}°` : 'below the horizon'}</dd>
        <dt>Sunrise / sunset (solar time)</dt>
        <dd>
          {hours.sunrise != null && hours.sunset != null ? `${hhmm(hours.sunrise)} / ${hhmm(hours.sunset)}` : '—'}
        </dd>
        <dt>Day length</dt>
        <dd>{hours.maxH.toFixed(1)} h of sun above 1°</dd>
      </dl>
    </div>
  );
}

/** Legend for the sun-hours ground map. */
export function SunHoursLegend({ maxH, lut }: { maxH: number; lut: Uint8Array }) {
  return (
    <div className="flow-legend" aria-hidden>
      <span className="flow-unit">h</span>
      <div className="flow-bar">
        <i style={{ background: cssGradient(lut) }} />
        <span>
          {[0, 1, 2, 3, 4].map((k) => (
            <b key={k}>{((maxH * (4 - k)) / 4).toFixed(1)}</b>
          ))}
        </span>
      </div>
    </div>
  );
}

/** Save what the studio shows (3D render or the plan/section canvas) with the condition title as a PNG. */
export function saveStudioImage(
  source: string | HTMLCanvasElement | null,
  title: string,
  sub: string,
  name: string,
): void {
  if (!source) return;
  const draw = (img: CanvasImageSource, w: number, h: number) => {
    const c = document.createElement('canvas'),
      top = 64;
    c.width = w;
    c.height = h + top;
    const g = c.getContext('2d')!;
    g.fillStyle = '#0e141b';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, top, w, h);
    g.fillStyle = '#fff';
    g.font = '600 20px Inter, system-ui, sans-serif';
    g.fillText(title, 16, 28);
    g.font = '14px Inter, system-ui, sans-serif';
    g.fillStyle = '#c9d3dc';
    g.fillText(sub, 16, 50);
    c.toBlob((b) => {
      if (!b) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(b);
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }, 'image/png');
  };
  if (typeof source === 'string') {
    const im = new Image();
    im.onload = () => draw(im, im.naturalWidth, im.naturalHeight);
    im.src = source;
  } else draw(source, source.width, source.height);
}
