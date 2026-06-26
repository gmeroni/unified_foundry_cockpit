import { useEffect, type ReactNode } from 'react';
import './ui.css';

export interface ModalProps {
  open: boolean;
  title?: ReactNode;
  onClose: () => void;
  children?: ReactNode;
  footer?: ReactNode;
  /** Disable closing on backdrop click / Escape (e.g. while saving). */
  dismissable?: boolean;
}

export function Modal({
  open,
  title,
  onClose,
  children,
  footer,
  dismissable = true,
}: ModalProps) {
  useEffect(() => {
    if (!open || !dismissable) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, dismissable, onClose]);

  if (!open) return null;

  return (
    <div
      className="ui-modal__backdrop"
      onMouseDown={(e) => {
        if (dismissable && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="ui-modal"
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : undefined}
      >
        {(title || dismissable) && (
          <div className="ui-modal__header">
            <div className="ui-modal__title">{title}</div>
            {dismissable && (
              <button
                type="button"
                className="ui-modal__close"
                aria-label="Close"
                onClick={onClose}
              >
                &times;
              </button>
            )}
          </div>
        )}
        <div className="ui-modal__body">{children}</div>
        {footer && <div className="ui-modal__footer">{footer}</div>}
      </div>
    </div>
  );
}

export default Modal;
