// What-if inputs of the Savings page (display only: they never change the design or its metrics).
import { create } from 'zustand';
import { lsJson, lsSet } from '../lib/storage';
import type { SavingsInputs } from '../features/report/savings';
import { useDesign, useUi } from './stores';

const KEY = 'envgen_savings';
interface WhatIf {
  /** overrides; null = follow the design / app settings */
  tariff: number | null;
  escalation: number;
  life: number | null;
  disc: number | null;
  fx: number;
}
const DEF: WhatIf = { tariff: null, escalation: 0, life: null, disc: null, fx: 16000 };

export const useSavings = create<WhatIf & { set: (p: Partial<WhatIf>) => void; reset: () => void }>(
  (setState, get) => ({
    ...DEF,
    ...lsJson<Partial<WhatIf>>(KEY, {}),
    set: (p) => {
      setState(p);
      const { tariff, escalation, life, disc, fx } = get();
      lsSet(KEY, JSON.stringify({ tariff, escalation, life, disc, fx }));
    },
    reset: () => {
      setState({ ...DEF, fx: get().fx });
      lsSet(KEY, JSON.stringify({ ...DEF, fx: get().fx }));
    },
  }),
);

/** Effective savings inputs: what-if overrides on top of the design and the currency setting. */
export function savingsInputs(): SavingsInputs {
  const S = useDesign.getState().params,
    ui = useUi.getState(),
    w = useSavings.getState();
  const baseTariff = ui.currency === 'IDR' ? ui.idrTariff : S.tar;
  return {
    currency: ui.currency,
    tariff: w.tariff ?? baseTariff,
    escalation: w.escalation,
    life: w.life ?? S.life,
    disc: w.disc ?? S.disc,
    fx: w.fx,
  };
}
