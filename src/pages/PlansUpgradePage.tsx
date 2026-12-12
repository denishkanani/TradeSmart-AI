import { useEffect, useState } from 'react';
import { Check, Crown, Minus, ShieldCheck } from 'lucide-react';
import type { NavRouteId } from '../config/navigation';
import { useAuth } from '../context/AuthContext';
import { fetchMySubscription, fetchSubscriptionPlans } from '../services/apiClient';
import type {
  SubscriptionCatalogResponse,
  SubscriptionMeResponse,
  SubscriptionTier,
} from '../types/foundation';
import {
  ErrorState,
  GlassCard,
  LoadingSkeleton,
  PrimaryButton,
  ResponsiveContainer,
  SecondaryButton,
} from '../components/ui';
import { TierBadge } from '../components/subscription/SubscriptionUi';

const COMPARISON_ROWS: Array<{
  feature: string;
  freeValue: string;
  paidValue: string;
}> = [
  { feature: 'NSE / BSE Market Overview & Search', freeValue: 'Included', paidValue: 'Included' },
  { feature: 'Stock Charts & Technical Indicators', freeValue: 'Basic Charts (2 indicators)', paidValue: 'Advanced Charts (12 indicators)' },
  { feature: 'Stock Analysis & Market Insights', freeValue: 'Basic Analysis & Insights', paidValue: 'Detailed Analysis + AI Intelligence' },
  { feature: 'Stock Screener', freeValue: 'Not included', paidValue: 'Advanced Multi-Factor Screener' },
  { feature: 'Watchlists', freeValue: 'Up to 2 watchlists (10 symbols each)', paidValue: 'Up to 25 watchlists (100 symbols each)' },
  { feature: 'Price Alerts & Channels', freeValue: 'Up to 3 in-app alerts', paidValue: 'Up to 100 alerts + WhatsApp (separate opt-in consent)' },
  { feature: 'Portfolio Tracking (Manual Entry)', freeValue: '1 tracked portfolio (20 holdings)', paidValue: '10 tracked portfolios (500 holdings)' },
  { feature: 'Risk Analysis & Daily Reports', freeValue: 'Basic Market Reports & Essential Risk', paidValue: 'Full IST Reports, Archive & Deep Risk Analytics' },
  { feature: 'Risk, Legal & Data Disclosures', freeValue: 'Always Included (Unrestricted)', paidValue: 'Always Included (Unrestricted)' },
];

export interface PlansUpgradePageProps {
  previewTier: SubscriptionTier;
  onChangePreviewTier: (tier: SubscriptionTier) => void;
  onNavigate: (route: NavRouteId) => void;
}

export function PlansUpgradePage({
  previewTier,
  onChangePreviewTier,
  onNavigate,
}: PlansUpgradePageProps) {
  const { isAuthenticated, executeWithAuth, resolveEffectiveTier } = useAuth();
  const effectiveTier = resolveEffectiveTier(previewTier);
  const [catalog, setCatalog] = useState<SubscriptionCatalogResponse | null>(null);
  const [mySubscription, setMySubscription] = useState<SubscriptionMeResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchSubscriptionPlans(controller.signal)
      .then(setCatalog)
      .catch((err: unknown) => {
        if (err instanceof Error && err.name === 'AbortError') return;
        setErrorMessage(err instanceof Error ? err.message : 'Unable to load subscription plans.');
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!isAuthenticated) {
      setMySubscription(null);
      return;
    }
    executeWithAuth((token) => fetchMySubscription(token))
      .then(setMySubscription)
      .catch(() => {
        // Keep public plan comparison visible
      });
  }, [executeWithAuth, isAuthenticated]);

  const paidPlan = catalog?.plans.find((p) => p.tier === 'PAID');
  const paidPriceLabel =
    paidPlan && paidPlan.billing.monthlyPriceInr !== null
      ? `₹${paidPlan.billing.monthlyPriceInr} / month`
      : 'Pricing configured via environment / billing setup';

  return (
    <ResponsiveContainer className="space-y-6">
      {/* Non-Custodial Separation Notice */}
      <GlassCard variant="emerald" padding="md">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
              <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Subscription Access Only — Zero Investment Custody</span>
            </div>
            <p className="text-xs leading-relaxed text-[var(--ts-text-secondary)]">
              TradeSmart AI is a market intelligence and portfolio tracking platform, not a brokerage or bank. Subscription
              payments cover software intelligence access only and are completely separate from your personal brokerage
              or bank investment capital.
            </p>
          </div>

          {isAuthenticated && mySubscription ? (
            <div className="shrink-0 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs">
              <span className="block font-semibold text-emerald-300">
                Verified Plan: {mySubscription.effectiveTier}
              </span>
              <span className="text-[var(--ts-text-muted)] ts-tabular">
                {mySubscription.usage.watchlistsUsed} watchlists · {mySubscription.usage.portfoliosUsed} portfolios
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2 shrink-0">
              <SecondaryButton
                size="sm"
                active={effectiveTier === 'FREE'}
                onClick={() => onChangePreviewTier('FREE')}
              >
                Preview Free UI
              </SecondaryButton>
              <PrimaryButton
                size="sm"
                active={effectiveTier === 'PAID'}
                onClick={() => onChangePreviewTier('PAID')}
              >
                Preview Paid UI
              </PrimaryButton>
            </div>
          )}
        </div>
      </GlassCard>

      {errorMessage && <ErrorState message={errorMessage} />}
      {!catalog && !errorMessage && <LoadingSkeleton variant="table" rows={5} />}

      {catalog && (
        <>
          <div className="grid gap-6 md:grid-cols-2">
            {catalog.plans.map((plan) => {
              const isPaid = plan.tier === 'PAID';
              const isCurrentPreview = previewTier === plan.tier;
              return (
                <GlassCard
                  key={plan.code}
                  variant={isPaid ? 'emerald' : 'default'}
                  padding="lg"
                  className="flex flex-col justify-between gap-5"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <TierBadge tier={plan.tier} />
                      <span className="text-xs text-[var(--ts-text-muted)]">
                        {isCurrentPreview ? 'Active UI Preview' : 'Available Tier'}
                      </span>
                    </div>

                    <h1 className="text-xl font-bold text-white">{plan.displayName}</h1>
                    <p className="text-sm text-[var(--ts-text-secondary)]">{plan.description}</p>

                    <div className="border-y border-[var(--ts-border-subtle)] py-3">
                      <p className="text-lg font-semibold text-white ts-tabular">
                        {isPaid ? paidPriceLabel : '₹0 (Free Forever)'}
                      </p>
                      <p className="mt-1 text-xs text-[var(--ts-text-subtle)]">
                        {isPaid
                          ? `Payment gateway: ${catalog.paymentGatewayConfigured ? catalog.paymentGatewayProvider : 'Unconfigured (Billing activates in commercial phase)'}`
                          : 'No credit card or brokerage link required'}
                      </p>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-2.5">
                        <span className="block text-[var(--ts-text-subtle)]">Watchlists</span>
                        <span className="mt-0.5 block font-semibold text-white ts-tabular">
                          {plan.limits.maxWatchlists}
                        </span>
                      </div>
                      <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-2.5">
                        <span className="block text-[var(--ts-text-subtle)]">Alerts</span>
                        <span className="mt-0.5 block font-semibold text-white ts-tabular">
                          {plan.limits.maxAlerts}
                        </span>
                      </div>
                      <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-2.5">
                        <span className="block text-[var(--ts-text-subtle)]">Holdings</span>
                        <span className="mt-0.5 block font-semibold text-white ts-tabular">
                          {plan.limits.maxHoldingsPerPortfolio}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    {isPaid ? (
                      <PrimaryButton
                        size="sm"
                        disabled={!catalog.paymentGatewayConfigured}
                        leftIcon={<Crown className="h-4 w-4" aria-hidden="true" />}
                      >
                        {catalog.paymentGatewayConfigured ? 'Upgrade Subscription' : 'Gateway Unconfigured'}
                      </PrimaryButton>
                    ) : (
                      <SecondaryButton size="sm" onClick={() => onChangePreviewTier('FREE')}>
                        Use Free Preview
                      </SecondaryButton>
                    )}

                    <button
                      type="button"
                      onClick={() => onNavigate('legal-trust')}
                      className="text-xs font-medium text-emerald-400 hover:text-emerald-300"
                    >
                      Cancellation &amp; Refund Policy →
                    </button>
                  </div>
                </GlassCard>
              );
            })}
          </div>

          {/* Plan Feature Comparison Table */}
          <GlassCard padding="md" className="space-y-4">
            <div>
              <h2 className="text-lg font-semibold text-white">Free vs Paid Feature Matrix</h2>
              <p className="text-xs text-[var(--ts-text-muted)]">
                Essential risk disclosures and regulatory disclaimers remain unrestricted on every tier.
              </p>
            </div>

            <div className="overflow-x-auto rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)]">
              <table className="w-full min-w-[540px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--ts-border-subtle)] bg-[var(--ts-bg-surface)] text-xs font-medium text-[var(--ts-text-muted)]">
                    <th scope="col" className="px-4 py-3">Capability</th>
                    <th scope="col" className="px-4 py-3">Free Tier</th>
                    <th scope="col" className="px-4 py-3">Paid Tier</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ts-border-subtle)] text-xs sm:text-sm">
                  {COMPARISON_ROWS.map((row) => (
                    <tr key={row.feature} className="hover:bg-[var(--ts-bg-surface-hover)]/50">
                      <td className="px-4 py-3 font-medium text-white">{row.feature}</td>
                      <td className="px-4 py-3 text-[var(--ts-text-secondary)]">
                        <span className="inline-flex items-center gap-1.5">
                          {row.freeValue === 'Not included' ? (
                            <Minus className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                          ) : (
                            <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                          )}
                          <span>{row.freeValue}</span>
                        </span>
                      </td>
                      <td className="px-4 py-3 text-emerald-300">
                        <span className="inline-flex items-center gap-1.5">
                          <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                          <span>{row.paidValue}</span>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </GlassCard>
        </>
      )}
    </ResponsiveContainer>
  );
}
