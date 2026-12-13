import React from 'react';

export interface FvInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  className?: string;
}

export const FvInput: React.FC<FvInputProps> = ({ label, className, ...props }) => {
  return (
    <div className={`fv-input-wrapper ${className || ''}`}>
      {label && <label className="fv-input-label">{label}</label>}
      <input className="fv-input" {...props} />
    </div>
  );
};
