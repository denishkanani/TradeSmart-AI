import { CandlestickChart, LayoutDashboard } from 'lucide-react';
import type { NavItemDefinition, NavRouteId } from '../config/navigation';
import type { SubscriptionTier } from '../types/foundation';
import {
  EmptyState,
  FeatureAccessGate,
  GlassCard,
  PrimaryButton,
  ResponsiveContainer,
  SecondaryButton,
  TierBadge,
} from '../components/ui';

export interface ModulePlaceholderPageProps {
  item: NavItemDefinition;
  previewTier: SubscriptionTier;
  onNavigate: (route: NavRouteId) => void;
}

export function ModulePlaceholderPage({
  item,
  previewTier,
  onNavigate,
}: ModulePlaceholderPageProps) {
  const requiredTier: SubscriptionTier = item.tierAccess === 'PAID' ? 'PAID' : 'FREE';

  return (
    <ResponsiveContainer className="space-y-6">
      <GlassCard padding="lg" className="space-y-6">
        <div className="flex flex-col gap-2 border-b border-[var(--ts-border-subtle)] pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs font-medium text-emerald-400">{item.targetPhase}</p>
              <TierBadge tier={item.tierAccess} />
            </div>
            <h1 className="mt-1 text-2xl font-bold text-white">{item.label}</h1>
          </div>
          <span className="text-xs text-[var(--ts-text-muted)]">
            Non-Custodial Route Ready · {previewTier === 'PAID' ? 'Paid Preview' : 'Free Preview'}
          </span>
        </div>

        <FeatureAccessGate
          currentTier={previewTier}
          requiredTier={requiredTier}
          featureName={item.label}
          onUpgradeClick={() => onNavigate('plans-pricing')}
        >
          <EmptyState
            title={`${item.label} is scheduled for ${item.targetPhase}`}
            description={item.description}
            action={
              <div className="flex flex-wrap items-center justify-center gap-3">
                <PrimaryButton
                  size="sm"
                  leftIcon={<LayoutDashboard className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => onNavigate('overview')}
                >
                  Back to Overview
                </PrimaryButton>
                <SecondaryButton
                  size="sm"
                  leftIcon={<CandlestickChart className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => onNavigate('stock-charts')}
                >
                  Inspect Chart Layout
                </SecondaryButton>
              </div>
            }
          />
        </FeatureAccessGate>
      </GlassCard>
    </ResponsiveContainer>
  );
}
