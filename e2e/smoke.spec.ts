import { expect, test } from '@playwright/test';

test('production build loads and shows the MindSightQuest heading', async ({ page }) => {
  await page.goto('./');
  await expect(page).toHaveTitle('MindSightQuest');
  await expect(page.getByRole('heading', { level: 1, name: 'MindSightQuest' })).toBeVisible();
});

test('serves a web app manifest', async ({ page, request }) => {
  await page.goto('./');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(href).toBeTruthy();
  const res = await request.get(new URL(href ?? '', page.url()).toString());
  expect(res.ok()).toBe(true);
  const manifest = (await res.json()) as { name?: string };
  expect(manifest.name).toBe('MindSightQuest');
});
