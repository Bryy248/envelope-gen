// v2 shape-based precedent: run the rebuild in the worker and keep its report (and the user's label corrections).
import { create } from 'zustand';
import type { PixelLabel, PrecedentResult } from '../core/image/precedent';
import { enterStudio, loadImageFile, record } from './actions';
import { runJob } from './engine';
import { useDesign, useUi } from './stores';

interface PrecedentState {
  report: PrecedentResult | null;
  /** cluster label corrections for the next rebuild */
  labels: Record<number, PixelLabel>;
  floorH: number;
  set: (p: Partial<PrecedentState>) => void;
}

export const usePrecedent = create<PrecedentState>((setState) => ({
  report: null,
  labels: {},
  floorH: 3.2,
  set: (p) => setState(p),
}));

/** Rebuild the facade from the loaded photo (pending or applied). */
export async function rebuildFromPhoto(): Promise<boolean> {
  const S = useDesign.getState().params;
  if (!S.imgPend && !S.img) {
    useUi.getState().note('img', 'Load a photo first.');
    return false;
  }
  record();
  const st = usePrecedent.getState();
  const out = await runJob('Rebuilding from the photo', { kind: 'precedent', labels: st.labels, floorH: st.floorH });
  if (!out?.precedent) return false;
  usePrecedent.getState().set({ report: out.precedent });
  if (out.message) useUi.getState().note('img', out.message);
  return true;
}

/** Precedent path from the landing page: open the studio and rebuild the facade from the chosen photo. */
export async function startFromPrecedent(file: File): Promise<void> {
  enterStudio('precedent');
  if (!(await loadImageFile(file))) {
    useUi.getState().toast(useUi.getState().notes.img || 'Could not load that image.', 'warn');
    return;
  }
  await rebuildFromPhoto();
}
