// Thermal comfort (Fanger PMV/PPD, ISO 7730) and urban heat island (v4). Legacy `fanger`, `comfortOf`, `uhiOf`.
import { R } from '../../lib/math';
import type { Build, ComfortResult, DesignParams, Metrics, UhiResult } from '../types';

const sq = Math.sqrt;

export function fanger(
  ta: number,
  tr: number,
  v: number,
  rh: number,
  clo: number,
  met: number,
): { pmv: number; ppd: number } {
  const pa = rh * 10 * Math.exp(16.6536 - 4030.183 / (ta + 235)),
    icl = 0.155 * clo,
    m = met * 58.15,
    fcl = icl <= 0.078 ? 1 + 1.29 * icl : 1.05 + 0.645 * icl,
    hcf = 12.1 * sq(v),
    taa = ta + 273,
    tra = tr + 273,
    tcla = taa + (35.5 - ta) / (3.5 * icl + 0.1),
    p1 = icl * fcl,
    p2 = p1 * 3.96,
    p3 = p1 * 100,
    p4 = p1 * taa,
    p5 = 308.7 - 0.028 * m + p2 * Math.pow(tra / 100, 4);
  let xn = tcla / 100,
    xf = tcla / 50,
    n = 0,
    hc = hcf;
  while (Math.abs(xn - xf) > 1.5e-4 && n < 150) {
    xf = (xf + xn) / 2;
    hc = Math.max(hcf, 2.38 * Math.pow(Math.abs(100 * xf - taa), 0.25));
    xn = (p5 + p4 * hc - p2 * Math.pow(xf, 4)) / (100 + p3 * hc);
    n++;
  }
  const tcl = 100 * xn - 273,
    hl =
      3.05e-3 * (5733 - 6.99 * m - pa) +
      (m > 58.15 ? 0.42 * (m - 58.15) : 0) +
      1.7e-5 * m * (5867 - pa) +
      0.0014 * m * (34 - ta) +
      3.96 * fcl * (Math.pow(xn, 4) - Math.pow(tra / 100, 4)) +
      fcl * hc * (tcl - ta),
    pmv = (0.303 * Math.exp(-0.036 * m) + 0.028) * (m - hl);
  return { pmv, ppd: 100 - 95 * Math.exp(-0.03353 * Math.pow(pmv, 4) - 0.2179 * pmv * pmv) };
}

export function comfortOf(S: DesignParams, r: Metrics, bare: boolean): ComfortResult {
  const Ta = S.tset,
    To = S.toD,
    U = r.gU || 5.8,
    shg = r.gS || 0.557,
    bl = bare ? 0 : r.block,
    Uu = bare ? 5.8 : U,
    sh = bare ? 0.557 : shg,
    wh = (S.wwr / 100) * 3.2,
    Aw = S.w * wh,
    x = 1.5,
    Tg = Ta + (Uu * (To - Ta) + 0.35 * r.sf * (1 - bl) * sh) / 8.3,
    Fw = (0.5 * Aw) / (Aw + Math.PI * 4 * x * x),
    Tr = Ta + Fw * (Tg - Ta),
    Top = (Ta + Tr) / 2;
  return { top: Top, tg: Tg, mrt: Tr, ...fanger(Ta, Tr, 0.15, S.rh, S.clo, S.met) };
}

export function uhiOf(S: DesignParams, r: Metrics, Bq: Build | null): UhiResult {
  const oa = Bq && Bq.oavg != null ? Bq.oavg : 0.4,
    wwr = S.wwr / 100,
    T = S.ftype,
    cov = S.bvCov / 100;
  let rho = (S.alb / 100) * (1 - oa) + 0.3 * oa * (1 - wwr) + 0.08 * wwr * oa,
    tilt = 0;
  if (T === 'bipv') {
    rho = rho * (1 - cov) + 0.1 * cov;
    tilt = S.bvTilt;
  } else if (T === 'green') rho = 0.15;
  else if (T === 'etfe') rho = 0.2;
  else if (T === 'eggcrate' && S.egCh > 0) tilt = S.egCh;
  const street = 0.5 * (1 - Math.sin(tilt * R)),
    q = r.sf * rho * 0.35 * street,
    dTs = (q * 0.75) / 20,
    dTa = 0.4 * dTs,
    et = T === 'green' && r.fx ? r.fx.rows[0][1] * 0.5 : 0;
  return { rho, q, dTs, dTa, net: dTa + et };
}
