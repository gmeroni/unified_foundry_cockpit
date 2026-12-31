// What-if scenarios, end to end (docs/design/2026-12-scenarios.md).
//
// THE CLAIM THIS FILE EXISTS FOR: editing a scenario never writes the live plan.
// The first test types into the real Quotations editor inside a scenario and
// fails on ANY request to /api/state that is not a read; then it reads the
// stored snapshot back and finds it untouched. src/state/scenarioMode.test.ts
// proves the same at the unit level; this proves it in the browser, through the
// framework's navigation and the real autosave.
//
// Then: Apply with a conflict lands through the live save and one undo takes it
// back; a Quotations viewer can look but not change; and an estimates editor
// without Team edit is refused an apply that touches Team, before anything is
// sent.
//
// Scenarios live outside the snapshot, so `pristineStore` does not reset them:
// every test creates its own, through the API, as the editor.

import type { APIRequestContext, Page, Request } from '@playwright/test';
import type { AppState, Estimate } from '../src/domain/types';
import { PERSONA_STORAGE_STATE, STORAGE_STATE } from './auth';
import { expect, readState, test, waitForStatePut, writeState } from './fixtures';

const PROJECT = 'Atlas Consolidation';
const CELL = 'Junior Engineer — Aug 26';
const SHOTS = 'C:/tmp/scenarios';

interface Created {
  id: string;
  rev: number;
}

async function createScenario(request: APIRequestContext, name: string): Promise<Created> {
  const res = await request.post('/api/scenarios', { data: { name, description: 'e2e' } });
  expect(res.status()).toBe(201);
  return ((await res.json()) as { scenario: Created }).scenario;
}

async function readScenario(request: APIRequestContext, id: string) {
  const res = await request.get(`/api/scenarios/${id}`);
  expect(res.status()).toBe(200);
  return (
    (await res.json()) as {
      scenario: { plan: AppState; rev: number; appliedRevision: number | null };
    }
  ).scenario;
}

async function savePlan(request: APIRequestContext, id: string, rev: number, plan: AppState) {
  const res = await request.put(`/api/scenarios/${id}/plan`, {
    headers: { 'If-Match': String(rev), 'Content-Type': 'application/json' },
    data: JSON.stringify(plan),
  });
  expect(res.status()).toBe(200);
}

/** The Atlas Junior Engineer cell for Aug 26: the cell estimate-edit.spec.ts types into. */
function atlasCell(data: AppState): Estimate {
  const project = data.projects.find((p) => p.name === PROJECT)!;
  const row = data.estimateRows.find(
    (r) => r.projectId === project.id && r.roleLabel === 'Junior Engineer',
  )!;
  return data.estimates.find((e) => e.rowId === row.id && e.monthKey === '2026-08')!;
}

function setCell(data: AppState, cell: Estimate, fte: number): AppState {
  const next = structuredClone(data);
  next.estimates = next.estimates.map((e) =>
    e.rowId === cell.rowId && e.monthKey === cell.monthKey ? { ...e, fte } : e,
  );
  return next;
}

/** Every request to the live save path. A scenario page must make none. */
function watchLiveWrites(page: Page): Request[] {
  const writes: Request[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/state') && r.method() !== 'GET') writes.push(r);
  });
  return writes;
}

test('editing a scenario saves to the scenario and never to the live plan', async ({
  page,
  request,
}) => {
  const before = await readState(request);
  const name = `Lift Atlas ${Date.now()}`;
  const { id } = await createScenario(request, name);
  const liveWrites = watchLiveWrites(page);

  await page.goto(`/scenarios/${id}/edit`);
  await expect(
    page.getByText(`Editing scenario ${name}: the live plan is not affected`),
  ).toBeVisible();

  await page.getByRole('button', { name: `Details for ${PROJECT}`, expanded: false }).click();
  const cell = page.getByRole('textbox', { name: CELL });
  await expect(cell).toHaveValue('1');
  const saved = page.waitForResponse(
    (r) => r.url().endsWith(`/api/scenarios/${id}/plan`) && r.request().method() === 'PUT',
  );
  await cell.fill('3');
  await cell.press('Enter');
  expect((await saved).status()).toBe(200);
  await expect(page.getByText('All changes saved to the scenario')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/editor-quotations.png` });

  // Team, inside the scenario: the banner stays, and the URL is the scenario's.
  await page
    .getByRole('navigation', { name: 'Scenario pages' })
    .getByRole('link', { name: 'Team' })
    .click();
  await expect(page).toHaveURL(new RegExp(`/scenarios/${id}/edit/team`));
  await expect(
    page.getByText(`Editing scenario ${name}: the live plan is not affected`),
  ).toBeVisible();

  expect(liveWrites.map((r) => `${r.method()} ${r.url()}`)).toEqual([]);
  const after = await readState(request);
  expect(after.revision).toBe(before.revision);
  expect(atlasCell(after.data).fte).toBe(1);
  expect(atlasCell((await readScenario(request, id)).plan).fte).toBe(3);

  // Leaving is a hard navigation into the live cockpit, where the compare page
  // says what the scenario is worth.
  await page.getByRole('link', { name: 'Compare with the live plan' }).click();
  await expect(page).toHaveURL(new RegExp(`/scenarios/${id}$`));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    new RegExp(`^${name} adds €[\\d,]+ to the priced portfolio$`),
  );
  const projects = page.getByRole('table', { name: /Projects that differ/ });
  await expect(projects.getByRole('row', { name: new RegExp(PROJECT) })).toContainText('Changed');
  await page.screenshot({ path: `${SHOTS}/compare.png`, fullPage: true });
  expect(liveWrites).toEqual([]);
});

test('apply with a conflict lands through the live save, and one undo takes it back', async ({
  page,
  request,
}) => {
  const name = `Conflicted ${Date.now()}`;
  const { id } = await createScenario(request, name);
  const live = await readState(request);
  const atlas = atlasCell(live.data);
  const other = live.data.estimates.find((e) => e.rowId !== atlas.rowId && e.fte > 0)!;

  // The scenario moves both cells; the live plan then moves the Atlas one too.
  let scenario = setCell(live.data, atlas, 3);
  scenario = setCell(scenario, other, other.fte + 2);
  await savePlan(request, id, 1, scenario);
  expect((await writeState(request, setCell(live.data, atlas, 1.5), live.revision)).status()).toBe(
    200,
  );

  await page.goto(`/scenarios/${id}`);
  await page.getByRole('button', { name: 'Apply to the live plan…' }).click();
  const dialog = page.getByRole('dialog', { name: `Apply ${name} to the live plan` });
  await expect(dialog).toContainText('1 change apply cleanly');
  await expect(dialog).toContainText('1 collide with edits made to the live plan');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await expect(dialog.getByRole('button', { name: 'Apply 1 change' })).toBeVisible();
  await dialog.getByRole('checkbox', { name: /Use scenario/ }).check();
  await page.screenshot({ path: `${SHOTS}/apply-dialog.png` });

  const put = waitForStatePut(page);
  const recorded = page.waitForResponse(
    (r) => r.url().endsWith(`/api/scenarios/${id}/applied`) && r.request().method() === 'POST',
  );
  await dialog.getByRole('button', { name: 'Apply 2 changes' }).click();
  expect((await put).status()).toBe(200);
  expect((await recorded).status()).toBe(200);
  await expect(dialog).toBeHidden();

  const applied = await readState(request);
  expect(atlasCell(applied.data).fte).toBe(3);
  expect(
    applied.data.estimates.find((e) => e.rowId === other.rowId && e.monthKey === other.monthKey)!
      .fte,
  ).toBe(other.fte + 2);
  expect((await readScenario(request, id)).appliedRevision).toBe(applied.revision);

  // One step back, through the same save.
  const undoPut = waitForStatePut(page);
  await page
    .getByRole('group', { name: 'Edit history' })
    .getByRole('button', { name: `Undo: Apply scenario · ${name}` })
    .click();
  expect((await undoPut).status()).toBe(200);
  const undone = await readState(request);
  expect(atlasCell(undone.data).fte).toBe(1.5);
  expect(
    undone.data.estimates.find((e) => e.rowId === other.rowId && e.monthKey === other.monthKey)!
      .fte,
  ).toBe(other.fte);
});

test.describe('a Quotations viewer', () => {
  test.use({ storageState: STORAGE_STATE.viewer });

  test('sees scenarios and opens one read-only, and the API refuses their save', async ({
    page,
    request,
    playwright,
    baseURL,
  }) => {
    const name = `Viewed ${Date.now()}`;
    const { id } = await createScenario(request, name);

    await page.goto('/scenarios');
    await expect(page.getByRole('link', { name })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy the live plan' })).toHaveCount(0);

    await page.goto(`/scenarios/${id}`);
    await expect(page.getByRole('button', { name: 'Apply to the live plan…' })).toHaveCount(0);
    await page.getByRole('link', { name: 'Open read-only' }).click();
    await expect(
      page.getByText(`Viewing scenario ${name}: the live plan is not affected`),
    ).toBeVisible();

    const viewer = await playwright.request.newContext({
      baseURL,
      storageState: STORAGE_STATE.viewer,
    });
    const plan = (await readScenario(request, id)).plan;
    const res = await viewer.put(`/api/scenarios/${id}/plan`, {
      headers: { 'If-Match': '1', 'Content-Type': 'application/json' },
      data: JSON.stringify(plan),
    });
    expect(res.status()).toBe(403);
    await viewer.dispose();
  });
});

test.describe('an estimates editor without Team edit', () => {
  test.use({ storageState: PERSONA_STORAGE_STATE.estimatesEditor });

  test('is refused an apply that touches Team, before anything is sent', async ({
    page,
    request,
  }) => {
    const name = `Team change ${Date.now()}`;
    const { id } = await createScenario(request, name);
    const live = await readState(request);
    const plan = structuredClone(live.data);
    plan.allocations[0] = { ...plan.allocations[0]!, fte: plan.allocations[0]!.fte + 0.5 };
    await savePlan(request, id, 1, plan);
    const liveWrites = watchLiveWrites(page);

    await page.goto(`/scenarios/${id}`);
    await page.getByRole('button', { name: 'Apply to the live plan…' }).click();
    const dialog = page.getByRole('dialog', { name: `Apply ${name} to the live plan` });
    await expect(dialog.getByText('You can view but not edit Team')).toBeVisible();
    const apply = dialog.getByRole('button', { name: 'Apply 1 change' });
    await expect(apply).toHaveAttribute('aria-disabled', 'true');
    await apply.click({ force: true });
    await expect(dialog).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/apply-refused.png` });
    expect(liveWrites).toEqual([]);
    expect((await readState(request)).revision).toBe(live.revision);
  });
});
