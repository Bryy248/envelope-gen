import { Card } from '../../components/ui';
import { nearest } from '../../core/climate/irradiance';
import { setCity } from '../../state/actions';
import { useDesign, useResult } from '../../state/stores';

/** This design and orientation at each of the 28 cities. Legacy `rank`. */
export default function CitiesPage() {
  const ranks = useResult((s) => s.ranks);
  const S = useDesign((s) => s.params);
  const cur = nearest(S).i;
  const mx = ranks ? Math.max(ranks[0]?.r || 1, 1) : 1;
  return (
    <div className="page">
      <h1 className="page-title">Cities</h1>
      <p className="page-sub">
        Location vs. energy reduction for this design and orientation. Built-in climatology: approximate annual GHI per city. Annual vertical irradiation comes
        from a clear-sky sun-path model scaled to that GHI. Click a city to move the project there.
      </p>
      <Card title="OTTV reduction vs bare glazing" small>
        {!ranks ? (
          <p className="note">Computing the 28 cities…</p>
        ) : (
          <div className="bars-h" role="list">
            {ranks.map((x) => (
              <button
                key={x.i}
                type="button"
                role="listitem"
                className={'b' + (x.i === cur ? ' cur' : '')}
                title={`${Math.round(x.k).toLocaleString('en-US')} kWh/yr saved`}
                aria-label={`${x.n}: ${x.r.toFixed(1)} % reduction, ${Math.round(x.k).toLocaleString('en-US')} kWh per year saved${x.i === cur ? ' (current)' : ''}`}
                onClick={() => setCity(x.i)}
              >
                <span>{x.n}</span>
                <i style={{ width: Math.max(2, (x.r / mx) * 100) + '%' }} />
                <span className="v">{x.r.toFixed(1)}%</span>
              </button>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
