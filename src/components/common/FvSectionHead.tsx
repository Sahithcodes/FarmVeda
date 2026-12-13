import React from 'react';

export interface FvSectionHeadProps {
  title: string;
  subtitle?: string;
  action?: React.ReactElement;
  className?: string;
}

export const FvSectionHead: React.FC<FvSectionHeadProps> = ({
  title,
  subtitle,
  action,
  className,
}) => {
  return (
    <div className={`fv-section-head ${className || ''}`}>
      <div>
        <h2 className="fv-section-title">{title}</h2>
        {subtitle && <p className="fv-section-subtitle">{subtitle}</p>}
      </div>
      {action && <div className="ml-auto">{action}</div>}
    </div>
  );
};
