import { Download, FileImage, FileText, RotateCcw } from 'lucide-react';
import { useMemo } from 'react';
import { savingsOf } from '../report/savings';
import { exportReport, savingsCsv } from '../report/export';
import { download } from '../../lib/storage';
import { exportBase } from '../../state/actions';
import { savingsInputs, useSavings } from '../../state/savings';
import { CumulativeChart, PairBars } from './SavingsCharts';
import { Card, PillTabs } from '../../components/ui';
import { capexRows, delta, perfRows } from '../../core/export/tables';
import { ASSUMPTIONS } from '../../core/physics/ottv';
import { doExport } from '../../state/actions';
import { useDesign, useResult, useUi, type Currency } from '../../state/stores';

const f2 = (x: number | string) =>
  typeof x === 'number' ? (Math.abs(x) >= 100 ? Math.round(x).toLocaleString('en-US') : x.toFixed(2)) : x;

/** Savings vs bare glazing, with a USD or IDR (PLN tariff) view of the energy costs. Legacy `sv()`. */
export default function SavingsPage() {
  const M = useResult((s) => s.M)!;
  const S = useDesign((s) => s.params);
  const currency = useUi((s) => s.currency);
  const idr = useUi((s) => s.idrTariff);
  const rows = perfRows(S, M).map((r) => {
    if (currency !== 'IDR') return r;
    // Energy-cost rows: kWh × PLN tariff instead of the fixed US$0.12/kWh.
    if (r[0] === 'Annual cooling cost ($)')
      return ['Annual cooling cost (Rp)', M.ec0 * idr, M.ec * idr, 's'] as typeof r;
    if (r[0] === 'Net energy cost ($)')
      return ['Net energy cost (Rp)', (M.ec0 + M.L0) * idr, (M.ec + M.L1) * idr, 's'] as typeof r;
    return r;
  });
  const cap = capexRows(S, M);
  const w = useSavings();
  const busy = useUi((s) => !!s.job);
  const o = savingsInputs(),
    sv = useMemo(() => savingsOf(S, M, o), [S, M, o.tariff, o.currency, o.escalation, o.life, o.disc, o.fx]); // eslint-disable-line react-hooks/exhaustive-deps
  const cur = currency === 'IDR' ? 'Rp' : 'US$',
    money = (v: number) => `${v < 0 ? '−' : ''}${cur} ${Math.round(Math.abs(v)).toLocaleString('en-US')}`;
  const kwh = sv.rows.find((r) => r.key === 'energy')!,
    co2 = sv.rows.find((r) => r.key === 'co2')!;
  const num = (label: string, value: number, step: number, onChange: (v: number) => void, unit = '') => (
    <label className="whatif">
      {label}
      <span>
        <input
          type="number"
          step={step}
          value={value}
          onChange={(e) => Number.isFinite(+e.target.value) && onChange(+e.target.value)}
        />
        {unit}
      </span>
    </label>
  );
  return (
    <div className="page">
      <h1 className="page-title">Savings</h1>
      <p className="page-sub">
        Baseline = the same facade with bare glazing. Assumes COP {ASSUMPTIONS.COP},{' '}
        {currency === 'IDR' ? `Rp ${idr.toLocaleString('en-US')}` : `US$${ASSUMPTIONS.tariffUsd}`}/kWh,{' '}
        {ASSUMPTIONS.co2PerKwh} kg CO₂/kWh, lighting {ASSUMPTIONS.lightingWm2} W/m² for{' '}
        {ASSUMPTIONS.lightingHours.toLocaleString('en-US')} h. Simplified early-design estimates; validate with
        EnergyPlus or Radiance.
      </p>
      <div className="row" style={{ marginBottom: 16 }}>
        <PillTabs
          label="Currency"
          items={[
            ['USD', 'US$'],
            ['IDR', 'Rupiah (PLN)'],
          ]}
          value={currency}
          onChange={(c: Currency) => useUi.getState().set({ currency: c })}
        />
        <button type="button" className="btn" style={{ marginLeft: 'auto' }} onClick={() => void doExport('csv')}>
          <Download size={18} strokeWidth={1.5} /> Export table (.csv)
        </button>
      </div>
      {currency === 'IDR' && (
        <p className="note" style={{ marginTop: -8, marginBottom: 16 }}>
          In the detailed tables at the bottom, Rupiah applies to the energy-cost rows (kWh × PLN tariff) and capital
          cost, NPV and payback stay in the cost model’s US$, as in the legacy tool. The charts above convert capital
          cost at the exchange rate you set.
        </p>
      )}
      <div className="whatif-row" role="group" aria-label="What-if values for this page">
        {currency === 'IDR'
          ? // the one PLN tariff field: it also drives the detailed tables and the reports
            num('PLN tariff (Rp/kWh)', o.tariff, 1, (v) => {
              useUi.getState().set({ idrTariff: Math.max(0, v) });
              w.set({ tariff: null });
            })
          : num(`Tariff (${cur}/kWh)`, o.tariff, 0.01, (v) => w.set({ tariff: Math.max(0, v) }))}
        {num(
          'Tariff rise per year',
          o.escalation,
          0.5,
          (v) => w.set({ escalation: Math.max(-10, Math.min(20, v)) }),
          '%',
        )}
        {num('Design life', o.life, 1, (v) => w.set({ life: Math.max(1, Math.min(50, Math.round(v))) }), 'yr')}
        {num('Discount rate', o.disc, 0.5, (v) => w.set({ disc: Math.max(0, Math.min(30, v)) }), '%')}
        {currency === 'IDR' && num('Exchange rate (Rp per US$)', o.fx, 100, (v) => w.set({ fx: Math.max(1, v) }))}
        <button type="button" className="btn small" onClick={w.reset}>
          <RotateCcw size={14} strokeWidth={2} aria-hidden /> Design values
        </button>
      </div>
      <p className="note" style={{ marginTop: 0 }}>
        What-if values change this page and the savings report only, never the design or its metrics.
        {currency === 'IDR' &&
          ' Capital cost is converted from US$ at the exchange rate above; set it to today’s rate.'}
      </p>
      <div className="kpi-grid savings-stats">
        <div className="card kpi">
          <span className="kpi-label">Saved per year</span>
          <div className="kpi-value">{money(sv.yearly)}</div>
          <div className="kpi-cap">
            {Math.round(kwh.bare - kwh.facade).toLocaleString('en-US')} kWh,{' '}
            {(((kwh.bare - kwh.facade) / (kwh.bare || 1)) * 100).toFixed(0)} % less than bare glazing
          </div>
        </div>
        <div className="card kpi">
          <span className="kpi-label">Payback</span>
          <div className="kpi-value">
            {sv.payback == null ? '—' : sv.payback.toFixed(1)}
            <small> yr</small>
          </div>
          <div className="kpi-cap">
            {sv.payback == null ? `not within ${o.life} years` : `capital cost ${money(sv.capex)}`}
          </div>
        </div>
        <div className="card kpi">
          <span className="kpi-label">Net present value</span>
          <div className="kpi-value">{money(sv.npv)}</div>
          <div className="kpi-cap">
            {o.life} years at {o.disc} %
          </div>
        </div>
        <div className="card kpi">
          <span className="kpi-label">CO₂ avoided</span>
          <div className="kpi-value">
            {((co2.bare - co2.facade) / 1000).toFixed(1)}
            <small> t/yr</small>
          </div>
          <div className="kpi-cap">{(((co2.bare - co2.facade) / 1000) * o.life).toFixed(0)} t over the design life</div>
        </div>
      </div>
      <div className="grid" style={{ marginBottom: 'var(--gap-grid)' }}>
        <Card
          title="Bare glazing vs this facade"
          small
          action={
            <span className="pair-key" aria-hidden>
              <i className="pair-bar bare" /> Bare glazing <i className="pair-bar facade" /> This facade
            </span>
          }
        >
          <PairBars rows={sv.rows} />
        </Card>
        <Card title="Money over the design life" small>
          <CumulativeChart sv={sv} currency={cur} />
          <details className="cum-table">
            <summary>Data table</summary>
            <table>
              <thead>
                <tr>
                  <th>Year</th>
                  <th className="r">Net position ({cur})</th>
                  <th className="r">Discounted ({cur})</th>
                </tr>
              </thead>
              <tbody>
                {sv.cumulative.map((v, i) => (
                  <tr key={i}>
                    <td>{i}</td>
                    <td className="r num">{Math.round(v).toLocaleString('en-US')}</td>
                    <td className="r num">{Math.round(sv.discounted[i]).toLocaleString('en-US')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </Card>
      </div>
      <div className="row" style={{ gap: 8, margin: '4px 0 16px' }}>
        <button
          type="button"
          className="btn small primary"
          disabled={busy}
          onClick={() => void exportReport('pdf', { groundTruth: false, savingsOnly: true })}
        >
          <FileText size={16} strokeWidth={1.5} aria-hidden /> Savings report (PDF)
        </button>
        <button
          type="button"
          className="btn small"
          disabled={busy}
          onClick={() => void exportReport('png', { groundTruth: false, savingsOnly: true })}
        >
          <FileImage size={16} strokeWidth={1.5} aria-hidden /> Savings report (PNG)
        </button>
        <button
          type="button"
          className="btn small"
          onClick={() => download(exportBase() + '-savings.csv', savingsCsv(), 'text/csv')}
        >
          <Download size={16} strokeWidth={1.5} aria-hidden /> Savings data (.csv)
        </button>
      </div>
      <h2 className="subhead">Detailed tables</h2>
      <div className="cols-2" style={{ alignItems: 'start' }}>
        <Card title="Capital cost" small>
          <table>
            <thead>
              <tr>
                <th>Capex item</th>
                <th className="r">US$</th>
              </tr>
            </thead>
            <tbody>
              {cap.map(([l, v]) => (
                <tr key={l}>
                  <td>{l}</td>
                  <td className="r">{Math.round(v).toLocaleString('en-US')}</td>
                </tr>
              ))}
              <tr className="hl">
                <td>Total</td>
                <td className="r">{Math.round(M.cost).toLocaleString('en-US')}</td>
              </tr>
            </tbody>
          </table>
        </Card>
        <Card title="Performance savings detail" small>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Metric</th>
                  <th className="r">Bare glazing</th>
                  <th className="r">This design</th>
                  <th className="r">Saving / change</th>
                  <th className="r">%</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const d = delta(r);
                  return (
                    <tr key={r[0]}>
                      <td>{r[0]}</td>
                      <td className="r num">{f2(r[1])}</td>
                      <td className="r num">{f2(r[2])}</td>
                      <td className={'r num' + (typeof d[0] === 'number' && d[0] > 0 ? ' best' : '')}>
                        {d[0] === '' ? '' : f2(d[0])}
                      </td>
                      <td className="r num">{d[1] === '' ? '' : d[1].toFixed(1) + '%'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </div>
  );
}
