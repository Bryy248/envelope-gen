// 2D daylight section + 16×12 floor-plan sensor map. Legacy `drawSec` (+ v4 floor-plan wrapper).
import { clamp, R } from '../lib/math';
import type { Ctx } from '../core/context';
import { MATERIALS } from '../core/data/tables';
import { heatCol } from '../core/physics/wind';
import { prepCanvas, T } from './theme';

/** Draws the section and returns the explanatory caption. */
export function drawSection(cv: HTMLCanvasElement, ctx: Ctx, width: number, mapMode: 'df' | 'ase'): string {
  const S = ctx.S,
    M = ctx.M!,
    B = ctx.B!,
    SUN = ctx.SUN;
  const H0 = 290,
    hasGrid = !!M.day2d,
    H = hasGrid ? H0 + 215 : H0,
    W = width,
    g = prepCanvas(cv, W, H);
  const L = 60,
    Rr = 16,
    k = (W - L - Rr) / S.fd,
    ky = Math.min(k, 40),
    y0 = 14,
    y1 = y0 + 3.2 * ky,
    Y = (m: number) => y1 - m * ky;
  g.fillStyle = T.wall;
  g.fillRect(L - 4, y0, 4, 3.2 * ky);
  g.fillStyle = T.blue;
  g.globalAlpha = 0.5;
  g.fillRect(L - 4, Y(M.head), 4, M.wh * ky);
  g.globalAlpha = 1;
  const sd = S.depth / 100;
  g.fillStyle = MATERIALS[S.mat][4];
  g.globalAlpha = 0.25 + 0.7 * (1 - B.oavg);
  g.fillRect(L - 8 - sd * k, y0, Math.max(3, sd * k), 3.2 * ky);
  g.globalAlpha = 1;
  g.strokeStyle = T.ink;
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(L, y0);
  g.lineTo(L + S.fd * k, y0);
  g.moveTo(L, y1);
  g.lineTo(L + S.fd * k, y1);
  g.stroke();
  const cs = Math.cos(SUN.al) * Math.cos(SUN.az - S.az * R);
  let sn = 'The sun is below the horizon.';
  if (SUN.al > 0 && cs > 0) {
    const ph = Math.atan(Math.tan(SUN.al) / Math.cos(SUN.az - S.az * R)),
      tn = Math.tan(ph),
      dh = M.head / tn,
      ds = M.sill / tn,
      xe = Math.min;
    g.fillStyle = 'rgba(242,193,78,' + (0.12 + 0.4 * (1 - M.block)) + ')';
    g.beginPath();
    g.moveTo(L, Y(M.head));
    g.lineTo(L + xe(dh, S.fd) * k, Y(M.head - xe(dh, S.fd) * tn));
    g.lineTo(L + xe(ds, S.fd) * k, Y(M.sill - xe(ds, S.fd) * tn));
    g.lineTo(L, Y(M.sill));
    g.fill();
    g.strokeStyle = T.amber;
    g.beginPath();
    g.moveTo(L - 40, Y(M.head) - 40 * tn);
    g.lineTo(L, Y(M.head));
    g.stroke();
    sn = `Profile angle ${(ph / R).toFixed(0)}°. Direct sun reaches ${Math.min(dh, 99).toFixed(1)} m deep${dh > S.fd ? ', past the back wall (glare risk)' : ''}. The screen transmits about ${((1 - M.block) * 100).toFixed(0)}%.`;
  } else if (SUN.al > 0) sn = 'The sun is behind the facade plane at this hour, so no direct sun enters.';
  const gy = y1 + 22,
    gh = Math.max(60, H0 - gy - 24);
  g.strokeStyle = T.line;
  g.lineWidth = 1;
  g.strokeRect(L, gy, S.fd * k, gh);
  const mx = Math.max(8, M.df(0) * 1.1),
    yy = (v: number) => gy + gh - clamp(v / mx, 0, 1) * gh;
  // lit area (thin fill), threshold (dashed muted), curve (blue)
  g.fillStyle = 'rgba(127,168,255,.12)';
  g.beginPath();
  g.moveTo(L, gy + gh);
  for (let n = 0; n <= 60; n++) {
    const x = (n / 60) * S.fd;
    g.lineTo(L + x * k, yy(M.df(x)));
  }
  g.lineTo(L + S.fd * k, gy + gh);
  g.closePath();
  g.fill();
  g.setLineDash([4, 3]);
  g.strokeStyle = T.mut;
  g.beginPath();
  g.moveTo(L, yy(M.dft));
  g.lineTo(L + S.fd * k, yy(M.dft));
  g.stroke();
  g.setLineDash([]);
  g.strokeStyle = T.blue;
  g.lineWidth = 2;
  g.beginPath();
  for (let n = 0; n <= 60; n++) {
    const x = (n / 60) * S.fd;
    if (n) g.lineTo(L + x * k, yy(M.df(x)));
    else g.moveTo(L + x * k, yy(M.df(x)));
  }
  g.stroke();
  for (let n = 0; n < 60; n++) {
    const x = ((n + 0.5) / 60) * S.fd;
    g.fillStyle =
      M.df(x) >= M.dft ? 'rgba(111,214,168,.75)' : M.df(x) >= 0.8 ? 'rgba(242,193,78,.7)' : 'rgba(224,69,47,.7)';
    g.fillRect(L + (n / 60) * S.fd * k, y1 + 3, (S.fd * k) / 60 + 0.5, 9);
  }
  g.fillStyle = T.mut;
  g.fillText('Exterior', 4, y0 + 14);
  g.fillText('DF %', 4, gy + 10);
  g.fillText(M.dft.toFixed(1) + '% threshold', L + 4, yy(M.dft) - 4);
  g.fillText('0 m', L, H0 - 6);
  g.fillText(S.fd + ' m depth', L + S.fd * k - 52, H0 - 6);
  let cap = `sDA ${M.sDA.toFixed(0)}% of the floor meets DF ≥ ${M.dft.toFixed(1)}% (green strip). Amber and red mark under-lit zones deep in the plan. ${sn}`;
  if (hasGrid) {
    const d = M.day2d!,
      top = H0 + 26,
      cw = (W - L - 16) / d.nx,
      ch = Math.min(14.5, (H - top - 34) / d.ny),
      ase = mapMode === 'ase';
    g.fillStyle = T.ink;
    g.fillText(
      ase ? 'Floor plan · hours of direct sun ≥ 1000 lux (ASE sensors)' : 'Floor plan · daylight factor (sDA sensors)',
      L,
      top - 10,
    );
    for (let j = 0; j < d.ny; j++)
      for (let i = 0; i < d.nx; i++) {
        const v = ase ? d.ase[j * d.nx + i] : d.df[j * d.nx + i],
          ok = ase ? v >= 250 : v >= d.dft;
        g.fillStyle = ase
          ? heatCol(clamp(v / 500, 0, 1))
          : `hsl(${220 - 170 * clamp(v / (3 * d.dft), 0, 1)},72%,${35 + 28 * clamp(v / (3 * d.dft), 0, 1)}%)`;
        g.fillRect(L + i * cw, top + j * ch, cw - 1, ch - 1);
        if (ok) {
          g.strokeStyle = ase ? '#c4251f' : '#fff';
          g.lineWidth = 1.2;
          g.strokeRect(L + i * cw + 0.5, top + j * ch + 0.5, cw - 2, ch - 2);
        }
      }
    g.fillStyle = T.mut;
    g.fillText('window', 4, top + 9);
    g.fillText('far wall', 4, top + d.ny * ch);
    g.fillText(
      ase
        ? `ASE ${M.ASE.toFixed(0)} % of area (outlined ≥ 250 h)`
        : `sDA ${M.sDA.toFixed(0)} % (outlined cells meet DF ≥ ${d.dft.toFixed(1)} %)`,
      L,
      top + d.ny * ch + 14,
    );
    cap += ' Floor-plan map: 16×12 sensors with inter-reflection (ceiling 0.8, walls 0.5, floor 0.2).';
  }
  return cap;
}
