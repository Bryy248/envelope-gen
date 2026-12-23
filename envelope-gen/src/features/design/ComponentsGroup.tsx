// v2 "Facade components" editor: accessories (fins, louver bands, frame grids) and facade-type zones.
import { Blocks, Eye, EyeOff, Trash2 } from 'lucide-react';
import { useId } from 'react';
import { Group, Select } from '../../components/ui';
import {
  DEFAULT_DEPTH,
  KIND_LABEL,
  newComponent,
  type ComponentKind,
  type FacadeComponent,
  zoneTypeName,
} from '../../core/components';
import { FACADE_TYPE_NAMES, FACADE_TYPES, type FacadeType } from '../../core/data/tables';
import { KIND_COLOR } from '../../core/geometry/components';
import { beginEdit, change, commitEdit } from '../../state/actions';
import { CompOptimize, PhotoComparison } from './CompOptimize';
import { useDesign, useResult } from '../../state/stores';

/** Slider for one component value: live preview while dragging, one undo step per drag (like the design sliders). */
function Num({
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
  const v = Math.min(max, Math.max(min, value)),
    txt = `${+v.toFixed(step < 0.01 ? 3 : 2)}${unit ? ' ' + unit : ''}`;
  return (
    <div className="field comp-slider">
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
        value={v}
        aria-valuetext={txt}
        style={{ ['--pct' as string]: ((v - min) / (max - min || 1)) * 100 + '%' }}
        onPointerDown={beginEdit}
        onKeyDown={beginEdit}
        onChange={(e) => onChange(+e.target.value)}
        onPointerUp={commitEdit}
        onKeyUp={commitEdit}
      />
    </div>
  );
}

const PARAMS: Record<
  Exclude<ComponentKind, 'screen'>,
  [k: string, label: string, min: number, max: number, step: number, unit: string][]
> = {
  fin: [
    ['spacing', 'Spacing', 0.3, 12, 0.05, 'm'],
    ['width', 'Width', 0.02, 3, 0.01, 'm'],
  ],
  louver: [
    ['band0', 'Band from (floor share)', 0, 1, 0.01, ''],
    ['band1', 'Band to (floor share)', 0, 1, 0.01, ''],
    ['pitch', 'Slat pitch', 0.03, 1, 0.01, 'm'],
    ['angle', 'Slat angle', -80, 80, 1, '°'],
  ],
  frame: [
    ['pitchX', 'Mullion pitch', 0.3, 6, 0.05, 'm'],
    ['pitchY', 'Transom pitch', 0.3, 6, 0.05, 'm'],
    ['width', 'Profile width', 0.01, 0.5, 0.01, 'm'],
  ],
};

function Item({ c, i }: { c: FacadeComponent; i: number }) {
  const S = useDesign((s) => s.params);
  const share = useResult((s) => s.M?.composite?.parts.find((p) => p.zone === c.id)?.share);
  const upd = (p: Partial<FacadeComponent>) => {
    const list = [...(S.components ?? [])];
    list[i] = { ...c, ...p };
    change({ components: list });
  };
  // sliders: live update (undo is taken per drag by the slider itself); a value from a photo becomes "edited"
  const live = (p: Partial<FacadeComponent>) => {
    const list = [...(useDesign.getState().params.components ?? [])];
    const cur = list[i] ?? c;
    list[i] = { ...cur, ...p, edited: cur.source === 'image' ? true : cur.edited };
    useDesign.getState().set({ components: list }, 'slider', 'components');
  };
  const reg = (k: keyof FacadeComponent['region'], v: number) =>
    live({ region: { ...(useDesign.getState().params.components?.[i] ?? c).region, [k]: v } });
  const prm = (k: string, v: number | string) => upd({ params: { ...c.params, [k]: v } });
  const prmLive = (k: string, v: number) =>
    live({ params: { ...(useDesign.getState().params.components?.[i] ?? c).params, [k]: v } });
  return (
    <li className={'comp-item' + (c.hidden ? ' off' : '')}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <b>
          {c.kind === 'screen'
            ? `${KIND_LABEL.screen}: ${zoneTypeName(c.type ?? 'perf', FACADE_TYPE_NAMES)}`
            : KIND_LABEL[c.kind]}
          {c.source === 'image' && <span className="chip">{c.edited ? 'enhanced from photo' : 'from photo'}</span>}
        </b>
        <span className="row" style={{ gap: 4 }}>
          <button
            type="button"
            className="btn small icon"
            aria-label={c.hidden ? 'Show component' : 'Hide component'}
            aria-pressed={!!c.hidden}
            onClick={() => upd({ hidden: !c.hidden })}
          >
            {c.hidden ? <EyeOff size={16} strokeWidth={1.5} /> : <Eye size={16} strokeWidth={1.5} />}
          </button>
          <button
            type="button"
            className="btn small icon"
            aria-label="Delete component"
            onClick={() => change({ components: (S.components ?? []).filter((_x, k) => k !== i) })}
          >
            <Trash2 size={16} strokeWidth={1.5} />
          </button>
        </span>
      </div>
      {c.kind === 'screen' && (
        <Select<FacadeType | 'none'>
          label="Facade type"
          value={c.type ?? 'perf'}
          options={[
            ...FACADE_TYPES.map((t) => [t, FACADE_TYPE_NAMES[t]] as const),
            ['none', zoneTypeName('none', FACADE_TYPE_NAMES)] as const,
          ]}
          onChange={(t) => upd({ type: t })}
        />
      )}
      <div className="comp-grid">
        <Num label="Left" value={c.region.x0} min={0} max={S.w} step={0.1} unit="m" onChange={(v) => reg('x0', v)} />
        <Num label="Right" value={c.region.x1} min={0} max={S.w} step={0.1} unit="m" onChange={(v) => reg('x1', v)} />
        <Num label="Top" value={c.region.y0} min={0} max={S.h} step={0.1} unit="m" onChange={(v) => reg('y0', v)} />
        <Num label="Bottom" value={c.region.y1} min={0} max={S.h} step={0.1} unit="m" onChange={(v) => reg('y1', v)} />
        {c.kind !== 'screen' &&
          PARAMS[c.kind].map(([k, l, mn, mx, st, u]) => (
            <Num
              key={k}
              label={l}
              value={typeof c.params[k] === 'number' ? (c.params[k] as number) : mn}
              min={mn}
              max={mx}
              step={st}
              unit={u}
              onChange={(v) => prmLive(k, v)}
            />
          ))}
        {c.kind !== 'screen' && (
          <Num
            label="Depth"
            value={c.depth}
            min={0.05}
            max={3}
            step={0.05}
            unit="m"
            onChange={(v) => live({ depth: v, assumedDepth: false })}
          />
        )}
      </div>
      {c.kind === 'fin' && (
        <Select
          label="Fin profile"
          value={String(c.params.profile ?? 'straight')}
          options={[
            ['straight', 'Straight'],
            ['curved', 'Curved (rounded)'],
          ]}
          onChange={(v) => prm('profile', v)}
        />
      )}
      {c.kind !== 'screen' && (
        <label className="comp-color">
          Colour
          <input type="color" value={c.color ?? KIND_COLOR[c.kind]} onChange={(e) => upd({ color: e.target.value })} />
        </label>
      )}
      {c.kind !== 'screen' && c.assumedDepth && (
        <p className="note comp-assumed">
          Assumed depth: a photo cannot show how far this projects, so it uses the default of{' '}
          {DEFAULT_DEPTH[c.kind] * 100} cm. Edit it if you know the real value.
        </p>
      )}
      {c.kind === 'screen' && share != null && (
        <p className="note">Covers {(share * 100).toFixed(0)} % of the facade. Its physics is blended by area.</p>
      )}
    </li>
  );
}

export function ComponentsGroup() {
  const S = useDesign((s) => s.params);
  const list = S.components ?? [];
  const composite = useResult((s) => s.M?.composite);
  const add = (k: ComponentKind) => {
    change({ components: [...list, newComponent(k, S)] });
  };
  return (
    <Group
      title="Facade components"
      icon={<Blocks size={18} strokeWidth={1.5} aria-hidden />}
      id="g-comp"
      open={list.length > 0 || undefined}
    >
      <p className="note">
        Combine elements and facade types on one facade: fins, louver bands and frame grids add shading and cost; a
        facade-type zone uses another type in part of the facade. Positions are in metres from the top-left corner.
      </p>
      {composite && (
        <p className="note">
          Composite model:{' '}
          {composite.parts
            .map((p) => `${zoneTypeName(p.type, FACADE_TYPE_NAMES)} ${(p.share * 100).toFixed(0)} %`)
            .join(' · ')}
          .
        </p>
      )}
      {list.length > 0 && (
        <ul className="comp-list">
          {list.map((c, i) => (
            <Item key={c.id} c={c} i={i} />
          ))}
        </ul>
      )}
      <PhotoComparison />
      <CompOptimize />
      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        {(['fin', 'louver', 'frame', 'screen'] as ComponentKind[]).map((k) => (
          <button key={k} type="button" className="btn small" onClick={() => add(k)}>
            + {KIND_LABEL[k]}
          </button>
        ))}
      </div>
    </Group>
  );
}
