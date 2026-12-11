import React, { useId } from 'react';
import { Search, X } from 'lucide-react';

export interface TextInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'> {
  label?: string;
  helperText?: string;
  errorText?: string;
  leftAdornment?: React.ReactNode;
  rightAdornment?: React.ReactNode;
}

export function TextInput({
  label,
  helperText,
  errorText,
  leftAdornment,
  rightAdornment,
  id,
  disabled,
  className = '',
  ...props
}: TextInputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;

  return (
    <div className="w-full space-y-1.5">
      {label && (
        <label htmlFor={inputId} className="block text-xs font-medium text-[var(--ts-text-secondary)]">
          {label}
        </label>
      )}
      <div
        className={[
          'flex h-10 items-center gap-2 rounded-lg border px-3 transition-colors duration-[var(--ts-duration-fast)]',
          'bg-[var(--ts-bg-elevated)]',
          errorText
            ? 'border-rose-500/70 focus-within:border-rose-400'
            : 'border-[var(--ts-border-default)] hover:border-[var(--ts-border-strong)] focus-within:border-[var(--ts-border-focus)]',
          disabled ? 'opacity-50 cursor-not-allowed' : '',
        ].join(' ')}
      >
        {leftAdornment && <span className="text-[var(--ts-text-muted)] shrink-0">{leftAdornment}</span>}
        <input
          id={inputId}
          disabled={disabled}
          aria-invalid={Boolean(errorText) || undefined}
          className={[
            'w-full min-w-0 bg-transparent text-sm text-[var(--ts-text-primary)] placeholder:text-[var(--ts-text-subtle)]',
            'focus:outline-none disabled:cursor-not-allowed',
            className,
          ].join(' ')}
          {...props}
        />
        {rightAdornment && <span className="shrink-0">{rightAdornment}</span>}
      </div>
      {errorText ? (
        <p role="alert" className="text-xs text-[var(--ts-market-negative-text)]">
          {errorText}
        </p>
      ) : (
        helperText && <p className="text-xs text-[var(--ts-text-subtle)]">{helperText}</p>
      )}
    </div>
  );
}

export interface SearchInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'onChange'> {
  value: string;
  onChange: (value: string) => void;
  onClear?: () => void;
  label?: string;
  compact?: boolean;
}

export function SearchInput({
  value,
  onChange,
  onClear,
  label = 'Search NSE / BSE symbols',
  placeholder = 'Search symbol (e.g. TCS, RELIANCE, NIFTY 50)...',
  compact = false,
  disabled,
  className = '',
  id,
  ...props
}: SearchInputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;

  return (
    <div className="relative w-full">
      <label htmlFor={inputId} className="sr-only">
        {label}
      </label>
      <div
        className={[
          'flex items-center gap-2 rounded-lg border transition-colors duration-[var(--ts-duration-fast)]',
          compact ? 'h-9 px-2.5' : 'h-10 px-3',
          'bg-[var(--ts-bg-elevated)] border-[var(--ts-border-default)]',
          'hover:border-[var(--ts-border-strong)] focus-within:border-[var(--ts-border-focus)]',
          disabled ? 'opacity-50 cursor-not-allowed' : '',
        ].join(' ')}
      >
        <Search className="h-4 w-4 text-[var(--ts-text-muted)] shrink-0" aria-hidden="true" />
        <input
          id={inputId}
          type="search"
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={[
            'w-full min-w-0 bg-transparent text-sm text-[var(--ts-text-primary)] placeholder:text-[var(--ts-text-subtle)]',
            'focus:outline-none',
            className,
          ].join(' ')}
          {...props}
        />
        {value.length > 0 && !disabled && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              onChange('');
              onClear?.();
            }}
            className="flex h-6 w-6 items-center justify-center rounded text-[var(--ts-text-muted)] hover:bg-[var(--ts-bg-surface-hover)] hover:text-white"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}
