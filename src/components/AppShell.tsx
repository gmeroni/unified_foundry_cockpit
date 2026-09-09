'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { GearIcon } from './ui';
import { QuarterPicker } from './QuarterPicker';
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

export function AppShell({ children }: { children: ReactNode }) {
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

  return (
    <div className="shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>

      {/* One cohesive top bar: brand · sections · quarter · admin · theme. */}
      <header className="topnav glass">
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
          <QuarterPicker
            value={selectedQuarter}
            options={availableQuarters}
            onChange={setSelectedQuarter}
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
