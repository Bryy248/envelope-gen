// Controls, status and legend for the CFD preview in the 3D Wind / Heat layers (spec v2 §4).
import { Pause, Play, RotateCcw } from 'lucide-react';
import { useId } from 'react';
import { Check, PillTabs, Select } from '../../components/ui';
import { RES_2D, RES_3D, type GroundKind } from '../../core/cfd/domain';
import { utciBand } from '../../core/cfd/utci';
import { cssGradient, FIELD_INFO, lutFor, type FlowField } from '../../render/colormap';
import { restartCfd, setCfdPrefs, useCfd } from '../../state/cfd';

function Range({
  label,
  value,
  min,
  max,
  step,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (v: number) => void;
}) {
  const id = useId();
  const txt = (step < 1 ? value.toFixed(1) : String(Math.round(value))) + unit;
  return (
    <div className="field">
      <div className="field-label">
        <label htmlFor={id}>{label}</label>
        <output className="val" htmlFor={id} aria-hidden>
          {txt}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={txt}
        style={{ ['--pct' as string]: ((value - min) / (max - min)) * 100 + '%' }}
        onChange={(e) => onChange(+e.target.value)}
      />
    </div>
  );
}

const WIND_FIELDS: readonly (readonly [FlowField, string])[] = [
  ['speed', 'Wind speed'],
  ['pres', 'Pressure'],
];
const HEAT_FIELDS: readonly (readonly [FlowField, string])[] = [
  ['temp', 'Air temperature'],
  ['utci', 'UTCI'],
];

/** Legend: gradient bar with the current range (passed in from the flow layer). */
export function FlowLegend({ field, cvd, lo, hi }: { field: FlowField; cvd: boolean; lo: number; hi: number }) {
  const F = FIELD_INFO[field],
    span = hi - lo,
    dec = span < 0.5 ? 2 : span < 5 ? 1 : 0;
  return (
    <div className="flow-legend" aria-hidden>
      <span className="flow-unit">{F.unit}</span>
      <div className="flow-bar">
        <i style={{ background: cssGradient(lutFor(field, cvd)) }} />
        <span>
          {[0, 1, 2, 3, 4].map((k) => (
            <b key={k}>{(hi - (span * k) / 4).toFixed(dec)}</b>
          ))}
        </span>
      </div>
    </div>
  );
}

export function CfdPanel({ layer }: { layer: 'wind' | 'heat' }) {
  const s = useCfd();
  const f = layer === 'heat' ? s.field.heat : s.field.wind;
  const fr = s.frame;
  const steady = !!fr?.steady;
  const status = !fr
    ? 'Setting up the solver…'
    : s.paused
      ? `Paused at iteration ${fr.steps.toLocaleString('en-US')}.`
      : steady
        ? `${s.kpi?.capped ? `Stopped at ${fr.steps.toLocaleString('en-US')} iterations; the wake keeps shedding vortices, so values are time averages.` : `Flow has settled after ${fr.steps.toLocaleString('en-US')} iterations.`} Wind and heat figures in Performance now use this result.`
        : `Iteration ${fr.steps.toLocaleString('en-US')} · ${Math.round(fr.sps)} steps/s · change ${fr.residual ? fr.residual.toExponential(1) : '–'} · settling…`;
  const k = s.kpi;
  return (
    <div className="cfd-panel">
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button
          type="button"
          className="btn small"
          onClick={() => s.set({ paused: !s.paused })}
          disabled={steady}
          aria-pressed={s.paused}
        >
          {s.paused ? <Play size={14} strokeWidth={2} aria-hidden /> : <Pause size={14} strokeWidth={2} aria-hidden />}{' '}
          {s.paused ? 'Resume' : 'Pause'}
        </button>
        <button type="button" className="btn small" onClick={restartCfd}>
          <RotateCcw size={14} strokeWidth={2} aria-hidden /> Restart
        </button>
        <PillTabs
          small
          label="Solver"
          items={[
            ['2d', '2D plan (fast)'],
            ['3d', '3D volume'],
          ]}
          value={s.mode}
          onChange={(m) => setCfdPrefs({ mode: m })}
        />
        <PillTabs
          small
          label="Field"
          items={layer === 'heat' ? HEAT_FIELDS : WIND_FIELDS}
          value={f}
          onChange={(v) => s.set({ field: { ...s.field, [layer]: v } })}
        />
      </div>
      <p className="note cfd-status" role="status" aria-live="polite">
        {status}
        {s.restarts > 0 && ' The solution became unstable and was restarted with more damping.'}
      </p>
      <div className="cols-3">
        <Select
          label="Resolution"
          value={s.mode === '3d' ? s.res3 : s.res2}
          options={(s.mode === '3d' ? RES_3D : RES_2D).map(
            (n) =>
              [
                n,
                s.mode === '3d'
                  ? `${n} × ${n} × up to 40`
                  : `${n} × ${n}${n === 128 ? ' (fast)' : n === 256 ? ' (slow)' : ''}`,
              ] as const,
          )}
          onChange={(n) => setCfdPrefs(s.mode === '3d' ? { res3: n } : { res2: n })}
        />
        <Range
          label="Analysis height"
          value={s.zs}
          min={0.5}
          max={10}
          step={0.1}
          unit=" m"
          onChange={(v) => setCfdPrefs({ zs: v })}
        />
        <Select<GroundKind>
          label="Ground surface"
          value={s.ground}
          options={[
            ['asphalt', 'Asphalt'],
            ['concrete', 'Concrete, paving'],
            ['grass', 'Grass, planting'],
          ]}
          onChange={(g) => setCfdPrefs({ ground: g })}
        />
      </div>
      {s.mode === '3d' && (
        <div className="cols-3">
          <Select
            label="Vertical section"
            value={s.section ? s.section.axis : 'off'}
            options={[
              ['off', 'Off'],
              ['x', 'Along the facade'],
              ['y', 'Across the facade'],
            ]}
            onChange={(v) =>
              s.set({ section: v === 'off' ? null : { axis: v as 'x' | 'y', pos: s.section?.pos ?? 0 } })
            }
          />
          {s.section && (
            <Range
              label="Section position"
              value={s.section.pos * 100}
              min={-90}
              max={90}
              step={1}
              unit=" %"
              onChange={(v) => s.set({ section: { ...s.section!, pos: v / 100 } })}
            />
          )}
        </div>
      )}
      <div className="row" style={{ gap: 16, flexWrap: 'wrap' }}>
        <Check label="Moving particles" checked={s.particles} onChange={(v) => setCfdPrefs({ particles: v })} />
        <Check
          label={s.mode === '3d' ? '3D streamlines' : 'Streamlines'}
          checked={s.streams}
          onChange={(v) => setCfdPrefs({ streams: v })}
        />
        <Check label="Arrows" checked={s.arrows} onChange={(v) => setCfdPrefs({ arrows: v })} />
        <Check label="Colour-blind friendly palette" checked={s.cvd} onChange={(v) => setCfdPrefs({ cvd: v })} />
      </div>
      {k && steady && (
        <p className="note">
          {layer === 'wind'
            ? `Pedestrian wind around the building: mean ${k.pedMean.toFixed(1)} m/s, fastest 5 % ${k.pedP95.toFixed(1)} m/s (${(k.pedRatio * 100).toFixed(0)} % of the free stream). Facade pressure difference ${k.faceDp.toFixed(1)} Pa → wind load ${k.load.toFixed(3)} kPa.`
            : `Near-ground air ${k.airMean >= 0 ? '+' : ''}${k.airMean.toFixed(1)} K on average (up to +${k.airMax.toFixed(1)} K). UTCI ${k.utciMean.toFixed(1)} °C on average (${utciBand(k.utciMean).toLowerCase()}), ${(k.hotShare * 100).toFixed(0)} % of the area around the building at strong heat stress or worse.`}
        </p>
      )}
      <p className="note">
        Preview solver: lattice Boltzmann with Smagorinsky turbulence, for reading flow patterns and comparing options,
        not for final design figures. Air temperature comes from sun-heated surfaces (sol-air); long-wave exchange,
        evaporation and thermal mass are simplified. UTCI uses a simplified mean radiant temperature for a standing
        person.
      </p>
    </div>
  );
}
