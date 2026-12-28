import { useRef, useState } from 'react';
import { Card, Check, PillTabs, Select, Stepper } from '../../components/ui';
import { frame, useChart } from '../../components/useChart';
import { CITIES, MOTIFS } from '../../core/data/tables';
import { gmmLabelsToK, gmmRun } from '../../core/ml/gmm';
import { gpPred } from '../../core/ml/gp';
import { MET, mlParams, ctxSig, TYML, type MetricKey } from '../../core/ml/doe';
import { nsBest } from '../../core/ml/nsga2';
import { pcaItems, pcaRun } from '../../core/ml/pca';
import { calFitNumbers, mlCorr, mlStdReg, parseCalibration } from '../../core/ml/regression';
import { SURM, surPredict } from '../../core/ml/surrogate';
import { analyzeImage, segmentImage } from '../../core/image/match';
import { clamp, mean, mulberry32 } from '../../lib/math';
import { CLUSTER, divCol, seqCol, T } from '../../render/theme';
import { thumbUrl } from '../../render/thumb';
import { change, openVariant, record, rematchImage } from '../../state/actions';
import { engine, runJob } from '../../state/engine';
import { useDesign, useLibrary, useMl, useResult, useUi } from '../../state/stores';
import type { DesignParams } from '../../core/types';

/** Labels and ranges of every parameter an analysis can write (both base types plus the typology keys). */
const PARAM_INFO: Record<string, { label: string; span: number }> = Object.fromEntries(
  [
    ...mlParams({ ftype: 'perf' } as DesignParams),
    ...mlParams({ ftype: 'kin' } as DesignParams),
    ...Object.values(TYML).flat(),
  ].map(([k, lo, hi, l]) => [k, { label: l || k, span: hi - lo }]),
);
PARAM_INFO.motif = { label: 'Motif', span: 0 };

const fmtParam = (k: string, v: unknown) =>
  k === 'motif'
    ? (MOTIFS[v as keyof typeof MOTIFS]?.[0] ?? String(v))
    : typeof v === 'number'
      ? String(+v.toFixed((PARAM_INFO[k]?.span ?? 100) <= 20 ? 1 : 0))
      : String(v);

/** Keys of `patch` that differ from the current design (numbers within 0.5 % of their range count as equal). */
export function changedKeys(patch: Record<string, unknown>): string[] {
  const S = useDesign.getState().params as unknown as Record<string, unknown>;
  return Object.keys(patch).filter((k) => {
    const a = patch[k],
      b = S[k];
    if (typeof a === 'number' && typeof b === 'number')
      return Math.abs(a - b) > 0.005 * (PARAM_INFO[k]?.span || Math.max(1, Math.abs(b)));
    return a !== b;
  });
}

/**
 * Put an analysis result on the facade and say what changed, in a toast that stays visible on the Design page.
 * Returns the message, or null when the design already matches (nothing is recorded in the undo history then).
 */
export function applyFromInsights(source: string, patch: Record<string, unknown>): string | null {
  const keys = changedKeys(patch);
  if (!keys.length) {
    useUi.getState().toast(`${source}: your design already matches this result, so nothing changed.`, 'warn');
    return null;
  }
  const S = useDesign.getState().params as unknown as Record<string, unknown>,
    parts = keys.map((k) => `${PARAM_INFO[k]?.label ?? k} ${fmtParam(k, S[k])} → ${fmtParam(k, patch[k])}`),
    what = parts.slice(0, 4).join(', ') + (parts.length > 4 ? ` and ${parts.length - 4} more` : ''),
    msg = `${source} applied: ${what}. Undo reverts it.`;
  change(patch as Partial<DesignParams>);
  useUi.getState().toast(msg);
  return msg;
}

/** Plain-language explanation per analysis: what it is for, when to use it and how to read it (v3 text pass). */
const ABOUT: readonly { what: string; when: string; read: string }[] = [
  {
    what: 'Shows which design settings change the chosen result the most.',
    when: 'Before fine-tuning, to know which sliders are worth your time and which barely matter.',
    read: 'A longer bar means a bigger effect. Bars to the right raise the result, bars to the left lower it.',
  },
  {
    what: 'Searches for the best design for one goal in as few simulations as possible, learning from each try where to look next.',
    when: 'When you want the strongest option for a single target, such as the lowest OTTV.',
    read: 'The score improves over the tries; apply the best design when it stops improving.',
  },
  {
    what: 'Places your saved variants on a map so that similar designs sit close together and groups them.',
    when: 'When you have many variants and want a short list of options that are really different for a client.',
    read: 'Points far apart are different designs. Groups describe similarity, not quality.',
  },
  {
    what: 'Finds the trade-off designs between energy, daylight and cost: designs that cannot get better on one without getting worse on another.',
    when: 'When you want to show a client the range of sensible options and what each one costs.',
    read: 'Each point on the front is a fair compromise. Click one to apply it.',
  },
  {
    what: 'Finds the built-in cities whose climate is closest to your site and what worked there.',
    when: 'At the start of a project, as a starting point for the motif and the open area.',
    read: 'A suggestion only; the results for your own site stay the reference.',
  },
  {
    what: 'Reads a photo or sketch into zones using brightness and texture, more carefully than the simple zone split.',
    when: 'When the zones from Image input look wrong, for example glass and cladding of the same brightness.',
    read: 'Each colour is a zone. Apply it to let the panel pattern follow those zones.',
  },
  {
    what: 'Learns a quick stand-in for the full calculation, so changes show an estimate instantly.',
    when: 'For fast what-if checks while exploring; confirm the final design with the full calculation.',
    read: 'The error shown tells you how far the estimate may be off. Retrain after changing the design.',
  },
  {
    what: 'Compares the model with real measurements, such as monthly energy bills, and flags designs that look unusual.',
    when: 'When you have measured data from a building and want to know how far the model is from reality.',
    read: 'A slope near 1 and an intercept near 0 mean the model matches the data. It does not change any result.',
  },
];

function AboutTab({ tab }: { tab: number }) {
  const a = ABOUT[tab];
  if (!a) return null;
  return (
    <dl className="about-tab">
      <div>
        <dt>What it is for</dt>
        <dd>{a.what}</dd>
      </div>
      <div>
        <dt>When to use it</dt>
        <dd>{a.when}</dd>
      </div>
      <div>
        <dt>How to read it</dt>
        <dd>{a.read}</dd>
      </div>
    </dl>
  );
}

const TABS = [
  'Sensitivity',
  'Bayesian optimisation',
  'Variants (PCA)',
  'Pareto (NSGA-II)',
  'Climate KNN',
  'Image GMM',
  'Fast estimator',
  'Calibration & outliers',
] as const;

export default function InsightsPage() {
  const tab = useMl((s) => s.tab);
  const simple = useUi((s) => s.simple);
  const seed = useMl((s) => s.seed);
  const items = TABS.map((t, i) => [i, `${i + 1} · ${t}`] as const).filter(([i]) => !simple || i < 3);
  return (
    <div className="page">
      <h1 className="page-title">Insights · classical machine learning</h1>
      {simple && <p className="note">Simple mode shows the 3 most useful analyses. Switch to Advanced to see all 8.</p>}
      <div className="row" style={{ margin: '12px 0 16px' }}>
        <PillTabs label="Analyses" items={items} value={tab} onChange={(t) => useMl.getState().set({ tab: t })} />
        <div style={{ marginLeft: 'auto' }}>
          <Stepper
            inline
            label="Random seed"
            value={seed ?? null}
            allowEmpty
            min={0}
            placeholder="random"
            title="Leave empty for a new random run each time. The same seed reproduces the same result."
            onChange={(v) => useMl.getState().set({ seed: v == null ? null : Math.floor(v) })}
          />
        </div>
      </div>
      <AboutTab tab={tab} />
      {tab === 0 && <Sensitivity />}
      {tab === 1 && <Bayes />}
      {tab === 2 && <Pca />}
      {tab === 3 && <Nsga />}
      {tab === 4 && <Knn />}
      {tab === 5 && <Gmm />}
      {tab === 6 && <Surrogate />}
      {tab === 7 && <Calibration />}
    </div>
  );
}

const metricOptions = MET.map(([k, l]) => [k, l] as const);

// ------------------------------------------------------------------ 1. sensitivity
function Sensitivity() {
  const sens = useMl((s) => s.sens);
  const [mk, setMk] = useState<MetricKey>('ottv');
  const [note, setNote] = useState(
    'Samples 60 designs with the physics model, then fits standardized regression, correlations and one-at-a-time sweeps.',
  );
  const run = async () => {
    const out = await runJob('Sensitivity analysis', { kind: 'sensitivity' }, { apply: false });
    if (out?.sensitivity) {
      useMl.getState().set({ sens: out.sensitivity, doe: out.sensitivity.doe });
      setNote(
        'Done. Tornado = standardized regression coefficients: the effect of +1 standard deviation of a parameter on the metric, in standard deviations. Linear fit is a summary; interactions are not captured.',
      );
    }
  };
  const D0 = sens?.doe.rows || [],
    keys = sens?.doe.keys || [];
  const sr = D0.length
    ? mlStdReg(
        D0.map((r) => r.u),
        D0.map((r) => r.m[mk]),
      )
    : null;
  const items = sr
    ? keys.map((k, i) => ({ n: k[3] || k[0], b: sr.beta[i] })).sort((a, b) => Math.abs(b.b) - Math.abs(a.b))
    : [];
  const tor = useChart(
    Math.max(180, items.length * 24 + 50),
    (g, W, H) => {
      if (!sr) return void ((g.fillStyle = T.mut), g.fillText('Run the analysis first.', 10, 24));
      const x0 = 130,
        x1 = W - 40,
        mid = (x0 + x1) / 2,
        mx = Math.max(0.3, ...items.map((i) => Math.abs(i.b))) * 1.1;
      g.strokeStyle = T.line;
      g.beginPath();
      g.moveTo(mid, 10);
      g.lineTo(mid, H - 30);
      g.stroke();
      items.forEach((it, i) => {
        const y = 14 + i * 24,
          w = ((Math.abs(it.b) / mx) * (x1 - x0)) / 2;
        g.fillStyle = it.b >= 0 ? T.red : T.green;
        g.beginPath();
        g.roundRect(it.b >= 0 ? mid : mid - w, y, w, 14, 7);
        g.fill();
        g.fillStyle = T.ink;
        g.fillText(it.n, 6, y + 11);
        g.fillStyle = T.mut;
        g.fillText(it.b.toFixed(2), it.b >= 0 ? mid + w + 4 : mid - w - 32, y + 11);
      });
      g.fillStyle = T.mut;
      g.fillText(`R² of linear fit ${sr.r2.toFixed(2)} · red raises ${mk}, green lowers it`, 6, H - 8);
    },
    [sens, mk],
  );
  const cols = MET.filter((m) => m[0] !== 'red');
  const heat = useChart(
    Math.max(180, keys.length * 24 + 60),
    (g, W) => {
      if (!D0.length) return void ((g.fillStyle = T.mut), g.fillText('Run the analysis first.', 10, 24));
      const cw = (W - 130) / cols.length;
      cols.forEach((m, j) => {
        g.fillStyle = T.mut;
        g.save();
        g.translate(130 + j * cw + cw / 2, 44);
        g.rotate(-0.5);
        g.fillText(m[0], 0, 0);
        g.restore();
      });
      keys.forEach((k, i) => {
        g.fillStyle = T.ink;
        g.fillText(k[3] || k[0], 6, 64 + i * 24);
        cols.forEach((m, j) => {
          const r = mlCorr(
            D0.map((d) => d.u[i]),
            D0.map((d) => d.m[m[0]]),
          );
          g.fillStyle = divCol(r);
          g.beginPath();
          g.roundRect(130 + j * cw, 50 + i * 24, cw - 2, 20, 6);
          g.fill();
          if (cw >= 34) {
            g.fillStyle = '#14181c';
            g.font = `10px ${T.font}`;
            g.textAlign = 'center';
            g.fillText(r.toFixed(2), 130 + j * cw + cw / 2 - 1, 64 + i * 24);
            g.textAlign = 'left';
            g.font = `11px ${T.font}`;
          }
        });
      });
    },
    [sens],
  );
  const S = useDesign((s) => s.params);
  return (
    <>
      <div className="row" style={{ marginBottom: 12 }}>
        <button type="button" className="btn primary" onClick={() => void run()}>
          Run sensitivity analysis
        </button>
        <div style={{ width: 240 }}>
          <Select label="Metric" hideLabel value={mk} options={metricOptions} onChange={setMk} />
        </div>
      </div>
      <p className="note">{note}</p>
      <div className="ml-grid" style={{ marginTop: 12 }}>
        <Card title="Tornado: standardized regression" small>
          <div ref={tor.box}>
            <canvas
              ref={tor.cv}
              role="img"
              aria-label={
                sr
                  ? `Strongest effect: ${items[0]?.n} (${items[0]?.b.toFixed(2)}). R² ${sr.r2.toFixed(2)}.`
                  : 'No analysis yet'
              }
            />
          </div>
        </Card>
        <Card title="Correlation heatmap: parameter × metric" small>
          <div ref={heat.box}>
            <canvas ref={heat.cv} role="img" aria-label="Correlation between each parameter and each metric" />
          </div>
        </Card>
        {sens && (
          <Card title={`One-at-a-time sweeps · ${mk}`} small>
            {keys.map((k) => {
              const a = sens.oat[k[0]];
              if (!a) return null;
              const v = a.map((m) => m[mk]),
                lo = Math.min(...v),
                hi = Math.max(...v),
                cur = clamp(((S[k[0] as keyof typeof S] as number) - k[1]) / (k[2] - k[1]), 0, 1),
                pts = v
                  .map((y, i) => `${2 + (i / 6) * 116},${18 - (hi > lo ? (y - lo) / (hi - lo) : 0.5) * 14}`)
                  .join(' ');
              return (
                <div key={k[0]} className="mrow">
                  <span>{k[3]}</span>
                  <span className="row" style={{ gap: 8 }}>
                    <svg width="120" height="22" aria-hidden>
                      <polyline points={pts} fill="none" stroke="var(--blue)" strokeWidth="1.5" />
                      <circle cx={2 + cur * 116} cy={11} r="2.5" fill="var(--amber)" />
                    </svg>
                    {lo.toFixed(1)}–{hi.toFixed(1)}
                  </span>
                </div>
              );
            })}
          </Card>
        )}
      </div>
    </>
  );
}

// ------------------------------------------------------------------ 2. Bayesian optimisation
function Bayes() {
  const bo = useMl((s) => s.bo);
  const useBo = useMl((s) => s.useBo);
  const S = useDesign((s) => s.params);
  const [n, setN] = useState(15);
  const keys = bo ? bo.keys : mlParams(S);
  const diff = bo ? changedKeys(bo.P[bo.bi]) : [];
  const [ix, setIx] = useState(0);
  const [iy, setIy] = useState(1);
  const [note, setNote] = useState(
    'Gaussian process with RBF kernel and Expected Improvement over the same composite score as Optimize (heat, wind, runoff, aesthetics, image match).',
  );
  const run = async () => {
    const out = await runJob('Bayesian optimisation', { kind: 'bo', nIt: clamp(n || 15, 3, 60) }, { apply: false });
    if (out?.bo) {
      useMl.getState().set({ bo: out.bo });
      const b = out.bo;
      setNote(
        (b.bi === 0 ? 'No tried design beat yours. ' : '') +
          `Best score ${b.y[b.bi].toFixed(3)} after ${b.y.length} physics evaluations (9 initial + ${b.nIt} guided). GP length-scale ${b.model.ls}, noise ${b.model.nz}. The GP only proposes points; every score comes from the physics model.`,
      );
    }
  };
  const empty = (g: CanvasRenderingContext2D) => (
    (g.fillStyle = T.mut), g.fillText('Run the optimisation first.', 10, 24)
  );
  const slice = useChart(
    230,
    (g, W) => {
      if (!bo) return empty(g);
      const x0 = 44,
        x1 = W - 12,
        y0 = 12,
        y1 = 190,
        sc = bo.y,
        mn = Math.min(...sc),
        mxv = Math.max(...sc),
        rng = Math.max(mxv - mn, 1e-6),
        Y = (v: number) => y1 - ((v - (mn - 0.15 * rng)) / (1.3 * rng)) * (y1 - y0),
        Xp = (u: number) => x0 + u * (x1 - x0),
        bu = bo.X[bo.bi],
        cl = (v: number) => clamp(v, mn - 0.15 * rng, mxv + 0.15 * rng);
      frame(g, x0, y0, x1, y1, `${keys[ix][3]} (${keys[ix][1]}–${keys[ix][2]})`, 'score', T.line, T.mut);
      const pts: { u: number; mu: number; sd: number }[] = [];
      for (let t = 0; t <= 60; t++) {
        const u = bu.slice();
        u[ix] = t / 60;
        pts.push({ u: t / 60, ...gpPred(bo.model, u) });
      }
      g.fillStyle = 'rgba(127,168,255,.18)';
      g.beginPath();
      pts.forEach((p, i) =>
        i ? g.lineTo(Xp(p.u), Y(cl(p.mu + 2 * p.sd))) : g.moveTo(Xp(p.u), Y(cl(p.mu + 2 * p.sd))),
      );
      for (let i = pts.length - 1; i >= 0; i--) g.lineTo(Xp(pts[i].u), Y(cl(pts[i].mu - 2 * pts[i].sd)));
      g.fill();
      g.strokeStyle = T.blue;
      g.lineWidth = 2;
      g.beginPath();
      pts.forEach((p, i) => (i ? g.lineTo(Xp(p.u), Y(cl(p.mu))) : g.moveTo(Xp(p.u), Y(cl(p.mu)))));
      g.stroke();
      g.lineWidth = 1;
      bo.X.forEach((u, i) => {
        g.fillStyle = T.mut;
        g.beginPath();
        g.arc(Xp(u[ix]), Y(sc[i]), 3, 0, 7);
        g.fill();
      });
      g.strokeStyle = T.amber;
      g.setLineDash([4, 3]);
      g.beginPath();
      g.moveTo(Xp(bo.nextU[ix]), y0);
      g.lineTo(Xp(bo.nextU[ix]), y1);
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = T.amber;
      g.fillText('next EI point', Xp(bo.nextU[ix]) + 4, y0 + 10);
    },
    [bo, ix],
  );
  const cont = useChart(
    260,
    (g, W) => {
      if (!bo) return empty(g);
      const gx0 = 44,
        gx1 = Math.min(W - 12, gx0 + 300),
        gy0 = 12,
        gy1 = 222,
        N = 34,
        bu = bo.X[bo.bi],
        grid: number[] = [];
      let gl = 1e9,
        gh = -1e9;
      frame(g, gx0, gy0, gx1, gy1, keys[ix][3] || '', keys[iy][3] || '', T.line, T.mut);
      for (let j = 0; j < N; j++)
        for (let i = 0; i < N; i++) {
          const u = bu.slice();
          u[ix] = i / (N - 1);
          u[iy] = 1 - j / (N - 1);
          const v = gpPred(bo.model, u).mu;
          grid.push(v);
          gl = Math.min(gl, v);
          gh = Math.max(gh, v);
        }
      for (let j = 0; j < N; j++)
        for (let i = 0; i < N; i++) {
          g.fillStyle = seqCol((grid[j * N + i] - gl) / Math.max(gh - gl, 1e-6));
          g.fillRect(
            gx0 + (i * (gx1 - gx0)) / N,
            gy0 + (j * (gy1 - gy0)) / N,
            (gx1 - gx0) / N + 1,
            (gy1 - gy0) / N + 1,
          );
        }
      bo.X.forEach((u) => {
        g.fillStyle = '#fff';
        g.beginPath();
        g.arc(gx0 + u[ix] * (gx1 - gx0), gy0 + (1 - u[iy]) * (gy1 - gy0), 3, 0, 7);
        g.fill();
      });
      const nx = gx0 + bo.nextU[ix] * (gx1 - gx0),
        ny = gy0 + (1 - bo.nextU[iy]) * (gy1 - gy0);
      g.strokeStyle = '#fff';
      g.lineWidth = 2.5;
      g.beginPath();
      g.moveTo(nx - 7, ny);
      g.lineTo(nx + 7, ny);
      g.moveTo(nx, ny - 7);
      g.lineTo(nx, ny + 7);
      g.stroke();
    },
    [bo, ix, iy],
  );
  const conv = useChart(
    200,
    (g, W) => {
      if (!bo) return empty(g);
      frame(g, 44, 12, W - 12, 160, 'evaluation #', 'score', T.line, T.mut);
      const sc = bo.y,
        n2 = sc.length,
        lo = Math.min(...sc),
        hi = Math.max(...sc),
        Yc = (v: number) => 160 - ((v - lo) / Math.max(hi - lo, 1e-6)) * 148,
        Xc = (i: number) => 44 + (i / (n2 - 1)) * (W - 56);
      sc.forEach((v, i) => {
        g.fillStyle = T.mut;
        g.beginPath();
        g.arc(Xc(i), Yc(v), 2.5, 0, 7);
        g.fill();
      });
      g.strokeStyle = T.green;
      g.lineWidth = 2;
      g.beginPath();
      bo.hist.forEach((v, i) => (i ? g.lineTo(Xc(i), Yc(v)) : g.moveTo(Xc(i), Yc(v))));
      g.stroke();
      g.fillStyle = T.mut;
      g.fillText('green = best so far · dots = each evaluation (first 9 are the initial design)', 44, 190);
    },
    [bo],
  );
  return (
    <>
      <div className="row" style={{ marginBottom: 12 }}>
        <button type="button" className="btn primary" onClick={() => void run()}>
          Run Bayesian optimisation
        </button>
        <Stepper inline label="Iterations" value={n} min={3} max={60} onChange={(v) => setN(v ?? 15)} />
        <button
          type="button"
          className="btn"
          disabled={!bo || !diff.length}
          title={
            bo && !diff.length
              ? bo.bi === 0
                ? 'The design you started from scored highest, so there is nothing to apply'
                : 'The best design is already applied'
              : undefined
          }
          onClick={() => {
            if (!bo) return;
            const msg = applyFromInsights('Bayesian best design', bo.P[bo.bi]);
            if (msg) setNote(`${msg} Score ${bo.y[0].toFixed(3)} → ${bo.y[bo.bi].toFixed(3)}.`);
          }}
        >
          {bo && !diff.length ? (bo.bi === 0 ? 'Current design is best' : 'Best design applied') : 'Apply best design'}
        </button>
        <Check
          label="Use GP-BO inside Optimize, Fit kinetic and Match image"
          checked={useBo}
          onChange={(v) => useMl.getState().set({ useBo: v })}
        />
      </div>
      <div className="row">
        <div style={{ width: 220 }}>
          <Select label="x" value={ix} options={keys.map((k, i) => [i, k[3] || k[0]] as const)} onChange={setIx} />
        </div>
        <div style={{ width: 220 }}>
          <Select label="y" value={iy} options={keys.map((k, i) => [i, k[3] || k[0]] as const)} onChange={setIy} />
        </div>
      </div>
      <p className="note">{note}</p>
      <div className="ml-grid" style={{ marginTop: 12 }}>
        <Card title="Response curve with uncertainty band" small>
          <div ref={slice.box}>
            <canvas ref={slice.cv} role="img" aria-label="GP mean and ±2σ band along the selected parameter" />
          </div>
        </Card>
        <Card title="2D contour of the GP mean" small>
          <div ref={cont.box}>
            <canvas ref={cont.cv} role="img" aria-label="GP mean over two parameters" />
          </div>
        </Card>
        <Card title="Convergence" small>
          <div ref={conv.box}>
            <canvas ref={conv.cv} role="img" aria-label={bo ? `Best score ${bo.y[bo.bi].toFixed(3)}` : 'No run yet'} />
          </div>
        </Card>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ 3. PCA
function Pca() {
  const pca = useMl((s) => s.pca);
  const doe = useMl((s) => s.doe);
  const variants = useLibrary((s) => s.variants);
  const [k, setK] = useState(3);
  const [incl, setIncl] = useState(false);
  const [hov, setHov] = useState(-1);
  // point positions survive renders that skip the redraw (hover, unrelated state)
  const pos = useRef<[number, number][]>([]);
  const run = () => {
    const seed = useMl.getState().seed;
    const items = pcaItems(variants, doe?.rows || [], incl, useDesign.getState().params);
    const res = pcaRun(items, k, seed != null ? mulberry32(seed) : Math.random);
    if (!res)
      useUi
        .getState()
        .toast(
          'Save at least 4 variants, or run the sensitivity analysis first (its 60 samples count as virtual variants).',
          'warn',
        );
    useMl.getState().set({ pca: res });
  };
  // a saved variant opens as it was saved; a sensitivity sample applies only the parameters it varied
  const openItem = (it: (typeof pca & object)['items'][number]) => {
    if (it.patch) return void applyFromInsights(it.name, it.patch);
    const i = it.lib ?? -1;
    if (variants[i]?.name === it.name) return openVariant(i);
    useUi.getState().toast(`${it.name} is no longer in the library. Run the analysis again.`, 'warn');
  };
  const sc = useChart(
    300,
    (g, W) => {
      if (!pca) return void ((g.fillStyle = T.mut), g.fillText('Not enough variants.', 10, 24));
      const x0 = 44,
        x1 = W - 14,
        y0 = 12,
        y1 = 260;
      frame(g, x0, y0, x1, y1, 'PC1', 'PC2', T.line, T.mut);
      const xs = pca.pc.map((p) => p[0]),
        ys = pca.pc.map((p) => p[1]),
        lx = Math.min(...xs),
        hx = Math.max(...xs),
        ly = Math.min(...ys),
        hy = Math.max(...ys),
        X = (v: number) => x0 + 8 + ((v - lx) / Math.max(hx - lx, 1e-6)) * (x1 - x0 - 16),
        Y = (v: number) => y1 - 8 - ((v - ly) / Math.max(hy - ly, 1e-6)) * (y1 - y0 - 16);
      pos.current = [];
      pca.pc.forEach((p, i) => {
        pos.current[i] = [X(p[0]), Y(p[1])];
        g.fillStyle = CLUSTER[pca.asg[i] % CLUSTER.length];
        g.beginPath();
        g.arc(X(p[0]), Y(p[1]), i === hov ? 5 : 3, 0, 7);
        g.fill();
      });
    },
    [pca, hov],
  );
  const load = useChart(
    Math.max(200, (pca?.cols.length || 8) * 16 + 30),
    (g, W, H) => {
      if (!pca) return;
      const l1 = pca.loadings(0),
        l2 = pca.loadings(1),
        ln = pca.cols
          .map((c, i) => ({ n: c.n, a: l1[i], b: l2[i] }))
          .sort((p, q) => Math.abs(q.a) + Math.abs(q.b) - Math.abs(p.a) - Math.abs(p.b)),
        mid = W / 2 + 30;
      g.strokeStyle = T.line;
      g.beginPath();
      g.moveTo(mid, 6);
      g.lineTo(mid, H - 14);
      g.stroke();
      ln.forEach((it, i) => {
        const y = 10 + i * 16;
        g.fillStyle = T.ink;
        g.fillText(it.n, 6, y + 9);
        g.fillStyle = T.blue;
        g.fillRect(it.a >= 0 ? mid : mid + it.a * (W / 2 - 60), y, Math.abs(it.a) * (W / 2 - 60), 6);
        g.fillStyle = T.green;
        g.fillRect(it.b >= 0 ? mid : mid + it.b * (W / 2 - 60), y + 7, Math.abs(it.b) * (W / 2 - 60), 6);
      });
    },
    [pca],
  );
  const tot = pca ? pca.tot : 1;
  return (
    <>
      <div className="row" style={{ marginBottom: 12 }}>
        <button type="button" className="btn primary" onClick={run}>
          Analyse saved variants
        </button>
        <Stepper inline label="Clusters k" value={k} min={2} max={6} onChange={(v) => setK(v ?? 3)} />
        <Check label="Include sensitivity samples as virtual variants" checked={incl} onChange={setIncl} />
      </div>
      <p className="note">
        {pca
          ? `${pca.items.length} variants, ${pca.cols.length} features (standardized). PC1 explains ${((100 * pca.E.vals[pca.ord[0]]) / tot).toFixed(0)}% of variance, PC2 ${((100 * pca.E.vals[pca.ord[1]]) / tot).toFixed(0)}%. k-means with k=${pca.k} runs on the first three components. Groups are similarity labels, not quality scores. Click a point to open that variant.`
          : 'PCA (eigen-decomposition of the correlation matrix) followed by k-means, on the variants in your library. Click a point to open that variant.'}
      </p>
      <div className="ml-grid" style={{ marginTop: 12 }}>
        <Card title="PC1 vs PC2" small>
          <div ref={sc.box} style={{ position: 'relative' }}>
            <canvas
              ref={sc.cv}
              role="img"
              aria-label="Variants projected on the first two principal components, coloured by cluster"
              style={{ cursor: pca && hov >= 0 ? 'pointer' : undefined }}
              onClick={() => pca && hov >= 0 && openItem(pca.items[hov])}
              onMouseMove={(e) => {
                const r = e.currentTarget.getBoundingClientRect(),
                  x = e.clientX - r.left,
                  y = e.clientY - r.top;
                let bi = -1,
                  bd = 100;
                pos.current.forEach((q, i) => {
                  const dd = (q[0] - x) ** 2 + (q[1] - y) ** 2;
                  if (dd < bd) {
                    bd = dd;
                    bi = i;
                  }
                });
                setHov(bi);
              }}
              onMouseLeave={() => setHov(-1)}
            />
            {pca && hov >= 0 && pos.current[hov] && (
              <div
                className="tip"
                style={{ left: Math.min(pos.current[hov][0] + 8, sc.w - 200), top: pos.current[hov][1] - 52 }}
              >
                {pca.items[hov].name}
                <br />
                OTTV {(+(pca.items[hov].m.ottv as number)).toFixed(1)} · sDA{' '}
                {(+(pca.items[hov].m.sDA as number)).toFixed(0)}%
                <br />
                <span className="note">{pca.items[hov].lib != null ? 'Click to open' : 'Click to apply'}</span>
                <img
                  src={thumbUrl(pca.items[hov].P)}
                  alt=""
                  width={120}
                  style={{ display: 'block', marginTop: 4, borderRadius: 4 }}
                />
              </div>
            )}
          </div>
        </Card>
        <Card title="PCA loadings" small>
          <div ref={load.box}>
            <canvas ref={load.cv} role="img" aria-label="Feature loadings on PC1 (blue) and PC2 (green)" />
          </div>
          <div className="legend-row">
            <span>
              <i style={{ background: T.blue }} /> PC1
            </span>
            <span>
              <i style={{ background: T.green }} /> PC2
            </span>
          </div>
        </Card>
      </div>
      {pca && (
        <div className="cols-3" style={{ marginTop: 16 }}>
          {Array.from({ length: pca.k }, (_v, j) => {
            const idx = pca.asg.map((a, i) => (a === j ? i : -1)).filter((i) => i >= 0);
            if (!idx.length) return null;
            const cnt: Record<string, number> = {};
            idx.forEach((i) => {
              const m = String(pca.items[i].P.motif || '?');
              cnt[m] = (cnt[m] || 0) + 1;
            });
            const top = Object.entries(cnt).sort((p, q) => q[1] - p[1])[0];
            const avg = (k2: string) => mean(idx.map((i) => +(pca.items[i].m[k2] as number)));
            const cen = [0, 1, 2].map((d) => mean(idx.map((i) => pca.pc[i][d])));
            const rep = idx.reduce<{ i: number; dd: number } | null>((b, i) => {
              const dd = pca.pc[i].reduce((s2, v, d) => s2 + (v - cen[d]) ** 2, 0);
              return !b || dd < b.dd ? { i, dd } : b;
            }, null)!.i;
            return (
              <Card
                key={j}
                small
                title={
                  <span
                    style={{ color: CLUSTER[j % CLUSTER.length] }}
                  >{`Cluster ${j + 1} · ${idx.length} variants`}</span>
                }
              >
                <p className="note">
                  Mean OTTV {avg('ottv').toFixed(1)} · sDA {avg('sDA').toFixed(0)}% · cost $
                  {Math.round(avg('cost')).toLocaleString('en-US')}. Most common motif:{' '}
                  {top
                    ? MOTIFS[top[0] as keyof typeof MOTIFS]
                      ? MOTIFS[top[0] as keyof typeof MOTIFS][0]
                      : top[0]
                    : '–'}{' '}
                  ({top ? top[1] : 0}). Representative: {pca.items[rep].name}.
                </p>
                <img
                  src={thumbUrl(pca.items[rep].P)}
                  alt={'Elevation of ' + pca.items[rep].name}
                  width={120}
                  style={{ borderRadius: 8, marginTop: 8 }}
                />
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}

// ------------------------------------------------------------------ 4. NSGA-II
function Nsga() {
  const ns = useMl((s) => s.nsga);
  const [xm, setXm] = useState<MetricKey>('ottv');
  const [ym, setYm] = useState<MetricKey>('sDA');
  const [cm, setCm] = useState<MetricKey>('cost');
  const [w, setW] = useState({ e: 50, d: 50, c: 50 });
  const [rot, setRot] = useState(35);
  const [note, setNote] = useState(
    'Multi-objective genetic search (NSGA-II): energy (OTTV), daylight (sDA), cost. Click a point to put it on the facade.',
  );
  // point positions survive renders that skip the redraw (hover, unrelated state)
  const pos = useRef<[number, number][]>([]);
  const run = async () => {
    const out = await runJob('NSGA-II', { kind: 'nsga' }, { apply: false });
    if (out?.nsga) {
      useMl.getState().set({ nsga: { ...out.nsga, sel: -1 } });
      setNote(
        `${out.nsga.front.length} non-dominated designs (energy = OTTV ↓, daylight = sDA ↑, cost ↓). Click a point to apply it. All values come from the physics model; NSGA-II only searches.`,
      );
    }
  };
  const best = ns ? nsBest(ns.front, w.e, w.d, w.c) : -1;
  const bi = ns && best >= 0 ? ns.pop.indexOf(ns.front[best]) : -1;
  const apply = (i: number) => {
    if (!ns || i < 0) return;
    const m = ns.pop[i].m,
      msg = applyFromInsights('Pareto design', ns.pop[i].p);
    useMl.getState().set({ nsga: { ...ns, sel: i } });
    if (msg)
      setNote(
        `${msg} Predicted OTTV ${m.ottv.toFixed(1)} W/m², sDA ${m.sDA.toFixed(0)} %, cost ${Math.round(m.cost).toLocaleString()}.`,
      );
  };
  const lbl = (k: MetricKey) => MET.find((m) => m[0] === k)![1];
  const c2d = useChart(
    280,
    (g, W) => {
      if (!ns) return void ((g.fillStyle = T.mut), g.fillText('Run NSGA-II first.', 10, 24));
      const x0 = 48,
        x1 = W - 14,
        y0 = 12,
        y1 = 236,
        vals = (k: MetricKey) => ns.pop.map((p) => p.m[k]),
        r = (a: number[]) => [Math.min(...a), Math.max(...a)],
        [ax0, ax1] = r(vals(xm)),
        [ay0, ay1] = r(vals(ym)),
        [ac0, ac1] = r(vals(cm)),
        X = (v: number) => x0 + 8 + ((v - ax0) / Math.max(ax1 - ax0, 1e-6)) * (x1 - x0 - 16),
        Y = (v: number) => y1 - 8 - ((v - ay0) / Math.max(ay1 - ay0, 1e-6)) * (y1 - y0 - 16);
      frame(g, x0, y0, x1, y1, lbl(xm), lbl(ym), T.line, T.mut);
      pos.current = [];
      ns.pop.forEach((p, i) => {
        pos.current[i] = [X(p.m[xm]), Y(p.m[ym])];
        g.fillStyle = p.rank === 0 ? T.blue : seqCol((p.m[cm] - ac0) / Math.max(ac1 - ac0, 1e-6));
        g.globalAlpha = p.rank === 0 ? 1 : 0.45;
        g.beginPath();
        g.arc(pos.current[i][0], pos.current[i][1], p.rank === 0 ? 5 : 3, 0, 7);
        g.fill();
        g.globalAlpha = 1;
      });
      if (bi >= 0) {
        g.fillStyle = T.amber;
        g.font = `16px ${T.font}`;
        g.fillText('★', pos.current[bi][0] - 6, pos.current[bi][1] - 8);
        g.font = `11px ${T.font}`;
      }
      if (ns.sel >= 0) {
        g.strokeStyle = T.ink;
        g.lineWidth = 2;
        g.beginPath();
        g.arc(pos.current[ns.sel][0], pos.current[ns.sel][1], 8, 0, 7);
        g.stroke();
      }
    },
    [ns, xm, ym, cm, w],
  );
  const c3d = useChart(
    280,
    (g, W) => {
      if (!ns) return;
      const yaw = (rot * Math.PI) / 180,
        pit = 0.45,
        cx = W / 2,
        cy = 150,
        sc = 95,
        r = (a: number[]) => [Math.min(...a), Math.max(...a)],
        nz = (v: number, a: number[]) => (v - a[0]) / Math.max(a[1] - a[0], 1e-6) - 0.5,
        ra = [r(ns.pop.map((p) => p.m.ottv)), r(ns.pop.map((p) => p.m.sDA)), r(ns.pop.map((p) => p.m.cost))];
      const prj = (q: number[]) => {
        const x1_ = q[0] * Math.cos(yaw) - q[2] * Math.sin(yaw),
          z1 = q[0] * Math.sin(yaw) + q[2] * Math.cos(yaw),
          y1_ = q[1] * Math.cos(pit) - z1 * Math.sin(pit),
          z2 = q[1] * Math.sin(pit) + z1 * Math.cos(pit);
        return [cx + x1_ * sc * 1.6, cy + y1_ * sc * 1.4, z2];
      };
      g.strokeStyle = T.line;
      (
        [
          [
            [-0.5, -0.5, -0.5],
            [0.5, -0.5, -0.5],
          ],
          [
            [-0.5, -0.5, -0.5],
            [-0.5, 0.5, -0.5],
          ],
          [
            [-0.5, -0.5, -0.5],
            [-0.5, -0.5, 0.5],
          ],
        ] as number[][][]
      ).forEach(([a, b], i) => {
        const A = prj(a),
          B1 = prj(b);
        g.beginPath();
        g.moveTo(A[0], A[1]);
        g.lineTo(B1[0], B1[1]);
        g.stroke();
        g.fillStyle = T.mut;
        g.fillText(['OTTV →', 'sDA ↓ (up = better)', 'cost →'][i], B1[0] + 3, B1[1] + 3);
      });
      ns.pop
        .map((p) => ({ p, q: prj([nz(p.m.ottv, ra[0]), -nz(p.m.sDA, ra[1]), nz(p.m.cost, ra[2])]) }))
        .sort((a, b) => a.q[2] - b.q[2])
        .forEach((o) => {
          g.fillStyle = o.p.rank === 0 ? T.blue : T.mut;
          g.globalAlpha = o.p.rank === 0 ? 1 : 0.4;
          g.beginPath();
          g.arc(o.q[0], o.q[1], o.p.rank === 0 ? 5 : 3, 0, 7);
          g.fill();
          g.globalAlpha = 1;
        });
    },
    [ns, rot],
  );
  const M = useResult((s) => s.M);
  const rad = useChart(
    280,
    (g, W, H) => {
      if (!ns || !M) return;
      const ax = ['Energy saving', 'Daylight (sDA)', 'Low glare', 'Low cost', 'Low wind load', 'Aesthetics'],
        mc = Math.max(...ns.pop.map((p) => p.m.cost), ns.cur.cost),
        vec = (m: { red: number; sDA: number; ASE: number; cost: number; load: number; aes: number }) => [
          clamp(m.red / 70, 0, 1),
          clamp(m.sDA / 100, 0, 1),
          clamp(1 - m.ASE / 100, 0, 1),
          clamp(1 - m.cost / mc, 0, 1),
          clamp(1 - m.load / 2.5, 0, 1),
          clamp(m.aes, 0, 1),
        ],
        Rr = 100,
        rx = W / 2,
        ry = 142;
      g.strokeStyle = T.line;
      [0.25, 0.5, 0.75, 1].forEach((f) => {
        g.beginPath();
        ax.forEach((_t, i) => {
          const a = (i / 6) * 2 * Math.PI - Math.PI / 2;
          if (i) g.lineTo(rx + Math.cos(a) * Rr * f, ry + Math.sin(a) * Rr * f);
          else g.moveTo(rx + Math.cos(a) * Rr * f, ry + Math.sin(a) * Rr * f);
        });
        g.closePath();
        g.stroke();
      });
      ax.forEach((t, i) => {
        const a = (i / 6) * 2 * Math.PI - Math.PI / 2;
        g.fillStyle = T.ink;
        g.fillText(
          t,
          rx + Math.cos(a) * (Rr + 8) - (Math.cos(a) < -0.1 ? g.measureText(t).width : 0),
          ry + Math.sin(a) * (Rr + 14),
        );
      });
      const polyR = (v: number[], col: string, fill: boolean) => {
        g.beginPath();
        v.forEach((x, i) => {
          const a = (i / 6) * 2 * Math.PI - Math.PI / 2;
          if (i) g.lineTo(rx + Math.cos(a) * Rr * x, ry + Math.sin(a) * Rr * x);
          else g.moveTo(rx + Math.cos(a) * Rr * x, ry + Math.sin(a) * Rr * x);
        });
        g.closePath();
        g.strokeStyle = col;
        g.lineWidth = 2;
        g.stroke();
        g.lineWidth = 1;
        if (fill) {
          g.globalAlpha = 0.18;
          g.fillStyle = col;
          g.fill();
          g.globalAlpha = 1;
        }
      };
      polyR(vec(ns.cur), T.mut, false);
      const sm = ns.sel >= 0 ? ns.pop[ns.sel] : bi >= 0 ? ns.pop[bi] : null;
      if (sm) polyR(vec(sm.m), T.blue, true);
      g.fillStyle = T.mut;
      g.fillText(
        'grey = current design · blue = ' + (ns.sel >= 0 ? 'selected' : 'best-for-weights') + ' Pareto design',
        10,
        H - 8,
      );
    },
    [ns, w, bi, M],
  );
  return (
    <>
      <div className="row" style={{ marginBottom: 12 }}>
        <button type="button" className="btn primary" onClick={() => void run()}>
          Run NSGA-II
        </button>
        {(
          [
            ['x', xm, setXm],
            ['y', ym, setYm],
            ['Colour', cm, setCm],
          ] as const
        ).map(([l, v, f]) => (
          <div key={l} style={{ width: 180 }}>
            <Select label={l} value={v} options={metricOptions} onChange={f} />
          </div>
        ))}
      </div>
      <div className="cols-3">
        {(
          [
            ['e', 'Preference: energy'],
            ['d', 'Preference: daylight'],
            ['c', 'Preference: low cost'],
          ] as const
        ).map(([k, l]) => (
          <div key={k} className="field">
            <label className="field-label">
              <span>{l}</span>
              <span className="val">{w[k]}</span>
            </label>
            <input
              type="range"
              min={0}
              max={100}
              value={w[k]}
              aria-label={l}
              style={{ ['--pct' as string]: w[k] + '%' }}
              onChange={(e) => setW({ ...w, [k]: +e.target.value })}
            />
          </div>
        ))}
      </div>
      <div className="row" style={{ marginTop: 8 }}>
        <button type="button" className="btn" disabled={bi < 0} onClick={() => apply(bi)}>
          Apply best for these weights
        </button>
      </div>
      <p className="note">{note}</p>
      <div className="ml-grid" style={{ marginTop: 12 }}>
        <Card title="Pareto scatter (2D)" small>
          <div ref={c2d.box}>
            <canvas
              ref={c2d.cv}
              style={{ cursor: 'pointer' }}
              role="img"
              aria-label={ns ? `${ns.front.length} non-dominated designs` : 'No run yet'}
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect(),
                  x = e.clientX - r.left,
                  y = e.clientY - r.top;
                let b = -1,
                  bd = 14 * 14;
                pos.current.forEach((q, i) => {
                  const dd = (q[0] - x) ** 2 + (q[1] - y) ** 2;
                  if (dd < bd) {
                    bd = dd;
                    b = i;
                  }
                });
                apply(b);
              }}
            />
          </div>
          <p className="note">Blue = Pareto front · ★ = best for the weights · colour of other points = {lbl(cm)}.</p>
        </Card>
        <Card title="3D view (OTTV · sDA · cost)" small>
          <div ref={c3d.box}>
            <canvas ref={c3d.cv} role="img" aria-label="Population in OTTV, sDA and cost space" />
          </div>
          <div className="field">
            <label className="field-label">
              <span>Rotate</span>
              <span className="val">{rot}°</span>
            </label>
            <input
              type="range"
              min={0}
              max={360}
              value={rot}
              aria-label="Rotate"
              style={{ ['--pct' as string]: (rot / 360) * 100 + '%' }}
              onChange={(e) => setRot(+e.target.value)}
            />
          </div>
        </Card>
        <Card title="Radar: current vs selected" small>
          <div ref={rad.box}>
            <canvas ref={rad.cv} role="img" aria-label="Six-axis comparison of the current and selected design" />
          </div>
        </Card>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ 5. KNN
function Knn() {
  const knn = useMl((s) => s.knn);
  const S = useDesign((s) => s.params);
  const [k, setK] = useState(4);
  const run = async () => {
    const out = await runJob('Finding similar climates', { kind: 'knn', k }, { apply: false });
    if (out?.knn) useMl.getState().set({ knn: out.knn });
  };
  const map = useChart(
    230,
    (g, W, H) => {
      g.fillStyle = 'rgba(127,168,255,.08)';
      g.fillRect(0, 0, W, H);
      g.strokeStyle = T.line;
      for (let lo = -150; lo <= 150; lo += 30) {
        g.beginPath();
        g.moveTo(((lo + 180) / 360) * W, 0);
        g.lineTo(((lo + 180) / 360) * W, H);
        g.stroke();
      }
      for (let la = -60; la <= 60; la += 30) {
        g.beginPath();
        g.moveTo(0, ((90 - la) / 180) * H);
        g.lineTo(W, ((90 - la) / 180) * H);
        g.stroke();
      }
      if (!knn) return void ((g.fillStyle = T.mut), g.fillText('Run the analysis first.', 10, 24));
      const P = (i: number) => [((CITIES[i][2] + 180) / 360) * W, ((90 - CITIES[i][1]) / 180) * H];
      knn.rows.forEach((r) => {
        const p = P(r.i),
          nb = knn.nb.some((x) => x.i === r.i);
        g.fillStyle = seqCol(r.sim / 100);
        g.beginPath();
        g.arc(p[0], p[1], nb ? 7 : 4, 0, 7);
        g.fill();
        if (nb) {
          g.strokeStyle = T.ink;
          g.stroke();
          g.fillStyle = T.ink;
          g.fillText(r.n, p[0] + 8, p[1] + 3);
        }
      });
      const cp = [((S.lon + 180) / 360) * W, ((90 - S.lat) / 180) * H];
      g.fillStyle = T.red;
      g.beginPath();
      g.arc(cp[0], cp[1], 6, 0, 7);
      g.fill();
      g.fillStyle = T.ink;
      g.fillText('your site', cp[0] + 8, cp[1] - 6);
    },
    [knn, S.lat, S.lon],
  );
  return (
    <>
      <div className="row" style={{ marginBottom: 12 }}>
        <button type="button" className="btn primary" onClick={() => void run()}>
          Find similar climates
        </button>
        <Stepper inline label="Neighbours" value={k} min={3} max={5} onChange={(v) => setK(v ?? 3)} />
        <button
          type="button"
          className="btn"
          disabled={!knn}
          onClick={() => knn && applyFromInsights('Climate suggestion', { motif: knn.sm, open: knn.so })}
        >
          Apply suggestion
        </button>
      </div>
      <p className="note">
        {knn
          ? `Suggestion from ${knn.nb.length} nearest climates (similarity-weighted vote): ${MOTIFS[knn.sm][0]}, open area ${knn.so}%. A starting point; the physics model for your own site stays the reference.`
          : 'K-nearest neighbours over the 28 built-in cities (latitude, solar resource, wind). Each neighbour gets a quick physics search for its best motif and opening.'}
      </p>
      <div className="ml-grid" style={{ marginTop: 12 }}>
        <Card title="Climate similarity map" small>
          <div ref={map.box}>
            <canvas
              ref={map.cv}
              role="img"
              aria-label={knn ? 'Nearest climates: ' + knn.nb.map((r) => r.n).join(', ') : 'Map of the 28 cities'}
            />
          </div>
        </Card>
        {knn && (
          <Card title="Nearest neighbours" small>
            {knn.nb.map((r) => (
              <div key={r.i} style={{ marginBottom: 8 }}>
                <div className="mrow">
                  <span>{r.n}</span>
                  <span>
                    {r.sim.toFixed(0)}% similar · {MOTIFS[r.motif!][0]} · open {r.open}%
                  </span>
                </div>
                <div className="bar">
                  <i style={{ width: r.sim + '%' }} />
                </div>
              </div>
            ))}
            <table style={{ marginTop: 12 }}>
              <thead>
                <tr>
                  <th />
                  <th>Current</th>
                  <th>Suggested</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Motif</td>
                  <td>{MOTIFS[S.motif][0]}</td>
                  <td>{MOTIFS[knn.sm][0]}</td>
                </tr>
                <tr>
                  <td>Open area</td>
                  <td>{S.open}%</td>
                  <td>{knn.so}%</td>
                </tr>
              </tbody>
            </table>
          </Card>
        )}
      </div>
    </>
  );
}

// ------------------------------------------------------------------ 6. GMM
function Gmm() {
  const gmm = useMl((s) => s.gmm);
  const img = useDesign((s) => s.params.img);
  const segk = useDesign((s) => s.params.segk);
  const run = () => {
    if (!img)
      return useUi.getState().toast('Load an image in Motif library → Image input and press Generate first.', 'warn');
    useMl.getState().set({ gmm: gmmRun(img.L, img.w, img.h, segk) });
  };
  const applyK = (K: Float32Array, rematch: boolean) => {
    if (!img) return;
    record();
    const S = useDesign.getState().params;
    const tmp = { ...S, img: { ...img, K } };
    analyzeImage(tmp);
    useDesign.getState().set({ img: tmp.img });
    useUi
      .getState()
      .toast(
        rematch
          ? 'Image zones replaced by the GMM clusters; the facade is being re-matched to them.'
          : 'Back to the k-means image zones; the facade pattern follows them again.',
      );
    if (rematch) void rematchImage();
  };
  const ov = useChart(
    img && gmm ? Math.round(Math.min(380, 380) * (gmm.h / gmm.w)) + 22 : 60,
    (g, W) => {
      if (!img || !gmm) return void ((g.fillStyle = T.mut), g.fillText('No image loaded.', 10, 24));
      const { G, w, h } = gmm,
        sc = Math.min(W, 380) / w;
      const off = document.createElement('canvas');
      off.width = w;
      off.height = h;
      const o = off.getContext('2d')!,
        id = o.createImageData(w, h);
      for (let i = 0; i < w * h; i++) {
        id.data[i * 4] = img.rgb[i * 4];
        id.data[i * 4 + 1] = img.rgb[i * 4 + 1];
        id.data[i * 4 + 2] = img.rgb[i * 4 + 2];
        id.data[i * 4 + 3] = 255;
      }
      o.putImageData(id, 0, 0);
      g.drawImage(off, 0, 0, w * sc, h * sc);
      for (let y = 0; y < h - 1; y++)
        for (let x = 0; x < w - 1; x++) {
          const l = G.lab[y * w + x];
          if (l !== G.lab[y * w + x + 1] || l !== G.lab[(y + 1) * w + x]) {
            g.fillStyle = CLUSTER[l % CLUSTER.length];
            g.fillRect(x * sc, y * sc, Math.max(1.5, sc), Math.max(1.5, sc));
          }
        }
    },
    [gmm, img],
  );
  const hist = useChart(
    150,
    (g, W) => {
      if (!gmm) return;
      const { G, k, w, h } = gmm,
        bins = 9,
        hs = Array.from({ length: k }, () => new Array<number>(bins).fill(0));
      for (let i = 0; i < w * h; i++) hs[G.lab[i]][Math.min(bins - 1, Math.round(gmm.tx[i] * 8))]++;
      const mx = Math.max(...hs.flat(), 1),
        bw = (W - 40) / bins;
      hs.forEach((hh, j) =>
        hh.forEach((v, b) => {
          g.fillStyle = CLUSTER[j % CLUSTER.length];
          const bh = (v / mx) * 100;
          g.fillRect(30 + b * bw + j * (bw / k), 120 - bh, bw / k - 1, bh);
        }),
      );
      g.fillStyle = T.mut;
      g.fillText('local-binary-pattern texture per cluster (0 = flat … 1 = busy)', 30, 142);
    },
    [gmm],
  );
  return (
    <>
      <div className="row" style={{ marginBottom: 12 }}>
        <button type="button" className="btn primary" onClick={run}>
          Run GMM segmentation
        </button>
        <button type="button" className="btn" disabled={!gmm} onClick={() => gmm && applyK(gmmLabelsToK(gmm), true)}>
          Use GMM labels on the facade
        </button>
        <button
          type="button"
          className="btn"
          disabled={!img}
          onClick={() => img && applyK(segmentImage(img.L, segk), false)}
        >
          Back to k-means labels
        </button>
      </div>
      <p className="note">
        {gmm
          ? `Gaussian mixture (EM, diagonal covariance, k=${gmm.k}) on brightness, gradient magnitude (Sobel) and a local-binary-pattern texture measure. It gives soft probabilities and uses texture, so smooth glass and busy cladding separate even at equal brightness.`
          : 'Needs an image generated in Motif library → Image input.'}
      </p>
      <div className="ml-grid" style={{ marginTop: 12 }}>
        <Card title="Boundaries over the image" small>
          <div ref={ov.box}>
            <canvas ref={ov.cv} role="img" aria-label="Cluster boundaries over the image" />
          </div>
        </Card>
        <Card title="Texture histogram per cluster" small>
          <div ref={hist.box}>
            <canvas ref={hist.cv} role="img" aria-label="Texture histogram per cluster" />
          </div>
          {gmm && (
            <div className="legend-row" style={{ marginTop: 8 }}>
              {gmm.G.mu.map((m, j) => (
                <span key={j}>
                  <i style={{ background: CLUSTER[j % CLUSTER.length] }} /> Cluster {j + 1} · mean L {m[0].toFixed(2)}
                </span>
              ))}
            </div>
          )}
        </Card>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ 7. surrogate
function Surrogate() {
  const sur = useMl((s) => s.sur);
  const fast = useMl((s) => s.fast);
  const M = useResult((s) => s.M);
  const S = useDesign((s) => s.params);
  const valid = !!sur && sur.ctx === ctxSig({ ...engine, S });
  const [cmp, setCmp] = useState(false);
  const train = async () => {
    const out = await runJob(
      'Training the fast estimator',
      { kind: 'surrogate', doe: useMl.getState().doe },
      { apply: false },
    );
    if (out?.surrogate) useMl.getState().set({ sur: out.surrogate.sur, doe: out.surrogate.doe });
  };
  const err = useChart(
    150,
    (g, W, H) => {
      if (!sur) return void ((g.fillStyle = T.mut), g.fillText('Train the estimator first.', 10, 24));
      SURM.forEach((k, i) => {
        const e = sur.err[k],
          pc = (e.rmse / Math.max(e.range, 1e-9)) * 100,
          y = 14 + i * 32;
        g.fillStyle = T.ink;
        g.fillText(k + ` (error ±${e.rmse.toFixed(2)})`, 6, y + 12);
        g.fillStyle = T.raised;
        g.beginPath();
        g.roundRect(150, y, W - 170, 16, 8);
        g.fill();
        g.fillStyle = pc < 8 ? T.green : pc < 20 ? T.amber : T.red;
        g.beginPath();
        g.roundRect(150, y, Math.max(8, (W - 170) * Math.min(1, pc / 40)), 16, 8);
        g.fill();
        g.fillStyle = T.page;
        g.fillText(pc.toFixed(1) + '% of range', 156, y + 12);
      });
      g.fillStyle = T.mut;
      g.fillText('leave-one-out RMSE as a share of the metric range (full bar = 40%)', 6, H - 6);
    },
    [sur],
  );
  const p = sur && M ? surPredict(sur, S) : null;
  return (
    <>
      <div className="row" style={{ marginBottom: 12 }}>
        <button type="button" className="btn primary" onClick={() => void train()}>
          Train fast estimator
        </button>
        <button type="button" className="btn" disabled={!valid} onClick={() => setCmp(true)}>
          Compare fast vs full now
        </button>
        <Check
          label="Fast preview while dragging parameter sliders (full simulation on release)"
          checked={fast}
          onChange={(v) => {
            if (v && !sur) return useUi.getState().toast('Train the estimator first.', 'warn');
            useMl.getState().set({ fast: v });
          }}
        />
      </div>
      <p className="note">
        {sur
          ? `Estimator ready (Gaussian-process regression on the physics-model runs, leave-one-out error shown). Valid only for the current motif, material, orientation, location and add-ons${valid ? '' : '. The design changed since training: retrain'}.`
          : 'Gaussian-process regression trained on physics-model runs, used only as a preview. The physics simulation stays the reference.'}
      </p>
      <div className="ml-grid" style={{ marginTop: 12 }}>
        <Card title="Estimator error" small>
          <div ref={err.box}>
            <canvas ref={err.cv} role="img" aria-label="Leave-one-out error per metric" />
          </div>
        </Card>
        {cmp && p && M && valid && (
          <Card title="Fast vs full" small>
            <table>
              <thead>
                <tr>
                  <th>Metric</th>
                  <th className="r">Fast (surrogate)</th>
                  <th className="r">Full (physics)</th>
                  <th className="r">Difference</th>
                </tr>
              </thead>
              <tbody>
                {SURM.map((k) => {
                  const f = { ottv: M.ottv, sDA: M.sDA, ASE: M.ASE, cost: M.cost }[k],
                    d = p[k].v - f;
                  return (
                    <tr key={k}>
                      <td>{k}</td>
                      <td className="r">
                        {p[k].v.toFixed(1)} ±{p[k].e.toFixed(1)}
                      </td>
                      <td className="r">{f.toFixed(1)}</td>
                      <td className="r">
                        <span className={'chip ' + (Math.abs(d) <= p[k].e * 1.5 ? 'good' : 'warn')}>
                          {d >= 0 ? '+' : '−'}
                          {Math.abs(d).toFixed(2)}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        )}
      </div>
    </>
  );
}

// ------------------------------------------------------------------ 8. calibration + outliers
function Calibration() {
  const [txt, setTxt] = useState('');
  const [fit, setFit] = useState<(ReturnType<typeof calFitNumbers> & { x: number[]; y: number[] }) | null>(null);
  const out = useMl((s) => s.outliers);
  const epw = useDesign((s) => s.params.epw);
  const [note, setNote] = useState('');
  const doFit = () => {
    const rows = parseCalibration(txt);
    if (rows.length < 4) {
      setFit(null);
      setNote(
        'Paste at least 4 lines of "model, measured" (for example monthly cooling energy). No measured data is bundled with this tool.',
      );
      return;
    }
    const x = rows.map((r) => r[0]),
      y = rows.map((r) => r[1]),
      c = calFitNumbers(x, y);
    setFit({ ...c, x, y });
    setNote(
      `Calibration measured ≈ ${c.a.toFixed(2)} + ${c.b.toFixed(3)} × model · R² ${c.r2.toFixed(2)} · RMSE ${c.rmse.toFixed(2)} (n=${rows.length}). A slope near 1 and intercept near 0 means the model is unbiased on this data. Ordinary least squares; it does not change any result in the tool.`,
    );
  };
  const sc = useChart(
    260,
    (g, W) => {
      if (!fit) return void ((g.fillStyle = T.mut), g.fillText('No data.', 10, 24));
      frame(g, 46, 12, W - 14, 216, 'model', 'measured', T.line, T.mut);
      const { x, y, a, b } = fit,
        lo = Math.min(...x, ...y),
        hi = Math.max(...x, ...y),
        X = (v: number) => 46 + ((v - lo) / (hi - lo)) * (W - 60),
        Y = (v: number) => 216 - ((v - lo) / (hi - lo)) * 204;
      g.strokeStyle = T.mut;
      g.setLineDash([4, 3]);
      g.beginPath();
      g.moveTo(X(lo), Y(lo));
      g.lineTo(X(hi), Y(hi));
      g.stroke();
      g.setLineDash([]);
      g.strokeStyle = T.amber;
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(X(lo), Y(a + b * lo));
      g.lineTo(X(hi), Y(a + b * hi));
      g.stroke();
      g.lineWidth = 1;
      g.fillStyle = T.blue;
      x.forEach((v, i) => {
        g.beginPath();
        g.arc(X(v), Y(y[i]), 3.5, 0, 7);
        g.fill();
      });
      g.fillStyle = T.mut;
      g.fillText('dashed = perfect (y = x) · amber = fitted calibration', 46, 254);
    },
    [fit],
  );
  const res = useChart(
    200,
    (g, W) => {
      if (!fit) return;
      frame(g, 46, 12, W - 14, 160, 'model', 'residual', T.line, T.mut);
      const { x, res: r } = fit,
        lo = Math.min(...x),
        hi = Math.max(...x),
        X = (v: number) => 46 + ((v - lo) / Math.max(hi - lo, 1e-9)) * (W - 60),
        rl = Math.max(...r.map(Math.abs), 1e-6);
      g.strokeStyle = T.mut;
      g.beginPath();
      g.moveTo(46, 86);
      g.lineTo(W - 14, 86);
      g.stroke();
      g.fillStyle = T.blue;
      x.forEach((v, i) => {
        g.beginPath();
        g.arc(X(v), 86 - (r[i] / rl) * 70, 3.5, 0, 7);
        g.fill();
      });
    },
    [fit],
  );
  const ts = useChart(
    200,
    (g, W) => {
      if (!out)
        return void ((g.fillStyle = T.mut), g.fillText(epw ? 'Press Scan loaded EPW.' : 'No EPW loaded.', 10, 24));
      frame(g, 46, 12, W - 14, 160, 'hour of year', 'GHI (W/m²)', T.line, T.mut);
      const X = out.ghi,
        n = X.length,
        mx = Math.max(...X, 1),
        Xp = (i: number) => 46 + (i / (n - 1)) * (W - 60),
        Yp = (v: number) => 160 - (v / mx) * 148;
      g.strokeStyle = T.blue;
      g.beginPath();
      const step = Math.max(1, Math.floor(n / (W * 1.2)));
      for (let i = 0; i < n; i += step) {
        const m = Math.max(...X.slice(i, i + step));
        if (i) g.lineTo(Xp(i), Yp(m));
        else g.moveTo(Xp(i), Yp(m));
      }
      g.stroke();
      g.fillStyle = T.red;
      out.flags.forEach((f, i) => {
        if (f) {
          g.beginPath();
          g.arc(Xp(i), Yp(X[i]), 3, 0, 7);
          g.fill();
        }
      });
      g.fillStyle = T.mut;
      g.fillText('red dots = flagged hours', 46, 186);
    },
    [out, epw],
  );
  return (
    <div className="ml-grid">
      <Card title="Calibration against measured data" small>
        <label className="sr-only" htmlFor="cal">
          Model and measured pairs
        </label>
        <textarea
          id="cal"
          className="input"
          placeholder={'model, measured\none pair per line (for example monthly cooling kWh)'}
          value={txt}
          onChange={(e) => setTxt(e.target.value)}
        />
        <div className="row" style={{ marginTop: 8 }}>
          <button type="button" className="btn primary" onClick={doFit}>
            Fit calibration
          </button>
        </div>
        <p className="note">{note}</p>
        <div ref={sc.box}>
          <canvas ref={sc.cv} role="img" aria-label="Model vs measured scatter with fitted line" />
        </div>
        <div ref={res.box}>
          <canvas ref={res.cv} role="img" aria-label="Residuals" />
        </div>
      </Card>
      <Card title="EPW outlier detection" small>
        <button
          type="button"
          className="btn primary"
          onClick={async () => {
            if (!epw)
              return useUi
                .getState()
                .toast('Load a .epw weather file (Location & climate) to scan its hourly data.', 'warn');
            const o = await runJob('Scanning the EPW', { kind: 'outliers' }, { apply: false });
            if (o?.outliers) useMl.getState().set({ outliers: o.outliers });
          }}
        >
          Scan loaded EPW
        </button>
        {out && (
          <p className="note">
            {out.n} hourly rows. Isolation forest (60 trees) top 1 % and robust z-score above 3.5 on any of GHI, DNI,
            DHI, dry-bulb and wind: {out.flagged} hours flagged ({out.extreme} rows have |z| above 6). Detection only:
            the data is not modified, and flags are candidates for inspection, not proven errors.
          </p>
        )}
        <div ref={ts.box}>
          <canvas ref={ts.cv} role="img" aria-label={out ? `${out.flagged} flagged hours` : 'No scan yet'} />
        </div>
      </Card>
    </div>
  );
}
