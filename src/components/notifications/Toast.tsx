import React, { useCallback } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import type { ToastItem } from './useToast';

const ICONS: Record<string, React.ElementType> = {
  info: Info,
  success: CheckCircle2,
  error: AlertCircle,
  warning: AlertCircle,
};

interface ToastProps {
  toast: ToastItem;
  onDismiss: (id: string) => void;
}

/**
 * Single floating notification card. Styled with FarmVeda's light-surface
 * design tokens (cream background, forest-green ink, subtle border,
 * rounded corners, soft shadow). Entrance/exit animations are driven by
 * CSS classes applied by ToastProvider.
 */
export const Toast: React.FC<ToastProps> = ({ toast, onDismiss }) => {
  const { t } = useLanguage();
  const dismissLabel = t('dismissWordLabel');
  const Icon = ICONS[toast.type ?? 'info'] || Info;

  const handleClose = useCallback(() => {
    if (toast.onDismiss) toast.onDismiss();
    onDismiss(toast.id);
  }, [toast.onDismiss, toast.id, onDismiss]);

  return (
    <div
      role="alert"
      aria-atomic="true"
      className={`fv-toast fv-toast--${toast.type ?? 'info'}${toast.exiting ? ' fv-toast--exiting' : ''}`}
    >
      <div className="fv-toast-icon">
        <Icon className="w-4 h-4" />
      </div>
      <div className="fv-toast-message">{toast.message}</div>
      <button
        type="button"
        className="fv-toast-close"
        onClick={handleClose}
        aria-label={dismissLabel}
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};
