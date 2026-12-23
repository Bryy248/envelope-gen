// v3 §6.6 (prompt 2.3): facade outline from an IFC model. Walls, curtain walls and their plates/members are projected
// on the chosen plane and traced with `silhouette` (concave outlines kept). Takes an initialised web-ifc IfcAPI, so the
// same code runs in the browser worker and in Node tests.
import type { IfcAPI } from 'web-ifc';
import { IFCBUILDINGSTOREY, IFCCURTAINWALL, IFCMEMBER, IFCPLATE, IFCWALL, IFCWALLSTANDARDCASE } from 'web-ifc';
import { silhouette, type Silhouette } from './silhouette';

export interface IfcStorey {
  id: number;
  name: string;
  /** metres */
  elevation: number;
}
export type IfcPlane = 'auto' | 'front' | 'side';
export interface IfcOutlineOptions {
  /** storey ids to keep (by height band from their elevation up to the next storey); empty = all */
  storeys: number[];
  plane: IfcPlane;
}
export interface IfcOutline extends Silhouette {
  plane: 'front' | 'side';
  elements: number;
  triangles: number;
}

const TYPES = [IFCWALL, IFCWALLSTANDARDCASE, IFCCURTAINWALL, IFCPLATE, IFCMEMBER];

/** World-space triangles (web-ifc is Y-up) of the facade element types, cached per model. */
export function facadeTriangles(api: IfcAPI, model: number): { pos: Float32Array; elements: number } {
  const out: number[] = [];
  let elements = 0;
  api.StreamAllMeshesWithTypes(model, TYPES, (mesh) => {
    elements++;
    for (let g = 0; g < mesh.geometries.size(); g++) {
      const pg = mesh.geometries.get(g),
        geo = api.GetGeometry(model, pg.geometryExpressID),
        v = api.GetVertexArray(geo.GetVertexData(), geo.GetVertexDataSize()),
        ix = api.GetIndexArray(geo.GetIndexData(), geo.GetIndexDataSize()),
        m = pg.flatTransformation;
      for (let k = 0; k < ix.length; k++) {
        const o = ix[k] * 6,
          x = v[o],
          y = v[o + 1],
          z = v[o + 2];
        // column-major 4 × 4
        out.push(
          m[0] * x + m[4] * y + m[8] * z + m[12],
          m[1] * x + m[5] * y + m[9] * z + m[13],
          m[2] * x + m[6] * y + m[10] * z + m[14],
        );
      }
      geo.delete();
    }
  });
  return { pos: Float32Array.from(out), elements };
}

export function ifcStoreys(api: IfcAPI, model: number): IfcStorey[] {
  const ids = api.GetLineIDsWithType(model, IFCBUILDINGSTOREY),
    out: IfcStorey[] = [];
  for (let i = 0; i < ids.size(); i++) {
    const l = api.GetLine(model, ids.get(i));
    out.push({ id: ids.get(i), name: l.Name?.value || `Storey ${i + 1}`, elevation: Number(l.Elevation?.value ?? 0) });
  }
  return out.sort((a, b) => a.elevation - b.elevation);
}

/** Project the facade triangles on the chosen elevation and trace its outline (y downwards, metres). */
export function outlineOf(pos: Float32Array, elements: number, storeys: IfcStorey[], o: IfcOutlineOptions): IfcOutline {
  // height bands of the chosen storeys
  const bands = o.storeys.length
    ? o.storeys.map((id) => {
        const i = storeys.findIndex((s) => s.id === id);
        return [storeys[i].elevation, i + 1 < storeys.length ? storeys[i + 1].elevation : Infinity] as const;
      })
    : null;
  let x0 = Infinity,
    x1 = -Infinity,
    z0 = Infinity,
    z1 = -Infinity;
  for (let i = 0; i < pos.length; i += 3) {
    x0 = Math.min(x0, pos[i]);
    x1 = Math.max(x1, pos[i]);
    z0 = Math.min(z0, pos[i + 2]);
    z1 = Math.max(z1, pos[i + 2]);
  }
  // auto: the facade is the wider elevation
  const plane: 'front' | 'side' = o.plane === 'auto' ? (x1 - x0 >= z1 - z0 ? 'front' : 'side') : o.plane;
  const tris: number[] = [];
  let n = 0;
  for (let t = 0; t + 8 < pos.length; t += 9) {
    if (bands) {
      const ym = (pos[t + 1] + pos[t + 4] + pos[t + 7]) / 3;
      if (!bands.some(([a, b]) => ym >= a - 0.01 && ym < b - 0.01)) continue;
    }
    for (let k = 0; k < 3; k++) {
      const b = t + 3 * k;
      // front: x right, y up (seen from −z); side: z right, y up (seen from +x)
      tris.push(plane === 'front' ? pos[b] : -pos[b + 2], pos[b + 1]);
    }
    n++;
  }
  return { ...silhouette(tris), plane, elements, triangles: n };
}
