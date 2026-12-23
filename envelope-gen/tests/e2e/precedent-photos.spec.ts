// Acceptance check for the shape-based precedent (spec v2 §1): rebuild every test photo and compare the front view.
import { readdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const files = readdirSync('tests/image/photos')
  .filter((f) => f.endsWith('.jpg'))
  .sort();

test('precedent photos rebuild with IoU ≥ 0.85 and ΔE ≤ 10 for at least 8 photos', async ({ page }) => {
  await page.goto('/tests/browser/precedent.html');
  const res = await page.evaluate((f) => window.runPrecedent(f), files);
  for (const r of res)
    console.log(
      `${r.file}: IoU ${r.iou.toFixed(3)}, ΔE ${r.dE.toFixed(1)}, ${r.w.toFixed(1)} × ${r.h.toFixed(1)} m\n  ${r.elements.join('\n  ')}`,
    );
  const pass = res.filter((r) => r.iou >= 0.85 && r.dE <= 10);
  expect(res.length).toBe(files.length);
  expect(pass.length).toBeGreaterThanOrEqual(Math.min(8, files.length));
  // the owner's photo must read as fins + louvers + window frames
  const t = res.find((r) => r.file === 'user-terracotta.jpg')!;
  expect(t.elements.join('\n')).toMatch(/Vertical fins: .*curved profile/);
  expect(t.elements.join('\n')).toMatch(/Louver band/);
  expect(t.elements.join('\n')).toMatch(/Window frames/);
});
