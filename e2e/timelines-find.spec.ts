/**
 * In-app find (src/features/timelines/board/findModel.ts): on a board that
 * windows its rows, Ctrl+F finds an entry the window has not rendered, goes to it,
 * and marks its row, without touching the selection or the URL; Esc returns focus.
 * A second pass collapses every group and finds a row inside one.
 *
 * 30 groups of 9 items is 270 rows, plus the add and footer rows, well past the
 * 300 entries the brief names. The target's name carries an accent the query does
 * not, to pin diacritic-insensitive matching.
 */

import { STORAGE_STATE } from './auth';
import {
  applyTlOps,
  createTlBoard,
  expect,
  readTlBoard,
  test,
  timelinesApi,
  workday,
} from './fixtures';
import { TIMELINES_URL } from './routes';
import type { TlBoardOp } from '../src/domain/timelines';

test.use({ storageState: STORAGE_STATE.admin });

test('Ctrl+F finds a row the window has not rendered and marks it', async ({
  page,
  playwright,
  baseURL,
}) => {
  const api = await timelinesApi(playwright, baseURL as string, 'admin');
  const name = `Find board ${Date.now().toString(36)}`;
  const boardId = await createTlBoard(api, name);
  const stamp = Date.now().toString(36);
  const ops: TlBoardOp[] = [];
  for (let g = 0; g < 30; g += 1) {
    const gid = `g-find-${stamp}-${g}`;
    ops.push({
      kind: 'row.create',
      row: { id: gid, parentId: null, level: 1, position: (g + 1) * 1000, name: `Group ${g + 1}` },
    });
    for (let k = 0; k < 9; k += 1) {
      const far = g === 27 && k === 5;
      ops.push({
        kind: 'row.create',
        row: {
          id: `${gid}-${k}`,
          parentId: gid,
          level: 2,
          position: (k + 1) * 1000,
          name: far ? 'Café quasar audit' : `Task ${g + 1}.${k + 1}`,
          start: workday(k),
          end: workday(k + 3),
        },
      });
    }
  }
  await applyTlOps(api, boardId, ops);

  try {
    const url = `${TIMELINES_URL}/${boardId}`;
    await page.goto(url);
    const grid = page.getByRole('treegrid', { name: `${name} rows` });
    await expect(grid).toBeVisible();
    const entries = Number(await grid.getAttribute('aria-rowcount')) - 1;
    expect(entries, 'entries, so the board windows').toBeGreaterThan(300);

    const rowOf = (id: string) => page.locator(`.tl-trow[data-row-id="${id}"]`);
    const ganttRowOf = (id: string) => page.locator(`.tl-gantt__row[data-row-id="${id}"]`);
    const farId = `g-find-${stamp}-27-5`;
    await expect(rowOf(farId), 'far row is not rendered').toHaveCount(0);

    // Focus a cell first: Esc must hand it back.
    const cell = grid.getByRole('gridcell').filter({ hasText: 'Group 1' }).first();
    await cell.click();
    const before = page.url();

    await page.keyboard.press('Control+f');
    const find = page.getByRole('searchbox', { name: 'Find in board' });
    await expect(find).toBeFocused();
    await find.fill('CAFE quasar');

    await expect(page.getByText('1 of 1', { exact: true })).toBeVisible();
    await expect(rowOf(farId)).toHaveAttribute('data-find', 'current');
    await expect(ganttRowOf(farId)).toHaveAttribute('data-find', 'current');
    await expect(rowOf(farId).locator('mark.tl-find-hit')).toHaveText('Café quasar');
    await expect(rowOf(farId)).toBeInViewport();
    await expect(rowOf(farId)).toHaveAttribute('aria-selected', 'false');
    expect(page.url(), 'find leaves the URL alone').toBe(before);

    // Enter and Shift+Enter wrap on a single match; no row is hidden.
    await page.keyboard.press('Enter');
    await expect(page.getByText('1 of 1', { exact: true })).toBeVisible();
    await find.fill('task 1.');
    await expect(page.getByText(/^1 of \d+$/)).toBeVisible();
    await page.keyboard.press('Shift+Enter');
    await expect(page.getByText(/^9 of \d+$/)).toBeVisible();
    expect(entries).toBeGreaterThan(300);

    await page.keyboard.press('Escape');
    await expect(find).toHaveCount(0);
    await expect(cell).toBeFocused();

    // Collapsed groups: find opens the one that holds the match.
    await page.keyboard.press('Control+g');
    await expect(rowOf(farId)).toHaveCount(0);
    await page.keyboard.press('Control+f');
    await page.getByRole('searchbox', { name: 'Find in board' }).fill('quasar');
    await expect(rowOf(farId)).toHaveAttribute('data-find', 'current');
    await expect(rowOf(farId)).toBeInViewport();
  } finally {
    const { rev } = await readTlBoard(api, boardId);
    await applyTlOps(api, boardId, [{ kind: 'board.archive' }], rev);
  }
});
