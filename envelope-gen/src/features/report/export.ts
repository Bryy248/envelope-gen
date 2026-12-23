// Export reports (performance, savings, full) as PDF or PNG, and every file of the design in one ZIP.
import { download } from '../../lib/storage';
import { zip, type ZipEntry } from '../../core/export/zip';
import { csvStr, dxfStr, jsonStr, objStr, panelCsv, pdfStr, svgStr } from '../../core/export/formats';
import { gbxmlStr } from '../../core/export/gbxml';
import { ifcStr } from '../../core/export/ifc';
import { groundTruth, groundTruthCsv, groundTruthRows } from '../../core/trace';
import { pngBlob } from '../../render/elevation2d';
import { exportBase } from '../../state/actions';
import { engine } from '../../state/engine';
import { savingsInputs } from '../../state/savings';
import { siteName } from '../../state/site';
import { useLibrary, useUi } from '../../state/stores';
import { buildCatalogReport, buildComplianceReport, buildReport, type ReportOptions } from './content';
import type { BuildingCode } from '../../core/quality/compliance';
import type { CatalogEntry } from '../../core/catalog';
import { layout } from './layout';
import { loadReportFont, stack, toCanvases, toPdf } from './paint';
import { savingsOf } from './savings';

const blobOf = (cv: HTMLCanvasElement) =>
  new Promise<Blob>((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('PNG encoding failed'))), 'image/png'));
const bytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer());

const suffix = (o: ReportOptions) =>
  o.savingsOnly ? '-savings-report' : o.full ? '-full-report' : o.groundTruth ? '-report-with-ground-truth' : '-report';

async function render(o: ReportOptions) {
  await loadReportFont();
  const { blocks, title } = await buildReport(o);
  const base = exportBase() + suffix(o);
  return { base, title, doc: layout(blocks, `${title} · ${base}`, 'Envelope Gen · design-stage estimate') };
}

export async function exportReport(kind: 'pdf' | 'png', o: ReportOptions): Promise<void> {
  const ui = useUi.getState();
  ui.set({ job: { label: 'Preparing the report', progress: 0.1 } });
  try {
    const { base, title, doc } = await render(o);
    ui.set({ job: { label: 'Preparing the report', progress: 0.5 } });
    if (kind === 'pdf') download(base + '.pdf', await toPdf(doc, title), 'application/pdf');
    else {
      const pages = await toCanvases(doc);
      // one tall PNG while it stays within canvas limits, otherwise one PNG per page in a ZIP
      if (pages.length <= 12) download(base + '.png', await blobOf(stack(pages)), 'image/png');
      else {
        const files: ZipEntry[] = [];
        for (let i = 0; i < pages.length; i++)
          files.push([`${base}-page-${String(i + 1).padStart(2, '0')}.png`, await bytes(await blobOf(pages[i]))]);
        download(base + '-png.zip', zip(files), 'application/zip');
      }
    }
    ui.toast(`Downloaded the ${kind.toUpperCase()} report (${doc.pages.length} pages).`, 'good');
  } catch (e) {
    ui.toast('Report failed: ' + (e instanceof Error ? e.message : String(e)), 'warn');
  } finally {
    ui.set({ job: null });
  }
}

export function savingsCsv(): string {
  const o = savingsInputs(),
    sv = savingsOf(engine.S, engine.M!, o),
    q = (x: unknown) => '"' + String(x).replace(/"/g, '""') + '"';
  const lines = [
    ['Metric', 'Unit', 'Bare glazing', 'With facade', 'Saved'].map(q).join(','),
    ...sv.rows.map((r) => [r.label, r.unit, r.bare, r.facade, r.bare - r.facade].map(q).join(',')),
    '',
    ['Year', 'Cumulative', 'Discounted'].map(q).join(','),
    ...sv.cumulative.map((v, i) => [i, v, sv.discounted[i]].map(q).join(',')),
  ];
  return lines.join('\n');
}

/** Every design file, all CSV/JSON data and the full PDF report in one ZIP. */
export async function exportAllFiles(): Promise<void> {
  const ui = useUi.getState();
  if (!engine.B || !engine.M) return;
  ui.set({ job: { label: 'Packing all files', progress: 0.1 } });
  try {
    const nm = exportBase(),
      site = siteName(),
      gt = groundTruth(engine);
    const { base, title, doc } = await render({ groundTruth: true, full: true });
    ui.set({ job: { label: 'Packing all files', progress: 0.6 } });
    const files: ZipEntry[] = [
      [`design/${nm}.dxf`, dxfStr(engine)],
      [`design/${nm}.obj`, objStr(engine)],
      [`design/${nm}.svg`, svgStr(engine)],
      [`design/${nm}-lines.pdf`, pdfStr(engine)],
      [`design/${nm}.png`, await bytes(await pngBlob(engine))],
      [`design/${nm}.json`, jsonStr(engine)],
      [`design/${nm}.ifc`, ifcStr(engine, site)],
      [`design/${nm}.gbxml`, gbxmlStr(engine, site)],
      [`performance/${nm}-performance.csv`, csvStr(engine, useLibrary.getState().variants)],
      [`performance/${nm}-panels.csv`, panelCsv(engine)],
      [`ground-truth/${nm}-ground-truth.csv`, groundTruthCsv(gt)],
      [
        `ground-truth/${nm}-ground-truth.json`,
        JSON.stringify({ steps: groundTruthRows(gt), stages: gt.stages, final: gt.final, hourly: gt.hourly }, null, 2),
      ],
      [`savings/${nm}-savings.csv`, savingsCsv()],
      [`${base}.pdf`, await bytes(await toPdf(doc, title))],
    ];
    download(nm + '-all.zip', zip(files), 'application/zip');
    ui.toast(`Downloaded all files (${files.length}) and the full report.`, 'good');
  } catch (e) {
    ui.toast('Export failed: ' + (e instanceof Error ? e.message : String(e)), 'warn');
  } finally {
    ui.set({ job: null });
  }
}

export async function exportCatalog(kind: 'pdf' | 'png', entries: CatalogEntry[]): Promise<void> {
  const ui = useUi.getState();
  try {
    await loadReportFont();
    const { blocks, title } = buildCatalogReport(entries),
      base = exportBase() + '-catalog',
      doc = layout(blocks, `${title} · ${base}`, 'Envelope Gen · design-stage estimate');
    if (kind === 'pdf') download(base + '.pdf', await toPdf(doc, title), 'application/pdf');
    else download(base + '.png', await blobOf(stack(await toCanvases(doc))), 'image/png');
    ui.toast(`Downloaded the catalog (${doc.pages.length} pages).`, 'good');
  } catch (e) {
    ui.toast('Catalog export failed: ' + (e instanceof Error ? e.message : String(e)), 'warn');
  }
}

export async function exportCompliance(kind: 'pdf' | 'png', code?: BuildingCode): Promise<void> {
  const ui = useUi.getState();
  try {
    await loadReportFont();
    const { blocks, title } = buildComplianceReport(code),
      base = exportBase() + '-compliance',
      doc = layout(blocks, `${title} · ${base}`, 'Envelope Gen · screening, not an official compliance document');
    if (kind === 'pdf') download(base + '.pdf', await toPdf(doc, title), 'application/pdf');
    else download(base + '.png', await blobOf(stack(await toCanvases(doc))), 'image/png');
    ui.toast('Downloaded the compliance check.', 'good');
  } catch (e) {
    ui.toast('Compliance export failed: ' + (e instanceof Error ? e.message : String(e)), 'warn');
  }
}
