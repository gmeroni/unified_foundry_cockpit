// Unsent Timelines edits survive a reload (src/features/timelines/state/
// persistQueue.ts), in a real browser: real IndexedDB, real Web Locks, a real
// page unload. The unit tests pin the queue's rules over a fake device; only a
// browser can say that a reload actually releases a tab's lock and that the
// next page finds the batches on disk.
//
// OFFLINE IS A ROUTE THAT ABORTS the board-ops POST, so the queue sees exactly
// the network failure it sees with the cable out, and every other request (the
// board, the change feed) still works.
//
// "SENT ONCE" IS COUNTED AT THE ROUTE: a batch is delivered when the route lets
// it through to the server. Aborted attempts never reach it.

import type { BrowserContext, Page, Route } from '@playwright/test';
import { STORAGE_STATE } from './auth';
import {
  applyTlOps,
  expect,
  readTlBoard,
  seedTlBoard,
  test,
  timelinesApi,
  type SeededBoard,
} from './fixtures';
import { TIMELINES_URL } from './routes';

test.use({ storageState: STORAGE_STATE.admin });

const OPS = /\/api\/timelines\/boards\/[^/]+\/ops$/;

let counter = 0;
const uniqueName = (stem: string): string => `${stem} ${Date.now().toString(36)}${(counter += 1)}`;

async function openBoard(page: Page, board: SeededBoard): Promise<void> {
  await page.goto(`${TIMELINES_URL}/${board.id}?view=table`);
  await expect(page.getByRole('treegrid', { name: `${board.name} rows` })).toBeVisible();
}

const nameCell = (page: Page, id: string) =>
  page.getByRole('treegrid').locator(`[data-row-id="${id}"] [data-col="name"]`);

async function rename(page: Page, id: string, name: string): Promise<void> {
  await nameCell(page, id).dblclick();
  await page.getByRole('textbox', { name: 'Name' }).fill(name);
  await page.keyboard.press('Enter');
  await expect(nameCell(page, id)).toHaveText(name);
}

/** The opIds of the batches waiting on disk, without creating the database. */
function diskOpIds(page: Page): Promise<string[]> {
  // A STRING, NOT A CALLBACK: the e2e tsconfig has no DOM lib.
  return page.evaluate<string[]>(`(async () => {
    const dbs = await indexedDB.databases();
    if (!dbs.some((d) => d.name === 'ufrm:timelines-queue')) return [];
    return await new Promise((resolve, reject) => {
      const req = indexedDB.open('ufrm:timelines-queue');
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('batches')) { db.close(); resolve([]); return; }
        const all = db.transaction('batches').objectStore('batches').getAll();
        all.onsuccess = () => {
          db.close();
          resolve(all.result.sort((a, b) => a.at - b.at || a.seq - b.seq).map((r) => r.opId));
        };
        all.onerror = () => reject(all.error);
      };
    });
  })()`);
}
const onDisk = async (page: Page): Promise<number> => (await diskOpIds(page)).length;

/**
 * Routes the board-ops POST for a whole context: aborted while `offline()` says
 * so, else passed through and counted by opId and by the page that sent it.
 */
async function opsGate(context: BrowserContext) {
  const state = { offline: true };
  const delivered: { opId: string; page: Page | null }[] = [];
  await context.route(OPS, async (route: Route) => {
    if (route.request().method() !== 'POST') return route.continue();
    if (state.offline) return route.abort('internetdisconnected');
    const body = route.request().postDataJSON() as { opId: string };
    delivered.push({ opId: body.opId, page: route.request().frame().page() });
    return route.continue();
  });
  const sent = (opIds: readonly string[]) =>
    opIds.map((id) => delivered.filter((d) => d.opId === id).length);
  return { state, delivered, sent };
}

// The queue retries on its own backoff (1 s doubling to 30 s), so a batch
// queued offline may take up to half a minute to go once the route opens.
const RETRY = { timeout: 60_000 };

test.describe('unsent edits across a reload', () => {
  // Each test waits out the queue's own backoff at least once (RETRY).
  test.describe.configure({ timeout: 180_000 });

  test('edits made offline are sent exactly once after the page reloads', async ({
    page,
    context,
    playwright,
    baseURL,
    consoleErrors,
  }) => {
    consoleErrors.allow(/ERR_INTERNET_DISCONNECTED/);
    const api = await timelinesApi(playwright, baseURL as string, 'admin');
    const board = await seedTlBoard(api, uniqueName('Harbour Offline'));
    const gate = await opsGate(context);
    await openBoard(page, board);

    await rename(page, board.rows.audit, 'Data audit, offline');
    await rename(page, board.rows.handover, 'Handover pack, offline');
    await expect.poll(() => onDisk(page)).toBe(2);
    const opIds = await diskOpIds(page);

    // Reload while still offline, then come back online: the new page sends
    // what the old one left, on its own backoff.
    await page.reload();
    await expect(page.getByRole('treegrid', { name: `${board.name} rows` })).toBeVisible();
    await expect(nameCell(page, board.rows.audit)).toHaveText('Data audit, offline');
    gate.state.offline = false;

    await expect
      .poll(async () => {
        const rows = (await readTlBoard(api, board.id)).rows;
        return [board.rows.audit, board.rows.handover].map(
          (id) => rows.find((r) => r.id === id)?.name,
        );
      }, RETRY)
      .toEqual(['Data audit, offline', 'Handover pack, offline']);
    expect(gate.delivered.map((d) => d.opId)).toEqual(opIds);
    await expect.poll(() => onDisk(page)).toBe(0);
    expect(gate.sent(opIds)).toEqual([1, 1]);
  });

  test('an edit to a row deleted meanwhile is dropped, and the rest still saves', async ({
    page,
    context,
    playwright,
    baseURL,
    consoleErrors,
  }) => {
    consoleErrors.allow(/ERR_INTERNET_DISCONNECTED/);
    const api = await timelinesApi(playwright, baseURL as string, 'admin');
    const board = await seedTlBoard(api, uniqueName('Harbour Stale'));
    const gate = await opsGate(context);
    await openBoard(page, board);

    await rename(page, board.rows.handover, 'Handover pack, stale');
    await rename(page, board.rows.audit, 'Data audit, kept');
    await expect.poll(() => onDisk(page)).toBe(2);

    // Someone else deletes the row before this browser comes back.
    const rev = (await readTlBoard(api, board.id)).rev;
    await applyTlOps(api, board.id, [{ kind: 'row.delete', id: board.rows.handover }], rev);

    gate.state.offline = false;
    await page.reload();
    await expect(page.getByRole('treegrid', { name: `${board.name} rows` })).toBeVisible();
    await expect
      .poll(
        async () =>
          (await readTlBoard(api, board.id)).rows.find((r) => r.id === board.rows.audit)?.name,
        RETRY,
      )
      .toBe('Data audit, kept');
    await expect.poll(() => onDisk(page)).toBe(0);
    const live = (await readTlBoard(api, board.id)).rows.map((r) => r.id);
    expect(live).not.toContain(board.rows.handover);
  });

  test('a second tab on the board never sends the first tab\u2019s edits; a later tab takes them once it closes', async ({
    page,
    context,
    playwright,
    baseURL,
    consoleErrors,
  }) => {
    consoleErrors.allow(/ERR_INTERNET_DISCONNECTED/);
    const api = await timelinesApi(playwright, baseURL as string, 'admin');
    const board = await seedTlBoard(api, uniqueName('Harbour Tabs'));
    const gate = await opsGate(context);
    // Both tabs open first: `next dev` may reload an open tab when another one
    // first loads the route, which would make tab one a closed tab for real.
    await openBoard(page, board);
    const two = await context.newPage();
    await openBoard(two, board);
    await page.evaluate('window.__tabOne = true');

    await rename(page, board.rows.audit, 'Data audit, tab one');
    await expect.poll(() => onDisk(page)).toBe(1);
    const opIds = await diskOpIds(page);

    // Tab two reloads while tab one is alive and holding its edit: it must not
    // take it over. Then the network comes back.
    await two.reload();
    await expect(two.getByRole('treegrid', { name: `${board.name} rows` })).toBeVisible();
    expect(await page.evaluate('window.__tabOne === true'), 'tab one must not have reloaded').toBe(
      true,
    );
    gate.state.offline = false;
    // Tab one delivers its own edit on its next retry.
    await expect
      .poll(
        async () =>
          (await readTlBoard(api, board.id)).rows.find((r) => r.id === board.rows.audit)?.name,
        RETRY,
      )
      .toBe('Data audit, tab one');
    expect(gate.delivered.filter((d) => d.page === two)).toEqual([]);
    expect(gate.sent(opIds)).toEqual([1]);

    // Now tab one goes offline with an edit and closes; tab three takes it over.
    gate.state.offline = true;
    await rename(page, board.rows.handover, 'Handover pack, tab one');
    await expect.poll(() => onDisk(page)).toBe(1);
    const left = await diskOpIds(page);
    await page.close();
    gate.state.offline = false;
    const three = await context.newPage();
    await openBoard(three, board);
    await expect
      .poll(
        async () =>
          (await readTlBoard(api, board.id)).rows.find((r) => r.id === board.rows.handover)?.name,
        RETRY,
      )
      .toBe('Handover pack, tab one');
    expect(gate.sent(left)).toEqual([1]);
    expect(gate.delivered.filter((d) => d.opId === left[0]).map((d) => d.page)).toEqual([three]);
    await expect.poll(() => onDisk(three)).toBe(0);
  });
});
