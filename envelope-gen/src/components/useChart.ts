import { useEffect, useLayoutEffect, useRef, useState, type DependencyList } from 'react';
import { prepCanvas } from '../render/theme';

/** A responsive HiDPI canvas: calls draw(g, width, height) whenever deps or the container width change. */
export function useChart(
  height: number,
  draw: (g: CanvasRenderingContext2D, W: number, H: number) => void,
  deps: DependencyList,
) {
  const box = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const [w, setW] = useState(400);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(260, el.clientWidth)));
    ro.observe(el);
    setW(Math.max(260, el.clientWidth));
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    if (!cv.current) return;
    const g = prepCanvas(cv.current, w, height);
    draw(g, w, height);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w, height, ...deps]);
  return { box, cv, w };
}

export function frame(
  g: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  xl: string,
  yl: string,
  line: string,
  mut: string,
): void {
  g.strokeStyle = line;
  g.strokeRect(x0, y0, x1 - x0, y1 - y0);
  g.fillStyle = mut;
  g.fillText(xl, (x0 + x1) / 2 - g.measureText(xl).width / 2, y1 + 26);
  g.save();
  g.translate(x0 - 34, (y0 + y1) / 2);
  g.rotate(-Math.PI / 2);
  g.fillText(yl, -g.measureText(yl).width / 2, 0);
  g.restore();
}
