'use client';

// A button that opens a small panel next to it: the Filters popover, Go to date,
// Save baseline, the selection bar's Shift dates. One primitive so each of them
// gets the same keyboard and dismissal rules.
//
// INLINE IN THE TREE, PROMOTED TO THE TOP LAYER (`popover="manual"`), so the panel
// stays under `.tl-root` and keeps the module's tokens and scoped CSS while still
// rising above the sticky headers and the scroller's clipping. Where the Popover
// API is missing (jsdom, old engines) it is a fixed box with a z-index.
//
// MANUAL, NOT AUTO: native light dismiss would close the panel when focus moves
// into a nested popup (a calendar inside Go to date). Dismissal is explicit: Esc,
// a press outside, or the panel's own controls calling `close()`. Esc closes this
// panel only and stops there, so a surrounding dialog or the grid never sees it.
//
// FOCUS GOES BACK to the trigger on close, and the panel is positioned from the
// trigger's rectangle when it opens (computed geometry, the one allowed inline
// style).

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';

export interface ToolPopoverProps {
  /** Trigger content; the button's accessible name is `label`. */
  trigger: ReactNode;
  label: string;
  title?: string;
  /** Panel content; a function receives `close`. Mounted only while open. */
  children: ReactNode | ((close: () => void) => ReactNode);
  triggerClassName?: string;
  panelLabel?: string;
  align?: 'start' | 'end';
  /** Placement above the trigger (the selection bar sits at the bottom). */
  placement?: 'below' | 'above';
  disabled?: boolean;
  /** Pressed state for toggle-like triggers (filters active). */
  active?: boolean;
  width?: number;
}

export function ToolPopover({
  trigger,
  label,
  title,
  children,
  triggerClassName = 'ui-btn ui-btn--secondary ui-btn--sm',
  panelLabel,
  align = 'start',
  placement = 'below',
  disabled = false,
  active = false,
  width,
}: ToolPopoverProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<CSSProperties | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const id = useId();

  // CLOSE RETURNS FOCUS through an effect on a counter, not by touching the ref
  // here: `close` is handed to render-prop children, and a function that reads a
  // ref must not be passed down during render.
  const [focusBack, setFocusBack] = useState(0);
  const close = () => {
    setOpen(false);
    setFocusBack((n) => n + 1);
  };
  useEffect(() => {
    if (focusBack > 0) triggerRef.current?.focus();
  }, [focusBack]);

  // POSITION IS MEASURED IN THE CLICK, an event handler, so no effect has to write
  // state: the trigger's rectangle is known exactly when the person opens it.
  const toggle = () => {
    if (open) return setOpen(false);
    const t = triggerRef.current;
    if (t) {
      const r = t.getBoundingClientRect();
      const style: CSSProperties = { position: 'fixed' };
      if (placement === 'above') style.bottom = Math.max(8, window.innerHeight - r.top + 8);
      else style.top = r.bottom + 8;
      if (align === 'end') style.right = Math.max(8, window.innerWidth - r.right);
      else style.left = Math.min(r.left, Math.max(8, window.innerWidth - (width ?? 320) - 8));
      setPos(style);
    }
    setOpen(true);
  };

  useLayoutEffect(() => {
    if (!open) return;
    const el = panelRef.current;
    if (el && typeof el.showPopover === 'function' && !el.matches(':popover-open')) {
      try {
        el.showPopover();
      } catch {
        // Not connected yet; the fixed box still shows.
      }
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    };
    const onDown = (e: PointerEvent) => {
      const n = e.target as Node;
      if (panelRef.current?.contains(n) || triggerRef.current?.contains(n)) return;
      setOpen(false);
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onDown, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const first = panelRef.current?.querySelector<HTMLElement>(
      'input:not([disabled]), button:not([disabled]), select:not([disabled]), [tabindex="0"]',
    );
    first?.focus();
  }, [open]);

  return (
    <span className="tl-popwrap">
      <button
        ref={triggerRef}
        type="button"
        className={triggerClassName}
        aria-label={label}
        title={title ?? label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        data-active={active || undefined}
        disabled={disabled}
        onClick={toggle}
      >
        {trigger}
      </button>
      {open ? (
        <div
          ref={panelRef}
          id={id}
          popover="manual"
          role="dialog"
          aria-label={panelLabel ?? label}
          className="tl-popover"
          style={{ ...pos, width }}
        >
          {typeof children === 'function' ? children(close) : children}
        </div>
      ) : null}
    </span>
  );
}
