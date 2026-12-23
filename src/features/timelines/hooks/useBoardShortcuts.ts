'use client';

// Runs shortcuts.ts on the document while a board is open. One listener, always
// calling the latest handlers (a ref, so the listener is attached once).
//
// KEYDOWN ON THE DOCUMENT, in the bubble phase, so a pane's own handler runs first
// and can claim a key with preventDefault; the resolver skips claimed events. A
// handled shortcut is preventDefault-ed here so the browser does not also act.
//
// NOTHING FIRES THROUGH A LAYER. While a dialog, the drawer or a menu is open the
// board behind it is not what the person is pointing at: Delete on the drawer's
// Close button deleted the selected row until this check. Highlighted text keeps
// Ctrl+C and Ctrl+X for the browser.

import { useEffect, useRef } from 'react';
import { isLayered, isTypingTarget, resolveShortcut } from './shortcuts';
import type { ShortcutAction, ShortcutContext } from './shortcuts';

export type ShortcutHandlers = Partial<Record<ShortcutAction, () => void>>;

export function useBoardShortcuts(handlers: ShortcutHandlers, ctx: ShortcutContext): void {
  const latest = useRef({ handlers, ctx });
  useEffect(() => {
    latest.current = { handlers, ctx };
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const { handlers: h, ctx: c } = latest.current;
      const action = resolveShortcut(
        {
          key: e.key,
          code: e.code,
          ctrlKey: e.ctrlKey,
          metaKey: e.metaKey,
          shiftKey: e.shiftKey,
          altKey: e.altKey,
          typing: isTypingTarget(e.target),
          defaultPrevented: e.defaultPrevented,
          layered: isLayered(e.target, document),
          textSelected: (window.getSelection()?.toString() ?? '') !== '',
        },
        c,
      );
      if (action === null) return;
      const run = h[action];
      if (!run) return;
      e.preventDefault();
      run();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);
}
