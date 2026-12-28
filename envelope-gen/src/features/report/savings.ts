// Savings: bare glazing vs the designed facade — shared by the Savings page, its report and the full report.
import { ASSUMPTIONS } from '../../core/physics/ottv';
import type { DesignParams, Metrics } from '../../core/types';
import { vxOf } from '../../core/variation/params';

export interface SavingsInputs {
  /** electricity tariff in the display currency per kWh */
  tariff: number;
  currency: 'USD' | 'IDR';
  /** yearly tariff increase (%) */
  escalation: number;
  life: number;
  /** discount rate (%) */
  disc: number;
  /** rupiah per US$, for the capital cost when the display currency is IDR */
  fx: number;
}

export interface SavingsRow {
  key: string;
  label: string;
  unit: string;
  bare: number;
  facade: number;
  /** lower is better for every row */
}

export interface Savings {
  rows: SavingsRow[];
  /** yearly money saved (display currency) */
  yearly: number;
  /** capital cost in the display currency */
  capex: number;
  /** cumulative net position per year, 0…life (display currency): −capex + Σ savings */
  cumulative: number[];
  /** discounted cumulative */
  discounted: number[];
  payback: number | null;
  npv: number;
}

/** Capital costs are modelled in US$; in IDR they are converted at the user's exchange rate (stated in the UI and report). */
export function savingsOf(S: DesignParams, M: Metrics, o: SavingsInputs): Savings {
  const fa = M.fa ?? S.w * S.fd * Math.max(1, Math.round(S.h / 3.2));
  const rows: SavingsRow[] = [
    { key: 'cool', label: 'Cooling electricity', unit: 'kWh/yr', bare: M.ec0, facade: M.ec },
    { key: 'peak', label: 'Peak cooling load', unit: 'kW', bare: M.kW0, facade: M.kW },
    { key: 'light', label: 'Lighting electricity', unit: 'kWh/yr', bare: M.L0, facade: M.L1 },
    { key: 'energy', label: 'Cooling + lighting', unit: 'kWh/yr', bare: M.ec0 + M.L0, facade: M.ec + M.L1 },
    {
      key: 'cost',
      label: 'Energy cost',
      unit: (o.currency === 'IDR' ? 'Rp' : 'US$') + '/yr',
      bare: (M.ec0 + M.L0) * o.tariff,
      facade: (M.ec + M.L1) * o.tariff,
    },
    {
      key: 'co2',
      label: 'CO₂ from electricity',
      unit: 'kg/yr',
      bare: (M.ec0 + M.L0) * ASSUMPTIONS.co2PerKwh,
      facade: (M.ec + M.L1) * ASSUMPTIONS.co2PerKwh,
    },
    {
      key: 'eui',
      label: 'Energy use intensity',
      unit: 'kWh/m²·yr',
      bare: (M.ec0 + M.L0) / fa,
      facade: (M.ec + M.L1) / fa,
    },
    { key: 'ottv', label: 'OTTV', unit: 'W/m²', bare: M.base, facade: M.ottv },
  ];
  // v5: with variation on, running costs of the type (irrigation water, actuators) and PV count in the savings
  const vx = vxOf(S),
    rowv = (re: RegExp) => [...(M.fx?.rows ?? []), ...(M.vxRows ?? [])].find((r) => re.test(r[0]))?.[1] ?? 0,
    water = vx ? rowv(/Irrigation water per year/) : 0,
    act = vx ? rowv(/Actuator energy/) + rowv(/Blower electricity/) : 0,
    pv = vx ? (M.pv ?? 0) : 0,
    money = o.currency === 'IDR' ? o.fx : 1;
  if (vx) {
    if (water > 0) rows.push({ key: 'water', label: 'Irrigation water', unit: 'm³/yr', bare: 0, facade: water });
    if (act > 0)
      rows.push({ key: 'act', label: 'Actuator / blower electricity', unit: 'kWh/yr', bare: 0, facade: act });
    if (pv > 0 || act > 0)
      rows.push({
        key: 'grid',
        label: 'Grid electricity after PV',
        unit: 'kWh/yr',
        bare: M.ec0 + M.L0,
        facade: Math.max(0, M.ec + M.L1 + act - pv),
      });
  }
  const yearly = (M.ec0 + M.L0 - (M.ec + M.L1)) * o.tariff + (pv - act) * o.tariff - water * (vx?.waterP ?? 0) * money,
    capex = M.cost * (o.currency === 'IDR' ? o.fx : 1),
    cumulative = [-capex],
    discounted = [-capex];
  let payback: number | null = null;
  for (let y = 1; y <= o.life; y++) {
    const s = yearly * Math.pow(1 + o.escalation / 100, y - 1);
    cumulative.push(cumulative[y - 1] + s);
    discounted.push(discounted[y - 1] + s / Math.pow(1 + o.disc / 100, y));
    if (payback == null && cumulative[y] >= 0) payback = y - 1 + -cumulative[y - 1] / s;
  }
  return { rows, yearly, capex, cumulative, discounted, payback, npv: discounted[o.life] };
}
