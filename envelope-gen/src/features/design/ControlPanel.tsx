import {
  Box,
  Building2,
  CloudSun,
  Droplets,
  Gauge,
  Layers,
  MapPin,
  Palette,
  PenLine,
  Shapes,
  Sparkles,
  SunMedium,
  Thermometer,
  Wind,
} from 'lucide-react';
import {
  designDoy,
  doyLabel,
  MONTHS,
  monthOfDoy,
  pickWind,
  windRose,
  type WindSource,
} from '../../core/climate/windSource';
import { IfcImport } from './IfcImport';
import { ALL_CITIES, CITY_SOURCE, cityIndex } from '../../core/data/cities';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Check, Group, PillTabs, Section, Select, Slider, Sliders, Stepper, useNested } from '../../components/ui';
import { nearest } from '../../core/climate/irradiance';
import { PRESETS } from '../../core/data/defaults';
import {
  FACADE_TYPE_CARDS,
  FACADE_TYPE_DESC,
  GLAZING,
  GLAZING_KEYS,
  GOALS,
  MATERIALS,
  ALL_MATERIAL_KEYS,
  MOTIFS,
  MOTIF_KEYS,
  ORIENTATIONS,
  ORIENTATION_KEYS,
} from '../../core/data/tables';
import type { EpwData } from '../../core/types';
import { glazingOf } from '../../core/physics/building';
import {
  applyOsmPreset,
  applyPreset,
  change,
  clearImage,
  clearOsm,
  compareAllTypes,
  fetchOsm,
  generateFromImage,
  rematchImage,
  importObj,
  loadEpwFile,
  loadImageFile,
  record,
  resetMassing,
  setCity,
  setFacadeType,
  setMaterial,
  OSM_PRESET_NAMES,
  type OsmPreset,
} from '../../state/actions';
import { runJob } from '../../state/engine';
import { useDesign, useMl, useResult, useUi } from '../../state/stores';
import * as SL from './sliderDefs';
import { SegPreview } from './SegPreview';
import { PANEL_SIZES } from '../../core/catalog';
import { ComponentsGroup } from './ComponentsGroup';
import { PrecedentReport } from './PrecedentReport';
import { rebuildFromPhoto } from '../../state/precedent';
import { TypeThumb } from './TypeThumb';
import { MaterialPicker } from './MaterialPicker';
import { QuickVariation, VariationOptimizeGroup } from './VariationOptimize';
import { drawMap } from '../../render/sunpath';

const ic = (C: typeof Box) => <C size={18} strokeWidth={1.5} aria-hidden />;
type GroupId =
  | 'quick'
  | 'loc'
  | 'base'
  | 'bld'
  | 'comfort'
  | 'type'
  | 'vx'
  | 'comp'
  | 'motif'
  | 'var'
  | 'xform'
  | 'addons'
  | 'ctx'
  | 'perf'
  | 'mat'
  | 'room'
  | 'wind';
const ADVANCED = new Set<GroupId>(['comp', 'xform', 'perf', 'room', 'wind', 'motif', 'addons', 'comfort', 'var']);
const PATH_GROUPS: Record<string, GroupId[] | null> = {
  quick: ['quick'],
  compare: ['quick'],
  site: ['quick', 'loc', 'ctx'],
  manual: null,
  import: null,
  precedent: ['quick', 'motif', 'comp'],
};

function useVisible() {
  const path = useUi((s) => s.path);
  const simple = useUi((s) => s.simple);
  const only = path ? PATH_GROUPS[path] : null;
  // Groups a start path asks for stay visible in Simple mode (precedent needs the image panel).
  return (id: GroupId) => (only ? only.includes(id) : !(simple && ADVANCED.has(id)));
}

export function ControlPanel() {
  const visible = useVisible();
  const path = useUi((s) => s.path);
  const restricted = !!(path && PATH_GROUPS[path]);
  const G = (id: GroupId, node: ReactNode) => (visible(id) ? node : null);
  if (path === 'manual') return <ManualLayout />;
  return (
    <aside className="rail-left" aria-label="Design controls">
      {restricted && (
        <div className="row">
          <span className="note" style={{ margin: 0, flex: 1 }}>
            {path === 'site'
              ? 'Only location and site are shown.'
              : path === 'precedent'
                ? 'Only presets and the image match are shown.'
                : 'Simple mode hides expert panels.'}
          </span>
          <button type="button" className="btn small" onClick={() => useUi.getState().set({ path: 'manual' })}>
            Show all tools
          </button>
        </div>
      )}
      {G('quick', <QuickSetup />)}
      {G('loc', <Location />)}
      {G('base', <BaseModel />)}
      {G('bld', <BuildingEnvelope />)}
      {G('comfort', <ComfortGroup />)}
      {G('type', <FacadeTypeGroup />)}
      {G('vx', <VariationOptimizeGroup />)}
      {G('comp', <ComponentsGroup />)}
      {G('motif', <MotifGroup />)}
      {G('var', <VariationGroup />)}
      {G('xform', <TransformsGroup />)}
      {G('addons', <AddonsGroup />)}
      {G('ctx', <ContextGroup />)}
      {G('perf', <PerfModelGroup />)}
      {G('mat', <MaterialGroup />)}
      {G('room', <RoomGroup />)}
      {G('wind', <WindGroup />)}
    </aside>
  );
}

const TransformsGroup = () => (
  <Group title="Panel transforms" icon={ic(PenLine)} id="g-xform">
    <p className="note">Click any panel in the Elevation view to rotate, scale, move or fold it individually.</p>
    <Sliders defs={SL.TRANSFORMS} />
  </Group>
);
const AddonsGroup = () => (
  <Group
    title={useNested() ? 'Global add-ons: fins, overhangs, planters' : 'Add-ons: fins, overhangs, planters'}
    icon={ic(Layers)}
    id="g-addons"
  >
    <Sliders defs={SL.ADDONS} />
  </Group>
);
const RoomGroup = () => (
  <Group title="Room & daylight" icon={ic(SunMedium)} id="g-room">
    <Sliders defs={SL.ROOM} />
  </Group>
);

/**
 * Manual control: the 17 groups regrouped into six sections that follow the design workflow (setup, site, massing,
 * facade system, pattern, simulation). Every control and group id is kept; the old groups are sub-groups now.
 */
function ManualLayout() {
  const simple = useUi((s) => s.simple);
  const adv = (node: ReactNode) => (simple ? null : node);
  return (
    <aside className="rail-left" aria-label="Design controls">
      <Section title="Quick setup & presets" id="g-quick" open>
        <QuickSetup />
      </Section>
      <Section title="Site, climate & context" id="g-site">
        <Location />
        {adv(<WindGroup />)}
        <ContextGroup />
      </Section>
      <Section title="Massing & envelope" id="g-massenv">
        <BaseModel />
        <BuildingEnvelope />
      </Section>
      <Section title="Facade system & components" id="g-system" open>
        <FacadeTypeGroup />
        <VariationOptimizeGroup />
        {adv(<ComponentsGroup />)}
        {adv(<AddonsGroup />)}
      </Section>
      <Section title="Pattern, panel & material" id="g-pattern">
        {adv(<MotifGroup />)}
        {adv(<PatternVariation />)}
        <MaterialGroup />
      </Section>
      {!simple && (
        <Section title="Simulation, comfort & optimization" id="g-sim">
          <ComfortGroup />
          <PerfModelGroup />
          <GlobalOptimize />
        </Section>
      )}
    </aside>
  );
}

function QuickSetup() {
  const nested = useNested();
  const ftype = useDesign((s) => s.params.ftype);
  const goal = useDesign((s) => s.params.goal);
  const glz = useDesign((s) => s.params.glz);
  const env360 = useDesign((s) => s.params.env360);
  const useBo = useMl((s) => s.useBo);
  const msg =
    useUi((s) => s.notes.qmsg) ||
    'Pick a type and a goal, then press Auto-design. Everything else is optional fine-tuning.';
  const setMsg = (t: string) => useUi.getState().note('qmsg', t);
  // #010: Auto-design keeps the material search to the legacy seven unless asked
  const allMat = useUi((s) => s.notes.allMat === '1');
  const auto = async () => {
    record();
    useUi.getState().note('autoDone', '1');
    setMsg('Optimizing. This takes a few seconds.');
    const out = await runJob('Auto-design', { kind: 'optimize', useBo, allMat });
    const M = useResult.getState().M;
    if (out && M)
      setMsg(
        `Done. OTTV ${M.ottv.toFixed(1)} W/m² (−${M.red.toFixed(0)} %), sDA ${M.sDA.toFixed(0)} %, glare DGP ${(M.dgp || 0).toFixed(0)} %.`,
      );
  };
  const body = (
    <>
      <span className="group-label">What do you want to design?</span>
      <div className="type-grid">
        {FACADE_TYPE_CARDS.map(([t, name, sub]) => (
          <button
            key={t}
            type="button"
            className="type-card"
            aria-pressed={ftype === t}
            onClick={() => setFacadeType(t)}
          >
            <TypeThumb type={t} />
            <b>{name}</b>
            <small>{sub}</small>
          </button>
        ))}
      </div>
      <QuickVariation />
      <MaterialPicker />
      <Select label="What matters most?" value={goal} options={GOALS} onChange={(v) => change({ goal: v })} />
      <Select
        label="Glass"
        value={glz}
        options={GLAZING_KEYS.map((k) => [k, GLAZING[k].n] as const)}
        onChange={(v) => change({ glz: v })}
      />
      <div className="field">
        <span className="field-label">Scope</span>
        <PillTabs
          small
          label="Scope"
          items={[
            ['one', 'One facade'],
            ['all', 'Whole building (360°)'],
          ]}
          value={env360 ? 'all' : 'one'}
          onChange={(v) => change({ env360: v === 'all' })}
        />
      </div>
      <Check
        label="Let Auto-design pick from all 13 materials"
        checked={allMat}
        onChange={(v) => useUi.getState().note('allMat', v ? '1' : '')}
      />
      <button
        type="button"
        className="btn primary block"
        id="auto-design"
        title="Runs the optimizer for your chosen goal"
        onClick={auto}
      >
        <Sparkles size={18} strokeWidth={1.5} /> Auto-design for my goal
      </button>
      <button
        type="button"
        className="btn block"
        title="Tries every facade type and ranks them"
        onClick={() => void compareAllTypes().then(() => useUi.getState().set({ section: 'compare' }))}
      >
        Compare all 8 types
      </button>
      <p className="note" aria-live="polite">
        {msg}
      </p>
      <span className="group-label">Presets</span>
      <div className="row">
        {PRESETS.map(([n], i) => (
          <button key={n} type="button" className="btn small" onClick={() => applyPreset(i)}>
            {n}
          </button>
        ))}
      </div>
    </>
  );
  return nested ? (
    body
  ) : (
    <Group title="Quick setup" icon={ic(Sparkles)} open id="g-quick">
      {body}
    </Group>
  );
}

function Location() {
  const nested = useNested();
  const S = useDesign((s) => s.params);
  const cvRef = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const epwNote = useUi((s) => s.notes.epw);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!cvRef.current || !boxRef.current) return;
    drawMap(cvRef.current, S, Math.min(300, boxRef.current.clientWidth));
  }, [S]);
  const n = nearest(S);
  const latlon = (k: 'lat' | 'lon', v: string) => {
    const x = +v;
    if (!Number.isFinite(x)) return;
    const lim = k === 'lat' ? 70 : 180;
    change({ [k]: Math.max(-lim, Math.min(lim, x)), epw: null });
  };
  return (
    <Group title="Location & climate" icon={ic(MapPin)} open={!nested || undefined} id="g-loc">
      <div className="two">
        <div className="field">
          <label className="field-label" htmlFor="lat">
            Latitude
          </label>
          <Stepper
            hideLabel
            id="lat"
            label="Latitude"
            commit="blur"
            value={+S.lat.toFixed(2)}
            min={-70}
            max={70}
            step={0.01}
            onChange={(v) => v != null && latlon('lat', String(v))}
          />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="lon">
            Longitude
          </label>
          <Stepper
            hideLabel
            id="lon"
            label="Longitude"
            commit="blur"
            value={+S.lon.toFixed(2)}
            min={-180}
            max={180}
            step={0.01}
            onChange={(v) => v != null && latlon('lon', String(v))}
          />
        </div>
      </div>
      <CitySearch />
      <p className="note">
        Nearest climate station: {ALL_CITIES[n.i][0]} ({n.km.toFixed(0)} km) · GHI ≈ {ALL_CITIES[n.i][3]} kWh/m²/yr
      </p>
      <div ref={boxRef}>
        <canvas
          ref={cvRef}
          role="img"
          aria-label={`World grid. Project at latitude ${S.lat.toFixed(2)}, longitude ${S.lon.toFixed(2)}. Click to move it.`}
          style={{ cursor: 'crosshair', borderRadius: 12, display: 'block' }}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            change({
              lon: +(((e.clientX - r.left) / r.width) * 360 - 180).toFixed(2),
              lat: Math.max(-70, Math.min(70, +(90 - ((e.clientY - r.top) / r.height) * 180).toFixed(2))),
              epw: null,
            });
          }}
        />
      </div>
      <p className="note">
        Click the grid to set latitude and longitude. Dots are the {ALL_CITIES.length} built-in climate stations.
      </p>
      <div className="row">
        <button type="button" className="btn small" onClick={() => fileRef.current?.click()}>
          Load .epw weather
        </button>
        {S.epw && (
          <button type="button" className="btn small" onClick={() => change({ epw: null })}>
            Clear
          </button>
        )}
        <input
          ref={fileRef}
          type="file"
          accept=".epw,.txt,text/plain"
          hidden
          onChange={(e) => e.target.files?.[0] && void loadEpwFile(e.target.files[0])}
        />
      </div>
      <p className="note">
        {epwNote ||
          (S.epw
            ? `${S.epw.name} · ${S.epw.d.length} h · GHI ${S.epw.ghiA.toFixed(0)} kWh/m²/yr · wind from ${S.epw.wdp}° at ${S.epw.wsm.toFixed(1)} m/s · median diffuse ${Math.round(S.epw.E50)} lux (drives the daylight threshold)`
            : 'No weather file: using built-in city climatology.')}
      </p>
      <details className="notes-details">
        <summary>Where to get a weather file</summary>
        <ol className="note" style={{ paddingLeft: '1.2em' }}>
          <li>
            Open{' '}
            <a href="https://climate.onebuilding.org/" target="_blank" rel="noopener noreferrer">
              climate.onebuilding.org
            </a>{' '}
            and pick the region and country (Indonesia is under WMO Region 5, Southwest Pacific).
          </li>
          <li>Choose the station nearest the site, preferably a TMYx file, and download the .zip.</li>
          <li>Unzip it and load the .epw file here with “Load .epw weather”.</li>
        </ol>
      </details>
      <Select
        label="Solar factor (SF) source"
        value={S.sfsrc}
        options={[
          ['auto', 'Auto: EPW hourly or sun-path model'],
          ['sni', 'SNI 6389 Jakarta table'],
        ]}
        onChange={(v) => change({ sfsrc: v })}
      />
      {!nested && <FacadeSize />}
    </Group>
  );
}

/** Orientation, size and window ratio of the facade. */
function FacadeSize() {
  const az = useDesign((s) => s.params.az);
  return (
    <>
      <Select
        label="Facade faces"
        value={az}
        options={ORIENTATION_KEYS.map((k) => [k, ORIENTATIONS[k]] as const)}
        onChange={(v) => change({ az: v })}
      />
      <Sliders defs={SL.GEOMETRY} />
    </>
  );
}

function BaseModel() {
  const nested = useNested();
  const [axis, setAxis] = useState<'x' | 'y' | 'z'>('z');
  const objRef = useRef<HTMLInputElement>(null);
  const objNote = useUi((s) => s.notes.obj);
  const massNote = useUi((s) => s.notes.mass);
  const source = (
    <>
      <div className="row">
        <button type="button" className="btn small" onClick={() => useUi.getState().set({ outlineOpen: true })}>
          Draw outline
        </button>
        <button type="button" className="btn small" onClick={() => change({ polyN: null, sel: null })}>
          Rectangle
        </button>
        <IfcImport />
      </div>
      <span className="group-label">Import .obj (silhouette becomes the facade)</span>
      <div className="two">
        <Select
          label="Projection"
          hideLabel
          value={axis}
          options={[
            ['z', 'Front (along Z)'],
            ['x', 'Side (along X)'],
            ['y', 'Top (along Y)'],
          ]}
          onChange={setAxis}
        />
        <button type="button" className="btn small" onClick={() => objRef.current?.click()}>
          Choose .obj
        </button>
      </div>
      <input
        ref={objRef}
        type="file"
        accept=".obj,text/plain"
        hidden
        onChange={(e) => e.target.files?.[0] && void importObj(e.target.files[0], axis)}
      />
      <p className="note">
        {objNote ||
          'Convex-hull outline of the projected mesh. .ifc files import directly (concave outlines kept); for .skp or .step, export to .obj first.'}
      </p>
    </>
  );
  const massing = (
    <>
      <Sliders defs={SL.MASSING} />
      <div className="row">
        <button type="button" className="btn small" onClick={resetMassing}>
          Reset massing
        </button>
        <button
          type="button"
          className="btn small"
          onClick={async () => {
            record();
            const out = await runJob('Shuffle massing', { kind: 'massShuffle' });
            if (out?.message) useUi.getState().note('mass', out.message);
          }}
        >
          Shuffle massing
        </button>
      </div>
      {massNote && <p className="note">{massNote}</p>}
      <p className="note">
        Bow and wave curve the mass in Z, taper, setback and shear move the X profile by height, twist rotates it, and
        chamfer softens the corners. Tapering, setbacks and chamfered corners also feed a wind-load discount in
        Performance. The flat elevation and the DXF, SVG and OBJ panel layout stay unwarped, because fabrication
        drawings are the unrolled pattern. Not a substitute for wind-tunnel or CFD testing.
      </p>
      <p className="note">
        Source: Aerodynamic Modifications to the Shape of Buildings, Asian Journal of Civil Engineering.
      </p>
    </>
  );
  if (nested)
    return (
      <>
        <Group title="Base model & dimensions" id="g-base" open>
          {source}
          <FacadeSize />
          <Sliders defs={SL.ROOM} />
        </Group>
        <Group title="Parametric massing" id="g-massing">
          {massing}
        </Group>
      </>
    );
  return (
    <Group title="Base model" icon={ic(Box)} id="g-base">
      {source}
      <span className="group-label">Parametric massing (3D preview and wind/self-shade discounts)</span>
      {massing}
    </Group>
  );
}

function BuildingEnvelope() {
  const nested = useNested();
  const S = useDesign((s) => s.params);
  const g = glazingOf(S);
  return (
    <Group title="Envelope & sub-frame" icon={ic(Building2)} id="g-bld" open={!nested || undefined}>
      <PillTabs
        small
        label="Envelope mode"
        items={[
          ['one', 'Single facade'],
          ['all', 'Full 360° envelope'],
        ]}
        value={S.env360 ? 'all' : 'one'}
        onChange={(v) => change({ env360: v === 'all' })}
      />
      <p className="note">
        {S.env360
          ? 'Four sides of the same design, rotated 90° apart, evaluated as one perimeter zone. EUI is the energy of the four zones divided by their combined floor area.'
          : 'One facade evaluated against a standard floor plate. Switch to 360° to see the whole building.'}
      </p>
      <Select
        label="Glazing library"
        value={S.glz}
        options={GLAZING_KEYS.map((k) => [k, GLAZING[k].n] as const)}
        onChange={(v) => change({ glz: v })}
      />
      {S.glz === 'cus' && <Sliders defs={SL.GLAZING_CUSTOM} />}
      <p className="note">
        U {g.U.toFixed(2)} W/m²K · SHGC {g.S.toFixed(2)} · VLT {g.V.toFixed(2)}.{' '}
        {S.glz === 'legacy'
          ? 'Original model constants.'
          : 'Replaces the fixed glass constants in OTTV, cooling load and daylight.'}
      </p>
      <span className="group-label">Structure & sub-frame</span>
      <Sliders defs={SL.BAY} />
      <Check label="Show sub-frame in 2D and 3D" checked={S.showFr} onChange={(v) => change({ showFr: v })} />
      <p className="note">
        Mullions, transoms, anchors, expansion gaps and dead load appear in Performance. The DXF gets a SUBFRAME layer.
      </p>
    </Group>
  );
}

function ComfortGroup() {
  return (
    <Group title="Comfort & assumptions" icon={ic(Thermometer)} id="g-comfort">
      <span className="group-label">Comfort inputs</span>
      <Sliders defs={SL.COMFORT} />
      <span className="group-label">Assumption factors (calibration)</span>
      <p className="note">Multipliers on the typology and structure models. 1.00 is the built-in estimate.</p>
      <Sliders defs={SL.FACTORS} />
      <button type="button" className="btn small" onClick={() => change({ kShade: 1, kCost: 1, kPV: 1, kMass: 1 })}>
        Reset factors to 1.00
      </button>
    </Group>
  );
}

function FacadeTypeGroup() {
  const nested = useNested();
  const S = useDesign((s) => s.params);
  const simple = useUi((s) => s.simple);
  const kplay = useUi((s) => s.kplay);
  const useBo = useMl((s) => s.useBo);
  const kn = useUi((s) => s.notes.kn);
  const sel = <T extends string | number>(
    label: string,
    key: keyof typeof S,
    opts: readonly (readonly [T, string])[],
  ) => <Select label={label} value={S[key] as T} options={opts} onChange={(v) => change({ [key]: v })} />;
  const job = async (label: string, kind: 'kinetic' | 'compareTypes') => {
    record();
    const out = await runJob(label, { kind, useBo });
    if (out?.message) useUi.getState().note('kn', out.message);
  };
  return (
    <Group title="Typology & kinetic settings" icon={ic(Shapes)} open id="g-type">
      {!simple && (
        <>
          <div className="type-grid">
            {FACADE_TYPE_CARDS.map(([t, name]) => (
              <button
                key={t}
                type="button"
                className="type-card"
                aria-pressed={S.ftype === t}
                onClick={() => setFacadeType(t)}
              >
                <b>{name}</b>
              </button>
            ))}
          </div>
          <p className="note">{FACADE_TYPE_DESC[S.ftype]}</p>
        </>
      )}
      {nested && <Slider def={ANGLE} />}
      {S.ftype === 'kin' && (
        <>
          <p className="note">0° = closed, 90° = open. Click a blade in Elevation to offset its angle or depth.</p>
          {sel('Blade shape', 'kshape', [
            ['motif', 'Follow the motif library (circle, hexagon, leaf, cross, Voronoi, folded, mixed…)'],
            ['rect', 'Rectangle (classic louver)'],
          ] as const)}
          {sel('Angle rule', 'kmode', [
            ['global', 'Global: one angle for every blade'],
            ['cluster', 'Local clusters (k-means): blend with global'],
          ] as const)}
          <Check
            label="Adaptive: global angle follows the sun each hour"
            checked={S.kadapt}
            onChange={(v) => change({ kadapt: v })}
          />
          <Sliders defs={SL.KINETIC} />
          <div className="row">
            <button type="button" className="btn small" onClick={() => useUi.getState().set({ kplay: !kplay })}>
              {kplay ? 'Pause day animation' : 'Play day animation'}
            </button>
            <button type="button" className="btn small" onClick={() => void job('Fit kinetic parameters', 'kinetic')}>
              Fit kinetic parameters
            </button>
            <button
              type="button"
              className="btn small"
              onClick={() => void job('Compare perforated vs kinetic', 'compareTypes')}
            >
              Compare perforated vs kinetic
            </button>
          </div>
        </>
      )}
      {S.ftype === 'dsf' && (
        <>
          {sel('Ventilation type', 'dsfVent', [
            ['box', 'Box Window'],
            ['shaft', 'Shaft-Box'],
            ['multi', 'Multi-Story Cavity'],
          ] as const)}
          <Sliders defs={SL.TYPOLOGY.dsf} />
        </>
      )}
      {S.ftype === 'bipv' && (
        <>
          {sel('Cell technology', 'bvTech', [
            ['mono', 'Monocrystalline Opaque'],
            ['thin', 'Thin-Film Semi-Transparent'],
            ['color', 'Colored BIPV'],
          ] as const)}
          <Sliders defs={SL.TYPOLOGY.bipv} />
        </>
      )}
      {S.ftype === 'origami' && (
        <>
          {sel('Tessellation grid', 'orGrid', [
            ['tri', 'Triangular'],
            ['hex', 'Hexagonal'],
            ['dia', 'Diamond'],
          ] as const)}
          {sel('Folds per module', 'orFolds', [
            [4, '4 folds'],
            [6, '6 folds'],
            [8, '8 folds'],
          ] as const)}
          <Sliders defs={SL.TYPOLOGY.origami} />
          <Check
            label="Sun-adaptive opening (follows the design sun)"
            checked={S.orAdapt}
            onChange={(v) => change({ orAdapt: v })}
          />
        </>
      )}
      {S.ftype === 'green' && (
        <>
          {sel('Planting system', 'grSys', [
            ['mod', 'Modular Living Wall'],
            ['trel', 'Trellis / Cable Climbers'],
            ['hyd', 'Hydroponic Felt'],
          ] as const)}
          <Sliders defs={SL.TYPOLOGY.green} />
        </>
      )}
      {S.ftype === 'eggcrate' && <Sliders defs={SL.TYPOLOGY.eggcrate} />}
      {S.ftype === 'etfe' && <Sliders defs={SL.TYPOLOGY.etfe} />}
      {!['perf', 'kin'].includes(S.ftype) && (
        <p className="note">
          New typologies sit on top of the perforated-panel base: motif, material, open area, depth, add-ons and the
          panel editor stay active and combine with the typology physics.
        </p>
      )}
      {kn && <p className="note">{kn}</p>}
    </Group>
  );
}

const ANGLE = SL.MOTIF.find((d) => d.k === 'angle')!;

function MotifGroup() {
  const nested = useNested();
  const S = useDesign((s) => s.params);
  const imgNote = useUi((s) => s.notes.img);
  const precedent = useUi((s) => s.path === 'precedent');
  const ref = useRef<HTMLInputElement>(null);
  return (
    <Group
      title={nested ? 'Motif & module' : 'Motif library'}
      icon={ic(Palette)}
      id="g-motif"
      open={precedent || undefined}
    >
      <Select
        label="Motif"
        value={S.motif}
        options={MOTIF_KEYS.map((k) => [k, MOTIFS[k][0]] as const)}
        onChange={(v) => change({ motif: v })}
      />
      <div className="row">
        <button type="button" className="btn small" onClick={() => ref.current?.click()}>
          Image input
        </button>
        {(S.imgPend || S.img) && (
          <button type="button" className="btn small primary" onClick={() => void rebuildFromPhoto()}>
            Rebuild from photo
          </button>
        )}
        {(S.imgPend || S.img) && (
          <button
            type="button"
            className="btn small"
            title="Legacy: map the photo to one motif and material"
            onClick={() => void (S.imgPend ? generateFromImage() : rematchImage())}
          >
            {S.imgPend ? 'Pattern match only' : 'Re-match pattern'}
          </button>
        )}
        {(S.imgPend || S.img) && (
          <button type="button" className="btn small" onClick={clearImage}>
            Clear
          </button>
        )}
      </div>
      <input
        ref={ref}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => e.target.files?.[0] && void loadImageFile(e.target.files[0])}
      />
      {imgNote && <p className="note">{imgNote}</p>}
      <PrecedentReport />
      <SegPreview />
      <Check label="Invert image (dark = open)" checked={S.imginv} onChange={(v) => change({ imginv: v })} />
      <Slider def={SL.SEGK} />
      <p className="note">
        The photo or sketch is split into zones from dark to light. Each zone gets its own opening density, so the
        panels follow the light and dark areas of the image. Everything runs in your browser; nothing is uploaded.
      </p>
      <Sliders defs={nested ? SL.MOTIF.filter((d) => d.k !== 'angle') : SL.MOTIF} />
      <Select
        label="Panel size (market formats)"
        value={S.panel?.label ?? 'free'}
        options={[
          ['free', 'Free module (base module size)'] as const,
          ...PANEL_SIZES.map((p) => [p.label, p.label] as const),
        ]}
        onChange={(v) => {
          const p = PANEL_SIZES.find((x) => x.label === v);
          change({ panel: p ? { w: p.w, h: p.h, label: p.label } : undefined });
        }}
      />
      {S.panel && (
        <p className="note">
          {PANEL_SIZES.find((p) => p.label === S.panel!.label)?.source ?? ''}. Rows and columns follow the panel; the
          base module size is not used.
        </p>
      )}
    </Group>
  );
}

function VariationGroup() {
  const gdir = useDesign((s) => s.params.gdir);
  const useBo = useMl((s) => s.useBo);
  const optn = useUi((s) => s.notes.optn);
  const job = async (label: string, kind: 'seedShuffle' | 'optimize') => {
    record();
    const out = kind === 'optimize' ? await runJob(label, { kind, useBo }) : await runJob(label, { kind });
    if (out?.message) useUi.getState().note('optn', out.message);
  };
  return (
    <Group title="Variation & optimize" icon={ic(Gauge)} id="g-var">
      <Sliders defs={SL.VARIATION} />
      <div className="row">
        <button type="button" className="btn small" onClick={() => void job('Shuffle seed', 'seedShuffle')}>
          Shuffle seed
        </button>
        <button type="button" className="btn small" onClick={() => void job('Optimize for performance', 'optimize')}>
          Optimize for performance
        </button>
      </div>
      {optn && <p className="note">{optn}</p>}
      <Select
        label="Density gradient (denser at…)"
        value={gdir}
        options={[
          ['none', 'Uniform'],
          ['right', 'Right edge'],
          ['left', 'Left edge'],
          ['top', 'Top'],
          ['bottom', 'Bottom'],
        ]}
        onChange={(v) => change({ gdir: v })}
      />
    </Group>
  );
}

const GLOBAL_WEIGHTS = new Set(['aes', 'imgw']);

/** Manual layout: pattern variation sliders, the density gradient and the panel transforms. */
function PatternVariation() {
  const gdir = useDesign((s) => s.params.gdir);
  return (
    <Group title="Variation & transforms" id="g-var">
      <Sliders defs={SL.VARIATION.filter((d) => !GLOBAL_WEIGHTS.has(d.k))} />
      <Select
        label="Density gradient (denser at…)"
        value={gdir}
        options={[
          ['none', 'Uniform'],
          ['right', 'Right edge'],
          ['left', 'Left edge'],
          ['top', 'Top'],
          ['bottom', 'Bottom'],
        ]}
        onChange={(v) => change({ gdir: v })}
      />
      <span className="group-label" id="g-xform">
        Panel transforms
      </span>
      <p className="note" style={{ margin: 0 }}>
        Click a panel in the Elevation view to rotate, scale, move or fold it on its own.
      </p>
      <Sliders defs={SL.TRANSFORMS} />
    </Group>
  );
}

/** Manual layout: the optimiser over the whole design, its aesthetic and image weights, and the seed. */
function GlobalOptimize() {
  const useBo = useMl((s) => s.useBo);
  const optn = useUi((s) => s.notes.optn);
  const job = async (label: string, kind: 'seedShuffle' | 'optimize') => {
    record();
    const out = kind === 'optimize' ? await runJob(label, { kind, useBo }) : await runJob(label, { kind });
    if (out?.message) useUi.getState().note('optn', out.message);
  };
  return (
    <Group title="Global optimization" id="g-opt">
      <Sliders defs={SL.VARIATION.filter((d) => GLOBAL_WEIGHTS.has(d.k))} />
      <div className="row">
        <button
          type="button"
          className="btn small primary"
          onClick={() => void job('Optimize for performance', 'optimize')}
        >
          Optimize for performance
        </button>
        <button type="button" className="btn small" onClick={() => void job('Shuffle seed', 'seedShuffle')}>
          Shuffle seed
        </button>
      </div>
      {optn && <p className="note">{optn}</p>}
    </Group>
  );
}

function ContextGroup() {
  const useOsm = useDesign((s) => s.params.useOsm);
  const osmNote = useUi((s) => s.notes.osm);
  const [pre, setPre] = useState<OsmPreset>('mid');
  return (
    <Group title="Context blocks" icon={ic(Building2)} id="g-ctx">
      <div className="callout" style={{ display: 'grid', gap: 8 }}>
        <b style={{ fontWeight: 500 }}>Site context (OpenStreetMap)</b>
        <span className="note" style={{ margin: 0 }}>
          Pulls nearby buildings and heights for the current location. Manual blocks A and B stay active.
        </span>
        <div className="row">
          <button
            type="button"
            className="btn small primary"
            title="Downloads nearby buildings (needs internet access to Overpass)"
            onClick={() => void fetchOsm(pre)}
          >
            Fetch OSM buildings
          </button>
          <button type="button" className="btn small" onClick={clearOsm}>
            Clear
          </button>
        </div>
        <Select
          label="Fallback preset (used if the API is offline or blocked)"
          value={pre}
          options={OSM_PRESET_NAMES}
          onChange={setPre}
        />
        <button type="button" className="btn small" onClick={() => applyOsmPreset(pre)}>
          Apply preset
        </button>
        <Check
          label="Use site context in shading"
          checked={useOsm}
          onChange={(v) => (useMl.getState().set({ sur: null }), change({ useOsm: v }))}
        />
        {osmNote && <span className="note">{osmNote}</span>}
      </div>
      <p className="note">
        Neighbouring buildings (height 0 = off). They cast shadows in 3D and block direct sun in the solar factor.
      </p>
      <Sliders defs={SL.CONTEXT} />
    </Group>
  );
}

function PerfModelGroup() {
  const nested = useNested();
  const hourly = useDesign((s) => s.params.hourly);
  const perFloor = useDesign((s) => !!s.params.perFloor);
  return (
    <Group
      title={nested ? 'Detailed performance & economics' : 'Detailed performance model'}
      icon={ic(CloudSun)}
      id="g-perf"
    >
      <Check label="Hourly thermal + daylight simulation" checked={hourly} onChange={(v) => change({ hourly: v })} />
      <Check
        label="Per-floor detail (slower)"
        checked={perFloor && hourly}
        disabled={!hourly}
        onChange={(v) => change({ perFloor: v || undefined })}
      />
      <p className="note">
        Runs an 8,760-hour (or 365-day synthetic) single-zone heat balance and hour-by-hour illuminance in a background
        worker, using the loaded .epw when available. The instant OTTV model stays the default. Per-floor detail splits
        it by floor: each floor gets its own width (massing), direction (twist) and screen openness, and the Performance
        page shows the floors side by side.
      </p>
      <Sliders defs={SL.PERFORMANCE} />
    </Group>
  );
}

function MaterialGroup() {
  const S = useDesign((s) => s.params);
  const mt = MATERIALS[S.mat];
  return (
    <Group title="Material" icon={ic(Palette)} id="g-mat">
      <Select
        label="Material"
        value={S.mat}
        options={ALL_MATERIAL_KEYS.map((k) => [k, MATERIALS[k][0]] as const)}
        onChange={setMaterial}
      />
      <p className="note">
        Emissivity {mt[2]} · conductivity {mt[3]} W/m·K · cost ×{mt[5]}
      </p>
      <Sliders defs={SL.ALBEDO} />
      <Select
        label="Second material (Off = single material)"
        value={S.mat2}
        options={[['none', 'Off'] as const, ...ALL_MATERIAL_KEYS.map((k) => [k, MATERIALS[k][0]] as const)]}
        onChange={(v) => change({ mat2: v })}
      />
      <Select
        label="Split direction"
        value={S.msplitDir}
        options={[
          ['v', 'Split left/right'],
          ['h', 'Split top/bottom'],
        ]}
        onChange={(v) => change({ msplitDir: v })}
      />
      <Sliders defs={SL.SPLIT} />
      <p className="note">
        Panels take the colour and weight of the material covering their position; the physics blends the two by area
        share.
      </p>
    </Group>
  );
}

function WindGroup() {
  const S = useDesign((s) => s.params);
  const M = useResult((s) => s.M);
  const src = S.wauto ? (S.wsrc ?? 'year') : 'manual';
  const pick = S.wauto ? pickWind(S) : null;
  const month = monthOfDoy(designDoy(S));
  return (
    <Group title="Wind" icon={ic(Wind)} id="g-wind">
      <Select<WindSource | 'manual'>
        label="Wind source"
        value={src}
        options={[
          ['month', 'Design month (weather file or monsoon)'],
          ['hour', S.epw ? 'Design hour (weather file)' : 'Design hour (needs a weather file)'],
          ['year', 'Year-round prevailing'],
          ['manual', 'Manual (sliders)'],
        ]}
        onChange={(v) => change(v === 'manual' ? { wauto: false } : { wauto: true, wsrc: v })}
      />
      <Sliders defs={SL.WIND} />
      <p className="note" role="status">
        {pick ? pick.label : `Manual: wind from ${S.wd}° at ${S.ws} m/s.`} The CFD preview and the wind & heat views use
        this wind; the design date ({doyLabel(designDoy(S))}) sets the month.
      </p>
      {S.epw && <WindRose epw={S.epw} month={month} wd={S.wd} />}
      {M && (
        <p className="note">
          Cp {M.Cp.toFixed(2)} ({M.Cp > 0 ? 'windward' : 'leeward / suction'}), through-screen {M.vt.toFixed(1)} m/s.
        </p>
      )}
      <p className="note">
        <Droplets size={12} aria-hidden /> Wind also drives the rain on the Runoff map.
      </p>
    </Group>
  );
}

/** Type-ahead city search over the 98 climate stations (v3 §6.2). */
function CitySearch() {
  const id = useId();
  const [q, setQ] = useState('');
  const pick = (v: string) => {
    const i = cityIndex(v);
    if (i < 0) return false;
    setCity(i);
    setQ('');
    return true;
  };
  return (
    <div className="field">
      <label htmlFor={id} className="field-label">
        Find a city
      </label>
      <input
        id={id}
        className="input"
        type="search"
        list={id + '-list'}
        autoComplete="off"
        placeholder={`Type to search ${ALL_CITIES.length} cities`}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          // a datalist choice arrives as a full name: apply it at once
          pick(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            pick(q);
          }
        }}
      />
      <datalist id={id + '-list'}>
        {ALL_CITIES.map((c, i) => (
          <option key={c[0]} value={c[0]}>
            {`GHI ${c[3]} kWh/m²/yr · ${CITY_SOURCE(i).startsWith('NASA') ? 'NASA POWER' : 'built-in'}`}
          </option>
        ))}
      </datalist>
    </div>
  );
}

/** 16-sector wind rose of the design month from the weather file; the line marks the wind the design uses. */
function WindRose({ epw, month, wd }: { epw: EpwData; month: number; wd: number }) {
  const r = windRose(epw, month),
    mx = Math.max(...r.share, 1e-9),
    R = 46,
    pt = (deg: number, len: number) => [
      60 + Math.sin((deg * Math.PI) / 180) * len,
      60 - Math.cos((deg * Math.PI) / 180) * len,
    ];
  const top = r.share.indexOf(mx);
  return (
    <figure className="wind-rose">
      <svg
        viewBox="0 0 120 120"
        role="img"
        aria-label={`Wind rose for ${MONTHS[month - 1]}: most often from ${Math.round(top * 22.5)}° (${Math.round(mx * 100)} % of hours). The design uses wind from ${wd}°.`}
      >
        <circle cx="60" cy="60" r={R} className="rose-ring" />
        <circle cx="60" cy="60" r={R / 2} className="rose-ring" />
        {r.share.map((s, i) => {
          const a = i * 22.5,
            L = (s / mx) * R,
            [x1, y1] = pt(a - 9, L),
            [x2, y2] = pt(a + 9, L);
          return (
            <path
              key={i}
              d={`M60,60 L${x1.toFixed(1)},${y1.toFixed(1)} L${x2.toFixed(1)},${y2.toFixed(1)} Z`}
              className="rose-petal"
            />
          );
        })}
        <line x1="60" y1="60" x2={pt(wd, R + 6)[0]} y2={pt(wd, R + 6)[1]} className="rose-design" />
        {(['N', 'E', 'S', 'W'] as const).map((t, i) => {
          const [x, y] = pt(i * 90, R + 11);
          return (
            <text key={t} x={x} y={y + 3} textAnchor="middle" className="rose-lbl">
              {t}
            </text>
          );
        })}
      </svg>
      <figcaption className="note">
        {MONTHS[month - 1]} wind rose from the weather file: petals show where the wind comes from; the line is the wind
        used.
      </figcaption>
    </figure>
  );
}
