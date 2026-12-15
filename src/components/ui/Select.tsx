import React, { useId } from 'react';
import { ChevronDown } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'onChange'> {
  label?: string;
  options: SelectOption[];
  value: string;
  onChange: (value: string) => void;
  errorText?: string;
  compact?: boolean;
}

export function Select({
  label,
  options,
  value,
  onChange,
  errorText,
  compact = false,
  disabled = false,
  id,
  className = '',
  ...props
}: SelectProps) {
  const generatedId = useId();
  const selectId = id ?? generatedId;

  return (
    <div className="space-y-1.5">
      {label && (
        <label htmlFor={selectId} className="block text-xs font-medium text-[var(--ts-text-secondary)]">
          {label}
        </label>
      )}
      <div className="relative">
        <select
          id={selectId}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={Boolean(errorText) || undefined}
          className={[
            'w-full appearance-none rounded-lg border pr-9 pl-3 text-sm font-medium transition-colors',
            compact ? 'h-9' : 'h-10',
            'bg-[var(--ts-bg-elevated)] text-[var(--ts-text-primary)]',
            errorText
              ? 'border-rose-500/70'
              : 'border-[var(--ts-border-default)] hover:border-[var(--ts-border-strong)] focus:border-[var(--ts-border-focus)]',
            'disabled:opacity-45 disabled:cursor-not-allowed',
            className,
          ].join(' ')}
          {...props}
        >
          {options.map((opt) => (
            <option key={opt.value} value={opt.value} disabled={opt.disabled} className="bg-[#0B101A] text-slate-100">
              {opt.label}
            </option>
          ))}
        </select>
        <ChevronDown
          className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ts-text-muted)]"
          aria-hidden="true"
        />
      </div>
      {errorText && (
        <p role="alert" className="text-xs text-[var(--ts-market-negative-text)]">
          {errorText}
        </p>
      )}
    </div>
  );
}
