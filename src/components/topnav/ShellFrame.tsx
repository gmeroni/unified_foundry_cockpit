'use client';

// The page frame every shell shares: skip link, the live announcer, the top bar,
// and <main>, plus the NavPerms context for anything below that offers a link.
//
// FOCUS ON NAVIGATION. A client navigation swaps the page while focus stays on
// the link just left, which is how a keyboard or screen-reader user loses their
// place. Focus goes to the new page's <h1> (made programmatically focusable on
// the spot), so a screen reader announces the page's name; <main> is the
// fallback when a view has no heading yet. <main> stays focusable either way,
// which is what makes the skip link work.
//
// KEYED ON THE PATH, not on a "first render" flag. React 19 mounts every
// component twice in development, so a boolean latch is flipped by the first
// mount and focuses on the second -- moving focus into <main> on a plain page
// load, from where Tab skips the whole bar. The ref starts at the path this frame
// mounted on, so only a real path change moves focus.

import { useEffect, useRef, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { Announcer } from '@/components/Announcer';
import { NavPermsContext } from './navPerms';
import { TopNav } from './TopNav';
import type { NavPerms } from './workspaces';

export interface ShellFrameProps {
  perms: NavPerms;
  children: ReactNode;
  /** Status shown in the bar (the cockpit's SaveStatus). */
  status?: ReactNode;
  /** Extra classes on the root (`tl-root` for Project Planning's stylesheet). */
  className?: string;
  /** Extra classes on <main>. */
  mainClassName?: string;
}

export function ShellFrame({ perms, children, status, className, mainClassName }: ShellFrameProps) {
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
    <NavPermsContext.Provider value={perms}>
      <div className={['shell', className].filter(Boolean).join(' ')}>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <Announcer />
        <TopNav perms={perms} status={status} />
        <main
          className={['shell__content', mainClassName].filter(Boolean).join(' ')}
          id="main"
          ref={mainRef}
          tabIndex={-1}
        >
          {children}
        </main>
      </div>
    </NavPermsContext.Provider>
  );
}
