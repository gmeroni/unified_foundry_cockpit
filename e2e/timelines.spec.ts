// The Timelines module in a real browser: home list, board lifecycle, the table,
// the Gantt, the item drawer, undo, filters, export and two people editing at once.
//
// THE MODULE WAS UNIT-TESTED IN JSDOM AND NEVER DRIVEN BY A BROWSER, which is the
// gap this file closes. Nothing here re-tests logic the unit tests already pin;
// each test exists because only a browser can answer it: does the page render at
// all, does a pointer gesture reach the right element, does Escape really abort a
// drag with no write, does a second tab see the first tab's edit.
//
// ADMIN IS THE ACTOR, NOT THE PROJECT DEFAULT. The `chromium` project signs in as
// the cockpit EDITOR, who holds no Timelines grant (e2e/auth.ts), so every
// describe below overrides `storageState` with the admin's jar. Seeding goes
// through `timelinesApi(..., 'admin')` for the same reason: the `request` fixture
// in e2e/fixtures.ts is the editor's and would be refused.
//
// EVERY TEST SEEDS ITS OWN BOARD UNDER A NAME NOBODY ELSE USES. The store is one
// in-memory database shared by the whole run and nothing resets Timelines between
// tests, so a test that looked for "the" board on the home page would find the
// last test's. A unique name is also what makes a row locator unambiguous.
//
// WRITES ARE ASSERTED AGAINST THE SERVER, NOT ONLY THE DOM. The board saves
// through a debounced queue; a cell that shows the new value has proved the
// optimistic apply, not the save. `expect.poll` on the API payload is what proves
// the write landed, and it has no sleep to go stale when the debounce changes.
//
// ANNOUNCEMENTS ARE RECORDED, NOT READ. The polite live region holds one message
// and clears it after five seconds, and in `next dev` React StrictMode re-runs the
// table's selection effect so "0 rows selected." lands 500 ms after load and
// replaces whatever was said before it. Reading the region once after a keypress
// would race that; a MutationObserver that keeps every message cannot.

import { readFileSync } from 'node:fs';
import type { Browser, Locator, Page } from '@playwright/test';
import { PERSONA_STORAGE_STATE, STORAGE_STATE } from './auth';
import {
  applyTlOps,
  expect,
  nextSaturday,
  readTlBoard,
  seedTlBoard,
  SEEDED_ROW_NAMES,
  test,
  timelinesApi,
  tlId,
  workday,
  type SeededBoard,
} from './fixtures';
import { TIMELINES_API, TIMELINES_URL } from './routes';

test.use({ storageState: STORAGE_STATE.admin });

let counter = 0;
/** A board name no other test in the run shares. */
function uniqueName(stem: string): string {
  counter += 1;
  return `${stem} ${Date.now().toString(36)}${counter}`;
}

/** `2026-12-21` as the board shows it by default (dd/mm/yy). */
function uiDate(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`;
}

async function seed(
  playwright: Parameters<typeof timelinesApi>[0],
  baseURL: string,
  stem: string,
): Promise<{ board: SeededBoard; api: Awaited<ReturnType<typeof timelinesApi>> }> {
  const api = await timelinesApi(playwright, baseURL, 'admin');
  return { board: await seedTlBoard(api, uniqueName(stem)), api };
}

/** Open a board and wait until its table has painted. */
async function openBoard(page: Page, board: SeededBoard, query = ''): Promise<void> {
  await page.goto(`${TIMELINES_URL}/${board.id}${query}`);
  await expect(page.getByRole('treegrid', { name: `${board.name} rows` })).toBeVisible();
}

const tableRow = (page: Page, id: string): Locator =>
  page.getByRole('treegrid').locator(`[data-row-id="${id}"]`);
const tableCell = (page: Page, id: string, col: string): Locator =>
  tableRow(page, id).locator(`[data-col="${col}"]`);
const barOf = (page: Page, id: string): Locator => page.locator(`[data-bar-id="${id}"]`);

/**
 * The fiscal sprint label of a date, worked out here from the ISO week on its own
 * rather than imported from the engine, so the e2e is a second opinion on
 * src/features/timelines/engine/sprint.ts: 13 periods of 4 ISO weeks, P13 takes week 53.
 */
function expectedSprint(iso: string): string {
  const day = new Date(`${iso}T00:00:00Z`);
  const thursday = new Date(day);
  thursday.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7) + 3);
  const jan1 = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  const week = Math.floor((thursday.getTime() - jan1) / 86_400_000 / 7) + 1;
  const period = Math.min(13, Math.floor((week - 1) / 4) + 1);
  const k = week - (period - 1) * 4;
  return `P${String(period).padStart(2, '0')}.${k <= 2 ? 'W1W2' : k <= 4 ? 'W3W4' : 'W5'}`;
}

async function serverRow(
  api: Awaited<ReturnType<typeof timelinesApi>>,
  board: SeededBoard,
  key: string,
) {
  const payload = await readTlBoard(api, board.id);
  const row = payload.rows.find((r) => r.id === board.rows[key]);
  if (!row) throw new Error(`row ${key} is not on the board`);
  return row;
}

/** Start keeping every live-region message; the returned function reads them. */
async function watchAnnouncements(page: Page): Promise<() => Promise<string[]>> {
  // STRING EXPRESSIONS, NOT CALLBACKS: the e2e tsconfig has no DOM lib (see frame.spec.ts).
  await page.evaluate(`(() => {
    const said = [];
    window.__tlSaid = said;
    const region = document.querySelector('[role="status"][aria-live]');
    if (!region) throw new Error('no live region on the page');
    new MutationObserver(() => {
      if (region.textContent) said.push(region.textContent);
    }).observe(region, { childList: true, characterData: true, subtree: true });
  })()`);
  return () => page.evaluate<string[]>('window.__tlSaid.slice()');
}

/** Count the board-ops POSTs a page makes from now on. */
function countOpsWrites(page: Page): () => number {
  let n = 0;
  page.on('request', (req) => {
    if (req.method() === 'POST' && /\/api\/timelines\/boards\/[^/]+\/ops$/.test(req.url())) n += 1;
  });
  return () => n;
}

// ===========================================================================
// Home
// ===========================================================================

test.describe('the board list', () => {
  test('lists a seeded board with its figures', async ({ page, playwright, baseURL }) => {
    const { board, api } = await seed(playwright, baseURL as string, 'Harbour Intake');
    // Effort on four of the five items, a done one included; the handover has none.
    const effort = (key: string, to: number) => ({
      kind: 'row.update' as const,
      id: board.rows[key],
      fields: { effortTenths: { from: null, to } },
    });
    const { rev } = await readTlBoard(api, board.id);
    await applyTlOps(
      api,
      board.id,
      [effort('kickoff', 20), effort('notes', 5), effort('audit', 100), effort('pipeline', 0)],
      rev,
    );
    await page.goto(TIMELINES_URL);

    const row = page.getByRole('row', { name: new RegExp(board.name) });
    await expect(row.getByRole('link', { name: board.name })).toBeVisible();
    // Five items: the subitem rolls up into its parent, the groups are not items.
    await expect(row.getByRole('cell').nth(5)).toHaveText('5');
    // Effort MD: 2 + 0.5 + 10 + 0 over every status; the unestimated item is counted apart.
    await expect(row.getByRole('cell').nth(6)).toHaveText('12.5');
    await expect(row.getByRole('cell').nth(6).locator('[title]')).toHaveAttribute(
      'title',
      '1 item has no estimate',
    );
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/overdue|board/);
  });

  test('creates a board from the UI, renames it, archives it and restores it', async ({ page }) => {
    const name = uniqueName('Harbour Created');
    const renamed = `${name} renamed`;
    await page.goto(TIMELINES_URL);

    await page.getByRole('button', { name: 'New project plan' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'New project plan' });
    await dialog.getByRole('textbox', { name: 'Name' }).fill(name);
    await dialog.getByRole('button', { name: 'Create project plan' }).click();
    // Creating opens the new, empty board.
    await expect(page).toHaveURL(/\/timelines\/[A-Za-z0-9_-]{8,}$/);
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();

    await page.goto(TIMELINES_URL);
    await page.getByRole('button', { name: `Actions for ${name}` }).click();
    await page.getByRole('menuitem', { name: 'Rename' }).click();
    const rename = page.getByRole('dialog', { name: 'Rename board' });
    await rename.getByRole('textbox', { name: 'Name' }).fill(renamed);
    await rename.getByRole('button', { name: 'Rename' }).click();
    await expect(page.getByRole('link', { name: renamed })).toBeVisible();

    await page.getByRole('button', { name: `Actions for ${renamed}` }).click();
    await page.getByRole('menuitem', { name: 'Archive board' }).click();
    // Archived boards leave the default list...
    await expect(page.getByRole('link', { name: renamed })).toHaveCount(0);
    // ...and come back with the archived filter, marked as such.
    await page.getByRole('checkbox', { name: /Show archived/ }).check();
    const archivedRow = page.getByRole('row', { name: new RegExp(renamed) });
    await expect(archivedRow.getByText('Archived', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: `Actions for ${renamed}` }).click();
    await page.getByRole('menuitem', { name: 'Restore board' }).click();
    await expect(archivedRow.getByText('Archived', { exact: true })).toHaveCount(0);
  });

  // RQ-0017. The copy is written once with the cleared values; the source is untouched.
  test('duplicates a plan with dates and owners cleared, keeps the links, leaves the original', async ({
    page,
    playwright,
    baseURL,
  }) => {
    const { board, api } = await seed(playwright, baseURL as string, 'Harbour Template');
    const before = await readTlBoard(api, board.id);
    const copyName = `${board.name} template`;
    await page.goto(TIMELINES_URL);
    await page.getByRole('button', { name: `Actions for ${board.name}` }).click();
    await page.getByRole('menuitem', { name: 'Duplicate\u2026' }).click();
    const dialog = page.getByRole('dialog', { name: `Duplicate \u201c${board.name}\u201d` });
    await dialog.getByRole('textbox', { name: 'Name' }).fill(copyName);
    await dialog.getByRole('checkbox', { name: /Clear dates/ }).check();
    await dialog.getByRole('checkbox', { name: /Clear owners/ }).check();
    await dialog.getByRole('button', { name: 'Duplicate board' }).click();
    const copyLink = page.getByRole('link', { name: copyName });
    await expect(copyLink).toBeVisible();

    const listed = await (await api.get('/api/timelines/boards')).json();
    const copyId = (listed.boards as { id: string; name: string }[]).find(
      (b) => b.name === copyName,
    )?.id;
    if (copyId === undefined) throw new Error('the copy is not in the list');
    const copy = await readTlBoard(api, copyId);
    expect(copy.rows).toHaveLength(before.rows.length);
    expect(copy.rows.every((r) => r.start === null && r.end === null)).toBe(true);
    expect(copy.rows.every((r) => r.ownerId === null && r.coOwnerId === null)).toBe(true);
    expect(copy.rows.map((r) => r.name).sort()).toEqual(before.rows.map((r) => r.name).sort());
    expect(copy.deps).toHaveLength(before.deps.length);
    expect(before.deps.length).toBeGreaterThan(0);

    // The copy opens and shows no bars; the original is exactly as it was.
    await copyLink.click();
    await expect(page.getByRole('treegrid', { name: `${copyName} rows` })).toBeVisible();
    await expect(page.locator('[data-bar-id]')).toHaveCount(0);
    const after = await readTlBoard(api, board.id);
    expect(after.rev).toBe(before.rev);
    expect(after.rows).toEqual(before.rows);
  });

  // RQ-0001. Only a browser proves the origin survives a real reload and the
  // router's own URL rewrites; the unit tests pin each link on its own.
  test('a board opened from Portfolio returns to Portfolio, through a view switch and a reload', async ({
    page,
    playwright,
    baseURL,
  }) => {
    const { board } = await seed(playwright, baseURL as string, 'Harbour Origin');
    await page.goto(`${TIMELINES_URL}?view=portfolio`);
    // NARROW TO THIS BOARD FIRST. Portfolio renders only the rows near the
    // viewport, and by this point in a full run every earlier test's board sits
    // above this one, so its row is an empty placeholder until it is scrolled to.
    await page.getByRole('button', { name: 'Boards' }).click();
    await page.getByRole('checkbox', { name: board.name, exact: true }).check();
    await page.keyboard.press('Escape');
    const portfolio = page.getByRole('table', { name: 'Portfolio timeline' });
    await portfolio.getByRole('link', { name: board.name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/timelines/${board.id}\\?from=portfolio$`));
    await expect(page.getByRole('treegrid', { name: `${board.name} rows` })).toBeVisible();

    await page.getByRole('tab', { name: 'Table' }).click();
    await expect(page).toHaveURL(/view=table/);
    await expect(page).toHaveURL(/from=portfolio/);
    await page.reload();
    await expect(page.getByRole('treegrid', { name: `${board.name} rows` })).toBeVisible();

    const back = page.getByRole('link', { name: 'Back to portfolio' });
    await expect(back).toHaveText('\u2190 Portfolio');
    await back.click();
    await expect(page).toHaveURL(new RegExp(`${TIMELINES_URL}\\?view=portfolio$`));
    await expect(page.getByRole('tab', { name: 'Portfolio' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  // RQ-0009. The unit tests pin the level semantics; only a browser proves the
  // shared buttons reach Portfolio's windowed rows.
  test('Portfolio Levels 1 and 3 close and reopen every board to its groups and items', async ({
    page,
    playwright,
    baseURL,
  }) => {
    const { board } = await seed(playwright, baseURL as string, 'Harbour Levels');
    await page.goto(`${TIMELINES_URL}?view=portfolio`);
    // Narrow first, for the same windowing reason as the Portfolio origin test above.
    await page.getByRole('button', { name: 'Boards' }).click();
    await page.getByRole('checkbox', { name: board.name, exact: true }).check();
    await page.keyboard.press('Escape');
    const portfolio = page.getByRole('table', { name: 'Portfolio timeline' });
    // By row, not exact text: the label reads "#1Discovery" (number and name in one span).
    const group = portfolio.getByRole('row').filter({ hasText: SEEDED_ROW_NAMES.gDisc });
    const item = portfolio.getByRole('row').filter({ hasText: SEEDED_ROW_NAMES.kickoff });
    await expect(item).toBeVisible();

    await page.getByRole('button', { name: 'Show level 1' }).click();
    await expect(page.getByRole('button', { name: 'Show level 1' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(portfolio.getByRole('link', { name: board.name, exact: true })).toBeVisible();
    await expect(group).toHaveCount(0);
    await expect(item).toHaveCount(0);

    await page.getByRole('button', { name: 'Show level 3' }).click();
    await expect(group).toBeVisible();
    await expect(item).toBeVisible();
  });

  // RQ-0020. The unit tests pin the text and the gutter sum; only a browser proves the band
  // renders beside the windowed rows and the choice survives a reload.
  test('Portfolio Columns shows Owner, Start and End on every line and keeps them across a reload', async ({
    page,
    playwright,
    baseURL,
  }) => {
    const { board } = await seed(playwright, baseURL as string, 'Harbour Columns');
    await page.goto(`${TIMELINES_URL}?view=portfolio`);
    await page.getByRole('button', { name: 'Boards' }).click();
    await page.getByRole('checkbox', { name: board.name, exact: true }).check();
    await page.keyboard.press('Escape');
    const portfolio = page.getByRole('table', { name: 'Portfolio timeline' });
    const group = portfolio.getByRole('row').filter({ hasText: SEEDED_ROW_NAMES.gDisc });
    await expect(group).toBeVisible();
    await expect(portfolio.getByRole('columnheader', { name: 'Owner' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Columns', exact: true }).click();
    for (const label of ['Owner', 'Start', 'End'])
      await page.getByRole('menuitemcheckbox', { name: label, exact: true }).click();
    await page.keyboard.press('Escape');
    for (const label of ['Owner', 'Start', 'End'])
      await expect(portfolio.getByRole('columnheader', { name: label, exact: true })).toBeVisible();
    // Three band cells and the track; the name cell is the row header.
    await expect(group.getByRole('gridcell')).toHaveCount(4);

    await page.reload();
    await expect(portfolio.getByRole('columnheader', { name: 'Start', exact: true })).toBeVisible();
    // In the order they were ticked, not the catalogue's (which would be Owner, Start, End).
    await page.getByRole('button', { name: 'Columns', exact: true }).click();
    await page.getByRole('menuitemcheckbox', { name: 'Owner', exact: true }).click();
    await page.getByRole('menuitemcheckbox', { name: 'Owner', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(portfolio.locator('.tl-pf__col--head')).toHaveText(['Start', 'End', 'Owner']);
  });

  // RQ-0019. The unit tests pin the rows and the sort; only a browser proves the flat table
  // renders beside the windowed bars and the mode survives a reload.
  test('Portfolio Tabular lists a sub-item with its ancestors, sorts by Owner and keeps the mode across a reload', async ({
    page,
    playwright,
    baseURL,
  }) => {
    const { board } = await seed(playwright, baseURL as string, 'Harbour Tabular');
    await page.goto(`${TIMELINES_URL}?view=portfolio`);
    await page.getByRole('button', { name: 'Boards' }).click();
    await page.getByRole('checkbox', { name: board.name, exact: true }).check();
    await page.keyboard.press('Escape');
    await page.getByRole('tab', { name: 'Tabular' }).click();
    const portfolio = page.getByRole('table', { name: 'Portfolio timeline' });
    const leaf = portfolio.getByRole('row').filter({ hasText: SEEDED_ROW_NAMES.notes });
    await expect(leaf).toBeVisible();
    await expect(leaf.getByRole('rowheader')).toHaveText(board.name);
    await expect(leaf.getByRole('gridcell').nth(0)).toHaveText(SEEDED_ROW_NAMES.gDisc);

    await portfolio.getByRole('button', { name: 'Owner' }).click();
    await expect(portfolio.getByRole('columnheader', { name: /Owner/ })).toHaveAttribute(
      'aria-sort',
      'ascending',
    );

    await page.reload();
    await expect(page.getByRole('tab', { name: 'Tabular' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  test('a board opened from List returns to the List', async ({ page, playwright, baseURL }) => {
    const { board } = await seed(playwright, baseURL as string, 'Harbour Origin');
    await page.goto(TIMELINES_URL);
    await page.getByRole('link', { name: board.name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/timelines/${board.id}$`));
    await expect(page.getByRole('treegrid', { name: `${board.name} rows` })).toBeVisible();

    const back = page.getByRole('link', { name: 'Back to boards' });
    await expect(back).toHaveText('\u2190 Boards');
    await back.click();
    await expect(page).toHaveURL(new RegExp(`${TIMELINES_URL}$`));
    await expect(page.getByRole('tab', { name: 'List' })).toHaveAttribute('aria-selected', 'true');
  });
});

// ===========================================================================
// Board: layout and views
// ===========================================================================

test.describe('the board page', () => {
  test('split view shows the table and the Gantt, and the view tabs switch them', async ({
    page,
    playwright,
    baseURL,
  }) => {
    const { board } = await seed(playwright, baseURL as string, 'Harbour Split');
    await openBoard(page, board);

    // Table and Gantt side by side, with one bar per dated row (2 groups + 6 items).
    const grid = page.getByRole('treegrid', { name: `${board.name} rows` });
    for (const label of Object.values(SEEDED_ROW_NAMES)) {
      await expect(grid.getByText(label, { exact: true })).toBeVisible();
    }
    await expect(page.getByRole('group', { name: `${board.name} timeline` })).toBeVisible();
    await expect(page.locator('[data-bar-id]')).toHaveCount(8);

    // Split keeps every column: the ones past the pane's width are reached with the
    // pinned scrollbar at its foot, not dropped behind "+N columns". Gantt-only keeps
    // a narrow strip of names: no other column.
    const statusCells = grid.locator('[data-col="status"]');
    await expect(statusCells.first()).toBeVisible();
    await expect(grid.locator('[data-col="pct"]').first()).toBeAttached();
    await expect(page.getByText(/^\+\d+ columns?$/)).toHaveCount(0);
    await page.getByRole('tab', { name: 'Gantt' }).click();
    await expect(page).toHaveURL(/view=gantt/);
    await expect(statusCells).toHaveCount(0);
    await expect(page.locator('[data-bar-id]')).toHaveCount(8);

    // Table-only has every column and no bars.
    await page.getByRole('tab', { name: 'Table' }).click();
    await expect(page).toHaveURL(/view=table/);
    await expect(statusCells.first()).toBeVisible();
    await expect(page.locator('[data-bar-id]')).toHaveCount(0);

    // RQ-0005: the Sprint column shows on a fresh profile (split view windows its
    // far-right columns, so it is checked here), read-only, and a row's sprint is
    // the one it STARTS in (Requirements runs from workday -9 to +3).
    // The header's accessible name also carries its resize handle ("Sprint Resize Sprint").
    const sprintHeader = grid
      .getByRole('columnheader', { name: /^Sprint\b/ })
      .getByRole('button', { name: 'Sprint', exact: true });
    await expect(sprintHeader).toBeVisible();
    const reqsSprint = tableCell(page, board.rows.reqs, 'sprint');
    // Requirements is a container: its Sprint derives from its sub-item Notes (workday(-8)).
    await expect(reqsSprint).toHaveText(expectedSprint(workday(-8)));
    await reqsSprint.dblclick();
    await expect(reqsSprint.locator('input')).toHaveCount(0);
  });

  // RQ-0011. The board scroller's own native horizontal bar used to slide the whole
  // table pane left while the sticky ID and Name cells stayed put, so the other
  // columns slid under them and then they vanished. Each side now has its own bar.
  test('split view: the table and the Gantt scroll sideways on their own, and ID and Name stay pinned', async ({
    page,
    playwright,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    const { board, api } = await seed(playwright, baseURL as string, 'Harbour Sideways');
    // Twenty more dated items, so the body overflows vertically and the axis is wide.
    const { rev } = await readTlBoard(api, board.id);
    await applyTlOps(
      api,
      board.id,
      Array.from({ length: 20 }, (_, i) => ({
        kind: 'row.create' as const,
        row: {
          id: tlId('r'),
          parentId: board.rows.gBuild,
          level: 2 as const,
          position: 3000 + i * 10,
          name: `Berth ${i + 1}`,
          start: workday(-60 + i * 3),
          end: workday(60 + i * 3),
        },
      })),
      rev,
    );
    await openBoard(page, board);
    const id = board.rows.kickoff;
    await expect(barOf(page, id)).toBeVisible();

    interface Box {
      x: number;
      y: number;
      w: number;
      h: number;
    }
    interface Geo {
      grid: Box;
      num: Box;
      name: Box;
      owner: Box;
      trow: Box;
      grow: Box;
      scrollLeft: number;
      /** The scroller's inner left edge (past its border). */
      edge: number;
      tableProxy: number | null;
      ganttProxy: Box | null;
      ganttProxyLeft: number | null;
    }
    // Whole-expression strings (an IIFE), because the e2e tsconfig has no DOM lib.
    const geo = (): Promise<Geo> =>
      page.evaluate<Geo>(`(() => {
        const q = (s) => document.querySelector(s);
        const box = (el) => {
          const r = el.getBoundingClientRect();
          return { x: r.x, y: r.y, w: r.width, h: r.height };
        };
        const row = q('[role="treegrid"] [data-row-id="${id}"]');
        const cell = (c) => box(row.querySelector('[data-col="' + c + '"]'));
        const tp = q('.tl-hscroll');
        const gp = q('.tl-gantt__hscroll');
        const sc = q('.tl-board__scroller');
        return {
          edge: sc.getBoundingClientRect().x + sc.clientLeft,
          grid: box(q('[role="treegrid"]')),
          num: cell('num'),
          name: cell('name'),
          owner: cell('owner'),
          trow: box(row),
          grow: box(q('.tl-gantt__row[data-row-id="${id}"]')),
          scrollLeft: sc.scrollLeft,
          tableProxy: tp ? tp.scrollLeft : null,
          ganttProxy: gp ? box(gp) : null,
          ganttProxyLeft: gp ? gp.scrollLeft : null,
        };
      })()`);
    /** The data-col of whatever is painted at (x, y), or null. */
    const colAt = (x: number, y: number): Promise<string | null> =>
      page.evaluate<string | null>(`(() => {
        const el = document.elementFromPoint(${x}, ${y});
        const c = el && el.closest('[data-col]');
        return c ? c.getAttribute('data-col') : null;
      })()`);
    const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThanOrEqual(1);

    // The Gantt opens on today, already scrolled; the table stays at the scroller's edge.
    const open = await geo();
    expect(open.scrollLeft).toBeGreaterThan(0);
    near(open.grid.x, open.edge);
    await page.evaluate(`document.querySelector('.tl-board__scroller').scrollLeft = 0`);
    await expect.poll(async () => (await geo()).scrollLeft).toBe(0);
    const before = await geo();
    near(before.grid.x, before.edge);
    expect(before.tableProxy).toBe(0);

    // A: a sideways wheel over the Gantt moves the Gantt and nothing in the table.
    await page.mouse.move(before.grid.x + before.grid.w + 120, before.grow.y + before.grow.h / 2);
    await page.mouse.wheel(600, 0);
    await expect.poll(async () => (await geo()).scrollLeft).toBeGreaterThan(0);
    const a = await geo();
    near(a.grid.x, before.grid.x);
    near(a.num.x, before.num.x);
    near(a.name.x, before.name.x);
    expect(a.name.x + a.name.w).toBeLessThanOrEqual(a.owner.x + 1);
    expect(a.tableProxy).toBe(0);
    // The Gantt's own bar follows the scroller.
    await expect.poll(async () => (await geo()).ganttProxyLeft).toBe(a.scrollLeft);

    // B: a sideways wheel over the table moves only its non-frozen columns.
    await page.mouse.move(a.owner.x + a.owner.w / 2, a.owner.y + a.owner.h / 2);
    await page.mouse.wheel(400, 0);
    await expect.poll(async () => (await geo()).tableProxy ?? 0).toBeGreaterThan(0);
    const b = await geo();
    expect(b.owner.x).toBeLessThan(a.owner.x);
    near(b.num.x, a.num.x);
    near(b.name.x, a.name.x);
    expect(b.scrollLeft).toBe(a.scrollLeft);
    const midY = b.name.y + b.name.h / 2;
    expect(await colAt(b.num.x + b.num.w / 2, midY)).toBe('num');
    expect(await colAt(b.name.x + b.name.w / 2, midY)).toBe('name');
    const past = await colAt(b.name.x + b.name.w + 2, midY);
    expect(past).not.toBeNull();
    expect(['num', 'name']).not.toContain(past);

    // Vertical scroll is still one shared scroll: the rows stay level.
    near(b.trow.y, b.grow.y);
    await page.evaluate(`document.querySelector('.tl-board__scroller').scrollTop = 64`);
    await expect.poll(async () => (await geo()).trow.y).toBeLessThan(b.trow.y);
    const c = await geo();
    near(c.trow.y, c.grow.y);

    // One bar per side: the Gantt's starts at the splitter, none runs under the table.
    expect(c.ganttProxy).not.toBeNull();
    expect((c.ganttProxy as Box).x).toBeGreaterThanOrEqual(c.grid.x + c.grid.w - 1);
  });
});

test.describe('choosing columns (RQ-0007)', () => {
  test('split: Columns in the toolbar, with the pane overflowing, adds Successors and it survives a reload', async ({
    page,
    playwright,
    baseURL,
  }) => {
    const { board, api } = await seed(playwright, baseURL as string, 'Harbour Columns');
    const payload = await readTlBoard(api, board.id);
    const numOf = (key: keyof typeof board.rows): number => {
      const r = payload.rows.find((x) => x.id === board.rows[key]);
      if (!r) throw new Error(`row ${key} is not on the board`);
      return r.num;
    };
    await page.setViewportSize({ width: 1280, height: 800 });
    await openBoard(page, board, '?view=split');
    const grid = page.getByRole('treegrid', { name: `${board.name} rows` });

    // The columns are wider than the split pane: the pinned proxy scrollbar is
    // there, and the header's corner icon sits past the pane's right edge.
    await expect(page.locator('.tl-hscroll')).toBeAttached();
    await expect(grid.getByRole('columnheader', { name: /Successors/ })).toHaveCount(0);

    const button = page
      .getByRole('toolbar', { name: 'Board tools' })
      .getByRole('button', { name: 'Columns' });
    await expect(button).toBeInViewport();
    await button.click();
    const menu = page.getByRole('menu', { name: 'Columns' });
    await expect(menu).toBeVisible();
    await menu.getByRole('menuitemcheckbox', { name: 'Successors' }).click();
    await expect(menu.getByRole('menuitemcheckbox', { name: 'Successors' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(button).toBeFocused();

    // "Build pipeline" is waited on by "Handover pack" (finish-to-start).
    const successors = tableCell(page, board.rows.pipeline, 'successors');
    await expect(successors).toContainText(`#${numOf('handover')} FS`);
    await expect(tableCell(page, board.rows.handover, 'successors')).toBeEmpty();

    await page.reload();
    await expect(grid).toBeVisible();
    await expect(grid.getByRole('columnheader', { name: /Successors/ })).toBeAttached();
    await expect(successors).toContainText(`#${numOf('handover')} FS`);
  });

  // Adding a column used to slide it into its catalogue slot, shifting every column right
  // of it. Only a browser proves the grip drag lands where the pointer lets go.
  test('table: a column switched on joins the right end, a grip drag moves it, and the order survives a reload', async ({
    page,
    playwright,
    baseURL,
  }) => {
    const { board } = await seed(playwright, baseURL as string, 'Harbour Order');
    await page.setViewportSize({ width: 1600, height: 900 });
    await openBoard(page, board, '?view=table');
    // Header labels left to right (e2e/ has no DOM types, so no evaluateAll).
    const headers = () => page.locator('.tl-thead .tl-th__label').allTextContents();
    const before = await headers();
    expect(before.slice(0, 5)).toEqual(['ID', 'Name', 'Owner', 'Status', 'Start']);

    await page
      .getByRole('toolbar', { name: 'Board tools' })
      .getByRole('button', { name: 'Columns' })
      .click();
    const menu = page.getByRole('menu', { name: 'Columns' });
    await menu.getByRole('menuitemcheckbox', { name: 'ADO', exact: true }).click();
    await expect.poll(headers).toEqual([...before, 'ADO']);

    // Drag ADO's grip onto the top half of Start's row: it lands between Status and Start,
    // not at either end (a drag that ran away under a still pointer used to end at the top).
    const row = (label: string) =>
      menu.locator('.tl-menu__row', {
        has: page.getByRole('menuitemcheckbox', { name: label, exact: true }),
      });
    const grip = await row('ADO').locator('.tl-menu__grip').boundingBox();
    const start = await row('Start').boundingBox();
    if (!grip || !start) throw new Error('the Columns menu rows are not laid out');
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(start.x + start.width / 2, start.y + 6, { steps: 12 });
    await page.mouse.up();
    const moved = ['ID', 'Name', 'Owner', 'Status', 'ADO', ...before.slice(4)];
    await expect.poll(headers).toEqual(moved);
    await expect(menu.getByRole('menuitemcheckbox', { name: 'ADO', exact: true })).toHaveAttribute(
      'aria-checked',
      'true',
    );

    await page.keyboard.press('Escape');
    await page.reload();
    await expect(page.getByRole('treegrid', { name: `${board.name} rows` })).toBeVisible();
    await expect.poll(headers).toEqual(moved);
  });
});

// ===========================================================================
// Table: inline editing
// ===========================================================================

test.describe('editing in the table', () => {
  test('name, status, dates and percent save through the cell editors', async ({
    page,
    playwright,
    baseURL,
  }) => {
    const { board, api } = await seed(playwright, baseURL as string, 'Harbour Edit');
    await openBoard(page, board, '?view=table');

    // NAME: double-click opens the editor, Enter commits.
    await tableCell(page, board.rows.handover, 'name').dblclick();
    await page.getByRole('textbox', { name: 'Name' }).fill('Handover pack v2');
    await page.keyboard.press('Enter');
    await expect(tableCell(page, board.rows.handover, 'name')).toHaveText('Handover pack v2');
    await expect
      .poll(async () => (await serverRow(api, board, 'handover')).name)
      .toBe('Handover pack v2');

    // STATUS: one click opens the menu.
    await tableCell(page, board.rows.pipeline, 'status').click();
    await page.getByRole('menuitemradio', { name: 'In progress' }).click();
    await expect(tableCell(page, board.rows.pipeline, 'status')).toContainText('In progress');
    await expect
      .poll(async () => (await serverRow(api, board, 'pipeline')).status)
      .toBe('in-progress');

    // DATE: one click opens the editor with the calendar open (RQ-0010); Esc closes the
    // calendar and leaves the text field. A Saturday is refused, and nothing is written.
    const writes = countOpsWrites(page);
    await tableCell(page, board.rows.audit, 'start').click();
    await expect(page.getByRole('dialog', { name: 'Choose start' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Choose start' })).toBeHidden();
    const start = page.getByRole('textbox', { name: 'Start' });
    await expect(start).toBeFocused();
    await start.fill(uiDate(nextSaturday()));
    await page.keyboard.press('Enter');
    await expect(page.getByRole('alert').filter({ hasText: /Saturdays and Sundays/ })).toHaveText(
      'Saturdays and Sundays cannot be selected.',
    );
    expect(writes(), 'a refused date must not reach the server').toBe(0);
    // A working day is accepted and saved.
    const accepted = workday(2);
    await start.fill(uiDate(accepted));
    await page.keyboard.press('Enter');
    await expect(tableCell(page, board.rows.audit, 'start')).toHaveText(uiDate(accepted));
    await expect.poll(async () => (await serverRow(api, board, 'audit')).start).toBe(accepted);

    // PERCENT: 100 completes the row.
    await tableCell(page, board.rows.audit, 'pct').dblclick();
    await page.getByRole('textbox', { name: '% done' }).fill('100');
    await page.keyboard.press('Enter');
    await expect(tableCell(page, board.rows.audit, 'status')).toContainText('Completed');
    await expect.poll(async () => (await serverRow(api, board, 'audit')).pct).toBe(100);
    await expect.poll(async () => (await serverRow(api, board, 'audit')).status).toBe('done');
  });

  // END NEVER BEFORE START (RQ-0014). A row with Start on a fixed Friday and no
  // End: the End calendar opens on the Start month, greys the days before it and
  // writes nothing for one; the server still refuses a reversed range on its own.
  test('the End calendar opens on the Start month and refuses an earlier day', async ({
    page,
    playwright,
    baseURL,
  }) => {
    const { board, api } = await seed(playwright, baseURL as string, 'Harbour End');
    const before = await readTlBoard(api, board.id);
    await applyTlOps(
      api,
      board.id,
      [
        {
          kind: 'row.update',
          id: board.rows.audit,
          fields: {
            start: { from: workday(1), to: '2027-02-26' },
            end: { from: workday(6), to: null },
          },
        },
      ],
      before.rev,
    );
    await openBoard(page, board, '?view=table');
    // One click on the End cell opens the editor with the calendar open (RQ-0010).
    await tableCell(page, board.rows.audit, 'end').click();
    const cal = page.getByRole('dialog', { name: 'Choose end' });
    await expect(cal.getByRole('grid', { name: 'February 2027' })).toBeVisible();
    await expect(cal.getByRole('button', { name: '26 February 2027', exact: true })).toBeFocused();
    const early = cal.getByRole('button', { name: '25 February 2027, before the start date' });
    await expect(early).toHaveAttribute('aria-disabled', 'true');
    const endWrites = countOpsWrites(page);
    // FORCE because Playwright treats aria-disabled as not enabled; a person's
    // pointer still reaches the button, which is the press under test.
    await early.click({ force: true });
    await expect(
      page.getByRole('alert').filter({ hasText: /cannot be before the start/ }),
    ).toHaveText('The end date cannot be before the start date.');
    expect(endWrites(), 'a day before Start must not reach the server').toBe(0);
    await page.keyboard.press('Escape');

    // The server still refuses a reversed range sent straight to the ops route.
    const { rev } = await readTlBoard(api, board.id);
    const res = await api.post(TIMELINES_API.ops(board.id), {
      headers: { 'Content-Type': 'application/json' },
      data: JSON.stringify({
        opId: `ops-rq0014-${Date.now().toString(36)}`,
        baseRev: rev,
        ops: [
          {
            kind: 'row.update',
            id: board.rows.audit,
            fields: { end: { from: null, to: '2027-02-22' } },
          },
        ],
      }),
    });
    expect(res.status()).toBe(200);
    const result = (await res.json()) as { rejected: { reason: string }[] };
    expect(result.rejected).toHaveLength(1);
    expect(result.rejected[0].reason).toMatch(/end date is before the start date/);
    expect((await serverRow(api, board, 'audit')).end).toBeNull();
  });

  test('the group add row creates items and keeps focus in the row', async ({
    page,
    playwright,
    baseURL,
  }) => {
    const { board, api } = await seed(playwright, baseURL as string, 'Harbour Add');
    await openBoard(page, board, '?view=table');

    const add = page.getByRole('textbox', { name: `New item in ${SEEDED_ROW_NAMES.gDisc}` });
    await add.fill('Review notes');
    await add.press('Enter');
    await expect(
      page.getByRole('treegrid').getByText('Review notes', { exact: true }),
    ).toBeVisible();
    // Enter keeps the caret in the add row, emptied, ready for the next item.
    await expect(add).toBeFocused();
    await expect(add).toHaveValue('');

    await add.fill('Second review');
    await add.press('Enter');
    await expect(
      page.getByRole('treegrid').getByText('Second review', { exact: true }),
    ).toBeVisible();
    await expect
      .poll(async () => (await readTlBoard(api, board.id)).rows.map((r) => r.name))
      .toEqual(expect.arrayContaining(['Review notes', 'Second review']));
  });

  test('Ctrl+Z undoes an edit and Ctrl+Shift+Z redoes it', async ({
    page,
    playwright,
    baseURL,
  }) => {
    const { board } = await seed(playwright, baseURL as string, 'Harbour Undo');
    await openBoard(page, board, '?view=table');
    const name = tableCell(page, board.rows.kickoff, 'name');
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();

    await name.dblclick();
    await page.getByRole('textbox', { name: 'Name' }).fill('Kickoff renamed');
    await page.keyboard.press('Enter');
    await expect(name).toHaveText('Kickoff renamed');
    // The toolbar names the step it would undo (docs/design/2026-12-undo-redo-timelines.md).
    await expect(
      page.getByRole('button', { name: `Undo rename \u201c${SEEDED_ROW_NAMES.kickoff}\u201d` }),
    ).toBeEnabled();

    await page.keyboard.press('Control+z');
    await expect(name).toHaveText(SEEDED_ROW_NAMES.kickoff);
    await expect(
      page.getByRole('button', { name: `Redo rename \u201c${SEEDED_ROW_NAMES.kickoff}\u201d` }),
    ).toBeEnabled();

    await page.keyboard.press('Control+Shift+z');
    await expect(name).toHaveText('Kickoff renamed');
  });

  test('a status filter shows in the URL and survives a reload', async ({
    page,
    playwright,
    baseURL,
  }) => {
    const { board } = await seed(playwright, baseURL as string, 'Harbour Filter');
    await openBoard(page, board, '?view=table');
    await expect(tableRow(page, board.rows.audit)).toBeVisible();

    await page.getByRole('button', { name: 'Filters' }).click();
    await page.getByRole('checkbox', { name: 'Completed' }).check();
    await page.keyboard.press('Escape');

    // Only the completed item (and its group) remain.
    await expect(tableRow(page, board.rows.kickoff)).toBeVisible();
    await expect(tableRow(page, board.rows.audit)).toHaveCount(0);
    // The URL follows the filter after a short debounce.
    await expect(page).toHaveURL(/status=done/);

    await page.reload();
    await expect(page).toHaveURL(/status=done/);
    await expect(tableRow(page, board.rows.kickoff)).toBeVisible();
    await expect(tableRow(page, board.rows.audit)).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Clear filters/ })).toBeVisible();
  });
});

// ===========================================================================
// Gantt
// ===========================================================================

test.describe('the Gantt', () => {
  test('zoom in widens the bars, zoom out narrows them, Today brings the marker back', async ({
    page,
    playwright,
    baseURL,
  }) => {
    const { board } = await seed(playwright, baseURL as string, 'Harbour Zoom');
    await openBoard(page, board);
    const bar = barOf(page, board.rows.audit);
    await expect(bar).toBeVisible();
    const width = async () => (await bar.boundingBox())?.width ?? 0;
    const base = await width();

    await page.getByRole('button', { name: 'Zoom in' }).click();
    await expect.poll(width).toBeGreaterThan(base);
    await page.getByRole('button', { name: 'Zoom out' }).click();
    await page.getByRole('button', { name: 'Zoom out' }).click();
    await expect.poll(width).toBeLessThan(base);

    // Day scale, so the timeline is wider than its pane; scroll it to its start, a month
    // before today, then press Today.
    await page.getByRole('combobox', { name: 'Scale' }).selectOption('day');
    for (let n = 0; n < 3; n += 1) await page.getByRole('button', { name: 'Zoom in' }).click();
    const MARKER = '.tl-gantt__body > .tl-gantt__today';
    // Whole-expression strings (an IIFE), because the e2e tsconfig has no DOM lib.
    const inView = (): Promise<boolean> =>
      page.evaluate<boolean>(`(() => {
        const el = document.querySelector('${MARKER}');
        // The board's own scroller is the window the timeline is seen through.
        const pane = el.closest('.tl-board__scroller') ?? document.body;
        const m = el.getBoundingClientRect();
        const p = pane.getBoundingClientRect();
        return m.right > p.left && m.left < p.right;
      })()`);
    await page.evaluate(`(() => {
      const el = document.querySelector('${MARKER}');
      for (let n = el.parentElement; n; n = n.parentElement) {
        if (n.scrollWidth > n.clientWidth && getComputedStyle(n).overflowX !== 'visible') {
          n.scrollLeft = 0;
        }
      }
    })()`);
    await expect.poll(inView).toBe(false);
    await page.getByRole('button', { name: 'Today' }).click();
    await expect.poll(inView).toBe(true);
  });

  test('a violated dependency says "Not met" in the item drawer', async ({
    page,
    playwright,
    baseURL,
  }) => {
    const { board } = await seed(playwright, baseURL as string, 'Harbour Deps');
    await openBoard(page, board);

    // "Handover pack" starts before its predecessor ends; "Build pipeline" is met.
    await barOf(page, board.rows.handover).focus();
    await page.keyboard.press('Enter');
    const drawer = page.getByRole('dialog', { name: 'Item details' });
    await expect(drawer).toBeVisible();
    const preds = drawer.getByRole('list', { name: 'Waits for' });
    await expect(preds.getByRole('listitem')).toContainText(['Build pipeline']);
    await expect(preds).toContainText('Not met');
    await page.keyboard.press('Escape');

    await barOf(page, board.rows.pipeline).focus();
    await page.keyboard.press('Enter');
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole('list', { name: 'Waits for' })).not.toContainText('Not met');
  });

  test('arrow keys on a focused bar move it one working day and announce it', async ({
    page,
    playwright,
    baseURL,
  }) => {
    const { board, api } = await seed(playwright, baseURL as string, 'Harbour Nudge');
    await openBoard(page, board);
    const bar = barOf(page, board.rows.audit);
    await expect(bar).toBeVisible();
    const said = await watchAnnouncements(page);

    const before = await serverRow(api, board, 'audit');
    await bar.focus();
    await page.keyboard.press('ArrowRight');

    await expect.poll(async () => (await serverRow(api, board, 'audit')).start).toBe(workday(2));
    expect((await serverRow(api, board, 'audit')).end).toBe(workday(7));
    expect(before.start).toBe(workday(1));
    await expect.poll(async () => (await said()).join('|')).toContain(`Moved #${before.num} to`);
    // The bar's own accessible name follows the move.
    await expect(bar).toHaveAttribute('aria-label', new RegExp(`^#${before.num} Data audit\\.`));
  });

  test('Escape during a mouse drag cancels it without writing', async ({
    page,
    playwright,
    baseURL,
  }) => {
    const { board, api } = await seed(playwright, baseURL as string, 'Harbour Drag');
    await openBoard(page, board);
    const bar = barOf(page, board.rows.audit);
    await expect(bar).toBeVisible();
    const said = await watchAnnouncements(page);
    const writes = countOpsWrites(page);
    const before = await serverRow(api, board, 'audit');

    const box = await bar.boundingBox();
    if (!box) throw new Error('the bar has no box');
    const y = box.y + box.height / 2;
    const x = box.x + box.width / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 40, y, { steps: 4 });
    await page.mouse.move(x + 140, y, { steps: 4 });
    await expect.poll(async () => (await said()).join('|')).toContain('Escape cancels');

    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect.poll(async () => (await said()).join('|')).toContain('Move cancelled.');

    // Give a stray save every chance to arrive before asserting it did not.
    await page.waitForTimeout(1500);
    expect(writes(), 'a cancelled drag must not write').toBe(0);
    const after = await serverRow(api, board, 'audit');
    expect({ start: after.start, end: after.end }).toEqual({
      start: before.start,
      end: before.end,
    });
  });
});

// ===========================================================================
// Item drawer
// ===========================================================================

test.describe('colour by (RQ-0006)', () => {
  test('Status gives each status its own bar hue, late keeps its status hue, None is slate', async ({
    page,
    playwright,
    baseURL,
  }) => {
    const { board, api } = await seed(playwright, baseURL as string, 'Harbour Colours');
    // One row per status: the seed has done, in progress and to start; put one on hold.
    const { rev } = await readTlBoard(api, board.id);
    await applyTlOps(
      api,
      board.id,
      [
        {
          kind: 'row.update',
          id: board.rows.handover,
          fields: { status: { from: 'not-started', to: 'on-hold' } },
        },
      ],
      rev,
    );
    await openBoard(page, board);
    const ROWS = {
      done: board.rows.kickoff,
      prog: board.rows.reqs,
      todo: board.rows.audit,
      hold: board.rows.handover,
      // In progress and past its end date: late.
      late: board.rows.notes,
    };
    await expect(barOf(page, ROWS.hold)).toBeVisible();
    // Whole-expression strings, because the e2e tsconfig has no DOM lib. A probe in each
    // row box reads the resolved --tl-bar, which every mark of the row (bar, milestone or
    // the Requirements container's bracket) is drawn in; `bars` reads the painted leaf
    // bar edges, to prove the marks really wear it.
    const hues = (): Promise<Record<string, string>> =>
      page.evaluate<Record<string, string>>(`(() => {
        const ids = ${JSON.stringify(ROWS)};
        const out = {};
        for (const [k, id] of Object.entries(ids)) {
          const box = document.querySelector('.tl-gantt__row[data-row-id="' + id + '"]');
          if (!box) { out[k] = 'missing'; continue; }
          const p = document.createElement('span');
          p.style.color = 'var(--tl-bar)';
          box.appendChild(p);
          out[k] = getComputedStyle(p).color;
          p.remove();
        }
        const probe = document.createElement('span');
        probe.style.color = 'var(--tl-group-8)';
        document.querySelector('.tl-gantt').appendChild(probe);
        out.slate = getComputedStyle(probe).color;
        probe.remove();
        return out;
      })()`);

    const status = await hues();
    expect(new Set([status.done, status.prog, status.todo, status.hold]).size).toBe(4);
    expect(status.late, 'late is a flag and a word, never a hue').toBe(status.prog);
    expect(status.todo).toBe(status.slate);
    await expect(barOf(page, ROWS.done)).toHaveCSS('border-top-color', status.done);
    await expect(barOf(page, ROWS.hold)).toHaveCSS('border-top-color', status.hold);
    await expect(barOf(page, ROWS.late)).toHaveCSS('border-top-color', status.prog);
    await expect(page.locator(`.tl-gantt__row[data-row-id="${ROWS.done}"]`)).toHaveAttribute(
      'data-hue',
      'status-done',
    );
    // The table's status icon takes the same hue; the word stays body ink.
    const icon = tableCell(page, ROWS.done, 'status').locator('.tl-status__icon');
    await expect(icon).toHaveCSS('color', status.done);

    // At the suite's 1280px viewport the toolbar is under 1500, so Colour by is in View.
    const colourBy = async (label: string) => {
      await page.getByRole('button', { name: 'View', exact: true }).click();
      await page.getByRole('menuitemcheckbox', { name: label }).click();
    };
    await colourBy('No colour');
    await expect
      .poll(async () => {
        const h = await hues();
        return [h.done, h.prog, h.todo, h.hold, h.late].every((c) => c === h.slate);
      })
      .toBe(true);
    await expect(tableCell(page, ROWS.done, 'status').locator('[data-hue]')).toHaveCount(0);

    // Group: the seed's Discovery is group 1, Delivery group 3; status no longer matters.
    await colourBy('Colour by group');
    await expect.poll(async () => (await hues()).done).toBe((await hues()).prog);
    const group = await hues();
    expect(group.hold).not.toBe(group.done);

    // The choice is the person's, per board: it survives a reload.
    await page.reload();
    await page.getByRole('button', { name: 'View', exact: true }).click();
    await expect(page.getByRole('menuitemcheckbox', { name: 'Colour by group' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  test('the Legend lists the hues for the selected mode, in the Table layout too', async ({
    page,
    playwright,
    baseURL,
  }) => {
    const { board } = await seed(playwright, baseURL as string, 'Harbour Key');
    await openBoard(page, board, '?view=table');
    const legendButton = page.getByRole('button', { name: 'Legend', exact: true });
    await legendButton.click();
    const legend = page.getByRole('dialog', { name: 'Legend' });
    await expect(legend).toBeVisible();
    await expect(legend.getByText('Colour: status')).toBeVisible();
    await expect(legend.locator('.tl-legend__list--colours .tl-legend__row')).toHaveText([
      'To start',
      'In progress',
      'Completed',
      'On hold',
    ]);
    await page.keyboard.press('Escape');
    await page.getByRole('combobox', { name: 'Colour by' }).selectOption('group');
    await legendButton.click();
    await expect(legend.locator('.tl-legend__list--colours .tl-legend__row')).toHaveText([
      SEEDED_ROW_NAMES.gDisc,
      SEEDED_ROW_NAMES.gBuild,
    ]);
  });
});

test.describe('the item drawer', () => {
  test('Enter on a bar opens it, Escape closes it and focus returns to the bar', async ({
    page,
    playwright,
    baseURL,
  }) => {
    const { board } = await seed(playwright, baseURL as string, 'Harbour Drawer');
    await openBoard(page, board);
    const bar = barOf(page, board.rows.kickoff);
    await bar.focus();
    await page.keyboard.press('Enter');

    const drawer = page.getByRole('dialog', { name: 'Item details' });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole('textbox', { name: 'Name' })).toHaveValue(
      SEEDED_ROW_NAMES.kickoff,
    );
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(bar).toBeFocused();
  });

  test('the ID cell in the table opens it too', async ({ page, playwright, baseURL }) => {
    const { board } = await seed(playwright, baseURL as string, 'Harbour Drawer Table');
    await openBoard(page, board, '?view=table');
    await tableCell(page, board.rows.reqs, 'num').click();

    const drawer = page.getByRole('dialog', { name: 'Item details' });
    await expect(drawer.getByRole('textbox', { name: 'Name' })).toHaveValue(SEEDED_ROW_NAMES.reqs);
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
  });
});

// ===========================================================================
// Export
// ===========================================================================

test.describe('export', () => {
  test('Export CSV from the board menu downloads a .csv with the rows in it', async ({
    page,
    playwright,
    baseURL,
  }) => {
    const { board, api } = await seed(playwright, baseURL as string, 'Harbour Export');
    await openBoard(page, board);

    await page.getByRole('button', { name: 'Board menu' }).click();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('menuitem', { name: 'Export CSV' }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/\.csv$/);
    const path = await download.path();
    const text = readFileSync(path, 'utf8');
    expect(text).toContain(SEEDED_ROW_NAMES.kickoff);
    expect(text).toContain(SEEDED_ROW_NAMES.handover);
    // RQ-0005: the sprint columns close the header; the path is blank with no pattern set.
    const lines = text.replace(/^\uFEFF/, '').split('\r\n');
    expect(lines[0]).toMatch(/;ADO;Sprint;Iteration Path$/);
    const kickoff = lines.find((l) => l.includes(SEEDED_ROW_NAMES.kickoff))!;
    expect(kickoff.split(';').slice(-2)).toEqual([expectedSprint(workday(-12)), '']);

    // The wire contract behind the menu item: a CSV attachment, never rendered inline.
    const res = await api.get(`${TIMELINES_API.board(board.id)}/export?format=csv`);
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('text/csv');
    expect(res.headers()['content-disposition']).toMatch(/^attachment; filename=".*\.csv"$/);
  });

  // RQ-0013. Print media is emulated rather than a print dialog opened: the dialog
  // is the browser's, and what the PDF holds is what the page lays out for print.
  test('Print / Export PDF lays out the selection under a header that names it', async ({
    page,
    playwright,
    baseURL,
  }) => {
    const { board } = await seed(playwright, baseURL as string, 'Harbour Print');
    await openBoard(page, board, '?view=table');
    const head = page.getByTestId('print-header');
    const toolbar = page.getByRole('toolbar', { name: 'Board tools' });
    // By column class: a header cell's accessible name includes its filter button's on screen.
    const header = (col: string): Locator => page.getByRole('treegrid').locator(`.tl-th--${col}`);

    // On screen the header is not there at all.
    await expect(head).toBeHidden();

    // Hide Owner, collapse to level 1.
    await toolbar.getByRole('button', { name: 'Columns', exact: true }).click();
    await page.getByRole('menuitemcheckbox', { name: 'Owner', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(header('owner')).toHaveCount(0);
    await page
      .getByRole('group', { name: 'Show levels' })
      .getByRole('button', { name: 'Show level 1' })
      .click();
    await expect(tableRow(page, board.rows.kickoff)).toHaveCount(0);

    await page.emulateMedia({ media: 'print' });
    await expect(head).toBeVisible();
    await expect(head).toContainText(board.name);
    await expect(head).toContainText(/Exported \d\d\/\d\d\/\d\d \d\d:\d\d/);
    await expect(head).toContainText('Table');
    await expect(head).toContainText('No filters');
    await expect(head).toContainText('ID, Name, Status, Start, End');
    await expect(head).not.toContainText('Owner,');
    await expect(head).toContainText('Level 1 shown');
    await expect(toolbar).toBeHidden();
    await expect(page.getByRole('button', { name: 'Board menu' })).toBeHidden();
    await expect(header('status')).toBeVisible();
    await expect(header('owner')).toHaveCount(0);
    await expect(tableRow(page, board.rows.gDisc)).toBeVisible();

    // A status filter: the header lists it, and the rows are the filtered ones.
    await page.emulateMedia({ media: 'screen' });
    await page.getByRole('button', { name: 'Filters' }).click();
    await page.getByRole('checkbox', { name: 'Completed' }).check();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('checkbox', { name: 'Completed' })).toBeHidden();
    await page.emulateMedia({ media: 'print' });
    await expect(head).toContainText('Status: Completed');
    // Under a filter the row model ignores collapse; the header says so rather than "Level 1".
    await expect(head).toContainText('collapse is off while a filter is on');
    await expect(tableRow(page, board.rows.kickoff)).toBeVisible();
    await expect(tableRow(page, board.rows.audit)).toHaveCount(0);

    // Split prints ID and Name beside the Gantt, and says so.
    await page.emulateMedia({ media: 'screen' });
    // Leaving emulated print re-measures the toolbar (display: none had made it 0 px
    // wide, and it picks its variant by width in code), so a click can land on the
    // variant being replaced. Retry until the URL follows.
    await expect(async () => {
      await page.getByRole('tab', { name: 'Split' }).click();
      await expect(page).toHaveURL(/view=split/, { timeout: 2_000 });
    }).toPass();
    await expect(page.getByRole('group', { name: /timeline$/ })).toBeVisible();
    await page.emulateMedia({ media: 'print' });
    await expect(head).toContainText('ID, Name (beside the Gantt');
    await expect(header('name')).toBeVisible();
    await expect(header('status')).toBeHidden();

    // Back on screen, nothing of it shows.
    await page.emulateMedia({ media: 'screen' });
    await expect(head).toBeHidden();
    await expect(toolbar).toBeVisible();
  });
});

// ===========================================================================
// Two people, one board
// ===========================================================================

/**
 * A (the admin) renames `nameRow`; B (a Timelines writer, second browser context) changes
 * the status of `statusRow`, having not seen A's edit. After each screen's next poll both
 * edits must be on both screens.
 */
async function twoPeopleEdit(
  browser: Browser,
  api: Awaited<ReturnType<typeof timelinesApi>>,
  board: SeededBoard,
  nameKey: string,
  statusKey: string,
): Promise<void> {
  const nameRow = board.rows[nameKey];
  const statusRow = board.rows[statusKey];
  const ctxA = await browser.newContext({ storageState: STORAGE_STATE.admin });
  const ctxB = await browser.newContext({ storageState: PERSONA_STORAGE_STATE.tlWriterViewer });
  try {
    const a = await ctxA.newPage();
    const b = await ctxB.newPage();
    await openBoard(a, board, '?view=table');
    await openBoard(b, board, '?view=table');

    await tableCell(a, nameRow, 'name').dblclick();
    await a.getByRole('textbox', { name: 'Name' }).fill('Renamed by A');
    await a.keyboard.press('Enter');
    await expect.poll(async () => (await serverRow(api, board, nameKey)).name).toBe('Renamed by A');

    await tableCell(b, statusRow, 'status').click();
    await b.getByRole('menuitemradio', { name: 'In progress' }).click();
    await expect
      .poll(async () => (await serverRow(api, board, statusKey)).status)
      .toBe('in-progress');

    // Each screen asks for changes when its window gains focus (the 15 s timer is the other
    // trigger), so wake both rather than wait out the interval. REPEATED, because a wake-up
    // that lands while an earlier poll is still in flight is coalesced into it.
    for (const page of [a, b]) {
      await expect(async () => {
        await page.evaluate("window.dispatchEvent(new Event('focus'))");
        await expect(tableCell(page, nameRow, 'name')).toHaveText('Renamed by A', {
          timeout: 2_000,
        });
        await expect(tableCell(page, statusRow, 'status')).toContainText('In progress', {
          timeout: 2_000,
        });
      }).toPass({ timeout: 30_000 });
    }
  } finally {
    await ctxA.close();
    await ctxB.close();
  }
}

test.describe('sync between two people', () => {
  test('an edit to one row and an edit to another both reach both screens', async ({
    browser,
    playwright,
    baseURL,
  }) => {
    const { board, api } = await seed(playwright, baseURL as string, 'Harbour Sync');
    await twoPeopleEdit(browser, api, board, 'kickoff', 'audit');
  });

  // THE SAME ROW, TWO FIELDS. A renames a row and B, who has not polled yet, changes
  // its status. A's feed entry carries the whole row as it stood before B's edit, so
  // the client must take only the fields the entry names (apply.ts `mergeSkipping`),
  // or B's confirmed status reverts on B's own screen after the next poll.
  test('a name edit and a status edit on the SAME row both reach both screens', async ({
    browser,
    playwright,
    baseURL,
  }) => {
    const { board, api } = await seed(playwright, baseURL as string, 'Harbour Sync Same');
    await twoPeopleEdit(browser, api, board, 'audit', 'audit');
  });
});

// ===========================================================================
// Time machine (RQ-0004)
// ===========================================================================

test.describe('the time machine', () => {
  // A second person's edit opens a new editing session, so the server saves the
  // board as it stood before it: that version is what this test restores. The
  // second person also has the board open, to prove a restore reaches an open
  // tab through the ordinary change feed, with no reload.
  test('restores a version, offers Undo restore, and the board and Activity show it', async ({
    page,
    browser,
    playwright,
    baseURL,
  }) => {
    const { board, api } = await seed(playwright, baseURL as string, 'Harbour Time');
    const writer = await timelinesApi(playwright, baseURL as string, 'tlWriterViewer');
    const kickoff = board.rows.kickoff;
    const ctxB = await browser.newContext({ storageState: PERSONA_STORAGE_STATE.tlWriterViewer });
    try {
      const rev = (await readTlBoard(api, board.id)).rev;
      await applyTlOps(
        writer,
        board.id,
        [
          {
            kind: 'row.update',
            id: kickoff,
            fields: { name: { from: SEEDED_ROW_NAMES.kickoff, to: 'Renamed by B' } },
          },
        ],
        rev,
      );
      const b = await ctxB.newPage();
      await openBoard(b, board, '?view=table');
      await expect(tableCell(b, kickoff, 'name')).toHaveText('Renamed by B');

      await openBoard(page, board);
      await page.getByRole('button', { name: 'Board menu' }).click();
      await page.getByRole('menuitem', { name: 'Time machine' }).click();
      // The panel opens beside the board, which stays on screen.
      const panel = page.getByRole('complementary', { name: 'Time machine' });
      await expect(panel.getByRole('heading', { level: 2, name: 'Time machine' })).toBeVisible();

      // Newest first: the version taken just before B's rename. Picking it draws its
      // dates as ghost bars on the Gantt.
      const versions = panel.getByRole('navigation', { name: 'Versions' }).getByRole('button');
      await versions.first().click();
      await expect(panel.getByText('Restoring this version changes 1 row.')).toBeVisible();
      await expect(page.locator('.tl-gantt__row .tl-baseline').first()).toBeVisible();
      await panel.getByRole('button', { name: 'Show what changes' }).click();
      await expect(panel.getByText(new RegExp(SEEDED_ROW_NAMES.kickoff))).toBeVisible();

      await panel.getByRole('button', { name: /Restore this version/ }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toContainText('including other people');
      await dialog.getByRole('button', { name: 'Restore' }).click();
      await expect
        .poll(async () => (await serverRow(api, board, 'kickoff')).name)
        .toBe(SEEDED_ROW_NAMES.kickoff);

      // B's open board follows through the feed, without a reload.
      await expect(async () => {
        await b.evaluate("window.dispatchEvent(new Event('focus'))");
        await expect(tableCell(b, kickoff, 'name')).toHaveText(SEEDED_ROW_NAMES.kickoff, {
          timeout: 2_000,
        });
      }).toPass({ timeout: 30_000 });

      // Undo restore puts B's rename back. The outcome panel's button, not the
      // toast's: the toast lasts 8 seconds and B's catch-up above can take longer.
      await page
        .getByRole('status', { name: 'Restore result' })
        .getByRole('button', { name: 'Undo restore' })
        .click();
      await expect
        .poll(async () => (await serverRow(api, board, 'kickoff')).name)
        .toBe('Renamed by B');

      // Restore again from the list, then look at the board and at Activity.
      await page.reload();
      await panel
        .getByRole('navigation', { name: 'Versions' })
        .getByRole('button', { name: /edits/ })
        .first()
        .click();
      await expect(panel.getByRole('button', { name: /Restore this version/ })).toBeEnabled();
      await panel.getByRole('button', { name: /Restore this version/ }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Restore' }).click();
      await expect
        .poll(async () => (await serverRow(api, board, 'kickoff')).name)
        .toBe(SEEDED_ROW_NAMES.kickoff);

      await expect(page.getByRole('treegrid', { name: `${board.name} rows` })).toBeVisible();
      await expect(tableCell(page, kickoff, 'name')).toHaveText(SEEDED_ROW_NAMES.kickoff);
      await expect(barOf(page, kickoff)).toBeVisible();

      await page.goto(`${TIMELINES_URL}/${board.id}/activity`);
      await expect(page.getByText(/restored the board to/).first()).toBeVisible();
    } finally {
      await writer.dispose();
      await ctxB.close();
    }
  });
});
