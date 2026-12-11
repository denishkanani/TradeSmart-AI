import React from 'react';

export interface TabItem<T extends string = string> {
  id: T;
  label: string;
  disabled?: boolean;
  icon?: React.ReactNode;
}

export interface TabsProps<T extends string = string> {
  items: TabItem<T>[];
  activeId: T;
  onChange: (id: T) => void;
  ariaLabel?: string;
  size?: 'sm' | 'md';
  className?: string;
}

export function Tabs<T extends string = string>({
  items,
  activeId,
  onChange,
  ariaLabel = 'Section tabs',
  size = 'md',
  className = '',
}: TabsProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={[
        'inline-flex max-w-full items-center gap-1 overflow-x-auto ts-no-scrollbar rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-1',
        className,
      ].join(' ')}
    >
      {items.map((item) => {
        const isActive = item.id === activeId;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            disabled={item.disabled}
            onClick={() => onChange(item.id)}
            className={[
              'inline-flex items-center gap-1.5 rounded-md font-medium whitespace-nowrap shrink-0 transition-all duration-[var(--ts-duration-fast)]',
              size === 'sm' ? 'h-8 px-2.5 text-xs' : 'h-9 px-3.5 text-sm',
              isActive
                ? 'bg-[var(--ts-color-primary-muted)] text-[var(--ts-market-positive-text)] border border-[var(--ts-border-emerald)]'
                : 'border border-transparent text-[var(--ts-text-muted)] hover:text-[var(--ts-text-primary)] hover:bg-[var(--ts-bg-surface-hover)]',
              'disabled:opacity-40 disabled:pointer-events-none',
            ].join(' ')}
          >
            {item.icon && <span className="shrink-0">{item.icon}</span>}
            <span>{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}
