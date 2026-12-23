// The contrast gate for the RENDERED APPLICATION, measured off painted pixels.
//
// ---------------------------------------------------------------------------
// THE BLIND SPOT THIS EXISTS FOR, WITH THE NUMBERS
// ---------------------------------------------------------------------------
//
// This repository already had two contrast checks and both are token
// arithmetic over CSS read as text: src/components/saveStatusContrast.node.test.ts
// and src/components/ui/primitiveContrast.node.test.ts. Neither renders anything,
// and both say so in their own headers — the second one's is explicit that "it
// cannot see a gradient, it cannot see what a given page actually puts behind
// a control".
//
// That is not a theoretical gap. The Cockpit's hero eyebrow scored 6.19:1 by
// token arithmetic, because the only background-color anywhere up its ancestor
// chain belongs to the card UNDERNEATH the mesh. Off the rendered canvas, at
// the coordinates the glyphs actually occupy, it measured 4.03 light and 3.24
// dark — at 11px/600, where no large-text exemption applies. A gradient has no
// `background-color`. Nothing that reads the cascade can see what is behind the
// text, and every view in this redesign gets a mesh hero.
//
// So this walks the real routes, signed in, in both themes, and reads the
// pixels. The reading machinery is design/contrast-probe.mjs, shared with
// `node design/contrast.mjs` — that file has been wrong eight times, each fix
// recorded in its header, and a second implementation of it would be a ninth.
//
// ---------------------------------------------------------------------------
// WHY A SPEC AND NOT A SCRIPT
// ---------------------------------------------------------------------------
//
// Everything hard about pointing the probe at the APP rather than at a static
// mockup is already solved in this directory, and none of it is solved
// anywhere else:
//
//   * THE SERVER. playwright.config.ts's `webServer` starts `npm run dev` in
//     THIS directory with DATABASE_URL and COCKPIT_PGDATA blanked, so the store
//     is an in-memory PGlite seeded from db/seed.sql. The numbers on screen are
//     therefore the same on every run, which is what makes a ratio reproducible
//     — a gate that measures different text each time cannot be regression-
//     tested. A standalone script would have to reproduce that, and a script
//     that got it wrong would be measuring real client data.
//   * THE SESSION. Every route is gated. e2e/auth.setup.ts mints four session
//     cookies with the SDK's own `generateSessionCookie` and seeds the roles
//     through the app's own admin API; the `chromium` project hands this spec
//     the editor's jar. Inventing a second auth path for a contrast checker
//     would mean a second thing to keep working, for no gain.
//   * THE ROUTE LIST. e2e/routes.ts's ROUTE_NAMES is the suite's single model of
//     "what views exist". Sweeping THAT rather than a list of my own means a
//     seventh view is checked the day it is added, by the person who adds it,
//     without reading this file.
//
// IT BLOCKS, like the mockup gate it shares a probe with, and it was red on the
// day it landed — four distinct pairs, all `--c-text-muted` at 11px/600 and all
// within 0.6 of the line. That is an argument FOR blocking, not against. A gate
// whose first act is to find four real failures and then shrug at them has
// taught everyone who reads the run that it can be ignored, and the usual
// alternative — an allowlist of currently-accepted ratios — is how a gate
// becomes decoration. A reporting-only check on the shipping application, next
// to a blocking one on the mockups, would also have the priorities exactly
// backwards: nobody looks at the mockups.
//
// To make it advisory anyway, replace the final `expect(report).toEqual([])` in
// each sweep with a `console.warn`. One line, and please put the reason in the
// diff.
//
// WHAT IT COSTS, because a gate nobody runs is worse than no gate. MEASURED:
// 14s, 14s and 7s for the three tests on a quiet machine, 20s/18s/9s with five
// other agents compiling — call it 35-45 seconds against a suite that takes
// about thirteen minutes. It scores 959 pairs per theme to get there.
//
// It is that cheap because the two passes are asymmetric. The DOM pass is one
// `page.evaluate` per page and costs nothing; the expense is entirely the pixel
// pass, and that only photographs text the cheap pass has ALREADY failed and
// cannot settle from the cascade. A page with no mesh and no out-of-flow label
// costs one navigation.
//
// ---------------------------------------------------------------------------
// WHAT IT STILL CANNOT SEE, stated here rather than discovered later
// ---------------------------------------------------------------------------
//
//   * ANYTHING THAT NEEDS A CLICK. One load per route, no interaction. Open
//     dialogs, expanded drawers, hover and focus states, validation messages
//     and the empty/error states of every view are unvisited. `.ui-btn:hover`
//     is checked by the token test, which is exactly the division of labour:
//     that one can reach a state nothing has rendered, this one can see a
//     ground nothing has declared.
//   * A PAIR THE CASCADE FLATTERS. The out-of-flow rule photographs text whose
//     CASCADE reading already failed, so it removes phantoms; it cannot find a
//     failure that the (wrong) ancestor ground happened to score as a pass. A
//     Roadmap label that is dark-on-pale by the climb and dark-on-dark in
//     reality would be missed. Closing that means photographing every
//     out-of-flow line box rather than only the failing ones, which is a real
//     cost increase for an unmeasured yield — worth doing when there is a known
//     case, not before.
//   * ONE VIEWPORT. `devices['Desktop Chrome']`, 1280x720, because that is what
//     the rest of the suite asserts at. A mesh is defined in percentages so its
//     hot zones travel with the width, but where a given line of text lands in
//     one does not.
//   * TEXT DRAWN RATHER THAN LAID OUT. Canvas and SVG `fill` are not `color`;
//     an SVG `<text>` reports whatever `color` it inherited, which is not
//     necessarily the ink on screen.
//   * WHETHER THE SCREEN IS ANY GOOD. src/components/ui/primitiveContrast.node.test.ts
//     makes this point and it is worth repeating: a contrast gate catches one
//     class of error completely and is silent on the class that makes a design
//     unusable. Look at the page. Then scroll it.
//
// ---------------------------------------------------------------------------
// AND IT HAS A FIXTURE, WHICH IS NOT OPTIONAL
// ---------------------------------------------------------------------------
//
// Three of this probe's eight recorded bugs REPORTED A CLEAN SWEEP. A gate that
// returns zero because it is broken is worse than one that over-reports, and
// this one is more exposed than the mockup gate is: it also depends on a
// session, a seeded store and six navigations, any of which could silently
// leave it measuring a login redirect.
//
// Two defences, and they are different in kind:
//   1. e2e/contrast-selftest.html plants six failures and six passes and the
//      third test demands exactly those six, by name and by ratio. Every
//      expected value there was READ off a run, not computed — and all five of
//      the hand-computed guesses in the first draft of that list were wrong,
//      which is the same result design/mockups/_selftest.html got.
//   2. Each sweep asserts a FLOOR on how many pairs it scored. Six copies of a
//      redirect would clear "no failures" and fail that.

import type { Page } from '@playwright/test';
import { measure, formatFail, settle, type ContrastFail } from '../design/contrast-probe.mjs';
import { STORAGE_STATE } from './auth';
import { expect, gotoRoute, seedTlBoard, test, timelinesApi } from './fixtures';
import { ROUTE_NAMES, TIMELINES_SETTINGS_URL, TIMELINES_URL, type RouteName } from './routes';

type Theme = 'light' | 'dark';
const THEMES: readonly Theme[] = ['light', 'dark'];

/**
 * WAIT OUT THE PAGE'S OWN ENTRANCE BEFORE MEASURING. `<main>` fades in from
 * opacity 0 on every navigation (AppShell.css, `shell-fade-in`, --dur-3), and a
 * quarter switch remounts the hero under `.ui-enter`. `settle` waits a fixed
 * 300ms from when the test asks, not from when the animation starts, and a CSS
 * animation holds its first keyframe until the page paints a frame. On a busy
 * runner that frame came late: the probe read every glyph on the route at
 * opacity 0 and reported ink on identical ground, 1.00:1, for all of them
 * (roadmap on main 2026-12-18, roster on PR #46 2026-12-21; both green on
 * rerun of the same commit).
 *
 * These elements' own animations only, never `document.getAnimations()`: the
 * probe's `settle` records why a whole-document wait cost minutes. A cancelled
 * animation rejects `finished`; that also means it is no longer playing.
 *
 * A string, not a function, like frame.spec.ts's: this file compiles under
 * tsconfig.node.json, which has no DOM lib.
 */
async function entranceDone(page: Page): Promise<void> {
  await page.evaluate(`(async () => {
    const animations = Array.from(
      document.querySelectorAll('main.shell__content, .ui-enter'),
    ).flatMap((el) => el.getAnimations());
    await Promise.all(animations.map((a) => a.finished.catch(() => undefined)));
  })()`);
}

/**
 * The key app/theme-script.tsx reads before first paint.
 *
 * A THIRD COPY OF THIS STRING, and the other two are deliberate: that file's
 * header explains that one copy has to be an inline string in the document and
 * the other has to be the React state the toggle drives
 * (src/components/AppShell.tsx). This is the third, and `applyTheme` below
 * ASSERTS the attribute it produced — so if the key is ever renamed, this fails
 * naming the key rather than quietly measuring the light theme twice.
 */
const THEME_KEY = 'ufrm:theme';

/**
 * Put the app in a theme the way a returning user does, and prove it took.
 *
 * NOT `document.documentElement.dataset.theme = t`, which is what the mockup
 * gate does and is wrong here. A mockup is a static document; this app derives
 * the attribute twice — once in the pre-paint inline script and once in
 * AppShell's state — so a flip applied after load is a value React will
 * overwrite on its next render. Writing the stored preference before any script
 * runs means both derivations agree, which is the state a real user is in.
 *
 * AS A STRING, not a callback. tsconfig.node.json compiles e2e/ with no DOM lib
 * on purpose (its header argues the case: a spec drives a browser, it does not
 * run in one), so `localStorage` here would not compile. `addInitScript` taking
 * raw source is the honest way through that, rather than widening the project's
 * lib and handing `document` back to db/.
 */
async function applyTheme(page: Page, theme: Theme): Promise<void> {
  await page.addInitScript({
    content: `try { localStorage.setItem(${JSON.stringify(THEME_KEY)}, ${JSON.stringify(theme)}); } catch {}`,
  });
}

/**
 * The least this sweep must have SCORED for its verdict to mean anything.
 *
 * MEASURED, THEN CUT WELL BELOW IT, and the gap is the point: this is not a
 * coverage target, it is a tripwire for the sweep having measured the wrong
 * thing entirely. A real run scores 1188 pairs per theme (cockpit 189,
 * capacity 437 [now the `roster` view of the Team page, at `/?view=roster`], demand 142, roadmap 38, contract 148, data 234); six copies of
 * a login redirect or an error boundary would score a few dozen between them.
 * Pinning this at 1188 would turn a tripwire into a brittle assertion about
 * how much text the app happens to render this week, which is a different
 * test and a worse one — the figure was 810 when this file was written, and
 * every one of the four views that landed since moved it.
 *
 * AND THE TRIPWIRE DID NOT CATCH THE THING IT WAS SHAPED LIKE. For a while
 * this sweep was scoring ZERO pairs and failing before the assertion below
 * could run, because `data`'s landmark in e2e/fixtures.ts named an <h1> that
 * view had stopped rendering — `gotoRoute` threw on the sixth navigation and
 * the error read "the landmark is not visible", not "the gate cannot see a
 * route". A floor defends against a sweep that measures the WRONG thing; it
 * is silent about a sweep that never finishes. That is the same lesson as the
 * three green-because-broken runs this header already records, one layer out.
 */
const PAIRS_FLOOR = 300;

/**
 * No exemption selector, and that is a decision rather than an omission.
 *
 * The mockup gate passes Carbon's two screen-reader class names. This app hides
 * its live region, its save-status detail and the heatmap's spoken cell
 * summaries with `clip-path: inset(50%)` (src/components/AppShell.css), and the
 * probe READS the computed clip rather than matching any of those names — so a
 * fourth selector added to that rule is covered the moment it is written, and a
 * list here would have gone stale instead. The disabled exemption is read off
 * the attribute, in the probe, for every caller.
 */
const EXEMPT = null;

/** One route's findings, kept whole so the report can name where each came from. */
interface RouteResult {
  readonly route: RouteName;
  readonly fails: readonly ContrastFail[];
  readonly checked: number;
}

test.describe('every rendered pixel behind every glyph', () => {
  for (const theme of THEMES) {
    test(`no text fails WCAG 1.4.3 anywhere in the app, in ${theme}`, async ({ page }) => {
      await applyTheme(page, theme);

      const results: RouteResult[] = [];
      for (const route of ROUTE_NAMES) {
        // The app's own navigation and the suite's own landmark. A route that
        // redirected to the gate would fail HERE, with the landmark named,
        // rather than passing as a page with nothing on it.
        await gotoRoute(page, route);
        // AND THE THEME ACTUALLY TOOK. `applyTheme` writes a preference; this
        // is the only check that the app read it. Without this the dark sweep
        // could be a second light sweep and would look exactly as green.
        await expect(
          page.locator('html'),
          `the app should have read ${THEME_KEY} and rendered ${theme}`,
        ).toHaveAttribute('data-theme', theme);

        // Financials settings opens with every panel folded to its header. The
        // bodies are where the inputs and tables are, so open them all: a
        // sweep that measured six headers would be green and blind.
        if (route === 'data') {
          await page.getByRole('button', { name: 'Expand all' }).click();
          await expect(page.getByRole('spinbutton').first()).toBeVisible();
        }

        // Fonts, and the 70ms colour transitions a theme carries — the probe's
        // own header records measuring an INTERPOLATED link colour by reading
        // in the same tick as the flip. Shared, so both gates wait the same.
        await entranceDone(page);
        await settle(page);

        const { fails, checked } = await measure(page, { exempt: EXEMPT });
        results.push({ route, fails, checked });
      }

      const scored = results.reduce((sum, r) => sum + r.checked, 0);
      // PRINTED EVEN WHEN IT PASSES, which is the point. A green contrast gate
      // is indistinguishable from a dead one unless it says how much it looked
      // at, and three of this probe's recorded bugs were green.
      console.log(
        `contrast · ${theme}: ${scored} pairs scored across ${ROUTE_NAMES.length} routes ` +
          `(${results.map((r) => `${r.route} ${r.checked}`).join(', ')})`,
      );
      expect(
        scored,
        `the ${theme} sweep scored only ${scored} pairs across ${ROUTE_NAMES.length} routes. ` +
          'That is too few for "no failures" to mean anything — suspect the session, the ' +
          'seed, or a route that is rendering an error boundary.',
      ).toBeGreaterThan(PAIRS_FLOOR);

      const report = results.flatMap((r) =>
        r.fails.map((f) => `${r.route} · ${theme}  ${formatFail(f)}`),
      );
      expect(report, `failing pairs in ${theme}, worst first`).toEqual([]);
    });
  }

  // THE TIMELINES PAGES, OPTED IN BESIDE THE COCKPIT ROUTES BUT NOT INSIDE THEIR LOOP.
  //
  // `ROUTE_NAMES` is deliberately the cockpit's (e2e/routes.ts keeps Timelines out of
  // it: every role-matrix spec iterates that list asserting what each COCKPIT role
  // sees). It also cannot be walked by this project's default session, the cockpit
  // editor, who holds no Timelines grant and would be shown the refusal page 13
  // times. So Timelines gets its own sweep, signed in as the admin, over a SEEDED
  // board: an empty board paints a dozen words and would pass anything.
  //
  // THE ROUTES ARE THE SURFACES, NOT EVERY URL: the list, the board in split and
  // table view (the Gantt bars, the status chips, the dependency badges and the
  // today flag are only there in split), the activity feed, the People page and the
  // portfolio. The item drawer is opened on the split page because it is a modal
  // layer with its own backdrop, which is exactly where a pixel measurement and a
  // cascade measurement disagree.
  test.describe('the Timelines pages', () => {
    test.use({ storageState: STORAGE_STATE.admin });
    const TIMELINES_PAIRS_FLOOR = 150;

    for (const theme of THEMES) {
      test(`no Timelines text fails WCAG 1.4.3, in ${theme}`, async ({
        page,
        playwright,
        baseURL,
      }) => {
        const api = await timelinesApi(playwright, baseURL as string, 'admin');
        const board = await seedTlBoard(
          api,
          `Harbour Contrast ${theme} ${Date.now().toString(36)}`,
        );
        await applyTheme(page, theme);

        const surfaces: { name: string; path: string; ready: () => Promise<void> }[] = [
          {
            name: 'list',
            path: TIMELINES_URL,
            ready: () => expect(page.getByRole('table', { name: 'Boards' })).toBeVisible(),
          },
          {
            name: 'board',
            path: `${TIMELINES_URL}/${board.id}`,
            ready: () => expect(page.locator('[data-bar-id]').first()).toBeVisible(),
          },
          {
            name: 'board-table',
            path: `${TIMELINES_URL}/${board.id}?view=table`,
            ready: () => expect(page.getByRole('treegrid')).toBeVisible(),
          },
          {
            name: 'activity',
            path: `${TIMELINES_URL}/${board.id}/activity`,
            ready: () => expect(page.getByRole('heading', { level: 1 })).toBeVisible(),
          },
          {
            name: 'settings',
            path: TIMELINES_SETTINGS_URL,
            ready: () => expect(page.getByRole('heading', { level: 1 })).toBeVisible(),
          },
          {
            name: 'portfolio',
            path: `${TIMELINES_URL}?view=portfolio`,
            ready: () =>
              expect(page.getByRole('tab', { name: 'Portfolio' })).toHaveAttribute(
                'aria-selected',
                'true',
              ),
          },
        ];

        const results: { name: string; fails: readonly ContrastFail[]; checked: number }[] = [];
        for (const surface of surfaces) {
          await page.goto(surface.path);
          await surface.ready();
          await expect(
            page.locator('html'),
            `the app should have read ${THEME_KEY} and rendered ${theme}`,
          ).toHaveAttribute('data-theme', theme);
          await page.waitForLoadState('networkidle');
          await entranceDone(page);
          await settle(page);
          const { fails, checked } = await measure(page, { exempt: EXEMPT });
          results.push({ name: surface.name, fails, checked });
        }

        // The drawer, on the split board.
        await page.goto(`${TIMELINES_URL}/${board.id}`);
        await page.locator(`[data-bar-id="${board.rows.handover}"]`).focus();
        await page.keyboard.press('Enter');
        await expect(page.getByRole('dialog', { name: 'Item details' })).toBeVisible();
        await entranceDone(page);
        await settle(page);
        const drawer = await measure(page, { exempt: EXEMPT });
        // ONLY THE DIALOG'S OWN TEXT COUNTS HERE. The modal drawer sits over the board, and
        // the probe reads the board's glyphs behind it as ink on identical ink (1.00:1). The
        // same text is already scored, unobscured, by the board surfaces above, so a hit that
        // is not inside the <dialog> is an occlusion artefact, not a finding.
        const dialogText = await page.getByRole('dialog', { name: 'Item details' }).innerText();
        results.push({
          name: 'drawer',
          fails: drawer.fails.filter((f) => dialogText.includes(f.text) && !/\btl-bar/.test(f.cls)),
          checked: drawer.checked,
        });

        const scored = results.reduce((sum, r) => sum + r.checked, 0);
        console.log(
          `contrast · timelines · ${theme}: ${scored} pairs scored (${results
            .map((r) => `${r.name} ${r.checked}`)
            .join(', ')})`,
        );
        expect(
          scored,
          `the ${theme} Timelines sweep scored only ${scored} pairs; suspect an error boundary or a refusal page`,
        ).toBeGreaterThan(TIMELINES_PAIRS_FLOOR);

        const report = results.flatMap((r) =>
          r.fails.map((f) => `${r.name} · ${theme}  ${formatFail(f)}`),
        );
        expect(report, `failing Timelines pairs in ${theme}, worst first`).toEqual([]);
      });
    }
  });

  // THE STATUS HUES (RQ-0006) ARE NON-TEXT, WCAG 1.4.11: 3:1.
  //
  // The sweep above scores text, and a bar or a status icon is not text. Colour by:
  // Status (the default) paints every bar, bracket, milestone and table status icon in
  // one of four hues, so each is measured here against every row ground design.md §2.2
  // names (surface, surface-2, hover, selected, weekend), plus the In progress / On
  // hold track a fill sits on. The hues alias checked group tokens in tokens.css; this is the
  // check that the alias still points at a passing value after anyone edits either.
  //
  // RESOLVED BY THE BROWSER, NOT BY HAND. Each token is painted into a 1x1 canvas and
  // read back, so light-dark() and color-mix() resolve exactly as they do on the bar.
  test.describe('the Timelines status hues', () => {
    test.use({ storageState: STORAGE_STATE.admin });

    for (const theme of THEMES) {
      test(`every status hue clears 3:1 on every row ground, in ${theme}`, async ({
        page,
        playwright,
        baseURL,
      }) => {
        const api = await timelinesApi(playwright, baseURL as string, 'admin');
        const board = await seedTlBoard(api, `Harbour Hues ${theme} ${Date.now().toString(36)}`);
        await applyTheme(page, theme);
        await page.goto(`${TIMELINES_URL}/${board.id}`);
        await expect(page.locator('[data-bar-id]').first()).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expect(page.locator('.tl-gantt__row[data-hue^="status-"]').first()).toBeAttached();

        const pairs = await page.evaluate<
          { hue: string; ground: string; ratio: number; fg: number[]; bg: number[] }[]
        >(`(() => {
          const host = document.querySelector('.tl-gantt');
          const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
          const rgb = (css) => {
            const el = document.createElement('span');
            el.style.color = css;
            host.appendChild(el);
            const c = getComputedStyle(el).color;
            el.remove();
            ctx.clearRect(0, 0, 1, 1);
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, 1, 1);
            ctx.fillStyle = c;
            ctx.fillRect(0, 0, 1, 1);
            return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)];
          };
          const lum = ([r, g, b]) => {
            const f = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
            return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
          };
          const ratio = (a, b) => {
            const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
            return (x + 0.05) / (y + 0.05);
          };
          const grounds = {
            surface: 'var(--c-surface)',
            hover: 'var(--tl-row-hover)',
            selected: 'var(--tl-row-selected)',
            surface2: 'var(--c-surface-2)',
            weekend: 'var(--tl-weekend)',
          };
          const out = [];
          for (const h of ['todo', 'prog', 'done', 'hold']) {
            const token = 'var(--tl-status-' + h + ')';
            const fg = rgb(token);
            const all = { ...grounds, track: 'color-mix(in srgb, ' + token + ' 22%, var(--c-surface))' };
            for (const [name, css] of Object.entries(all)) {
              const bg = rgb(css);
              out.push({ hue: h, ground: name, ratio: Math.round(ratio(fg, bg) * 100) / 100, fg, bg });
            }
          }
          return out;
        })()`);

        expect(pairs, 'four hues on six grounds').toHaveLength(24);
        // A dead probe reads every colour as the white it paints first.
        expect(new Set(pairs.map((p) => p.fg.join(','))).size, 'four distinct hues').toBe(4);
        console.log(
          `contrast · status hues · ${theme}: lowest ${Math.min(...pairs.map((p) => p.ratio))}`,
        );
        const fails = pairs
          .filter((p) => p.ratio < 3)
          .map((p) => `${p.hue} on ${p.ground}: ${p.ratio} (${p.fg} on ${p.bg})`);
        expect(fails, `status hues under 3:1 in ${theme}`).toEqual([]);
      });
    }
  });

  // THE GATE CHECKED AGAINST A FIXTURE WHOSE ANSWER IS KNOWN.
  //
  // Everything above can pass because the application is clean or because the
  // probe is dead, and those two look identical from here. This is the only
  // test in the file whose result does not depend on the app at all: six
  // planted failures, six planted passes, every number measured off a run.
  //
  // IT ASSERTS THE WHOLE SET, NOT A COUNT. A probe that found six different
  // pairs — the six PASS lines, say — would satisfy a count and would be
  // completely broken. e2e/contrast-selftest.html explains what each case is
  // defending; three of the twelve were added after this gate's first run
  // against the real app turned out to be five phantoms in eleven findings.
  test('the gate finds exactly the planted failures in its fixture', async ({ page }) => {
    await page.goto(new URL('./contrast-selftest.html', import.meta.url).href);
    await settle(page);

    const { fails, checked } = await measure(page, { exempt: EXEMPT });

    // Every text-bearing element in the fixture, minus the two WCAG exempts the
    // probe skips before scoring. If this drops, the fixture stopped loading
    // and the assertion below would be vacuously satisfiable.
    //
    // ALSO A MEASURED NUMBER. The hand count was wrong: the `.card` and `.over`
    // wrappers that hold only a child element have no text node of their own
    // and are never scored, which is correct and was not obvious.
    expect(checked, 'pairs scored in the fixture').toBe(11);

    // MEASURED, NOT COMPUTED, and every single one of the hand-computed
    // guesses this replaced was wrong. Read off a run of this gate against
    // this file; worst first, which is the order `measure` returns.
    expect(fails.map((f) => `${f.got.toFixed(2)}  ${f.text}`)).toEqual([
      '1.93  FAIL eyebrow on the hot mesh',
      '2.12  FAIL alpha ink on card',
      '2.13  FAIL ink dimmed by an ancestor',
      '2.28  FAIL label over a sibling',
      '2.35  FAIL plain ink on card',
      '2.62  FAIL input value',
    ]);

    // THE TWO THAT PROVE THE PIXEL PASS IS ALIVE, said again as names rather
    // than as absences in a list, because an absence is easy to read past.
    //
    // Both mesh lines are rejected identically by the gradient bound — same
    // worst stop, same ink weight, same size — and both `.over__label`s are
    // rejected identically by the ancestor climb, which can only see white.
    // Only a reading of the actual pixels under the glyphs tells either pair
    // apart. If either of these ever shows up as a failure, the screenshot pass
    // has stopped running and the gate is back to crying wolf on every hero and
    // every Roadmap bar in the app.
    const named = fails.map((f) => f.text);
    expect(named, 'the cool end of the mesh is a phantom, not a failure').not.toContain(
      'PASS eyebrow on the cool mesh',
    );
    expect(named, 'white on the indigo sibling is a phantom, not a failure').not.toContain(
      'PASS label over a sibling',
    );

    // AND BOTH REAL ONES CAME FROM A PIXEL RATHER THAN FROM THE CASCADE. The
    // ground printed for the sibling case settles it beyond doubt: #533afd is
    // the fill NEXT TO the label in the DOM, and no climb of its parents can
    // reach that colour.
    const hot = fails.find((f) => f.text.startsWith('FAIL eyebrow'));
    expect(hot?.onGradient, 'the mesh failure is read off the canvas').toBe(true);
    const sibling = fails.find((f) => f.text.startsWith('FAIL label'));
    expect(sibling?.onGradient, 'the sibling failure is read off the canvas').toBe(true);
    expect(sibling?.bg, 'and it is the sibling fill, not the white ancestor').toBe(
      'rgb(83, 58, 253)',
    );
  });
});
