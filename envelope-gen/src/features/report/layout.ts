// Report layout: content blocks → A4 pages of draw operations (mm). The same operations are painted into a PDF
// (jsPDF, selectable text) and into PNG pages (canvas), so both files show exactly the same report.

export const PAGE: { w: number; h: number; m: number; top: number; bottom: number } = {
  w: 210,
  h: 297,
  m: 16,
  top: 22,
  bottom: 18,
};
export const FONT = 'ReportInter';
const PT = 0.3528; // mm per point

export const C = {
  ink: '#14181c',
  mut: '#5d656d',
  line: '#dfe2df',
  soft: '#f4f5f3',
  accent: '#2438d6',
  green: '#1a7f52',
  amber: '#8a5a00',
  red: '#c0352a',
  white: '#ffffff',
} as const;

export type Weight = 400 | 600;
export type Op =
  | {
      k: 'text';
      x: number;
      y: number;
      s: string;
      size: number;
      weight: Weight;
      color: string;
      align?: 'left' | 'right' | 'center';
    }
  | { k: 'rect'; x: number; y: number; w: number; h: number; fill?: string; stroke?: string; r?: number }
  | { k: 'line'; x1: number; y1: number; x2: number; y2: number; color: string; width: number }
  | { k: 'circle'; x: number; y: number; r: number; fill: string }
  | { k: 'image'; x: number; y: number; w: number; h: number; src: HTMLCanvasElement | string };

export type Level = 'pass' | 'check' | 'fail' | 'info';
export const LEVEL_TEXT: Record<Level, string> = { pass: 'Pass', check: 'Check', fail: 'Fail', info: '—' };
export const LEVEL_COLOR: Record<Level, string> = { pass: C.green, check: C.amber, fail: C.red, info: C.mut };

/** A table cell: plain text, or text with a status dot. */
export type Cell = string | { s: string; level?: Level; weight?: Weight };

export type Block =
  | { t: 'title'; title: string; sub: string; meta: [string, string][] }
  | { t: 'h1'; s: string }
  | { t: 'h2'; s: string }
  | { t: 'p'; s: string; size?: number; color?: string }
  | { t: 'table'; cols: { label: string; w: number; align?: 'left' | 'right' }[]; rows: Cell[][]; size?: number }
  | { t: 'image'; src: HTMLCanvasElement | string; ratio: number; w?: number; caption?: string }
  | { t: 'images'; items: { src: HTMLCanvasElement | string; ratio: number; caption: string }[] }
  | { t: 'gap'; h: number }
  | { t: 'break' };

let measureCtx: CanvasRenderingContext2D | null = null;
/** Width in mm of a string at a size in pt (measured with the embedded report font). */
export function textWidth(s: string, size: number, weight: Weight): number {
  measureCtx ??= document.createElement('canvas').getContext('2d')!;
  measureCtx.font = `${weight} 100px ${FONT}`;
  return (measureCtx.measureText(s).width / 100) * size * PT;
}

export function wrap(s: string, width: number, size: number, weight: Weight): string[] {
  const out: string[] = [];
  for (const para of s.split('\n')) {
    let line = '';
    for (const word of para.split(/(\s+)/)) {
      const next = line + word;
      if (textWidth(next.trimEnd(), size, weight) <= width || !line.trim()) line = next;
      else {
        out.push(line.trimEnd());
        line = word.trimStart();
      }
      // a single word wider than the column is cut by characters
      while (textWidth(line, size, weight) > width && line.length > 1) {
        let n = line.length - 1;
        while (n > 1 && textWidth(line.slice(0, n), size, weight) > width) n--;
        out.push(line.slice(0, n));
        line = line.slice(n);
      }
    }
    out.push(line.trimEnd());
  }
  return out;
}

export interface LaidOut {
  pages: Op[][];
}

/** Paginate blocks. `header` is drawn on every page after the first, `footer` on all (with page numbers). */
export function layout(blocks: Block[], header: string, footer: string): LaidOut {
  const pages: Op[][] = [[]];
  const W = PAGE.w - 2 * PAGE.m,
    X = PAGE.m,
    bottom = PAGE.h - PAGE.bottom;
  let y = PAGE.m;
  const ops = () => pages[pages.length - 1];
  const newPage = () => {
    pages.push([]);
    y = PAGE.top;
  };
  const need = (h: number) => {
    if (y + h > bottom) newPage();
  };
  const text = (
    s: string,
    x: number,
    yy: number,
    size: number,
    weight: Weight = 400,
    color: string = C.ink,
    align?: 'left' | 'right' | 'center',
  ) => ops().push({ k: 'text', x, y: yy, s, size, weight, color, align });
  const lh = (size: number) => size * PT * 1.42;

  for (const b of blocks) {
    if (b.t === 'break') newPage();
    else if (b.t === 'gap') y += b.h;
    else if (b.t === 'title') {
      ops().push({ k: 'rect', x: 0, y: 0, w: PAGE.w, h: 4, fill: C.accent });
      y = PAGE.m + 8;
      text(b.title, X, y, 22, 600);
      y += 8;
      for (const l of wrap(b.sub, W, 11, 400)) {
        text(l, X, y, 11, 400, C.mut);
        y += lh(11);
      }
      y += 4;
      const colW = W / 2;
      b.meta.forEach(([k, v], i) => {
        const cx = X + (i % 2) * colW;
        if (i % 2 === 0 && i) y += 9;
        text(k.toUpperCase(), cx, y, 7, 600, C.mut);
        text(v, cx, y + 4.4, 9.5, 400);
      });
      y += 14;
      ops().push({ k: 'line', x1: X, y1: y, x2: X + W, y2: y, color: C.line, width: 0.3 });
      y += 6;
    } else if (b.t === 'h1') {
      need(18);
      y += 4;
      text(b.s, X, y + 5, 15, 600);
      y += 8;
      ops().push({ k: 'rect', x: X, y, w: 14, h: 0.9, fill: C.accent });
      y += 5;
    } else if (b.t === 'h2') {
      // keep a heading with the start of what follows
      need(28);
      y += 2;
      text(b.s, X, y + 4, 11, 600);
      y += 7;
    } else if (b.t === 'p') {
      const size = b.size ?? 9.5;
      for (const l of wrap(b.s, W, size, 400)) {
        need(lh(size));
        text(l, X, y + size * PT, size, 400, b.color ?? C.ink);
        y += lh(size);
      }
      y += 2;
    } else if (b.t === 'image') {
      const w = b.w ?? W,
        h = w * b.ratio;
      need(h + (b.caption ? 6 : 0));
      ops().push({ k: 'image', x: X + (W - w) / 2, y, w, h, src: b.src });
      ops().push({ k: 'rect', x: X + (W - w) / 2, y, w, h, stroke: C.line });
      y += h + 1.5;
      if (b.caption) {
        text(b.caption, X + W / 2, y + 3, 7.5, 400, C.mut, 'center');
        y += 5;
      }
      y += 2;
    } else if (b.t === 'images') {
      const n = b.items.length,
        gap = 4,
        w = (W - gap * (n - 1)) / n,
        h = Math.max(...b.items.map((i) => w * i.ratio));
      need(h + 7);
      b.items.forEach((it, i) => {
        const x = X + i * (w + gap),
          ih = w * it.ratio;
        ops().push({ k: 'image', x, y, w, h: ih, src: it.src });
        ops().push({ k: 'rect', x, y, w, h: ih, stroke: C.line });
        text(it.caption, x + w / 2, y + h + 4, 7.5, 400, C.mut, 'center');
      });
      y += h + 8;
    } else if (b.t === 'table') {
      const size = b.size ?? 8.5,
        pad = 1.6,
        tw = b.cols.reduce((s, c) => s + c.w, 0),
        ws = b.cols.map((c) => (c.w / tw) * W),
        xs = ws.map((_w, i) => X + ws.slice(0, i).reduce((s, v) => s + v, 0));
      const head = () => {
        const hh = lh(size) + 2 * pad;
        ops().push({ k: 'rect', x: X, y, w: W, h: hh, fill: C.soft });
        b.cols.forEach((c, i) =>
          text(
            c.label,
            c.align === 'right' ? xs[i] + ws[i] - pad : xs[i] + pad,
            y + pad + size * PT,
            size,
            600,
            C.mut,
            c.align === 'right' ? 'right' : 'left',
          ),
        );
        y += hh;
      };
      need(2 * (lh(size) + 2 * pad));
      head();
      for (const row of b.rows) {
        const cells = row.map((c, i) => {
          const o = typeof c === 'string' ? { s: c } : c,
            indent = o.level ? 3 : 0;
          return { ...o, lines: wrap(o.s, ws[i] - 2 * pad - indent, size, o.weight ?? 400), indent };
        });
        const rh = Math.max(...cells.map((c) => c.lines.length)) * lh(size) + 2 * pad;
        if (y + rh > bottom) {
          newPage();
          head();
        }
        cells.forEach((c, i) => {
          const right = b.cols[i].align === 'right';
          if (c.level)
            ops().push({
              k: 'circle',
              x: xs[i] + pad + 1,
              y: y + pad + size * PT * 0.62,
              r: 0.9,
              fill: LEVEL_COLOR[c.level],
            });
          c.lines.forEach((l, j) =>
            text(
              l,
              right ? xs[i] + ws[i] - pad : xs[i] + pad + c.indent,
              y + pad + size * PT + j * lh(size),
              size,
              c.weight ?? 400,
              c.level && c.level !== 'info' && j === 0 && c.s === LEVEL_TEXT[c.level] ? LEVEL_COLOR[c.level] : C.ink,
              right ? 'right' : 'left',
            ),
          );
        });
        y += rh;
        ops().push({ k: 'line', x1: X, y1: y, x2: X + W, y2: y, color: C.line, width: 0.2 });
      }
      y += 4;
    }
  }
  // running header and footer
  pages.forEach((p, i) => {
    if (i > 0) {
      p.push({ k: 'text', x: PAGE.m, y: 12, s: header, size: 7.5, weight: 400, color: C.mut });
      p.push({ k: 'line', x1: PAGE.m, y1: 14, x2: PAGE.w - PAGE.m, y2: 14, color: C.line, width: 0.2 });
    }
    p.push({ k: 'text', x: PAGE.m, y: PAGE.h - 9, s: footer, size: 7, weight: 400, color: C.mut });
    p.push({
      k: 'text',
      x: PAGE.w - PAGE.m,
      y: PAGE.h - 9,
      s: `Page ${i + 1} of ${pages.length}`,
      size: 7,
      weight: 400,
      color: C.mut,
      align: 'right',
    });
  });
  return { pages };
}
