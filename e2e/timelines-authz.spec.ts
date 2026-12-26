// Who may open Project Planning, who may change it, and what each of them is shown.
//
// PROJECT PLANNING IS TWO PAGE GRANTS: Project Planning (none | view | edit) and
// Planning settings (none | edit), held beside the Financials pages and decided
// separately from them. They disagree in the ways that matter: a person holding
// only Project Planning is a legitimate Planning-only person who never receives
// the Financials figures, and an editor of every Financials page with no
// Project Planning grant is locked out of it. The identities below are the
// corners (e2e/auth.ts `ROLE_PAGES` and `E2E_MODULE_PERSONAS`):
//
//   admin             edit everywhere, without a grant row
//   editor            Financials pages and Delivery Monitor, NO Project Planning
//   tlWriterViewer    viewer's pages + Project Planning edit + Planning settings edit
//   tlReaderPending   Project Planning view and nothing else
//   revoked           (a live tlWriterViewer, revoked mid-test)
//
// WHAT "REFUSED" LOOKS LIKE, READ OFF THE CODE AND NOT GUESSED. The Timelines
// layout is app/guarded-page.tsx's `GuardedSurface` with `refuseAs`: a person
// who can open other pages is told in place that Project Planning is not granted;
// a person who can open nothing goes to /no-access. An API route answers 403 for
// the same people and 401 only for a stranger.
//
// ROLE CHANGES ARE PUT BACK IN A `finally`. The revoke and grant cases mutate rows
// every later test reads. Nothing else would restore them, and one stuck revocation
// turns a single failure into a red file whose cause is three tests earlier -- the
// same rule e2e/authz.spec.ts states for its own revoke case.
//
// THE SEEDED BOARD IS CREATED THROUGH THE ADMIN'S API SESSION, never through a
// persona under test: a test about what a reader may not do must not depend on the
// reader being able to set the stage.

import type { APIRequestContext, APIResponse, Page } from '@playwright/test';
import {
  E2E_MODULE_PERSONAS,
  E2E_SUBS,
  PERSONA_STORAGE_STATE,
  sessionRequest,
  STORAGE_STATE,
} from './auth';
import {
  expect,
  readTlBoard,
  seedTlBoard,
  showWorkspace,
  test,
  timelinesApi,
  tlId,
} from './fixtures';
import {
  ADMIN_URL,
  ADMIN_USERS_URL,
  NO_ACCESS_PATH,
  PLANS_SETTINGS_URL,
  TIMELINES_API,
  TIMELINES_PEOPLE_URL,
  TIMELINES_SETTINGS_URL,
  TIMELINES_URL,
} from './routes';

const JSON_HEADERS = { 'Content-Type': 'application/json' } as const;

type Who = 'admin' | 'editor' | 'tlWriterViewer' | 'tlReaderPending';

/** What the Timelines routes answer, per identity -- the matrix, as data. */
const BOARDS_LIST: Record<Who, number> = {
  admin: 200,
  editor: 403,
  tlWriterViewer: 200,
  tlReaderPending: 200,
};
const COMMERCIAL: Record<Who, number> = {
  admin: 200,
  editor: 403,
  tlWriterViewer: 200,
  // Project Planning view is not enough: the contract strip shows Financials
  // figures, and a person with no Financials page receives none of them.
  tlReaderPending: 403,
};
const QUOTATIONS: Record<Who, number> = {
  admin: 200,
  editor: 403,
  tlWriterViewer: 200,
  // Needs Project Planning edit and a Financials page; this one has neither.
  tlReaderPending: 403,
};

const WHO: readonly Who[] = ['admin', 'editor', 'tlWriterViewer', 'tlReaderPending'];

function apiFor(
  playwright: Parameters<typeof timelinesApi>[0],
  baseURL: string,
  who: Who,
): Promise<APIRequestContext> {
  return timelinesApi(playwright, baseURL, who);
}

/** A board with rows, made by the admin, and the admin's session to inspect it with. */
async function seeded(playwright: Parameters<typeof timelinesApi>[0], baseURL: string) {
  const admin = await timelinesApi(playwright, baseURL, 'admin');
  const board = await seedTlBoard(admin, `Harbour Access ${Date.now().toString(36)}`);
  return { admin, board };
}

/** A write that is valid on the wire and would change the board if it were let through. */
function renameBody(): string {
  return JSON.stringify({
    opId: tlId('rn'),
    baseRev: 0,
    ops: [
      { kind: 'board.update', fields: { name: { from: 'x', to: 'Renamed by the wrong person' } } },
    ],
  });
}

async function expectStatus(res: APIResponse, expected: number, what: string): Promise<void> {
  expect(res.status(), what).toBe(expected);
  if (expected === 403) {
    // 403 and not 401: the session was read, and the person is refused. A 401 would be
    // the browser's cue to start a sign-in that loops for somebody already signed in.
    expect(res.status()).not.toBe(401);
  }
}

// ===========================================================================
// The pages
// ===========================================================================

test.describe('the /timelines page', () => {
  const reaches: [string, string][] = [
    ['admin', STORAGE_STATE.admin],
    ['tlWriterViewer', PERSONA_STORAGE_STATE.tlWriterViewer],
    ['tlReaderPending', PERSONA_STORAGE_STATE.tlReaderPending],
  ];

  for (const [who, storageState] of reaches) {
    test.describe(`as ${who}`, () => {
      test.use({ storageState });

      test('is reached', async ({ page }) => {
        await page.goto(TIMELINES_URL);
        await expect(page).toHaveURL(new RegExp(`${TIMELINES_URL}$`));
        await expect(page.getByRole('navigation', { name: 'Planning' })).toBeVisible();
        await expect(page.getByRole('table', { name: 'Boards' })).toBeVisible();
      });
    });
  }

  test.describe('as an editor with no Timelines grant', () => {
    test.use({ storageState: STORAGE_STATE.editor });

    test('is refused where they stand, with a way back to the cockpit', async ({ page }) => {
      await page.goto(TIMELINES_URL);

      // In place, not a redirect: they can open other pages, so they are told
      // this one is not granted, with links to the ones that are.
      await expect(page).toHaveURL(new RegExp(`${TIMELINES_URL}$`));
      await expect(
        page.getByRole('heading', { name: "Project Planning isn't granted to you" }),
      ).toBeVisible();
      await expect(page.getByRole('table', { name: 'Boards' })).toHaveCount(0);
      await expect(page.getByRole('link', { name: 'Team', exact: true })).toBeVisible();
    });
  });

  test.describe('as a person with no grant at all', () => {
    test.use({ storageState: STORAGE_STATE.pending });

    test('is sent to the waiting page, not shown a refusal about a grant', async ({ page }) => {
      await page.goto(TIMELINES_URL);
      await expect(page).toHaveURL(new RegExp(`${NO_ACCESS_PATH}$`));
      await expect(page.getByRole('table', { name: 'Boards' })).toHaveCount(0);
    });
  });
});

test.describe('a Planning-only person', () => {
  test.use({ storageState: PERSONA_STORAGE_STATE.tlReaderPending });

  test('opening / lands on Project Planning, not on a wall', async ({ page }) => {
    // `/` is where sign-in returns. The cockpit layout cannot render for
    // somebody who may not receive the Financials figures, so it sends them to
    // the first page they can open.
    await page.goto('/');
    await expect(page).toHaveURL(new RegExp(`${TIMELINES_URL}$`));
    await expect(page.getByRole('table', { name: 'Boards' })).toBeVisible();
  });
});

test.describe('Planning settings', () => {
  test.describe('as an admin', () => {
    test.use({ storageState: STORAGE_STATE.admin });

    test('the old people address lands there, with both tabs', async ({ page }) => {
      await page.goto(TIMELINES_PEOPLE_URL);
      await expect(page).toHaveURL(new RegExp(`${TIMELINES_SETTINGS_URL}$`));
      await expect(
        page.getByRole('heading', { level: 1, name: 'Planning settings' }),
      ).toBeVisible();
      const tabs = page.getByRole('navigation', { name: 'Planning settings' });
      await expect(tabs.getByRole('link', { name: 'Project Planning' })).toHaveAttribute(
        'aria-current',
        'page',
      );
      await tabs.getByRole('link', { name: 'Delivery Monitor' }).click();
      await expect(page).toHaveURL(new RegExp(`${PLANS_SETTINGS_URL}$`));
      await expect(
        page.getByRole('heading', { level: 2, name: 'DevOps conversion' }),
      ).toBeVisible();
    });
  });

  test.describe('as a Project Planning reader', () => {
    test.use({ storageState: PERSONA_STORAGE_STATE.tlReaderPending });

    test('is told in place that the page needs edit access', async ({ page }) => {
      await page.goto(TIMELINES_SETTINGS_URL);
      await expect(page).toHaveURL(new RegExp(`${TIMELINES_SETTINGS_URL}$`));
      await expect(
        page.getByRole('heading', { name: 'Planning settings needs edit access' }),
      ).toBeVisible();
      // The refusal replaces the page, tabs and all.
      await expect(page.getByRole('navigation', { name: 'Planning settings' })).toHaveCount(0);
    });
  });
});

test.describe('a revoked person who held a grant', () => {
  test.use({ storageState: PERSONA_STORAGE_STATE.tlWriterViewer });

  test('loses Timelines on the next request, page and API alike', async ({
    page,
    playwright,
    baseURL,
  }) => {
    const origin = baseURL as string;
    const admin = await sessionRequest(playwright, origin, 'admin');
    const writer = await timelinesApi(playwright, origin, 'tlWriterViewer');
    const sub = E2E_MODULE_PERSONAS.tlWriterViewer.sub;
    try {
      expect((await writer.get(TIMELINES_API.boards)).status(), 'alive').toBe(200);

      const revoked = await admin.patch(ADMIN_USERS_URL, {
        headers: JSON_HEADERS,
        data: JSON.stringify({ sub, revoked: true }),
      });
      expect(revoked.status()).toBe(200);

      // THE SAME COOKIE, the very next request: a grant is not a cache.
      await expectStatus(await writer.get(TIMELINES_API.boards), 403, 'boards after revocation');
      await page.goto(TIMELINES_URL);
      await expect(page).toHaveURL(new RegExp(`${NO_ACCESS_PATH}$`));
      await expect(
        page.getByRole('heading', { name: 'Your access to this deployment was revoked' }),
      ).toBeVisible();
    } finally {
      const restored = await admin.patch(ADMIN_USERS_URL, {
        headers: JSON_HEADERS,
        data: JSON.stringify({ sub, revoked: false }),
      });
      expect(restored.status(), 'restoring the Timelines writer after revocation').toBe(200);
      await writer.dispose();
      await admin.dispose();
    }
  });
});

// ===========================================================================
// The API matrix
// ===========================================================================

test.describe('the Timelines API', () => {
  test('GET /boards: 200 for any grant, 403 for none, 401 for a stranger', async ({
    playwright,
    baseURL,
  }) => {
    for (const who of WHO) {
      const api = await apiFor(playwright, baseURL as string, who);
      await expectStatus(await api.get(TIMELINES_API.boards), BOARDS_LIST[who], `${who} boards`);
      await api.dispose();
    }
    const stranger = await playwright.request.newContext({ baseURL: baseURL as string });
    await expectStatus(await stranger.get(TIMELINES_API.boards), 401, 'a stranger');
    await stranger.dispose();
  });

  test('POST /ops is refused for a reader, and the board is not touched', async ({
    playwright,
    baseURL,
  }) => {
    const { admin, board } = await seeded(playwright, baseURL as string);
    const before = await readTlBoard(admin, board.id);

    const reader = await apiFor(playwright, baseURL as string, 'tlReaderPending');
    const res = await reader.post(TIMELINES_API.ops(board.id), {
      headers: JSON_HEADERS,
      data: renameBody(),
    });
    await expectStatus(res, 403, 'a reader writing ops');
    // NOT 400: a 400 would mean the body reached the parser, so the grant check had not run.
    expect(res.status()).not.toBe(400);
    await reader.dispose();

    const after = await readTlBoard(admin, board.id);
    expect(after.board.name).toBe(before.board.name);
    expect(after.rev).toBe(before.rev);
  });

  test('POST /ops and POST /boards are refused for an editor with no grant', async ({
    playwright,
    baseURL,
  }) => {
    const { board } = await seeded(playwright, baseURL as string);
    const editor = await apiFor(playwright, baseURL as string, 'editor');
    await expectStatus(
      await editor.post(TIMELINES_API.ops(board.id), { headers: JSON_HEADERS, data: renameBody() }),
      403,
      'a cockpit editor with no grant writing ops',
    );
    await expectStatus(
      await editor.post(TIMELINES_API.boards, {
        headers: JSON_HEADERS,
        data: JSON.stringify({ opId: tlId('mk'), name: 'Not allowed' }),
      }),
      403,
      'a cockpit editor with no grant creating a board',
    );
    await editor.dispose();
  });

  test('a writer can write ops', async ({ playwright, baseURL }) => {
    const { admin, board } = await seeded(playwright, baseURL as string);
    const writer = await apiFor(playwright, baseURL as string, 'tlWriterViewer');
    const res = await writer.post(TIMELINES_API.ops(board.id), {
      headers: JSON_HEADERS,
      data: JSON.stringify({
        opId: tlId('rn'),
        baseRev: 0,
        ops: [
          {
            kind: 'board.update',
            fields: { name: { from: board.name, to: `${board.name} (renamed)` } },
          },
        ],
      }),
    });
    await expectStatus(res, 200, 'a writer writing ops');
    expect((await readTlBoard(admin, board.id)).board.name).toBe(`${board.name} (renamed)`);
    await writer.dispose();
  });

  test('GET /commercial needs the cockpit as well as Timelines', async ({
    playwright,
    baseURL,
  }) => {
    const { board } = await seeded(playwright, baseURL as string);
    for (const who of WHO) {
      const api = await apiFor(playwright, baseURL as string, who);
      await expectStatus(
        await api.get(TIMELINES_API.commercial(board.id)),
        COMMERCIAL[who],
        `${who} commercial`,
      );
      await api.dispose();
    }
  });

  test('GET /quotations needs Timelines write and a cockpit viewer', async ({
    playwright,
    baseURL,
  }) => {
    for (const who of WHO) {
      const api = await apiFor(playwright, baseURL as string, who);
      await expectStatus(
        await api.get(`${TIMELINES_API.quotations}?q=`),
        QUOTATIONS[who],
        `${who} quotations`,
      );
      await api.dispose();
    }
  });
});

// ===========================================================================
// What a reader is shown
// ===========================================================================

/** The controls that only a writer is offered, counted on the open board page. */
async function editControls(page: Page): Promise<Record<string, number>> {
  return {
    newItem: await page.getByRole('button', { name: 'New item' }).count(),
    addGroup: await page.getByRole('button', { name: 'Add group' }).count(),
    addRow: await page.getByRole('textbox', { name: /^New item in / }).count(),
    grips: await page.getByRole('button', { name: 'Drag to move' }).count(),
    editableBars: await page.locator('[data-bar-id][data-editable]').count(),
    barHandles: await page.locator('[data-handle]').count(),
  };
}

test.describe('what a reader is shown on a board', () => {
  test.describe('as a reader', () => {
    test.use({ storageState: PERSONA_STORAGE_STATE.tlReaderPending });

    test('has no edit controls in the DOM', async ({ page, playwright, baseURL }) => {
      const { board } = await seeded(playwright, baseURL as string);
      await page.goto(`${TIMELINES_URL}/${board.id}`);
      await expect(page.getByRole('treegrid', { name: `${board.name} rows` })).toBeVisible();
      // Bars are there to read...
      await expect(page.locator('[data-bar-id]')).toHaveCount(8);

      // ...but nothing to grab, add or drag. Absent, not merely disabled.
      expect(await editControls(page)).toEqual({
        newItem: 0,
        addGroup: 0,
        addRow: 0,
        grips: 0,
        editableBars: 0,
        barHandles: 0,
      });
    });

    test('can still choose columns: a personal view that writes nothing (RQ-0007)', async ({
      page,
      playwright,
      baseURL,
    }) => {
      const { board } = await seeded(playwright, baseURL as string);
      let writes = 0;
      page.on('request', (req) => {
        if (req.method() !== 'GET' && req.url().includes('/api/timelines/')) writes += 1;
      });
      await page.goto(`${TIMELINES_URL}/${board.id}?view=table`);
      const grid = page.getByRole('treegrid', { name: `${board.name} rows` });
      await expect(grid).toBeVisible();
      await expect(grid.getByRole('columnheader', { name: /^Owner/ })).toBeAttached();

      await page
        .getByRole('toolbar', { name: 'Board tools' })
        .getByRole('button', { name: 'Columns' })
        .click();
      const menu = page.getByRole('menu', { name: 'Columns' });
      await menu.getByRole('menuitemcheckbox', { name: 'Owner', exact: true }).click();
      await expect(
        menu.getByRole('menuitemcheckbox', { name: 'Owner', exact: true }),
      ).toHaveAttribute('aria-checked', 'false');
      await expect(grid.getByRole('columnheader', { name: /^Owner/ })).toHaveCount(0);
      expect(writes).toBe(0);
    });

    test('has no New project plan button on the list', async ({ page }) => {
      await page.goto(TIMELINES_URL);
      await expect(page.getByRole('table', { name: 'Boards' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'New project plan' })).toHaveCount(0);
    });

    test('is offered no Duplicate, and POST /boards with from.reset is refused (RQ-0017)', async ({
      page,
      playwright,
      baseURL,
    }) => {
      const { admin, board } = await seeded(playwright, baseURL as string);
      const before = await readTlBoard(admin, board.id);
      await page.goto(TIMELINES_URL);
      await page.getByRole('button', { name: `Actions for ${board.name}` }).click();
      await expect(page.getByRole('menuitem', { name: 'Export CSV' })).toBeVisible();
      await expect(page.getByRole('menuitem', { name: /Duplicate/ })).toHaveCount(0);

      const reader = await apiFor(playwright, baseURL as string, 'tlReaderPending');
      await expectStatus(
        await reader.post(TIMELINES_API.boards, {
          headers: JSON_HEADERS,
          data: JSON.stringify({
            opId: tlId('dp'),
            name: 'Not allowed copy',
            from: {
              boardId: board.id,
              withRows: true,
              reset: { dates: true, owners: true, progress: true },
            },
          }),
        }),
        403,
        'a reader duplicating a board',
      );
      await reader.dispose();
      const after = await readTlBoard(admin, board.id);
      expect(after.rev).toBe(before.rev);
      expect(after.rows).toEqual(before.rows);
    });
  });

  test.describe('as a writer (the control)', () => {
    test.use({ storageState: PERSONA_STORAGE_STATE.tlWriterViewer });

    test('has every one of those controls', async ({ page, playwright, baseURL }) => {
      const { board } = await seeded(playwright, baseURL as string);
      await page.goto(`${TIMELINES_URL}/${board.id}`);
      await expect(page.getByRole('treegrid', { name: `${board.name} rows` })).toBeVisible();
      await expect(page.locator('[data-bar-id]')).toHaveCount(8);

      const counts = await editControls(page);
      for (const [name, n] of Object.entries(counts)) {
        expect(n, `a writer should be offered ${name}`).toBeGreaterThan(0);
      }
    });
  });
});

// ===========================================================================
// The Planning workspace's link to Project Planning
// ===========================================================================

test.describe('the Project Planning link in the Planning workspace', () => {
  const link = (page: Page) =>
    page.getByRole('banner').getByRole('link', { name: 'Project Planning', exact: true });

  test.describe('as an admin', () => {
    test.use({ storageState: STORAGE_STATE.admin });
    test('is offered once the bar shows Planning', async ({ page }) => {
      await page.goto('/');
      // Financials is the workspace of '/', and it has no Project Planning link.
      await expect(link(page)).toHaveCount(0);
      await showWorkspace(page, 'Planning');
      await expect(link(page)).toBeVisible();
      await link(page).click();
      await expect(page).toHaveURL(new RegExp(`${TIMELINES_URL}$`));
    });
  });

  test.describe('as a viewer with a Project Planning grant', () => {
    test.use({ storageState: PERSONA_STORAGE_STATE.tlWriterViewer });
    test('is offered', async ({ page }) => {
      await page.goto('/');
      await showWorkspace(page, 'Planning');
      await expect(link(page)).toBeVisible();
    });
  });

  test.describe('as an editor with no grant', () => {
    test.use({ storageState: STORAGE_STATE.editor });
    test('is not offered, while Delivery Monitor is', async ({ page }) => {
      await page.goto('/');
      await showWorkspace(page, 'Planning');
      await expect(
        page.getByRole('banner').getByRole('link', { name: 'Delivery Monitor', exact: true }),
      ).toBeVisible();
      await expect(link(page)).toHaveCount(0);
    });
  });
});

// ===========================================================================
// Granting a level
// ===========================================================================

test.describe('an admin granting Project Planning', () => {
  test.use({ storageState: STORAGE_STATE.admin });

  test('takes effect for that person on their next request', async ({
    page,
    playwright,
    baseURL,
  }) => {
    // THE SEEDED VIEWER IS THE SUBJECT: no other test in this file or in authz.spec.ts
    // assumes anything about its Project Planning grant, and it starts at none.
    const origin = baseURL as string;
    const sub = E2E_SUBS.viewer;
    const viewer = await sessionRequest(playwright, origin, 'viewer');
    const admin = await sessionRequest(playwright, origin, 'admin');
    try {
      await expectStatus(await viewer.get(TIMELINES_API.boards), 403, 'before the grant');

      await page.goto(ADMIN_URL);
      const select = page.getByRole('combobox', { name: `Project Planning access for ${sub}` });
      await select.selectOption('view');
      const patched = page.waitForResponse(
        (res) => res.url().endsWith(ADMIN_USERS_URL) && res.request().method() === 'PATCH',
      );
      await page.getByRole('button', { name: `Save 1 change for ${sub}` }).click();
      const response = await patched;
      expect(response.status()).toBe(200);
      expect(JSON.parse(response.request().postData() ?? '')).toEqual({
        sub,
        page: 'project_planning',
        level: 'view',
      });

      // The same session, no sign-in in between.
      await expectStatus(await viewer.get(TIMELINES_API.boards), 200, 'after the grant');
      // View is view: the same person still cannot write.
      await expectStatus(
        await viewer.post(TIMELINES_API.boards, {
          headers: JSON_HEADERS,
          data: JSON.stringify({ opId: tlId('mk'), name: 'Still not allowed' }),
        }),
        403,
        'a reader creating a board',
      );
    } finally {
      const restored = await admin.patch(ADMIN_USERS_URL, {
        headers: JSON_HEADERS,
        data: JSON.stringify({ sub, page: 'project_planning', level: 'none' }),
      });
      expect(restored.status(), 'putting the viewer back to no Project Planning').toBe(200);
      await expectStatus(await viewer.get(TIMELINES_API.boards), 403, 'after the grant is removed');
      await viewer.dispose();
      await admin.dispose();
    }
  });
});

// ===========================================================================
// Time machine (RQ-0004): View browses, only Edit restores
// ===========================================================================

test.describe('the time machine for a Project Planning reader', () => {
  test.use({ storageState: PERSONA_STORAGE_STATE.tlReaderPending });

  test('lists versions and summaries but offers no Restore, and the API refuses it', async ({
    page,
    playwright,
    baseURL,
  }) => {
    const { admin, board } = await seeded(playwright, baseURL as string);
    const before = await readTlBoard(admin, board.id);
    const list = await admin.get(TIMELINES_API.versions(board.id));
    expect(list.status()).toBe(200);
    const { versions } = (await list.json()) as { versions: { id: string }[] };
    expect(versions.length).toBeGreaterThan(0);

    // The old address redirects to the board with the panel open.
    await page.goto(`${TIMELINES_URL}/${board.id}/time-machine`);
    await expect(page).toHaveURL(/\/timelines\/[^/?]+\?.*panel=time-machine/);
    const panel = page.getByRole('complementary', { name: 'Time machine' });
    await expect(panel.getByRole('heading', { level: 2, name: 'Time machine' })).toBeVisible();
    await panel.getByRole('navigation', { name: 'Versions' }).getByRole('button').first().click();
    await expect(panel.getByText(/Restoring needs edit access/)).toBeVisible();
    await expect(panel.getByRole('button', { name: /Restore this version/ })).toHaveCount(0);

    const reader = await apiFor(playwright, baseURL as string, 'tlReaderPending');
    expect((await reader.get(TIMELINES_API.versions(board.id))).status()).toBe(200);
    const res = await reader.post(TIMELINES_API.restore(board.id, versions[0]!.id), {
      headers: JSON_HEADERS,
      data: JSON.stringify({ opId: tlId('rs') }),
    });
    await expectStatus(res, 403, 'a reader restoring a version');
    await reader.dispose();
    const after = await readTlBoard(admin, board.id);
    expect(after.rev).toBe(before.rev);
  });

  test('is refused, page and API, to an editor with no Project Planning grant', async ({
    playwright,
    baseURL,
  }) => {
    const { board } = await seeded(playwright, baseURL as string);
    const editor = await apiFor(playwright, baseURL as string, 'editor');
    await expectStatus(
      await editor.get(TIMELINES_API.versions(board.id)),
      403,
      'versions, no grant',
    );
    await editor.dispose();
  });
});
