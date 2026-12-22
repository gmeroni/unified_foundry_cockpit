// Burn per estimate on the Delivery Monitor (RQ-0003): a name quoted twice shows
// an "Estimates (2)" disclosure, and its Burned fills the earliest estimate
// first, then the next.
//
// TWO TRANCHES OF ONE NAME ARE TWO PROJECTS. The seed has none, so the test
// makes them: through `writeState` it renames "Beacon Rollout" (prj-02) to
// "Atlas Consolidation" (prj-01's name), starts it a month later (Aug-Sep 2026,
// so it is the second estimate) and gives both a client Estimate.
// `pristineStore` puts the seed back before every test.
//
// THE QUOTED SIZES ARE READ, NOT PINNED. Each is the Estimate converted at the
// project's ADR (src/derive/project.ts `quotedMDByProject`), which hangs on the
// seed's staffing grid; the unit tests pin that conversion. The test reads both
// sizes from GET /api/monitor and imports an extract (POST /api/plans, the way
// e2e/timelines-commercial.spec.ts does) whose done effort is the first quote
// plus half the second: the first estimate must read "used up", the second
// "in use". 201 the first time, 200 duplicate after; a duplicate becomes the
// latest import again (db/sources.ts).
//
// THE STORY-POINT FACTOR IS READ TOO: Monitor settings outlive `pristineStore`
// (e2e/page-access.spec.ts header), and Effort is story points.

import type { APIRequestContext, Page } from '@playwright/test';
import { PERSONA_STORAGE_STATE, STORAGE_STATE } from './auth';
import { expect, readState, test, writeState } from './fixtures';

const PLANS_URL = '/plans';
const NAME = 'Atlas Consolidation';
const JSON_HEADERS = { 'Content-Type': 'application/json' } as const;

interface Feed {
  projects: { id: string; quotedMD: number | null }[];
  deliveryConfig: { mdPerSp: number };
}

const item = (id: string, effort: number, state: string) => ({
  id,
  type: 'User Story',
  title: `Estimate burn ${id}`,
  effort,
  state,
  parent: null,
  tags: [NAME],
  closedDate: null,
  activatedDate: null,
});

/** Two tranches of one name, burned past the first quote and into the second. */
async function twoTranches(request: APIRequestContext): Promise<void> {
  const { data, revision } = await readState(request);
  data.projects = data.projects.map((p) => {
    if (p.id === 'prj-01') return { ...p, clientEstimate: 60_000 };
    if (p.id === 'prj-02')
      return { ...p, name: NAME, estimateMonths: ['2026-08', '2026-09'], clientEstimate: 40_000 };
    return p;
  });
  expect((await writeState(request, data, revision)).status(), 'saving the tranches').toBe(200);

  const feed = (await (await request.get('/api/monitor')).json()) as Feed;
  const quoted = (id: string) => feed.projects.find((p) => p.id === id)?.quotedMD ?? 0;
  const [first, second] = [quoted('prj-01'), quoted('prj-02')];
  expect(first, 'the first tranche is quoted').toBeGreaterThan(0);
  expect(second, 'the second tranche is quoted').toBeGreaterThan(0);

  // Done effort, in story points, worth the first quote plus half the second.
  const sp = (first + second / 2) / feed.deliveryConfig.mdPerSp;
  const imported = await request.post('/api/plans', {
    headers: JSON_HEADERS,
    data: JSON.stringify({
      kind: 'devops',
      sourceLabel: 'e2e estimate extract',
      payload: {
        kind: 'devops',
        columns: ['ID', 'Work Item Type', 'Title', 'Effort', 'State', 'Tags'],
        items: [item('9301', sp, 'Closed'), item('9302', 5, 'Active')],
      },
    }),
  });
  expect([200, 201], 'importing the extract').toContain(imported.status());
}

async function expectFillFirst(page: Page) {
  await page.goto(PLANS_URL);
  const row = page.locator('tbody.pb-group').filter({ hasText: NAME });
  await expect(row).toHaveCount(1);

  const toggle = row.getByRole('button', { name: 'Estimates (2)' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');

  const lines = row.locator('tr.pb-est');
  await expect(lines).toHaveCount(2);
  await expect(lines.nth(0)).toContainText('Jul–Sep 2026 · Q3.26');
  await expect(lines.nth(0)).toContainText('0 MD remaining');
  await expect(lines.nth(0).locator('.chip')).toHaveText('used up');
  await expect(lines.nth(1)).toContainText('Aug–Sep 2026 · Q3.26');
  await expect(lines.nth(1)).toContainText(/used [\d.]+ of [\d.]+ MD · 50%/);
  await expect(lines.nth(1).locator('.chip')).toHaveText('in use');
}

test.describe('as an admin', () => {
  test.use({ storageState: STORAGE_STATE.admin });

  test('expands a name quoted twice: the first estimate used up, the second in use', async ({
    page,
    request,
  }) => {
    await twoTranches(request);
    await expectFillFirst(page);
  });
});

test.describe('as a Delivery Monitor-only person', () => {
  test.use({ storageState: PERSONA_STORAGE_STATE.monitorOnly });

  test('sees the same lines with View: it reads the feed and edits nothing', async ({
    page,
    request,
  }) => {
    await twoTranches(request);
    await expectFillFirst(page);
  });
});
