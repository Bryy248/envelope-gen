// Small elevation thumbnail of any parameter set. Legacy `thumbCanvas` (PCA hover and cluster cards).
import { createCtx } from '../core/context';
import { defaultParams } from '../core/data/defaults';
import { MATERIALS } from '../core/data/tables';
import { build } from '../core/geometry/facade';
import type { DesignParams } from '../core/types';
import { T } from './theme';

const cache = new Map<string, string>();

/** PNG data URL, 120 px wide, cached by params. */
export function thumbUrl(P: Partial<DesignParams>): string {
  const key = JSON.stringify(P);
  const hit = cache.get(key);
  if (hit) return hit;
  const S = { ...defaultParams(), ...P, epw: null, img: null, imgPend: null, hourly: false } as DesignParams;
  const ctx = createCtx(S),
    Bt = build(ctx),
    w = 120,
    h = Math.max(50, Math.round((w * S.h) / S.w)),
    cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d')!,
    k = Math.min(w / S.w, h / S.h),
    col = MATERIALS[S.mat][4];
  g.fillStyle = T.wall;
  g.fillRect(0, 0, w, h);
  g.fillStyle = T.glass;
  g.fillRect(0, h * 0.3, w, h * 0.3);
  g.beginPath();
  if (!Bt.kin) g.rect(0, 0, w, h);
  Bt.sh.forEach((q) => {
    q.forEach((z, i) => (i ? g.lineTo(z[0] * k, z[1] * k) : g.moveTo(z[0] * k, z[1] * k)));
    g.closePath();
  });
  g.fillStyle = col;
  g.fill('evenodd');
  const url = cv.toDataURL();
  if (cache.size > 200) cache.clear();
  cache.set(key, url);
  return url;
}
