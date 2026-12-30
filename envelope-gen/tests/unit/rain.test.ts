// #011: wind-driven rain model of the studio's rain mode.
import { describe, expect, it } from 'vitest';
import {
  drivingRain,
  dropSpeed,
  medianDrop,
  rainAngle,
  rainIntensity,
  rainLabel,
  wetting,
  windSide,
} from '../../src/core/climate/rain';
import { lawson } from '../../src/core/cfd/lawson';

describe('raindrops', () => {
  it('fall speed follows Atlas et al. (1973)', () => {
    expect(dropSpeed(2)).toBeCloseTo(9.65 - 10.3 * Math.exp(-1.2), 6);
    expect(dropSpeed(2)).toBeGreaterThan(6.4);
    expect(dropSpeed(2)).toBeLessThan(6.7);
    expect(dropSpeed(0.5)).toBeLessThan(dropSpeed(3));
  });
  it('heavier rain has bigger drops (Best 1950 median)', () => {
    expect(medianDrop(15)).toBeCloseTo(1.3 * 15 ** 0.232 * Math.LN2 ** (1 / 2.25), 9);
    expect(medianDrop(30)).toBeGreaterThan(medianDrop(2));
  });
  it('rain leans more in stronger wind', () => {
    expect(rainAngle(0, 15)).toBe(0);
    expect(rainAngle(8, 15)).toBeGreaterThan(rainAngle(3, 15));
    expect((rainAngle(6.5, 15) * 180) / Math.PI).toBeGreaterThan(40);
  });
});

describe('driving rain on the facade (ISO 15927-3)', () => {
  it('head-on wind drives rain onto the wall, parallel or leeward wind does not', () => {
    expect(drivingRain(5, 15, 270, 270)).toBeCloseTo((2 / 9) * 5 * 15 ** (8 / 9), 9);
    expect(drivingRain(5, 15, 0, 270)).toBeCloseTo(0, 9);
    expect(drivingRain(5, 15, 90, 270)).toBe(0);
  });
  it('the top corners get wetter than the base centre; the windward edge more than the lee edge', () => {
    expect(wetting(0.02, 0.98)).toBeGreaterThan(wetting(0.5, 0.05) * 3);
    const s = windSide(225, 270);
    expect(Math.abs(s)).toBeGreaterThan(0.5);
    const left = wetting(0.05, 0.5, s),
      right = wetting(0.95, 0.5, s);
    expect(left).not.toBeCloseTo(right, 3);
  });
  it('intensity defaults to Heavy 15 mm/h and names its class', () => {
    expect(rainIntensity({})).toBe(15);
    expect(rainLabel(7)).toBe('Moderate');
    expect(rainLabel(30)).toBe('Very heavy');
  });
});

it('Lawson comfort classes by wind speed', () => {
  expect(lawson(2)).toMatch(/sitting/);
  expect(lawson(5)).toBe('standing');
  expect(lawson(12)).toBe('uncomfortable');
});
