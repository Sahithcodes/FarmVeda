import React from 'react';

export interface FvSelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  className?: string;
}

export const FvSelect: React.FC<FvSelectProps> = ({ label, className, ...props }) => {
  return (
    <div className={`fv-select-wrapper ${className || ''}`}>
      {label && <label className="fv-select-label">{label}</label>}
      <select className="fv-select" {...props} />
    </div>
  );
};
