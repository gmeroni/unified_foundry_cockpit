// Undo in the Financials workspace, all the way to the database and back.
//
// The claim under test is that undo is an ordinary edit as far as saving is
// concerned: it goes through autosave like the edit it reverses, so after a
// reload (and in the server's own snapshot) the undone value is the one stored.
// src/state/history.test.ts proves the state is restored exactly; this proves
// the restored state is the one that lands.
//
// Same card and cell as estimate-edit.spec.ts, which explains the name.

import { expect, gotoRoute, readState, test, waitForStatePut } from './fixtures';

const PROJECT = 'Atlas Consolidation';
const CELL = 'Junior Engineer — Aug 26';
const STEP = `Edit estimate · ${PROJECT} · Aug 26`;

test('an undone estimate edit is what the database holds after a reload', async ({
  page,
  request,
}) => {
  await gotoRoute(page, 'demand');
  const history = page.getByRole('group', { name: 'Edit history' });
  await expect(history.getByRole('button', { name: /^Undo/ })).toHaveAttribute(
    'aria-disabled',
    'true',
  );

  await page.getByRole('button', { name: `Details for ${PROJECT}`, expanded: false }).click();
  const cell = page.getByRole('textbox', { name: CELL });
  await expect(cell).toHaveValue('1');

  let saved = waitForStatePut(page);
  await cell.fill('2.5');
  await cell.press('Enter');
  expect((await saved).status()).toBe(200);

  // The button names the step it will undo.
  const undoButton = history.getByRole('button', { name: `Undo: ${STEP}` });
  await expect(undoButton).toHaveAttribute('aria-disabled', 'false');

  // (Ctrl+Z inside the field stays the field's own text undo: historyKeys.ts,
  // pinned by UndoRedo.test.tsx. Not driven here, because the field then commits
  // its reverted text on blur, which is a new edit of its own.)

  saved = waitForStatePut(page);
  await undoButton.click();
  await expect(cell).toHaveValue('1');
  await expect(page.getByText(`Undone: ${STEP}.`)).toBeVisible();
  await expect(history.getByRole('button', { name: `Redo: ${STEP}` })).toHaveAttribute(
    'aria-disabled',
    'false',
  );
  expect((await saved).status()).toBe(200);

  // Redo and undo again from the keyboard, focus outside any field.
  saved = waitForStatePut(page);
  await page.getByRole('heading', { level: 1 }).click();
  await page.keyboard.press('Control+Shift+Z');
  await expect(cell).toHaveValue('2.5');
  await page.keyboard.press('Control+z');
  await expect(cell).toHaveValue('1');
  expect((await saved).status()).toBe(200);

  const stored = await readState(request);
  const atlas = stored.data.projects.find((p) => p.name === PROJECT)!;
  const rows = new Set(
    stored.data.estimateRows.filter((r) => r.projectId === atlas.id).map((r) => r.id),
  );
  const junior = stored.data.estimateRows.find(
    (r) => rows.has(r.id) && r.roleLabel === 'Junior Engineer',
  )!;
  expect(
    stored.data.estimates.find((e) => e.rowId === junior.id && e.monthKey === '2026-08')?.fte,
  ).toBe(1);

  await page.reload();
  await page.getByRole('button', { name: `Details for ${PROJECT}`, expanded: false }).click();
  await expect(page.getByRole('textbox', { name: CELL })).toHaveValue('1');
  // History is per tab and in memory: a reload starts it empty.
  await expect(
    page.getByRole('group', { name: 'Edit history' }).getByRole('button', { name: /^Undo/ }),
  ).toHaveAttribute('aria-disabled', 'true');
});
