'use client';

/**
 * A positioned popup for the table's menus and pickers: fixed to a trigger or a
 * point, flipped when it would leave the viewport, dismissed by Esc or a press
 * outside, focus handed back on close.
 *
 * INLINE IN THE TREE, PROMOTED TO THE TOP LAYER. The popup renders where it is
 * used, so it stays inside `.tl-root` and keeps the Timelines tokens and scoped
 * CSS. `popover="manual"` lifts it above sticky headers and overflow clipping
 * where the browser supports it; where it does not (jsdom, old engines) it is a
 * plain fixed box with a z-index, which is the same box without the promotion.
 * MANUAL, NOT AUTO: native light dismiss would close the popup when focus moves
 * into a nested popup (a calendar inside an editing cell), and would fight the
 * Esc ordering below.
 *
 * ESC CLOSES THE TOP LAYER ONLY (design.md section 9.3). A module stack records
 * open popups; the document-level capture listener hands Esc to the last one and
 * stops it there, so the grid underneath never sees that Esc.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

export type PopupAnchor = HTMLElement | { x: number; y: number };

export interface PopupProps {
  anchor: PopupAnchor;
  onClose(): void;
  role?: string;
  label?: string;
  className?: string;
  id?: string;
  /** Fixed width in px; otherwise the content decides. */
  width?: number;
  children: ReactNode;
}

const stack: symbol[] = [];

export function Popup({
  anchor,
  onClose,
  role,
  label,
  className,
  id,
  width,
  children,
}: PopupProps) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  const [opener] = useState<Element | null>(() =>
    typeof document === 'undefined' ? null : document.activeElement,
  );

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof el.showPopover === 'function') {
      try {
        el.showPopover();
      } catch {
        // Already open, or not connected: the fixed box still works.
      }
    }
    // FOCUS ENTERS AFTER SHOWING. React's autoFocus fires at commit, before
    // showPopover(), so on a hidden element it is lost. Children mark their
    // target with data-autofocus instead and the popup focuses it here.
    if (!el.contains(document.activeElement))
      el.querySelector<HTMLElement>('[data-autofocus]')?.focus({ preventScroll: true });
    const pr = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let x: number;
    let y: number;
    if (anchor instanceof HTMLElement) {
      const r = anchor.getBoundingClientRect();
      x = r.left;
      y = r.bottom + 4;
      if (y + pr.height > vh - 8 && r.top - 4 - pr.height >= 8) y = r.top - 4 - pr.height;
    } else {
      x = anchor.x;
      y = anchor.y;
      if (y + pr.height > vh - 8) y = Math.max(8, anchor.y - pr.height);
    }
    x = Math.max(8, Math.min(x, vw - pr.width - 8));
    y = Math.max(8, Math.min(y, vh - pr.height - 8));
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
  }, [anchor]);

  useEffect(() => {
    const token = Symbol('popup');
    stack.push(token);
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || stack[stack.length - 1] !== token) return;
      e.stopPropagation();
      e.preventDefault();
      closeRef.current();
    };
    const onDown = (e: PointerEvent): void => {
      if (stack[stack.length - 1] !== token) return;
      const t = e.target;
      if (!(t instanceof Node)) return;
      if (ref.current?.contains(t)) return;
      if (anchor instanceof HTMLElement && anchor.contains(t)) return;
      closeRef.current();
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onDown, true);
      const i = stack.indexOf(token);
      if (i >= 0) stack.splice(i, 1);
    };
  }, [anchor]);

  useEffect(() => {
    const el = ref.current;
    return () => {
      const ae = document.activeElement;
      if (opener instanceof HTMLElement && opener.isConnected) {
        if (!ae || ae === document.body || (el !== null && el.contains(ae))) opener.focus();
      }
    };
  }, [opener]);

  return (
    <div
      ref={ref}
      id={id}
      popover="manual"
      role={role}
      aria-label={label}
      className={`tl-popup${className ? ` ${className}` : ''}`}
      style={width ? { width } : undefined}
    >
      {children}
    </div>
  );
}
