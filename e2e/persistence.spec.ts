import { readFile } from 'node:fs/promises';
import { expect, test, type Download, type Page } from '@playwright/test';
import { answer, forceTargets, lock, startSession } from './support/app';

const STORAGE_KEY = 'mindsightquest:data';

/** Plays a full 10-trial Colors Level 1 Practice block, answering Red each time. */
async function playBlock(page: Page): Promise<void> {
  await startSession(page, { mode: 'Colors', level: 'Level 1', protocol: 'Practice' });
  for (let i = 0; i < 10; i += 1) {
    await answer(page, 'Red');
    await lock(page);
    await page.getByRole('button', { name: i === 9 ? 'See results' : 'Next trial' }).click();
  }
  await expect(page.getByRole('heading', { level: 1, name: 'Results' })).toBeVisible();
  await expect(page.getByText('Saved on this device.')).toBeVisible();
}

async function openProgress(page: Page): Promise<void> {
  await page.goto('./#/progress');
  await expect(page.getByRole('heading', { level: 1, name: 'Progress' })).toBeVisible();
}

const historyItems = (page: Page) => page.locator('a.history-item');

async function downloadedText(download: Download): Promise<string> {
  return readFile(await download.path(), 'utf8');
}

test.beforeEach(async ({ page }) => {
  // Targets cycle Red, Yellow, Blue: 4 of 10 match when answering Red.
  await forceTargets(page, [0, 1, 2]);
});

test('a finished block survives a reload', async ({ page }) => {
  await playBlock(page);
  await openProgress(page);
  await page.reload();
  await expect(historyItems(page)).toHaveCount(1);
  await expect(historyItems(page).first()).toContainText('4 matches / 10 answered (40%)');
  await historyItems(page).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Results' })).toBeVisible();
  await expect(page.getByText('Saved on this device.')).toBeVisible();
});

test('reloading mid-session keeps an Incomplete record with locked trials only', async ({
  page,
}) => {
  await startSession(page, { mode: 'Colors', level: 'Level 1', protocol: 'Practice' });
  for (let i = 0; i < 2; i += 1) {
    await answer(page, 'Red');
    await lock(page);
    await page.getByRole('button', { name: 'Next trial' }).click();
  }
  // Trial 3 is open (selected, not locked) when the page reloads.
  await answer(page, 'Blue');
  page.on('dialog', (dialog) => void dialog.accept());
  await page.reload();
  // The session can't be resumed (decision 9); the reloaded session route says so.
  await expect(page.getByRole('heading', { level: 1, name: 'Nothing here' })).toBeVisible();
  await page.getByRole('banner').getByRole('link', { name: 'Progress' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Progress' })).toBeVisible();
  await expect(page.getByText(/1 session left in progress was kept as Incomplete/)).toBeVisible();
  await expect(historyItems(page)).toHaveCount(1);
  await expect(historyItems(page).first()).toContainText('Incomplete');
  await expect(historyItems(page).first()).toContainText('1 match / 2 answered');

  const stored = await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY);
  const envelope = JSON.parse(stored ?? 'null') as {
    sessions: { status: string; trials: unknown[] }[];
  };
  expect(envelope.sessions).toHaveLength(1);
  expect(envelope.sessions[0]?.status).toBe('incomplete');
  expect(envelope.sessions[0]?.trials).toHaveLength(2);
});

test('closing the tab mid-session keeps an Incomplete record', async ({ page, context }) => {
  await startSession(page, { mode: 'Zener', protocol: 'Blind evaluation' });
  await answer(page, 'Star');
  await lock(page);
  await page.getByRole('button', { name: 'Next trial' }).click();
  await page.close();

  const next = await context.newPage();
  await openProgress(next);
  await expect(historyItems(next)).toHaveCount(1);
  await expect(historyItems(next).first()).toContainText('Incomplete');
  await historyItems(next).first().click();
  await expect(next.getByText(/ended after 1 of 10 planned trials/)).toBeVisible();
});

test('notes are saved and survive a reload', async ({ page }) => {
  await playBlock(page);
  const notes = page.getByRole('textbox', { name: /Your notes on this session/ });
  await notes.fill('Evening, quiet room, "felt warm", tired');
  await page.getByRole('button', { name: 'Save notes' }).click();
  await expect(page.getByText('Notes saved on this device.')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('textbox', { name: /Your notes on this session/ })).toHaveValue(
    'Evening, quiet room, "felt warm", tired',
  );
});

test('exports download raw CSV and the full JSON envelope', async ({ page }) => {
  await playBlock(page);
  await page.getByRole('textbox', { name: /Your notes on this session/ }).fill('a, "b"\nc');
  await page.getByRole('button', { name: 'Save notes' }).click();
  await openProgress(page);

  const [csvDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export CSV' }).click(),
  ]);
  expect(csvDownload.suggestedFilename()).toMatch(/^mindsightquest-\d{4}-\d{2}-\d{2}\.csv$/);
  const csv = await downloadedText(csvDownload);
  const lines = csv.split('\r\n');
  expect(lines[0]).toMatch(/^session_id,mode,level,/);
  // Header + 10 trial rows + trailing CRLF; the note's newline is inside a quoted field.
  expect(csv.match(/,practice,10,complete,/g)).toHaveLength(10);
  expect(csv).toContain('"a, ""b""\nc"');

  const [jsonDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export JSON' }).click(),
  ]);
  expect(jsonDownload.suggestedFilename()).toMatch(/^mindsightquest-\d{4}-\d{2}-\d{2}\.json$/);
  const exported = JSON.parse(await downloadedText(jsonDownload)) as unknown;
  const stored = await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY);
  expect(exported).toEqual(JSON.parse(stored ?? 'null'));
});

test('deleting one session asks first, then removes it for good', async ({ page }) => {
  await playBlock(page);
  await playBlock(page);
  await openProgress(page);
  await expect(historyItems(page)).toHaveCount(2);

  await historyItems(page).first().click();
  await page.getByRole('button', { name: 'Delete session' }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Delete this session?' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Keep it' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: 'Results' })).toBeVisible();

  await page.getByRole('button', { name: 'Delete session' }).click();
  await dialog.getByRole('button', { name: 'Delete session' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Progress' })).toBeVisible();
  await expect(page.getByText('Session deleted.')).toBeVisible();
  await expect(historyItems(page)).toHaveCount(1);
  await page.reload();
  await expect(historyItems(page)).toHaveCount(1);
});

test('clearing all history names the count and needs confirmation', async ({ page }) => {
  await playBlock(page);
  await playBlock(page);
  await openProgress(page);

  await page.getByRole('button', { name: 'Delete all history' }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Delete all history?' });
  await expect(dialog).toContainText('all 2 sessions');
  await dialog.getByRole('button', { name: 'Keep history' }).click();
  await expect(historyItems(page)).toHaveCount(2);

  await page.getByRole('button', { name: 'Delete all history' }).click();
  await dialog.getByRole('button', { name: 'Delete all 2 sessions' }).click();
  await expect(page.getByText('Deleted 2 sessions.')).toBeVisible();
  await expect(historyItems(page)).toHaveCount(0);
  await page.reload();
  await expect(historyItems(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Export CSV' })).toBeDisabled();
});
