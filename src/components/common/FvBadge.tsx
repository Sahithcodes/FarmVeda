import React from 'react';

export interface FvBadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  children: React.ReactNode;
  variant?: 'measured' | 'manual' | 'simulated' | 'success' | 'warning' | 'critical';
  className?: string;
}

export const FvBadge: React.FC<FvBadgeProps> = ({
  children,
  variant = 'measured',
  className,
  ...props
}) => {
  const variantMap: Record<string, string> = {
    measured: 'fv-badge-measured',
    manual: 'fv-badge-manual',
    simulated: 'fv-badge-simulated',
    success: 'fv-badge-measured',
    warning: 'fv-badge-manual',
    critical: 'fv-badge-simulated',
  };
  return (
    <span className={`fv-badge ${variantMap[variant]} ${className || ''}`} {...props}>
      {children}
    </span>
  );
};
