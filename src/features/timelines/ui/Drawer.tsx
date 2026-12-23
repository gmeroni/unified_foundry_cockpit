'use client';

// The Timelines right-docked drawer: a native <dialog> opened with showModal().
// Used by the item panel and the commercial panel (design §6.1).
//
// THE PLATFORM DOES THE HARD PARTS. showModal() puts the dialog in the top layer,
// makes the page behind inert, traps Tab, reports Escape as a close request that
// closes the TOP layer only (a calendar popover inside closes first), and
// returns focus to the element that was focused when it opened. So there is no
// role, no aria-modal, no manual trap and no inert toggling here.
//
// LIGHT DISMISS IS `closedby="any"`, WITH THE POINTER-POSITION FALLBACK where the
// attribute is unsupported (Safari): a click whose target is the dialog itself
// and whose point lies outside its box is a click on the backdrop.
//
// SHOWMODAL MAY NOT EXIST (jsdom): the effect then sets `open` directly, which
// is enough for the tests to see the content.
//
// THE CLOSE BUTTON IS ALWAYS THERE: light dismiss and Escape are shortcuts,
// never the only way out.
//
// `open` IS THE SOURCE OF TRUTH. The dialog's own `close` event (Escape, backdrop,
// the button's dialog.close()) calls `onClose`; the parent then flips `open`.
// When the parent flips it first, the effect closes the dialog and the resulting
// `close` event is ignored because `open` is already false.

import { useEffect, useRef } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { CloseIcon } from '@/components/ui';

export interface DrawerProps {
  open: boolean;
  onClose(): void;
  /** The dialog's accessible name (the visible title is `title`). */
  label: string;
  /** Small muted line above the title: row id and path. */
  eyebrow?: ReactNode;
  /** Buttons placed before the close button (previous / next). */
  actions?: ReactNode;
  /** The h1. */
  title: ReactNode;
  /** Below the title, above the body (tabs). */
  subheader?: ReactNode;
  /** The `role="status"` line under the body. */
  status?: ReactNode;
  /** 'md' 480px (560 from 1920); 'lg' 640px (720 from 1920). */
  size?: 'md' | 'lg';
  className?: string;
  children: ReactNode;
  /** Called when the dialog has closed, to restore focus when the opener was replaced. */
  onClosed?: () => void;
}

export function Drawer({
  open,
  onClose,
  label,
  eyebrow,
  actions,
  title,
  subheader,
  status,
  size = 'md',
  className,
  children,
  onClosed,
}: DrawerProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const closeRef = useRef(onClose);
  const closedRef = useRef(onClosed);
  const openRef = useRef(open);

  useEffect(() => {
    closeRef.current = onClose;
    closedRef.current = onClosed;
    openRef.current = open;
  });

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    } else if (!open && dialog.open) {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    }
  }, [open]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const onNativeClose = () => {
      if (openRef.current) closeRef.current();
      closedRef.current?.();
    };
    dialog.addEventListener('close', onNativeClose);
    return () => dialog.removeEventListener('close', onNativeClose);
  }, []);

  const onClick = (e: MouseEvent<HTMLDialogElement>) => {
    if (typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype)
      return;
    const dialog = ref.current;
    if (!dialog || e.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    const inside =
      r.top <= e.clientY && e.clientY <= r.bottom && r.left <= e.clientX && e.clientX <= r.right;
    if (inside) return;
    if (typeof dialog.close === 'function') dialog.close();
    else closeRef.current();
  };

  const requestClose = () => {
    const dialog = ref.current;
    if (dialog && typeof dialog.close === 'function' && dialog.open) dialog.close();
    else closeRef.current();
  };

  const closedBy = { closedby: 'any' } as Record<string, string>;

  return (
    // The click handler is the light-dismiss fallback; the close button is the keyboard path.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={ref}
      className={`tl-drawer tl-drawer--${size}${className ? ` ${className}` : ''}`}
      aria-label={label}
      onClick={onClick}
      {...closedBy}
    >
      {open ? (
        <div className="tl-drawer__panel">
          <header className="tl-drawer__head">
            <div className="tl-drawer__eyebrow">{eyebrow}</div>
            <div className="tl-drawer__actions">
              {actions}
              <button
                type="button"
                className="tl-drawer__close"
                aria-label="Close"
                onClick={requestClose}
              >
                <CloseIcon />
              </button>
            </div>
          </header>
          <div className="tl-drawer__title">{title}</div>
          {subheader ? <div className="tl-drawer__sub">{subheader}</div> : null}
          <div className="tl-drawer__body">{children}</div>
          <div className="tl-drawer__status" role="status">
            {status}
          </div>
        </div>
      ) : null}
    </dialog>
  );
}
