import React from 'react';

export interface NavigationItemProps {
  label: string;
  icon: React.ReactNode;
  active?: boolean;
  disabled?: boolean;
  collapsed?: boolean;
  phaseHint?: string;
  onClick: () => void;
}

export function NavigationItem({
  label,
  icon,
  active = false,
  disabled = false,
  collapsed = false,
  phaseHint,
  onClick,
}: NavigationItemProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-current={active ? 'page' : undefined}
      title={collapsed ? label : undefined}
      onClick={onClick}
      className={[
        'group flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium',
        'transition-all duration-[var(--ts-duration-fast)] ease-[var(--ts-ease-standard)]',
        active
          ? 'bg-[var(--ts-color-primary-muted)] text-emerald-300 border border-[var(--ts-border-emerald)] shadow-[var(--ts-glow-emerald-subtle)]'
          : 'border border-transparent text-[var(--ts-text-muted)] hover:bg-[var(--ts-bg-surface-hover)] hover:text-[var(--ts-text-primary)]',
        'disabled:opacity-40 disabled:pointer-events-none',
        collapsed ? 'justify-center px-2' : '',
      ].join(' ')}
    >
      <span
        className={[
          'shrink-0 transition-colors',
          active ? 'text-[var(--ts-color-primary-bright)]' : 'text-[var(--ts-text-muted)] group-hover:text-[var(--ts-text-secondary)]',
        ].join(' ')}
      >
        {icon}
      </span>
      {!collapsed && (
        <span className="min-w-0 flex-1 truncate">{label}</span>
      )}
      {!collapsed && phaseHint && (
        <span className="shrink-0 text-[11px] font-normal text-[var(--ts-text-subtle)]">
          {phaseHint}
        </span>
      )}
    </button>
  );
}
