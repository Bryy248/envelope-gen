// UTCI (Universal Thermal Climate Index), 6th-order polynomial approximation (Bröde et al. 2012).
// Coefficients converted mechanically from pythermalcomfort `_utci_optimized` (MIT License, © 2019 Federico Tartarini).

/** Saturation vapour pressure (hPa) over water at ta (°C). Hardy (1998) as used by the UTCI reference code. */
export function esat(ta: number): number {
  const g = [-2836.5744, -6028.076559, 19.54263612, -0.02737830188, 0.000016261698, 7.0229056e-10, -1.8680009e-13];
  const tk = ta + 273.15;
  let es = 2.7150305 * Math.log(tk);
  for (let i = 0; i < g.length; i++) es += g[i] * Math.pow(tk, i - 2);
  return Math.exp(es) * 0.01;
}

/** UTCI (°C) from air temperature Ta (°C), mean radiant temperature tr (°C), wind at 10 m v (m/s) and rh (%).
 *  Inputs are clamped to the model's valid range (v 0.5–17 m/s, tr − Ta −30…70 K) instead of returning NaN. */
export function utci(Ta: number, tr: number, v: number, rh: number): number {
  v = Math.min(17, Math.max(0.5, v));
  const D = Math.min(70, Math.max(-30, tr - Ta)),
    Pa = (esat(Ta) * (rh / 100)) / 10;
  return (
    Ta +
    0.607562052 +
    -0.0227712343 * Ta +
    8.06470249e-4 * Ta * Ta +
    -1.54271372e-4 * Ta * Ta * Ta +
    -3.24651735e-6 * Ta * Ta * Ta * Ta +
    7.32602852e-8 * Ta * Ta * Ta * Ta * Ta +
    1.35959073e-9 * Ta * Ta * Ta * Ta * Ta * Ta +
    -2.2583652 * v +
    0.0880326035 * Ta * v +
    0.00216844454 * Ta * Ta * v +
    -1.53347087e-5 * Ta * Ta * Ta * v +
    -5.72983704e-7 * Ta * Ta * Ta * Ta * v +
    -2.55090145e-9 * Ta * Ta * Ta * Ta * Ta * v +
    -0.751269505 * v * v +
    -0.00408350271 * Ta * v * v +
    -5.21670675e-5 * Ta * Ta * v * v +
    1.94544667e-6 * Ta * Ta * Ta * v * v +
    1.14099531e-8 * Ta * Ta * Ta * Ta * v * v +
    0.158137256 * v * v * v +
    -6.57263143e-5 * Ta * v * v * v +
    2.22697524e-7 * Ta * Ta * v * v * v +
    -4.16117031e-8 * Ta * Ta * Ta * v * v * v +
    -0.0127762753 * v * v * v * v +
    9.66891875e-6 * Ta * v * v * v * v +
    2.52785852e-9 * Ta * Ta * v * v * v * v +
    4.56306672e-4 * v * v * v * v * v +
    -1.74202546e-7 * Ta * v * v * v * v * v +
    -5.91491269e-6 * v * v * v * v * v * v +
    0.398374029 * D +
    1.83945314e-4 * Ta * D +
    -1.7375451e-4 * Ta * Ta * D +
    -7.60781159e-7 * Ta * Ta * Ta * D +
    3.77830287e-8 * Ta * Ta * Ta * Ta * D +
    5.43079673e-10 * Ta * Ta * Ta * Ta * Ta * D +
    -0.0200518269 * v * D +
    8.92859837e-4 * Ta * v * D +
    3.45433048e-6 * Ta * Ta * v * D +
    -3.77925774e-7 * Ta * Ta * Ta * v * D +
    -1.69699377e-9 * Ta * Ta * Ta * Ta * v * D +
    1.69992415e-4 * v * v * D +
    -4.99204314e-5 * Ta * v * v * D +
    2.47417178e-7 * Ta * Ta * v * v * D +
    1.07596466e-8 * Ta * Ta * Ta * v * v * D +
    8.49242932e-5 * v * v * v * D +
    1.35191328e-6 * Ta * v * v * v * D +
    -6.21531254e-9 * Ta * Ta * v * v * v * D +
    -4.99410301e-6 * v * v * v * v * D +
    -1.89489258e-8 * Ta * v * v * v * v * D +
    8.15300114e-8 * v * v * v * v * v * D +
    7.5504309e-4 * D * D +
    -5.65095215e-5 * Ta * D * D +
    -4.52166564e-7 * Ta * Ta * D * D +
    2.46688878e-8 * Ta * Ta * Ta * D * D +
    2.42674348e-10 * Ta * Ta * Ta * Ta * D * D +
    1.5454725e-4 * v * D * D +
    5.2411097e-6 * Ta * v * D * D +
    -8.75874982e-8 * Ta * Ta * v * D * D +
    -1.50743064e-9 * Ta * Ta * Ta * v * D * D +
    -1.56236307e-5 * v * v * D * D +
    -1.33895614e-7 * Ta * v * v * D * D +
    2.49709824e-9 * Ta * Ta * v * v * D * D +
    6.51711721e-7 * v * v * v * D * D +
    1.94960053e-9 * Ta * v * v * v * D * D +
    -1.00361113e-8 * v * v * v * v * D * D +
    -1.21206673e-5 * D * D * D +
    -2.1820366e-7 * Ta * D * D * D +
    7.51269482e-9 * Ta * Ta * D * D * D +
    9.79063848e-11 * Ta * Ta * Ta * D * D * D +
    1.25006734e-6 * v * D * D * D +
    -1.81584736e-9 * Ta * v * D * D * D +
    -3.52197671e-10 * Ta * Ta * v * D * D * D +
    -3.3651463e-8 * v * v * D * D * D +
    1.35908359e-10 * Ta * v * v * D * D * D +
    4.1703262e-10 * v * v * v * D * D * D +
    -1.30369025e-9 * D * D * D * D +
    4.13908461e-10 * Ta * D * D * D * D +
    9.22652254e-12 * Ta * Ta * D * D * D * D +
    -5.08220384e-9 * v * D * D * D * D +
    -2.24730961e-11 * Ta * v * D * D * D * D +
    1.17139133e-10 * v * v * D * D * D * D +
    6.62154879e-10 * D * D * D * D * D +
    4.0386326e-13 * Ta * D * D * D * D * D +
    1.95087203e-12 * v * D * D * D * D * D +
    -4.73602469e-12 * D * D * D * D * D * D +
    5.12733497 * Pa +
    -0.312788561 * Ta * Pa +
    -0.0196701861 * Ta * Ta * Pa +
    9.9969087e-4 * Ta * Ta * Ta * Pa +
    9.51738512e-6 * Ta * Ta * Ta * Ta * Pa +
    -4.66426341e-7 * Ta * Ta * Ta * Ta * Ta * Pa +
    0.548050612 * v * Pa +
    -0.00330552823 * Ta * v * Pa +
    -0.0016411944 * Ta * Ta * v * Pa +
    -5.16670694e-6 * Ta * Ta * Ta * v * Pa +
    9.52692432e-7 * Ta * Ta * Ta * Ta * v * Pa +
    -0.0429223622 * v * v * Pa +
    0.00500845667 * Ta * v * v * Pa +
    1.00601257e-6 * Ta * Ta * v * v * Pa +
    -1.81748644e-6 * Ta * Ta * Ta * v * v * Pa +
    -1.25813502e-3 * v * v * v * Pa +
    -1.79330391e-4 * Ta * v * v * v * Pa +
    2.34994441e-6 * Ta * Ta * v * v * v * Pa +
    1.29735808e-4 * v * v * v * v * Pa +
    1.2906487e-6 * Ta * v * v * v * v * Pa +
    -2.28558686e-6 * v * v * v * v * v * Pa +
    -0.0369476348 * D * Pa +
    0.00162325322 * Ta * D * Pa +
    -3.1427968e-5 * Ta * Ta * D * Pa +
    2.59835559e-6 * Ta * Ta * Ta * D * Pa +
    -4.77136523e-8 * Ta * Ta * Ta * Ta * D * Pa +
    8.6420339e-3 * v * D * Pa +
    -6.87405181e-4 * Ta * v * D * Pa +
    -9.13863872e-6 * Ta * Ta * v * D * Pa +
    5.15916806e-7 * Ta * Ta * Ta * v * D * Pa +
    -3.59217476e-5 * v * v * D * Pa +
    3.28696511e-5 * Ta * v * v * D * Pa +
    -7.10542454e-7 * Ta * Ta * v * v * D * Pa +
    -1.243823e-5 * v * v * v * D * Pa +
    -7.385844e-9 * Ta * v * v * v * D * Pa +
    2.20609296e-7 * v * v * v * v * D * Pa +
    -7.3246918e-4 * D * D * Pa +
    -1.87381964e-5 * Ta * D * D * Pa +
    4.80925239e-6 * Ta * Ta * D * D * Pa +
    -8.7549204e-8 * Ta * Ta * Ta * D * D * Pa +
    2.7786293e-5 * v * D * D * Pa +
    -5.06004592e-6 * Ta * v * D * D * Pa +
    1.14325367e-7 * Ta * Ta * v * D * D * Pa +
    2.53016723e-6 * v * v * D * D * Pa +
    -1.72857035e-8 * Ta * v * v * D * D * Pa +
    -3.95079398e-8 * v * v * v * D * D * Pa +
    -3.59413173e-7 * D * D * D * Pa +
    7.04388046e-7 * Ta * D * D * D * Pa +
    -1.89309167e-8 * Ta * Ta * D * D * D * Pa +
    -4.79768731e-7 * v * D * D * D * Pa +
    7.96079978e-9 * Ta * v * D * D * D * Pa +
    1.62897058e-9 * v * v * D * D * D * Pa +
    3.94367674e-8 * D * D * D * D * Pa +
    -1.18566247e-9 * Ta * D * D * D * D * Pa +
    3.34678041e-10 * v * D * D * D * D * Pa +
    -1.15606447e-10 * D * D * D * D * D * Pa +
    -2.80626406 * Pa * Pa +
    0.548712484 * Ta * Pa * Pa +
    -0.0039942841 * Ta * Ta * Pa * Pa +
    -9.54009191e-4 * Ta * Ta * Ta * Pa * Pa +
    1.93090978e-5 * Ta * Ta * Ta * Ta * Pa * Pa +
    -0.308806365 * v * Pa * Pa +
    0.0116952364 * Ta * v * Pa * Pa +
    4.95271903e-4 * Ta * Ta * v * Pa * Pa +
    -1.90710882e-5 * Ta * Ta * Ta * v * Pa * Pa +
    0.00210787756 * v * v * Pa * Pa +
    -6.98445738e-4 * Ta * v * v * Pa * Pa +
    2.30109073e-5 * Ta * Ta * v * v * Pa * Pa +
    4.1785659e-4 * v * v * v * Pa * Pa +
    -1.27043871e-5 * Ta * v * v * v * Pa * Pa +
    -3.04620472e-6 * v * v * v * v * Pa * Pa +
    0.0514507424 * D * Pa * Pa +
    -0.00432510997 * Ta * D * Pa * Pa +
    8.99281156e-5 * Ta * Ta * D * Pa * Pa +
    -7.14663943e-7 * Ta * Ta * Ta * D * Pa * Pa +
    -2.66016305e-4 * v * D * Pa * Pa +
    2.63789586e-4 * Ta * v * D * Pa * Pa +
    -7.01199003e-6 * Ta * Ta * v * D * Pa * Pa +
    -1.06823306e-4 * v * v * D * Pa * Pa +
    3.61341136e-6 * Ta * v * v * D * Pa * Pa +
    2.29748967e-7 * v * v * v * D * Pa * Pa +
    3.04788893e-4 * D * D * Pa * Pa +
    -6.42070836e-5 * Ta * D * D * Pa * Pa +
    1.16257971e-6 * Ta * Ta * D * D * Pa * Pa +
    7.68023384e-6 * v * D * D * Pa * Pa +
    -5.47446896e-7 * Ta * v * D * D * Pa * Pa +
    -3.5993791e-8 * v * v * D * D * Pa * Pa +
    -4.36497725e-6 * D * D * D * Pa * Pa +
    1.68737969e-7 * Ta * D * D * D * Pa * Pa +
    2.67489271e-8 * v * D * D * D * Pa * Pa +
    3.23926897e-9 * D * D * D * D * Pa * Pa +
    -0.0353874123 * Pa * Pa * Pa +
    -0.22120119 * Ta * Pa * Pa * Pa +
    0.0155126038 * Ta * Ta * Pa * Pa * Pa +
    -2.63917279e-4 * Ta * Ta * Ta * Pa * Pa * Pa +
    0.0453433455 * v * Pa * Pa * Pa +
    -0.00432943862 * Ta * v * Pa * Pa * Pa +
    1.45389826e-4 * Ta * Ta * v * Pa * Pa * Pa +
    2.1750861e-4 * v * v * Pa * Pa * Pa +
    -6.66724702e-5 * Ta * v * v * Pa * Pa * Pa +
    3.3321714e-5 * v * v * v * Pa * Pa * Pa +
    -0.00226921615 * D * Pa * Pa * Pa +
    3.80261982e-4 * Ta * D * Pa * Pa * Pa +
    -5.45314314e-9 * Ta * Ta * D * Pa * Pa * Pa +
    -7.96355448e-4 * v * D * Pa * Pa * Pa +
    2.53458034e-5 * Ta * v * D * Pa * Pa * Pa +
    -6.31223658e-6 * v * v * D * Pa * Pa * Pa +
    3.02122035e-4 * D * D * Pa * Pa * Pa +
    -4.77403547e-6 * Ta * D * D * Pa * Pa * Pa +
    1.73825715e-6 * v * D * D * Pa * Pa * Pa +
    -4.09087898e-7 * D * D * D * Pa * Pa * Pa +
    0.614155345 * Pa * Pa * Pa * Pa +
    -0.0616755931 * Ta * Pa * Pa * Pa * Pa +
    0.00133374846 * Ta * Ta * Pa * Pa * Pa * Pa +
    0.00355375387 * v * Pa * Pa * Pa * Pa +
    -5.13027851e-4 * Ta * v * Pa * Pa * Pa * Pa +
    1.02449757e-4 * v * v * Pa * Pa * Pa * Pa +
    -0.00148526421 * D * Pa * Pa * Pa * Pa +
    -4.11469183e-5 * Ta * D * Pa * Pa * Pa * Pa +
    -6.80434415e-6 * v * D * Pa * Pa * Pa * Pa +
    -9.77675906e-6 * D * D * Pa * Pa * Pa * Pa +
    0.0882773108 * Pa * Pa * Pa * Pa * Pa +
    -0.00301859306 * Ta * Pa * Pa * Pa * Pa * Pa +
    0.00104452989 * v * Pa * Pa * Pa * Pa * Pa +
    2.47090539e-4 * D * Pa * Pa * Pa * Pa * Pa +
    0.00148348065 * Pa * Pa * Pa * Pa * Pa * Pa
  );
}

/** UTCI heat/cold stress category (upper bounds in °C). */
export const UTCI_BANDS: readonly [number, string][] = [
  [-40, 'Extreme cold stress'],
  [-27, 'Very strong cold stress'],
  [-13, 'Strong cold stress'],
  [0, 'Moderate cold stress'],
  [9, 'Slight cold stress'],
  [26, 'No thermal stress'],
  [32, 'Moderate heat stress'],
  [38, 'Strong heat stress'],
  [46, 'Very strong heat stress'],
  [Infinity, 'Extreme heat stress'],
];
export const utciBand = (u: number): string => UTCI_BANDS.find(([t]) => u < t)![1];
