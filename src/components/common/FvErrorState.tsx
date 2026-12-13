import React from 'react';

export interface FvErrorStateProps {
  title: string;
  message?: string;
  onRetry?: () => void;
  className?: string;
}

export const FvErrorState: React.FC<FvErrorStateProps> = ({
  title,
  message,
  onRetry,
  className,
}) => {
  return (
    <div className={`fv-error ${className || ''}`}>
      <span className="fv-error-icon">⚠️</span>
      <h2 className="fv-error-title">{title}</h2>
      {message && <p className="fv-error-message">{message}</p>}
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="fv-btn-primary"
          aria-label="Retry"
        >
          Retry
        </button>
      )}
    </div>
  );
};
