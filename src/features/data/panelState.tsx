'use client';

// Which of this page's six panels are open, remembered, and how a link opens one.
//
// ALL CLOSED ON THE FIRST VISIT. The page was a screen-and-a-half of forms per
// panel; closed, it is six one-line summaries (Panel.tsx) that fit a screen and
// each state the fact you would have opened it for. What you open stays open: the
// set is kept in localStorage under `data:panels` as an array of panel ids.
//
// THE STORED VALUE IS UNTRUSTED. It is hand-editable, it survives a deploy that
// removes or renames a panel, and another tab may have written it. `parseOpen`
// keeps only strings that are ids in PANELS, once each, and a value that is not
// JSON, not an array, or unreadable is "nothing open" — never a throw during
// render, which would take the whole page down for a stale preference.
//
// A LINK TO A PANEL OPENS IT. `#wo` from Contracting's Gantt, the hero's "Fix the rate
// card", from an address bar or the back button must land on content, not on a
// closed header. The native anchor jump fires `hashchange` only when the hash
// CHANGES, so clicking `#rates` a second time (after closing it, hash unchanged)
// would do nothing; a capturing click listener on same-page `#id` links to a
// panel therefore opens, scrolls and rewrites the hash itself. Scrolling is
// smooth unless the reader asked for reduced motion.
//
// NO PROVIDER, NO COLLAPSE. A Panel rendered outside this provider (the DevOps
// conversion on /plans/settings, a test mounting one panel) is open and has no
// toggle: it is not one of a list, so there is nothing to put away.
//
// Restoring happens in the state initialiser, not in an effect, so a remembered
// panel is open on the first paint — Collapse animates only a CHANGE of `open`,
// and an effect would play an opening on every visit.

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { PANELS, type PanelId } from './dataModel';
import {
  PANELS_STORAGE_KEY,
  PanelsContext,
  isPanelId,
  parseOpen,
  usePanels,
  type PanelsApi,
} from './panelContext';

function readStored(): PanelId[] {
  try {
    return parseOpen(window.localStorage.getItem(PANELS_STORAGE_KEY));
  } catch {
    return [];
  }
}

function writeStored(open: PanelId[]): void {
  try {
    window.localStorage.setItem(PANELS_STORAGE_KEY, JSON.stringify(open));
  } catch {
    // Private mode or a full quota: the panels still work, they are just not remembered.
  }
}

function hashPanel(): PanelId | null {
  if (typeof window === 'undefined') return null;
  const id = window.location.hash.slice(1);
  return isPanelId(id) ? id : null;
}

function reducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function scrollToPanel(id: PanelId) {
  const el = document.getElementById(id);
  if (el && typeof el.scrollIntoView === 'function') {
    el.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
  }
}

export function PanelsProvider({
  summaries,
  children,
}: {
  summaries: Record<PanelId, string>;
  children: ReactNode;
}) {
  const [open, setOpen] = useState<PanelId[]>(() => {
    if (typeof window === 'undefined') return [];
    const stored = readStored();
    const linked = hashPanel();
    return linked && !stored.includes(linked) ? [...stored, linked] : stored;
  });

  const commit = useCallback((next: PanelId[]) => {
    setOpen(next);
    writeStored(next);
  }, []);

  const reveal = useCallback((id: PanelId) => {
    setOpen((cur) => {
      if (cur.includes(id)) return cur;
      const next = [...cur, id];
      writeStored(next);
      return next;
    });
    // After the commit, so the section is the height it is going to be.
    requestAnimationFrame(() => scrollToPanel(id));
  }, []);

  // Arriving on a `#panel` URL: open it (done above) and scroll to it.
  useEffect(() => {
    const linked = hashPanel();
    if (linked) scrollToPanel(linked);
  }, []);

  useEffect(() => {
    const onHash = () => {
      const id = hashPanel();
      if (id) reveal(id);
    };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href^="#"]');
      const id = a?.getAttribute('href')?.slice(1);
      if (!a || !isPanelId(id)) return;
      e.preventDefault();
      reveal(id);
      window.history.replaceState(null, '', `#${id}`);
    };
    window.addEventListener('hashchange', onHash);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('hashchange', onHash);
      document.removeEventListener('click', onClick, true);
    };
  }, [reveal]);

  const api = useMemo<PanelsApi>(
    () => ({
      isOpen: (id) => open.includes(id as PanelId),
      toggle: (id) => commit(open.includes(id) ? open.filter((o) => o !== id) : [...open, id]),
      expandAll: () => commit(PANELS.map((p) => p.id)),
      collapseAll: () => commit([]),
      summaries,
    }),
    [open, commit, summaries],
  );

  return <PanelsContext.Provider value={api}>{children}</PanelsContext.Provider>;
}

/** "Expand all · Collapse all", above the first panel. */
export function PanelsToolbar() {
  const api = usePanels();
  if (!api) return null;
  return (
    <div className="dpanels__all">
      <button type="button" className="dpanels__a" onClick={api.expandAll}>
        Expand all
      </button>
      <span aria-hidden="true">·</span>
      <button type="button" className="dpanels__a" onClick={api.collapseAll}>
        Collapse all
      </button>
    </div>
  );
}
