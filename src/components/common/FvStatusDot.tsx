import React from 'react';

export interface FvStatusDotProps {
  status: 'online' | 'stale' | 'offline';
  label?: string;
  className?: string;
}

const statusConfig: Record<string, { dotClass: string; labelText: string }> = {
  online: { dotClass: 'dot-online', labelText: 'Online' },
  stale: { dotClass: 'dot-stale', labelText: 'Stale' },
  offline: { dotClass: 'dot-offline', labelText: 'Offline' },
};

export const FvStatusDot: React.FC<FvStatusDotProps> = ({
  status,
  label,
  className,
}) => {
  const config = statusConfig[status];
  return (
    <div className={`fv-status-dot ${className || ''}`}>
      <span className={`dot ${config.dotClass}`} aria-label={config.labelText} />
      <span className="text-xs font-medium">{label ?? config.labelText}</span>
    </div>
  );
};
