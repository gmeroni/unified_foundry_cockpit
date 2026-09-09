// Two writers, one store: the losing tab must lose LOUDLY.
//
// db/api.test.ts already pins the server half -- `If-Match` compared inside the
// write transaction, 409 with the store's actual revision. This is the half that
// runs in a browser: persistence.ts sees the 409, calls adoptServerState, the
// Zustand store is replaced with the winner's snapshot and PersistenceStatus
// raises a toast. Before that existed, two open tabs silently destroyed each
// other's work, so "the write was refused" is only half the requirement -- the
// other half is that the user is told and the newer data is on screen.
//
// The second writer here is Playwright's own request context rather than a second
// tab, deliberately: a second TAB would announce its commit on the BroadcastChannel
// and the first tab would adopt it before ever attempting a write, so the 409
// would never fire. An API client is the separate-browser case, which is exactly
// what the revision check is the backstop for.

import { expect, gotoRoute, readState, test, waitForStatePut, writeState } from './fixtures';

const PROJECT = 'RC Roles';
const CELL = 'SME — Aug 26';
const MARKER = 'Renamed by the other window';

test('a stale write is refused, and the losing tab adopts the winner', async ({
  page,
  request,
  consoleErrors,
}) => {
  // Chromium logs every failed request, and here the failure IS the pass.
  consoleErrors.allow(/409 \(Conflict\)/);

  await gotoRoute(page, 'demand');
  await page.getByRole('button', { name: `Expand ${PROJECT}` }).click();
  const cell = page.getByRole('textbox', { name: CELL });
  await expect(cell).toHaveValue('1');

  // Someone else commits first. The open tab is now one revision behind and has
  // no way to know: nothing broadcast, and it never lost focus.
  const { data, revision } = await readState(request);
  const renamed = data.projects.find((project) => project.name === 'CEE Portfolio');
  expect(renamed, 'the seed project this test renames').toBeDefined();
  renamed!.name = MARKER;
  expect((await writeState(request, data, revision)).status()).toBe(200);

  const conflict = waitForStatePut(page);
  await cell.fill('2.5');
  await cell.press('Enter');
  expect((await conflict).status()).toBe(409);

  // Told, not swallowed.
  await expect(page.getByRole('status')).toContainText('Another window saved first');
  // The winner's snapshot is on screen: the rename arrived and the refused edit
  // is gone from the cell rather than lingering as a value the store never took.
  await expect(page.getByText(MARKER)).toBeVisible();
  await expect(cell).toHaveValue('1');

  // And the refusal was real: the store moved exactly once, for the winner.
  const after = await readState(request);
  expect(after.revision).toBe(revision + 1);
  expect(after.data.projects.some((project) => project.name === MARKER)).toBe(true);
});
