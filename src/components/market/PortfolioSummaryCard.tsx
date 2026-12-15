import React from 'react';
import { GlassCard } from '../ui/GlassCard';
import { LoadingSkeleton } from '../feedback/States';
import { ProfitLossBadge, type MarketDirection } from './Badges';

export interface PortfolioSummaryCardProps {
  title: string;
  valueText: string;
  subtitle: string;
  deltaText?: string;
  deltaDirection?: MarketDirection;
  icon?: React.ReactNode;
  loading?: boolean;
  variant?: 'default' | 'emerald';
}

export function PortfolioSummaryCard({
  title,
  valueText,
  subtitle,
  deltaText,
  deltaDirection = 'neutral',
  icon,
  loading = false,
  variant = 'default',
}: PortfolioSummaryCardProps) {
  if (loading) {
    return <LoadingSkeleton variant="card" label={`Loading ${title}`} />;
  }

  return (
    <GlassCard variant={variant} padding="sm" className="flex flex-col justify-between gap-3">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-medium text-[var(--ts-text-muted)]">{title}</span>
        {icon && (
          <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-surface)] text-emerald-400">
            {icon}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-2xl font-semibold tracking-tight text-white ts-tabular">{valueText}</span>
        {deltaText && <ProfitLossBadge direction={deltaDirection} valueText={deltaText} />}
      </div>

      <p className="text-xs text-[var(--ts-text-subtle)]">{subtitle}</p>
    </GlassCard>
  );
}
