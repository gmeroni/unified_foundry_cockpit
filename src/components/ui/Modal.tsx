// A modal dialog: focus trap, Escape, scroll lock, click-out — PORTALLED TO
// `document.body`, which is the part that is load-bearing rather than tidy.
//
// `.ui-modal__backdrop` is `position: fixed; inset: 0`, and every caller mounts
// this from inside the thing it is about — `ProjectCard` renders the duplicate,
// description and shift dialogs as its own children. `.project-card` carries
// `backdrop-filter: blur(18px) saturate(1.6)`, and a backdrop-filter makes an
// element the CONTAINING BLOCK for `position: fixed` descendants. So without
// the portal, `inset: 0` resolved to the CARD's box, not the viewport: measured
// at a 720px viewport, the backdrop spanned 198..866 and the dialog was centred
// inside THAT — so how far down the page the card happened to sit decided where
// the dialog appeared, and a tall enough one put its footer, and therefore its
// confirm button, below the fold with nothing scrollable to reach it.
// `max-height: calc(100vh - …)` could not save it, because the height was never
// the problem; the origin was.
//
// It bit the shift dialog first only because that one is the tallest. Nothing
// about it was specific to that dialog.
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CloseIcon } from './icons';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  /** Extra class on the panel, for per-modal overrides (width, opacity, …). */
  className?: string;
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Modal({ open, onClose, title, children, footer, className }: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    if (!open) return;

    previouslyFocused.current = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();

    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== 'Tab') return;

      const nodes = panelRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
      if (!nodes || nodes.length === 0) {
        e.preventDefault();
        return;
      }
      const list = Array.from(nodes);
      const first = list[0];
      const last = list[list.length - 1];
      const active = document.activeElement;

      if (e.shiftKey) {
        if (active === first || !panelRef.current?.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !panelRef.current?.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = originalOverflow;
      previouslyFocused.current?.focus();
    };
  }, [open, onClose]);

  // A render-time check and not a mounted-after-effect flag: the repo's lint
  // forbids setState in an effect, and the flag would be answering a question
  // that cannot arise -- app/providers.tsx loads this tree with `ssr: false`,
  // so there is no server render to protect. The guard costs one comparison
  // and keeps that from being an assumption.
  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="ui-modal__backdrop"
      // Click-outside-to-close DUPLICATES the Close button and Escape, so the
      // backdrop itself is decorative as far as assistive tech is concerned.
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        className={'ui-modal glass glass--strong' + (className ? ` ${className}` : '')}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title != null ? titleId : undefined}
        tabIndex={-1}
      >
        <div className="ui-modal__header">
          <div className="ui-modal__title" id={titleId}>
            {title}
          </div>
          <button type="button" className="ui-modal__close" aria-label="Close" onClick={onClose}>
            <CloseIcon />
          </button>
        </div>
        <div className="ui-modal__body">{children}</div>
        {footer && <div className="ui-modal__footer">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export default Modal;
