// A modal dialog on a native <dialog> opened with showModal(): the page behind
// is inert, Escape arrives as the `cancel` event, and the focus trap is the
// browser's. Where showModal does not exist (jsdom) it falls back to the `open`
// attribute plus the old Tab/Escape handling, so unit tests still run.
// It is PORTALLED TO `document.body`, which is the part that is load-bearing
// rather than tidy.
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
//
// THE EXIT. Closing keeps the <dialog> mounted for one short `is-closing` phase
// (ui.css plays opacity + an 8px drop, the scrim fades) and unmounts it when that
// animation ends, with a timer backstop. Keyframes on a class, not
// `@starting-style` + `transition-behavior: allow-discrete`: this component
// removes the element from the tree, so there is no display/overlay flip for a
// discrete transition to hold open, and the keyframes work in every browser the
// entrance already does. Where nothing animates (jsdom, no getAnimations) the
// phase is skipped and close is synchronous, as before.
//
// FOCUS RETURNS AFTER THE UNMOUNT, not at the moment `open` flips. While a
// showModal() dialog is up the page behind it is inert, and focus() on an inert
// element is a silent no-op; the old cleanup could return focus only because it
// ran in the same commit that removed the dialog.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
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

/** --dur-1 plus the backstop margin: the exit is --dur-1 (ui.css). */
const EXIT_FALLBACK_MS = 170;

function canAnimate(): boolean {
  return typeof Element !== 'undefined' && typeof Element.prototype.getAnimations === 'function';
}

function supportsShowModal(): boolean {
  return typeof HTMLDialogElement !== 'undefined' && 'showModal' in HTMLDialogElement.prototype;
}

export function Modal({ open, onClose, title, children, footer, className }: ModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);
  const needsFocusReturn = useRef(false);
  // `rendered` is whether the dialog is in the tree; `closing` is the exit phase.
  const [rendered, setRendered] = useState(open);
  const [closing, setClosing] = useState(false);
  const [prevOpen, setPrevOpen] = useState(open);

  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setRendered(true);
      setClosing(false);
    } else if (rendered && canAnimate()) {
      setClosing(true);
    } else {
      setRendered(false);
    }
  }

  const finishClose = () => {
    setClosing(false);
    setRendered(false);
  };

  useEffect(() => {
    if (!closing) return;
    const timer = setTimeout(() => {
      setClosing(false);
      setRendered(false);
    }, EXIT_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [closing]);

  const returnFocus = () => {
    if (!needsFocusReturn.current) return;
    needsFocusReturn.current = false;
    previouslyFocused.current?.focus();
  };

  // The dialog is gone from the tree: now the page behind it is live again.
  useEffect(() => {
    if (!rendered) returnFocus();
  });

  // Unmounted while still open (a route change under it): nothing else will.
  useEffect(
    () => () => {
      returnFocus();
    },
    [],
  );
  // The latest onClose, read at event time. The effect below depends on `open`
  // alone: a parent that re-renders with a new onClose must not run its cleanup
  // (which refocuses the opener) and steal focus from the modal's own fields.
  const onCloseRef = useRef(onClose);
  const titleId = useId();

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  const native = supportsShowModal();

  useEffect(() => {
    if (!open) return;

    // Reopened while its exit was still playing: focus is inside this dialog, and
    // the opener to return to is the one recorded the first time.
    const active = document.activeElement as HTMLElement | null;
    if (!dialogRef.current?.contains(active)) previouslyFocused.current = active;
    needsFocusReturn.current = true;
    const dialog = dialogRef.current;
    if (dialog && typeof dialog.showModal === 'function' && !dialog.open) dialog.showModal();
    panelRef.current?.focus();

    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    // Fallback only: a native modal dialog already traps Tab and reports
    // Escape as `cancel`.
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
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

    if (!native) document.addEventListener('keydown', onKeyDown);
    return () => {
      if (!native) document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = originalOverflow;
      // With an exit to play the dialog is still up and the page still inert;
      // the `rendered` effect returns focus once it is gone.
      if (!canAnimate()) returnFocus();
    };
  }, [open, native]);

  // A render-time check and not a mounted-after-effect flag: the repo's lint
  // forbids setState in an effect, and the flag would be answering a question
  // that cannot arise -- app/providers.tsx loads this tree with `ssr: false`,
  // so there is no server render to protect. The guard costs one comparison
  // and keeps that from being an assumption.
  if (!rendered || typeof document === 'undefined') return null;

  return createPortal(
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- click-out duplicates Close and Escape
    <dialog
      ref={dialogRef}
      className={closing ? 'ui-modal__backdrop is-closing' : 'ui-modal__backdrop'}
      inert={closing || undefined}
      // Without showModal the dialog is shown by the attribute alone.
      open={native ? undefined : true}
      aria-labelledby={title != null ? titleId : undefined}
      // Escape: the browser would close the dialog itself, behind React's back.
      // Hand the decision to the parent instead.
      onCancel={(e) => {
        e.preventDefault();
        onCloseRef.current();
      }}
      // Click-outside-to-close DUPLICATES the Close button and Escape. The
      // dialog fills the viewport, so a press on it (not its panel) is outside.
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        className={'ui-modal panel panel--raised' + (className ? ` ${className}` : '')}
        tabIndex={-1}
        onAnimationEnd={(e) => {
          if (closing && e.target === e.currentTarget) finishClose();
        }}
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
    </dialog>,
    document.body,
  );
}

export default Modal;
