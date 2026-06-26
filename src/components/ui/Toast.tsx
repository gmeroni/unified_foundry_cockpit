import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import './ui.css';

export type ToastTone = 'default' | 'success' | 'error' | 'warn';

export interface ToastItem {
  id: string;
  message: ReactNode;
  tone: ToastTone;
}

export interface ToastApi {
  show: (message: ReactNode, tone?: ToastTone, durationMs?: number) => void;
  dismiss: (id: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

let counter = 0;
const nextId = () => `toast-${++counter}`;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    const timer = timers.current[id];
    if (timer) {
      clearTimeout(timer);
      delete timers.current[id];
    }
  }, []);

  const show = useCallback(
    (message: ReactNode, tone: ToastTone = 'default', durationMs = 3500) => {
      const id = nextId();
      setToasts((prev) => [...prev, { id, message, tone }]);
      if (durationMs > 0) {
        timers.current[id] = setTimeout(() => dismiss(id), durationMs);
      }
    },
    [dismiss],
  );

  const api = useMemo<ToastApi>(() => ({ show, dismiss }), [show, dismiss]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="ui-toast__region" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={
              'ui-toast' + (t.tone !== 'default' ? ` ui-toast--${t.tone}` : '')
            }
            onClick={() => dismiss(t.id)}
          >
            {t.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return ctx;
}

export default ToastProvider;
