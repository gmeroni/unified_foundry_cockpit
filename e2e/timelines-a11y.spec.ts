// Keyboard focus into Timelines popups (WCAG 2.4.3, 2.1.1, 4.1.2).
//
// THE BUG THIS PINS: a popup is `popover="manual"` and is shown in a layout effect,
// but React's `autoFocus` fires at commit, before that. Focus therefore landed on a
// hidden element and was lost: Shift+F10 opened the row menu and left focus on the
// cell, so ArrowDown moved the grid, not the menu. Popup now focuses the child that
// carries `data-autofocus` after it has shown itself.
import type { Locator, Page } from '@playwright/test';
import { STORAGE_STATE } from './auth';
import { expect, seedTlBoard, test, timelinesApi, type SeededBoard } from './fixtures';
import { TIMELINES_URL } from './routes';

test.use({ storageState: STORAGE_STATE.admin });

let board: SeededBoard;
test.beforeAll(async ({ playwright, baseURL }) => {
  const api = await timelinesApi(playwright, baseURL!, 'admin');
  board = await seedTlBoard(api, `A11y focus ${Date.now().toString(36)}`);
});

const cell = (page: Page, key: string, col: string): Locator =>
  page.getByRole('treegrid').locator(`[data-row-id="${board.rows[key]}"] [data-col="${col}"]`);

async function openBoard(page: Page): Promise<void> {
  await page.goto(`${TIMELINES_URL}/${board.id}`);
  await expect(page.getByRole('treegrid', { name: `${board.name} rows` })).toBeVisible();
}

test('the row menu takes focus on Shift+F10 and hands it back on Escape', async ({ page }) => {
  await openBoard(page);
  const name = cell(page, 'audit', 'name');
  await name.focus();
  await page.keyboard.press('Shift+F10');
  await expect(page.getByRole('menuitem').first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem').nth(1)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(name).toBeFocused();
});

test('the owner picker takes focus in its search box', async ({ page }) => {
  await openBoard(page);
  const owner = cell(page, 'audit', 'owner');
  await owner.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('combobox', { name: /Search/ })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(owner).toBeFocused();
});

test('the status menu takes focus on its current choice', async ({ page }) => {
  await openBoard(page);
  const status = cell(page, 'audit', 'status');
  await status.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitemradio').first()).toBeVisible();
  await expect(page.locator('[role=menuitemradio]:focus')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(status).toBeFocused();
});
