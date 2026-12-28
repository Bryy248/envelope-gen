// v5 Compare (roadmap "Integrasi Lintas Fitur"): this massing-aware design against the same type without variation,
// and optionally against a complementary type optimised with the same variation settings.
import { useState } from 'react';
import { Card, Select } from '../../components/ui';
import { FACADE_TYPES, FACADE_TYPE_NAMES, type FacadeType } from '../../core/data/tables';
import type { VxCompareRow } from '../../core/variation/optimize';
import { runJob } from '../../state/engine';
import { useDesign } from '../../state/stores';

/** Types that complement each other (roadmap examples: origami vs egg-crate, BIPV vs origami). */
export const PARTNER: Record<FacadeType, FacadeType> = {
  perf: 'kin',
  kin: 'perf',
  dsf: 'etfe',
  bipv: 'origami',
  origami: 'eggcrate',
  green: 'eggcrate',
  eggcrate: 'origami',
  etfe: 'dsf',
};

const COLS: readonly [string, (r: VxCompareRow) => string, keyof VxCompareRow, 1 | -1][] = [
  ['OTTV, W/m²', (r) => r.ottv.toFixed(1), 'ottv', -1],
  ['sDA, %', (r) => r.sDA.toFixed(0), 'sDA', 1],
  ['ASE, %', (r) => r.ASE.toFixed(0), 'ASE', -1],
  ['Glare DGP, %', (r) => r.dgp.toFixed(0), 'dgp', -1],
  ['PV, kWh/yr', (r) => Math.round(r.pv).toLocaleString('en-US'), 'pv', 1],
  ['Cost, $', (r) => Math.round(r.cost).toLocaleString('en-US'), 'cost', -1],
  ['Payback, yr', (r) => (r.pay > 99 ? '> 99' : r.pay.toFixed(1)), 'pay', -1],
  ['Safety factor', (r) => (r.sf == null ? '—' : r.sf.toFixed(2)), 'sf', 1],
  ['Zone smoothness, %', (r) => (r.smooth == null ? '—' : r.smooth.toFixed(0)), 'smooth', 1],
];

export function VariationCompare() {
  const ftype = useDesign((s) => s.params.ftype);
  const [other, setOther] = useState<FacadeType | 'none'>('none');
  const [rows, setRows] = useState<VxCompareRow[] | null>(null);
  const run = async () => {
    const out = await runJob(
      'Compare variation',
      { kind: 'vxCompare', other: other === 'none' ? null : other },
      { apply: false },
    );
    if (out?.vxCompare) setRows(out.vxCompare);
  };
  return (
    <Card
      title="Variation vs baseline"
      small
      action={
        <button type="button" className="btn small primary" onClick={() => void run()}>
          Compare variation
        </button>
      }
    >
      <p className="note" style={{ marginTop: 0 }}>
        The current design with its zone variation against the same facade type without it. Add a complementary type
        (suggested: {FACADE_TYPE_NAMES[PARTNER[ftype]]}) to see it optimised with the same variation settings.
      </p>
      <Select
        label="Also compare with"
        value={other}
        options={[
          ['none', 'Nothing else'] as const,
          ...FACADE_TYPES.filter((t) => t !== ftype).map((t) => [t, FACADE_TYPE_NAMES[t]] as const),
        ]}
        onChange={setOther}
      />
      {!rows ? (
        <p className="empty">Press Compare variation to see the designs side by side.</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <caption className="sr-only">Variation against the baseline</caption>
            <thead>
              <tr>
                <th scope="col">Metric</th>
                {rows.map((r) => (
                  <th key={r.label} scope="col" className="num">
                    {r.label}
                    <br />
                    <span className="note" style={{ margin: 0 }}>
                      {FACADE_TYPE_NAMES[r.type]}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {COLS.map(([l, f, k, dir]) => {
                const vals = rows.map((r) => r[k] as number | null),
                  ok = vals.filter((v): v is number => v != null),
                  best = ok.length > 1 ? (dir > 0 ? Math.max(...ok) : Math.min(...ok)) : null;
                return (
                  <tr key={l}>
                    <th scope="row">{l}</th>
                    {rows.map((r, i) => (
                      <td key={r.label} className={'num' + (best != null && vals[i] === best ? ' best' : '')}>
                        {f(r)}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
