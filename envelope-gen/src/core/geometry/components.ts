// Triangle meshes of v2 accessory components, shared by the 3D viewport and the OBJ export.
// Facade coordinates: x from the left, y down from the top, z out of the facade (glass line at z = 0).
import { activeComponents, clipRect, finXs, floorsOf, type FacadeComponent } from '../components';
import { clamp, R } from '../../lib/math';
import type { DesignParams } from '../types';

export interface AccessoryMesh {
  id: string;
  kind: FacadeComponent['kind'];
  color: string;
  /** xyz triangle soup */
  pos: Float32Array;
}

export const KIND_COLOR: Record<string, string> = { fin: '#b9a48f', louver: '#8a9096', frame: '#6c7480' };

type P2 = [number, number];

/** Prism: convex cross-section in the (a, z) plane extruded along the other facade axis from t0 to t1. */
function prism(out: number[], sec: P2[], t0: number, t1: number, alongY: boolean): void {
  const v = (a: number, z: number, t: number) => (alongY ? [a, t, z] : [t, a, z]);
  const n = sec.length;
  for (let i = 0; i < n; i++) {
    const p = sec[i],
      q = sec[(i + 1) % n];
    out.push(...v(p[0], p[1], t0), ...v(q[0], q[1], t0), ...v(q[0], q[1], t1));
    out.push(...v(p[0], p[1], t0), ...v(q[0], q[1], t1), ...v(p[0], p[1], t1));
  }
  for (let i = 1; i < n - 1; i++) {
    out.push(...v(sec[0][0], sec[0][1], t0), ...v(sec[i + 1][0], sec[i + 1][1], t0), ...v(sec[i][0], sec[i][1], t0));
    out.push(...v(sec[0][0], sec[0][1], t1), ...v(sec[i][0], sec[i][1], t1), ...v(sec[i + 1][0], sec[i + 1][1], t1));
  }
}
const rect = (a0: number, a1: number, z0: number, z1: number): P2[] => [
  [a0, z0],
  [a1, z0],
  [a1, z1],
  [a0, z1],
];
const num = (c: FacadeComponent, k: string, d: number) =>
  typeof c.params[k] === 'number' ? (c.params[k] as number) : d;

export function accessoryMeshes(S: DesignParams): AccessoryMesh[] {
  const out: AccessoryMesh[] = [];
  const nf = floorsOf(S),
    fh = S.h / nf;
  for (const c of activeComponents(S)) {
    if (c.kind === 'screen') continue;
    const r = clipRect(c.region, S),
      d = Math.max(0.01, c.depth),
      p: number[] = [];
    if (r.x1 - r.x0 < 1e-3 || r.y1 - r.y0 < 1e-3) continue;
    if (c.kind === 'fin') {
      const sp = Math.max(0.2, num(c, 'spacing', 3)),
        w = clamp(num(c, 'width', 0.3), 0.02, sp),
        curved = c.params.profile === 'curved';
      for (const x of finXs(c, S)) {
        // curved: half-ellipse section (width × depth), straight: rectangle
        const sec: P2[] = curved
          ? Array.from({ length: 13 }, (_v, i) => {
              const t = (i / 12) * Math.PI;
              return [x + (w / 2) * Math.cos(t), d * Math.sin(t)] as P2;
            })
          : rect(x - w / 2, x + w / 2, 0, d);
        prism(p, sec, r.y0, r.y1, true);
      }
    } else if (c.kind === 'louver') {
      const b0 = clamp(num(c, 'band0', 0.55), 0, 1),
        b1 = clamp(num(c, 'band1', 0.75), b0, 1),
        pitch = Math.max(0.03, num(c, 'pitch', 0.1)),
        ang = clamp(num(c, 'angle', 0), -80, 80) * R,
        th = 0.015;
      for (let f = 0; f < nf; f++) {
        const ya = f * fh + b0 * fh,
          yb = f * fh + b1 * fh;
        for (let y = ya + pitch / 2; y < yb; y += pitch) {
          if (y < r.y0 || y > r.y1) continue;
          // slat section in (y, z), tilted by the angle about the facade's horizontal axis
          const ca = Math.cos(ang),
            sa = Math.sin(ang),
            pt = (u: number, s: number): P2 => [y + u * sa + s * ca, u * ca - s * sa];
          prism(p, [pt(0, -th / 2), pt(d, -th / 2), pt(d, th / 2), pt(0, th / 2)], r.x0, r.x1, false);
        }
      }
    } else if (c.kind === 'frame') {
      const px = Math.max(0.3, num(c, 'pitchX', 1.5)),
        py = Math.max(0.3, num(c, 'pitchY', 1.6)),
        w = clamp(num(c, 'width', 0.08), 0.01, 0.5);
      for (let x = r.x0; x <= r.x1 + 1e-6; x += px) prism(p, rect(x - w / 2, x + w / 2, 0, d), r.y0, r.y1, true);
      for (let y = r.y0; y <= r.y1 + 1e-6; y += py) prism(p, rect(y - w / 2, y + w / 2, 0, d), r.x0, r.x1, false);
    }
    if (p.length) out.push({ id: c.id, kind: c.kind, color: c.color ?? KIND_COLOR[c.kind], pos: new Float32Array(p) });
  }
  return out;
}
