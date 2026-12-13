import React from 'react';
import { Loader2 } from 'lucide-react';

export interface FvButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  children: React.ReactNode;
  variant?: 'primary' | 'secondary' | 'outline' | 'destructive';
  className?: string;
  loading?: boolean;
}

export const FvButton: React.FC<FvButtonProps> = ({
  children,
  variant = 'primary',
  className,
  loading = false,
  disabled,
  ...props
}) => {
  const base = 'fv-btn';
  const variantMap: Record<string, string> = {
    primary: 'fv-btn-primary',
    secondary: 'fv-btn-secondary',
    outline: 'fv-btn-outline',
    destructive: 'fv-btn-destructive',
  };
  const isDisabled = disabled || loading;
  return (
    <button
      className={`${base} ${variantMap[variant]} ${className || ''}`}
      disabled={isDisabled}
      {...props}
    >
      {loading && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
      {children}
    </button>
  );
};
