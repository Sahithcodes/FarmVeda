import React from 'react';

export interface FvEmptyStateProps {
  title: string;
  message?: string;
  icon?: React.ReactNode;
  action?: React.ReactElement;
  className?: string;
}

export const FvEmptyState: React.FC<FvEmptyStateProps> = ({
  title,
  message,
  icon,
  action,
  className,
}) => {
  return (
    <div className={`fv-empty ${className || ''}`}>
      {icon ?? <span className="fv-empty-icon">📭</span>}
      <h2 className="fv-empty-title">{title}</h2>
      {message && <p className="fv-empty-message">{message}</p>}
      {action && action}
    </div>
  );
};
