// What a page grant opens, what it sends, and what it lets a person save.
//
// THE CORNERS THE ROLE SPECS CANNOT REACH. e2e/authz.spec.ts walks the four
// seeded identities, whose grants match what a viewer and an editor held under
// the old roles; e2e/timelines-authz.spec.ts walks Project Planning. This file
// covers the people the page grants made possible (e2e/auth.ts
// `E2E_MODULE_PERSONAS`):
//
//   monitorOnly       Delivery Monitor view, nothing else. Lands on the Monitor,
//                     is sent there from every Financials address, and never
//                     receives the Financials snapshot: the Monitor reads its own
//                     feed, GET /api/monitor, which has no money in it (A3).
//   tlReaderPending   Project Planning view, nothing else. Never receives the
//                     snapshot or a work email; a cockpit address sends them to
//                     Project Planning.
//   tlWriterViewer    Project Planning and Planning settings edit: the person
//                     who may read and change work emails (migration 0013).
//   estimatesEditor   Team view, Quotations edit. The server takes their
//                     estimate edit and refuses their Team edit, by diffing the
//                     stored snapshot against the incoming one
//                     (src/state/pageOwnership.ts). Their roster export
//                     (RQ-0012) has the Email column blank: addresses need
//                     Planning settings Edit.
//
// And the admin grid itself, at the width the user works at.
//
// THE STORE IS RESET BEFORE EVERY TEST (`pristineStore` in e2e/fixtures.ts), so
// the accepted write below costs the next test nothing. EXCEPT the Monitor's
// settings: a snapshot PUT no longer writes them (db/snapshot.ts MONITOR_TABLES),
// so the one test that changes one puts it back itself.

import { readFile } from 'node:fs/promises';
import {
  E2E_MODULE_PERSONAS,
  PERSONA_STORAGE_STATE,
  personaSessionRequest,
  sessionRequest,
  STORAGE_STATE,
} from './auth';
import { expect, gotoRoute, landmark, readState, test, writeState } from './fixtures';
import { ADMIN_URL, NO_ACCESS_PATH, PLANS_SETTINGS_URL, STATE_URL, TIMELINES_URL } from './routes';

const PLANS_URL = '/plans';
const MONITOR_API = '/api/monitor';
const DEMAND_URL = '/demand';
const EMAILS_API = '/api/timelines/people/emails';
const ROSTER_EXPORT_API = '/api/team/roster/export';

test.describe('a Delivery Monitor-only person', () => {
  test.use({ storageState: PERSONA_STORAGE_STATE.monitorOnly });

  test('lands on Delivery Monitor from /, and the bar offers nothing else', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(new RegExp(`${PLANS_URL}$`));
    await expect(landmark(page, 'plans')).toBeVisible();
    const bar = page.getByRole('banner');
    await expect(bar.getByRole('link', { name: 'Delivery Monitor', exact: true })).toBeVisible();
    for (const name of ['Team', 'Quotations', 'Roadmap', 'Contracting', 'Project Planning']) {
      await expect(bar.getByRole('link', { name, exact: true })).toHaveCount(0);
    }
  });

  test('is sent from a Financials address to the Monitor: no Financials page opens', async ({
    page,
  }) => {
    // Until A3 the Monitor booted from the snapshot, so the cockpit layout let
    // this person in and the page refused them in place. Now they read no
    // snapshot, and the layout sends them where they can go, as it does a
    // Planning-only person.
    await page.goto(DEMAND_URL);
    await expect(page).toHaveURL(new RegExp(`${PLANS_URL}$`));
    await expect(landmark(page, 'plans')).toBeVisible();
    await expect(landmark(page, 'demand')).toHaveCount(0);
  });

  test('is sent on from /no-access to the Monitor, not told to wait', async ({ page }) => {
    // app/no-access/page.tsx used to ask the role column, and this person's
    // role is `pending`: it showed them "awaiting approval" for a page they hold.
    await page.goto(NO_ACCESS_PATH);
    await expect(page).toHaveURL(new RegExp(`${PLANS_URL}$`));
    await expect(landmark(page, 'plans')).toBeVisible();
  });

  test('never receives the snapshot, and reads a feed with no money in it', async ({
    playwright,
    baseURL,
  }) => {
    const api = await personaSessionRequest(playwright, baseURL as string, 'monitorOnly');
    try {
      const state = await api.get(STATE_URL);
      expect(state.status(), 'Delivery Monitor no longer reads the snapshot').toBe(403);
      expect(await state.text()).not.toContain('projects');

      const feed = await api.get(MONITOR_API);
      expect(feed.status()).toBe(200);
      const body = (await feed.json()) as { projects: Record<string, unknown>[] };
      expect(body.projects.length).toBeGreaterThan(0);
      expect(Object.keys(body.projects[0]!).sort()).toEqual([
        'archived',
        'descoped',
        'estimateMonths',
        'id',
        'name',
        'quotedMD',
        'woByQuarter',
      ]);
      expect(Object.keys(body).sort()).not.toContain('resources');
      expect(Object.keys(body).sort()).not.toContain('rateConfig');

      const write = await api.post(MONITOR_API, { data: { op: 'config.set', mdPerSp: 2 } });
      expect(write.status(), 'view, not edit').toBe(403);
    } finally {
      await api.dispose();
    }
  });
});

test.describe('a Delivery Monitor editor', () => {
  test.use({ storageState: STORAGE_STATE.editor });

  test('saves the story-point factor as one Monitor change, and it outlives a reload', async ({
    page,
    playwright,
    baseURL,
  }) => {
    const api = await sessionRequest(playwright, baseURL as string, 'editor');
    const read = (await (await api.get(MONITOR_API)).json()) as {
      deliveryConfig: { mdPerSp: number };
    };
    const before = read.deliveryConfig.mdPerSp;
    const next = before === 0.75 ? 0.8 : 0.75;
    try {
      await page.goto(PLANS_SETTINGS_URL);
      const input = page.getByLabel('1 story point =');
      await expect(input).toHaveValue(String(before));
      await input.fill(String(next));
      const saved = page.waitForResponse(
        (r) => r.url().endsWith(MONITOR_API) && r.request().method() === 'POST',
      );
      await input.blur();
      const res = await saved;
      expect(res.status()).toBe(200);
      expect(res.request().postDataJSON()).toEqual({ op: 'config.set', mdPerSp: next });

      await page.reload();
      await expect(page.getByLabel('1 story point =')).toHaveValue(String(next));
    } finally {
      // pristineStore does not reset Monitor settings (see the header).
      await api.post(MONITOR_API, { data: { op: 'config.set', mdPerSp: before } });
      await api.dispose();
    }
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

  test('never receives a work email: the endpoint refuses, the workspace carries none', async ({
    playwright,
    baseURL,
  }) => {
    const api = await personaSessionRequest(playwright, baseURL as string, 'tlReaderPending');
    expect((await api.get(EMAILS_API)).status()).toBe(403);
    const ws = await api.get('/api/timelines/workspace');
    expect(ws.status()).toBe(200);
    expect(await ws.text()).not.toContain('@');
    await api.dispose();
  });

  test('is refused Delivery Monitor in place: it is a surface of its own since A3', async ({
    page,
  }) => {
    await page.goto(PLANS_URL);
    await expect(page).toHaveURL(new RegExp(`${PLANS_URL}$`));
    await expect(
      page.getByRole('heading', { name: "Delivery Monitor isn't granted to you" }),
    ).toBeVisible();
    await expect(landmark(page, 'plans')).toHaveCount(0);
  });

  test('is sent from a cockpit address to Project Planning', async ({ page }) => {
    await page.goto(DEMAND_URL);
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

test.describe('a Planning settings editor', () => {
  test('may read work emails, and a bad one is refused without being echoed', async ({
    playwright,
    baseURL,
  }) => {
    const api = await personaSessionRequest(playwright, baseURL as string, 'tlWriterViewer');
    const read = await api.get(EMAILS_API);
    expect(read.status()).toBe(200);
    expect(Object.keys(await read.json())).toEqual(['emails']);
    const bad = await api.put(EMAILS_API, {
      data: { personId: 'person-none', email: 'Someone <x@example.test>' },
    });
    expect(bad.status()).toBe(400);
    expect(await bad.text()).not.toContain('x@example.test');
    await api.dispose();
  });
});

test.describe('saving with edit on one page and view on another', () => {
  test('the server takes the estimate edit and refuses the Team edit', async ({
    playwright,
    baseURL,
  }) => {
    const api = await personaSessionRequest(playwright, baseURL as string, 'estimatesEditor');
    try {
      // Quotations: edit. A project rename is theirs to make.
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

test.describe('the roster export (RQ-0012)', () => {
  test.describe('with Team view and no Planning settings', () => {
    test.use({ storageState: PERSONA_STORAGE_STATE.estimatesEditor });

    test('downloads the quarter as Name;Email;Role with every Email blank, and says why', async ({
      page,
    }) => {
      await gotoRoute(page, 'roster');
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: 'Export CSV' }).click(),
      ]);
      expect(download.suggestedFilename()).toMatch(
        /^team-roster-Q\d\.\d{2}-\d{4}-\d{2}-\d{2}\.csv$/,
      );
      const bytes = await readFile(await download.path());
      expect([...bytes.subarray(0, 3)], 'a UTF-8 BOM').toEqual([0xef, 0xbb, 0xbf]);
      const lines = bytes.subarray(3).toString('utf8').split('\r\n').filter(Boolean);
      expect(lines[0]).toBe('Name;Email;Role');
      expect(lines.length, 'one row per person on the roster').toBeGreaterThan(1);
      for (const line of lines.slice(1)) {
        expect(line.split(';')[1], 'no address without Planning settings Edit').toBe('');
      }
      await expect(
        page.getByText('Emails left out: reading them needs Planning settings Edit.'),
      ).toBeVisible();
    });
  });

  test('is refused to a person without Team view', async ({ playwright, baseURL }) => {
    const api = await personaSessionRequest(playwright, baseURL as string, 'tlReaderPending');
    const res = await api.get(`${ROSTER_EXPORT_API}?quarter=Q3.26`);
    expect(res.status()).toBe(403);
    expect(res.headers()['content-disposition']).toBeUndefined();
    await api.dispose();
  });
});

test.describe('the admin grid', () => {
  test.use({ storageState: STORAGE_STATE.admin, viewport: { width: 1280, height: 800 } });

  test('fits a 1280 laptop, names every page, and says what a grant sends', async ({ page }) => {
    await page.goto(ADMIN_URL);
    const grid = page.getByRole('table');
    await expect(grid).toBeVisible();

    for (const name of [
      'Financials · 5 pages',
      'Planning · 3 pages',
      'Team',
      'Quotations',
      'Roadmap',
      'Contracting',
      'Financials settings',
      'Delivery Monitor',
      'Project Planning',
      'Planning settings',
    ]) {
      await expect(grid.getByRole('columnheader', { name, exact: true })).toBeVisible();
    }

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
    await expect(page.getByText('Delivery Monitor sends none of them.')).toBeVisible();
    await expect(
      page.getByText('Planning settings Edit also sends people’s work emails'),
    ).toBeVisible();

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
