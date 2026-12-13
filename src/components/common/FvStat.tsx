import React from 'react';

export interface FvStatProps {
  label: string;
  value: string | number;
  subLabel?: string;
  className?: string;
}

export const FvStat: React.FC<FvStatProps> = ({
  label,
  value,
  subLabel,
  className,
}) => {
  return (
    <div className={`fv-stat ${className || ''}`}>
      <span className="fv-stat-label" style={{ color: 'var(--fv-muted)' }}>{label}</span>
      <span className="fv-stat-value">{value}</span>
      {subLabel && <span className="text-xs" style={{ color: 'var(--fv-muted)' }}>{subLabel}</span>}
    </div>
  );
};
