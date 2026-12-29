// Spec #007: the Render button of the 3D view. A popover (top layer, light dismiss) with the quality preset, the
// environment mood and the effect checklist. Anchored under the button where CSS anchor positioning exists.
import { useId } from 'react';
import { Check, PillTabs, Select } from '../../components/ui';
import { EFFECTS, MOODS, presetOf, type RenderPreset } from '../../render/photoreal';
import { useRender } from '../../state/render';

const PRESETS: readonly (readonly [RenderPreset, string])[] = [
  ['off', 'Off'],
  ['fast', 'Fast'],
  ['balanced', 'Balanced'],
  ['high', 'High'],
];

export function RenderMenu({ applies }: { applies: boolean }) {
  const id = useId(),
    panel = id + 'render';
  const { fx, env, setPreset, toggle, setEnv } = useRender();
  const preset = presetOf(fx),
    n = EFFECTS.filter(([k]) => fx[k]).length,
    name = preset === 'custom' ? 'Custom' : PRESETS.find(([p]) => p === preset)![1];
  return (
    <>
      <button
        type="button"
        className="btn small render-trigger"
        {...({ popovertarget: panel } as object)}
        title="Lighting, materials and post-processing of the 3D view"
      >
        Render: {name}
      </button>
      <div id={panel} className="render-panel" {...({ popover: 'auto' } as object)} aria-label="Render settings">
        <span className="group-label">Quality</span>
        <PillTabs
          small
          label="Quality preset"
          items={PRESETS}
          value={preset === 'custom' ? ('' as RenderPreset) : preset}
          onChange={setPreset}
        />
        <Select label="Environment" value={env} options={MOODS} onChange={setEnv} />
        <div className="render-list">
          {EFFECTS.map(([k, label]) => (
            <Check key={k} label={label} checked={fx[k]} onChange={(v) => toggle(k, v)} />
          ))}
        </div>
        <p className="note" style={{ margin: 0 }}>
          {name}: {n} of {EFFECTS.length} effects.{' '}
          {applies
            ? fx.ao || fx.reflect
              ? 'Occlusion and reflection render once the camera stops.'
              : ''
            : 'Effects apply to the plain 3D view only; analysis layers keep their data colours.'}
        </p>
      </div>
    </>
  );
}
