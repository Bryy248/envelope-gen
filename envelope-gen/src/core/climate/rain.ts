// #011: wind-driven rain for the heat, wind & rain runoff studio. Pure functions; the studio draws with them, the
// performance model does not use them (golden results unchanged).
//
// Sources (spec #011):
// - terminal fall speed of a raindrop: Atlas, Srivastava & Sekhon (1973), Vt = 9.65 − 10.3·e^(−0.6·D), D in mm;
// - drop size from rain intensity: Best (1950), F(D) = 1 − exp(−(D/a)^2.25), a = 1.30·I^0.232 (I in mm/h), so the
//   median diameter is a·(ln 2)^(1/2.25);
// - driving rain on a wall: ISO 15927-3, 2/9 · v · r^(8/9) · cos(D − θ) (l/m² for v in m/s and r in mm/h);
// - where a facade gets wet: Blocken & Carmeliet (2004), top corners and side edges catch the most rain.
import { clamp, R } from '../../lib/math';
import type { DesignParams } from '../types';

/** Rain intensity presets, mm/h (estimate; BMKG hourly classes: light < 5, moderate 5–10, heavy 10–20, very heavy > 20). */
export const RAIN_PRESETS: readonly (readonly [number, string])[] = [
  [2, 'Light'],
  [7, 'Moderate'],
  [15, 'Heavy'],
  [30, 'Very heavy'],
];
export const RAIN_DEFAULT = 15;

/** Rain intensity of the design, mm/h (the studio preset; Heavy when unset). */
export const rainIntensity = (S: Pick<DesignParams, 'rainI'>): number => S.rainI ?? RAIN_DEFAULT;
export const rainLabel = (i: number): string =>
  RAIN_PRESETS.reduce((a, p) => (Math.abs(p[0] - i) < Math.abs(a[0] - i) ? p : a))[1];

/** Terminal fall speed (m/s) of a drop of diameter `d` mm. */
export const dropSpeed = (d: number): number => Math.max(0, 9.65 - 10.3 * Math.exp(-0.6 * d));

/** Median drop diameter (mm) at a rain intensity (mm/h). */
export const medianDrop = (i: number): number => 1.3 * Math.pow(Math.max(i, 0.1), 0.232) * Math.pow(Math.LN2, 1 / 2.25);

/** Angle of the rain from vertical (radians) for a horizontal wind `u` m/s at intensity `i` mm/h. */
export const rainAngle = (u: number, i: number): number => Math.atan2(Math.abs(u), dropSpeed(medianDrop(i)));

/**
 * Free-field driving rain on the facade, l/m²·h: ISO 15927-3 with the wind `v` (m/s) from bearing `wd` and the facade
 * facing `az` (both degrees). Zero when the wind blows along or away from the facade.
 */
export const drivingRain = (v: number, i: number, wd: number, az: number): number =>
  Math.max(0, (2 / 9) * v * Math.pow(Math.max(i, 0), 8 / 9) * Math.cos((wd - az) * R));

/**
 * Relative wetting of the facade at (u, t): u 0…1 across, t 0…1 up from the base. 1 at the windward top corners,
 * about a quarter at the base centre (Blocken & Carmeliet 2004). `side` −1…1 shifts the wetter edge to the side the
 * wind comes from.
 */
export function wetting(u: number, t: number, side = 0): number {
  const edge = clamp(1 - Math.min(u, 1 - u) * 4, 0, 1),
    lean = 1 + 0.35 * side * (1 - 2 * u),
    top = Math.pow(clamp(t, 0, 1), 1.4);
  return clamp((0.22 + 0.55 * top + 0.23 * edge * (0.4 + 0.6 * top)) * lean, 0, 1);
}

/** Wind side as −1…1: positive when the wind comes from the left of a viewer facing the facade. */
export const windSide = (wd: number, az: number): number => clamp(Math.sin((wd - az) * R), -1, 1);
