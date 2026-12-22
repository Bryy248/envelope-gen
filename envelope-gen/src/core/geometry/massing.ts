// Parametric massing warp for the 3D preview (the flat elevation and exports stay unwarped).
// Legacy `massActive`, `warpPoint`.
import { clamp, R } from '../../lib/math';
import type { DesignParams } from '../types';

export const massActive = (S: DesignParams): boolean =>
  !!(S.bow || S.taper || S.twist || S.shear || S.setback || S.chamfer || S.wave);

export function warpPoint(S: DesignParams, x: number, y: number, z: number): [number, number, number] {
  if (!massActive(S)) return [x, y, z];
  const t = clamp((y + S.h / 2) / S.h, 0, 1);
  let scaleX = 1 + (S.taper / 100) * (t - 0.5);
  if (S.setback > 0) {
    const sf = S.setbackFloor / 100;
    if (t > sf) {
      const tt = (t - sf) / Math.max(0.01, 1 - sf);
      scaleX *= 1 - (S.setback / 100) * tt;
    }
  }
  let xo = x * scaleX + (S.shear / 100) * (t - 0.5) * S.w,
    zo = z;
  if (S.chamfer > 0) {
    const half = Math.max(S.w / 2, 0.01),
      edge = Math.abs(xo) / half,
      ch = S.chamfer / 100;
    if (edge > 1 - ch) {
      const over = (edge - (1 - ch)) / Math.max(ch, 0.001);
      xo *= 1 - over * ch * 0.6;
    }
  }
  if (S.twist) {
    const ang = S.twist * R * (t - 0.5),
      xr = xo * Math.cos(ang) - zo * Math.sin(ang),
      zr = xo * Math.sin(ang) + zo * Math.cos(ang);
    xo = xr;
    zo = zr;
  }
  if (S.bow) {
    const bm = S.bow / 100;
    zo += bm * (1 - Math.pow((2 * x) / Math.max(S.w, 0.01), 2));
  }
  if (S.wave) zo += (S.wave / 100) * Math.sin(t * S.waveFreq * 2 * Math.PI);
  return [xo, y, zo];
}
