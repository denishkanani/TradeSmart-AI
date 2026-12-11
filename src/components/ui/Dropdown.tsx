import React, { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';

export interface DropdownOption {
  id: string;
  label: string;
  description?: string;
  icon?: React.ReactNode;
  disabled?: boolean;
  onSelect?: () => void;
}

export interface DropdownProps {
  triggerLabel: string;
  triggerIcon?: React.ReactNode;
  items: DropdownOption[];
  align?: 'left' | 'right';
  disabled?: boolean;
  className?: string;
}

export function Dropdown({
  triggerLabel,
  triggerIcon,
  items,
  align = 'right',
  disabled = false,
  className = '',
}: DropdownProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const handleOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [open]);

  return (
    <div ref={containerRef} className={`relative inline-block ${className}`}>
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((prev) => !prev)}
        className={[
          'inline-flex h-10 items-center gap-2 rounded-lg border px-3 text-sm font-medium whitespace-nowrap shrink-0',
          'border-[var(--ts-border-default)] bg-[var(--ts-bg-surface)] text-[var(--ts-text-primary)]',
          'hover:bg-[var(--ts-bg-surface-hover)] hover:border-[var(--ts-border-strong)]',
          'transition-colors duration-[var(--ts-duration-fast)]',
          'disabled:opacity-45 disabled:pointer-events-none',
          open ? 'border-[var(--ts-border-emerald)] bg-[var(--ts-bg-surface-hover)]' : '',
        ].join(' ')}
      >
        {triggerIcon && <span className="text-[var(--ts-text-muted)] shrink-0">{triggerIcon}</span>}
        <span className="truncate max-w-[160px]">{triggerLabel}</span>
        <ChevronDown
          className={`h-4 w-4 text-[var(--ts-text-muted)] transition-transform duration-[var(--ts-duration-fast)] ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          id={menuId}
          role="menu"
          className={[
            'absolute mt-2 min-w-[220px] rounded-lg border border-[var(--ts-border-default)] bg-[var(--ts-bg-elevated)] p-1.5 shadow-[var(--ts-shadow-elevated)]',
            'z-[var(--ts-z-dropdown)]',
            align === 'right' ? 'right-0' : 'left-0',
          ].join(' ')}
        >
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
                if (item.disabled) return;
                item.onSelect?.();
                setOpen(false);
              }}
              className={[
                'flex w-full items-start gap-2.5 rounded-md px-3 py-2 text-left text-sm transition-colors',
                'text-[var(--ts-text-secondary)] hover:bg-[var(--ts-bg-surface-hover)] hover:text-white',
                'disabled:opacity-40 disabled:pointer-events-none',
              ].join(' ')}
            >
              {item.icon && <span className="mt-0.5 text-[var(--ts-text-muted)] shrink-0">{item.icon}</span>}
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-[var(--ts-text-primary)]">{item.label}</span>
                {item.description && (
                  <span className="block text-xs text-[var(--ts-text-muted)]">{item.description}</span>
                )}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
