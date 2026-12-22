// The commercial strip on a board: what a linked cockpit quotation turns into on
// screen, and who is never shown it.
//
// A QUOTATION IS A COCKPIT PROJECT. The picker lists `state.projects`, so the
// quotations here are the committed seed's own (db/seed.sql: "Atlas Consolidation",
// "Beacon Rollout"). Nothing is invented and nothing is written to the cockpit
// snapshot: linking only adds a row to the board, which is why this file needs no
// `writeState` and does not disturb `pristineStore`.
//
// THE QUOTE IS THE CLIENT ESTIMATE, AND THE SEED HAS NONE. "Quoted" is the client
// Estimate in man-days (src/derive/project.ts `quotedMDByProject`), never the
// planned staffing (`projectMD`, 185.4 MD for Atlas). Every seeded project's
// Estimate is null, so the honest strip says "not priced yet" and gives no
// headroom -- and until 2026-12-21 it printed the 185.4 planned man-days as the
// quote, which is the bug this pins. The positive path (an Estimate, a quoted
// figure, a headroom) is pinned on PGlite in server/timelines/commercial.test.ts.
//
// THE BURN SIDE NEEDS A DEVOPS EXTRACT. So the test imports one the way the app
// does, through POST /api/plans: two user stories tagged with the project's
// name, 20 MD closed and 10 MD still open, no closed dates and so no rate. The
// strip then shows 20 MD burned and 10 MD remaining, fixed by the extract and by
// nothing about today's date.
//
// THE CHIP'S SECOND HALF IS THE ONE THING THAT DEPENDS ON THE CALENDAR: the seeded
// work order for this quotation is in Q3.26, so the chip reads "Pipeline" in every
// other quarter and the work-order code in that one. The assertion accepts both
// shapes and nothing else.
//
// A READER WITH NO COCKPIT ROLE GETS NO STRIP AT ALL -- not an empty one, not a
// locked one. The figures are cockpit data and the Timelines read grant does not
// extend to them (the API refuses, e2e/timelines-authz.spec.ts), so the page must
// not even ask.

import { PERSONA_STORAGE_STATE, STORAGE_STATE } from './auth';
import { applyTlOps, expect, readTlBoard, seedTlBoard, test, timelinesApi, tlId } from './fixtures';
import { TIMELINES_API, TIMELINES_URL } from './routes';

const JSON_HEADERS = { 'Content-Type': 'application/json' } as const;

/** Two closed-or-open user stories tagged with the seeded project's name. */
const EXTRACT = {
  kind: 'devops',
  sourceLabel: 'e2e extract',
  payload: {
    kind: 'devops',
    columns: ['ID', 'Work Item Type', 'Title', 'Effort', 'State', 'Parent', 'Tags'],
    items: [
      {
        id: '9001',
        type: 'User Story',
        title: 'Ingest feeds',
        effort: 20,
        state: 'Closed',
        parent: null,
        tags: ['Atlas Consolidation'],
        closedDate: null,
        activatedDate: null,
      },
      {
        id: '9002',
        type: 'User Story',
        title: 'Build reports',
        effort: 10,
        state: 'Active',
        parent: null,
        tags: ['Atlas Consolidation'],
        closedDate: null,
        activatedDate: null,
      },
    ],
  },
} as const;

const CHIP = /^Atlas Consolidation · (Pipeline|Q[1-4]\.\d{2})$/;

/** A board linked to "Atlas Consolidation", with the DevOps extract in the store. */
async function linkedBoard(
  playwright: Parameters<typeof timelinesApi>[0],
  baseURL: string,
): Promise<{ id: string; name: string }> {
  const admin = await timelinesApi(playwright, baseURL, 'admin');
  const imported = await admin.post('/api/plans', {
    headers: JSON_HEADERS,
    data: JSON.stringify(EXTRACT),
  });
  // 201 the first time, 200 {duplicate} on every later one: the store is shared.
  expect([200, 201], 'importing the DevOps extract').toContain(imported.status());

  const board = await seedTlBoard(admin, `Harbour Quoted ${Date.now().toString(36)}`);
  const rev = (await readTlBoard(admin, board.id)).rev;
  await applyTlOps(admin, board.id, [{ kind: 'link.add', projectId: 'prj-01' }], rev);
  return { id: board.id, name: board.name };
}

test.describe('as an admin', () => {
  test.use({ storageState: STORAGE_STATE.admin });

  test('a linked quotation with no Estimate is not priced, never quoted at its planned MD', async ({
    page,
    playwright,
    baseURL,
  }) => {
    const board = await linkedBoard(playwright, baseURL as string);
    await page.goto(`${TIMELINES_URL}/${board.id}`);

    const strip = page.getByRole('region', { name: 'Commercial' });
    await expect(strip).toBeVisible();
    // No quote, so no headroom: the headline falls through to what is left.
    await expect(strip.locator('.tl-strip__headline')).toHaveText(
      'No burn rate yet · 10 MD remaining',
    );
    const quoted = strip.locator('.tl-strip__fig').filter({ hasText: 'Quoted' });
    await expect(quoted).toContainText('—');
    await expect(quoted).not.toContainText('185.4');
    await expect(quoted).toContainText('from 1 linked quotation');
    await expect(strip.locator('.tl-strip__fig').filter({ hasText: 'Burned' })).toContainText(
      '20 MD',
    );
    await expect(
      strip.getByRole('list', { name: 'Linked quotations' }).getByRole('listitem'),
    ).toHaveText([CHIP]);
  });

  test('the same figures are on the wire the strip reads', async ({ playwright, baseURL }) => {
    const board = await linkedBoard(playwright, baseURL as string);
    const admin = await timelinesApi(playwright, baseURL as string, 'admin');
    const res = await admin.get(TIMELINES_API.commercial(board.id));
    expect(res.status()).toBe(200);
    const body = (await res.json()) as {
      quotations: { id: string; quotedMd: number | null; quotedEur: number | null }[];
      burn: { quotedMd: number | null; headroomMd: number | null; burnedMd: number } | null;
    };
    // The seed has no client Estimate: nothing is quoted, in days or in euros.
    expect(body.quotations.map((q) => [q.id, q.quotedMd, q.quotedEur])).toEqual([
      ['prj-01', null, null],
    ]);
    expect(body.burn?.quotedMd).toBeNull();
    expect(body.burn?.headroomMd).toBeNull();
    expect(body.burn?.burnedMd).toBe(20);
  });

  test('a quotation linked through the picker appears as a chip, and on the list', async ({
    page,
    playwright,
    baseURL,
  }) => {
    const admin = await timelinesApi(playwright, baseURL as string, 'admin');
    const board = await seedTlBoard(admin, `Harbour Picker ${Date.now().toString(36)}`);
    await page.goto(`${TIMELINES_URL}/${board.id}`);

    // No links yet: the strip is not there, the header offers the way in.
    await expect(page.getByRole('region', { name: 'Commercial' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Link a quotation' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Link a quotation' });
    await dialog.getByRole('searchbox', { name: 'Find a quotation' }).fill('Beacon');
    await dialog.getByRole('button', { name: 'Link Beacon Rollout' }).click();
    await expect(dialog).toBeHidden();

    const strip = page.getByRole('region', { name: 'Commercial' });
    await expect(strip.getByRole('list', { name: 'Linked quotations' })).toContainText(
      'Beacon Rollout',
    );
    await expect
      .poll(async () => (await readTlBoard(admin, board.id)).links.map((l) => l.projectId))
      .toEqual(['prj-02']);

    // The board list carries the same name in its Quotations column.
    await page.goto(TIMELINES_URL);
    const row = page.getByRole('row', { name: new RegExp(board.name) });
    await expect(row).toContainText('Beacon Rollout');
  });
});

test.describe('as a Timelines reader with no cockpit role', () => {
  test.use({ storageState: PERSONA_STORAGE_STATE.tlReaderPending });

  test('sees no strip and no quotation chips on a linked board', async ({
    page,
    playwright,
    baseURL,
  }) => {
    const board = await linkedBoard(playwright, baseURL as string);

    // Count the requests for commercial data: the page must not even ask.
    const asked: string[] = [];
    page.on('request', (req) => {
      if (/\/commercial$|\/quotations/.test(new URL(req.url()).pathname)) asked.push(req.url());
    });

    await page.goto(`${TIMELINES_URL}/${board.id}`);
    await expect(page.getByRole('treegrid', { name: `${board.name} rows` })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Commercial' })).toHaveCount(0);
    await expect(page.getByRole('list', { name: 'Linked quotations' })).toHaveCount(0);
    await expect(page.getByText('Atlas Consolidation')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Link a quotation' })).toHaveCount(0);

    await page.goto(TIMELINES_URL);
    await expect(page.getByRole('table', { name: 'Boards' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Quotations' })).toHaveCount(0);
    await expect(page.getByText('Atlas Consolidation')).toHaveCount(0);
    expect(asked, 'a reader without the cockpit must not request commercial data').toEqual([]);
  });
});

test.describe('the time machine and quotation links (RQ-0004)', () => {
  test.use({ storageState: STORAGE_STATE.admin });

  test('restoring a version from before a link was removed brings the strip back', async ({
    page,
    playwright,
    baseURL,
  }) => {
    const board = await linkedBoard(playwright, baseURL as string);
    const admin = await timelinesApi(playwright, baseURL as string, 'admin');
    // Another person unlinks it: a new editing session, so the linked board is saved first.
    const writer = await timelinesApi(playwright, baseURL as string, 'tlWriterViewer');
    try {
      const rev = (await readTlBoard(admin, board.id)).rev;
      await applyTlOps(writer, board.id, [{ kind: 'link.remove', projectId: 'prj-01' }], rev);
    } finally {
      await writer.dispose();
    }
    await page.goto(`${TIMELINES_URL}/${board.id}`);
    await expect(page.getByRole('treegrid', { name: `${board.name} rows` })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Commercial' })).toHaveCount(0);

    const list = await admin.get(TIMELINES_API.versions(board.id));
    const { versions } = (await list.json()) as { versions: { id: string }[] };
    const res = await admin.post(TIMELINES_API.restore(board.id, versions[0]!.id), {
      headers: JSON_HEADERS,
      data: JSON.stringify({ opId: tlId('rs') }),
    });
    expect(res.status()).toBe(200);
    expect(((await res.json()) as { refused: unknown[] }).refused).toEqual([]);

    await page.reload();
    const strip = page.getByRole('region', { name: 'Commercial' });
    await expect(strip).toBeVisible();
    await expect(
      strip.getByRole('list', { name: 'Linked quotations' }).getByRole('listitem'),
    ).toHaveText([CHIP]);
  });
});
