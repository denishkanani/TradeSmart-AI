import React from 'react';

export interface GlassCardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'default' | 'elevated' | 'emerald';
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

const VARIANT_CLASSES: Record<NonNullable<GlassCardProps['variant']>, string> = {
  default: 'ts-glass-surface shadow-[var(--ts-shadow-surface)]',
  elevated: 'bg-[var(--ts-bg-elevated)] border border-[var(--ts-border-default)] shadow-[var(--ts-shadow-elevated)]',
  emerald: 'ts-glass-surface border-[var(--ts-border-emerald)] shadow-[var(--ts-glow-emerald-subtle)]',
};

const PADDING_CLASSES: Record<NonNullable<GlassCardProps['padding']>, string> = {
  none: 'p-0',
  sm: 'p-4',
  md: 'p-5 sm:p-6',
  lg: 'p-6 sm:p-8',
};

export function GlassCard({
  variant = 'default',
  padding = 'md',
  className = '',
  children,
  ...props
}: GlassCardProps) {
  return (
    <div
      className={[
        'rounded-xl transition-colors duration-[var(--ts-duration-normal)]',
        VARIANT_CLASSES[variant],
        PADDING_CLASSES[padding],
        className,
      ].join(' ')}
      {...props}
    >
      {children}
    </div>
  );
}
