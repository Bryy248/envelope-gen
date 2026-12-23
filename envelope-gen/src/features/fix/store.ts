// "Find a passing option" flow (spec v2 §2): repeat the metric search in the worker, chart it, keep up to 3 options.
import { create } from 'zustand';
import { FIX, type FixMetric, type FixPoint, type FixResult } from '../../core/fixMetric';
import type { DesignParams } from '../../core/types';
import { clamp } from '../../lib/math';
import { lsJson, lsSet } from '../../lib/storage';
import { record } from '../../state/actions';
import { runJob } from '../../state/engine';
import { useDesign, useUi } from '../../state/stores';
import { cancelWorker } from '../../workers/client';

const PREFS = 'envgen_fix';
export const MAX_OPTIONS = 3;

interface FixPrefs {
  maxRounds: number;
  protect: boolean;
  introSeen: boolean;
}
export interface FixOption {
  S: DesignParams;
  res: FixResult;
}
interface FixState extends FixPrefs {
  open: boolean;
  key: FixMetric;
  target: number;
  running: boolean;
  points: FixPoint[];
  options: FixOption[];
  /** index of the option currently applied to the design, -1 = original */
  active: number;
  /** design before the first search, for Restore */
  origin: DesignParams | null;
  set: (p: Partial<FixState>) => void;
}

const prefs = lsJson<FixPrefs>(PREFS, { maxRounds: 10, protect: false, introSeen: false });

export const useFix = create<FixState>((setState) => ({
  maxRounds: clamp(prefs.maxRounds || 10, 1, 30),
  protect: !!prefs.protect,
  introSeen: !!prefs.introSeen,
  open: false,
  key: 'cooling',
  target: FIX.cooling.target,
  running: false,
  points: [],
  options: [],
  active: -1,
  origin: null,
  set: (p) => setState(p),
}));

export function setFixPrefs(p: Partial<FixPrefs>): void {
  useFix.getState().set(p);
  const { maxRounds, protect, introSeen } = useFix.getState();
  lsSet(PREFS, JSON.stringify({ maxRounds, protect, introSeen }));
}

/** Open the dialog for one metric and start the first search. */
export function openFix(key: FixMetric, target: number): void {
  if (useUi.getState().job) {
    useUi.getState().toast('Another job is running. Wait for it or cancel it first.', 'warn');
    return;
  }
  useFix
    .getState()
    .set({ open: true, key, target, points: [], options: [], active: -1, origin: useDesign.getState().params });
  record();
  void searchOption();
}

/** Run one search from the original design; the first run keeps the ML seed, later runs use a fresh one. */
export async function searchOption(): Promise<void> {
  const st = useFix.getState();
  if (st.running || !st.origin || st.options.length >= MAX_OPTIONS) return;
  const first = st.options.length === 0;
  if (!first) useDesign.getState().replace(st.origin);
  st.set({ running: true, points: [] });
  const pts: FixPoint[] = [];
  let raf = 0;
  const out = await runJob(
    'Finding a passing option',
    { kind: 'fix', key: st.key, target: st.target, maxRounds: st.maxRounds, protect: st.protect },
    {
      seed: first ? undefined : Math.floor(Math.random() * 2 ** 31),
      onData: (d) => {
        pts.push(d as FixPoint);
        // batch chart updates to one per frame
        if (!raf) raf = requestAnimationFrame(() => ((raf = 0), useFix.getState().set({ points: pts.slice() })));
      },
    },
  );
  cancelAnimationFrame(raf);
  const now = useFix.getState();
  if (out?.fix) {
    const options = [...now.options, { S: useDesign.getState().params, res: out.fix }];
    now.set({ running: false, points: out.fix.points, options, active: options.length - 1 });
  } else {
    // cancelled or failed: put back the option that was applied before
    if (!first && now.active >= 0) useDesign.getState().replace(now.options[now.active].S);
    now.set({ running: false });
  }
}

export function applyOption(i: number): void {
  const st = useFix.getState();
  const o = st.options[i];
  if (!o || st.running) return;
  useDesign.getState().replace(o.S);
  st.set({ active: i, points: o.res.points });
}

export function restoreOriginal(): void {
  const st = useFix.getState();
  if (!st.origin || st.running) return;
  useDesign.getState().replace(st.origin);
  st.set({ active: -1 });
}

export function closeFix(): void {
  if (useFix.getState().running) cancelWorker();
  useFix.getState().set({ open: false });
}
