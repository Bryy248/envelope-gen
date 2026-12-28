import { Card } from '../../components/ui';
import { FACADE_TYPE_NAMES } from '../../core/data/tables';
import { bestIndex, CMP } from '../../core/export/tables';
import { applyCompareRow } from '../../core/optimize';
import { compareAllTypes, record } from '../../state/actions';
import { engine } from '../../state/engine';
import { useDesign, useLibrary, useMl } from '../../state/stores';
import { recomputeNow } from '../../state/engine';
import { VariationCompare } from './VariationCompare';

export default function ComparePage() {
  const vs = useLibrary((s) => s.variants).filter((v) => v.sel);
  const rows = useMl((s) => s.compareAll);
  return (
    <div className="page">
      <h1 className="page-title">Compare</h1>
      <p className="page-sub">
        A/B matrix of up to four variants ticked in the Library, and an auto-designed ranking of all eight facade types
        for the current goal.
      </p>
      <Card title="A/B comparison matrix" small>
        {!vs.length ? (
          <p className="empty">Tick Compare on up to four saved variants in the Library.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th />
                  {vs.map((v) => (
                    <th key={v.n}>{v.name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {CMP.map(([l, f, key, dir]) => {
                  const best = bestIndex(vs, key, dir);
                  return (
                    <tr key={l}>
                      <td>{l}</td>
                      {vs.map((v, i) => (
                        <td key={v.n} className={'num' + (i === best ? ' best' : '')}>
                          {f(v)}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="note">Highlighted cells are the best value in each row.</p>
      </Card>
      <div style={{ height: 16 }} />
      <VariationCompare />
      <div style={{ height: 16 }} />
      <Card
        title="Compare presets · all 8 facade types"
        small
        action={
          <button type="button" className="btn small primary" onClick={() => void compareAllTypes()}>
            Run comparison
          </button>
        }
      >
        {!rows ? (
          <p className="empty">
            Run the comparison: the app tries 16 random designs per type and keeps the best for your goal.
          </p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Type</th>
                  <th className="r">OTTV</th>
                  <th className="r">sDA</th>
                  <th className="r">DGP</th>
                  <th className="r">Cost $</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.T} className={i === 0 ? 'hl' : ''}>
                    <td>{i + 1}</td>
                    <td>{FACADE_TYPE_NAMES[r.T]}</td>
                    <td className="r">{r.m.ottv.toFixed(1)}</td>
                    <td className="r">{r.m.sDA.toFixed(0)}%</td>
                    <td className="r">{(r.m.dgp || 0).toFixed(0)}</td>
                    <td className="r">{Math.round(r.m.cost).toLocaleString('en-US')}</td>
                    <td>
                      <button
                        type="button"
                        className="btn small"
                        onClick={() => {
                          record();
                          engine.S = { ...useDesign.getState().params };
                          applyCompareRow(engine, r);
                          useDesign.getState().replace({ ...engine.S });
                          recomputeNow();
                        }}
                      >
                        Use
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="note">
          Best of 16 random designs per type for the goal you picked. Use applies that type and design.
        </p>
      </Card>
    </div>
  );
}
