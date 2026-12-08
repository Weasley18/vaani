import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// What the scripted engine in server.ts hears in the first few seconds of any recording.
const FIRST = 'आज हम backend architecture discuss करेंगे।';
const SECOND = 'और database का performance improve करेंगे।';

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name });

async function startRecording(page: Page) {
  await page.goto('/');
  await button(page, 'Start recording').click();
}

async function record(page: Page, lastSentence: string) {
  await startRecording(page);
  await expect(page.getByRole('paragraph').filter({ hasText: lastSentence }).first()).toBeVisible({ timeout: 20_000 });
  await button(page, 'Stop and save').click();
  await expect(page.getByText(/^Saved,/)).toBeVisible();
}

test('records, saves, finds, edits, restores, exports and deletes a transcript', async ({ page }) => {
  await startRecording(page);

  // Interim text appears while speaking, before the sentence has its final form.
  await expect(page.locator('[data-final=false]', { hasText: 'आज हम बैकएंड' })).toBeVisible();
  await expect(page.locator('[data-final=true]')).toHaveCount(0);
  await expect(page.locator('[data-final=true]', { hasText: FIRST })).toBeVisible();

  await button(page, 'Pause').click();
  await expect(page.getByText('The microphone is off.')).toBeVisible();
  await button(page, 'Resume').click();
  await expect(page.locator('[data-final=true]', { hasText: SECOND })).toBeVisible();

  await page.getByRole('textbox', { name: 'Title' }).fill('Sprint planning');
  await page.keyboard.press('Enter');
  await button(page, 'Stop and save').click();
  await expect(page.getByText(/^Saved,/)).toBeVisible();

  await page.getByRole('link', { name: 'History' }).click();
  await page.getByRole('searchbox').fill('करेंगे');
  await expect(page.locator('mark')).toHaveText('करेंगे');
  await page.getByRole('searchbox').fill('something nobody said');
  await expect(page.getByRole('heading', { name: 'Nothing matches' })).toBeVisible();
  await button(page, 'Clear search and filters').click();
  await page.getByRole('main').getByRole('link', { name: 'Sprint planning' }).click();

  const first = page.getByRole('textbox', { name: /^Text at/ }).first();
  await expect(first).toHaveValue(FIRST);
  await first.fill('Today we discuss the backend.');
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.reload();
  await expect(first).toHaveValue('Today we discuss the backend.');

  await button(page, 'Export').click();
  const download = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Subtitles (.srt)' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('Sprint planning.srt');
  expect(await readFile(await file.path(), 'utf8')).toMatch(
    /^1\n00:00:00,\d{3} --> 00:00:03,\d{3}\nToday we discuss the backend\.\n\n2\n/,
  );

  await button(page, 'Revisions').click();
  await button(page, /^Original/).click();
  await expect(first).toHaveValue(FIRST);
  await button(page, 'Restore this version').click();
  await expect(page.getByText('Version restored')).toBeVisible();
  await page.reload();
  await expect(first).toHaveValue(FIRST);

  await button(page, 'Delete recording').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('heading', { name: 'No recordings yet' })).toBeVisible();
});

test('keeps recording through a dropped connection and loses nothing', async ({ page, context }) => {
  await startRecording(page);
  await expect(page.locator('[data-final=false]')).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByText('Connection lost, reconnecting')).toBeVisible();
  await page.waitForTimeout(3000);
  await context.setOffline(false);
  await expect(page.locator('[data-final=true]', { hasText: FIRST })).toBeVisible();
  await expect(page.locator('[data-final=true]', { hasText: SECOND })).toBeVisible();
  await button(page, 'Stop and save').click();
  await expect(page.getByText(/^Saved,/)).toBeVisible();
  await expect(page.getByText('could not be transcribed')).toHaveCount(0);
  await expect(page.locator('[data-final=true]', { hasText: FIRST })).toHaveCount(1);
});

test('finishes the transcript when stopped while offline', async ({ page, context }) => {
  await startRecording(page);
  await expect(page.locator('[data-final=false]')).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByText('Connection lost, reconnecting')).toBeVisible();
  await button(page, 'Stop and save').click();
  await expect(page.getByText('Finishing the last words')).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText(/^Saved,/)).toBeVisible();
  await expect(page.locator('[data-final=true]', { hasText: FIRST })).toBeVisible();
});

test('plays kept audio from the sentence that is clicked', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('switch', { name: /Keep the audio/ }).click();
  await button(page, 'Start recording').click();
  await expect(page.locator('[data-final=true]', { hasText: SECOND })).toBeVisible({ timeout: 20_000 });
  await button(page, 'Stop and save').click();
  await button(page, 'Edit transcript').click();
  await button(page, 'Play from 0:04').click();
  await expect(button(page, /^Pause$/)).toBeVisible();
  await expect
    .poll(() => page.locator('audio').evaluate((audio: HTMLAudioElement) => audio.currentTime))
    .toBeGreaterThan(4.3);
});

test('explains what to do when the microphone is blocked or missing', async ({ page }) => {
  const failWith = (name: string) =>
    page.evaluate((errorName) => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('', errorName));
    }, name);
  await page.goto('/');
  await failWith('NotAllowedError');
  await button(page, 'Start recording').click();
  await expect(page.getByRole('alert')).toContainText('Microphone access is blocked');
  await failWith('NotFoundError');
  await button(page, 'Start recording').click();
  await expect(page.getByRole('alert')).toContainText('No microphone found');
  await page.getByRole('link', { name: 'History' }).click();
  await expect(page.getByRole('heading', { name: 'No recordings yet' })).toBeVisible();
});

test('shows every screen in the language that is chosen', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Language' }).click();
  await page.getByRole('option', { name: 'اردو' }).click();

  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByText('کل کی meeting 5 بجے ہے please time پر آنا۔')).toBeVisible();
  await button(page, 'ریکارڈنگ شروع کریں').click();
  await expect(page.locator('[data-final=true]').first()).toBeVisible();
  await button(page, 'روکیں اور سیو کریں').click();
  await button(page, 'ٹرانسکرپٹ ایڈٹ کریں').click();
  await expect(page.getByRole('textbox').nth(1)).toHaveValue(FIRST);

  const expectTranslated = async () => {
    // Product names, units and what the person said may stay in Latin letters. Menus and labels may not.
    const english = /\b(the|your|recording|language|search|from|saved|words|copy|export|theme|studio|history)\b/i;
    await expect(page.getByRole('main')).not.toContainText(english);
    await expect(page.getByRole('navigation').first()).not.toContainText(english);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  };
  for (const path of ['/', '/history', '/performance', '/nowhere']) {
    // The choice survives a reload.
    await page.goto(path);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ur-IN');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    if (path !== '/') await expectTranslated();
  }

  await button(page, 'English').click();
  await expect(page.getByRole('link', { name: 'History' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await page.getByRole('link', { name: 'Studio' }).click();
  await expect(page.getByRole('combobox', { name: 'Language' })).toHaveText('اردو');
  await button(page, 'اردو').click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
});

for (const theme of ['light', 'dark'] as const) {
  test(`has no detectable accessibility problems in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    const check = async () => expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.goto('/');
    await expect(button(page, 'Start recording')).toBeVisible();
    await check();
    await button(page, 'Start recording').click();
    await expect(page.locator('[data-final=true]', { hasText: FIRST })).toBeVisible();
    await check();
    await button(page, 'Stop and save').click();
    await button(page, 'Edit transcript').click();
    await button(page, 'Revisions').click();
    await expect(page.getByText('No edits yet.')).toBeVisible();
    await check();
    await page.getByRole('link', { name: 'History' }).click();
    await expect(page.getByText('Recordings: 1')).toBeVisible();
    await check();
    await page.getByRole('link', { name: 'Performance' }).click();
    await expect(page.getByRole('heading', { name: 'Words it gets wrong' })).toBeVisible();
    await expect(page.getByRole('cell', { name: /^Recording, .*M/ })).toBeVisible();
    await check();
  });
}

test('works on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await record(page, FIRST);
  for (const path of ['/', '/history', '/performance']) {
    await page.goto(path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  }
});
