// Rebuilds the precedent test photos in a real browser (which decodes the JPEGs) and reports the similarity.
import { analyzePrecedent } from '../../src/core/image/precedent';

export interface PhotoScore {
  file: string;
  iou: number;
  dE: number;
  elements: string[];
  w: number;
  h: number;
}

async function pixels(url: string): Promise<{ w: number; h: number; rgb: Uint8ClampedArray }> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const cv = document.createElement('canvas');
  cv.width = img.naturalWidth;
  cv.height = img.naturalHeight;
  const g = cv.getContext('2d')!;
  g.drawImage(img, 0, 0);
  return { w: cv.width, h: cv.height, rgb: g.getImageData(0, 0, cv.width, cv.height).data };
}

async function runPrecedent(files: string[]): Promise<PhotoScore[]> {
  const out: PhotoScore[] = [];
  for (const f of files) {
    const r = analyzePrecedent(await pixels('/tests/image/photos/' + f), { S: { w: 20, h: 12, az: 270 } });
    out.push({
      file: f,
      iou: r.iou,
      dE: r.dE,
      elements: r.elements.map((e) => e.kind + ': ' + e.detail),
      w: r.w,
      h: r.h,
    });
  }
  return out;
}

declare global {
  interface Window {
    runPrecedent: typeof runPrecedent;
  }
}
window.runPrecedent = runPrecedent;
