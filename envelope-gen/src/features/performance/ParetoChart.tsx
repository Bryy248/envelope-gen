import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MATERIALS, MOTIFS } from '../../core/data/tables';
import { PARETO_Y, paretoFront, type ParetoPoint } from '../../core/optimize';
import { prepCanvas, T } from '../../render/theme';
import { change } from '../../state/actions';
import { useMl, useResult } from '../../state/stores';

const tipOf = (a: ParetoPoint) =>
  `${a.p.motif && MOTIFS[a.p.motif] ? MOTIFS[a.p.motif][0] : 'Kinetic'} · ${MATERIALS[a.p.mat!][0]} · OTTV ${a.ottv.toFixed(1)} W/m² · sDA ${a.sda.toFixed(0)}% · DGP ${a.dgp.toFixed(0)}% · cost $${Math.round(a.cost).toLocaleString('en-US')}`;

/** Pareto front scatter (legacy `drawPar`), styled per the design spec: muted dots, blue front, white selected. */
export function ParetoChart() {
  const pts = useMl((s) => s.pareto);
  const mode = useMl((s) => s.paretoMode);
  const M = useResult((s) => s.M);
  const box = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const geo = useRef<{ px: (v: number) => number; py: (v: number) => number } | null>(null);
  const [w, setW] = useState(600);
  const [hov, setHov] = useState(-1);
  const [sel, setSel] = useState(-1);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const my = PARETO_Y[mode];
  const fr = paretoFront(pts, mode);
  useEffect(() => {
    const c = cv.current;
    if (!c) return;
    const H = 340,
      g = prepCanvas(c, w, H);
    if (!pts.length) {
      g.fillStyle = T.mut;
      g.textAlign = 'center';
      g.font = `13px ${T.font}`;
      g.fillText('Press Explore designs: the app tries many variants and plots them here.', w / 2, H / 2 - 8);
      g.fillText('Then click any dot to apply that design.', w / 2, H / 2 + 12);
      geo.current = null;
      return;
    }
    const cur = M ? { ottv: M.ottv, sda: M.sDA, dgp: M.dgp || 0, cost: M.cost } : null,
      all = cur ? [...pts, cur] : pts,
      L = 58,
      Rr = 14,
      Tp = 14,
      Bm = 40;
    const xs = all.map((a) => a.ottv),
      ys = all.map((a) => (a as Record<string, number>)[my.k]),
      x0 = Math.min(...xs),
      x1 = Math.max(...xs),
      y0 = Math.min(...ys),
      y1 = Math.max(...ys),
      px = (v: number) => L + ((v - x0) / Math.max(1e-6, x1 - x0)) * (w - L - Rr),
      py = (v: number) => Tp + (1 - (v - y0) / Math.max(1e-6, y1 - y0)) * (H - Tp - Bm);
    geo.current = { px, py };
    g.strokeStyle = 'rgba(160,185,240,.08)';
    g.fillStyle = T.mut;
    g.textAlign = 'right';
    for (let i = 0; i <= 4; i++) {
      const v = y0 + ((y1 - y0) * i) / 4,
        y = py(v);
      g.beginPath();
      g.moveTo(L, y);
      g.lineTo(w - Rr, y);
      g.stroke();
      g.fillText(my.k === 'cost' ? '$' + Math.round(v / 1000) + 'k' : v.toFixed(0), L - 6, y + 4);
    }
    g.textAlign = 'center';
    for (let i = 0; i <= 5; i++) {
      const v = x0 + ((x1 - x0) * i) / 5;
      g.fillText(v.toFixed(0), px(v), H - Bm + 14);
    }
    g.fillText('OTTV (W/m²), lower is better', L + (w - L - Rr) / 2, H - 8);
    g.save();
    g.translate(12, Tp + (H - Tp - Bm) / 2);
    g.rotate(-Math.PI / 2);
    g.fillText(my.l + (my.up ? ', higher is better' : ', lower is better'), 0, 0);
    g.restore();
    const fs = fr.map((i) => pts[i]).sort((a, b) => a.ottv - b.ottv);
    if (fs.length > 1) {
      g.strokeStyle = T.blue;
      g.lineWidth = 2;
      g.beginPath();
      fs.forEach((a, i) => (i ? g.lineTo(px(a.ottv), py(a[my.k])) : g.moveTo(px(a.ottv), py(a[my.k]))));
      g.stroke();
    }
    pts.forEach((a, i) => {
      const on = fr.includes(i);
      g.fillStyle = i === sel ? T.ink : on ? T.blue : T.mut;
      g.globalAlpha = on || i === sel ? 1 : 0.6;
      g.beginPath();
      g.arc(px(a.ottv), py(a[my.k]), 3, 0, 7);
      g.fill();
      g.globalAlpha = 1;
      if (i === sel || i === hov) {
        g.strokeStyle = T.blue;
        g.lineWidth = 2;
        g.beginPath();
        g.arc(px(a.ottv), py(a[my.k]), 6, 0, 7);
        g.stroke();
      }
    });
    if (cur) {
      const x = px(cur.ottv),
        y = py((cur as Record<string, number>)[my.k]);
      g.fillStyle = T.amber;
      g.beginPath();
      g.moveTo(x, y - 8);
      g.lineTo(x + 7, y);
      g.lineTo(x, y + 8);
      g.lineTo(x - 7, y);
      g.closePath();
      g.fill();
      g.fillStyle = T.ink;
      g.textAlign = 'left';
      g.fillText('current', x + 10, y + 4);
    }
  }, [pts, mode, w, M, hov, sel, fr, my]);
  const pick = (e: React.MouseEvent) => {
    if (!geo.current) return -1;
    const r = e.currentTarget.getBoundingClientRect(),
      mx = e.clientX - r.left,
      myy = e.clientY - r.top;
    let b = -1,
      bd = 16;
    pts.forEach((a, i) => {
      const d = Math.hypot(geo.current!.px(a.ottv) - mx, geo.current!.py(a[my.k]) - myy);
      if (d < bd) {
        bd = d;
        b = i;
      }
    });
    return b;
  };
  const hp = hov >= 0 && geo.current ? pts[hov] : null;
  return (
    <div ref={box} style={{ position: 'relative' }}>
      <canvas
        ref={cv}
        role="img"
        aria-label={
          pts.length ? `${pts.length} designs plotted, ${fr.length} on the Pareto front.` : 'No designs explored yet.'
        }
        style={{ cursor: 'pointer' }}
        onMouseMove={(e) => setHov(pick(e))}
        onMouseLeave={() => setHov(-1)}
        onClick={(e) => {
          const i = pick(e);
          if (i < 0) return;
          const a = pts[i];
          setSel(i);
          change({ ...a.p, alb: Math.round(MATERIALS[a.p.mat!][1] * 100) });
        }}
      />
      {hp && geo.current && (
        <div
          className="tip"
          style={{ left: Math.min(geo.current.px(hp.ottv) - 12, w - 260), top: geo.current.py(hp[my.k]) - 58 }}
        >
          {tipOf(hp)}. Click to apply.
        </div>
      )}
      <p className="note">
        Blue line = Pareto front (non-dominated designs). Amber diamond = current design.{' '}
        {sel >= 0 && pts[sel] ? 'Applied: ' + tipOf(pts[sel]) + '.' : 'Click any point to apply it.'}
      </p>
    </div>
  );
}
