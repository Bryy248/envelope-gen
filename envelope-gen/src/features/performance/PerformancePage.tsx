import { Compass } from 'lucide-react';
import { ALL_CITIES } from '../../core/data/cities';
import { useMemo, useState, type ReactNode } from 'react';
import { Card, DeltaChip, KpiCard, PillTabs, Status, Tabs, type Level } from '../../components/ui';
import { GroundTruthPanel } from './GroundTruthPanel';
import { ReportCard } from '../report/ReportCard';
import { ComplianceCard, ModelNotesCard, Uncertainty } from './ModelQuality';
import { PerFloorCard } from './PerFloorCard';
import { ZoneCard } from './ZoneCard';
import { OttvTrend } from '../design/OttvTrend';
import { MATERIALS, ORIENTATIONS } from '../../core/data/tables';
import { nearest } from '../../core/climate/irradiance';
import { glazingOf } from '../../core/physics/building';
import { TUNE_LABEL, type ParetoMode, type TuneMetric } from '../../core/optimize';
import { record } from '../../state/actions';
import { engine, runJob } from '../../state/engine';
import { useDesign, useMl, useResult, useUi } from '../../state/stores';
import { makeView, viewDim, type OverlayMode } from '../../state/view';
import { ParetoChart } from './ParetoChart';
import { openFix } from '../fix/store';
import { currentKey, requestCfd, useCfd } from '../../state/cfd';

/** Pass thresholds of the metric tiles (level 2), used as the search target. */
const FIX_TARGET: Record<TuneMetric, number> = { cooling: 35, daylight: 55, glare: 10, wind: 1, payback: 10 };

const fmt = (v: number, d?: number) =>
  Math.abs(v) >= 1000
    ? Math.round(v).toLocaleString('en-US')
    : (+v).toFixed(d == null ? (Math.abs(v) < 10 ? 2 : 1) : d);
const lv = (l: number): Level => (l === 2 ? 'g' : l === 1 ? 'o' : 'r');
const VERDICT: Record<Level, string> = { g: 'Good', o: 'Moderate', r: 'Needs work' };

/** Plain-language tooltips. Legacy `GL` glossary + `PERF_TIP`. */
const GLOSS: Record<string, string> = {
  'Cooling energy saved': 'Cooling energy the facade saves per year compared with bare glass.',
  'EUI, cooling': 'Cooling energy per m² of floor per year. Lower is better.',
  'Payback · NPV · IRR': 'Years to recover the extra cost, plus net present value and internal rate of return.',
  'Fractal dimension D': 'How complex and layered the pattern is. 1.5–1.8 is typical of natural forms.',
  'Visual diversity, perplexity': 'How varied the panel pattern looks. About 6 is balanced.',
  'Rhythm & massing harmony': 'How evenly the panels and massing repeat across the facade.',
  'Material + install cost': 'Total cost of the screen material and its installation.',
  'Envelope mode': 'One facade, or all four sides evaluated together.',
  Mullions: 'Vertical frame members between glass panels.',
  Transoms: 'Horizontal frame members between glass panels.',
  'Dead load': 'Permanent weight of the facade on the structure.',
  'PMV · PPD': 'Predicted thermal comfort vote and the percent of people dissatisfied.',
  'Spatial daylight autonomy, sDA':
    'Share of floor depth meeting the daylight target (IES LM-83). See it per panel in the Daylight layer.',
  'Annual sunlight exposure, ASE':
    'Share of the year with excess direct sun, a proxy for glare risk. See the Glare layer for where it concentrates.',
  'Wind load on screen': 'Net wind pressure on the screen at the design wind. See it per panel in the Wind load layer.',
  'Pressure side': 'Windward panels see pressure, leeward and edge panels see suction.',
  'Embodied carbon (screen)': 'Embodied carbon of the screen material. See it per panel in the Carbon layer.',
};
const JUMP: Record<string, OverlayMode> = {
  'Spatial daylight autonomy, sDA': 'daylight',
  'Annual sunlight exposure, ASE': 'glare',
  'Embodied carbon (screen)': 'carbon',
  'Wind load on screen': 'pressure',
  'Pressure side': 'pressure',
  'Cooling energy saved': 'heat',
};

function Row({ l, v, delta }: { l: string; v: ReactNode; delta?: ReactNode }) {
  const key = Object.keys(GLOSS).find((k) => l.startsWith(k));
  const jump = Object.keys(JUMP).find((k) => l.startsWith(k));
  const go = () => {
    if (!jump) return;
    const view = useDesign.getState().params.view;
    useDesign.getState().set({ view: makeView(viewDim(view), JUMP[jump]) });
    useUi.getState().set({ section: 'design' });
  };
  return (
    <div
      className={'mrow' + (jump ? ' jump' : '')}
      title={key ? GLOSS[key] + (jump ? ' Click to open the layer.' : '') : undefined}
      onClick={go}
    >
      <span>{l}</span>
      <span>
        {v} {delta}
      </span>
    </div>
  );
}

export default function PerformancePage() {
  const M = useResult((s) => s.M)!;
  const B = useResult((s) => s.B)!;
  const prev = useResult((s) => s.prev);
  const S = useDesign((s) => s.params);
  const baseline = useUi((s) => s.baseline);
  const currency = useUi((s) => s.currency);
  const idr = useUi((s) => s.idrTariff);
  const paretoMode = useMl((s) => s.paretoMode);
  const [parN, setParN] = useState(48);
  const [tab, setTab] = useState<'perf' | 'truth'>('perf');
  const [tuneNote, setTuneNote] = useState(
    'Click a red or amber metric to search until it passes; click a green one to fine-tune it once. Facade type, motif, material and massing stay the same.',
  );
  const n = ALL_CITIES[nearest(S).i];
  // CFD preview results replace the quick wind and heat figures once a run has settled for this exact design
  const rev = useResult((s) => s.rev);
  const cfdKpi = useCfd((s) => s.kpi),
    cfdKey = useCfd((s) => s.kpiKey),
    cfdBusy = useCfd((s) => s.requested || (s.overlay !== null && !s.frame?.steady)),
    cfdSteps = useCfd((s) => s.frame?.steps ?? 0);
  const cfd = useMemo(() => (cfdKpi && cfdKey === currentKey() ? cfdKpi : null), [cfdKpi, cfdKey, rev]); // eslint-disable-line react-hooks/exhaustive-deps
  const windLoad = cfd ? cfd.load : M.load,
    windSrc = cfd ? 'CFD preview' : 'quick model';
  const ov = M.ottv <= 35 ? 2 : M.ottv <= 45 ? 1 : 0,
    sv = M.sDA >= 55 ? 2 : M.sDA >= 40 ? 1 : 0,
    av = M.ASE <= 10 ? 2 : M.ASE <= 25 ? 1 : 0,
    wv = windLoad <= 1 ? 2 : windLoad <= 2 ? 1 : 0,
    pv = !Number.isFinite(M.pay) ? 0 : M.pay <= 10 ? 2 : M.pay <= 20 ? 1 : 0;
  const money = (usdPerKwhValueKwh: number) =>
    currency === 'IDR'
      ? 'Rp ' + Math.round(usdPerKwhValueKwh * idr).toLocaleString('en-US')
      : '$' + Math.round(usdPerKwhValueKwh * S.tar).toLocaleString('en-US');
  const issues: [string, number][] = [];
  if (ov < 2)
    issues.push([`cooling load ${M.ottv.toFixed(1)} W/m² is ${ov ? 'above' : 'well above'} the 35 W/m² SNI limit`, ov]);
  if (sv < 2) issues.push([`daylight autonomy ${M.sDA.toFixed(0)} % is ${sv ? 'borderline' : 'low'}`, sv]);
  if (av < 2) issues.push([`glare risk (ASE ${M.ASE.toFixed(0)} %) is ${av ? 'borderline' : 'high'}`, av]);
  if (wv < 2) issues.push([`wind load ${windLoad.toFixed(2)} kPa is ${wv ? 'borderline' : 'high'}`, wv]);
  issues.sort((a, b) => a[1] - b[1]);
  const tiles: [TuneMetric, string, string, string, number][] = [
    ['cooling', 'Cooling', M.ottv.toFixed(1) + ' W/m²', 'SNI limit 35', ov],
    ['daylight', 'Daylight (sDA)', M.sDA.toFixed(0) + ' %', 'target ≥ 55', sv],
    ['glare', 'Glare (ASE)', M.ASE.toFixed(0) + ' %', 'target ≤ 10', av],
    ['wind', 'Wind load', windLoad.toFixed(cfd ? 3 : 2) + ' kPa', 'lower is better · ' + windSrc, wv],
    ['payback', 'Payback', Number.isFinite(M.pay) ? M.pay.toFixed(1) + ' yr' : 'n/a', 'cost recovery', pv],
  ];
  const tune = async (k: TuneMetric) => {
    record();
    setTuneNote('Optimizing ' + TUNE_LABEL[k] + '…');
    const out = await runJob('Tuning ' + TUNE_LABEL[k], { kind: 'metric', key: k });
    if (out?.message) setTuneNote(out.message);
  };
  const explore = async () => {
    const out = await runJob('Exploring designs', { kind: 'pareto', n: parN }, { apply: false });
    if (out?.pareto) useMl.getState().set({ pareto: out.pareto });
  };
  const dl = (cur: number, prv: number | undefined, downGood: boolean, digits = 1, unit = '') =>
    prv == null || Math.abs(cur - prv) < 1e-6 ? null : (
      <DeltaChip value={cur - prv} better={downGood ? cur < prv : cur > prv} digits={digits} unit={unit} />
    );
  const live = B.cells.filter((q) => !q.out);
  const g = glazingOf(S),
    st = M.str;
  return (
    <div className="page">
      <h1 className="page-title">Performance</h1>
      <ReportCard />
      <Tabs
        label="Performance views"
        idBase="perf-tabs"
        value={tab}
        onChange={setTab}
        items={[
          ['perf', 'Performance'],
          ['truth', 'Ground truth'],
        ]}
        panels={{
          perf: (
            <>
              <p className="page-sub">
                Climate basis: {n[0]}. Shading block {(M.block * 100).toFixed(0)} %.{' '}
                {M.hourly ? 'Hourly simulation active for this result.' : 'Instant OTTV model.'} Full numeric comparison
                in Savings.
              </p>
              <div className="kpi-grid">
                <KpiCard
                  label="OTTV"
                  value={M.ottv.toFixed(1)}
                  unit="W/m²"
                  trend={<OttvTrend />}
                  chip={<DeltaChip value={-M.red} better={M.red > 0} />}
                  caption={
                    <span className="row" style={{ gap: 8 }}>
                      <Status level={lv(ov)} text={VERDICT[lv(ov)]} />
                      vs bare glazing {M.base.toFixed(1)}
                      {baseline && dl(M.ottv, baseline.ottv, true)}
                      <Uncertainty m="ottv" />
                    </span>
                  }
                />
                <KpiCard
                  label="Cooling energy saved"
                  value={fmt(M.kWh, 0)}
                  unit="kWh/yr"
                  caption={`${money(M.net)} per year · CO₂ avoided ${fmt(M.co2, 0)} kg/yr`}
                />
                <KpiCard
                  label="Daylight (sDA)"
                  value={M.sDA.toFixed(0)}
                  unit="%"
                  chip={dl(M.sDA, prev?.sDA, false, 0, '%')}
                  caption={
                    <>
                      Target ≥ 55 % of floor depth (IES LM-83). ASE {M.ASE.toFixed(0)} %, target ≤ 10 %.{' '}
                      <Uncertainty m="sDA" />
                    </>
                  }
                />
                <KpiCard
                  label="Material + install cost"
                  value={'$' + fmt(M.cost, 0)}
                  caption={`Payback ${M.pay.toFixed(1)} yr · NPV $${fmt(M.npv, 0)} · IRR ${M.irr > -49 ? M.irr.toFixed(1) + '%' : 'n/a'}`}
                />
              </div>

              <div className="cols-2" style={{ marginTop: 16 }}>
                <Card
                  title={`${tiles.filter((t) => t[4] === 2).length} of ${tiles.length} metrics on target`}
                  small
                  action={
                    <button
                      type="button"
                      className="btn small"
                      onClick={() =>
                        useUi.getState().set({
                          baseline: baseline
                            ? null
                            : { ottv: M.ottv, sDA: M.sDA, ASE: M.ASE, load: M.load, embC: M.embC, kWh: M.kWh },
                        })
                      }
                    >
                      {baseline ? 'Clear baseline' : 'Set as baseline'}
                    </button>
                  }
                >
                  <p className="callout" style={{ margin: '0 0 12px' }}>
                    {issues.length ? (
                      <>
                        <Status level={lv(issues[0][1])} text={VERDICT[lv(issues[0][1])]} />:{' '}
                        {issues
                          .slice(0, 3)
                          .map((i) => i[0])
                          .join('; ')}
                        .
                      </>
                    ) : (
                      <>
                        <Status level="g" text="On target" />: cooling, daylight, glare and wind load are within their
                        guide ranges.
                      </>
                    )}
                  </p>
                  <div className="tiles" id="auto-design">
                    {tiles.map(([k, l, v, cap, lev]) => (
                      <button
                        key={k}
                        type="button"
                        className={'tile' + (lev === 2 ? '' : ' fail')}
                        title={
                          lev === 2
                            ? 'On target. Click to fine-tune anyway.'
                            : 'Search for a passing option for ' + TUNE_LABEL[k]
                        }
                        onClick={() => (lev === 2 ? void tune(k) : openFix(k, FIX_TARGET[k]))}
                      >
                        <span className="lbl">{l}</span>
                        <b>{v}</b>
                        <span className="row" style={{ gap: 6 }}>
                          <Status level={lv(lev)} text={VERDICT[lv(lev)]} />
                          <span className="lbl">{cap}</span>
                        </span>
                        {lev !== 2 && <span className="fix-go">Find a passing option →</span>}
                      </button>
                    ))}
                  </div>
                  <p className="note">{tuneNote}</p>
                </Card>
                <Card
                  title="Pareto front · multi-objective trade-offs"
                  small
                  action={<Compass size={18} strokeWidth={1.5} aria-hidden />}
                >
                  <div id="pareto" className="row" style={{ marginBottom: 12 }}>
                    <PillTabs
                      small
                      label="Pareto axes"
                      items={[
                        ['sda', 'OTTV vs sDA'],
                        ['dgp', 'OTTV vs DGP'],
                        ['cost', 'OTTV vs Cost'],
                      ]}
                      value={paretoMode}
                      onChange={(m: ParetoMode) => useMl.getState().set({ paretoMode: m })}
                    />
                    <select
                      className="select"
                      style={{ width: 90 }}
                      value={parN}
                      aria-label="Number of designs"
                      onChange={(e) => setParN(+e.target.value)}
                    >
                      {[36, 48, 96].map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                    <button type="button" className="btn small primary" onClick={() => void explore()}>
                      Explore designs
                    </button>
                  </div>
                  <ParetoChart />
                </Card>
              </div>

              <div className="cols-3" style={{ marginTop: 16 }}>
                <Card title="Energy & cost" small action={<Status level={lv(ov)} text={VERDICT[lv(ov)]} />}>
                  <Row l="Cooling energy saved" v={fmt(M.kWh, 0) + ' kWh/yr'} />
                  <Row l="Cost saved" v={money(M.net) + '/yr'} />
                  <Row l="CO₂ avoided" v={fmt(M.co2, 0) + ' kg/yr'} />
                  <Row l="EUI, cooling" v={`${M.eui.toFixed(1)} kWh/m²·yr (baseline ${M.eui0.toFixed(1)})`} />
                  <Row
                    l="Payback · NPV · IRR"
                    v={`${M.pay.toFixed(1)} yr · $${fmt(M.npv, 0)} · ${M.irr > -49 ? M.irr.toFixed(1) + '%' : 'n/a'}`}
                  />
                  <Row l="Material + install cost" v={'$' + fmt(M.cost, 0)} />
                  <Row
                    l="Embodied carbon (screen)"
                    v={fmt(M.embC, 0) + ' kgCO₂'}
                    delta={dl(M.embC, prev?.embC, true, 0, ' kg')}
                  />
                  {M.kin && (
                    <>
                      <h3 className="subhead">Kinetic louvers</h3>
                      <Row l="Annual mean blade angle" v={M.kin.theta.toFixed(0) + '° (0 closed, 90 open)'} />
                      <Row l="Annual solar transmission" v={(M.kin.T * 100).toFixed(0) + '%'} />
                      <Row
                        l="Mean angle at design sun"
                        v={(live.reduce((s, q) => s + (q.theta || 0), 0) / Math.max(1, live.length)).toFixed(0) + '°'}
                      />
                    </>
                  )}
                </Card>
                <Card
                  title="Comfort & daylight"
                  small
                  action={<Status level={lv(Math.min(sv, av))} text={VERDICT[lv(Math.min(sv, av))]} />}
                >
                  <Row
                    l="Spatial daylight autonomy, sDA"
                    v={M.sDA.toFixed(0) + '%'}
                    delta={baseline ? dl(M.sDA, baseline.sDA, false, 0, '%') : dl(M.sDA, prev?.sDA, false, 0, '%')}
                  />
                  <div className="bar" aria-hidden>
                    <i style={{ width: Math.min(100, M.sDA) + '%' }} />
                  </div>
                  <p className="note">Target ≥ 55% of the floor depth (IES LM-83).</p>
                  <Row
                    l="Annual sunlight exposure, ASE"
                    v={M.ASE.toFixed(0) + '%'}
                    delta={baseline ? dl(M.ASE, baseline.ASE, true, 0, '%') : dl(M.ASE, prev?.ASE, true, 0, '%')}
                  />
                  <div className="bar" aria-hidden>
                    <i style={{ width: Math.min(100, M.ASE) + '%', background: 'var(--amber)' }} />
                  </div>
                  <p className="note">Target ≤ 10%. Above this, glare becomes likely.</p>
                  {M.comfort && (
                    <>
                      <h3 className="subhead">Thermal comfort (Fanger)</h3>
                      <Row l="Operative temperature" v={M.comfort.top.toFixed(1) + ' °C'} />
                      <Row l="PMV · PPD" v={`${M.comfort.pmv.toFixed(2)} · ${M.comfort.ppd.toFixed(0)} %`} />
                      <Row
                        l="PMV with bare glazing"
                        v={`${M.comfortBare!.pmv.toFixed(2)} (${M.comfortBare!.ppd.toFixed(0)} % PPD)`}
                      />
                      <Row l="Inner glass surface" v={M.comfort.tg.toFixed(1) + ' °C'} />
                      <Row l="DGP" v={fmt(M.dgp || 0, 0) + ' %'} />
                    </>
                  )}
                  {M.day2d && (
                    <>
                      <h3 className="subhead">Daylight grid 16×12</h3>
                      <Row l="sDA (2D sensors)" v={M.day2d.sda2.toFixed(0) + ' %'} />
                      <Row l="Inter-reflected component" v={M.day2d.irc.toFixed(1) + ' % DF'} />
                    </>
                  )}
                </Card>
                <Card title="Wind, water & city" small action={<Status level={lv(wv)} text={VERDICT[lv(wv)]} />}>
                  <Row
                    l="Wind load on screen"
                    v={windLoad.toFixed(cfd ? 3 : 2) + ' kPa · ' + windSrc}
                    delta={cfd ? undefined : dl(M.load, prev?.load, true, 2, ' kPa')}
                  />
                  <Row l="Pressure side" v={`${M.Cp.toFixed(2)} Cp (${M.Cp > 0 ? 'windward' : 'leeward / suction'})`} />
                  {M.wpk != null && (
                    <>
                      <Row l="Peak local Cp" v={M.wpk.toFixed(2)} />
                      <Row l="Peak pressure / suction" v={(M.wkpa! * 1000).toFixed(1) + ' Pa'} />
                    </>
                  )}
                  <h3 className="subhead">Site wind & heat · CFD preview</h3>
                  {cfd ? (
                    <>
                      <Row
                        l="Pedestrian wind (mean / fastest 5 %)"
                        v={`${cfd.pedMean.toFixed(1)} / ${cfd.pedP95.toFixed(1)} m/s`}
                      />
                      <Row l="Corner speed-up" v={(cfd.pedRatio * 100).toFixed(0) + ' % of free stream'} />
                      <Row l="Facade pressure difference" v={cfd.faceDp.toFixed(1) + ' Pa'} />
                      <Row
                        l="Near-ground air warming (CFD)"
                        v={
                          (cfd.airMean >= 0 ? '+' : '') +
                          cfd.airMean.toFixed(1) +
                          ' K (max +' +
                          cfd.airMax.toFixed(1) +
                          ' K)'
                        }
                      />
                      <Row
                        l="UTCI around the building"
                        v={`${cfd.utciMean.toFixed(1)} °C · ${cfd.utciBand.toLowerCase()}`}
                      />
                      <Row l="Area at strong heat stress or worse" v={(cfd.hotShare * 100).toFixed(0) + ' %'} />
                      {cfd.capped && (
                        <p className="note">
                          The wake kept shedding vortices, so these are time averages over{' '}
                          {cfd.steps.toLocaleString('en-US')} iterations.
                        </p>
                      )}
                    </>
                  ) : (
                    <div className="row" style={{ justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      <span className="note" style={{ margin: 0, flex: '1 1 220px' }}>
                        {cfdBusy
                          ? `Running the CFD preview… iteration ${cfdSteps.toLocaleString('en-US')}.`
                          : 'Wind load above uses the quick model. Run the CFD preview for pedestrian wind, air warming and UTCI around this design.'}
                      </span>
                      <button type="button" className="btn small" onClick={requestCfd} disabled={cfdBusy}>
                        Run CFD preview
                      </button>
                    </div>
                  )}
                  <p className="note">Open the Runoff overlay to see where rainwater and staining risk concentrate.</p>
                  {M.uhi && (
                    <>
                      <h3 className="subhead">Heat island & reflection</h3>
                      <Row l="Reflected solar to street" v={M.uhi.q.toFixed(1) + ' W/m²'} />
                      <Row l="Facade effective albedo" v={M.uhi.rho.toFixed(2)} />
                      <Row l="Local air warming" v={(M.uhi.dTa >= 0 ? '+' : '') + M.uhi.dTa.toFixed(2) + ' °C'} />
                      {M.fx && M.fx.type === 'green' && (
                        <Row
                          l="Net with evapotranspiration"
                          v={(M.uhi.net >= 0 ? '+' : '') + M.uhi.net.toFixed(2) + ' °C'}
                        />
                      )}
                    </>
                  )}
                  {M.aes && (
                    <>
                      <h3 className="subhead">
                        Aesthetics{' '}
                        <Status
                          level={M.aes.score > 0.7 ? 'g' : M.aes.score > 0.45 ? 'o' : 'r'}
                          text={M.aes.score > 0.7 ? 'Good' : M.aes.score > 0.45 ? 'Moderate' : 'Needs work'}
                        />
                      </h3>
                      <Row l="Fractal dimension D (target ≈1.5–1.8)" v={M.aes.D.toFixed(2)} />
                      <Row l="Visual diversity, perplexity (target ≈6)" v={M.aes.PP.toFixed(1)} />
                      <Row l="Rhythm & massing harmony" v={(M.aes.harm * 100).toFixed(0) + '%'} />
                    </>
                  )}
                </Card>
              </div>

              <div className="cols-3" style={{ marginTop: 16 }}>
                <Card title="Building zone & glazing" small>
                  <Row l="Envelope mode" v={S.env360 ? 'Full 360° · 4 sides' : 'Single facade'} />
                  <Row l="EUI cooling" v={fmt(M.eui) + ' kWh/m²·yr'} />
                  {M.euiNet != null && <Row l="EUI net (cool + light − PV)" v={fmt(M.euiNet) + ' kWh/m²·yr'} />}
                  {M.fa != null && <Row l="Zone floor area" v={fmt(M.fa, 0) + ' m²'} />}
                  {M.env360 && (
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>Side</th>
                            <th className="r">OTTV</th>
                            <th className="r">sDA</th>
                            <th className="r">kWh</th>
                          </tr>
                        </thead>
                        <tbody>
                          {M.env360.map((e) => (
                            <tr key={e.az}>
                              <td>{ORIENTATIONS[e.az] || e.az + '°'}</td>
                              <td className="r">{fmt(e.ottv, 1)}</td>
                              <td className="r">{fmt(e.sDA, 0)}%</td>
                              <td className="r">{Math.round(e.ec + e.L1).toLocaleString('en-US')}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  <h3 className="subhead">Glazing</h3>
                  <Row l="Spec" v={g.n} />
                  <Row l="U · SHGC · VLT" v={`${g.U.toFixed(2)} · ${g.S.toFixed(2)} · ${g.V.toFixed(2)}`} />
                </Card>
                {st && (
                  <Card title="Structure & dead load" small>
                    <Row l="Mullions" v={fmt(st.mull, 0) + ' m'} />
                    <Row l="Transoms" v={fmt(st.trans, 0) + ' m'} />
                    <Row l="Anchor brackets" v={Math.round(st.anch) + ' pcs'} />
                    <Row l="Expansion gap / bay · / floor" v={`${st.gapH.toFixed(1)} · ${st.gapV.toFixed(1)} mm`} />
                    <Row l="Dead load" v={st.kPa.toFixed(2) + ' kPa'} />
                    <Row l="Total mass" v={st.ton.toFixed(1) + ' ton'} />
                    <details style={{ marginTop: 8 }}>
                      <summary className="note" style={{ cursor: 'pointer' }}>
                        Mass breakdown
                      </summary>
                      {Object.entries(st.parts)
                        .filter((p) => p[1] > 0)
                        .map((p) => (
                          <Row key={p[0]} l={p[0]} v={fmt(p[1] * (S.env360 ? 4 : 1), 0) + ' kg'} />
                        ))}
                    </details>
                  </Card>
                )}
                {M.fx && (
                  <Card title={M.fx.name} small>
                    {M.fx.rows.map((r) => (
                      <Row
                        key={r[0]}
                        l={r[0]}
                        v={
                          (Math.abs(r[1]) >= 1000
                            ? Math.round(r[1]).toLocaleString('en-US')
                            : (+r[1]).toFixed(Math.abs(r[1]) < 10 ? 2 : 1)) +
                          ' ' +
                          r[2]
                        }
                      />
                    ))}
                  </Card>
                )}
                <Card title="Panel schedule" small>
                  <PanelSchedule />
                </Card>
              </div>
              {M.perFloor && (
                <div style={{ marginTop: 16 }}>
                  <PerFloorCard floors={M.perFloor} />
                </div>
              )}
              {M.zones && M.firm && (
                <div style={{ marginTop: 16 }}>
                  <ZoneCard zones={M.zones} firm={M.firm} rows={M.vxRows} />
                </div>
              )}
              <div className="cols-2" style={{ marginTop: 16 }}>
                <ModelNotesCard />
                <ComplianceCard />
              </div>
            </>
          ),
          truth: <GroundTruthPanel />,
        }}
      />
    </div>
  );
}

/** Panels grouped by openness, like a door schedule. Legacy `scheduleHTML`. */
function PanelSchedule() {
  const B = engine.B,
    S = useDesign.getState().params;
  if (!B) return null;
  const bands: [number, number][] = [
    [0, 20],
    [20, 40],
    [40, 60],
    [60, 80],
    [80, 101],
  ];
  const rows = bands
    .map(([lo, hi]) => {
      let n = 0,
        A = 0;
      B.cells.forEach((c) => {
        if (c.out) return;
        const op = (1 - (c.o || 0)) * 100;
        if (op >= lo && op < hi) {
          n++;
          A += c.cw * c.ch || 0;
        }
      });
      return { lo, hi, n, A };
    })
    .filter((r) => r.n > 0);
  const totN = B.cells.filter((c) => !c.out).length,
    totA = rows.reduce((s, r) => s + r.A, 0);
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Band (open %)</th>
            <th className="r">Count</th>
            <th className="r">Area</th>
            <th>Material</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.lo}>
              <td>
                {r.lo}–{r.hi === 101 ? 100 : r.hi} %
              </td>
              <td className="r">{r.n}</td>
              <td className="r">{r.A.toFixed(1)} m²</td>
              <td>{MATERIALS[S.mat][0]}</td>
            </tr>
          ))}
          <tr className="hl">
            <td>Total</td>
            <td className="r">{totN}</td>
            <td className="r">{totA.toFixed(1)} m²</td>
            <td>—</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
