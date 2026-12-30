// v5 "Variation & Optimize" group: zones that follow the massing, smoothing, type-specific variation sliders, the
// optimiser weights and the governing safety factor. Values live in the optional `params.vx`.
import { SlidersHorizontal } from 'lucide-react';
import { useId } from 'react';
import { Check, Group, NestedGroups, revealGroup, Select, Status } from '../../components/ui';
import { FACADE_TYPE_NAMES, MOTIFS, MOTIF_KEYS } from '../../core/data/tables';
import { mlParams, TYML } from '../../core/ml/doe';
import { SCORE_ONLY } from '../../core/variation/look';
import { VX_DEFAULTS, VX_SHARED, VX_TYPE, type VxDef, type VxParams } from '../../core/variation/params';
import { MOD } from '../../core/variation/typology';
import type { DesignParams } from '../../core/types';
import { beginEdit, change, commitEdit, record } from '../../state/actions';
import { runJob } from '../../state/engine';
import { useDesign, useResult, useUi } from '../../state/stores';

const fmt = (v: number, step: number) => (step < 1 ? +v.toFixed(String(step).split('.')[1]?.length ?? 2) : v);

/** Current value of a variation parameter (default when unset). */
const useVx = <K extends keyof VxParams>(k: K): VxParams[K] =>
  useDesign((s) => (s.params.vx?.[k] ?? VX_DEFAULTS[k]) as VxParams[K]);

export const setVx = (patch: Partial<VxParams>, source: 'slider' | 'commit' = 'commit', key?: string): void => {
  const S = useDesign.getState().params;
  useDesign.getState().set({ vx: { ...(S.vx ?? {}), ...patch } } as Partial<DesignParams>, source, key);
};

export function VxSlider({ def }: { def: VxDef }) {
  const v = useVx(def.k) as number;
  const id = useId();
  const pct = ((v - def.min) / (def.max - def.min)) * 100;
  // #009: sliders that only weigh or price the result say so, so an unchanged drawing is not a surprise
  const note = SCORE_ONLY.has(def.k)
    ? [def.note, 'Changes the score only. Run Optimize this type to change the facade.'].filter(Boolean).join(' ')
    : def.note;
  return (
    <div className="field">
      <div className="field-label">
        <label htmlFor={id}>{def.label}</label>
        <output className="val" htmlFor={id} aria-hidden>
          {fmt(v, def.step)}
          {def.unit}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={def.min}
        max={def.max}
        step={def.step}
        value={v}
        aria-valuetext={fmt(v, def.step) + def.unit}
        aria-describedby={note ? id + '-n' : undefined}
        style={{ ['--pct' as string]: pct + '%' }}
        onPointerDown={beginEdit}
        onKeyDown={beginEdit}
        onChange={(e) => setVx({ [def.k]: +e.target.value }, 'slider', 'vx.' + def.k)}
        onPointerUp={commitEdit}
        onKeyUp={commitEdit}
      />
      {note && (
        <p className="note" id={id + '-n'} style={{ margin: '2px 0 0' }}>
          {note}
        </p>
      )}
    </div>
  );
}

const LABEL: Record<string, string> = {
  dsfW: 'cavity width',
  bvCov: 'PV coverage',
  orDepth: 'pyramid depth',
  orFolds: 'folds per module',
  grCan: 'canopy density',
  egDepth: 'cell depth',
  etFrit: 'fritting density',
};

function TypeExtras() {
  const ftype = useDesign((s) => s.params.ftype);
  const motifB = useVx('pfMotifB');
  const orient = useVx('pfOrient');
  const safe = useVx('pfSafe');
  const look = useVx('bvLook');
  if (ftype === 'perf')
    return (
      <>
        <Select
          label="Motif B (blended with the main motif)"
          value={motifB}
          options={MOTIF_KEYS.map((k) => [k, MOTIFS[k][0]] as const)}
          onChange={(v) => {
            record();
            setVx({ pfMotifB: v });
          }}
        />
        <Check
          label="Gradient follows orientation and sun exposure"
          checked={orient}
          onChange={(v) => {
            record();
            setVx({ pfOrient: v });
          }}
        />
        <Check
          label="Keep the target safety factor in every zone (smaller openings where the wind is strong)"
          checked={safe}
          onChange={(v) => {
            record();
            setVx({ pfSafe: v });
          }}
        />
      </>
    );
  if (ftype === 'bipv')
    return (
      <Select
        label="Module look"
        value={look}
        options={[
          ['std', 'Standard (blue cells, silver frame)'],
          ['black', 'All-black (runs warmer, −2 % yield)'],
          ['bicolor', 'Bicolour cells matched to the facade'],
        ]}
        onChange={(v) => {
          record();
          setVx({ bvLook: v });
        }}
      />
    );
  return null;
}

/** The full group (Facade system section, or its own group in the other layouts). */
export function VariationOptimizeGroup() {
  const ftype = useDesign((s) => s.params.ftype);
  return (
    <Group
      title={`Variation & Optimize: ${FACADE_TYPE_NAMES[ftype]}`}
      icon={<SlidersHorizontal size={18} strokeWidth={1.5} aria-hidden />}
      id="g-vx"
    >
      <VxControls />
    </Group>
  );
}

/** Quick setup: the variation of the type just picked, with the sliders that matter most. */
export function QuickVariation() {
  const ftype = useDesign((s) => s.params.ftype);
  return (
    <NestedGroups.Provider value={true}>
      <Group title={`Variation & Optimize: ${FACADE_TYPE_NAMES[ftype]}`} id="g-vx-quick" open>
        <VxControls compact />
      </Group>
    </NestedGroups.Provider>
  );
}

function VxControls({ compact = false }: { compact?: boolean }) {
  const S = useDesign((s) => s.params);
  const firm = useResult((s) => s.M?.firm);
  const ac = useResult((s) => s.M?.acoustic);
  const use = useVx('use');
  const note = useUi((s) => s.notes.vx);
  const defs = VX_TYPE[S.ftype];
  const design = defs.filter((d) => !d.weight),
    weights = defs.filter((d) => d.weight),
    mods = (MOD as Record<string, { key: string }[]>)[S.ftype]?.map((m) => LABEL[m.key] ?? m.key) ?? [];
  const what =
    S.ftype === 'perf'
      ? 'the open area'
      : S.ftype === 'kin'
        ? 'the blade angle'
        : mods.length
          ? mods.join(' and ')
          : 'the main parameter';
  const mixed = (S.components ?? []).filter((c) => c.id.startsWith('mix-')).length;
  const autoMix = async () => {
    record();
    const out = await runJob('Mixed facade by zone', { kind: 'mixed' });
    if (out?.message) useUi.getState().note('vx', out.message);
  };
  const optimize = async () => {
    record();
    const before = useDesign.getState().params;
    const out = await runJob('Optimize ' + FACADE_TYPE_NAMES[S.ftype], { kind: 'vxOptimize' });
    if (out?.message) useUi.getState().note('vx', out.message);
    // #009: say which settings moved, so the change on the facade can be traced
    if (out) {
      const ch = changedSettings(before, useDesign.getState().params);
      useUi
        .getState()
        .toast(
          ch.length
            ? `${FACADE_TYPE_NAMES[S.ftype]} optimised: ${ch.slice(0, 4).join(', ')}${ch.length > 4 ? ` and ${ch.length - 4} more` : ''}. Undo reverts it.`
            : `${FACADE_TYPE_NAMES[S.ftype]} is already at its best settings, so nothing changed.`,
          ch.length ? 'info' : 'warn',
        );
    }
  };
  // the full group exists in the manual and import layouts (restricted start paths show Quick setup only)
  const path = useUi((s) => s.path);
  const hasFull = !path || path === 'manual' || path === 'import';
  const shared = compact ? VX_SHARED.filter((d) => d.k === 'mass' || d.k === 'smooth') : VX_SHARED;
  return (
    <>
      <p className="note" style={{ marginTop: 0 }}>
        {compact
          ? `Each band of floors can take its own ${what}, set by the sun it gets. Massing response turns this on.`
          : `The facade is split into zones (bands of floors). Each zone can take its own ${what}, following how much sun it gets after self-shading by the massing and neighbours. Smoothing blends neighbouring zones so the pattern flows instead of stepping.`}
      </p>
      {!S.vx && (
        <p className="note">
          Variation is off for this design: results are exactly as before. Move any slider to turn it on.
        </p>
      )}
      {!compact && (
        <Select
          label="Building use (indoor noise target, library tag)"
          value={use}
          options={[
            ['office', 'Office'],
            ['residential', 'Residential'],
            ['school', 'School'],
            ['retail', 'Retail'],
            ['hospital', 'Hospital'],
          ]}
          onChange={(v) => {
            record();
            setVx({ use: v });
          }}
        />
      )}
      {shared.map((d) => (
        <VxSlider key={d.k} def={d} />
      ))}
      <span className="group-label">{FACADE_TYPE_NAMES[S.ftype]}</span>
      <TypeExtras />
      {design.map((d) => (
        <VxSlider key={d.k} def={d} />
      ))}
      {!compact && weights.length > 0 && (
        <>
          <span className="group-label">Weights in Optimize this type</span>
          <p className="note" style={{ margin: 0 }}>
            Added on top of the goal chosen in Quick setup (What matters most?), which stays the main objective.
          </p>
          {weights.map((d) => (
            <VxSlider key={d.k} def={d} />
          ))}
        </>
      )}
      {firm && (
        <p className="row" style={{ gap: 6, margin: '8px 0' }} title={firm.what}>
          Safety factor {firm.sf.toFixed(2)} × in zone {firm.zone + 1}{' '}
          <Status
            level={firm.sf >= firm.target ? 'g' : firm.sf >= 1 ? 'o' : 'r'}
            text={firm.sf >= firm.target ? 'OK' : firm.sf >= 1 ? 'LOW' : 'FAIL'}
          />
          <span className="note" style={{ margin: 0 }}>
            {firm.what} (estimate)
          </span>
        </p>
      )}
      {!compact && ac && (
        <p className="row" style={{ gap: 6, margin: '8px 0' }}>
          Indoor noise {ac.inside.toFixed(0)} dB(A) (outdoor {ac.out} − Rw {ac.rw.toFixed(0)})
          <Status level={ac.inside <= ac.target ? 'g' : 'r'} text={ac.inside <= ac.target ? 'OK' : `> ${ac.target}`} />
        </p>
      )}
      <div className="row">
        <button type="button" className="btn small primary" onClick={() => void optimize()}>
          Optimize this type
        </button>
        <button
          type="button"
          className="btn small"
          title="Try every facade type on each zone and keep the best mix as facade-type zones"
          onClick={() => void autoMix()}
        >
          Mixed facade by zone
        </button>
        {mixed > 0 && (
          <button
            type="button"
            className="btn small"
            onClick={() => {
              const keep = (S.components ?? []).filter((c) => !c.id.startsWith('mix-'));
              change({ components: keep.length ? keep : undefined });
            }}
          >
            Remove mixed zones ({mixed})
          </button>
        )}
        {!compact && S.vx && (
          <button type="button" className="btn small" onClick={() => change({ vx: undefined })}>
            Turn variation off
          </button>
        )}
        {compact && hasFull && (
          <button
            type="button"
            className="btn small"
            title="Zones, structural wind, noise check and optimiser weights"
            onClick={() => revealGroup('g-vx')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          >
            All variation settings
          </button>
        )}
      </div>
      {note && <p className="note">{note}</p>}
    </>
  );
}

const fmtV = (v: number) => (Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(2).replace(/\.?0+$/, ''));
/** "Label a → b" for every numeric design or variation setting that differs (#009). */
export function changedSettings(a: DesignParams, b: DesignParams): string[] {
  const out: string[] = [];
  const defs = new Map([...VX_SHARED, ...Object.values(VX_TYPE).flat()].map((d) => [d.k as string, d.label])),
    names = new Map(
      [
        ...mlParams({ ftype: 'perf' } as DesignParams),
        ...mlParams({ ftype: 'kin' } as DesignParams),
        ...Object.values(TYML).flat(),
      ].map(([k, , , l]) => [k as string, l || k]),
    );
  (Object.keys(b) as (keyof DesignParams)[]).forEach((k) => {
    const x = a[k],
      y = b[k];
    if (typeof x === 'number' && typeof y === 'number' && Math.abs(x - y) > 1e-9)
      out.push(`${names.get(k) ?? k} ${fmtV(x)} → ${fmtV(y)}`);
  });
  const va = (a.vx ?? {}) as Record<string, unknown>,
    vb = (b.vx ?? {}) as Record<string, unknown>;
  Object.keys(vb).forEach((k) => {
    const x = (va[k] ?? VX_DEFAULTS[k as keyof VxParams]) as unknown,
      y = vb[k];
    if (typeof x === 'number' && typeof y === 'number' && Math.abs(x - y) > 1e-9)
      out.push(`${defs.get(k) ?? k} ${fmtV(x)} → ${fmtV(y)}`);
  });
  return out;
}
