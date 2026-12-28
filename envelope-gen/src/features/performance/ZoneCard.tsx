// v5 per-zone results (spec v5, roadmap "Integrasi Lintas Fitur"): sun exposure, the zone's own parameters, design
// wind suction and the safety factor, top zone first. The exposure column carries the bar (one chart, one scale).
import { Card, Status } from '../../components/ui';
import { ORIENTATIONS } from '../../core/data/tables';
import type { FxRow } from '../../core/types';
import type { FirmSummary, ZoneResult } from '../../core/variation/typology';

const LABEL: Record<string, [string, string]> = {
  open: ['Open area', '%'],
  dsfW: ['Cavity', 'cm'],
  bvCov: ['PV coverage', '%'],
  orDepth: ['Depth', 'cm'],
  orFolds: ['Folds', ''],
  grCan: ['Canopy', '%'],
  egDepth: ['Cell depth', 'cm'],
  etFrit: ['Fritting', '%'],
};

export function ZoneCard({ zones, firm, rows }: { zones: ZoneResult[]; firm: FirmSummary; rows?: FxRow[] }) {
  const keys = Object.keys(zones[0]?.params ?? {}),
    top = [...zones].reverse(),
    pv = zones.some((z) => z.pv > 0),
    mx = Math.max(...zones.map((z) => z.expo), 1e-9);
  return (
    <Card
      title="Per-zone results (variation)"
      small
      action={
        <Status level={firm.sf >= firm.target ? 'g' : firm.sf >= 1 ? 'o' : 'r'} text={`SF ${firm.sf.toFixed(2)}`} />
      }
    >
      <p className="note" style={{ marginTop: 0 }}>
        Zones are bands of floors, top first. Sun exposure is the annual direct sun the zone receives relative to an
        unshaded flat facade of the same orientation, after neighbours and the massing&apos;s own shading. Safety
        factors use the structural design wind ({firm.what} governs in zone {firm.zone + 1}); estimates, not a
        structural check.
      </p>
      <div className="table-wrap">
        <table className="table floor-table">
          <caption className="sr-only">Per-zone exposure, parameters, wind suction and safety factor</caption>
          <thead>
            <tr>
              <th scope="col">Zone</th>
              <th scope="col">Sun exposure</th>
              <th scope="col" className="num">
                Faces
              </th>
              {keys.map((k) => (
                <th key={k} scope="col" className="num">
                  {LABEL[k]?.[0] ?? k}
                </th>
              ))}
              <th scope="col" className="num">
                Shading
              </th>
              {pv && (
                <th scope="col" className="num">
                  PV, kWh/m²·yr
                </th>
              )}
              <th scope="col" className="num">
                Suction
              </th>
              <th scope="col" className="num">
                Safety factor
              </th>
            </tr>
          </thead>
          <tbody>
            {top.map((z) => (
              <tr key={z.k}>
                <th scope="row">
                  {z.k + 1}{' '}
                  <span className="note" style={{ margin: 0 }}>
                    {z.y0.toFixed(0)}–{z.y1.toFixed(0)} m
                  </span>
                </th>
                <td>
                  <span
                    className="floor-bar"
                    title={`neighbours block ${(z.ctxShade * 100).toFixed(0)} %, massing ${(z.selfShade * 100).toFixed(0)} %`}
                  >
                    <i style={{ width: `${Math.max(1, (z.expo / mx) * 100)}%` }} />
                    <span>{(z.expo * 100).toFixed(0)} %</span>
                  </span>
                </td>
                <td className="num">{ORIENTATIONS[Math.round(z.az)] ?? `${z.az.toFixed(0)}°`}</td>
                {keys.map((k) => (
                  <td key={k} className="num">
                    {z.params[k].toFixed(k === 'orFolds' ? 0 : 0)} {LABEL[k]?.[1] ?? ''}
                  </td>
                ))}
                <td className="num">{z.shade.toFixed(0)} %</td>
                {pv && <td className="num">{z.pv.toFixed(0)}</td>}
                <td className="num">{z.p.toFixed(2)} kPa</td>
                <td className="num" title={z.sfWhat}>
                  {z.sf >= 9.9 ? '> 9.9' : z.sf.toFixed(2)}{' '}
                  {z.sf < firm.target && <Status level={z.sf >= 1 ? 'o' : 'r'} text={z.sf >= 1 ? 'Low' : 'Fail'} />}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows && rows.length > 0 && (
        <dl className="notes-dl" style={{ marginTop: 12 }}>
          {rows.map(([l, v, u]) => (
            <div key={l}>
              <dt>{l}</dt>
              <dd>
                {Math.abs(v) >= 100 ? Math.round(v).toLocaleString('en-US') : v.toFixed(Math.abs(v) < 10 ? 2 : 1)} {u}
              </dd>
            </div>
          ))}
        </dl>
      )}
      <p className="note">
        Zone-to-zone smoothness {((1 - firm.rough) * 100).toFixed(0)} % (100 % = no hard steps between neighbouring
        zones). Target safety factor {firm.target.toFixed(1)}.
      </p>
    </Card>
  );
}
