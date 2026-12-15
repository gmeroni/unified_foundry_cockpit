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

const PROJECT = 'Atlas Consolidation';
const CELL = 'Junior Engineer — Aug 26';
const MARKER = 'Renamed by the other window';

test('a stale write is refused, and the losing tab adopts the winner', async ({
  page,
  request,
  consoleErrors,
}) => {
  // Chromium logs every failed request, and here the failure IS the pass.
  consoleErrors.allow(/409 \(Conflict\)/);

  await gotoRoute(page, 'demand');
  await page.getByRole('button', { name: `Details for ${PROJECT}`, expanded: false }).click();
  const cell = page.getByRole('textbox', { name: CELL });
  await expect(cell).toHaveValue('1');

  // Someone else commits first. The open tab is now one revision behind and has
  // no way to know: nothing broadcast, and it never lost focus.
  const { data, revision } = await readState(request);
  const renamed = data.projects.find((project) => project.name === 'Girder Refresh');
  expect(renamed, 'the seed project this test renames').toBeDefined();
  renamed!.name = MARKER;
  expect((await writeState(request, data, revision)).status()).toBe(200);

  const conflict = waitForStatePut(page);
  await cell.fill('2.5');
  await cell.press('Enter');
  expect((await conflict).status()).toBe(409);

  // Told, not swallowed.
  //
  // FILTERED, BECAUSE `status` IS NO LONGER UNIQUE. This read `getByRole('status')`
  // until phase-5 merged: src/components/Announcer.tsx added a second polite live
  // region for filter and quarter changes, deliberately matching Toast.tsx's role
  // so a screen reader treats them alike. Two matches, and strict mode refuses an
  // ambiguous locator -- a regression neither branch could produce alone, since
  // the one that added the region never ran this spec and the one that owned this
  // spec never saw the region.
  //
  // Filtering rather than reaching for `.ui-toast__region`: e2e selects by role
  // and accessible name, never by CSS class, because the stylesheet gets
  // reorganised and a class is not a contract. What this asserts is the thing
  // that matters anyway -- a live region told the user -- and the Announcer never
  // emits this string.
  await expect(
    page.getByRole('status').filter({ hasText: 'Another window saved first' }),
  ).toBeVisible();
  // The winner's snapshot is on screen: the rename arrived and the refused edit
  // is gone from the cell rather than lingering as a value the store never took.
  //
  // `exact`, BECAUSE A SECOND MATCH ARRIVED THE SAME WAY THE `status` ONE DID.
  // The rebuilt collapsed-card summary prints project NAMES in its generated
  // prose ("2 projects · Fathom Analytics and Renamed by the other window"), so
  // a bare substring match resolves to both that line and the card's own name
  // cell, and strict mode refuses the pair. BOTH matches prove the rename
  // arrived, so this was an ambiguous locator and never a failed assertion --
  // the same shape as the live-region clash above, arriving from a different
  // branch. Found by the first serial gate run, 2026-10-02; no agent that
  // reported this file green had run it against the rebuilt card.
  //
  // `exact: true` AND NOT THE NAME CELL'S CLASS: the note above commits this
  // file to role and accessible name over CSS, and an exact text match is the
  // narrowest thing that keeps that promise. The prose line can never equal
  // the marker exactly -- it always carries its own count and conjunction.
  await expect(page.getByText(MARKER, { exact: true })).toBeVisible();
  await expect(cell).toHaveValue('1');

  // And the refusal was real: the store moved exactly once, for the winner.
  const after = await readState(request);
  expect(after.revision).toBe(revision + 1);
  expect(after.data.projects.some((project) => project.name === MARKER)).toBe(true);
});
