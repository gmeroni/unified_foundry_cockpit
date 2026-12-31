// Undo in Project Planning, in a real browser: a Gantt drag undone with Ctrl+Z
// and still undone after a reload. docs/design/2026-12-undo-redo-timelines.md.
//
// WHY A BROWSER. The unit tests pin every inverse and the clobber checks over a
// fake server. Only a browser shows that a pointer drag commits ONE step, that
// Ctrl+Z reaches the store from wherever focus ends after a drag, and that the
// undo really went to the server as an op of its own: the reload reads what
// the server kept, not what the tab remembers.
//
// ADMIN IS THE ACTOR and every test seeds its own board, as in timelines.spec.ts
// (its header says why).

import type { Locator, Page } from '@playwright/test';
import { STORAGE_STATE } from './auth';
import { expect, readTlBoard, seedTlBoard, test, timelinesApi, type SeededBoard } from './fixtures';
import { TIMELINES_URL } from './routes';

test.use({ storageState: STORAGE_STATE.admin });

const barOf = (page: Page, id: string): Locator => page.locator(`[data-bar-id="${id}"]`);

/** `2026-12-21` as the board shows it by default (dd/mm/yy). */
const uiDate = (iso: string): string => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`;

async function openBoard(page: Page, board: SeededBoard): Promise<void> {
  await page.goto(`${TIMELINES_URL}/${board.id}`);
  await expect(page.getByRole('treegrid', { name: `${board.name} rows` })).toBeVisible();
}

test.describe('undo in Project Planning', () => {
  test('drag a bar, undo, reload: the dates are restored', async ({
    page,
    playwright,
    baseURL,
  }) => {
    const api = await timelinesApi(playwright, baseURL as string, 'admin');
    const board = await seedTlBoard(api, `Harbour Undo Drag ${Date.now().toString(36)}`);
    const rowId = board.rows.audit;
    const serverDates = async () => {
      const r = (await readTlBoard(api, board.id)).rows.find((x) => x.id === rowId);
      if (!r) throw new Error('the row is gone');
      return { start: r.start, end: r.end };
    };
    const before = await serverDates();

    await openBoard(page, board);
    const bar = barOf(page, rowId);
    await expect(bar).toBeVisible();
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();

    const box = await bar.boundingBox();
    if (!box) throw new Error('the bar has no box');
    const y = box.y + box.height / 2;
    const x = box.x + box.width / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 40, y, { steps: 4 });
    await page.mouse.move(x + 160, y, { steps: 6 });
    await page.mouse.up();

    // The drag landed on the server, as one step the toolbar names.
    await expect.poll(async () => (await serverDates()).start).not.toBe(before.start);
    const moved = await serverDates();
    const undoBtn = page.getByRole('button', { name: /^Undo change dates of / });
    await expect(undoBtn).toBeEnabled();

    await page.keyboard.press('Control+z');
    await expect(
      page.getByRole('region', { name: 'Notifications' }).getByText(/^Undone: Change dates of /),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: /^Redo change dates of / })).toBeEnabled();
    await expect.poll(serverDates).toEqual(before);

    await page.reload();
    await expect(page.getByRole('treegrid', { name: `${board.name} rows` })).toBeVisible();
    const start = page
      .getByRole('treegrid')
      .locator(`[data-row-id="${rowId}"]`)
      .locator('[data-col="start"]');
    await expect(start).toHaveText(uiDate(before.start as string));
    expect(await serverDates()).toEqual(before);
    expect(moved.start).not.toBe(before.start);
    // History is per tab and in memory: a reload starts empty.
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
  });
});
