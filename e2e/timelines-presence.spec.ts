// Live sync and presence on a project plan (RQ-0022), with two people in two
// browser contexts: the admin (A) and the Project Planning writer (B).
//
// WHAT ONLY A BROWSER CAN ANSWER. The route tests pin the held request and the
// store tests pin the client's one-request-in-flight rule; this proves they meet:
// B sees A's initials, the badge on the task A selects, A's edit within 3 s, and
// A's chip going once A leaves.
//
// THE ORDER MATTERS. A opens first and is alone, so A polls every 15 s. B opens,
// sees A at once (its first request) and goes live; A goes live at its next poll
// (at most 15 s), which is when A's toolbar shows B. Only then are both tabs
// holding requests, and only then is "within 3 s" the thing being measured.
//
// The names come from each identity's email, as the activity log shows them, so
// the spec reads the accessible sentence and the chip's title rather than pinning
// a name the setup project owns.

import type { Locator, Page } from '@playwright/test';
import { PERSONA_STORAGE_STATE, STORAGE_STATE } from './auth';
import { expect, readTlBoard, seedTlBoard, test, timelinesApi, type SeededBoard } from './fixtures';
import { TIMELINES_URL } from './routes';

test.use({ storageState: STORAGE_STATE.admin });

async function openBoard(page: Page, board: SeededBoard): Promise<void> {
  await page.goto(`${TIMELINES_URL}/${board.id}?view=table`);
  await expect(page.getByRole('treegrid', { name: `${board.name} rows` })).toBeVisible();
}

const tableRow = (page: Page, id: string): Locator =>
  page.getByRole('treegrid').locator(`[data-row-id="${id}"]`);
const tableCell = (page: Page, id: string, col: string): Locator =>
  tableRow(page, id).locator(`[data-col="${col}"]`);
const toolbar = (page: Page): Locator => page.getByRole('toolbar', { name: 'Board tools' });
const presenceChips = (page: Page): Locator => toolbar(page).locator('.tl-presence__chip');

test.describe('live sync and presence', () => {
  test('two people on one plan see each other, each other\u2019s task and edits within 3 s', async ({
    browser,
    playwright,
    baseURL,
  }) => {
    test.setTimeout(150_000);
    const api = await timelinesApi(playwright, baseURL as string, 'admin');
    const board = await seedTlBoard(api, `Harbour Presence ${Date.now().toString(36)}`);
    const task = board.rows.reqs;

    const ctxA = await browser.newContext({ storageState: STORAGE_STATE.admin });
    const ctxB = await browser.newContext({
      storageState: PERSONA_STORAGE_STATE.tlWriterViewer,
    });
    try {
      const a = await ctxA.newPage();
      const b = await ctxB.newPage();
      await openBoard(a, board);
      await expect(presenceChips(a)).toHaveCount(0);

      // B arrives: A is already on the presence list, so B shows A at once.
      await openBoard(b, board);
      await expect(toolbar(b).getByText(/^Also on this plan: /)).toBeAttached({
        timeout: 15_000,
      });
      await expect(presenceChips(b)).toHaveCount(1);
      const nameOfA = await presenceChips(b).first().getAttribute('title');
      expect(nameOfA).toBeTruthy();

      // A's next poll (at most 15 s) finds B and goes live.
      await expect(presenceChips(a)).toHaveCount(1, { timeout: 16_000 });

      // A selects a task: B sees A's initials on that row.
      await tableRow(a, task).getByRole('checkbox').click();
      await expect(
        tableRow(b, task).getByRole('img', { name: `${nameOfA} is on this task` }),
      ).toBeVisible({ timeout: 5_000 });

      // A renames another task: once the server has it, B shows it within 3 s.
      const renamed = board.rows.notes;
      await tableCell(a, renamed, 'name').dblclick();
      await a.getByRole('textbox', { name: 'Name' }).fill('Renamed live by A');
      await a.keyboard.press('Enter');
      await expect
        .poll(
          async () =>
            (await readTlBoard(api, board.id)).rows.find((r) => r.id === renamed)?.name ?? '',
        )
        .toBe('Renamed live by A');
      await expect(tableCell(b, renamed, 'name')).toHaveText('Renamed live by A', {
        timeout: 3_000,
      });

      // A leaves: A's chip and badge go within 45 s (30 s presence TTL plus a hold).
      await ctxA.close();
      await expect(presenceChips(b)).toHaveCount(0, { timeout: 45_000 });
      await expect(tableRow(b, task).getByRole('img', { name: /is on this task$/ })).toHaveCount(0);
    } finally {
      await ctxA.close().catch(() => undefined);
      await ctxB.close();
    }
  });
});
