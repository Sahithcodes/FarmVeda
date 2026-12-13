import React from 'react';

export interface FvCardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  className?: string;
}

export const FvCard: React.FC<FvCardProps> = ({ children, className, ...props }) => {
  return (
    <div className={`fv-card ${className || ''}`} {...props}>
      {children}
    </div>
  );
};
