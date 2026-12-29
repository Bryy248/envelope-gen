// Spec #007: the render checklist (preset, environment mood, effects), remembered per browser in `envgen_render`.
// The #006 checkbox `envgen_pbr = '1'` migrates to Balanced.
import { create } from 'zustand';
import { lsGet, lsSet } from '../lib/storage';
import {
  EFFECTS,
  MOODS,
  presetFx,
  RENDER_OFF,
  type EnvMood,
  type RenderEffect,
  type RenderOpts,
  type RenderPreset,
} from '../render/photoreal';

const KEY = 'envgen_render';

function load(): RenderOpts {
  try {
    const raw = lsGet(KEY);
    if (raw) {
      const v = JSON.parse(raw) as Partial<RenderOpts>;
      const fx = { ...RENDER_OFF.fx };
      for (const [k] of EFFECTS) if (typeof v.fx?.[k] === 'boolean') fx[k] = v.fx[k];
      const env = MOODS.some(([m]) => m === v.env) ? (v.env as EnvMood) : 'sky';
      return { env, fx };
    }
  } catch {
    /* malformed: fall back below */
  }
  return lsGet('envgen_pbr') === '1' ? { env: 'sky', fx: presetFx('balanced') } : RENDER_OFF;
}

interface RenderState extends RenderOpts {
  setPreset: (p: RenderPreset) => void;
  toggle: (k: RenderEffect, on: boolean) => void;
  setEnv: (m: EnvMood) => void;
}

export const useRender = create<RenderState>((set, get) => {
  const save = () => lsSet(KEY, JSON.stringify({ env: get().env, fx: get().fx }));
  return {
    ...load(),
    setPreset: (p) => {
      set({ fx: presetFx(p) });
      save();
    },
    toggle: (k, on) => {
      set({ fx: { ...get().fx, [k]: on } });
      save();
    },
    setEnv: (m) => {
      set({ env: m });
      save();
    },
  };
});
