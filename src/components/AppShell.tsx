'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { QuarterPicker } from './QuarterPicker';
import { Announcer } from './Announcer';
import { SaveStatus } from './SaveStatus';
import { announce } from './announce';
import { useSelectedQuarter } from '@/state/quarter';
import { clearLocalMirror } from '@/state/persistence';

// THREE STATES, NOT TWO. 'system' is the absence of a stored choice and of the
// data-theme attribute: tokens.css's `prefers-color-scheme` block then styles
// the page, live, so a user whose OS flips at sunset follows it. A two-state
// toggle wrote the OS value into storage on the first visit and pinned the app
// to it with no way back.
type ThemePref = 'system' | 'light' | 'dark';
const THEME_KEY = 'ufrm:theme';
const THEME_OPTIONS: { value: ThemePref; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

// The same rule app/theme-script.tsx applies before first paint: only an
// explicit stored choice counts.
function initialTheme(): ThemePref {
  const stored = localStorage.getItem(THEME_KEY);
  return stored === 'light' || stored === 'dark' ? stored : 'system';
}

function applyTheme(pref: ThemePref): void {
  if (pref === 'system') {
    delete document.documentElement.dataset.theme;
    localStorage.removeItem(THEME_KEY);
  } else {
    document.documentElement.dataset.theme = pref;
    localStorage.setItem(THEME_KEY, pref);
  }
}

type NavItem = { to: string; label: string; end?: boolean };

/**
 * THE SECTIONS, IN TWO CLUSTERS, AND THE SPLIT IS THE QUARTER.
 *
 * The flat list of five hid the one fact a reader needs before they trust a
 * figure: whether what they are looking at is scoped to the quarter in the
 * picker. Three views are (every number on them is Q3.26's); three are not
 * (Roadmap is a fifteen-month horizon, Contract totals every quarter, Data has
 * no quarter at all).
 *
 * The old bar expressed that by rendering the picker DISABLED on the three that
 * do not use it — a dashed, greyed indicator sitting in the chrome of half the
 * product, saying "this control is here but refuses you". It is not refusing
 * anybody; it is irrelevant there. So the picker belongs to the first cluster
 * and renders with it, and the second cluster simply does not have one.
 *
 * DATA & SETTINGS JOINS THE LIST. It was a gear at the far right — an
 * unlabelled square, which is where an application puts a thing it would rather
 * you did not open. It holds the rate card, the SOW registry and the business
 * day calendar: three things that change what every other screen computes. It
 * is a section. Its accessible name is unchanged ("Data & Settings" was the
 * gear's aria-label and is now the link's text), which is why e2e/routes.ts
 * needed no edit.
 */
const QUARTER_NAV: NavItem[] = [
  { to: '/', label: 'Cockpit', end: true },
  { to: '/capacity', label: 'Team Capacity' },
  { to: '/demand', label: 'Project Estimates' },
];

const PORTFOLIO_NAV: NavItem[] = [
  { to: '/roadmap', label: 'Roadmap' },
  { to: '/contract', label: 'Contract & WOs' },
  { to: '/data', label: 'Data & Settings' },
];

const NAV: NavItem[] = [...QUARTER_NAV, ...PORTFOLIO_NAV];

/**
 * The views the selected quarter scopes.
 *
 * DERIVED FROM THE CLUSTER RATHER THAN LISTED AGAIN. It used to be a second
 * hand-written set of the same three paths, which is a membership rule stated
 * twice — and src/views/Roadmap/index.tsx's header already cites this set by
 * name, so the two could have disagreed with nothing to notice.
 */
const QUARTER_DRIVEN = new Set(QUARTER_NAV.map((item) => item.to));

// react-router's NavLink computed this for us. `end` meant "exact match"; the
// others matched a prefix, which matters the day one of these grows a child
// route. Cockpit is the only one that needs it today, since every path is a
// prefix of nothing but itself and '/' is a prefix of all of them.
function isActive(pathname: string, item: NavItem): boolean {
  if (item.end) return pathname === item.to;
  return pathname === item.to || pathname.startsWith(`${item.to}/`);
}

/**
 * 'Q3.26' -> 'Q3 2026', for saying out loud.
 *
 * The key is a storage format that happens to be legible. A screen reader reads
 * it as "Q three point two six", which is a sequence of digits rather than a
 * date, and the quarter announcement is the one place where the difference
 * matters — a live region gets read once, in passing, with no chance to
 * re-inspect it. Left as-is anywhere the user can go back and look.
 *
 * Co-located rather than shared: it has exactly one caller. Everything else in
 * this file (initialTheme, applyTheme, isActive) is here on the same terms.
 */
function spokenQuarter(key: string): string {
  const m = /^Q([1-4])\.(\d{2})$/.exec(key);
  return m ? `Q${m[1]} 20${m[2]}` : key;
}

export function AppShell({
  children,
  isAdmin = false,
}: {
  children: ReactNode;
  /**
   * Whether to offer the Admin link.
   *
   * DEFAULTS TO FALSE, AND THE DEFAULT IS THE SAFE ONE. Every existing caller
   * of this component -- including src/components/AppShell.test.tsx -- gets no
   * link rather than a link, so a caller that forgets to thread the prop
   * under-offers rather than over-offers.
   *
   * IT IS A HINT AND NOT A CONTROL. `/admin` derives the answer for itself on
   * the server (app/admin/page.tsx, above its store read), so a reader who
   * flips this in devtools gets a link to a page that refuses them by name.
   * Hiding it is a courtesy to the other three roles, not a boundary.
   */
  isAdmin?: boolean;
}) {
  const [theme, setTheme] = useState<ThemePref>(initialTheme);
  const { selectedQuarter, setSelectedQuarter, availableQuarters } = useSelectedQuarter();
  const pathname = usePathname();
  const quarterActive = QUARTER_DRIVEN.has(pathname);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  // FOCUS ON NAVIGATION. Under the HashRouter these were not navigations at all,
  // so nothing had to move; they are real ones now, and a router that swaps the
  // whole page while focus stays on the link the user just left is how a
  // keyboard or screen-reader user loses their place. Focus goes to the page's
  // <h1> (made programmatically focusable on the spot), so a screen reader
  // announces the new page's name rather than "main"; <main> is the fallback
  // when a view has no heading yet. <main> stays focusable either way, which is
  // what makes the skip-link above work: `href="#main"` scrolled to the heading
  // and left focus behind, because the target was not focusable.
  // Keyed on the PATH, not on a "first render" flag. React 19 mounts every
  // component twice in development, so a boolean latch gets flipped by the first
  // mount and then focuses on the second — which moves focus into <main> on a
  // plain page load, and from there Tab skips the whole top nav. Comparing paths
  // is idempotent: the ref starts at the path this shell mounted on, so the only
  // thing that can move focus is the path actually changing.
  const mainRef = useRef<HTMLElement>(null);
  const focusedPath = useRef(pathname);
  useEffect(() => {
    if (focusedPath.current === pathname) return;
    focusedPath.current = pathname;
    const heading = mainRef.current?.querySelector<HTMLElement>('h1');
    if (heading) {
      heading.tabIndex = -1;
      heading.focus();
    } else {
      mainRef.current?.focus();
    }
  }, [pathname]);

  // ANNOUNCING THE QUARTER, and announcing it from HERE rather than from inside
  // QuarterPicker or the context. The picker knows the new key and nothing else;
  // the context cannot see which view is mounted. This is the only layer that
  // knows both, and "which view was just rewritten" is the whole content of the
  // announcement — the quarter re-scopes every number on the page, and a screen
  // reader is otherwise told nothing at all.
  //
  // Deliberately NOT an effect on `selectedQuarter`. The provider also resets
  // the selection during render when the planning horizon shifts under it
  // (state/quarter.tsx), and an effect would announce those too — a voice
  // reading out a quarter the user did not choose, with no action of theirs to
  // attach it to. Announcing from the handler means announcing exactly what the
  // user did.
  // `useCallback` because the prop it replaces was a stable `setSelectedQuarter`
  // straight out of the context, and swapping a stable prop for a fresh closure
  // is how a component that was cheap to re-render stops being. QuarterPicker is
  // not memo()d today, so this changes nothing today — it keeps the option open,
  // at the price the other thirty useCallbacks in this codebase already pay.
  const handleQuarterChange = useCallback(
    (q: string) => {
      setSelectedQuarter(q);
      const section = NAV.find((item) => isActive(pathname, item))?.label ?? 'This view';
      announce(`${spokenQuarter(q)} selected. ${section} updated.`);
    },
    [pathname, setSelectedQuarter],
  );

  return (
    <div className="shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <Announcer />

      {/* One bar: wordmark · two section clusters · quiet status · the picker ·
          theme. See AppShell.css for why the sections are plain text and why
          the picker is the single filled pill. */}
      <header className="topnav panel">
        {/* The wordmark is the home link. It was a decorative gradient square
            plus two lines of prose, which is a logo and a tagline — marketing
            furniture, in the one strip of chrome that is on screen all day.
            Two words, the second in the brand indigo, is Stripi's own mark. */}
        <Link href="/" className="topnav__brand">
          Unified <b>Foundry</b>
        </Link>

        {/* ONE landmark holding two clusters. Splitting this into two <nav>
            elements would give `getByRole('navigation')` two matches and fail
            three authz specs in strict mode — see AppShell.css. */}
        <nav className="topnav__nav" aria-label="Sections">
          <div className="topnav__cluster">
            {QUARTER_NAV.map((item) => (
              <Link
                key={item.to}
                href={item.to}
                className="topnav__link"
                aria-current={isActive(pathname, item) ? 'page' : undefined}
              >
                {item.label}
              </Link>
            ))}
            {/* The picker travels WITH the cluster it scopes, so it is beside
                the three views it drives rather than parked in the chrome of
                all six. Rendered only there: on Roadmap, Contract and Data it
                is absent, not disabled. A greyed control is a promise that
                something could be enabled, and nothing can. */}
            {quarterActive ? (
              <QuarterPicker
                value={selectedQuarter}
                options={availableQuarters}
                onChange={handleQuarterChange}
              />
            ) : null}
          </div>

          <span className="topnav__seam" aria-hidden="true" />

          <div className="topnav__cluster">
            {PORTFOLIO_NAV.map((item) => (
              <Link
                key={item.to}
                href={item.to}
                className="topnav__link"
                aria-current={isActive(pathname, item) ? 'page' : undefined}
              >
                {item.label}
              </Link>
            ))}
          </div>
        </nav>

        <div className="topnav__tools">
          <SaveStatus />
          {/* Rendered only for an administrator -- see the prop's docblock for
              why that is a courtesy and not a control. It stays out of the
              section clusters on purpose: it is not a view of this product's
              data, it is who may open the product. */}
          {isAdmin ? (
            <Link
              href="/admin"
              className="topnav__link"
              aria-label="Administration: who may use this cockpit"
            >
              Admin
            </Link>
          ) : null}
          {/* ONE NATIVE SELECT, NOT THREE BUTTONS. Three-state needs three
              choices, and three pill buttons plus Sign out wrapped the bar onto
              a second row on the Cockpit at 1280px. A select costs one control's
              width, keeps the keyboard model the platform gives it, and shows the
              current choice as its text. */}
          <label className="sr-live" htmlFor="topnav-theme">
            Theme
          </label>
          <select
            id="topnav-theme"
            className="topnav__theme"
            value={theme}
            onChange={(e) => setTheme(e.target.value as ThemePref)}
          >
            {THEME_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          {/* A plain anchor: `/auth/logout` is an SDK route that answers a 302
              to Auth0, not a page in this router, so `next/link` would ask it
              for an RSC payload it does not have. The local mirror holds a copy
              of the client's data; it is cleared first so the next person on
              this browser does not inherit it. */}
          <a href="/auth/logout" className="topnav__link" onClick={() => clearLocalMirror()}>
            Sign out
          </a>
        </div>
      </header>

      <main className="shell__content" id="main" ref={mainRef} tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}
