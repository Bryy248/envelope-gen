// End-to-end flows in a real browser: onboarding, design changes, worker jobs (progress + cancel), library, exports.
import { expect, test, type Page } from '@playwright/test';

async function enter(page: Page, path = /Manual control/) {
  await page.addInitScript(() => localStorage.setItem('envgen_tour', '1'));
  await page.goto('/');
  await page.getByRole('button', { name: path }).click();
  await expect(page.getByRole('button', { name: 'Design', exact: true })).toBeVisible();
  await expect(page.locator('.kpi-value').first()).toBeVisible();
}
const ottv = async (page: Page) =>
  parseFloat((await page.locator('.rail-right .kpi-value').first().textContent()) || 'NaN');

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  (page as unknown as { __errors: string[] }).__errors = errors;
});
test.afterEach(async ({ page }) => {
  const errors = (page as unknown as { __errors: string[] }).__errors;
  expect(errors.filter((e) => !/fonts\.(googleapis|gstatic)/.test(e))).toEqual([]);
});

test('landing shows six start options, all enabled', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.lg-card')).toHaveCount(6);
  for (const c of await page.locator('.lg-card').all()) await expect(c).toBeEnabled();
});

test('precedent input matches the facade to a reference photo', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('envgen_tour', '1'));
  await page.goto('/');
  // A synthetic facade photo: grey wall with a 4×3 grid of dark windows.
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 160;
    c.height = 120;
    const x = c.getContext('2d')!;
    x.fillStyle = '#b9b2a6';
    x.fillRect(0, 0, 160, 120);
    x.fillStyle = '#1d2630';
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) x.fillRect(12 + i * 38, 10 + j * 38, 24, 26);
    return c.toDataURL('image/png').split(',')[1];
  });
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /Precedent input/ }).click();
  await (await chooser).setFiles({ name: 'precedent.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
  await expect(page.getByRole('button', { name: 'Design', exact: true })).toBeVisible();
  await expect(page.locator('#g-motif')).toHaveAttribute('open', '');
  await expect(page.getByRole('button', { name: 'Re-match to image' })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.jobbar')).toHaveCount(0, { timeout: 30_000 });
  await expect(page.locator('#g-motif .note').first()).not.toHaveText(/Press Generate model/);
  await expect(page.getByText(/failed/)).toHaveCount(0);
});

test('preset and slider change the result', async ({ page }) => {
  await enter(page);
  const before = await ottv(page);
  await page.getByRole('button', { name: 'West shield' }).click();
  await expect.poll(() => ottv(page)).not.toBe(before);
  const mid = await ottv(page);
  const slider = page.getByLabel('Window-to-wall ratio');
  await slider.focus();
  await page.keyboard.press('End');
  await expect.poll(() => ottv(page)).not.toBe(mid);
  // undo restores the previous value
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(() => ottv(page)).toBe(mid);
});

test('every section renders', async ({ page }) => {
  await enter(page);
  for (const s of ['Performance', 'Insights', 'Cities', 'Library', 'Compare', 'Savings', 'Export', 'Design']) {
    await page.getByRole('button', { name: s, exact: true }).click();
    await expect(page.locator('main')).toBeVisible();
  }
  await page.getByRole('button', { name: 'Savings', exact: true }).click();
  await page.getByRole('button', { name: 'Rupiah (PLN)' }).click();
  await expect(page.getByText('Annual cooling cost (Rp)')).toBeVisible();
});

test('auto-design runs in the worker with progress and applies the result', async ({ page }) => {
  await enter(page);
  const before = await ottv(page);
  await page.getByRole('button', { name: /Auto-design for my goal/ }).click();
  await expect(page.locator('.jobbar')).toBeVisible();
  // the UI stays responsive while the worker runs
  await page.getByRole('button', { name: 'Cities', exact: true }).click();
  await page.getByRole('button', { name: 'Design', exact: true }).click();
  await expect(page.locator('.jobbar')).toBeHidden({ timeout: 60_000 });
  await expect.poll(() => ottv(page)).not.toBe(before);
  await expect(page.getByText(/^Done\. OTTV/)).toBeVisible();
});

test('a running job can be cancelled', async ({ page }) => {
  await enter(page);
  await page.getByRole('button', { name: 'Insights', exact: true }).click();
  await page.getByRole('button', { name: 'Run sensitivity analysis' }).click();
  const bar = page.locator('.jobbar');
  await expect(bar).toBeVisible();
  await expect
    .poll(
      async () => parseInt((await bar.locator('.note').textContent()) || '0', 10) || (await bar.textContent())?.length,
    )
    .toBeTruthy();
  await bar.getByRole('button', { name: 'Cancel' }).click();
  await expect(bar).toBeHidden();
  await expect(page.getByText('Sensitivity analysis cancelled.')).toBeVisible();
  // the worker restarts cleanly for the next job
  await page.getByRole('button', { name: 'Run sensitivity analysis' }).click();
  await expect(bar).toBeHidden({ timeout: 90_000 });
  await expect(page.getByText(/^Done\. Tornado/)).toBeVisible();
});

test('save a variant, compare it, and it survives a reload', async ({ page }) => {
  await enter(page);
  await page.getByRole('button', { name: 'Save variant' }).click();
  await page.getByRole('button', { name: 'Clean grid' }).click();
  await page.getByRole('button', { name: 'Save variant' }).click();
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await expect(page.locator('.cols-3 .card')).toHaveCount(2);
  await page.getByRole('button', { name: 'Compare', exact: true }).click();
  await expect(page.locator('table').first()).toContainText('OTTV (W/m²)');
  await page.reload();
  await page.getByRole('button', { name: /Import design/ }).click();
  await expect(page.locator('.cols-3 .card')).toHaveCount(2);
});

test('exports download with the spec file-name pattern', async ({ page }) => {
  await enter(page);
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  for (const [title, ext] of [
    ['DXF (mm)', '.dxf'],
    ['JSON for Grasshopper', '.json'],
    ['OBJ 3D mesh', '.obj'],
    ['PDF vector lines', '.pdf'],
  ] as const) {
    const card = page.locator('.card', { has: page.getByRole('heading', { name: title, exact: true }) });
    const [dl] = await Promise.all([
      page.waitForEvent('download'),
      card.getByRole('button', { name: 'Download' }).click(),
    ]);
    expect(dl.suggestedFilename()).toMatch(
      new RegExp('^envelope-gen_perforated_jakarta_\\d{4}-\\d{2}-\\d{2}\\' + ext + '$'),
    );
  }
  const [zip] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /All formats/ }).click(),
  ]);
  expect(zip.suggestedFilename()).toMatch(/-pack\.zip$/);
});

test('hourly model runs in the worker', async ({ page }) => {
  await enter(page);
  await page.locator('#g-perf > summary').click();
  await page.getByText('Hourly thermal + daylight simulation').click();
  await expect(page.locator('.rail-right')).toContainText('hourly simulation', { timeout: 30_000 });
});

test('compare all 8 facade types runs in the worker and can be applied', async ({ page }) => {
  await enter(page);
  await page.getByRole('button', { name: 'Compare', exact: true }).click();
  await page.getByRole('button', { name: 'Run comparison' }).click();
  await expect(page.locator('.jobbar')).toBeHidden({ timeout: 90_000 });
  await expect(page.getByText(/failed/)).toHaveCount(0);
  const rows = page.locator('table tbody tr');
  await expect(rows).toHaveCount(8);
  await rows.first().getByRole('button', { name: 'Use' }).click();
});
