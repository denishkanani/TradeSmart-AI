import { ArrowDownRight, ArrowUpRight, Clock, Minus, Radio, ShieldOff } from 'lucide-react';

export type MarketDirection = 'positive' | 'negative' | 'neutral';

export interface ProfitLossBadgeProps {
  direction: MarketDirection;
  valueText: string;
  label?: string;
}

export function ProfitLossBadge({ direction, valueText, label }: ProfitLossBadgeProps) {
  const styles: Record<MarketDirection, { container: string; Icon: typeof Minus; srPrefix: string }> = {
    positive: {
      container: 'border-emerald-500/30 bg-[var(--ts-market-positive-bg)] text-[var(--ts-market-positive-text)]',
      Icon: ArrowUpRight,
      srPrefix: 'Gain',
    },
    negative: {
      container: 'border-rose-500/30 bg-[var(--ts-market-negative-bg)] text-[var(--ts-market-negative-text)]',
      Icon: ArrowDownRight,
      srPrefix: 'Loss',
    },
    neutral: {
      container: 'border-[var(--ts-border-subtle)] bg-[var(--ts-market-neutral-bg)] text-[var(--ts-market-neutral)]',
      Icon: Minus,
      srPrefix: 'Unchanged or placeholder',
    },
  };

  const { container, Icon, srPrefix } = styles[direction];

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium ts-tabular whitespace-nowrap ${container}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span className="sr-only">{srPrefix}: </span>
      <span>{valueText}</span>
      {label && <span className="font-sans text-[11px] opacity-80">· {label}</span>}
    </span>
  );
}

export type MarketFeedVisualState = 'awaiting_feed' | 'delayed' | 'closed' | 'live_licensed';

export interface MarketStatusBadgeProps {
  state: MarketFeedVisualState;
  label?: string;
}

export function MarketStatusBadge({ state, label }: MarketStatusBadgeProps) {
  const config: Record<
    MarketFeedVisualState,
    { classes: string; Icon: typeof Clock; defaultLabel: string }
  > = {
    awaiting_feed: {
      classes: 'border-[var(--ts-border-default)] bg-[var(--ts-bg-surface)] text-[var(--ts-text-secondary)]',
      Icon: ShieldOff,
      defaultLabel: 'Market Feed: Phase 3',
    },
    delayed: {
      classes: 'border-amber-500/35 bg-[var(--ts-market-warning-bg)] text-[var(--ts-market-warning-text)]',
      Icon: Clock,
      defaultLabel: 'NSE/BSE Delayed',
    },
    closed: {
      classes: 'border-[var(--ts-border-subtle)] bg-[var(--ts-bg-surface)] text-[var(--ts-text-muted)]',
      Icon: Clock,
      defaultLabel: 'Market Closed',
    },
    live_licensed: {
      classes: 'border-emerald-500/35 bg-[var(--ts-market-positive-bg)] text-[var(--ts-market-positive-text)]',
      Icon: Radio,
      defaultLabel: 'Licensed Live Feed',
    },
  };

  const { classes, Icon, defaultLabel } = config[state];

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 ${classes}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{label ?? defaultLabel}</span>
    </span>
  );
}
