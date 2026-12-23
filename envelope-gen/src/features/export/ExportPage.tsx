import { ReportCard } from '../report/ReportCard';
import { exportAllFiles, exportReport, savingsCsv } from '../report/export';
import { groundTruth, groundTruthCsv, groundTruthRows } from '../../core/trace';
import { download } from '../../lib/storage';
import {
  Building2,
  Copy,
  Download,
  FileArchive,
  FileCode2,
  FileImage,
  FileJson,
  FileSpreadsheet,
  FileText,
  Package,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Card, Dialog, Tabs } from '../../components/ui';
import { dxfStr } from '../../core/export/formats';
import { doExport, exportBase, type ExportKind } from '../../state/actions';
import { engine } from '../../state/engine';
import { useUi } from '../../state/stores';

const ITEMS: [ExportKind, ReactNode, string, string][] = [
  ['png', <FileImage key="a" size={20} strokeWidth={1.5} />, 'PNG line art', 'Panel pattern and outline at 3,000 px'],
  ['pdf', <FileText key="b" size={20} strokeWidth={1.5} />, 'PDF vector lines', 'Hand-written vector PDF, no library'],
  [
    'svg',
    <FileCode2 key="c" size={20} strokeWidth={1.5} />,
    'SVG lines',
    'Outline, cut lines and typology layer in mm',
  ],
  [
    'json',
    <FileJson key="d" size={20} strokeWidth={1.5} />,
    'JSON for Grasshopper',
    'Parameters, panel geometry and metrics',
  ],
  [
    'dxf',
    <FileCode2 key="e" size={20} strokeWidth={1.5} />,
    'DXF (mm)',
    'Layers OUTLINE, CUT, FX_*, SUBFRAME for CNC/laser',
  ],
  ['dxfzip', <FileArchive key="f" size={20} strokeWidth={1.5} />, 'DXF (.zip)', 'Same DXF, zipped'],
  [
    'obj',
    <FileCode2 key="g" size={20} strokeWidth={1.5} />,
    'OBJ 3D mesh',
    'Extruded screen or blades, plus typology and sub-frame',
  ],
  ['objzip', <FileArchive key="h" size={20} strokeWidth={1.5} />, 'OBJ (.zip)', 'Same OBJ, zipped'],
  [
    'ifc',
    <Building2 key="k" size={20} strokeWidth={1.5} />,
    'IFC4 (BIM)',
    'Wall, screen, windows and components with a performance property set, for Revit, Archicad, BIMcollab',
  ],
  [
    'gbxml',
    <FileCode2 key="l" size={20} strokeWidth={1.5} />,
    'gbXML 7.03',
    'The zone behind the facade with windows and SHGC, for energy tools (validated against the official schema)',
  ],
];
const PERF_ITEMS: [ExportKind, ReactNode, string, string][] = [
  [
    'csv',
    <FileSpreadsheet key="j" size={20} strokeWidth={1.5} />,
    'Performance CSV',
    'The savings table and the A/B matrix',
  ],
  [
    'panels',
    <FileSpreadsheet key="i" size={20} strokeWidth={1.5} />,
    'All-layers CSV (per panel)',
    'Every panel with all 10 layer values',
  ],
];

function FileCard({
  title,
  icon,
  desc,
  onClick,
}: {
  title: string;
  icon: ReactNode;
  desc: string;
  onClick: () => void;
}) {
  return (
    <Card small title={title} action={icon}>
      <p className="note" style={{ marginTop: 0 }}>
        {desc}
      </p>
      <button type="button" className="btn small" style={{ marginTop: 12 }} onClick={onClick}>
        <Download size={16} strokeWidth={1.5} /> Download
      </button>
    </Card>
  );
}

export default function ExportPage() {
  const open = useUi((s) => s.dxfOpen);
  const [copied, setCopied] = useState(false);
  const [tab, setTab] = useState<'design' | 'perf' | 'savings'>('design');
  const [allOpen, setAllOpen] = useState(false);
  const busy = useUi((s) => !!s.job);
  const gtFile = (kind: 'csv' | 'json') => {
    const g = groundTruth(engine),
      nm = exportBase() + '-ground-truth';
    if (kind === 'csv') download(nm + '.csv', groundTruthCsv(g), 'text/csv');
    else
      download(
        nm + '.json',
        JSON.stringify({ steps: groundTruthRows(g), stages: g.stages, final: g.final, hourly: g.hourly }, null, 2),
        'application/json',
      );
  };
  return (
    <div className="page">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
        <h1 className="page-title">Export</h1>
        <button type="button" className="btn primary" onClick={() => setAllOpen(true)}>
          <Package size={18} strokeWidth={1.5} /> Export all
        </button>
      </div>
      <p className="page-sub">
        Files are written in your browser and named {exportBase()}.*. SketchUp: import the OBJ (SketchUp Pro, File →
        Import). Native .skp, .rfa, GDL and .3dm are closed formats; use OBJ, DXF, IFC or the JSON file for Grasshopper.
      </p>
      <Tabs
        label="Export groups"
        idBase="exp-tabs"
        value={tab}
        onChange={setTab}
        items={[
          ['design', 'Design'],
          ['perf', 'Performance & Ground truth'],
          ['savings', 'Savings'],
        ]}
        panels={{
          design: (
            <>
              <div className="row" style={{ marginBottom: 16 }}>
                <button type="button" className="btn" onClick={() => void doExport('all')}>
                  <FileArchive size={18} strokeWidth={1.5} /> All design files (.zip)
                </button>
                <button type="button" className="btn" onClick={() => useUi.getState().set({ dxfOpen: true })}>
                  DXF cut sheet (mm) with copy
                </button>
              </div>
              <div className="cols-3">
                {ITEMS.map(([k, icon, t, d]) => (
                  <FileCard key={k} title={t} icon={icon} desc={d} onClick={() => void doExport(k)} />
                ))}
              </div>
            </>
          ),
          perf: (
            <div className="grid">
              <ReportCard />
              <div className="cols-3">
                {PERF_ITEMS.map(([k, icon, t, d]) => (
                  <FileCard key={k} title={t} icon={icon} desc={d} onClick={() => void doExport(k)} />
                ))}
                <FileCard
                  title="Ground truth CSV"
                  icon={<FileSpreadsheet size={20} strokeWidth={1.5} />}
                  desc="Every formula step with its values, inputs and check"
                  onClick={() => gtFile('csv')}
                />
                <FileCard
                  title="Ground truth JSON"
                  icon={<FileJson size={20} strokeWidth={1.5} />}
                  desc="Steps, calculation stages, model checks and the hourly replay"
                  onClick={() => gtFile('json')}
                />
              </div>
            </div>
          ),
          savings: (
            <div className="grid">
              <Card title="Savings report" small>
                <p className="note" style={{ marginTop: 0 }}>
                  Bare glazing against this facade: energy, cost, CO₂, payback and the cumulative position over the
                  design life, with the what-if values set on the Savings page.
                </p>
                <div className="row" style={{ gap: 8 }}>
                  <button
                    type="button"
                    className="btn small primary"
                    disabled={busy}
                    onClick={() => void exportReport('pdf', { groundTruth: false, savingsOnly: true })}
                  >
                    <FileText size={16} strokeWidth={1.5} /> PDF report
                  </button>
                  <button
                    type="button"
                    className="btn small"
                    disabled={busy}
                    onClick={() => void exportReport('png', { groundTruth: false, savingsOnly: true })}
                  >
                    <FileImage size={16} strokeWidth={1.5} /> PNG report
                  </button>
                </div>
              </Card>
              <div className="cols-3">
                <FileCard
                  title="Savings CSV"
                  icon={<FileSpreadsheet size={20} strokeWidth={1.5} />}
                  desc="Bare glazing vs facade per metric, and the cumulative position per year"
                  onClick={() => download(exportBase() + '-savings.csv', savingsCsv(), 'text/csv')}
                />
              </div>
            </div>
          ),
        }}
      />
      <Dialog open={allOpen} onClose={() => setAllOpen(false)} title="Export all">
        <p className="note" style={{ marginTop: 0 }}>
          The complete facade: site and design, 2D and 3D views, every performance metric, facade components, savings,
          the Ground truth breakdown with its model checks, and the method.
        </p>
        <div className="grid">
          <button
            type="button"
            className="btn primary"
            disabled={busy}
            onClick={() => (setAllOpen(false), void exportReport('pdf', { groundTruth: true, full: true }))}
          >
            <FileText size={18} strokeWidth={1.5} /> Full report (PDF)
          </button>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => (setAllOpen(false), void exportReport('png', { groundTruth: true, full: true }))}
          >
            <FileImage size={18} strokeWidth={1.5} /> Full report (PNG)
          </button>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => (setAllOpen(false), void exportAllFiles())}
          >
            <FileArchive size={18} strokeWidth={1.5} /> All files and the full report (.zip)
          </button>
        </div>
      </Dialog>
      <Dialog
        open={open}
        onClose={() => useUi.getState().set({ dxfOpen: false })}
        title="DXF · CNC / laser cut sheet (mm)"
      >
        <textarea
          className="input"
          readOnly
          value={open && engine.B ? dxfStr(engine) : ''}
          style={{ height: 280, fontFamily: 'ui-monospace, monospace', fontSize: 12 }}
          aria-label="DXF text"
        />
        <div className="row" style={{ marginTop: 12 }}>
          <button
            type="button"
            className="btn primary"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(dxfStr(engine));
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              } catch {
                useUi.getState().toast('Clipboard is blocked. Select the text and copy it manually.', 'warn');
              }
            }}
          >
            <Copy size={16} strokeWidth={1.5} /> {copied ? 'Copied' : 'Copy'}
          </button>
          <button type="button" className="btn" onClick={() => useUi.getState().set({ dxfOpen: false })}>
            Close
          </button>
        </div>
      </Dialog>
    </div>
  );
}
