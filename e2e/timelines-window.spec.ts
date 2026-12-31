/**
 * A large board renders a window of its rows (src/features/timelines/board/
 * rowWindow.ts), and three things must survive that:
 *
 *   1. the geometry: the treegrid still says how many rows there are, and the
 *      rendered rows say where they sit;
 *   2. the keyboard: Ctrl+End reaches the last row even though it was not
 *      rendered when the key went down;
 *   3. print: the page the browser prints has every row.
 *
 * 13 groups of 9 items is 130 rows; with each group's add and footer rows and
 * the add-group row the board has well over WINDOW_MIN (120) entries, so it
 * windows without staging the 550-row board the performance audit measured on.
 * The entry count is read off `aria-rowcount` rather than restated here.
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

test('a large board windows its rows and keeps keyboard reach and print', async ({
  page,
  playwright,
  baseURL,
}) => {
  const api = await timelinesApi(playwright, baseURL as string, 'admin');
  const name = `Window board ${Date.now().toString(36)}`;
  const boardId = await createTlBoard(api, name);
  const ops: TlBoardOp[] = [];
  for (let g = 0; g < 13; g += 1) {
    const gid = `g-win-${Date.now().toString(36)}-${g}`;
    ops.push({
      kind: 'row.create',
      row: { id: gid, parentId: null, level: 1, position: (g + 1) * 1000, name: `Group ${g + 1}` },
    });
    for (let k = 0; k < 9; k += 1) {
      ops.push({
        kind: 'row.create',
        row: {
          id: `${gid}-${k}`,
          parentId: gid,
          level: 2,
          position: (k + 1) * 1000,
          name: `Task ${g + 1}.${k + 1}`,
          start: workday(k),
          end: workday(k + 3),
        },
      });
    }
  }
  await applyTlOps(api, boardId, ops);

  // Boards outlive a test (pristineStore resets the cockpit snapshot, not
  // Timelines), so archive this one: 130 rows on the home list and in Portfolio
  // would slow every board-list test that runs after it in this worker.
  try {
    await page.goto(`${TIMELINES_URL}/${boardId}`);
    const grid = page.getByRole('treegrid', { name: `${name} rows` });
    await expect(grid).toBeVisible();
    const rowCount = Number(await grid.getAttribute('aria-rowcount'));
    const entries = rowCount - 1; // the header is row 1
    expect(entries, 'entries, so the board windows').toBeGreaterThan(130);

    const rows = grid.locator('.tl-tbody [role=row]');
    await expect(rows.first()).toBeVisible();
    expect(await rows.count(), 'rows rendered in the window').toBeLessThan(entries);
    await expect(rows.first()).toHaveAttribute('aria-rowindex', '2');

    // Ctrl+End from the first row lands on the board's last stop, the add-group row.
    await grid.getByRole('gridcell').filter({ hasText: 'Group 1' }).first().click();
    await page.keyboard.press('Control+End');
    await expect(page.getByRole('button', { name: 'Add group' })).toBeFocused();
    await expect(rows.last()).toHaveAttribute('aria-rowindex', String(rowCount));

    // Print renders every entry; afterprint returns to the window. A string, not a
    // function: e2e/ compiles under tsconfig.node.json, which has no DOM lib.
    const printed = await page.evaluate<number>(`(() => {
      window.dispatchEvent(new Event('beforeprint'));
      const n = document.querySelectorAll('.tl-tbody [role=row]').length;
      window.dispatchEvent(new Event('afterprint'));
      return n;
    })()`);
    expect(printed).toBe(entries);
    await expect.poll(() => rows.count()).toBeLessThan(entries);
  } finally {
    const { rev } = await readTlBoard(api, boardId);
    await applyTlOps(api, boardId, [{ kind: 'board.archive' }], rev);
  }
});
