import { useEffect, useRef } from 'react';
import type { FacadeType } from '../../core/data/tables';

/** Small rendered thumbnail for a facade type (replaces the legacy emoji, design spec § Copy). */
export function TypeThumb({ type }: { type: FacadeType }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const W = 120,
      H = 44,
      dpr = window.devicePixelRatio || 1;
    cv.width = W * dpr;
    cv.height = H * dpr;
    const g = cv.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#2b3550';
    g.fillRect(0, 0, W, H);
    const C = '#b9bec2';
    if (type === 'perf') {
      g.fillStyle = C;
      g.fillRect(0, 0, W, H);
      g.fillStyle = '#2b3550';
      for (let x = 8; x < W; x += 14)
        for (let y = 8; y < H; y += 14) {
          g.beginPath();
          g.arc(x, y, 3 + ((x + y) % 3), 0, 7);
          g.fill();
        }
    } else if (type === 'kin') {
      g.fillStyle = C;
      for (let y = 4; y < H; y += 8) for (let x = 4; x < W; x += 20) g.fillRect(x, y, 16, 3 + ((x / 20) % 3));
    } else if (type === 'dsf') {
      g.fillStyle = 'rgba(130,200,235,.35)';
      g.fillRect(0, 0, W, H);
      g.strokeStyle = 'rgba(160,200,235,.7)';
      for (let x = 0; x <= W; x += 24) g.strokeRect(x, 0, 24, H);
      g.fillStyle = '#2e9d7a';
      for (let x = 3; x < W; x += 24) g.fillRect(x, 3, 18, 3);
    } else if (type === 'bipv') {
      g.fillStyle = '#1b2a4a';
      for (let x = 3; x < W; x += 20) for (let y = 3; y < H; y += 14) g.fillRect(x, y, 17, 11);
      g.strokeStyle = 'rgba(180,200,235,.5)';
      for (let x = 3; x < W; x += 5) {
        g.beginPath();
        g.moveTo(x, 0);
        g.lineTo(x, H);
        g.stroke();
      }
    } else if (type === 'origami') {
      for (let x = -10; x < W; x += 16)
        for (let y = 0; y < H; y += 14) {
          g.fillStyle = (x + y) % 32 ? '#e9eef5' : '#c7cfdb';
          g.beginPath();
          g.moveTo(x, y + 14);
          g.lineTo(x + 8, y);
          g.lineTo(x + 16, y + 14);
          g.fill();
        }
    } else if (type === 'green') {
      g.fillStyle = '#5f4a38';
      g.fillRect(0, 0, W, H);
      const cols = ['#2f7d3a', '#3f9a46', '#58b05a', '#245f2c', '#7cc06a'];
      for (let i = 0; i < 140; i++) {
        g.fillStyle = cols[i % 5];
        g.beginPath();
        g.ellipse((i * 37) % W, (i * 53) % H, 4, 2.5, i, 0, 7);
        g.fill();
      }
    } else if (type === 'eggcrate') {
      g.strokeStyle = '#e8ebf2';
      g.lineWidth = 2;
      for (let x = 0; x <= W; x += 15) {
        g.beginPath();
        g.moveTo(x, 0);
        g.lineTo(x, H);
        g.stroke();
      }
      for (let y = 0; y <= H; y += 11) {
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(W, y);
        g.stroke();
      }
    } else {
      for (let x = 2; x < W; x += 30)
        for (let y = 2; y < H; y += 21) {
          const gd = g.createRadialGradient(x + 13, y + 9, 1, x + 13, y + 9, 16);
          gd.addColorStop(0, 'rgba(255,255,255,.7)');
          gd.addColorStop(1, 'rgba(150,190,230,.25)');
          g.fillStyle = gd;
          g.beginPath();
          g.roundRect(x, y, 27, 18, 6);
          g.fill();
        }
    }
  }, [type]);
  return <canvas ref={ref} aria-hidden style={{ width: '100%', height: 44 }} />;
}
