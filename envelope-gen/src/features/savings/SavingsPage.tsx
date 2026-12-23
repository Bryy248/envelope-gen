import { Download } from 'lucide-react';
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
        {currency === 'IDR' && (
          <label className="check">
            PLN tariff (Rp/kWh)
            <input
              className="input"
              style={{ width: 120 }}
              type="number"
              step="0.01"
              min={0}
              value={idr}
              onChange={(e) => Number.isFinite(+e.target.value) && useUi.getState().set({ idrTariff: +e.target.value })}
            />
          </label>
        )}
        <button type="button" className="btn" style={{ marginLeft: 'auto' }} onClick={() => void doExport('csv')}>
          <Download size={18} strokeWidth={1.5} /> Export table (.csv)
        </button>
      </div>
      {currency === 'IDR' && (
        <p className="note" style={{ marginTop: -8, marginBottom: 16 }}>
          Rupiah applies to the energy-cost rows (kWh × PLN tariff). Capital costs, NPV and payback stay in US$ because
          the cost model is in US$ and no exchange rate is assumed. The CSV export keeps the legacy US$ format.
        </p>
      )}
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
