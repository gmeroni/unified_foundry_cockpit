// What a page grant opens, what it sends, and what it lets a person save.
//
// THE CORNERS THE ROLE SPECS CANNOT REACH. e2e/authz.spec.ts walks the four
// seeded identities, whose grants match what a viewer and an editor held under
// the old roles; e2e/timelines-authz.spec.ts walks Project Planning. This file
// covers the people the page grants made possible (e2e/auth.ts
// `E2E_MODULE_PERSONAS`):
//
//   monitorOnly       Delivery Monitor view, nothing else. Lands on the Monitor,
//                     is refused every Financials page in place, and RECEIVES
//                     the Financials snapshot -- the disclosed cost of Monitor
//                     still booting from it (the admin page says so).
//   tlReaderPending   Project Planning view, nothing else. Never receives the
//                     snapshot; a cockpit address sends them to Project Planning.
//   estimatesEditor   Team view, Project Estimates edit. The server takes their
//                     estimate edit and refuses their Team edit, by diffing the
//                     stored snapshot against the incoming one
//                     (src/state/pageOwnership.ts).
//
// And the admin grid itself, at the width the user works at.
//
// THE STORE IS RESET BEFORE EVERY TEST (`pristineStore` in e2e/fixtures.ts), so
// the accepted write below costs the next test nothing.

import {
  E2E_MODULE_PERSONAS,
  PERSONA_STORAGE_STATE,
  personaSessionRequest,
  STORAGE_STATE,
} from './auth';
import { expect, landmark, readState, test, writeState } from './fixtures';
import { ADMIN_URL, NO_ACCESS_PATH, STATE_URL, TIMELINES_URL } from './routes';

const PLANS_URL = '/plans';
const DEMAND_URL = '/demand';

test.describe('a Delivery Monitor-only person', () => {
  test.use({ storageState: PERSONA_STORAGE_STATE.monitorOnly });

  test('lands on Delivery Monitor from /, and the bar offers nothing else', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(new RegExp(`${PLANS_URL}$`));
    await expect(landmark(page, 'plans')).toBeVisible();
    const bar = page.getByRole('banner');
    await expect(bar.getByRole('link', { name: 'Delivery Monitor', exact: true })).toBeVisible();
    for (const name of [
      'Team',
      'Project Estimates',
      'Roadmap',
      'Contracting',
      'Project Planning',
    ]) {
      await expect(bar.getByRole('link', { name, exact: true })).toHaveCount(0);
    }
  });

  test('is refused a Financials page in place, with a link back to the Monitor', async ({
    page,
  }) => {
    await page.goto(DEMAND_URL);
    await expect(page).toHaveURL(new RegExp(`${DEMAND_URL}$`));
    await expect(
      page.getByRole('heading', { name: "Project Estimates isn't granted to you" }),
    ).toBeVisible();
    await expect(landmark(page, 'demand')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Delivery Monitor' }).last()).toHaveAttribute(
      'href',
      PLANS_URL,
    );
  });

  test('is sent on from /no-access to the Monitor, not told to wait', async ({ page }) => {
    // app/no-access/page.tsx used to ask the role column, and this person's
    // role is `pending`: it showed them "awaiting approval" for a page they hold.
    await page.goto(NO_ACCESS_PATH);
    await expect(page).toHaveURL(new RegExp(`${PLANS_URL}$`));
    await expect(landmark(page, 'plans')).toBeVisible();
  });

  test('receives the snapshot (the disclosed cost) and may not write it', async ({
    playwright,
    baseURL,
  }) => {
    const api = await personaSessionRequest(playwright, baseURL as string, 'monitorOnly');
    const read = await api.get(STATE_URL);
    expect(read.status(), 'Delivery Monitor still boots from the snapshot').toBe(200);
    const res = await api.put(STATE_URL, {
      headers: { 'Content-Type': 'application/json' },
      data: await read.text(),
    });
    expect(res.status(), 'no snapshot page at edit').toBe(403);
    await api.dispose();
  });
});

test.describe('a Project Planning-only person', () => {
  test.use({ storageState: PERSONA_STORAGE_STATE.tlReaderPending });

  test('never receives the snapshot', async ({ playwright, baseURL }) => {
    const api = await personaSessionRequest(playwright, baseURL as string, 'tlReaderPending');
    const res = await api.get(STATE_URL);
    expect(res.status()).toBe(403);
    expect(await res.text()).not.toContain('projects');
    await api.dispose();
  });

  test('is sent from a cockpit address to Project Planning', async ({ page }) => {
    await page.goto(PLANS_URL);
    await expect(page).toHaveURL(new RegExp(`${TIMELINES_URL}$`));
    await expect(page.getByRole('table', { name: 'Boards' })).toBeVisible();
  });

  test('is sent from /no-access straight to Project Planning', async ({ page }) => {
    // One hop, to the page the layouts would pick, so /no-access and the
    // layouts can never hand a browser back and forth.
    await page.goto(NO_ACCESS_PATH);
    await expect(page).toHaveURL(new RegExp(`${TIMELINES_URL}$`));
    await expect(page.getByRole('table', { name: 'Boards' })).toBeVisible();
  });
});

test.describe('saving with edit on one page and view on another', () => {
  test('the server takes the estimate edit and refuses the Team edit', async ({
    playwright,
    baseURL,
  }) => {
    const api = await personaSessionRequest(playwright, baseURL as string, 'estimatesEditor');
    try {
      // Project Estimates: edit. A project rename is theirs to make.
      const first = await readState(api);
      const renamed = structuredClone(first.data);
      renamed.projects[0]!.name = `${renamed.projects[0]!.name} (renamed)`;
      const accepted = await writeState(api, renamed, first.revision);
      expect(accepted.status(), 'an estimate edit by an estimates editor').toBe(200);

      // Team: view. Renaming a person is not, and nothing of it may land.
      const second = await readState(api);
      const before = second.data.resources[0]!.name;
      const touched = structuredClone(second.data);
      touched.resources[0]!.name = `${before} (renamed)`;
      const refused = await writeState(api, touched, second.revision);
      expect(refused.status(), 'a Team edit by someone with Team view').toBe(403);
      const body = (await refused.json()) as { error: string; scope?: boolean };
      expect(body.scope, 'marked as a scope refusal, so the client discards it').toBe(true);
      expect(body.error).toContain('Team');

      const after = await readState(api);
      expect(after.revision, 'the refused write did not move the revision').toBe(second.revision);
      expect(after.data.resources[0]!.name).toBe(before);
    } finally {
      await api.dispose();
    }
  });
});

test.describe('the admin grid', () => {
  test.use({ storageState: STORAGE_STATE.admin, viewport: { width: 1280, height: 800 } });

  test('fits a 1280 laptop, names every page, and says what a grant sends', async ({ page }) => {
    await page.goto(ADMIN_URL);
    const grid = page.getByRole('table');
    await expect(grid).toBeVisible();

    for (const name of [
      'Financials',
      'Planning',
      'Team',
      'Project Estimates',
      'Roadmap',
      'Contracting',
      'Delivery Monitor',
      'Project Planning',
    ]) {
      await expect(grid.getByRole('columnheader', { name, exact: true })).toBeVisible();
    }
    await expect(grid.getByRole('columnheader', { name: 'Settings', exact: true })).toHaveCount(2);

    // NO HORIZONTAL SCROLLER at the width the panel is used at: a clipped
    // actions column is the failure the old six-column table had. Read through
    // the DOM-free bounding boxes, as e2e/roadmap.spec.ts does: the table's
    // right edge must sit inside its scrolling card.
    const card = await page.locator('.state-admin__scroll').boundingBox();
    const table = await grid.boundingBox();
    expect(card).not.toBeNull();
    expect(table).not.toBeNull();
    expect(table!.x + table!.width, 'the grid overflows its card at 1280').toBeLessThanOrEqual(
      card!.x + card!.width + 0.5,
    );

    await expect(
      page.getByText('View on any Financials page sends every Financials figure to that browser'),
    ).toBeVisible();
    await expect(page.getByText('Delivery Monitor reads the same figures')).toBeVisible();

    // Each persona's row shows its own grants, read back from the table.
    const sub = E2E_MODULE_PERSONAS.monitorOnly.sub;
    await expect(
      page.getByRole('combobox', { name: `Delivery Monitor access for ${sub}` }),
    ).toHaveValue('view');
    await expect(page.getByRole('combobox', { name: `Team access for ${sub}` })).toHaveValue(
      'none',
    );
  });
});
