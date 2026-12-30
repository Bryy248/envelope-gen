// 2D elevation canvas. Legacy `draw2d` + `drawKin` + `fx2d` (v2) + `FX2DK` (v5) + sub-frame (v3) + selection,
// dimensions and module grid (analysis-layer script), composed in the legacy order.
import { drawComponents } from './elevationComponents';
import { clamp, R } from '../lib/math';
import type { Ctx } from '../core/context';
import { FACADE_TYPE_NAMES, MATERIAL_INFO, MATERIALS, TYPOLOGY_NAMES, type NewTypology } from '../core/data/tables';
import { materialTile } from './textures';
import { hash, inPoly, poly } from '../core/geometry/basics';
import { framePolys, fxPolys, type FxPoly } from '../core/geometry/typology';
import { isFX, nFl } from '../core/physics/typology';
import type { Cell, Pt } from '../core/types';
import {
  bvModuleRgb,
  bvRowShare,
  bvThinOpacity,
  etfeFrit,
  fireStopLines,
  greenCanMax,
  greenLeafDry,
  greenLeafKeep,
  origamiFolds,
  origamiPv,
  origamiShift,
  slatCover,
} from '../core/variation/look';
import type { OverlayMode } from '../state/view';
import {
  cellCol,
  eoNow,
  fieldCanvas,
  layerField,
  matCol,
  typologyColor,
  typologyValue,
  type LayerField,
  type LayerScale,
} from './colors';
import { T } from './theme';

export interface ElevationView {
  k: number;
  ox: number;
  oy: number;
  W: number;
  H: number;
}

export interface ElevationOptions {
  width: number;
  kind: OverlayMode;
  selection: Set<string>;
  selRect: { x0: number; y0: number; x1: number; y1: number } | null;
  /** #008: colour range of the analysis layers (default: the fixed target scale) */
  scale?: LayerScale;
}

function drawKin(g: CanvasRenderingContext2D, ctx: Ctx, k: number, kind: OverlayMode, fld: LayerField | null): void {
  const S = ctx.S,
    B = ctx.B!,
    mo = S.kshape === 'motif';
  B.cells.forEach((q) => {
    if (q.out) return;
    const hv = Math.max(2.5 / k, q.hv!),
      wv = q.wv!,
      rw = wv * k,
      rh = hv * k,
      rad = ((Math.min(rw, rh) / 2) * S.kround) / 100;
    g.save();
    g.translate(q.x * k, q.y * k);
    g.transform(1, 0, -Math.tan(S.kskew * R), 1, 0, 0);
    g.beginPath();
    if (mo) {
      q.poly!.forEach((z, i) => (i ? g.lineTo(z[0] * rw, z[1] * rh) : g.moveTo(z[0] * rw, z[1] * rh)));
      g.closePath();
      g.lineJoin = 'round';
    } else if (g.roundRect) g.roundRect(-rw / 2, -rh / 2, rw, rh, rad);
    else g.rect(-rw / 2, -rh / 2, rw, rh);
    if (S.kaper > 0 && q.holeN) {
      q.holeN.forEach((z, i) => (i ? g.lineTo(z[0] * rw, z[1] * rh) : g.moveTo(z[0] * rw, z[1] * rh)));
      g.closePath();
    }
    g.fillStyle = kind === 'plain' ? matCol(ctx, q) : (fld?.css(q.x, q.y) ?? cellCol(ctx, q, kind));
    g.fill('evenodd');
    g.strokeStyle = 'rgba(20,30,50,.4)';
    g.lineWidth = 0.8;
    g.stroke();
    g.restore();
  });
}

const pathOf = (g: CanvasRenderingContext2D, k: number, v: Pt[], close?: boolean) => {
  g.beginPath();
  v.forEach((q, i) => (i ? g.lineTo(q[0] * k, q[1] * k) : g.moveTo(q[0] * k, q[1] * k)));
  if (close) g.closePath();
};

/** Plain typology overlay. Legacy `fx2d`. */
function typologyPlain(g: CanvasRenderingContext2D, ctx: Ctx, k: number): void {
  const S = ctx.S,
    SUN = ctx.SUN,
    Tt = S.ftype as NewTypology,
    pl = fxPolys(ctx, Tt);
  if (Tt === 'dsf') {
    pl.forEach((o) => {
      pathOf(g, k, o.p, true);
      if (o.k === 'skin') {
        g.fillStyle = 'rgba(130,200,235,.14)';
        g.fill();
        g.strokeStyle = 'rgba(60,120,170,.5)';
        g.lineWidth = 0.8;
        g.stroke();
      } else {
        g.fillStyle = `rgba(46,157,122,${0.25 + 0.65 * (o.a || 0)})`;
        g.fill();
      }
    });
    const bl = S.dsfBlind / 100;
    // #009 fire-stop plates in the cavity
    g.fillStyle = 'rgba(70,60,55,.85)';
    fireStopLines(S).forEach((f) => g.fillRect(0, ((f * S.h) / nFl(S)) * k - 2, S.w * k, 4));
    if (bl > 0) {
      g.strokeStyle = `rgba(90,100,120,${0.12 + 0.4 * bl})`;
      // #009 slat angle: closed slats cover more of the view
      g.lineWidth = 0.4 + 2.2 * slatCover(S);
      const nf = nFl(S),
        fh = S.h / nf;
      for (let f = 0; f < nf; f++)
        for (let n = 1; n <= Math.round(8 * bl); n++) {
          const y = (f + 0.15 + (0.7 * n) / (Math.round(8 * bl) + 1)) * fh;
          pathOf(g, k, [
            [0, y],
            [S.w, y],
          ]);
          g.stroke();
        }
    }
  } else if (Tt === 'bipv') {
    const col = { mono: '27,42,74', thin: '43,63,102', color: '122,70,120' }[S.bvTech],
      al = { mono: 0.88, thin: 0.5, color: 0.78 }[S.bvTech];
    const share = bvRowShare(S),
      alpha = S.bvTech === 'thin' ? bvThinOpacity(S) : al;
    pl.forEach((o) => {
      const [x0, y1] = o.p[0],
        w = o.p[1][0] - x0,
        h0 = o.p[2][1] - y1,
        // #009 sawtooth rows: a gap above each module row
        h = h0 * share,
        y0 = y1 + h0 - h,
        mc = bvModuleRgb(S, Math.round(y1 / Math.max(h0, 1e-6)));
      g.fillStyle = `rgba(${mc ? mc.join(',') : col},${alpha})`;
      g.fillRect(x0 * k, y0 * k, w * k, h * k);
      g.strokeStyle = 'rgba(180,200,235,.45)';
      g.lineWidth = 0.5;
      for (let a = 1; a < 4; a++) {
        pathOf(g, k, [
          [x0 + (w * a) / 4, y0],
          [x0 + (w * a) / 4, y0 + h],
        ]);
        g.stroke();
      }
      for (let a = 1; a < 6; a++) {
        pathOf(g, k, [
          [x0, y0 + (h * a) / 6],
          [x0 + w, y0 + (h * a) / 6],
        ]);
        g.stroke();
      }
      if (S.bvTilt > 0) {
        g.fillStyle = 'rgba(255,255,255,' + (0.15 + (0.35 * S.bvTilt) / 60) + ')';
        g.fillRect(x0 * k, (y0 + h * 0.9) * k, w * k, h * 0.1 * k);
      }
    });
  } else if (Tt === 'origami') {
    const eo = eoNow(ctx),
      eR = Math.max(0.08, eo * 0.85),
      sv = SUN.al > 0 ? [-Math.sin(SUN.az - S.az * R), Math.sin(SUN.al)] : [0, 0],
      [shx, shy] = origamiShift(S);
    pl.forEach((o) => {
      const v = o.p,
        n = v.length,
        c = o.c!,
        // #009 folds per zone and the blocking bias moving the opening away from the blocked side
        m = Math.max(1, Math.round(origamiFolds(S, c[1]) / n || 1)),
        rr = o.r ?? Math.hypot(v[0][0] - c[0], v[0][1] - c[1]),
        ic: Pt = [c[0] + shx * rr, c[1] + shy * rr],
        pv = origamiPv(S, c[0], c[1]),
        inn = v.map((q) => [ic[0] + (q[0] - c[0]) * eR, ic[1] + (q[1] - c[1]) * eR] as Pt);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        for (let s = 0; s < m; s++) {
          const t0 = s / m,
            t1 = (s + 1) / m,
            L = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t],
            a0 = L(v[i], v[j], t0),
            a1 = L(v[i], v[j], t1),
            b0 = L(inn[i], inn[j], t0),
            b1 = L(inn[i], inn[j], t1),
            mx = (a0[0] + a1[0]) / 2 - c[0],
            my = (a0[1] + a1[1]) / 2 - c[1],
            ml = Math.hypot(mx, my) || 1,
            sh = 0.5 + 0.5 * ((mx / ml) * sv[0] - (my / ml) * sv[1]);
          pathOf(g, k, [a0, a1, b1, b0], true);
          g.fillStyle = pv
            ? `rgba(${Math.round(30 + 30 * sh)},${Math.round(45 + 35 * sh)},${Math.round(80 + 40 * sh)},.9)`
            : `rgba(${Math.round(200 + 50 * sh)},${Math.round(205 + 45 * sh)},${Math.round(215 + 40 * sh)},.82)`;
          g.fill();
          g.strokeStyle = 'rgba(60,70,90,.55)';
          g.lineWidth = 0.6;
          g.stroke();
        }
      }
    });
  } else if (Tt === 'green') {
    const sc = { mod: '#5f4a38', trel: '#6b7280', hyd: '#7d7466' }[S.grSys];
    g.strokeStyle = 'rgba(60,50,40,.5)';
    g.lineWidth = 0.6;
    pl.forEach((o) => {
      if (o.k === 'cable') {
        pathOf(g, k, o.p);
        g.stroke();
      } else {
        pathOf(g, k, o.p, true);
        g.fillStyle = sc;
        g.globalAlpha = 0.55;
        g.fill();
        g.globalAlpha = 1;
        g.stroke();
      }
    });
    const n = Math.min(2600, Math.round(((S.w * S.h * S.grLAI * greenCanMax(S)) / 100) * 9)),
      gr = ['#2f7d3a', '#3f9a46', '#58b05a', '#245f2c', '#7cc06a'],
      keep = greenLeafKeep(S);
    for (let i = 0; i < n; i++) {
      const x = hash(S.seed, i, 3, 41) * S.w,
        y = hash(S.seed, i, 5, 43) * S.h;
      // #009 canopy cover per zone and the deciduous share
      if (!keep(y, hash(S.seed, i, 13, 97))) continue;
      g.fillStyle = greenLeafDry(S, i) ?? gr[i % 5];
      g.globalAlpha = 0.72;
      g.beginPath();
      g.ellipse(x * k, y * k, Math.max(1.2, 0.1 * k), Math.max(0.8, 0.06 * k), hash(S.seed, i, 7, 45) * 3.14, 0, 7);
      g.fill();
    }
    g.globalAlpha = 1;
  } else if (Tt === 'eggcrate') {
    const th = Math.max(0.8, (S.egThk / 1000) * k * 3);
    pl.forEach((o) => {
      // #009: the shadow offset reads the fin depth (it was ~1 px, so depth changes did not show)
      const dx = o.d! * k * 0.6,
        dy = o.d! * k * 0.45;
      pathOf(g, k, o.p);
      g.strokeStyle = 'rgba(30,40,60,.3)';
      g.lineWidth = th + 1 + o.d! * k * 0.25;
      g.save();
      g.translate(dx, dy);
      g.stroke();
      g.restore();
      pathOf(g, k, o.p);
      g.strokeStyle = 'rgba(235,238,245,.95)';
      g.lineWidth = th;
      g.stroke();
    });
  } else if (Tt === 'etfe') {
    pl.forEach((o, ix) => {
      const x0 = o.p[0][0],
        y0 = o.p[0][1],
        w = o.p[1][0] - x0,
        h = o.p[2][1] - y0,
        cx = (x0 + w / 2) * k,
        cy = (y0 + h / 2) * k,
        gd = g.createRadialGradient(cx, cy, 2, cx, cy, Math.max(w, h) * k * 0.6);
      gd.addColorStop(0, 'rgba(255,255,255,.55)');
      gd.addColorStop(1, 'rgba(150,190,230,.2)');
      g.fillStyle = gd;
      const r = Math.min(w, h) * k * 0.18;
      g.beginPath();
      if (g.roundRect) g.roundRect((x0 + 0.03) * k, (y0 + 0.03) * k, (w - 0.06) * k, (h - 0.06) * k, r);
      else g.rect((x0 + 0.03) * k, (y0 + 0.03) * k, (w - 0.06) * k, (h - 0.06) * k);
      g.fill();
      g.strokeStyle = 'rgba(90,105,125,.8)';
      g.lineWidth = 1.2;
      g.stroke();
      // #009 frit per zone and the bottom ↔ top gradient
      const nd = Math.round(w * h * etfeFrit(S, y0 + h / 2) * 38);
      g.fillStyle = 'rgba(255,255,255,.85)';
      for (let i = 0; i < nd; i++) {
        g.beginPath();
        g.arc(
          (x0 + 0.08 * w + hash(S.seed, ix, i, 51) * w * 0.84) * k,
          (y0 + 0.08 * h + hash(S.seed, ix, i, 53) * h * 0.84) * k,
          Math.max(0.8, 0.035 * k),
          0,
          7,
        );
        g.fill();
      }
    });
  }
}

/** Heat / wind / runoff colouring of typology elements. Legacy `FX2DK`. */
function typologyIndexed(
  g: CanvasRenderingContext2D,
  ctx: Ctx,
  k: number,
  kd: OverlayMode,
  fld: LayerField | null,
): void {
  // #008: analysis layers colour each element from the layer field at its position (heat/wind/runoff keep the
  // element models of `typologyValue`)
  const col = (v: number, x: number, y: number) =>
    fld ? (fld.css(x, y) ?? typologyColor(v, kd)) : typologyColor(v, kd);
  const S = ctx.S,
    SUN = ctx.SUN,
    Tt = S.ftype,
    pl = fxPolys(ctx, Tt as NewTypology);
  g.globalAlpha = 0.88;
  if (Tt === 'origami') {
    const eo = eoNow(ctx),
      eR = Math.max(0.08, eo * 0.85),
      sv = SUN && SUN.al > 0 ? [-Math.sin(SUN.az - S.az * R), Math.sin(SUN.al)] : [0, 0];
    pl.forEach((o) => {
      const v = o.p,
        n = v.length,
        c = o.c!,
        inn = v.map((q) => [c[0] + (q[0] - c[0]) * eR, c[1] + (q[1] - c[1]) * eR] as Pt),
        v0 = typologyValue(ctx, Tt, o, kd);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n,
          mx = (v[i][0] + v[j][0]) / 2 - c[0],
          my = (v[i][1] + v[j][1]) / 2 - c[1],
          ml = Math.hypot(mx, my) || 1,
          sh = 0.5 + 0.5 * ((mx / ml) * sv[0] - (my / ml) * sv[1]);
        pathOf(g, k, [v[i], v[j], inn[j], inn[i]], true);
        g.fillStyle = col(clamp(kd === 'heat' ? v0 * (0.55 + 0.9 * sh) : v0 + (sh - 0.5) * 0.12, 0, 1), c[0], c[1]);
        g.fill();
        g.strokeStyle = 'rgba(30,40,60,.45)';
        g.lineWidth = 0.5;
        g.stroke();
      }
    });
  } else
    pl.forEach((o: FxPoly) => {
      const oc: [number, number] = o.c || [
          (o.p[0][0] + o.p[o.p.length - 1][0]) / 2,
          (o.p[0][1] + o.p[o.p.length - 1][1]) / 2,
        ],
        v = typologyValue(ctx, Tt, { ...o, c: oc }, kd);
      if (o.p.length === 2) {
        pathOf(g, k, o.p);
        g.strokeStyle = col(v, oc[0], oc[1]);
        g.lineWidth = Tt === 'eggcrate' ? Math.max(2, (S.egThk / 1000) * k * 4) : 2;
        g.stroke();
      } else {
        pathOf(g, k, o.p, true);
        g.fillStyle = col(v, oc[0], oc[1]);
        g.fill();
        g.strokeStyle = 'rgba(30,40,60,.35)';
        g.lineWidth = 0.6;
        g.stroke();
      }
    });
  g.globalAlpha = 1;
}

/** Draw the elevation and return the view transform (for hit-testing clicks). */
function drawElevationBase(cv: HTMLCanvasElement, ctx: Ctx, opt: ElevationOptions): ElevationView {
  const S = ctx.S,
    B = ctx.B!,
    kind = opt.kind,
    fld = layerField(ctx, kind, opt.scale);
  const W = Math.min(opt.width, 900),
    dpr = window.devicePixelRatio || 1,
    H = clamp((W * S.h) / S.w, 160, 600),
    k = Math.min(W / S.w, H / S.h),
    pw = S.w * k,
    ph = S.h * k,
    P = poly(S);
  cv.style.width = W + 'px';
  cv.style.height = H + 'px';
  cv.width = Math.round(W * dpr);
  cv.height = Math.round(H * dpr);
  const g = cv.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  const ox = (W - pw) / 2,
    oy = (H - ph) / 2;
  g.translate(ox, oy);
  const pp = () => {
    g.beginPath();
    if (P) P.forEach((q, i) => (i ? g.lineTo(q[0] * k, q[1] * k) : g.moveTo(q[0] * k, q[1] * k)));
    else g.rect(0, 0, pw, ph);
    g.closePath();
  };
  g.save();
  pp();
  g.clip();
  g.fillStyle = T.wall;
  g.fillRect(0, 0, pw, ph);
  const nf = Math.max(1, Math.round(S.h / 3.2)),
    fh = ph / nf,
    wh = (fh * S.wwr) / 100;
  g.fillStyle = T.glass;
  for (let f = 0; f < nf; f++) g.fillRect(0, f * fh + (fh - wh) / 2, pw, wh);
  if (B.kin) drawKin(g, ctx, k, kind, fld);
  else {
    g.beginPath();
    g.rect(0, 0, pw, ph);
    B.sh.forEach((q) => {
      q.forEach((z, i) => (i ? g.lineTo(z[0] * k, z[1] * k) : g.moveTo(z[0] * k, z[1] * k)));
      g.closePath();
    });
    g.clip('evenodd');
    if (kind === 'plain') {
      if (S.mat2 === 'none') {
        // #010: the material texture as a pattern, one tile per metre (falls back to the flat colour)
        const pat = g.createPattern(materialTile(MATERIAL_INFO[S.mat].look.tex, MATERIALS[S.mat][4]), 'repeat');
        if (pat) pat.setTransform(new DOMMatrix().scale(k / 128, k / 128));
        g.fillStyle = pat ?? MATERIALS[S.mat][4];
        g.fillRect(0, 0, pw, ph);
      } else
        B.cells.forEach((c) => {
          g.fillStyle = matCol(ctx, c);
          g.fillRect((c.x - c.cw / 2) * k - 0.5, (c.y - c.ch / 2) * k - 0.5, c.cw * k + 1, c.ch * k + 1);
        });
    } else if (fld) {
      // #008: the interpolated layer field, half the canvas resolution and smoothed up
      g.imageSmoothingEnabled = true;
      g.drawImage(fieldCanvas(fld, S, Math.ceil(pw / 2), Math.ceil(ph / 2)), 0, 0, pw, ph);
    } else
      B.cells.forEach((c) => {
        if (c.out) return;
        g.fillStyle = cellCol(ctx, c, kind);
        g.fillRect((c.x - c.cw / 2) * k - 0.5, (c.y - c.ch / 2) * k - 0.5, c.cw * k + 1, c.ch * k + 1);
      });
  }
  g.restore();
  if (kind === 'wind') {
    const r = (S.wd - S.az) * R,
      dx = Math.sin(r),
      cr = Math.cos(r),
      up = 0.35 * Math.max(0, cr),
      nx = Math.max(4, Math.round(S.w / 1.6)),
      ny = Math.max(3, Math.round(S.h / 1.6));
    g.strokeStyle = '#111';
    g.fillStyle = '#111';
    g.lineWidth = 1.4;
    for (let a = 0; a < nx; a++)
      for (let b = 0; b < ny; b++) {
        const x = ((a + 0.5) / nx) * pw,
          y = ((b + 0.5) / ny) * ph;
        if (P && !inPoly(x / k, y / k, P)) continue;
        const z = clamp(S.h - y / k, 3, 100);
        g.beginPath();
        if (Math.abs(cr) > Math.abs(dx) * 1.5) {
          g.arc(x, y, 3 + Math.abs(cr) * 3, 0, 7);
          if (cr > 0) g.fill();
          else g.stroke();
        } else {
          const L = Math.min(pw / nx, ph / ny) * 0.55 * (S.ws / 5) * Math.pow(z / 10, 0.25) * 1.3,
            n = Math.hypot(dx, up) || 1,
            ex = x + (dx / n) * L,
            ey = y - (up / n) * L;
          g.moveTo(x, y);
          g.lineTo(ex, ey);
          g.stroke();
          g.beginPath();
          g.arc(ex, ey, 2.4, 0, 7);
          g.fill();
        }
      }
  }
  g.save();
  pp();
  g.clip();
  g.strokeStyle = '#2b3550';
  g.lineWidth = 1.5;
  if (S.fin > 0)
    for (let x = S.fin; x < S.w; x += S.fin) {
      g.beginPath();
      g.moveTo(x * k, 0);
      g.lineTo(x * k, ph);
      g.stroke();
    }
  for (let f = 0; f < nf; f++) {
    if (S.oh > 0) {
      g.beginPath();
      g.moveTo(0, f * fh + (fh - wh) / 2);
      g.lineTo(pw, f * fh + (fh - wh) / 2);
      g.lineWidth = 3;
      g.stroke();
      g.lineWidth = 1.5;
    }
    if (S.pl > 0) {
      g.fillStyle = '#4f9d6a';
      g.fillRect(0, (f + 1) * fh - (fh - wh) / 2, pw, Math.max(3, (S.pl / 100) * k * 0.8));
    }
  }
  g.restore();
  pp();
  g.strokeStyle = T.line;
  g.lineWidth = 1;
  g.stroke();
  const selCell = (): Cell | undefined => (S.sel ? B.cells.find((q) => q.i + ',' + q.j === S.sel) : undefined);
  {
    const c = selCell();
    if (c && !c.out) {
      g.strokeStyle = T.amber;
      g.lineWidth = 2.5;
      g.strokeRect((c.x - c.cw / 2) * k, (c.y - c.ch / 2) * k, c.cw * k, c.ch * k);
    }
  }
  // v2/v5 typology overlay (clipped to the outline)
  if (isFX(S)) {
    g.save();
    pp();
    g.clip();
    if (kind === 'plain') typologyPlain(g, ctx, k);
    else typologyIndexed(g, ctx, k, kind, fld);
    g.restore();
    g.save();
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.font = `11px ${T.font}`;
    g.fillStyle = T.mut;
    g.fillText(
      kind === 'plain'
        ? TYPOLOGY_NAMES[S.ftype as NewTypology] + ' · typology overlay'
        : FACADE_TYPE_NAMES[S.ftype] + ' · ' + kind + ' map (typology layer)',
      8,
      14,
    );
    g.restore();
  }
  // v3 sub-frame
  if (S.showFr && kind === 'plain') {
    g.save();
    g.strokeStyle = T.amber;
    g.fillStyle = T.amber;
    g.lineWidth = 1;
    g.setLineDash([5, 3]);
    framePolys(S).forEach((o) => {
      if (o.k === 'anch') g.fillRect(o.p[0][0] * k, o.p[0][1] * k, 0.12 * k, 0.12 * k);
      else {
        g.beginPath();
        g.moveTo(o.p[0][0] * k, o.p[0][1] * k);
        g.lineTo(o.p[1][0] * k, o.p[1][1] * k);
        g.stroke();
      }
    });
    g.restore();
  }
  // v5: selected panel stays visible above typology overlays
  if (isFX(S) && !B.kin) {
    const c = selCell();
    if (c && !c.out) {
      g.strokeStyle = T.amber;
      g.lineWidth = 2.5;
      g.strokeRect((c.x - c.cw / 2) * k, (c.y - c.ch / 2) * k, c.cw * k, c.ch * k);
    }
  }
  // group selection
  if (opt.selRect) {
    const { x0, y0, x1, y1 } = opt.selRect;
    g.strokeStyle = T.blue;
    g.fillStyle = 'rgba(127,168,255,.12)';
    g.setLineDash([4, 3]);
    const rx = Math.min(x0, x1) * k,
      ry = Math.min(y0, y1) * k,
      rw = Math.abs(x1 - x0) * k,
      rh = Math.abs(y1 - y0) * k;
    g.fillRect(rx, ry, rw, rh);
    g.strokeRect(rx, ry, rw, rh);
    g.setLineDash([]);
  }
  if (opt.selection.size) {
    g.strokeStyle = T.blue;
    g.lineWidth = 1.5;
    B.cells.forEach((c) => {
      if (opt.selection.has(c.i + ',' + c.j) && !c.out)
        g.strokeRect(c.x0 * k, (c.y - c.ch / 2) * k, (c.x1 - c.x0) * k, c.ch * k);
    });
  }
  if (S.showDims) drawDims(g, S.w, S.h, k);
  if (S.showGrid && B.rows) {
    g.strokeStyle = 'rgba(232,238,252,.22)';
    g.lineWidth = 1;
    B.rows.forEach((row) => {
      if (!row[0]) return;
      const hc = row[0].ch || 0,
        y = (row[0].y - hc / 2) * k;
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(S.w * k, y);
      g.stroke();
    });
    const ref = B.rows[Math.floor(B.rows.length / 2)] || [];
    ref.forEach((c) => {
      const x = c.x0 * k;
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, S.h * k);
      g.stroke();
    });
  }
  return { k, ox, oy, W, H };
}

/** Dimension lines, floor lines and level labels. Legacy `drawDims`. */
function drawDims(g: CanvasRenderingContext2D, w: number, h: number, k: number): void {
  const C = T.blue;
  g.save();
  g.strokeStyle = C;
  g.fillStyle = C;
  g.font = `11px ${T.display}`;
  g.lineWidth = 1;
  const arrow = (x: number, y: number, dx: number, dy: number) => {
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + dx, y + dy);
    g.stroke();
    const a = Math.atan2(dy, dx);
    [a - 2.6, a + 2.6].forEach((an) => {
      g.beginPath();
      g.moveTo(x + dx, y + dy);
      g.lineTo(x + dx - 5 * Math.cos(an), y + dy - 5 * Math.sin(an));
      g.stroke();
    });
  };
  const lbl = (tx: number, ty: number, txt: string) => {
    g.textAlign = 'center';
    g.lineWidth = 3;
    g.strokeStyle = T.card;
    g.strokeText(txt, tx, ty);
    g.fillStyle = C;
    g.fillText(txt, tx, ty);
    g.lineWidth = 1;
    g.strokeStyle = C;
  };
  const wy = h * k - 16;
  g.beginPath();
  g.moveTo(2, wy - 6);
  g.lineTo(2, wy + 6);
  g.moveTo(w * k - 2, wy - 6);
  g.lineTo(w * k - 2, wy + 6);
  g.stroke();
  arrow(6, wy, w * k - 14, 0);
  lbl((w * k) / 2, wy - 6, w.toFixed(1) + ' m');
  const hx = 18;
  g.save();
  g.translate(hx, 8);
  g.rotate(Math.PI / 2);
  arrow(0, 0, h * k - 16, 0);
  g.restore();
  g.save();
  g.translate(hx + 5, (h * k) / 2);
  g.rotate(-Math.PI / 2);
  lbl(0, 4, h.toFixed(1) + ' m');
  g.restore();
  const nf = Math.max(1, Math.round(h / 3.2)),
    fb = h / nf;
  g.strokeStyle = 'rgba(127,168,255,.35)';
  g.setLineDash([3, 3]);
  for (let i = 1; i < nf; i++) {
    const y = (h - i * fb) * k;
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(w * k, y);
    g.stroke();
  }
  g.setLineDash([]);
  g.textAlign = 'left';
  g.fillStyle = 'rgba(127,168,255,.8)';
  for (let i = 0; i < nf; i++) {
    const y = (h - i * fb - fb / 2) * k;
    g.fillText('L' + (i + 1), 4, y + 3);
  }
  g.restore();
}

/** Line-art PNG of the panel pattern (export). Legacy `png` (v4). */
export function pngBlob(ctx: Ctx): Promise<Blob> {
  const S = ctx.S,
    B = ctx.B!;
  return new Promise((resolve, reject) => {
    const k = Math.min(3000 / S.w, 3000 / S.h),
      O = poly(S) || [
        [0, 0],
        [S.w, 0],
        [S.w, S.h],
        [0, S.h],
      ],
      c = document.createElement('canvas');
    c.width = S.w * k + 40;
    c.height = S.h * k + 40;
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = '#000';
    g.lineWidth = 1.6;
    g.translate(20, 20);
    const dr = (q: Pt[]) => {
      g.beginPath();
      q.forEach((z, i) => (i ? g.lineTo(z[0] * k, z[1] * k) : g.moveTo(z[0] * k, z[1] * k)));
      g.closePath();
      g.stroke();
    };
    dr(O as Pt[]);
    B.sh.forEach(dr);
    g.lineWidth = 1.1;
    g.strokeStyle = '#1d6fb8';
    (isFX(S) ? fxPolys(ctx) : []).forEach((o) => {
      g.beginPath();
      o.p.forEach((z, i) => (i ? g.lineTo(z[0] * k, z[1] * k) : g.moveTo(z[0] * k, z[1] * k)));
      if (o.p.length > 2) g.closePath();
      g.stroke();
    });
    if (S.showFr) {
      g.strokeStyle = '#e8a93a';
      g.setLineDash([8, 5]);
      framePolys(S).forEach((o) => {
        if (o.k === 'anch') return;
        g.beginPath();
        o.p.forEach((z, i) => (i ? g.lineTo(z[0] * k, z[1] * k) : g.moveTo(z[0] * k, z[1] * k)));
        g.stroke();
      });
    }
    c.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encoding failed'))), 'image/png');
  });
}

/** Facade elevation; v2 zones and accessories are drawn over the base design. */
export function drawElevation(cv: HTMLCanvasElement, ctx: Ctx, opt: ElevationOptions): ElevationView {
  const v = drawElevationBase(cv, ctx, opt);
  drawComponents(cv, ctx, v, (off, sub) =>
    drawElevationBase(off, sub, { ...opt, selection: new Set(), selRect: null }),
  );
  return v;
}
