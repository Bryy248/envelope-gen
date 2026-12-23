// Sun path per hour (design spec: hour × month grid instead of the legacy polar dot plot). Values are the
// irradiance reaching the facade plane: clear-sky sun-path model, or the loaded EPW averaged per month/hour.
import { ALL_CITIES } from '../core/data/cities';
import { R } from '../lib/math';
import { sunPos } from '../core/climate/sun';
import type { DesignParams } from '../core/types';
import { prepCanvas, T } from './theme';

export const SUN_HOURS = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18];
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 12 × 13 grid of W/m² on the facade plane. */
export function facadeSunGrid(S: DesignParams): number[][] {
  const grid: number[][] = [];
  for (let m = 0; m < 12; m++) {
    const row: number[] = [];
    for (const h of SUN_HOURS) {
      if (S.epw) {
        const rows = S.epw.d.filter((r) => r.m === m + 1 && r.h === h + 1);
        let s = 0;
        rows.forEach((r) => {
          if (r.al <= 0) return;
          s += Math.max(0, Math.cos(r.al) * Math.cos(r.az - S.az * R)) * r.dni + 0.5 * r.dhi;
        });
        row.push(rows.length ? s / rows.length : 0);
      } else {
        const s = sunPos(S.lat, 15 + ((m * 30.4) | 0), h + 0.5);
        if (s.al <= 0.02) {
          row.push(0);
          continue;
        }
        const dni = 1000 * Math.pow(0.7, Math.pow(1 / Math.sin(s.al), 0.678)),
          dhi = 0.12 * dni;
        row.push(Math.max(0, Math.cos(s.al) * Math.cos(s.az - S.az * R)) * dni + 0.5 * dhi);
      }
    }
    grid.push(row);
  }
  return grid;
}

/** Interpolate --bg-raised → --amber. */
export function rampColor(t: number): string {
  const a = [0x2b, 0x35, 0x50],
    b = [0xf2, 0xc1, 0x4e],
    c = Math.max(0, Math.min(1, t));
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * c)).join(',')})`;
}

/** World map grid with city dots and the project location. Legacy `drawMap`. */
export function drawMap(cv: HTMLCanvasElement, S: DesignParams, width: number): void {
  const W = width,
    H = Math.round(W / 2),
    g = prepCanvas(cv, W, H);
  g.fillStyle = 'rgba(127,168,255,.08)';
  g.fillRect(0, 0, W, H);
  g.strokeStyle = T.line;
  g.lineWidth = 1;
  for (let lo = -150; lo <= 150; lo += 30) {
    const x = ((lo + 180) / 360) * W;
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, H);
    g.stroke();
  }
  for (let la = -60; la <= 60; la += 30) {
    const y = ((90 - la) / 180) * H;
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(W, y);
    g.stroke();
  }
  g.fillStyle = T.mut;
  ALL_CITIES.forEach((d) => g.fillRect(((d[2] + 180) / 360) * W - 1.5, ((90 - d[1]) / 180) * H - 1.5, 3, 3));
  g.fillStyle = T.red;
  g.beginPath();
  g.arc(((S.lon + 180) / 360) * W, ((90 - S.lat) / 180) * H, 5, 0, 7);
  g.fill();
}
