import React from 'react';
import { AlertTriangle, Inbox, RefreshCw } from 'lucide-react';
import { SecondaryButton } from '../ui/Button';

export interface LoadingSkeletonProps {
  variant?: 'card' | 'table' | 'line';
  rows?: number;
  label?: string;
}

export function LoadingSkeleton({
  variant = 'card',
  rows = 3,
  label = 'Loading content',
}: LoadingSkeletonProps) {
  if (variant === 'line') {
    return (
      <div role="status" aria-label={label} className="space-y-2.5">
        {Array.from({ length: rows }, (_, idx) => (
          <div
            key={idx}
            className="h-4 w-full animate-pulse rounded bg-slate-800/80"
          />
        ))}
        <span className="sr-only">{label}</span>
      </div>
    );
  }

  if (variant === 'table') {
    return (
      <div
        role="status"
        aria-label={label}
        className="space-y-2 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-4"
      >
        <div className="h-8 w-full animate-pulse rounded bg-slate-800/90" />
        {Array.from({ length: rows }, (_, idx) => (
          <div key={idx} className="h-10 w-full animate-pulse rounded bg-slate-800/55" />
        ))}
        <span className="sr-only">{label}</span>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-label={label}
      className="rounded-xl border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-5 space-y-3"
    >
      <div className="h-4 w-1/3 animate-pulse rounded bg-slate-800/90" />
      <div className="h-8 w-1/2 animate-pulse rounded bg-slate-800/70" />
      <div className="h-3 w-2/3 animate-pulse rounded bg-slate-800/50" />
      <span className="sr-only">{label}</span>
    </div>
  );
}

export interface EmptyStateProps {
  title: string;
  description: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
}

export function EmptyState({ title, description, icon, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--ts-border-default)] bg-[var(--ts-bg-elevated)]/70 px-6 py-10 text-center">
      <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-surface)] text-[var(--ts-text-muted)]">
        {icon ?? <Inbox className="h-5 w-5" aria-hidden="true" />}
      </div>
      <h3 className="mt-4 text-base font-semibold text-[var(--ts-text-primary)]">{title}</h3>
      <p className="mt-1.5 max-w-md text-sm leading-relaxed text-[var(--ts-text-muted)]">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
}

export function ErrorState({
  title = 'Unable to load section',
  message,
  onRetry,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start justify-between gap-4 rounded-xl border border-rose-500/35 bg-rose-500/10 p-5 sm:flex-row sm:items-center"
    >
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--ts-market-negative-text)]" aria-hidden="true" />
        <div>
          <h3 className="text-sm font-semibold text-rose-200">{title}</h3>
          <p className="mt-1 text-xs leading-relaxed text-rose-200/80">{message}</p>
        </div>
      </div>
      {onRetry && (
        <SecondaryButton size="sm" onClick={onRetry} leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}>
          Retry
        </SecondaryButton>
      )}
    </div>
  );
}
