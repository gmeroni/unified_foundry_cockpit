import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { CloseIcon } from './icons';

// Toasts: info and success auto-dismiss after AUTO_DISMISS_MS. Error toasts
// PERSIST until the user dismisses them (a failure must not vanish before it is
// read). Only the message text is a live region (role=alert for errors,
// role=status otherwise); the close buttons and icon sit outside it.

export type ToastTone = 'info' | 'success' | 'error';

export interface ToastItem {
  id: string;
  message: ReactNode;
  tone: ToastTone;
}

export interface ToastApi {
  show: (message: ReactNode, tone?: ToastTone) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

let counter = 0;
const nextId = () => `toast-${++counter}`;
const AUTO_DISMISS_MS = 3500;
const EXIT_MS = 180;

const TONE_PATHS: Record<ToastTone, string> = {
  // check
  success: 'M4 8.5l2.5 2.5L12 5',
  // exclamation
  error: 'M8 4v5M8 11.5v.5',
  // info dot + stem
  info: 'M8 7v5M8 4.5v.2',
};

function ToastIcon({ tone }: { tone: ToastTone }) {
  return (
    <svg
      className="ui-toast__icon"
      width="16"
      height="16"
      viewBox="0 0 16 16"
      aria-hidden="true"
      focusable="false"
    >
      <circle
        cx="8"
        cy="8"
        r="7"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        opacity="0.5"
      />
      <path
        d={TONE_PATHS[tone]}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [leaving, setLeaving] = useState<Set<string>>(new Set());
  const timers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const remove = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    setLeaving((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
  }, []);

  // Play the exit animation, then unmount after it finishes.
  const dismiss = useCallback(
    (id: string) => {
      const existing = timers.current.get(id);
      if (existing) clearTimeout(existing);
      setLeaving((prev) => new Set(prev).add(id));
      timers.current.set(
        id,
        setTimeout(() => remove(id), EXIT_MS),
      );
    },
    [remove],
  );

  useEffect(() => {
    const active = timers.current;
    return () => {
      active.forEach((timer) => clearTimeout(timer));
      active.clear();
    };
  }, []);

  const show = useCallback<ToastApi['show']>(
    (message, tone = 'info') => {
      const id = nextId();
      setToasts((prev) => [...prev, { id, message, tone }]);
      if (tone === 'error') return;
      timers.current.set(
        id,
        setTimeout(() => dismiss(id), AUTO_DISMISS_MS),
      );
    },
    [dismiss],
  );

  const api = useMemo<ToastApi>(() => ({ show }), [show]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="ui-toast__region">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`ui-toast panel ui-toast--${t.tone}${leaving.has(t.id) ? ' is-leaving' : ''}`}
          >
            <ToastIcon tone={t.tone} />
            <span className="ui-toast__msg" role={t.tone === 'error' ? 'alert' : 'status'}>
              {t.message}
            </span>
            <button
              type="button"
              className="ui-toast__close"
              aria-label="Dismiss notification"
              onClick={() => dismiss(t.id)}
            >
              <CloseIcon size={12} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

/* eslint-disable-next-line react-refresh/only-export-components --
   a context hook belongs beside its provider; splitting it into its own module
   to satisfy Fast Refresh would scatter one concept across two files. */
export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return ctx;
}

export default ToastProvider;
