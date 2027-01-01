import {
  Brush,
  Eraser,
  Grid3x3,
  ImageDown,
  Maximize2,
  Minimize2,
  MousePointer2,
  Plus,
  Redo2,
  Ruler,
  SquareDashedMousePointer,
  Undo2,
  X,
} from 'lucide-react';
import { designDoy } from '../../core/climate/windSource';
import { sunHours } from '../../core/climate/sunHours';
import { lutFor } from '../../render/colormap';
import { FlowSliceView } from './FlowSliceView';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Check, PillTabs, Select } from '../../components/ui';
import { sunPos } from '../../core/climate/sun';
import { DESIGN_DAYS, MOTIFS, ORIENTATIONS } from '../../core/data/tables';
import { kinPose } from '../../core/geometry/facade';
import { cellAt } from '../../core/geometry/typology';
import { GLARE_CATS, LAYERS, OK_COLOR, WORST_COLORS, WORST_INFO, type LayerKey } from '../../core/physics/layers';
import { fieldLegend, isLayerMode, layerField, type LayerScale } from '../../render/colors';
import { RAIN_PRESETS, rainIntensity } from '../../core/climate/rain';
import { heatCol, runoffCol } from '../../core/physics/wind';
import {
  applySelection,
  brushCell,
  change,
  exportBase,
  ovPush,
  ovRedo,
  ovUndo,
  record,
  saveVariant,
} from '../../state/actions';
import { engine } from '../../state/engine';
import { useRender } from '../../state/render';
import { RENDER_OFF } from '../../render/photoreal';
import { useShallow } from 'zustand/react/shallow';
import { RenderMenu } from './RenderMenu';
import { useDesign, useHistory, useResult, useUi } from '../../state/stores';
import { ALL_MODES, makeView, viewDim, viewMode, type OverlayMode } from '../../state/view';
import { drawElevation, type ElevationView } from '../../render/elevation2d';
import { Viewport3D, webglAvailable, type CameraPreset } from '../../render/viewport3d';
import { FlowLayer } from '../../render/flow3d';
import { currentInput, currentKey, setCfdPrefs, useCfd } from '../../state/cfd';
import { CfdPanel, FlowLegend } from './CfdPanel';
import { saveStudioImage, StudioHud, StudioTimeBar, StudioTitle, SunDiagram, SunHoursLegend } from './WindStudio';

const LEG: Partial<Record<OverlayMode, string>> = {
  heat: 'Heat map: blue = low absorbed solar load, red = high. Higher albedo cools solid areas.',
  wind: 'Wind map: colour = surface pressure (red = windward overpressure, blue = suction at edges and leeward). Filled dot = wind into the facade, ring = wind away from it.',
  runoff:
    'Runoff map: rainwater draining down the facade, accumulating per column. Darker blue = more water passing that point. Solid panels catch more than open ones; overhangs divert flow.',
  worst: WORST_INFO,
};

const STUDIO_MODES: readonly (readonly ['heat' | 'wind' | 'runoff', string])[] = [
  ['heat', 'Heat'],
  ['wind', 'Wind'],
  ['runoff', 'Rain'],
];

// #011: pick the wind direction in the studio (sets manual wind), like the wind rose pick in Forma
const WIND_FROM = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'].map(
  (n, i) => [String(i * 45), `${n} (${i * 45}°)`] as const,
);

const LSCALES: readonly (readonly [LayerScale, string])[] = [
  ['target', 'Target scale'],
  ['facade', 'This facade'],
];

function scaleOf(kind: OverlayMode, wienold = false): { stops: string[]; lo: string; hi: string } | null {
  if (kind === 'plain') return null;
  if (kind === 'glare' && wienold)
    return { stops: GLARE_CATS.map((g) => g[2]), lo: 'imperceptible', hi: 'intolerable' };
  if (kind === 'worst') return { stops: [...Object.values(WORST_COLORS), OK_COLOR], lo: 'issue', hi: 'in range' };
  if (kind === 'heat' || kind === 'wind')
    return {
      stops: [0, 0.25, 0.5, 0.75, 1].map(heatCol),
      lo: kind === 'heat' ? 'low' : 'suction',
      hi: kind === 'heat' ? 'high' : 'pressure',
    };
  if (kind === 'runoff') return { stops: [0, 0.5, 1].map(runoffCol), lo: 'dry', hi: 'wet' };
  const l = LAYERS[kind as LayerKey];
  return { stops: Array.from({ length: 9 }, (_v, i) => l.pal(i / 8)), lo: l.lo, hi: l.hi };
}

export function Viewport() {
  const S = useDesign((s) => s.params);
  const rev = useResult((s) => s.rev);
  const M = useResult((s) => s.M);
  const B = useResult((s) => s.B);
  const brush = useUi((s) => s.brush);
  const selection = useUi((s) => s.selection);
  const kplay = useUi((s) => s.kplay);
  const timeline = useUi((s) => s.timeline);
  const lscale = useUi((s) => s.lscale);
  const studioBg = useUi((s) => s.studioBg);
  const canUndo = useHistory((s) => s.ovUndo.length > 0);
  const canRedo = useHistory((s) => s.ovRedo.length > 0);
  const dim = viewDim(S.view),
    kind = viewMode(S.view),
    split = S.split;
  const show3d = split || dim === '3d';
  const studioWanted = useUi((s) => s.studio);
  const wrap2 = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const host3 = useRef<HTMLDivElement>(null);
  const v3 = useRef<Viewport3D | null>(null);
  const view = useRef<ElevationView | null>(null);
  const [width, setWidth] = useState(600);
  const [selRect, setSelRect] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  // lazy: probing creates a WebGL context, which must not happen on every render
  const [glOk] = useState(() => typeof document !== 'undefined' && webglAvailable());
  const gl = useRef(glOk);
  // v4: the studio takes the full width (no 2D elevation next to it); #011 adds the rain runoff mode
  const studioKind = kind === 'wind' || kind === 'heat' || kind === 'runoff';
  const studio = studioWanted && show3d && glOk && studioKind;
  const show2d = (split || dim === '2d') && !studio;
  const flow = useRef<FlowLayer | null>(null);
  const cfd = useCfd();
  // #011: the rain mode runs the wind solver (drops follow its wind); the plain 3D runoff layer runs nothing
  const cfdLayer =
    show3d && gl.current && (kind === 'wind' || kind === 'heat')
      ? kind
      : studio && kind === 'runoff'
        ? ('wind' as const)
        : null;
  const cfdField = cfdLayer === 'heat' ? cfd.field.heat : cfd.field.wind;
  const [flowRange, setFlowRange] = useState<{ lo: number; hi: number } | null>(null);
  const [stab, setStab] = useState<'3d' | 'plan' | 'section' | 'sun'>('3d');
  const sunLut = lutFor('temp', cfd.cvd);
  // v4 Sun path tab: hours of direct sun on the ground of the CFD domain for the design day
  const doyNow = designDoy(S);
  const sunH = useMemo(() => {
    if (!studio || stab !== 'sun') return null;
    const I = currentInput();
    return I ? sunHours(I, S.lat, doyNow, S.az) : null;
    // rev: the massing and context changed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studio, stab, rev, S.lat, S.az, doyNow]);
  useEffect(() => {
    const v = v3.current;
    if (!v) return;
    v.flow.visible = stab !== 'sun' || !studio;
    v.setSunHours(studio && stab === 'sun' ? sunH : null, sunLut);
  }, [sunH, stab, studio, sunLut]);

  // #007 photoreal preview: only the plain 3D view; analysis layers and the wind studio keep exact data colours
  const renderOpts = useRender(useShallow((st) => ({ env: st.env, fx: st.fx })));
  const renderApplies = kind === 'plain' && !studio;

  useLayoutEffect(() => {
    const el = wrap2.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, [show2d]);

  // v3 §6.7: a settled CFD run of this design replaces the analytic Cp on the 2D wind layer
  const cpMap = kind === 'wind' && cfd.kpi?.cp && cfd.kpiKey === currentKey() ? cfd.kpi.cp : null;
  const draw2d = useCallback(() => {
    if (!cv.current || !engine.B || !engine.M) return;
    engine.cpCfd = cpMap;
    view.current = drawElevation(cv.current, engine, {
      width,
      kind,
      selection: new Set(selection),
      selRect,
      scale: lscale,
    });
  }, [width, kind, selection, selRect, cpMap, lscale]);

  useEffect(() => {
    if (show2d) draw2d();
  }, [draw2d, show2d, rev]);

  useEffect(() => {
    if (!show3d || !gl.current || !host3.current) return;
    if (!v3.current) v3.current = new Viewport3D(host3.current);
    const ro = new ResizeObserver(() => v3.current?.resize());
    ro.observe(host3.current);
    return () => ro.disconnect();
  }, [show3d]);
  useEffect(() => {
    if (!show3d || !v3.current || !engine.B || !engine.M) return;
    v3.current.setLayerScale(lscale);
    v3.current.update(engine, kind);
  }, [show3d, kind, rev, lscale]);
  useEffect(
    () => () => {
      flow.current?.dispose();
      flow.current = null;
      v3.current?.dispose();
      v3.current = null;
      useCfd.getState().set({ overlay: null });
    },
    [],
  );
  useEffect(() => {
    if (!show3d && v3.current) {
      flow.current?.dispose();
      flow.current = null;
      v3.current.dispose();
      v3.current = null;
    }
  }, [show3d]);
  useEffect(() => {
    v3.current?.setRender(renderApplies ? renderOpts : RENDER_OFF);
  }, [renderOpts, renderApplies, show3d]);

  // v4 studio: dark scene, compass and sun path, camera over the whole CFD domain
  const domainL = cfd.frame ? cfd.frame.grid.nx * cfd.frame.grid.dx : null;
  useEffect(() => {
    v3.current?.setStudio(studio ? (domainL ?? 96) : null, engine);
  }, [studio, domainL, show3d]);

  // CFD preview: run while the 3D Wind or Heat layer is shown, draw each streamed frame
  useEffect(() => {
    useCfd.getState().set({ overlay: cfdLayer });
  }, [cfdLayer]);
  useEffect(() => {
    if (!cfdLayer || !v3.current || !cfd.frame) {
      flow.current?.hide();
      setFlowRange(null);
      return;
    }
    if (!flow.current) flow.current = new FlowLayer(v3.current);
    flow.current.setFrame(cfd.frame.plan, cfd.frame.section, {
      field: cfdField,
      cvd: cfd.cvd,
      particles: cfd.particles,
      streams: cfd.streams,
      arrows: cfd.arrows,
      streams3d: cfd.frame.streams3d,
      volume: cfd.frame.volume,
      wdx: Math.sin((S.wd - S.az) * (Math.PI / 180)),
      wdy: -Math.cos((S.wd - S.az) * (Math.PI / 180)),
    });
    setFlowRange({ ...flow.current.range });
  }, [cfdLayer, cfd.frame, cfdField, cfd.cvd, cfd.particles, cfd.streams, cfd.arrows, S.wd, S.az]);

  // #015 studio background: dark (as before #011) or the #011 site
  useEffect(() => {
    v3.current?.setStudioBackground(studioBg);
  }, [studioBg, show3d, studio]);

  // #011 rain mode: drops over the site, wetting and runoff on the facade, puddles at the base
  const rainOn = studio && kind === 'runoff',
    rainI = rainIntensity(S);
  useEffect(() => {
    v3.current?.setRainView(rainOn ? { i: rainI, wd: S.wd, ws: S.ws } : null);
    if (!flow.current) return;
    if (!rainOn || !cfd.frame) {
      flow.current.setRain(null);
      return;
    }
    const r = (S.wd - S.az) * (Math.PI / 180);
    flow.current.setRain({
      i: rainI,
      ws: S.ws,
      wdx: Math.sin(r),
      wdy: -Math.cos(r),
      box: [-S.w / 2, S.w / 2, -0.6 - S.fd, Math.max(S.depth / 100, 0.05), S.h],
      half: Math.max(S.w, S.fd, S.h) * 1.6,
    });
  }, [rainOn, rainI, cfd.frame, S.wd, S.ws, S.az, S.w, S.h, S.fd, S.depth]);

  // kinetic day animation (legacy `kinPlay`): poses blades without a full recompute
  useEffect(() => {
    if (!kplay) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      useUi.getState().set({ kplay: false });
      useUi.getState().toast('Animation is off because your system prefers reduced motion.');
      return;
    }
    let last = 0,
      raf = 0;
    const step = (ts: number) => {
      if (ts - last > 33) {
        last = ts;
        const s = engine.S;
        s.hr = s.hr >= 18 ? 6 : s.hr + 0.08;
        engine.SUN = sunPos(s.lat, s.doy ?? DESIGN_DAYS[s.mon][1], s.hr);
        if (engine.B && engine.B.kin) {
          kinPose(engine, engine.B, true);
          if (cv.current && view.current)
            view.current = drawElevation(cv.current, engine, {
              width,
              kind,
              selection: new Set(),
              selRect: null,
              scale: useUi.getState().lscale,
            });
          v3.current?.sunTo(engine);
        }
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      useDesign.getState().set({ hr: Math.round(engine.S.hr * 100) / 100 });
    };
  }, [kplay, width, kind]);

  // sun & glare timeline: hour by hour through the four design days (legacy `tlStep`)
  useEffect(() => {
    if (!timeline) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      useUi.getState().set({ timeline: false });
      return;
    }
    const t = setInterval(() => {
      const p = useDesign.getState().params;
      let h = p.hr + 0.2,
        mon = p.mon;
      if (h > 18) {
        h = 6;
        mon = (mon + 1) % DESIGN_DAYS.length;
      }
      useDesign.getState().set({ hr: Math.round(h * 100) / 100, mon, doy: undefined });
    }, 120);
    return () => clearInterval(t);
  }, [timeline]);

  const toWorld = (e: React.PointerEvent | React.MouseEvent) => {
    const r = cv.current!.getBoundingClientRect(),
      v = view.current!;
    return { x: (e.clientX - r.left - v.ox) / v.k, y: (e.clientY - r.top - v.oy) / v.k };
  };
  const stroke = useRef<Set<string> | null>(null);
  const onDown = (e: React.PointerEvent) => {
    if (!view.current || !engine.B) return;
    const p = toWorld(e);
    if (!brush) {
      if (p.x < 0 || p.y < 0 || p.x > S.w || p.y > S.h) return;
      const c = cellAt(engine.B, p.x, p.y);
      if (c && !c.out) change({ sel: c.i + ',' + c.j });
      return;
    }
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    if (brush === 'select') setSelRect({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
    else {
      stroke.current = new Set();
      ovPush();
      paint(e);
    }
  };
  const paint = (e: React.PointerEvent) => {
    if (!stroke.current || !engine.B || (brush !== 'open' && brush !== 'solid')) return;
    const p = toWorld(e);
    if (p.x < 0 || p.y < 0 || p.x > S.w || p.y > S.h) return;
    const c = cellAt(engine.B, p.x, p.y);
    if (c && !c.out) brushCell(c.i + ',' + c.j, brush, stroke.current);
  };
  const onMove = (e: React.PointerEvent) => {
    if (brush === 'select' && selRect) {
      const p = toWorld(e);
      setSelRect({ ...selRect, x1: p.x, y1: p.y });
    } else paint(e);
  };
  const onUp = () => {
    if (brush === 'select' && selRect && engine.B) {
      const lo = { x: Math.min(selRect.x0, selRect.x1), y: Math.min(selRect.y0, selRect.y1) },
        hi = { x: Math.max(selRect.x0, selRect.x1), y: Math.max(selRect.y0, selRect.y1) };
      const sel: string[] = [];
      engine.B.cells.forEach((c) => {
        if (!c.out && c.x >= lo.x && c.x <= hi.x && c.y >= lo.y && c.y <= hi.y) sel.push(c.i + ',' + c.j);
      });
      useUi.getState().set({ selection: sel });
      setSelRect(null);
    }
    stroke.current = null;
  };

  const setView = (d: '2d' | '3d', m: OverlayMode) => useDesign.getState().set({ view: makeView(d, m) });
  const legend =
    kind === 'plain'
      ? B
        ? `${MOTIFS[S.motif][0]}${S.img ? ' + image map' : ''} · ${B.cells.length} panels across ${B.rows ? B.rows.length : B.r} rows · mean open ${(B.oavg * 100).toFixed(0)}% · faces ${ORIENTATIONS[S.az]}`
        : ''
      : kind === 'wind' && cpMap
        ? `Wind map from the CFD preview: pressure coefficient Cp on the facade (red = overpressure, blue = suction), from a settled lattice Boltzmann run${cpMap.d3 ? '' : ' (2D slice, spread over the height with the inflow profile)'}. Arrows and dots still show the incoming wind.`
        : kind === 'wind'
          ? (LEG.wind ?? '') +
            ' Run the CFD preview (3D view, Wind layer) to replace this analytic Cp with the solver’s.'
          : kind === 'glare' && S.dgpMode === 'wienold'
            ? 'Glare by DGP category (simplified Wienold): green < 35 % imperceptible, yellow 35–40 % perceptible, orange 40–45 % disturbing, red ≥ 45 % intolerable. A simplification, not ray-tracing.'
            : LEG[kind] || LAYERS[kind as LayerKey]?.info || '';
  // #008: a layer shown on this facade's own range names that range at the ends of the colour bar
  const ranged = isLayerMode(kind) && kind !== 'worst' && !(kind === 'glare' && S.dgpMode === 'wienold');
  const fld = ranged && lscale === 'facade' && B ? layerField(engine, kind, 'facade') : null,
    ends = fld ? fieldLegend(fld, 'facade') : null,
    scale0 = scaleOf(kind, S.dgpMode === 'wienold'),
    scale = scale0 && ends ? { ...scale0, ...ends } : scale0;
  const alt = M
    ? `Facade elevation, ${kind === 'plain' ? 'plain' : kind + ' overlay'}. OTTV ${M.ottv.toFixed(1)} W/m², sDA ${M.sDA.toFixed(0)}%, mean open ${B ? (B.oavg * 100).toFixed(0) : '–'}%.`
    : 'Facade elevation';
  const brushBtn = (b: typeof brush, icon: React.ReactNode, label: string) => (
    <button
      type="button"
      className={'btn small' + (brush === b ? ' on' : '')}
      aria-pressed={brush === b}
      onClick={() => useUi.getState().set({ brush: b, selection: b === 'select' ? selection : [] })}
    >
      {icon} {label}
    </button>
  );
  return (
    <section className={'viewport' + (studio ? ' wind-studio' : '')} id="viewport" aria-label="Model viewport">
      <div className="view-bar">
        <PillTabs
          label="Dimension"
          items={[
            ['2d', '2D'],
            ['3d', '3D'],
          ]}
          value={dim}
          onChange={(d) => setView(d, kind)}
        />
        <Check label="2D + 3D together" checked={split} onChange={(v) => useDesign.getState().set({ split: v })} />
        {show3d && <RenderMenu applies={renderApplies} />}
        <button
          type="button"
          className="btn small primary"
          onClick={() => void saveVariant()}
          style={{ marginLeft: 'auto' }}
        >
          <Plus size={16} strokeWidth={1.5} /> Save variant
        </button>
      </div>
      <PillTabs small label="Overlay" items={ALL_MODES} value={kind} onChange={(m) => setView(dim, m)} />
      <p className="note" style={{ margin: 0 }}>
        {legend}
      </p>
      {ranged && (
        <div className="row" style={{ gap: 8 }}>
          <span className="lbl">Colour range</span>
          <PillTabs
            small
            label="Colour range"
            items={LSCALES}
            value={lscale}
            onChange={(v) => useUi.getState().setLscale(v)}
          />
          {fld && (
            <span className="note" style={{ margin: 0 }}>
              {LAYERS[kind as LayerKey].n} on this facade: {ends!.lo} to {ends!.hi}
            </span>
          )}
        </div>
      )}
      <div className={split && !studio ? 'split' : ''}>
        {show2d && (
          <div>
            <div className="row" style={{ marginBottom: 8 }}>
              {brushBtn(null, <MousePointer2 size={16} strokeWidth={1.5} />, 'Pick panel')}
              {brushBtn('open', <Eraser size={16} strokeWidth={1.5} />, 'Open brush')}
              {brushBtn('solid', <Brush size={16} strokeWidth={1.5} />, 'Solid brush')}
              {brushBtn('select', <SquareDashedMousePointer size={16} strokeWidth={1.5} />, 'Select group')}
              <button
                type="button"
                className="btn small icon"
                title="Undo brush"
                aria-label="Undo brush"
                disabled={!canUndo}
                onClick={ovUndo}
              >
                <Undo2 size={16} strokeWidth={1.5} />
              </button>
              <button
                type="button"
                className="btn small icon"
                title="Redo brush"
                aria-label="Redo brush"
                disabled={!canRedo}
                onClick={ovRedo}
              >
                <Redo2 size={16} strokeWidth={1.5} />
              </button>
              <button
                type="button"
                className={'btn small' + (S.showDims ? ' on' : '')}
                aria-pressed={S.showDims}
                onClick={() => useDesign.getState().set({ showDims: !S.showDims })}
              >
                <Ruler size={16} strokeWidth={1.5} /> Dimensions
              </button>
              <button
                type="button"
                className={'btn small' + (S.showGrid ? ' on' : '')}
                aria-pressed={S.showGrid}
                onClick={() => useDesign.getState().set({ showGrid: !S.showGrid })}
              >
                <Grid3x3 size={16} strokeWidth={1.5} /> Module grid
              </button>
            </div>
            {selection.length > 0 && (
              <div className="row callout" style={{ marginBottom: 8 }}>
                <span>
                  {selection.length} panel{selection.length === 1 ? '' : 's'} selected
                </span>
                <button type="button" className="btn small" onClick={() => applySelection('open')}>
                  Bulk open
                </button>
                <button type="button" className="btn small" onClick={() => applySelection('solid')}>
                  Bulk solid
                </button>
                <button type="button" className="btn small" onClick={() => applySelection('clear')}>
                  Clear overrides
                </button>
                <button
                  type="button"
                  className="btn small icon"
                  aria-label="Clear selection"
                  onClick={() => useUi.getState().set({ selection: [] })}
                >
                  <X size={16} strokeWidth={1.5} />
                </button>
              </div>
            )}
            <div className="canvas-wrap" ref={wrap2} style={{ position: 'relative' }}>
              <canvas
                ref={cv}
                role="img"
                aria-label={alt}
                style={{ cursor: brush ? 'crosshair' : 'pointer', touchAction: brush ? 'none' : 'auto' }}
                onPointerDown={onDown}
                onPointerMove={onMove}
                onPointerUp={onUp}
              />
              {scale && <ScalePill {...scale} />}
            </div>
            {split && (
              <p className="sublabel">
                2D · {kind === 'plain' ? 'Elevation' : ALL_MODES.find((m) => m[0] === kind)?.[1]}
              </p>
            )}
          </div>
        )}
        {show3d && (
          <div>
            {studio && (
              <div className="row" style={{ gap: 8, marginBottom: 8 }}>
                <PillTabs
                  small
                  label="Studio mode"
                  items={STUDIO_MODES}
                  value={kind as 'heat' | 'wind' | 'runoff'}
                  onChange={(m) => setView('3d', m)}
                />
                <Select
                  label="Wind from"
                  value={String(Math.round(S.wd) % 360)}
                  options={
                    WIND_FROM.some(([v]) => +v === Math.round(S.wd) % 360)
                      ? WIND_FROM
                      : [
                          [String(Math.round(S.wd) % 360), `${Math.round(S.wd) % 360}° (current)`] as const,
                          ...WIND_FROM,
                        ]
                  }
                  onChange={(v) => change({ wauto: false, wd: +v })}
                />
                <PillTabs
                  small
                  label="Background"
                  items={[
                    ['studio', 'Studio'],
                    ['site', 'Site'],
                  ]}
                  value={studioBg}
                  onChange={(v) => useUi.getState().setStudioBg(v)}
                />
                {rainOn && (
                  <PillTabs
                    small
                    label="Rain intensity"
                    items={RAIN_PRESETS.map(([v, l]) => [v, `${l} ${v} mm/h`] as const)}
                    value={rainI}
                    onChange={(v) => change({ rainI: v })}
                  />
                )}
              </div>
            )}
            {studio && (
              <PillTabs
                small
                label="Studio view"
                items={[
                  ['3d', '3D perspective'],
                  ['plan', 'Plan'],
                  ['section', 'Section'],
                  ['sun', 'Sun path'],
                ]}
                value={stab}
                onChange={setStab}
              />
            )}
            <div className="row" style={{ marginBottom: 8 }}>
              {(studio
                ? ([
                    ['overview', 'Overview'],
                    ['eye', 'Eye-level'],
                    ['top', 'Top'],
                    ['front', 'Facade'],
                  ] as [CameraPreset, string][])
                : ([
                    ['front', 'Front'],
                    ['oblique', 'Oblique'],
                    ['bird', "Bird's eye"],
                    ['eye', 'Eye-level'],
                  ] as [CameraPreset, string][])
              ).map(([k, l]) => (
                <button key={k} type="button" className="btn small" onClick={() => v3.current?.preset(k, engine.S)}>
                  {l}
                </button>
              ))}
              {studio && (
                <button
                  type="button"
                  className="btn small"
                  style={{ marginLeft: 'auto' }}
                  onClick={() => {
                    const t = document.querySelector('.studio-title');
                    saveStudioImage(
                      stab === 'plan' || stab === 'section'
                        ? document.querySelector<HTMLCanvasElement>('.studio-slice canvas')
                        : (v3.current?.snapshot() ?? null),
                      t?.querySelector('b')?.textContent ?? 'Heat, wind & rain studio',
                      t?.querySelector('span')?.textContent ?? '',
                      `${exportBase()}-${cfdLayer}-${stab}.png`,
                    );
                  }}
                >
                  <ImageDown size={16} strokeWidth={1.5} aria-hidden /> Save image
                </button>
              )}
              {(cfdLayer || (studioKind && show3d && gl.current)) && (
                <button
                  type="button"
                  className={'btn small' + (studio ? '' : ' primary')}
                  style={studio ? undefined : { marginLeft: 'auto' }}
                  aria-pressed={studio}
                  onClick={() => useUi.getState().set({ studio: !studio })}
                >
                  {studio ? (
                    <Minimize2 size={16} strokeWidth={1.5} aria-hidden />
                  ) : (
                    <Maximize2 size={16} strokeWidth={1.5} aria-hidden />
                  )}{' '}
                  {studio ? 'Close studio' : 'Open heat, wind & rain studio'}
                </button>
              )}
            </div>
            {gl.current ? (
              <div
                className="view3d"
                ref={host3}
                tabIndex={0}
                role="img"
                aria-label={alt + ' 3D model. Drag or use the arrow keys to orbit, plus and minus to zoom.'}
                onKeyDown={(e) => {
                  const k = e.key;
                  if (k === 'ArrowLeft') v3.current?.orbit(0.08, 0);
                  else if (k === 'ArrowRight') v3.current?.orbit(-0.08, 0);
                  else if (k === 'ArrowUp') v3.current?.orbit(0, 0.06);
                  else if (k === 'ArrowDown') v3.current?.orbit(0, -0.06);
                  else if (k === '+' || k === '=') v3.current?.orbit(0, 0, -0.1);
                  else if (k === '-') v3.current?.orbit(0, 0, 0.1);
                  else return;
                  e.preventDefault();
                }}
              >
                {studio && cfdLayer && stab === 'sun' && sunH && <SunDiagram hours={sunH} />}
                {studio && cfdLayer && stab !== '3d' && stab !== 'sun' && (
                  <div className="studio-overlay">
                    {!cfd.frame || !flowRange ? (
                      <p className="studio-empty">Waiting for the solver…</p>
                    ) : stab === 'plan' ? (
                      <FlowSliceView
                        slice={cfd.frame.plan}
                        field={cfdField}
                        cvd={cfd.cvd}
                        lo={flowRange.lo}
                        hi={flowRange.hi}
                        north={Math.PI - S.az * (Math.PI / 180)}
                        caption={`Plan at ${cfd.zs.toFixed(1)} m, facade at the bottom`}
                      />
                    ) : cfd.mode !== '3d' ? (
                      <div className="studio-empty">
                        <p>Sections need the 3D volume solver.</p>
                        <button type="button" className="btn small" onClick={() => setCfdPrefs({ mode: '3d' })}>
                          Switch to 3D volume
                        </button>
                      </div>
                    ) : !cfd.frame.section ? (
                      <div className="studio-empty">
                        <p>Choose where to cut.</p>
                        <button
                          type="button"
                          className="btn small"
                          onClick={() => useCfd.getState().set({ section: { axis: 'y', pos: 0 } })}
                        >
                          Cut across the facade
                        </button>
                      </div>
                    ) : (
                      <FlowSliceView
                        slice={cfd.frame.section}
                        field={cfdField}
                        cvd={cfd.cvd}
                        lo={flowRange.lo}
                        hi={flowRange.hi}
                        caption={
                          cfd.frame.section.axis === 'x'
                            ? 'Section along the facade, ground at the bottom'
                            : 'Section across the facade (facade on the right), ground at the bottom'
                        }
                      />
                    )}
                  </div>
                )}
                {studio && cfdLayer && (
                  <>
                    <StudioTitle
                      field={cfdField}
                      zs={cfd.zs}
                      view={stab === 'section' ? 'section' : stab === 'sun' ? 'sun' : 'plane'}
                      rain={rainOn ? rainI : undefined}
                    />
                    <StudioHud
                      frame={cfd.frame}
                      paused={cfd.paused}
                      capped={!!cfd.kpi?.capped && cfd.kpiKey === currentKey()}
                    />
                  </>
                )}
                {studio && stab === 'sun' && sunH ? (
                  <SunHoursLegend maxH={sunH.maxH} lut={sunLut} />
                ) : cfdLayer && flowRange ? (
                  <FlowLegend field={cfdField} cvd={cfd.cvd} lo={flowRange.lo} hi={flowRange.hi} />
                ) : (
                  scale && <ScalePill {...scale} />
                )}
              </div>
            ) : (
              <p className="empty">3D needs WebGL, which this browser has turned off. The 2D elevation still works.</p>
            )}
            <p className="sublabel">
              {split
                ? '3D · ' + (kind === 'plain' ? 'Plain' : kind + ' map')
                : 'Drag to orbit, scroll to zoom. Shadows follow the design sun.'}
            </p>
            {studio && <StudioTimeBar v3={v3.current} />}
            {cfdLayer && <CfdPanel layer={cfdLayer} />}
          </div>
        )}
      </div>
      <PanelEditor />
    </section>
  );
}

function ScalePill({ stops, lo, hi }: { stops: string[]; lo: string; hi: string }) {
  return (
    <div className="legend-pill" aria-hidden>
      <span>{lo}</span>
      <i style={{ background: `linear-gradient(90deg,${stops.join(',')})` }} />
      <span>{hi}</span>
    </div>
  );
}

const PE: [k: 'rot' | 'sc' | 'dx' | 'dy' | 'fold', label: string, min: number, max: number, def: number][] = [
  ['rot', 'Rotation', -90, 90, 0],
  ['sc', 'Scale', 30, 200, 100],
  ['dx', 'Move X', -50, 50, 0],
  ['dy', 'Move Y', -50, 50, 0],
  ['fold', 'Fold', 0, 70, 0],
];

/** Per-panel editor. Legacy `pedUp` / `PE`. */
function PanelEditor() {
  const sel = useDesign((s) => s.params.sel);
  const ov = useDesign((s) => s.params.ov);
  if (!sel) return null;
  const o = ov[sel] || {};
  const v = { rot: o.rot || 0, sc: o.sc || 100, dx: (o.dx || 0) * 100, dy: (o.dy || 0) * 100, fold: o.fold || 0 };
  return (
    <div className="callout" style={{ display: 'grid', gap: 10 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <b style={{ fontWeight: 500 }}>Panel {sel.replace(',', ' · ')}</b>
        <div className="row">
          <button
            type="button"
            className="btn small"
            onClick={() => {
              const n = { ...ov };
              delete n[sel];
              change({ ov: n });
            }}
          >
            Reset panel
          </button>
          <button type="button" className="btn small" onClick={() => change({ ov: {}, sel: null })}>
            Reset all panels
          </button>
        </div>
      </div>
      <div className="cols-3">
        {PE.map(([k, l, mn, mx]) => (
          <div className="field" key={k}>
            <label className="field-label">
              <span>{l}</span>
              <span className="val">
                {Math.round(v[k])}
                {k === 'sc' || k === 'dx' || k === 'dy' ? ' %' : '°'}
              </span>
            </label>
            <input
              type="range"
              min={mn}
              max={mx}
              step={1}
              value={v[k]}
              aria-label={l}
              style={{ ['--pct' as string]: ((v[k] - mn) / (mx - mn)) * 100 + '%' }}
              onPointerDown={record}
              onChange={(e) => {
                const val = k === 'dx' || k === 'dy' ? +e.target.value / 100 : +e.target.value;
                const cur = useDesign.getState().params.ov;
                useDesign.getState().set({ ov: { ...cur, [sel]: { ...(cur[sel] || {}), [k]: val } } }, 'slider', 'ov');
              }}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
