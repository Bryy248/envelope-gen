// End-to-end flows in a real browser: onboarding, design changes, worker jobs (progress + cancel), library, exports.
import { expect, test, type Page } from '@playwright/test';

/** Confirm the default project site (Jakarta, facade facing west) on the landing page. */
async function confirmSite(page: Page) {
  await page.getByLabel('City or site name').fill('Jakarta');
  await page.getByRole('radio', { name: /West/ }).check();
  await page.getByRole('button', { name: 'Confirm site' }).click();
}

async function enter(page: Page, path = /Manual control/) {
  await page.addInitScript(() => localStorage.setItem('envgen_tour', '1'));
  await page.goto('/');
  await confirmSite(page);
  await page.getByRole('button', { name: path }).click();
  await expect(page.getByRole('button', { name: 'Design', exact: true })).toBeVisible();
  await expect(page.locator('.kpi-value').first()).toBeVisible();
}
/** Open a control group and the section around it (manual layout nests groups in six sections). */
const openGroup = (page: Page, id: string) =>
  page.evaluate((gid) => {
    for (let d: Element | null = document.getElementById(gid); d; d = d.parentElement?.closest('details') ?? null)
      if (d instanceof HTMLDetailsElement) d.open = true;
  }, id);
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

test('landing asks for the site first; the six start options open once it is confirmed', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.lg-card')).toHaveCount(6);
  for (const c of await page.locator('.lg-card').all()) await expect(c).toBeDisabled();
  // empty submit: errors shown and focus moves to the first invalid field
  await page.getByRole('button', { name: 'Confirm site' }).click();
  await expect(page.getByLabel('Latitude *')).toBeFocused();
  await expect(page.getByText('Choose the direction the facade faces.')).toBeVisible();
  // a custom site name with typed coordinates
  await page.getByLabel('City or site name').fill('Client tower, Medan');
  await page.getByLabel('Latitude *').fill('3.59');
  await page.getByLabel('Longitude *').fill('98.67');
  await page.getByRole('radio', { name: /South-east/ }).check();
  await page.getByRole('button', { name: 'Confirm site' }).click();
  await expect(page.getByRole('heading', { name: 'Client tower, Medan' })).toBeVisible();
  for (const c of await page.locator('.lg-card').all()) await expect(c).toBeEnabled();
  // the whole studio uses the site
  await page.getByRole('button', { name: /Manual control/ }).click();
  await expect(page.locator('#lat')).toHaveValue('3.59');
  await expect(page.getByText(/faces South-east/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(page.getByText(/envelope-gen_perforated_client-tower-medan_/)).toBeVisible();
  // remembered on the next visit
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Client tower, Medan' })).toBeVisible();
  await expect(page.locator('.lg-card').first()).toBeEnabled();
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
  await confirmSite(page);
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
  await openGroup(page, 'g-base');
  const slider = page.getByLabel('Window-to-wall ratio');
  // the opened group may still be rendering under load: focus until the slider really has it
  await expect(async () => {
    await slider.focus();
    await expect(slider).toBeFocused({ timeout: 500 });
  }).toPass();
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
    page.getByRole('button', { name: /All design files/ }).click(),
  ]);
  expect(zip.suggestedFilename()).toMatch(/-pack\.zip$/);
});

test('hourly model runs in the worker', async ({ page }) => {
  await enter(page);
  await openGroup(page, 'g-perf');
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
  await openGroup(page, 'g-comp');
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
  const trend = page.locator('.rail-right .trend-plot');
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

test('segmentation and precedent previews open large, step with the arrow keys and overlay on the photo', async ({
  page,
}) => {
  await enter(page);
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
  await openGroup(page, 'g-motif');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Image input' }).click();
  await (await chooser).setFiles({ name: 'facade.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
  const strip = page.getByRole('button', { name: /Image segmentation preview/ });
  await expect(strip).toBeVisible();
  const box = (await strip.boundingBox())!;
  // the second tile (segmented) sits in the first row, second column
  await strip.click({ position: { x: box.width * 0.37, y: 20 } });
  const dlg = page.getByRole('dialog', { name: 'Preview' });
  await expect(dlg).toBeVisible();
  await expect(dlg.getByText(/2 · \d zones/)).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(dlg.getByText(/3 · Opening density/)).toBeVisible();
  await dlg.getByRole('button', { name: 'Overlay on photo' }).click();
  await dlg.getByRole('button', { name: '2×' }).click();
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
  // precedent: preview what the reader saw
  await page.getByRole('button', { name: 'Rebuild from photo' }).click();
  await page.getByRole('button', { name: 'Preview what was read' }).click({ timeout: 30_000 });
  await expect(page.getByRole('dialog', { name: 'Preview' }).getByText(/Read as: wall, glass/)).toBeVisible();
});

test('facade components slide live and optimise for performance without changing the type', async ({ page }) => {
  await enter(page);
  await openGroup(page, 'g-comp');
  await page.getByRole('button', { name: '+ Vertical fins' }).click();
  await page.getByRole('button', { name: '+ Louver band' }).click();
  const before = await ottv(page);
  // depth slider: drag via the keyboard, the result updates live
  const depth = page.locator('.comp-item').first().getByLabel('Depth');
  await depth.focus();
  for (let k = 0; k < 10; k++) await page.keyboard.press('ArrowRight');
  await expect.poll(() => ottv(page)).toBeLessThan(before);
  const ftype = await page.locator('.view-bar ~ p.note').first().textContent();
  await page.getByRole('button', { name: 'Optimize components for performance' }).click();
  const dlg = page.getByRole('dialog', { name: 'Optimize facade components' });
  await dlg.getByRole('button', { name: 'Optimize' }).click();
  await expect(dlg.getByRole('button', { name: 'Try another option' })).toBeVisible({ timeout: 90_000 });
  await expect(dlg.locator('.gt-table')).toContainText('OTTV');
  await dlg.getByRole('button', { name: 'Done' }).click();
  // same facade type and motif line as before, only sizes changed
  await expect(page.locator('.view-bar ~ p.note').first()).toHaveText(ftype!);
});

test('export is grouped in tabs, has IFC and gbXML, and Export all packs everything', async ({ page }) => {
  await enter(page);
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const fs = await import('node:fs');
  const tabs = page.getByRole('tablist', { name: 'Export groups' });
  const card = (t: string) => page.locator('.card', { has: page.getByRole('heading', { name: t, exact: true }) });
  for (const [title, ext] of [
    ['IFC4 (BIM)', '.ifc'],
    ['gbXML 7.03', '.gbxml'],
  ] as const) {
    const [dl] = await Promise.all([
      page.waitForEvent('download'),
      card(title).getByRole('button', { name: 'Download' }).click(),
    ]);
    expect(dl.suggestedFilename()).toMatch(new RegExp('\\' + ext + '$'));
  }
  await tabs.getByRole('tab', { name: 'Savings' }).click();
  const [sv] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('tabpanel', { name: 'Savings' }).getByRole('button', { name: 'PDF report' }).click(),
  ]);
  expect(sv.suggestedFilename()).toMatch(/-savings-report\.pdf$/);
  await page.getByRole('button', { name: 'Export all' }).click();
  const [all] = await Promise.all([
    page.waitForEvent('download', { timeout: 60_000 }),
    page
      .getByRole('dialog', { name: 'Export all' })
      .getByRole('button', { name: /All files and the full report/ })
      .click(),
  ]);
  expect(all.suggestedFilename()).toMatch(/-all\.zip$/);
  const zipText = fs.readFileSync((await all.path())!).toString('latin1');
  for (const name of ['design/', '.ifc', '.gbxml', 'ground-truth/', 'savings/', '-full-report.pdf'])
    expect(zipText).toContain(name);
});

test('savings compares bare glazing with the facade, reacts to what-if values and exports', async ({ page }) => {
  await enter(page);
  await page.getByRole('button', { name: 'Savings', exact: true }).click();
  const saved = page.locator('.savings-stats .kpi').first().locator('.kpi-value');
  const before = await saved.textContent();
  await page.getByLabel(/^Tariff \(US\$\/kWh\)/).fill('0.24');
  await expect(saved).not.toHaveText(before!);
  await expect(page.getByRole('listitem', { name: /Cooling electricity: bare glazing/ })).toBeVisible();
  // keyboard readout of the cumulative chart
  await page.locator('.cum-svg').focus();
  await page.keyboard.press('End');
  await expect(page.locator('.cum-readout')).toContainText('Year 20');
  await page.getByText('Data table').click();
  await expect(page.locator('.cum-table tbody tr')).toHaveCount(21);
  await page.getByRole('button', { name: 'Design values' }).click();
  await expect(saved).toHaveText(before!);
  const [pdf] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Savings report (PDF)' }).click(),
  ]);
  expect(pdf.suggestedFilename()).toMatch(/-savings-report\.pdf$/);
});

test('library catalog builds the best design per type and market panel size, filters and applies', async ({ page }) => {
  await enter(page);
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await page.getByRole('button', { name: 'Build catalog' }).click();
  await expect(page.locator('.catalog-card')).toHaveCount(48, { timeout: 120_000 });
  await page.getByLabel('Facade type').selectOption('bipv');
  await expect(page.locator('.catalog-card')).toHaveCount(6);
  await page.getByLabel('Panel size', { exact: true }).selectOption('120 × 240 cm');
  await expect(page.locator('.catalog-card')).toHaveCount(1);
  await page.locator('.catalog-card').getByRole('button', { name: 'Use this design' }).click();
  await expect(page.getByText(/Applied 120 × 240 cm bipv/)).toBeVisible();
  // the catalog stays valid after applying one of its designs
  await expect(page.getByText(/changed since this catalog was built/)).toHaveCount(0);
  const [pdf] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Catalog (PDF)' }).click(),
  ]);
  expect(pdf.suggestedFilename()).toMatch(/-catalog\.pdf$/);
  await page.getByRole('button', { name: 'Design', exact: true }).click();
  await openGroup(page, 'g-motif');
  await expect(page.getByLabel('Panel size (market formats)')).toHaveValue('120 × 240 cm');
});

test('performance shows model notes, an optional Wienold glare model and the SNI 6389 compliance screen', async ({
  page,
}) => {
  await enter(page);
  await page.getByRole('button', { name: 'Performance', exact: true }).click();
  const notes = page.locator('.card', { hasText: 'Model notes & validation' });
  await expect(notes.locator('.uncert')).toHaveCount(5);
  await expect(notes.locator('.uncert').first()).toHaveText('not yet validated');
  await expect(page.locator('.kpi-grid .uncert').first()).toHaveText('not yet validated');
  await notes.getByRole('button', { name: 'How we validate this' }).click();
  await expect(page.getByRole('dialog', { name: 'How we validate this' })).toBeVisible();
  await page.keyboard.press('Escape');
  await notes.getByLabel('Glare model').selectOption('wienold');
  await expect(notes.getByText(/Simplified Wienold: DGP =/)).toBeVisible();
  const code = page.locator('.card', { hasText: 'Building code compliance' });
  await expect(code.getByLabel('Building code')).toHaveValue('sni6389');
  await expect(code.getByRole('row', { name: /RTTV/ })).toContainText('not assessed');
  const [pdf] = await Promise.all([
    page.waitForEvent('download'),
    code.getByRole('button', { name: 'Compliance check (PDF)' }).click(),
  ]);
  expect(pdf.suggestedFilename()).toMatch(/-compliance\.pdf$/);
});

test('city search covers the extra climate stations and points to onebuilding.org', async ({ page }) => {
  await enter(page);
  await openGroup(page, 'g-loc');
  const search = page.getByLabel('Find a city');
  await search.fill('Makassar');
  await expect(page.getByText(/Nearest climate station: Makassar \(0 km\) · GHI ≈ 1960/)).toBeVisible();
  await page.getByText('Where to get a weather file').click();
  await expect(page.getByRole('link', { name: 'climate.onebuilding.org' })).toHaveAttribute(
    'href',
    'https://climate.onebuilding.org/',
  );
});

test('an exported IFC imports back as the facade outline after a preview', async ({ page }) => {
  await enter(page);
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const card = page.locator('.card', { has: page.getByRole('heading', { name: 'IFC4 (BIM)', exact: true }) });
  const [dl] = await Promise.all([page.waitForEvent('download'), card.getByRole('button').first().click()]);
  const file = await dl.path();
  await page.getByRole('button', { name: 'Design', exact: true }).click();
  await openGroup(page, 'g-base');
  await page.locator('#g-base input[type=file][accept=".ifc"]').setInputFiles(file);
  const dlg = page.getByRole('dialog', { name: 'Import facade from IFC' });
  await expect(dlg.getByText(/Front elevation · \d+\.\d × \d+\.\d m/)).toBeVisible({ timeout: 30_000 });
  await dlg.getByLabel('Elevation').selectOption('side');
  await expect(dlg.getByText(/Side elevation/)).toBeVisible();
  await dlg.getByLabel('Elevation').selectOption('auto');
  await dlg.getByRole('button', { name: 'Apply outline' }).click();
  await expect(page.getByText(/Imported the front elevation of .+: \d+\.\d × \d+\.\d m/)).toBeVisible();
});

test('the hourly model can be split per floor', async ({ page }) => {
  await enter(page);
  await openGroup(page, 'g-perf');
  const per = page.getByLabel('Per-floor detail (slower)');
  await expect(per).toBeDisabled();
  await page.getByLabel('Hourly thermal + daylight simulation').check();
  await per.check();
  await page.getByRole('button', { name: 'Performance', exact: true }).click();
  const card = page.locator('.card', { hasText: 'Per-floor detail (hourly model)' });
  await expect(card).toBeVisible({ timeout: 30_000 });
  expect(await card.locator('tbody tr').count()).toBeGreaterThanOrEqual(3);
});

test('applying the Bayesian best design says what changed and changes the facade', async ({ page }) => {
  await enter(page);
  const before = await ottv(page);
  await page.getByRole('button', { name: 'Insights', exact: true }).click();
  await page.getByRole('button', { name: /2 · Bayesian/ }).click();
  await page.getByRole('button', { name: 'Run Bayesian optimisation' }).click();
  await expect(page.locator('.jobbar')).toBeHidden({ timeout: 120_000 });
  await page.getByRole('button', { name: 'Apply best design' }).click();
  await expect(page.locator('.toast').last()).toContainText(/Bayesian best design applied: .+ → /);
  await expect(page.getByRole('button', { name: 'Best design applied' })).toBeDisabled();
  await page.getByRole('button', { name: 'Design', exact: true }).click();
  await expect.poll(() => ottv(page)).not.toBe(before);
});

test('Pareto, climate and variant results apply to the facade with a message', async ({ page }) => {
  await enter(page);
  await page.getByRole('button', { name: 'Insights', exact: true }).click();
  const toast = page.locator('.toast').last();
  await page.getByRole('button', { name: /4 · Pareto/ }).click();
  await page.getByRole('button', { name: 'Run NSGA-II' }).click();
  await expect(page.locator('.jobbar')).toBeHidden({ timeout: 180_000 });
  await page.getByRole('button', { name: 'Apply best for these weights' }).click();
  await expect(toast).toContainText(/Pareto design applied: .+ → |already matches/);
  // applying the same design twice says so instead of silently doing nothing
  await page.getByRole('button', { name: 'Apply best for these weights' }).click();
  await expect(toast).toContainText('already matches this result');
  await page.getByRole('button', { name: /5 · Climate/ }).click();
  await page.getByRole('button', { name: 'Find similar climates' }).click();
  await expect(page.locator('.jobbar')).toBeHidden({ timeout: 120_000 });
  await page.getByRole('button', { name: 'Apply suggestion' }).click();
  await expect(toast).toContainText(/Climate suggestion (applied|: your design already matches)/);
  // a sensitivity sample on the variant map applies the parameters it varied
  await page.getByRole('button', { name: /1 · Sensitivity/ }).click();
  await page.getByRole('button', { name: 'Run sensitivity analysis' }).click();
  await expect(page.locator('.jobbar')).toBeHidden({ timeout: 180_000 });
  await page.getByRole('button', { name: /3 · Variants/ }).click();
  await page.getByRole('button', { name: 'Analyse saved variants' }).click();
  const cv = page.getByRole('img', { name: /Variants projected/ });
  // find a drawn point: the first strongly coloured pixel on the map (axes and text are grey)
  const pt = await cv.evaluate((el) => {
    const c = el as HTMLCanvasElement,
      d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data,
      k = c.width / c.clientWidth;
    for (let i = 0; i < d.length; i += 4) {
      const mx = Math.max(d[i], d[i + 1], d[i + 2]),
        mn = Math.min(d[i], d[i + 1], d[i + 2]);
      if (mx - mn > 90 && d[i + 3] > 200) {
        const p = i / 4;
        return { x: (p % c.width) / k, y: Math.floor(p / c.width) / k + 2 };
      }
    }
    return null;
  });
  expect(pt).not.toBeNull();
  const box = (await cv.boundingBox())!;
  await page.mouse.move(box.x + pt!.x, box.y + pt!.y);
  await expect(page.locator('.tip')).toContainText('Click to apply');
  await page.mouse.down();
  await page.mouse.up();
  await expect(toast).toContainText(/sample \d+ applied: .+ → /);
});

test('3D render checklist: presets, custom mix, every effect on, data layers untouched', async ({ page }) => {
  await enter(page);
  await page.getByRole('button', { name: '3D', exact: true }).click();
  const trigger = page.getByRole('button', { name: /^Render:/ });
  const panel = page.locator('.render-panel');
  await expect(trigger).toHaveText('Render: Off');
  await trigger.click();
  await panel.getByRole('button', { name: 'Balanced', exact: true }).click();
  await expect(trigger).toHaveText('Render: Balanced');
  await expect(panel.getByLabel('Ambient occlusion')).toBeChecked();
  await expect(panel.getByLabel('Motion blur')).not.toBeChecked();
  await panel.getByLabel('Fog').setChecked(false);
  await expect(trigger).toHaveText('Render: Custom');
  // all ten effects and every environment mood render without a console error (checked in afterEach)
  await panel.getByRole('button', { name: 'High', exact: true }).click();
  await expect(panel.getByText('High: 10 of 10 effects.')).toBeVisible();
  for (const m of ['Overcast', 'Studio', 'Golden hour', 'Sky from design sun'])
    await panel.getByLabel('Environment', { exact: true }).selectOption({ label: m });
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  // analysis layers keep their data colours
  await page.getByRole('button', { name: 'Daylight', exact: true }).click();
  await trigger.click();
  await expect(panel).toContainText('Effects apply to the plain 3D view only');
  await page.keyboard.press('Escape');
});

test('the old Realistic materials choice opens as the Balanced render preset', async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('envgen_render')) localStorage.setItem('envgen_pbr', '1');
  });
  await enter(page);
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Render:/ })).toHaveText('Render: Balanced');
});

test('insights explain each analysis in plain language instead of listing the methods', async ({ page }) => {
  await enter(page);
  await page.getByRole('button', { name: 'Insights', exact: true }).click();
  await expect(page.getByText(/Classical ML only/)).toHaveCount(0);
  const about = page.locator('.about-tab');
  await expect(about).toContainText('What it is for');
  await expect(about).toContainText('which design settings change the chosen result the most');
  await page.getByRole('button', { name: /3 · Variants/ }).click();
  await expect(about).toContainText('saved variants on a map');
});

test('savings in rupiah has a single PLN tariff field that also drives the detailed tables', async ({ page }) => {
  await enter(page);
  await page.getByRole('button', { name: 'Savings', exact: true }).click();
  await page.getByRole('button', { name: 'Rupiah (PLN)' }).click();
  const tariff = page.getByRole('spinbutton', { name: /PLN tariff/ });
  await expect(tariff).toHaveCount(1);
  await tariff.fill('2000');
  await tariff.blur();
  await expect(page.getByText(/Rp 2,000\/kWh/)).toBeVisible();
});

test('a new project takes the wind of its design month, and the source can be changed', async ({ page }) => {
  await enter(page);
  await openGroup(page, 'g-wind');
  const src = page.getByLabel('Wind source');
  await expect(src).toHaveValue('month');
  const note = page.locator('#g-wind [role=status]');
  await expect(note).toContainText(/Typical monsoon for \w{3} \(estimate/);
  await src.selectOption('year');
  await expect(note).toContainText('Prevailing over the year from latitude');
  await page.getByLabel(/^Wind from/).fill('200');
  await expect(src).toHaveValue('manual');
  await expect(note).toContainText('Manual: wind from 200°');
});

test('the wind & heat studio opens full width with the conditions, solver status and a time bar', async ({ page }) => {
  await enter(page);
  await page.getByRole('group', { name: 'Dimension' }).getByRole('button', { name: '3D', exact: true }).click();
  await page.getByRole('group', { name: 'Overlay' }).getByRole('button', { name: 'Wind', exact: true }).click();
  await page.getByRole('button', { name: 'Open heat, wind & rain studio' }).click();
  await expect(page.locator('.wind-studio')).toBeVisible();
  // the 2D elevation makes room for the studio
  await expect(page.locator('.wind-studio canvas[role=img]')).toHaveCount(0);
  const title = page.locator('.studio-title');
  await expect(title).toContainText('Wind speed, 1.2 m plane');
  await expect(title).toContainText(/from \d+° \(design month\)/);
  await expect(page.locator('.studio-hud')).toContainText(/Iterations [\d,]+/, { timeout: 30_000 });
  await page.getByLabel('Date', { exact: true }).fill('357');
  await expect(title).toContainText('23 Dec');
  await expect(page.locator('.studio-time')).toContainText(/Sun [\d.]+° above the horizon/);
  await page.getByRole('button', { name: 'Close studio' }).click();
  await expect(page.locator('.wind-studio')).toHaveCount(0);
});

test('the studio plan reads values under the pointer and the section asks for the 3D solver', async ({ page }) => {
  await enter(page);
  await page.getByRole('group', { name: 'Dimension' }).getByRole('button', { name: '3D', exact: true }).click();
  await page.getByRole('group', { name: 'Overlay' }).getByRole('button', { name: 'Wind', exact: true }).click();
  await page.getByRole('button', { name: 'Open heat, wind & rain studio' }).click();
  await expect(page.locator('.studio-hud')).toContainText(/Iterations/, { timeout: 30_000 });
  const views = page.getByRole('group', { name: 'Studio view' });
  await views.getByRole('button', { name: 'Plan' }).click();
  const plan = page.getByRole('img', { name: /Plan at 1\.2 m.*Wind speed from/ });
  await expect(plan).toBeVisible();
  const b = (await plan.boundingBox())!;
  // square domain, so the plan keeps its aspect ratio
  expect(Math.abs(b.width - b.height)).toBeLessThan(4);
  await page.mouse.move(b.x + b.width * 0.1, b.y + b.height * 0.1);
  await expect(page.locator('.studio-tip')).toHaveText(/[\d.]+ m\/s/);
  await views.getByRole('button', { name: 'Section' }).click();
  await expect(page.getByText('Sections need the 3D volume solver.')).toBeVisible();
  await expect(page.locator('.studio-title')).toContainText('vertical section');
  await page.getByLabel('Arrows').check();
  await views.getByRole('button', { name: '3D perspective' }).click();
  await expect(page.locator('.studio-overlay')).toHaveCount(0);
});

test('the studio sun path shows the diagram and sun hours, and the view saves as an image', async ({ page }) => {
  await enter(page);
  await page.getByRole('group', { name: 'Dimension' }).getByRole('button', { name: '3D', exact: true }).click();
  await page.getByRole('group', { name: 'Overlay' }).getByRole('button', { name: 'Heat', exact: true }).click();
  await page.getByRole('button', { name: 'Open heat, wind & rain studio' }).click();
  await page.getByRole('group', { name: 'Studio view' }).getByRole('button', { name: 'Sun path' }).click();
  await expect(page.locator('.studio-title')).toContainText('Hours of direct sun on the ground');
  await expect(page.getByRole('img', { name: /Sun path diagram for \d+ \w{3}/ })).toBeVisible();
  await expect(page.locator('.sd-facts')).toContainText(/Day length\s*1[0-3]\.\d h/);
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Save image' }).click(),
  ]);
  expect(dl.suggestedFilename()).toMatch(/-heat-sun\.png$/);
});

test('variation & optimize: zones follow the massing, report per zone and optimise the type', async ({ page }) => {
  await enter(page);
  await page
    .getByRole('button', { name: /^Egg-crate/ })
    .first()
    .click();
  await openGroup(page, 'g-vx');
  const g = page.locator('#g-vx');
  await expect(g).toContainText('Variation is off');
  await g.getByLabel('Massing response').fill('80');
  await expect(g).not.toContainText('Variation is off');
  await expect(g).toContainText(/Safety factor \d/);
  await page.getByRole('button', { name: 'Performance', exact: true }).click();
  const card = page.locator('.card', { hasText: 'Per-zone results (variation)' });
  await expect(card).toBeVisible({ timeout: 30_000 });
  expect(await card.locator('tbody tr').count()).toBeGreaterThanOrEqual(3);
  await expect(card).toContainText('Cell depth');
  await page.getByRole('button', { name: 'Design', exact: true }).click();
  await openGroup(page, 'g-vx');
  await page.locator('#g-vx').getByRole('button', { name: 'Optimize this type' }).click();
  await expect(page.locator('#g-vx')).toContainText(/Searched \d+ parameters|No better variation/, { timeout: 60_000 });
  await page.locator('#g-vx').getByRole('button', { name: 'Turn variation off' }).click();
  await expect(page.locator('#g-vx')).toContainText('Variation is off');
});

test('compare shows variation against the baseline; 3D can switch to a render preset', async ({ page }) => {
  await enter(page);
  await page
    .getByRole('button', { name: /^BIPV|^Solar BIPV/ })
    .first()
    .click();
  await openGroup(page, 'g-vx');
  await page.locator('#g-vx').getByLabel('Massing response').fill('60');
  await page.getByRole('button', { name: 'Compare', exact: true }).click();
  const card = page.locator('.card', { hasText: 'Variation vs baseline' });
  await card.getByLabel('Also compare with').selectOption('origami');
  await card.getByRole('button', { name: 'Compare variation' }).click();
  await expect(card.locator('thead th')).toHaveCount(4, { timeout: 60_000 });
  await expect(card).toContainText('Baseline (no variation)');
  await expect(card).toContainText('Parametric Origami');
  await page.getByRole('button', { name: 'Design', exact: true }).click();
  await page
    .getByRole('radio', { name: '3D' })
    .or(page.getByRole('button', { name: '3D', exact: true }))
    .first()
    .click();
  // #007: the Realistic materials checkbox became the Render preset menu
  const trigger = page.getByRole('button', { name: /^Render:/ });
  await trigger.click();
  await page.locator('.render-panel').getByRole('button', { name: 'Balanced', exact: true }).click();
  await expect(trigger).toHaveText('Render: Balanced');
  await page.keyboard.press('Escape');
});

test('mixed facade by zone writes facade-type zones; the acoustic check reports indoor noise', async ({ page }) => {
  await enter(page);
  await openGroup(page, 'g-vx');
  const g = page.locator('#g-vx');
  await g.getByLabel(/Outdoor noise/).fill('72');
  await expect(g).toContainText(/Indoor noise \d+ dB\(A\)/);
  await g.getByRole('button', { name: 'Mixed facade by zone' }).click();
  await expect(g).toContainText(/Mixed facade:|stays single-type|Every zone does best/, { timeout: 60_000 });
  const txt = (await g.textContent()) ?? '';
  if (/Mixed facade:/.test(txt)) {
    await expect(g.getByRole('button', { name: /Remove mixed zones/ })).toBeVisible();
    await g.getByRole('button', { name: /Remove mixed zones/ }).click();
    await expect(g.getByRole('button', { name: /Remove mixed zones/ })).toHaveCount(0);
  }
});

test('manual control groups the panels in six sections; quick setup shows the type variation', async ({ page }) => {
  await enter(page);
  const titles = await page.locator('.rail-left > details.main > summary').allTextContents();
  expect(titles).toEqual([
    'Quick setup & presets',
    'Site, climate & context',
    'Massing & envelope',
    'Facade system & components',
    'Pattern, panel & material',
    'Simulation, comfort & optimization',
  ]);
  // no icons in the six headers
  await expect(page.locator('.rail-left > details.main > summary svg')).toHaveCount(0);
  // every old group id is still there
  for (const id of [
    'g-quick',
    'g-loc',
    'g-wind',
    'g-ctx',
    'g-base',
    'g-bld',
    'g-type',
    'g-vx',
    'g-comp',
    'g-addons',
    'g-motif',
    'g-var',
    'g-xform',
    'g-mat',
    'g-comfort',
    'g-perf',
  ])
    await expect(page.locator('#' + id)).toHaveCount(1);
  // quick setup follows the type card that is picked
  const quick = page.locator('#g-vx-quick');
  await page
    .locator('#g-quick')
    .getByRole('button', { name: /^Egg-crate/ })
    .click();
  await expect(quick.locator('summary')).toHaveText('Variation & Optimize: Egg-Crate Brise-Soleil');
  await expect(quick).toContainText('Fin depth, west side');
  await page
    .locator('#g-quick')
    .getByRole('button', { name: /^Green wall/ })
    .click();
  await expect(quick.locator('summary')).toHaveText('Variation & Optimize: Living Green Facade');
  await expect(page.locator('#g-vx > summary')).toHaveText('Variation & Optimize: Living Green Facade');
  // the two copies share their values
  await quick.getByLabel('Massing response').fill('40');
  await openGroup(page, 'g-vx');
  await expect(page.locator('#g-vx').getByLabel('Massing response')).toHaveValue('40');
  await quick.getByRole('button', { name: 'All variation settings' }).click();
  await expect(page.locator('#g-system')).toHaveAttribute('open', '');
});

// #008: every analysis layer on every facade type shows its data colours in 2D and in 3D, as a gradient
test('analysis layers colour the facade in 2D and 3D for all eight facade types', async ({ page }) => {
  test.setTimeout(420_000);
  await page.setViewportSize({ width: 1500, height: 950 });
  await enter(page);
  await page.getByRole('group', { name: 'Dimension' }).getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByLabel('2D + 3D together')).toBeChecked();
  const cv2 = page.locator('#viewport canvas[role="img"]'),
    cv3 = page.locator('#viewport .view3d canvas');
  /** Mean colour, mean saturation and number of distinct (5-bit) colours of an element screenshot. */
  const stats = async (shot: Buffer) =>
    page.evaluate(async (b64) => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + b64;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext('2d')!;
      g.drawImage(img, 0, 0);
      // centre 60 % of the frame: the facade, not the sky, ground or legend
      const x0 = Math.round(img.width * 0.2),
        y0 = Math.round(img.height * 0.15),
        d = g.getImageData(x0, y0, Math.round(img.width * 0.6), Math.round(img.height * 0.55)).data,
        seen = new Set<number>();
      let sat = 0,
        n = 0,
        hx = 0,
        hy = 0;
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i] / 255,
          gg = d[i + 1] / 255,
          b = d[i + 2] / 255,
          mx = Math.max(r, gg, b),
          mn = Math.min(r, gg, b),
          s = mx - mn;
        seen.add(((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3));
        if (s < 0.12) continue;
        // hue as a unit vector, so red near 0° and 360° averages correctly
        const h = mx === r ? ((gg - b) / s + 6) % 6 : mx === gg ? (b - r) / s + 2 : (r - gg) / s + 4;
        hx += Math.cos((h * Math.PI) / 3);
        hy += Math.sin((h * Math.PI) / 3);
        sat += s;
        n++;
      }
      return {
        colourful: n / (d.length / 4),
        sat: n ? sat / n : 0,
        hue: (Math.atan2(hy, hx) * 180) / Math.PI,
        distinct: seen.size,
      };
    }, shot.toString('base64'));
  const types = [
    'Perforated panel',
    'Kinetic louvers',
    'Double skin',
    'Solar BIPV',
    'Origami',
    'Green wall',
    'Egg-crate',
    'ETFE cushions',
  ];
  const layers = ['Daylight', 'Glare', 'Sky view', 'Sun hours', 'Surface temp', 'Wind load', 'Carbon', 'Worst issue'];
  for (const t of types) {
    await page.evaluate((name) => {
      Array.from(document.querySelectorAll<HTMLButtonElement>('.type-card'))
        .find((x) => x.textContent?.includes(name))
        ?.click();
    }, t);
    await expect(page.locator('.type-card[aria-pressed="true"]').first()).toContainText(t);
    for (const l of layers) {
      await page.getByRole('button', { name: l, exact: true }).click();
      await page.waitForTimeout(500);
      const a = await stats(await cv2.screenshot()),
        b = await stats(await cv3.screenshot());
      const msg = `${t} · ${l}`;
      // the worst-issue map may be all grey when every panel is in range
      if (l === 'Worst issue') continue;
      expect(a.colourful, msg + ' 2D coloured').toBeGreaterThan(0.2);
      expect(b.colourful, msg + ' 3D coloured').toBeGreaterThan(0.1);
      // the diverging wind-load palette has no meaningful mean hue
      if (l === 'Wind load') continue;
      const dh = Math.abs(((a.hue - b.hue + 540) % 360) - 180);
      expect(dh, msg + ' 2D and 3D share the hue').toBeLessThan(45);
    }
  }
  // this facade's own range: the legend names it and the 2D map becomes a gradient
  await page.evaluate(() => {
    Array.from(document.querySelectorAll<HTMLButtonElement>('.type-card'))
      .find((x) => x.textContent?.includes('Perforated'))
      ?.click();
  });
  await page.getByRole('button', { name: 'Sky view', exact: true }).click();
  await page.getByRole('group', { name: 'Colour range' }).getByRole('button', { name: 'This facade' }).click();
  await expect(page.getByText(/Sky view on this facade: \d+ % to \d+ %/)).toBeVisible();
  await page.waitForTimeout(500);
  expect((await stats(await cv2.screenshot())).distinct).toBeGreaterThan(40);
  await page.getByRole('group', { name: 'Colour range' }).getByRole('button', { name: 'Target scale' }).click();
});

// #009: a shape slider of Variation & Optimize redraws the facade in 2D and 3D; Undo brings the drawing back
test('variation shape sliders redraw the 2D and 3D facade for every facade type', async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1500, height: 950 });
  await enter(page);
  await page.getByRole('group', { name: 'Dimension' }).getByRole('button', { name: '3D', exact: true }).click();
  const cv2 = page.locator('#viewport canvas[role="img"]'),
    cv3 = page.locator('#viewport .view3d canvas');
  const setRange = (label: string, v: number) =>
    page
      .locator('#g-vx')
      .getByLabel(label, { exact: true })
      .evaluate((el, val) => {
        const input = el as HTMLInputElement;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, String(val));
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('pointerup', { bubbles: true }));
      }, v);
  const cases: [string, string, number][] = [
    ['Perforated panel', 'Motif B share', 60],
    ['Double skin', 'Blind slat angle', 80],
    ['Solar BIPV', 'Sawtooth row spacing (0 = simple model)', 150],
    ['Origami', 'Blocking bias, top facets', 100],
    ['Green wall', 'Species mix (share of climbers)', 70],
    ['Egg-crate', 'Fin depth, west side (0 = cell depth)', 25],
    ['ETFE cushions', 'Fritting gradient (bottom ↔ top)', 100],
  ];
  for (const [t, label, v] of cases) {
    await page.evaluate((name) => {
      Array.from(document.querySelectorAll<HTMLButtonElement>('.type-card'))
        .find((x) => x.textContent?.includes(name))
        ?.click();
    }, t);
    await expect(page.locator('.type-card[aria-pressed="true"]').first()).toContainText(t);
    await openGroup(page, 'g-vx');
    await page.waitForTimeout(600);
    const a2 = await cv2.screenshot(),
      a3 = await cv3.screenshot();
    await setRange(label, v);
    await page.waitForTimeout(900);
    const b2 = await cv2.screenshot(),
      b3 = await cv3.screenshot();
    expect(b2.equals(a2), `${t}: 2D redraws`).toBe(false);
    expect(b3.equals(a3), `${t}: 3D redraws`).toBe(false);
  }
  // score-only sliders say so
  await expect(
    page.getByText('Changes the score only. Run Optimize this type to change the facade.').first(),
  ).toBeVisible();
  // optimise names what it changed
  await page.locator('#g-vx').getByRole('button', { name: 'Optimize this type' }).click();
  await expect(page.locator('.toast').last()).toContainText(/optimised: .+ → |already at its best settings/, {
    timeout: 60_000,
  });
});

// #010: the facade material is picked from cards in Quick setup (every start path), changes the numbers and the 3D
// look, and the client report names its price and source
test('quick setup offers 13 facade materials with price, fire class and a realistic look', async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 950 });
  await enter(page, /Quickstart/);
  const picker = page.getByRole('group', { name: 'Facade material' });
  await expect(picker.getByRole('radio')).toHaveCount(13);
  await expect(picker.getByRole('radio', { name: /Anodized aluminum/ })).toBeChecked();
  await expect(picker).toContainText('Rp 185k–260k/m² est.');
  await expect(picker).toContainText('No 2026 price source');
  await page.getByRole('button', { name: '3D', exact: true }).click();
  const cv3 = page.locator('#viewport .view3d canvas');
  await page.waitForTimeout(600);
  const before = await cv3.screenshot(),
    k0 = await page.locator('.rail-right .kpi-value').first().textContent();
  await picker.getByRole('radio', { name: /Andesite stone cladding/ }).check();
  await expect(picker.getByRole('radio', { name: /Andesite stone cladding/ })).toBeChecked();
  await expect(picker).toContainText('Andesite stone cladding: local stone, thermal mass, lasts decades.');
  await expect(picker).toContainText('Heavy (50–70 kg/m²); needs mechanical anchors');
  await page.waitForTimeout(800);
  expect((await cv3.screenshot()).equals(before), '3D shows the stone').toBe(false);
  await expect(page.locator('.rail-right .kpi-value').first()).not.toHaveText(k0!);
  // the client report lists the material with its price source
  const meta = await page.evaluate(async () => {
    const url = '/src/features/report/content.ts',
      m = (await import(/* @vite-ignore */ url)) as {
        buildReport: (o: { groundTruth: boolean }) => Promise<{ blocks: unknown[] }>;
      };
    const r = await m.buildReport({ groundTruth: false });
    return JSON.stringify(r.blocks[0]);
  });
  expect(meta).toContain('Andesite stone cladding · Rp 250k–450k/m² est.');
  expect(meta).toContain('fire class A1');
  // undo returns to aluminium
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(picker.getByRole('radio', { name: /Anodized aluminum/ })).toBeChecked();
  // Auto-design keeps the legacy seven unless asked
  await expect(page.getByLabel('Let Auto-design pick from all 13 materials')).not.toBeChecked();
});

// #011: the studio's rain mode: slanted white rain over the site, wetting and runoff on the facade, the rain class
// and angle in the title; the studio switches between heat, wind and rain and picks the wind direction
/** Mean RGB of a box of the 3D studio canvas (x and y as fractions of its size). */
const canvasMean = async (page: Page, x0: number, x1: number, y0: number, y1: number) => {
  const shot = await page.locator('#viewport .view3d canvas').screenshot();
  return page.evaluate(
    async ([b64, l, r, a, b]) => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + b64;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext('2d')!;
      g.drawImage(img, 0, 0);
      const top = Math.floor(c.height * a),
        left = Math.floor(c.width * l),
        d = g.getImageData(
          left,
          top,
          Math.max(1, Math.floor(c.width * r) - left),
          Math.max(1, Math.floor(c.height * b) - top),
        ).data;
      const m = [0, 0, 0];
      for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) m[k] += d[i + k];
      return m.map((v) => v / (d.length / 4));
    },
    [shot.toString('base64'), x0, x1, y0, y1] as const,
  );
};

test('the studio opens on the dark background and keeps the Site choice', async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 950 });
  await enter(page);
  await page.getByRole('group', { name: 'Dimension' }).getByRole('button', { name: '3D', exact: true }).click();
  await page.getByRole('group', { name: 'Overlay' }).getByRole('button', { name: 'Heat', exact: true }).click();
  await page.getByRole('button', { name: 'Open heat, wind & rain studio' }).click();
  await expect(page.locator('.studio-hud')).toContainText(/Iterations/, { timeout: 30_000 });
  const bg = page.getByRole('group', { name: 'Background' });
  await expect(bg.getByRole('button', { name: 'Studio' })).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(800);
  // the sky or background above the scene, clear of the title (left) and the legend (right): dark by default
  const dark = await canvasMean(page, 0.5, 0.85, 0.01, 0.04);
  expect(Math.max(...dark)).toBeLessThan(70);
  await bg.getByRole('button', { name: 'Site' }).click();
  await page.waitForTimeout(800);
  const site = await canvasMean(page, 0.5, 0.85, 0.01, 0.04);
  expect(site[2]).toBeGreaterThan(110);
  // the choice is remembered
  await page.reload();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('envgen_studio_bg'))).toBe('site');
});

test('heat, wind & rain studio shows wind-driven rain with its intensity and angle', async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 950 });
  await enter(page);
  await page.getByRole('group', { name: 'Dimension' }).getByRole('button', { name: '3D', exact: true }).click();
  await page.getByRole('group', { name: 'Overlay' }).getByRole('button', { name: 'Runoff', exact: true }).click();
  await page.getByRole('button', { name: 'Open heat, wind & rain studio' }).click();
  await expect(page.locator('.wind-studio')).toBeVisible();
  const modes = page.getByRole('group', { name: 'Studio mode' });
  await expect(modes.getByRole('button', { name: 'Rain' })).toHaveAttribute('aria-pressed', 'true');
  const title = page.locator('.studio-title');
  await expect(title).toContainText(
    /Wind-driven rain, 15 mm\/h \(heavy, est\.\): [\d.]+ l\/m²·h on the facade, rain \d+° from vertical/,
  );
  await expect(page.locator('.studio-hud')).toContainText(/Iterations [\d,]+/, { timeout: 30_000 });
  await page.waitForTimeout(1500);
  // white streaks over the scene
  const shot = await page.locator('#viewport .view3d canvas').screenshot();
  const white = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 225 && d[i + 1] > 225 && d[i + 2] > 225) n++;
    return n;
  }, shot.toString('base64'));
  expect(white).toBeGreaterThan(200);
  // heavier rain and a new wind direction
  await page
    .getByRole('group', { name: 'Rain intensity' })
    .getByRole('button', { name: /Very heavy 30/ })
    .click();
  await expect(title).toContainText('Wind-driven rain, 30 mm/h (very heavy, est.)');
  await page.getByLabel('Wind from', { exact: true }).selectOption('270');
  await expect(title).toContainText('from 270°');
  // back to wind: the speed map with the Lawson comfort class under the pointer
  await modes.getByRole('button', { name: 'Wind' }).click();
  await expect(title).toContainText('Wind speed');
  await page.getByRole('group', { name: 'Studio view' }).getByRole('button', { name: 'Plan' }).click();
  const plan = page.locator('.studio-slice canvas');
  await expect(plan).toBeVisible({ timeout: 30_000 });
  const box = (await plan.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.15, box.y + box.height * 0.15);
  await expect(page.locator('.studio-slice')).toContainText(/sitting|standing|strolling|walking|uncomfortable/);
});

// #012: Find sweet spots balances the six glance metrics; the OTTV trend shows a bullet and its value per change
test('find sweet spots lists balanced designs to apply, and the OTTV trend reads back earlier values', async ({
  page,
}) => {
  await enter(page);
  const glance = page.locator('.card', { has: page.getByRole('heading', { name: 'Results at a glance' }) });
  await glance.getByRole('button', { name: 'Find sweet spots' }).click();
  const dlg = page.getByRole('dialog', { name: 'Sweet spots' });
  await expect(dlg).toBeVisible({ timeout: 90_000 });
  await expect(dlg.getByRole('row')).toHaveCount(5); // header, current, three spots
  await expect(dlg.getByRole('rowheader', { name: 'Current' })).toBeVisible();
  await expect(dlg).toContainText(/Tried \d+ designs of this facade type|already the most balanced/);
  const k0 = await page.locator('.rail-right .kpi-value').first().textContent();
  await dlg
    .getByRole('row', { name: /Sweet spot 1/ })
    .getByRole('button', { name: 'Apply' })
    .click();
  await expect(page.locator('.toast').last()).toContainText(/Sweet spot 1 applied: .+ → /);
  await expect(page.locator('.rail-right .kpi-value').first()).not.toHaveText(k0!);
  // the trend: bullets per change, the value under the pointer, arrow keys step through the changes
  const plot = page.locator('.rail-right .trend-plot');
  // the toast sits over the right rail for a few seconds
  await expect(page.locator('.toast')).toHaveCount(0, { timeout: 10_000 });
  await plot.scrollIntoViewIfNeeded();
  const box = (await plot.boundingBox())!;
  await page.mouse.move(box.x + 6, box.y + box.height / 2);
  await expect(plot.locator('.trend-bullet').first()).toBeVisible();
  await expect(plot.locator('.trend-tip')).toHaveText(/^Change 1 of \d+: [\d.]+ W\/m²$/);
  await page.mouse.move(box.x + box.width - 4, box.y + box.height / 2);
  await expect(plot.locator('.trend-tip')).toHaveText(/^Change (\d+) of \1: [\d.]+ W\/m² \([+−][\d.]+\)$/);
  await page.mouse.move(0, 0);
  await plot.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(plot.locator('.trend-tip')).toContainText(/^Change \d+ of \d+/);
  // undo returns the design
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('.rail-right .kpi-value').first()).toHaveText(k0!);
});
