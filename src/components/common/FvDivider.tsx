import React from 'react';

export interface FvDividerProps extends React.HTMLAttributes<HTMLHRElement> {
  className?: string;
}

export const FvDivider: React.FC<FvDividerProps> = ({ className }) => {
  return <hr className={`fv-divider ${className || ''}`} />;
};
