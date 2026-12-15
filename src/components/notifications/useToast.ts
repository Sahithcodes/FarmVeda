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

import { Toast } from './Toast';

export type ToastType = 'info' | 'success' | 'error' | 'warning';

export interface ToastInput {
  /** Stable key used to prevent duplicate notifications for the same event. */
  key?: string;
  type?: ToastType;
  message: string;
  /** Auto-dismiss delay in ms. 0 or undefined = stays visible until dismissed. */
  duration?: number;
  /** Show a manual close icon. Defaults to true. */
  dismissible?: boolean;
  /** Optional callback invoked when the user manually dismisses the toast. */
  onDismiss?: () => void;
}

export interface ToastItem extends Required<Omit<ToastInput, 'message'>> {
  id: string;
  message: string;
}

interface ToastContextValue {
  toasts: ToastItem[];
  show(input: ToastInput): string;
  dismiss(id: string): void;
  clear(): void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

/**
 * ToastProvider holds the floating notification state and renders the
 * fixed-position toast container (top-right, below the header) together
 * with the application children. Any descendant can call useToast() to
 * surface a toast without touching the layout.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const dismissTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const exitingIds = useRef<Set<string>>(new Set());

  const clearTimer = useCallback((id: string) => {
    const timer = dismissTimers.current.get(id);
    if (timer) clearTimeout(timer);
    dismissTimers.current.delete(id);
  }, []);

  /**
   * Show a toast. Toasts with the same `key` are not duplicated, so the
   * same event (e.g. a backend error) never stacks.
   */
  const show = useCallback((input: ToastInput): string => {
    const id = input.key || crypto.randomUUID();

    setToasts((prev) => {
      if (input.key && prev.some((t) => t.key === input.key)) return prev;
      exitingIds.current.delete(id);
      return [...prev, { ...input, id }];
    });

    return id;
  }, []);

  const dismiss = useCallback((id: string) => {
    clearTimer(id);
    exitingIds.current.add(id);
    setToasts((prev) =>
      prev.map((t) => (t.id === id ? { ...t, exiting: true } : t))
    );
    // Remove from the DOM once the exit animation finishes.
    const timer = setTimeout(() => {
      dismissTimers.current.delete(id);
      exitingIds.current.delete(id);
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 220);
    dismissTimers.current.set(id, timer);
  }, [clearTimer]);

  const clear = useCallback(() => {
    dismissTimers.current.forEach((timer) => clearTimeout(timer));
    dismissTimers.current.clear();
    exitingIds.current.clear();
    setToasts([]);
  }, []);

  // Auto-dismiss temporary notifications (success/info). Error and
  // persistent (duration <= 0) toasts stay until dismissed.
  useEffect(() => {
    toasts.forEach((toast) => {
      const duration = toast.duration ?? (toast.type === 'error' ? 0 : 6000);
      if (!duration || duration <= 0) return;
      clearTimer(toast.id);
      const timer = setTimeout(() => dismiss(toast.id), duration);
      dismissTimers.current.set(toast.id, timer);
    });
    return () => {
      toasts.forEach((t) => clearTimer(t.id));
    };
  }, [toasts, dismiss, clearTimer]);

  const value = useMemo<ToastContextValue>(
    () => ({ toasts, show, dismiss, clear }),
    [toasts, show, dismiss, clear]
  );

  // Fixed-position container: floats above the app content in the top-right
  // corner below the header. pointer-events: none on the container lets
  // clicks pass through to the app; individual toasts re-enable them.
  const ToastContainer = ({
    toasts,
    dismiss,
  }: {
    toasts: ToastItem[];
    dismiss: (id: string) => void;
  }) => (
    <div className="fv-toast-container" aria-label="Notifications" aria-live="polite">
      {toasts.map((toast) => (
        <Toast key={toast.id} toast={toast} onDismiss={dismiss} />
      ))}
    </div>
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <ToastContainer toasts={toasts} dismiss={dismiss} />
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return ctx;
}
