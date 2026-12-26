// The page frame, in a real browser: the nav and the content column are the same
// box on every route, at every width, and a client-side navigation never moves
// them.
//
// WHY THIS IS A MEASUREMENT AND NOT A SCREENSHOT. The failures this guards were
// all of the kind a picture hides: a nav link 132px left on four of six routes
// (the quarter picker was in the bar on two), a container 752px narrower and
// 376px further right at 3440 on the two pages with no `.layout`, a Data column
// centred in a wider column, and a Delivery plans loading frame with no h1 that
// collapsed the page for ~50ms on every visit. docs/audits/
// 2026-12-layout-alignment-audit.md has the numbers and the causes.
//
// WHAT "THE SAME" MEANS, per DESIGN.md: the `.topnav` box, the wordmark, the
// first h1 and `.shell__content` agree on x (and, for the nav and the container,
// width) across routes within a pixel, and the h1 starts where the wordmark does.
// The nav LINKS agree within a workspace: the bar shows one workspace's links at a
// time (src/components/topnav/workspaces.ts), so Financials pages are compared
// with Financials pages and Planning with Planning. Only x and width: y
// legitimately differs by page.
//
// THE TRANSITION TEST SAMPLES EVERY ANIMATION FRAME rather than the end state,
// because the loading frame lasted two or three frames and an end-state check is
// green on a page that jumped and came back.
//
// Data is whatever the seed holds; no assertion depends on a figure.

import type { Page } from '@playwright/test';
import { expect, gotoRoute, landmark, seedTlBoard, test, timelinesApi } from './fixtures';
import { STORAGE_STATE } from './auth';
import {
  NAV_LABEL,
  PLANS_SETTINGS_URL,
  ROUTE_NAMES,
  routeUrl,
  TIMELINES_URL,
  WORKSPACE_OF,
  type RouteName,
  type WorkspaceName,
} from './routes';

const WIDTHS = [
  { width: 1280, height: 800 },
  { width: 1920, height: 1080 },
  { width: 3440, height: 1440 },
] as const;

/** Every route, including the roster view of the Team page. */
const FRAME_ROUTES: readonly RouteName[] = ROUTE_NAMES;

interface Frame {
  navX: number;
  navW: number;
  linkXs: number[];
  wordmarkX: number;
  h1X: number;
  contentX: number;
  contentW: number;
}

/** boundingBox() throughout: tsconfig.node.json gives e2e/ no DOM lib, so a spec cannot
 *  reach for `document` inside a callback. The page is at scroll 0 when measured. */
async function box(page: Page, selector: string) {
  const b = await page.locator(selector).first().boundingBox();
  if (!b) throw new Error(`frame element missing: ${selector}`);
  return b;
}

async function measure(page: Page): Promise<Frame> {
  const nav = await box(page, '.topnav');
  const content = await box(page, '.shell__content');
  const links = page.locator('.topnav__link');
  const linkXs: number[] = [];
  for (let i = 0; i < (await links.count()); i++) {
    const b = await links.nth(i).boundingBox();
    if (b) linkXs.push(b.x);
  }
  return {
    navX: nav.x,
    navW: nav.width,
    linkXs,
    wordmarkX: (await box(page, '.topnav__brand')).x,
    h1X: (await box(page, '.shell__content h1')).x,
    contentX: content.x,
    contentW: content.width,
  };
}

function expectSame(a: Frame, b: Frame, label: string, sameWorkspace: boolean) {
  const close = (x: number, y: number, what: string) =>
    expect(Math.abs(x - y), `${label}: ${what} (${x} vs ${y})`).toBeLessThanOrEqual(1);
  close(a.navX, b.navX, 'nav x');
  close(a.navW, b.navW, 'nav width');
  close(a.wordmarkX, b.wordmarkX, 'wordmark x');
  close(a.h1X, b.h1X, 'h1 x');
  close(a.contentX, b.contentX, 'content x');
  close(a.contentW, b.contentW, 'content width');
  if (!sameWorkspace) return;
  expect(a.linkXs.length, `${label}: nav link count`).toBe(b.linkXs.length);
  a.linkXs.forEach((x, i) => close(x, b.linkXs[i] ?? Number.NaN, `nav link ${i} x`));
}

for (const size of WIDTHS) {
  test(`the frame is identical on every route at ${size.width}px`, async ({ page }) => {
    await page.setViewportSize(size);

    let first: { route: RouteName; frame: Frame } | null = null;
    const firstOf = new Map<WorkspaceName, { route: RouteName; frame: Frame }>();
    for (const route of FRAME_ROUTES) {
      await gotoRoute(page, route);
      const frame = await measure(page);

      // The headline starts where the wordmark does (DESIGN.md), on every page.
      expect(
        Math.abs(frame.h1X - frame.wordmarkX),
        `${route}: h1 x ${frame.h1X} vs wordmark x ${frame.wordmarkX}`,
      ).toBeLessThanOrEqual(1);

      if (!first) first = { route, frame };
      else expectSame(first.frame, frame, `${first.route} vs ${route}`, false);

      // Within a workspace the links themselves must not move either.
      const ws = WORKSPACE_OF[route];
      const peer = firstOf.get(ws);
      if (!peer) firstOf.set(ws, { route, frame });
      else expectSame(peer.frame, frame, `${peer.route} vs ${route} (${ws})`, true);
    }
  });
}

test('a client-side click to Delivery Monitor never moves the nav or the h1', async ({ page }) => {
  await page.setViewportSize({ width: 3440, height: 1440 });
  // Visit it once first: under `next dev` the first hit compiles the route, and
  // a click that waits seconds for that would sample a page that has not moved.
  // Then start from its settings page, which is in the same workspace, so the
  // click below is a plain link in the bar.
  await gotoRoute(page, 'plans');
  await page.goto(PLANS_SETTINGS_URL);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  // A string, not a function: see box() above. One record per animation frame.
  await page.evaluate(`(() => {
    window.__frames = [];
    window.__run = true;
    const tick = () => {
      const nav = document.querySelector('.topnav')?.getBoundingClientRect();
      const h1 = document.querySelector('.shell__content h1')?.getBoundingClientRect();
      const content = document.querySelector('.shell__content')?.getBoundingClientRect();
      window.__frames.push({
        nav: nav ? [nav.x, nav.width] : [],
        h1: h1 ? h1.x : null,
        content: content ? [content.x, content.width] : [],
      });
      if (window.__run) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  })()`);

  await page.getByRole('link', { name: NAV_LABEL.plans, exact: true }).click();
  await expect(landmark(page, 'plans')).toBeVisible();
  // Past the loading frame, the focus move and the entrance animation (260ms).
  await page.waitForTimeout(1200);

  const frames = (await page.evaluate(
    '(() => { window.__run = false; return window.__frames; })()',
  )) as { nav: number[]; h1: number | null; content: number[] }[];

  expect(frames.length, 'the sampler saw frames').toBeGreaterThan(20);
  const [ref] = frames;
  if (!ref) throw new Error('no frames sampled');
  frames.forEach((f, i) => {
    expect(f.h1, `frame ${i}: the page has an h1`).not.toBeNull();
    expect(f.nav, `frame ${i}: nav x/width`).toEqual(ref.nav);
    expect(f.content, `frame ${i}: content x/width`).toEqual(ref.content);
    expect(f.h1, `frame ${i}: h1 x`).toBe(ref.h1);
  });

  // The route's own URL, so this proved the click and not a no-op.
  expect(page.url().endsWith(routeUrl('plans'))).toBe(true);
});

// THE CONTENT COLUMN ENDS WHERE THE HERO'S CONTENT DOES. Past 2560 `.layout`'s
// first track was a whole `--page-col` inside a box that also carries the 17px
// `.page-inset`, so a two-region page's table ran 17px past the hero's outer edge
// and 34px past the inner edge the Import button and the section heads sit on.
// The hero is the reference because it is the cap every other row honours.
test('at 3440 a two-region page keeps its content column inside the hero', async ({ page }) => {
  await page.setViewportSize({ width: 3440, height: 1440 });
  let checked = 0;
  for (const route of FRAME_ROUTES) {
    await gotoRoute(page, route);
    const layout = page.locator('.shell__content > .layout.page-inset').first();
    const hero = page.locator('.shell__content .hero').first();
    if ((await layout.count()) === 0 || (await hero.count()) === 0) continue;
    const main = await layout.locator(':scope > :first-child').boundingBox();
    const h = await hero.boundingBox();
    if (!main || !h) continue;
    const mainRight = main.x + main.width;
    const heroRight = h.x + h.width;
    // 17px is `.page-inset`'s --pg-inset (components/ui/page.css).
    expect(
      mainRight,
      `${route}: content column right ${mainRight} vs hero inner right ${heroRight - 17}`,
    ).toBeLessThanOrEqual(heroRight - 17 + 1);
    checked += 1;
  }
  expect(checked, 'some route has a two-region layout under a hero').toBeGreaterThan(0);
});

// CONTENT EDGES EQUAL THE NAV EDGES, ON EVERY ROUTE. Every direct child of the page container
// (hero, band, layout, panel, the Project Planning page) spans the nav pill's frame edge to
// edge, and a table inside a card stops at --page-col (1800) and aligns left, so the empty
// space sits inside the card. Decided 2026-12-26; DESIGN.md, "Layout". It replaces the
// 2560px cap that shortened every non-grid child, and the Gantt's bleed past the nav.
test.describe('content edges equal the nav edges on every route', () => {
  test.use({ storageState: STORAGE_STATE.admin });

  for (const width of [1440, 2560, 3440]) {
    test(`at ${width}px`, async ({ page, playwright, baseURL }) => {
      test.setTimeout(300_000); // a cold run compiles every route
      await page.setViewportSize({ width, height: 1000 });
      const api = await timelinesApi(playwright, baseURL as string, 'admin');
      const board = await seedTlBoard(api, `Harbour Frame ${Date.now().toString(36)}`);
      const urls = [
        ...FRAME_ROUTES.map((r) => routeUrl(r)),
        PLANS_SETTINGS_URL,
        TIMELINES_URL,
        `${TIMELINES_URL}?view=portfolio`,
        `${TIMELINES_URL}/settings`,
        `${TIMELINES_URL}/${board.id}`,
        `${TIMELINES_URL}/${board.id}?panel=time-machine`,
      ];
      for (const url of urls) {
        await page.goto(url);
        await expect(page.locator('.shell__content h1').first()).toBeVisible();
        await page.waitForTimeout(800);
        const nav = await box(page, '.topnav');
        const kids = page.locator('.shell__content > *');
        let checked = 0;
        for (let i = 0; i < (await kids.count()); i++) {
          const b = await kids.nth(i).boundingBox();
          if (!b || b.width < 40) continue; // live regions and toast hosts
          checked += 1;
          expect(
            Math.abs(b.x - nav.x),
            `${url} child ${i}: left ${b.x} vs nav ${nav.x}`,
          ).toBeLessThanOrEqual(1);
          expect(
            Math.abs(b.x + b.width - (nav.x + nav.width)),
            `${url} child ${i}: right ${b.x + b.width} vs nav ${nav.x + nav.width}`,
          ).toBeLessThanOrEqual(1);
        }
        expect(checked, `${url}: the page has content`).toBeGreaterThan(0);

        // A table is capped at --page-col (1800) inside its full-width card.
        const tables = page.locator(
          // The portfolio's role=table is a time axis, which fills its card like the Gantt.
          ".shell__content :is(table, [role='table'], [role='grid']):not(.tl-pf__inner)",
        );
        for (let i = 0; i < Math.min(await tables.count(), 8); i++) {
          const t = await tables.nth(i).boundingBox();
          if (t) expect(t.width, `${url} table ${i} width ${t.width}`).toBeLessThanOrEqual(1801);
        }
      }
    });
  }
});
