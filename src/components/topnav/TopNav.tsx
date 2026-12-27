'use client';

// THE ONE TOP BAR: wordmark · workspace switcher · the workspace's links · tools.
//
// Every shell renders this, so the cockpit pages, the Project Planning pages and
// /admin carry the same bar, built from the same markup. It used to be two
// copies (AppShell and TimelinesShell) kept identical by sharing classes; one
// component makes "identical" a fact rather than a discipline.
//
// THE SWITCHER SITS RIGHT AFTER THE WORDMARK and names the workspace you are in.
// It is a menu button (src/components/ui/Menu.tsx, the board switcher's pattern),
// portalled, so the bar still holds exactly ONE navigation landmark -- the authz
// specs reach for `getByRole('navigation')` in strict mode. With a single
// workspace open to this person it is a plain label: a menu of one is a control
// that does nothing. Choosing the other workspace opens the page last used there
// (workspaces.ts, `workspaceLanding`).
//
// THE TOOLS ARE ICONS, and that is the one place this product puts an action
// behind a picture. Theme, Administration and Sign out are each pressed a few
// times a week, each has an accessible name and a tooltip, and as words they were
// what pushed the section links onto a second row at 1280px. A SECTION never
// hides behind an icon (DESIGN.md, the gear that became "Data & Settings"); these
// are not sections.
//
// /admin BELONGS TO NEITHER WORKSPACE. There the switcher shows the workspace you
// came from and no link is current; the shield is.

import { useEffect, useSyncExternalStore, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Menu } from '@/components/ui/Menu';
import { MoonIcon, ShieldIcon, SignOutIcon, SunIcon } from '@/components/ui/icons';
import { clearLocalMirror } from '@/state/persistence';
import { currentTheme, serverTheme, subscribeTheme, toggleTheme } from './theme';
import {
  lastPageKey,
  visibleWorkspaces,
  WORKSPACE_LABEL,
  workspaceLanding,
  workspaceLinks,
  workspaceOf,
  type NavPerms,
  type WorkspaceId,
} from './workspaces';

const LAST_WORKSPACE_KEY = 'ufrm:workspace:last';

function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeLocal(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private mode or a full quota: the switcher falls back to first links.
  }
}

/** The workspace the bar shows on a path that belongs to none (/admin). */
function remembered(open: WorkspaceId[]): WorkspaceId | null {
  const last = readLocal(LAST_WORKSPACE_KEY);
  return open.find((ws) => ws === last) ?? open[0] ?? null;
}

const noopSubscribe = () => () => {};

export interface TopNavProps {
  perms: NavPerms;
  /** Status that belongs in the bar on some pages (the cockpit's SaveStatus). */
  status?: ReactNode;
}

export function TopNav({ perms, status }: TopNavProps) {
  const pathname = usePathname();
  const router = useRouter();
  const theme = useSyncExternalStore(subscribeTheme, currentTheme, serverTheme);

  const open = visibleWorkspaces(perms);
  const fromPath = workspaceOf(pathname);
  // On /admin the remembered workspace is read from localStorage, which the
  // server cannot see; the server snapshot is the first open one.
  const fallback = useSyncExternalStore(
    noopSubscribe,
    () => remembered(open),
    () => open[0] ?? null,
  );
  const ws: WorkspaceId | null = fromPath && open.includes(fromPath) ? fromPath : fallback;
  const links = ws ? workspaceLinks(ws, perms) : [];

  // Remember where each workspace was left, so switching back lands there.
  useEffect(() => {
    if (!fromPath) return;
    writeLocal(lastPageKey(fromPath), `${pathname}${window.location.search}`);
    writeLocal(LAST_WORKSPACE_KEY, fromPath);
  }, [pathname, fromPath]);

  const goTo = (target: WorkspaceId) => {
    const landing = workspaceLanding(target, perms, readLocal(lastPageKey(target)));
    if (landing) router.push(landing);
  };

  const label = ws ? WORKSPACE_LABEL[ws] : 'Unified Foundry';
  const home = links[0]?.to ?? '/';

  return (
    <header className="topnav panel">
      <Link href={home} className="topnav__brand">
        Unified <b>Foundry</b>
      </Link>

      {ws && open.length > 1 ? (
        <Menu
          className="topnav__workspace"
          label={`Workspace: ${label}`}
          triggerLabel={label}
          triggerTitle="Switch workspace"
          items={open.map((id) => ({
            kind: 'toggle' as const,
            id,
            label: WORKSPACE_LABEL[id],
            checked: id === ws,
            onSelect: () => {
              if (id !== ws) goTo(id);
            },
          }))}
        />
      ) : ws ? (
        <span className="topnav__workspace topnav__workspace--single">{label}</span>
      ) : null}

      <nav className="topnav__nav" aria-label={label}>
        <div className="topnav__cluster">
          {links.map((link) => (
            <Link
              key={link.to}
              href={link.to}
              className="topnav__link"
              data-text={link.label}
              aria-current={link.current(pathname)}
            >
              {link.label}
            </Link>
          ))}
        </div>
      </nav>

      <div className="topnav__tools">
        {status}
        <button
          type="button"
          className="topnav__icon"
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
          onClick={toggleTheme}
        >
          {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
        </button>
        {perms.admin ? (
          <Link
            href="/admin"
            className="topnav__icon"
            aria-label="Administration: who may open what"
            title="Administration"
            aria-current={pathname === '/admin' ? 'page' : undefined}
          >
            <ShieldIcon />
          </Link>
        ) : null}
        {/* A plain anchor: `/auth/logout` is an SDK route that answers a 302 to
            Auth0, not a page in this router, so `next/link` would ask it for an
            RSC payload it does not have. Any legacy local mirror held a copy of the
            cockpit's data; it is cleared first so the next person on this
            browser does not inherit it. */}
        <a
          href="/auth/logout"
          className="topnav__icon"
          aria-label="Sign out"
          title="Sign out"
          onClick={() => clearLocalMirror()}
        >
          <SignOutIcon />
        </a>
      </div>
    </header>
  );
}
