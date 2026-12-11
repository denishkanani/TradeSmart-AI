import React from 'react';
import { CheckCircle2, Crown, Lock, Sparkles } from 'lucide-react';
import type { SubscriptionTier } from '../../types/foundation';
import { GlassCard } from '../ui/GlassCard';
import { PrimaryButton } from '../ui/Button';

export interface TierBadgeProps {
  tier: 'FREE' | 'PAID' | 'BOTH';
}

export function TierBadge({ tier }: TierBadgeProps) {
  if (tier === 'PAID') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-300 whitespace-nowrap shrink-0">
        <Crown className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>Paid Tier</span>
      </span>
    );
  }
  if (tier === 'BOTH') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-sky-500/35 bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-300 whitespace-nowrap shrink-0">
        <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>Free + Paid</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300 whitespace-nowrap shrink-0">
      <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>Free Tier</span>
    </span>
  );
}

export interface FeatureAccessGateProps {
  currentTier: SubscriptionTier;
  requiredTier: SubscriptionTier;
  featureName: string;
  usageSummary?: string;
  isEssentialDisclosure?: boolean;
  onUpgradeClick?: () => void;
  children: React.ReactNode;
}

/**
 * Enforces Free vs Paid UI visibility and upgrade prompts.
 * Essential risk disclosures are NEVER blocked behind a paid subscription.
 */
export function FeatureAccessGate({
  currentTier,
  requiredTier,
  featureName,
  usageSummary,
  isEssentialDisclosure = false,
  onUpgradeClick,
  children,
}: FeatureAccessGateProps) {
  const hasAccess = isEssentialDisclosure || requiredTier === 'FREE' || currentTier === 'PAID';

  if (hasAccess) {
    return <>{children}</>;
  }

  return (
    <GlassCard variant="default" padding="md" className="border-amber-500/30">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-white">
              <Lock className="h-4 w-4 text-amber-400" aria-hidden="true" />
              <span>{featureName}</span>
            </span>
            <TierBadge tier="PAID" />
          </div>
          <p className="text-xs leading-relaxed text-[var(--ts-text-muted)]">
            This capability is included in the Paid Intelligence Tier. Your Free Tier continues to include basic NSE/BSE
            overview, stock search, basic charts, manual portfolio tracking, and all essential risk disclosures.
          </p>
          {usageSummary && <p className="text-xs text-slate-400 ts-tabular">{usageSummary}</p>}
        </div>

        {onUpgradeClick && (
          <PrimaryButton size="sm" onClick={onUpgradeClick}>
            Compare Plans
          </PrimaryButton>
        )}
      </div>
    </GlassCard>
  );
}
