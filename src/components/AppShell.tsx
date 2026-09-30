'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { GearIcon } from './ui';
import { QuarterPicker } from './QuarterPicker';
import { Announcer } from './Announcer';
import { SaveStatus } from './SaveStatus';
import { announce } from './announce';
import { useSelectedQuarter } from '@/state/quarter';

type Theme = 'light' | 'dark';
const THEME_KEY = 'ufrm:theme';

// The same rule app/theme-script.tsx applies before first paint, so mounting
// never changes the palette — it only tells React which label the toggle wants.
function initialTheme(): Theme {
  const stored = localStorage.getItem(THEME_KEY);
  if (stored === 'light' || stored === 'dark') return stored;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
}

// Primary sections only. Data & Settings is intentionally absent here — it's an
// admin surface reached via the gear button on the right of the nav (see below).
const NAV: { to: string; label: string; end?: boolean }[] = [
  { to: '/', label: 'Cockpit', end: true },
  { to: '/capacity', label: 'Team Capacity' },
  { to: '/demand', label: 'Project Estimates' },
  { to: '/roadmap', label: 'Roadmap' },
  { to: '/contract', label: 'Contract & SOW' },
];

// The selected quarter only drives these views; elsewhere the picker is a quiet,
// non-interactive indicator (Contract shows every quarter; Data has no quarter).
const QUARTER_DRIVEN = new Set(['/', '/capacity', '/demand']);

// react-router's NavLink computed this for us. `end` meant "exact match"; the
// others matched a prefix, which matters the day one of these grows a child
// route. Cockpit is the only one that needs it today, since every path is a
// prefix of nothing but itself and '/' is a prefix of all of them.
function isActive(pathname: string, item: { to: string; end?: boolean }): boolean {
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
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const { selectedQuarter, setSelectedQuarter, availableQuarters } = useSelectedQuarter();
  const pathname = usePathname();
  const quarterActive = QUARTER_DRIVEN.has(pathname);

  useEffect(() => {
    applyTheme(theme);
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  // FOCUS ON NAVIGATION. Under the HashRouter these were not navigations at all,
  // so nothing had to move; they are real ones now, and a router that swaps the
  // whole page while focus stays on the link the user just left is how a
  // keyboard or screen-reader user loses their place. Moving it to <main> is
  // also what makes the skip-link above work: `href="#main"` scrolled to the
  // heading and left focus behind, because the target was not focusable.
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
    mainRef.current?.focus();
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

      {/* One cohesive top bar: brand · sections · quarter · admin · theme. */}
      <header className="topnav panel">
        <div className="topnav__brand">
          <span className="topnav__mark" aria-hidden="true" />
          <div className="topnav__brandtext">
            <strong>Unified Foundry</strong>
            <span>Resource &amp; Contract Cockpit</span>
          </div>
        </div>

        <nav className="topnav__nav" aria-label="Sections">
          {NAV.map((item) => (
            <Link
              key={item.to}
              href={item.to}
              className={`topnav__link${isActive(pathname, item) ? ' is-active' : ''}`}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="topnav__tools">
          <SaveStatus />
          <QuarterPicker
            value={selectedQuarter}
            options={availableQuarters}
            onChange={handleQuarterChange}
            disabled={!quarterActive}
          />
          <Link
            href="/data"
            className={`topnav__admin${pathname === '/data' ? ' is-active' : ''}`}
            aria-label="Data & Settings"
            title="Data &amp; Settings"
          >
            <GearIcon />
          </Link>
          {/* Text rather than an icon, unlike its neighbour: there is no
              established glyph for "manage who may use this", and a second
              unlabelled square beside the gear would read as a variant of it.
              Rendered only for an administrator -- see the prop's docblock for
              why that is a courtesy and not a control. */}
          {isAdmin ? (
            <Link
              href="/admin"
              className="topnav__link"
              aria-label="Administration: who may use this cockpit"
            >
              Admin
            </Link>
          ) : null}
          <button
            type="button"
            className="topnav__theme"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          >
            {theme === 'dark' ? 'Light' : 'Dark'}
          </button>
        </div>
      </header>

      <main className="shell__content" id="main" ref={mainRef} tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}
