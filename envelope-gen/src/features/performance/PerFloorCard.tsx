// v3 §6.5: per-floor results of the hourly model, as a table whose first column carries a bar (one chart, one scale).
import { Card } from '../../components/ui';
import { ORIENTATIONS } from '../../core/data/tables';
import type { FloorResult } from '../../core/physics/hourlyFloors';

const intensity = (f: FloorResult) => f.ec / Math.max(1e-9, f.area);

export function PerFloorCard({ floors }: { floors: FloorResult[] }) {
  const mx = Math.max(...floors.map(intensity), 1e-9),
    top = [...floors].reverse();
  return (
    <Card title="Per-floor detail (hourly model)" small>
      <p className="note" style={{ marginTop: 0 }}>
        Cooling electricity per m² of facade for each floor, top floor first. Floors differ by width (massing),
        direction (twist) and how open the screen is in their band.
      </p>
      <div className="table-wrap">
        <table className="table floor-table">
          <caption className="sr-only">Per-floor cooling, daylight and shading</caption>
          <thead>
            <tr>
              <th scope="col">Floor</th>
              <th scope="col">Cooling, kWh/m²·yr</th>
              <th scope="col" className="num">
                Facade m²
              </th>
              <th scope="col" className="num">
                Faces
              </th>
              <th scope="col" className="num">
                Screen block
              </th>
              <th scope="col" className="num">
                sDA
              </th>
              <th scope="col" className="num">
                ASE
              </th>
            </tr>
          </thead>
          <tbody>
            {top.map((f) => (
              <tr key={f.floor}>
                <th scope="row">{f.floor}</th>
                <td>
                  <span className="floor-bar">
                    <i style={{ width: `${Math.max(1, (intensity(f) / mx) * 100)}%` }} />
                    <span>{intensity(f).toFixed(1)}</span>
                  </span>
                </td>
                <td className="num">{f.area.toFixed(0)}</td>
                <td className="num">{ORIENTATIONS[Math.round(f.az)] ?? `${f.az.toFixed(0)}°`}</td>
                <td className="num">{(f.block * 100).toFixed(0)} %</td>
                <td className="num">{f.sDA.toFixed(0)} %</td>
                <td className="num">{f.ASE.toFixed(0)} %</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
