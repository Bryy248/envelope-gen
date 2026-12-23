// Gate check in the shipping runtime: the TS core inside Chrome must reproduce the legacy HTML exactly —
// every number bit-for-bit and every export byte-for-byte.
import { readdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const files = readdirSync('tests/golden/data')
  .filter((f) => f.startsWith('physics-'))
  .sort();

test('physics + exports are bit-identical to the legacy HTML in Chrome', async ({ page, browserName }) => {
  test.skip(
    browserName !== 'chromium',
    'Golden data was recorded in Chrome; other engines use the Node tolerance tests.',
  );
  await page.goto('/tests/browser/golden.html');
  const res = await page.evaluate((f) => window.runPhysicsGolden(f), files);
  if (res.failures.length) console.log(res.failures.length + ' failing\n' + res.failures.slice(0, 30).join('\n'));
  expect(res.n).toBe(493);
  expect(res.failures).toEqual([]);
});

test('ML + optimizers are bit-identical to the legacy HTML in Chrome (seeded)', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Golden data was recorded in Chrome.');
  await page.goto('/tests/browser/golden.html');
  const res = await page.evaluate(() => window.runMlGolden());
  const keys = Object.keys(res);
  if (keys.length) console.log(keys.map((k) => `${k}: ${res[k].slice(0, 3).join(' | ')}`).join('\n'));
  expect(keys).toEqual([]);
});
