import React from 'react';

export interface FvLoadingStateProps {
  message?: string;
  className?: string;
}

export const FvLoadingState: React.FC<FvLoadingStateProps> = ({
  message = 'Loading…',
  className,
}) => {
  return (
    <div className={`fv-loading ${className || ''}`}>
      <div className="fv-loading-spinner" />
      <p className="fv-loading-message">{message}</p>
    </div>
  );
};
