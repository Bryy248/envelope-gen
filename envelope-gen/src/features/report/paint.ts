// Paint laid-out report pages into a PDF (jsPDF, embedded Inter so formulas keep ≤ → α τ ₀) or PNG images (canvas).
import { FONT, PAGE, type LaidOut, type Op } from './layout';

const FILES = { 400: '/fonts/Inter-Regular.ttf', 600: '/fonts/Inter-SemiBold.ttf' } as const;
let fontBytes: Promise<Record<400 | 600, ArrayBuffer>> | null = null;

/** Load the report font once, for both canvas measuring/painting and PDF embedding. */
export function loadReportFont(): Promise<Record<400 | 600, ArrayBuffer>> {
  fontBytes ??= (async () => {
    const [r, b] = await Promise.all([FILES[400], FILES[600]].map((u) => fetch(u).then((x) => x.arrayBuffer())));
    for (const [buf, weight] of [
      [r, '400'],
      [b, '600'],
    ] as const) {
      const face = new FontFace(FONT, buf.slice(0), { weight });
      await face.load();
      document.fonts.add(face);
    }
    return { 400: r, 600: b };
  })();
  return fontBytes;
}

const b64 = (buf: ArrayBuffer) => {
  let s = '';
  const u = new Uint8Array(buf);
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};

export async function toPdf(doc: LaidOut, title: string): Promise<Blob> {
  const [{ jsPDF }, fonts] = await Promise.all([import('jspdf'), loadReportFont()]);
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  pdf.addFileToVFS('Inter-Regular.ttf', b64(fonts[400]));
  pdf.addFont('Inter-Regular.ttf', FONT, 'normal');
  pdf.addFileToVFS('Inter-SemiBold.ttf', b64(fonts[600]));
  pdf.addFont('Inter-SemiBold.ttf', FONT, 'bold');
  pdf.setProperties({ title, creator: 'Envelope Gen', subject: 'Facade performance report' });
  doc.pages.forEach((ops, i) => {
    if (i) pdf.addPage();
    for (const o of ops) pdfOp(pdf, o);
  });
  return pdf.output('blob');
}

function pdfOp(pdf: import('jspdf').jsPDF, o: Op): void {
  if (o.k === 'text') {
    pdf.setFont(FONT, o.weight === 600 ? 'bold' : 'normal');
    pdf.setFontSize(o.size);
    pdf.setTextColor(o.color);
    pdf.text(o.s, o.x, o.y, { align: o.align ?? 'left', baseline: 'alphabetic' });
  } else if (o.k === 'rect') {
    if (o.fill) pdf.setFillColor(o.fill);
    if (o.stroke) {
      pdf.setDrawColor(o.stroke);
      pdf.setLineWidth(0.2);
    }
    pdf.rect(o.x, o.y, o.w, o.h, o.fill && o.stroke ? 'FD' : o.fill ? 'F' : 'S');
  } else if (o.k === 'line') {
    pdf.setDrawColor(o.color);
    pdf.setLineWidth(o.width);
    pdf.line(o.x1, o.y1, o.x2, o.y2);
  } else if (o.k === 'circle') {
    pdf.setFillColor(o.fill);
    pdf.circle(o.x, o.y, o.r, 'F');
  } else {
    pdf.addImage(o.src, 'PNG', o.x, o.y, o.w, o.h, undefined, 'FAST');
  }
}

/** One canvas per page at the given resolution (default 150 dpi). */
export async function toCanvases(doc: LaidOut, dpi = 150): Promise<HTMLCanvasElement[]> {
  await loadReportFont();
  const k = dpi / 25.4,
    imgs = new Map<string, HTMLImageElement>();
  for (const ops of doc.pages)
    for (const o of ops)
      if (o.k === 'image' && typeof o.src === 'string' && !imgs.has(o.src)) {
        const im = new Image();
        im.src = o.src;
        await im.decode();
        imgs.set(o.src, im);
      }
  return doc.pages.map((ops) => {
    const cv = document.createElement('canvas');
    cv.width = Math.round(PAGE.w * k);
    cv.height = Math.round(PAGE.h * k);
    const g = cv.getContext('2d')!;
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, cv.width, cv.height);
    g.scale(k, k);
    for (const o of ops) {
      if (o.k === 'text') {
        g.font = `${o.weight} ${o.size * 0.3528}px ${FONT}`;
        g.fillStyle = o.color;
        g.textAlign = o.align ?? 'left';
        g.textBaseline = 'alphabetic';
        g.fillText(o.s, o.x, o.y);
      } else if (o.k === 'rect') {
        if (o.fill) {
          g.fillStyle = o.fill;
          g.fillRect(o.x, o.y, o.w, o.h);
        }
        if (o.stroke) {
          g.strokeStyle = o.stroke;
          g.lineWidth = 0.2;
          g.strokeRect(o.x, o.y, o.w, o.h);
        }
      } else if (o.k === 'line') {
        g.strokeStyle = o.color;
        g.lineWidth = o.width;
        g.beginPath();
        g.moveTo(o.x1, o.y1);
        g.lineTo(o.x2, o.y2);
        g.stroke();
      } else if (o.k === 'circle') {
        g.fillStyle = o.fill;
        g.beginPath();
        g.arc(o.x, o.y, o.r, 0, Math.PI * 2);
        g.fill();
      } else {
        g.drawImage(typeof o.src === 'string' ? imgs.get(o.src)! : o.src, o.x, o.y, o.w, o.h);
      }
    }
    return cv;
  });
}

/** All pages stacked into one tall PNG (with a thin gap between pages). */
export function stack(pages: HTMLCanvasElement[]): HTMLCanvasElement {
  const gap = 24,
    w = pages[0].width,
    cv = document.createElement('canvas');
  cv.width = w;
  cv.height = pages.reduce((s, p) => s + p.height, 0) + gap * (pages.length - 1);
  const g = cv.getContext('2d')!;
  g.fillStyle = '#d9dcd8';
  g.fillRect(0, 0, cv.width, cv.height);
  let y = 0;
  for (const p of pages) {
    g.drawImage(p, 0, y);
    y += p.height + gap;
  }
  return cv;
}
