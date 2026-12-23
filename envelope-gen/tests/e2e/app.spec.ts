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

test('precedent input rebuilds the facade from a reference photo', async ({ page }) => {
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
  const report = page.locator('.precedent');
  await expect(report).toBeVisible({ timeout: 30_000 });
  await expect(report).toContainText(/Front view: openings \d+ % overlap/);
  await expect(page.locator('.jobbar')).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByText(/failed/)).toHaveCount(0);
  // the photo became a bare-glazing zone, listed with the components
  await expect(page.getByText(/Composite model: Bare glazing \(no screen\) 100 %/)).toBeVisible();
  // relabel the window cluster as wall and rebuild: the openings disappear from the model
  const glassSelect = report
    .locator('select')
    .filter({ has: page.locator('option:checked', { hasText: 'Glass / opening' }) })
    .first();
  await glassSelect.selectOption('solid');
  await report.getByRole('button', { name: /Rebuild with corrected labels/ }).click();
  await expect(report).toContainText(/glass [0-9] % of the facade|Openings/);
  await expect(page.locator('.jobbar')).toHaveCount(0, { timeout: 30_000 });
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
  for (const s of ['Performance', 'Insights', 'Library', 'Compare', 'Savings', 'Export', 'Design']) {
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
  await page.getByRole('button', { name: 'Insights', exact: true }).click();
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

test('a failing metric opens the search dialog, finds options and can restore', async ({ page }) => {
  await enter(page);
  const fail = page.locator('.tile.fail').first();
  await expect(fail).toBeVisible();
  const before = await ottv(page);
  await fail.click();
  const dlg = page.getByRole('dialog', { name: /Find a passing option/ });
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('.fix-chart circle').first()).toBeVisible();
  await expect(dlg.getByRole('button', { name: 'Try another option' })).toBeVisible({ timeout: 60_000 });
  await expect(dlg.locator('.fix-status')).toHaveText(/passes|stopped improving|rounds/);
  await expect(dlg.locator('.fix-opt')).toHaveCount(1);
  await dlg.getByRole('button', { name: 'Try another option' }).click();
  await expect(dlg.locator('.fix-opt')).toHaveCount(2, { timeout: 60_000 });
  await dlg.getByRole('button', { name: 'Restore original' }).click();
  await expect.poll(() => ottv(page)).toBe(before);
  await dlg.getByRole('button', { name: 'Use this' }).first().click();
  await dlg.getByRole('button', { name: 'Done' }).click();
  await expect(dlg).toBeHidden();
});

test('CFD preview runs in its worker, can pause, and feeds Performance', async ({ page }) => {
  await enter(page);
  await page.getByRole('group', { name: 'Dimension' }).getByRole('button', { name: '3D' }).click();
  await page.getByRole('group', { name: 'Overlay' }).getByRole('button', { name: 'Wind', exact: true }).click();
  const status = page.locator('.cfd-status');
  await expect(status).toContainText(/Iteration [\d,]+/, { timeout: 30_000 });
  await expect(page.locator('.flow-legend')).toBeVisible();
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(status).toContainText('Paused');
  // one frame may still be in flight when the click lands
  await page.waitForTimeout(400);
  const paused = await status.textContent();
  await page.waitForTimeout(1500);
  await expect(status).toHaveText(paused!);
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(status).toContainText(/settled|Stopped at/, { timeout: 90_000 });
  await page.getByRole('button', { name: 'Performance', exact: true }).click();
  await expect(page.getByText('Pedestrian wind (mean / fastest 5 %)')).toBeVisible();
  await expect(page.getByText(/lower is better · CFD preview/)).toBeVisible();
});

test('facade components: fins, louvers and a type zone change the result and survive export', async ({ page }) => {
  await enter(page);
  const before = await ottv(page);
  await page.locator('#g-comp > summary').click();
  await page.getByRole('button', { name: '+ Vertical fins' }).click();
  await page.getByRole('button', { name: '+ Facade type zone' }).click();
  const items = page.locator('.comp-item');
  await items.nth(0).getByLabel('Depth').fill('1');
  await items.nth(1).getByLabel('Facade type').selectOption('green');
  await items.nth(1).getByLabel('Right').fill('6');
  await expect.poll(() => ottv(page)).toBeLessThan(before);
  await expect(page.getByText(/Composite model: .*Living Green Facade/)).toBeVisible();
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const card = page.locator('.card', { has: page.getByRole('heading', { name: 'OBJ 3D mesh', exact: true }) });
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    card.getByRole('button', { name: 'Download' }).click(),
  ]);
  const file = await dl.path();
  const text = (await import('node:fs')).readFileSync(file!, 'utf8');
  expect(text).toContain('o COMPONENT_FIN_');
});

test('Performance has a Ground truth subtab that reproduces the model', async ({ page }) => {
  await enter(page);
  await page.getByRole('button', { name: 'Performance', exact: true }).click();
  const tabs = page.getByRole('tablist', { name: 'Performance views' });
  await tabs.getByRole('tab', { name: 'Ground truth' }).click();
  await expect(tabs.getByRole('tab', { name: 'Ground truth' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText(/(\d+) of \1 results match the model bit for bit/)).toBeVisible();
  await expect(page.locator('.gt-check.bad')).toHaveCount(0);
  // keyboard: arrow keys move between tabs and selection follows focus
  await tabs.getByRole('tab', { name: 'Ground truth' }).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(tabs.getByRole('tab', { name: 'Performance' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tabpanel', { name: 'Performance' })).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(tabs.getByRole('tab', { name: 'Ground truth' })).toHaveAttribute('aria-selected', 'true');
  const panel = page.getByRole('tabpanel', { name: 'Ground truth' });
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    panel.getByRole('button', { name: 'CSV', exact: true }).click(),
  ]);
  expect(dl.suggestedFilename()).toMatch(/-ground-truth\.csv$/);
});

test('turning 2D + 3D back on keeps the 3D view inside the viewport, and OTTV shows its trend', async ({ page }) => {
  await enter(page);
  const split = page.getByLabel('2D + 3D together');
  if (await split.isChecked()) await split.uncheck();
  await page.getByRole('group', { name: 'Dimension' }).getByRole('button', { name: '3D' }).click();
  await split.check();
  await expect
    .poll(async () => {
      const vp = (await page.locator('#viewport').boundingBox())!,
        v3 = (await page.locator('.view3d').boundingBox())!;
      return v3.x + v3.width <= vp.x + vp.width + 1;
    })
    .toBe(true);
  await page.getByRole('button', { name: 'West shield' }).click();
  await page.getByRole('button', { name: 'Clean grid' }).click();
  const trend = page.locator('.rail-right .trend-svg[role="img"]');
  await expect(trend).toHaveAttribute('aria-label', /OTTV over the last \d+ changes/);
  await expect(page.locator('.rail-right .trend-chg')).toContainText(/vs previous|no change/);
});

test('theme follows the system and the toggle pins the opposite until switched back', async ({ browser }) => {
  const ctx = await browser.newContext({ colorScheme: 'dark' });
  const page = await ctx.newPage();
  await page.goto('/');
  const scheme = () => page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);
  const bg = () => page.evaluate(() => getComputedStyle(document.querySelector('.landing')!).backgroundColor);
  expect(await bg()).toBe('rgb(15, 26, 46)');
  await page.getByRole('button', { name: 'Switch to light theme' }).click();
  expect(await scheme()).toBe('light');
  expect(await bg()).toBe('rgb(252, 252, 251)');
  await page.reload();
  expect(await bg()).toBe('rgb(252, 252, 251)');
  // back to the system's own scheme: the pin is removed, not stored
  await page.getByRole('button', { name: 'Switch to dark theme' }).click();
  expect(await page.evaluate(() => localStorage.getItem('envgen_color_scheme'))).toBeNull();
  expect(await bg()).toBe('rgb(15, 26, 46)');
  await ctx.close();
});

test('client report downloads as PDF (embedded font, several pages) and PNG', async ({ page }) => {
  await enter(page);
  await page.getByRole('button', { name: 'Performance', exact: true }).click();
  const fs = await import('node:fs');
  const [pdf] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'PDF report' }).click(),
  ]);
  expect(pdf.suggestedFilename()).toMatch(/-report-with-ground-truth\.pdf$/);
  const bytes = fs.readFileSync((await pdf.path())!);
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
  const text = bytes.toString('latin1');
  expect(text).toMatch(/\/FontFile2/);
  expect((text.match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThanOrEqual(5);
  await expect(page.getByText(/Downloaded the PDF report \(\d+ pages\)/)).toBeVisible();
  await page.getByLabel('Include Ground truth (formulas, values and model checks)').uncheck();
  const [png] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'PNG report' }).click(),
  ]);
  expect(png.suggestedFilename()).toMatch(/-report\.png$/);
  const head = fs.readFileSync((await png.path())!).subarray(0, 24);
  expect(head.subarray(1, 4).toString()).toBe('PNG');
  expect(head.readUInt32BE(16)).toBe(1240);
});
