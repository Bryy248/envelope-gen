import { ReportCard } from '../report/ReportCard';
import {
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
import { Card, Dialog } from '../../components/ui';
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
    'panels',
    <FileSpreadsheet key="i" size={20} strokeWidth={1.5} />,
    'All-layers CSV (per panel)',
    'Every panel with all 10 layer values',
  ],
  [
    'csv',
    <FileSpreadsheet key="j" size={20} strokeWidth={1.5} />,
    'Performance CSV',
    'The savings table and the A/B matrix',
  ],
];

export default function ExportPage() {
  const open = useUi((s) => s.dxfOpen);
  const [copied, setCopied] = useState(false);
  return (
    <div className="page">
      <h1 className="page-title">Export</h1>
      <p className="page-sub">
        Files are written in your browser and named {exportBase()}.*. Export geometry is the unrolled panel pattern
        (massing does not warp it), as fabrication drawings need. Native .skp, .rfa, GDL and .3dm are proprietary binary
        formats: use DXF or OBJ (Rhino, SketchUp, Revit, Archicad, Blender) or the JSON file for Grasshopper.
      </p>
      <div style={{ marginBottom: 16 }}>
        <ReportCard />
      </div>
      <div className="row" style={{ marginBottom: 16 }}>
        <button type="button" className="btn primary" onClick={() => void doExport('all')}>
          <Package size={18} strokeWidth={1.5} /> All formats (.zip)
        </button>
        <button type="button" className="btn" onClick={() => useUi.getState().set({ dxfOpen: true })}>
          DXF cut sheet (mm) with copy
        </button>
      </div>
      <div className="cols-3">
        {ITEMS.map(([k, icon, t, d]) => (
          <Card key={k} small title={t} action={icon}>
            <p className="note" style={{ marginTop: 0 }}>
              {d}
            </p>
            <button type="button" className="btn small" style={{ marginTop: 12 }} onClick={() => void doExport(k)}>
              <Download size={16} strokeWidth={1.5} /> Download
            </button>
          </Card>
        ))}
      </div>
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
