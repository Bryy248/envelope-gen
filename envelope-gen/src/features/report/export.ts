// Export the Performance (and Ground truth) report as PDF or PNG.
import { download } from '../../lib/storage';
import { zip } from '../../core/export/zip';
import { exportBase } from '../../state/actions';
import { useUi } from '../../state/stores';
import { buildReport, type ReportOptions } from './content';
import { layout } from './layout';
import { loadReportFont, stack, toCanvases, toPdf } from './paint';

const blobOf = (cv: HTMLCanvasElement) =>
  new Promise<Blob>((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('PNG encoding failed'))), 'image/png'));

export async function exportReport(kind: 'pdf' | 'png', o: ReportOptions): Promise<void> {
  const ui = useUi.getState();
  ui.set({ job: { label: 'Preparing the report', progress: 0.1 } });
  try {
    await loadReportFont();
    const { blocks, title } = await buildReport(o);
    ui.set({ job: { label: 'Preparing the report', progress: 0.5 } });
    const base = exportBase() + (o.groundTruth ? '-report-with-ground-truth' : '-report'),
      doc = layout(blocks, `${title} · ${base}`, 'Envelope Gen · design-stage estimate');
    if (kind === 'pdf') download(base + '.pdf', await toPdf(doc, title), 'application/pdf');
    else {
      const pages = await toCanvases(doc);
      // one tall PNG while it stays within canvas limits, otherwise one PNG per page in a ZIP
      if (pages.length <= 12) download(base + '.png', await blobOf(stack(pages)), 'image/png');
      else {
        const files: [string, Uint8Array][] = [];
        for (let i = 0; i < pages.length; i++)
          files.push([
            `${base}-page-${String(i + 1).padStart(2, '0')}.png`,
            new Uint8Array(await (await blobOf(pages[i])).arrayBuffer()),
          ]);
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
