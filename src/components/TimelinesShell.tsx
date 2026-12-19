'use client';

// The Timelines top bar and page frame (design.md §3.1): the cockpit's `.topnav`
// bar, pixel for pixel, carrying navigation only. No save state and no board
// controls live here; the board header owns those.
//
// THE COCKPIT'S CLASSES AND MARKUP, A SECOND COMPONENT. AppShell is wired to the
// cockpit's section list, its SaveStatus (which reads cockpit persistence events)
// and its quarter scope; Timelines needs none of them. Copying the markup shape
// rather than parameterising AppShell keeps the cockpit shell untouched, and the
// two bars stay identical because they share every class.
//
// ONE <nav>. A breadcrumb would be a second landmark and is not used. "Boards" is
// `aria-current="page"` on /timelines itself and `aria-current="location"` on a
// board's pages (the board is inside Boards, not Boards itself).
//
// THE LINKS FOLLOW THE ROLE, AS A HINT. People shows for writers, Cockpit only
// when the cockpit role is at least viewer. Both are courtesies: /timelines/people
// and / each re-check on the server, so a flipped prop gets a refusal, not data.

import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Announcer } from './Announcer';
import { clearLocalMirror } from '@/state/persistence';

type ThemePref = 'system' | 'light' | 'dark';
const THEME_KEY = 'ufrm:theme';
const THEME_OPTIONS: { value: ThemePref; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

const themeListeners = new Set<() => void>();

function subscribeTheme(listener: () => void): () => void {
  themeListeners.add(listener);
  return () => {
    themeListeners.delete(listener);
  };
}

function chooseTheme(pref: ThemePref): void {
  applyTheme(pref);
  themeListeners.forEach((listener) => listener());
}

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

/** The `aria-current` value of the Boards link for a pathname. */
function boardsCurrent(pathname: string): 'page' | 'location' | undefined {
  if (pathname === '/timelines') return 'page';
  if (pathname === '/timelines/people') return undefined;
  return pathname.startsWith('/timelines/') ? 'location' : undefined;
}

export interface TimelinesShellProps {
  children: ReactNode;
  /** The person holds write on Timelines: People is offered. */
  canWrite: boolean;
  /** The cockpit role is at least viewer: the Cockpit link is offered. */
  canReadCockpit: boolean;
}

export function TimelinesShell({ children, canWrite, canReadCockpit }: TimelinesShellProps) {
  // READ THROUGH useSyncExternalStore, NOT A LAZY useState INITIALISER. This shell is
  // server-rendered (AppShell loads with ssr:false, which is why it can read localStorage
  // up front), and `localStorage.getItem` in the initialiser threw "localStorage is not
  // defined", so every Timelines page answered 500 before the client recovered. The
  // server snapshot is 'system'; the client re-reads after hydration.
  const theme = useSyncExternalStore(subscribeTheme, initialTheme, () => 'system' as ThemePref);
  const pathname = usePathname();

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

  return (
    <div className="shell tl-root">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <Announcer />

      <header className="topnav panel">
        <Link href="/timelines" className="topnav__brand">
          Unified <b>Foundry</b>
        </Link>

        <nav className="topnav__nav" aria-label="Timelines">
          <div className="topnav__cluster">
            <Link
              href="/timelines"
              className="topnav__link"
              data-text="Boards"
              aria-current={boardsCurrent(pathname)}
            >
              Boards
            </Link>
            {canWrite ? (
              <Link
                href="/timelines/people"
                className="topnav__link"
                data-text="People"
                aria-current={pathname === '/timelines/people' ? 'page' : undefined}
              >
                People
              </Link>
            ) : null}
          </div>
        </nav>

        <div className="topnav__tools">
          {canReadCockpit ? (
            <Link href="/" className="topnav__link">
              Cockpit
            </Link>
          ) : null}
          <label className="sr-live" htmlFor="topnav-theme">
            Theme
          </label>
          <select
            id="topnav-theme"
            className="topnav__theme"
            value={theme}
            onChange={(e) => chooseTheme(e.target.value as ThemePref)}
          >
            {THEME_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <a href="/auth/logout" className="topnav__link" onClick={() => clearLocalMirror()}>
            Sign out
          </a>
        </div>
      </header>

      <main className="shell__content tl-main" id="main" ref={mainRef} tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}
