import React from 'react';
import { Loader2 } from 'lucide-react';

export type ButtonSize = 'sm' | 'md' | 'lg';

export interface BaseButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  size?: ButtonSize;
  loading?: boolean;
  active?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-9 px-3.5 text-xs gap-1.5',
  md: 'h-10 px-4 text-sm gap-2',
  lg: 'h-11 px-5 text-sm gap-2',
};

const ICON_BTN_SIZES: Record<ButtonSize, string> = {
  sm: 'h-9 w-9',
  md: 'h-10 w-10',
  lg: 'h-11 w-11',
};

export function PrimaryButton({
  size = 'md',
  loading = false,
  active = false,
  disabled = false,
  leftIcon,
  rightIcon,
  className = '',
  children,
  type = 'button',
  ...props
}: BaseButtonProps) {
  const isDisabled = disabled || loading;
  return (
    <button
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      data-active={active || undefined}
      className={[
        'inline-flex items-center justify-center rounded-lg font-medium whitespace-nowrap shrink-0',
        'transition-all duration-[var(--ts-duration-normal)] ease-[var(--ts-ease-standard)]',
        'bg-[var(--ts-color-primary)] text-[var(--ts-text-on-primary)]',
        'hover:bg-[var(--ts-color-primary-bright)] hover:shadow-[var(--ts-glow-emerald-subtle)]',
        'active:scale-[0.98]',
        'disabled:opacity-45 disabled:pointer-events-none',
        active ? 'ring-2 ring-emerald-300/60 bg-[var(--ts-color-primary-bright)]' : '',
        SIZE_CLASSES[size],
        className,
      ].join(' ')}
      {...props}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : leftIcon}
      <span>{children}</span>
      {!loading && rightIcon}
    </button>
  );
}

export function SecondaryButton({
  size = 'md',
  loading = false,
  active = false,
  disabled = false,
  leftIcon,
  rightIcon,
  className = '',
  children,
  type = 'button',
  ...props
}: BaseButtonProps) {
  const isDisabled = disabled || loading;
  return (
    <button
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      data-active={active || undefined}
      className={[
        'inline-flex items-center justify-center rounded-lg font-medium whitespace-nowrap shrink-0',
        'transition-all duration-[var(--ts-duration-normal)] ease-[var(--ts-ease-standard)]',
        'border border-[var(--ts-border-default)] bg-[var(--ts-bg-surface)] text-[var(--ts-text-primary)]',
        'hover:bg-[var(--ts-bg-surface-hover)] hover:border-[var(--ts-border-strong)]',
        'active:scale-[0.98]',
        'disabled:opacity-45 disabled:pointer-events-none',
        active ? 'border-[var(--ts-border-emerald)] bg-[var(--ts-color-primary-muted)] text-emerald-300' : '',
        SIZE_CLASSES[size],
        className,
      ].join(' ')}
      {...props}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : leftIcon}
      <span>{children}</span>
      {!loading && rightIcon}
    </button>
  );
}

export interface IconButtonProps extends Omit<BaseButtonProps, 'leftIcon' | 'rightIcon' | 'children'> {
  icon: React.ReactNode;
  label: string;
}

export function IconButton({
  size = 'md',
  loading = false,
  active = false,
  disabled = false,
  icon,
  label,
  className = '',
  type = 'button',
  ...props
}: IconButtonProps) {
  const isDisabled = disabled || loading;
  return (
    <button
      type={type}
      disabled={isDisabled}
      aria-label={label}
      title={label}
      aria-busy={loading || undefined}
      aria-pressed={active || undefined}
      className={[
        'inline-flex items-center justify-center rounded-lg shrink-0',
        'transition-all duration-[var(--ts-duration-fast)] ease-[var(--ts-ease-standard)]',
        'border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-surface)] text-[var(--ts-text-secondary)]',
        'hover:bg-[var(--ts-bg-surface-hover)] hover:text-white hover:border-[var(--ts-border-default)]',
        'active:scale-[0.97]',
        'disabled:opacity-45 disabled:pointer-events-none',
        active ? 'border-[var(--ts-border-emerald)] bg-[var(--ts-color-primary-muted)] text-emerald-300' : '',
        ICON_BTN_SIZES[size],
        className,
      ].join(' ')}
      {...props}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : icon}
    </button>
  );
}
