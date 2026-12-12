import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Crown,
  Minus,
  Receipt,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { NavRouteId } from '../config/navigation';
import { useAuth } from '../context/AuthContext';
import {
  cancelSubscriptionApi,
  createSubscriptionCheckoutApi,
  fetchMySubscription,
  fetchMySubscriptionInvoicesApi,
  fetchMySubscriptionPaymentsApi,
  fetchSubscriptionPlans,
  verifySubscriptionCheckoutApi,
} from '../services/apiClient';
import type {
  SubscriptionCatalogResponse,
  SubscriptionCheckoutSessionDto,
  SubscriptionInvoiceRecordDto,
  SubscriptionMeResponse,
  SubscriptionPaymentRecordDto,
  SubscriptionTier,
} from '../types/foundation';
import {
  ErrorState,
  GlassCard,
  LoadingSkeleton,
  PrimaryButton,
  ResponsiveContainer,
  SecondaryButton,
  TextInput,
} from '../components/ui';
import { TierBadge } from '../components/subscription/SubscriptionUi';

const COMPARISON_ROWS: Array<{
  feature: string;
  freeValue: string;
  paidValue: string;
}> = [
  { feature: 'NSE / BSE Market Overview & Search', freeValue: 'Included', paidValue: 'Included' },
  {
    feature: 'Stock Charts & Technical Indicators',
    freeValue: 'Basic Charts (2 indicators)',
    paidValue: 'Advanced Charts (12 indicators)',
  },
  {
    feature: 'Stock Analysis & Market Insights',
    freeValue: 'Basic Analysis & Insights',
    paidValue: 'Detailed Analysis + AI Intelligence',
  },
  { feature: 'Stock Screener', freeValue: 'Not included', paidValue: 'Advanced Multi-Factor Screener' },
  {
    feature: 'Watchlists',
    freeValue: 'Up to 2 watchlists (10 symbols each)',
    paidValue: 'Up to 25 watchlists (100 symbols each)',
  },
  {
    feature: 'Price Alerts & Channels',
    freeValue: 'Up to 3 in-app alerts',
    paidValue: 'Up to 100 alerts + WhatsApp (separate opt-in consent)',
  },
  {
    feature: 'Portfolio Tracking (Manual Entry)',
    freeValue: '1 tracked portfolio (20 holdings)',
    paidValue: '10 tracked portfolios (500 holdings)',
  },
  {
    feature: 'Risk Analysis & Daily Reports',
    freeValue: 'Basic Market Reports & Essential Risk',
    paidValue: 'Full IST Reports, Archive & Deep Risk Analytics',
  },
  {
    feature: 'Risk, Legal & Data Disclosures',
    freeValue: 'Always Included (Unrestricted)',
    paidValue: 'Always Included (Unrestricted)',
  },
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
  const { isAuthenticated, executeWithAuth, refreshSession, resolveEffectiveTier } = useAuth();
  const effectiveTier = resolveEffectiveTier(previewTier);
  const [catalog, setCatalog] = useState<SubscriptionCatalogResponse | null>(null);
  const [mySubscription, setMySubscription] = useState<SubscriptionMeResponse | null>(null);
  const [payments, setPayments] = useState<SubscriptionPaymentRecordDto[]>([]);
  const [invoices, setInvoices] = useState<SubscriptionInvoiceRecordDto[]>([]);
  const [billingCycle, setBillingCycle] = useState<'MONTHLY' | 'ANNUAL'>('MONTHLY');
  const [billingConsent, setBillingConsent] = useState(false);
  const [checkoutSession, setCheckoutSession] = useState<SubscriptionCheckoutSessionDto | null>(null);
  const [verifyPaymentId, setVerifyPaymentId] = useState('');
  const [verifySignature, setVerifySignature] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadAccountBillingData = useCallback(async () => {
    if (!isAuthenticated) {
      setMySubscription(null);
      setPayments([]);
      setInvoices([]);
      return;
    }
    try {
      const [subRes, payRes, invRes] = await Promise.all([
        executeWithAuth((token) => fetchMySubscription(token)),
        executeWithAuth((token) => fetchMySubscriptionPaymentsApi(token)).catch(() => ({
          payments: [],
        })),
        executeWithAuth((token) => fetchMySubscriptionInvoicesApi(token)).catch(() => ({
          invoices: [],
        })),
      ]);
      setMySubscription(subRes);
      setPayments(payRes.payments);
      setInvoices(invRes.invoices);
    } catch {
      // Keep public plan catalog accessible
    }
  }, [executeWithAuth, isAuthenticated]);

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
    void loadAccountBillingData();
  }, [loadAccountBillingData]);

  const paidPlan = catalog?.plans.find((p) => p.tier === 'PAID');
  const activeCyclePriceInr =
    billingCycle === 'ANNUAL'
      ? paidPlan?.billing.annualPriceInr ?? null
      : paidPlan?.billing.monthlyPriceInr ?? null;

  const paidPriceLabel =
    activeCyclePriceInr !== null
      ? `₹${activeCyclePriceInr} / ${billingCycle === 'ANNUAL' ? 'year' : 'month'}`
      : 'Pricing unconfigured in environment — checkout unavailable';

  const checkoutBlockedByCompliance = Boolean(
    catalog?.complianceGate?.gateEnabled && !catalog?.complianceGate?.checkoutAllowed,
  );
  const canCheckout = Boolean(
    isAuthenticated &&
      catalog?.paymentGatewayConfigured &&
      activeCyclePriceInr !== null &&
      !checkoutBlockedByCompliance,
  );

  const handleStartCheckout = async () => {
    setErrorMessage(null);
    setStatusNotice(null);
    if (!billingConsent) {
      setErrorMessage('Please confirm the non-custodial software subscription terms before proceeding.');
      return;
    }
    setBusyAction('checkout');
    try {
      const res = await executeWithAuth((token) =>
        createSubscriptionCheckoutApi(token, {
          billingCycle,
          billingConsentAccepted: true,
          returnUrl: window.location.href,
        }),
      );
      setCheckoutSession(res.checkoutSession);
      setStatusNotice(
        `Order ${res.checkoutSession.gatewayOrderId} created for ₹${res.checkoutSession.amountInr} (${res.checkoutSession.currency}). Complete checkout via ${res.checkoutSession.providerId} and submit signature verification below.`,
      );
      await loadAccountBillingData();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to initiate subscription checkout.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleVerifyPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkoutSession) return;
    setErrorMessage(null);
    setStatusNotice(null);
    setBusyAction('verify');
    try {
      const res = await executeWithAuth((token) =>
        verifySubscriptionCheckoutApi(token, {
          paymentRecordId: checkoutSession.paymentRecordId,
          gatewayOrderId: checkoutSession.gatewayOrderId,
          gatewayPaymentId: verifyPaymentId.trim(),
          gatewaySignature: verifySignature.trim(),
        }),
      );
      setCheckoutSession(null);
      setVerifyPaymentId('');
      setVerifySignature('');
      setStatusNotice(
        `Subscription activated! Invoice ${res.invoice.invoiceNumber} issued for ₹${res.invoice.amountInr}.`,
      );
      await refreshSession().catch(() => undefined);
      await loadAccountBillingData();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Payment signature verification failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCancelSubscription = async () => {
    setErrorMessage(null);
    setStatusNotice(null);
    setBusyAction('cancel');
    try {
      const res = await executeWithAuth((token) =>
        cancelSubscriptionApi(token, 'Cancelled by subscriber from Plans & Upgrade page.'),
      );
      setStatusNotice(
        `Auto-renewal cancelled. Paid Intelligence access remains active until ${
          res.subscription.expiresAt
            ? new Date(res.subscription.expiresAt).toLocaleDateString()
            : 'end of current cycle'
        }.`,
      );
      await loadAccountBillingData();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to cancel subscription.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <ResponsiveContainer className="space-y-6">
      {/* Non-Custodial Separation Notice */}
      <GlassCard variant="emerald" padding="md">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
              <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Software Subscription Fees Only — Zero Investment Custody</span>
            </div>
            <p className="text-xs leading-relaxed text-[var(--ts-text-secondary)]">
              TradeSmart AI is a non-custodial market intelligence and manual portfolio tracking
              platform. Subscription fees cover software intelligence access in INR only — never
              investment deposits, wallets, brokerage commissions, or order execution.
            </p>
          </div>

          {isAuthenticated && mySubscription ? (
            <div className="shrink-0 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs">
              <span className="block font-semibold text-emerald-300">
                Active Tier: {mySubscription.effectiveTier} ({mySubscription.subscription?.status ?? 'ACTIVE'})
              </span>
              <span className="text-[var(--ts-text-muted)] ts-tabular">
                {mySubscription.usage.watchlistsUsed} watchlists · {mySubscription.usage.portfoliosUsed} portfolios
                {mySubscription.subscription?.expiresAt
                  ? ` · Valid until ${new Date(mySubscription.subscription.expiresAt).toLocaleDateString()}`
                  : ''}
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

      {checkoutBlockedByCompliance && (
        <div className="flex items-start gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-100">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
          <div>
            <p className="font-semibold text-amber-200">
              Pre-Launch Compliance Gate Active — Paid Checkout Blocked
            </p>
            <p className="mt-1 text-amber-100/90">
              Missing compliance verifications:{' '}
              {catalog?.complianceGate?.missingVerifications.join(', ') || 'Legal & licensing review'}.
              Free tier access remains operational.
            </p>
          </div>
        </div>
      )}

      {errorMessage && <ErrorState message={errorMessage} />}
      {statusNotice && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
          <span>{statusNotice}</span>
        </div>
      )}
      {!catalog && !errorMessage && <LoadingSkeleton variant="table" rows={5} />}

      {catalog && (
        <>
          {/* Billing cycle switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold text-white">Subscription Plans &amp; Billing</h1>
              <p className="text-xs text-[var(--ts-text-muted)]">
                Prices are read dynamically from server configuration ({catalog.currency}).
              </p>
            </div>
            <div className="inline-flex rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-1 text-xs">
              <button
                type="button"
                onClick={() => setBillingCycle('MONTHLY')}
                className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                  billingCycle === 'MONTHLY'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'text-[var(--ts-text-muted)] hover:text-white'
                }`}
              >
                Monthly Billing
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle('ANNUAL')}
                className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                  billingCycle === 'ANNUAL'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'text-[var(--ts-text-muted)] hover:text-white'
                }`}
              >
                Annual Billing
              </button>
            </div>
          </div>

          <div className="grid gap-6 md:grid-cols-2">
            {catalog.plans.map((plan) => {
              const isPaid = plan.tier === 'PAID';
              const isUserCurrent = mySubscription?.effectiveTier === plan.tier;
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
                        {isUserCurrent
                          ? `Current Plan (${mySubscription?.subscription?.status ?? 'ACTIVE'})`
                          : previewTier === plan.tier
                            ? 'Active UI Preview'
                            : 'Available Tier'}
                      </span>
                    </div>

                    <h2 className="text-xl font-bold text-white">{plan.displayName}</h2>
                    <p className="text-sm text-[var(--ts-text-secondary)]">{plan.description}</p>

                    <div className="border-y border-[var(--ts-border-subtle)] py-3">
                      <p className="text-lg font-semibold text-white ts-tabular">
                        {isPaid ? paidPriceLabel : '₹0 (Free Forever)'}
                      </p>
                      <p className="mt-1 text-xs text-[var(--ts-text-subtle)]">
                        {isPaid
                          ? `Payment gateway: ${
                              catalog.paymentGatewayConfigured
                                ? `${catalog.paymentGatewayProvider.toUpperCase()} (INR)`
                                : 'Unconfigured (Checkout fail-closed)'
                            }`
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

                    {isPaid && isAuthenticated && (
                      <label className="flex items-start gap-2 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3 text-xs text-[var(--ts-text-secondary)]">
                        <input
                          type="checkbox"
                          checked={billingConsent}
                          onChange={(e) => setBillingConsent(e.target.checked)}
                          className="mt-0.5 accent-emerald-500"
                        />
                        <span>
                          I confirm this payment is solely a software intelligence subscription fee in
                          INR (non-custodial, zero brokerage/wallet balance).
                        </span>
                      </label>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    {isPaid ? (
                      <>
                        <PrimaryButton
                          size="sm"
                          loading={busyAction === 'checkout'}
                          disabled={!canCheckout}
                          onClick={() => void handleStartCheckout()}
                          leftIcon={<Crown className="h-4 w-4" aria-hidden="true" />}
                        >
                          {!isAuthenticated
                            ? 'Sign In to Subscribe'
                            : checkoutBlockedByCompliance
                              ? 'Blocked by Compliance Gate'
                              : !catalog.paymentGatewayConfigured
                                ? 'Gateway Unconfigured'
                                : activeCyclePriceInr === null
                                  ? 'Pricing Unconfigured'
                                  : `Subscribe (${billingCycle})`}
                        </PrimaryButton>

                        {isAuthenticated &&
                          mySubscription?.effectiveTier === 'PAID' &&
                          mySubscription.subscription?.status === 'ACTIVE' && (
                            <SecondaryButton
                              size="sm"
                              loading={busyAction === 'cancel'}
                              onClick={() => void handleCancelSubscription()}
                              leftIcon={<XCircle className="h-4 w-4" aria-hidden="true" />}
                            >
                              Cancel Renewal
                            </SecondaryButton>
                          )}
                      </>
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

          {/* Pending Gateway Signature Verification Panel (when order created) */}
          {checkoutSession && (
            <GlassCard variant="emerald" padding="md" className="space-y-4">
              <div>
                <h2 className="text-base font-semibold text-white">
                  Verify Gateway Payment ({checkoutSession.providerId.toUpperCase()})
                </h2>
                <p className="text-xs text-[var(--ts-text-secondary)]">
                  Order ID <span className="font-mono text-white">{checkoutSession.gatewayOrderId}</span>{' '}
                  · Amount{' '}
                  <span className="font-semibold text-emerald-300 ts-tabular">
                    ₹{checkoutSession.amountInr} {checkoutSession.currency}
                  </span>{' '}
                  · Purpose: {checkoutSession.purpose}
                </p>
              </div>

              <form onSubmit={handleVerifyPayment} className="grid gap-3 sm:grid-cols-3 sm:items-end">
                <TextInput
                  label="Gateway Payment ID"
                  value={verifyPaymentId}
                  onChange={(e) => setVerifyPaymentId(e.target.value)}
                  placeholder="pay_..."
                  required
                />
                <TextInput
                  label="HMAC Checkout Signature"
                  value={verifySignature}
                  onChange={(e) => setVerifySignature(e.target.value)}
                  placeholder="64-char hex HMAC signature"
                  required
                />
                <PrimaryButton type="submit" size="sm" loading={busyAction === 'verify'}>
                  Verify &amp; Activate Plan
                </PrimaryButton>
              </form>
            </GlassCard>
          )}

          {/* Authenticated Payment & Invoice History */}
          {isAuthenticated && (
            <div className="grid gap-6 lg:grid-cols-2">
              <GlassCard padding="md" className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-white">Subscription Payment History</h2>
                  <span className="text-xs text-[var(--ts-text-muted)]">{payments.length} record(s)</span>
                </div>
                {payments.length === 0 ? (
                  <p className="text-xs text-[var(--ts-text-muted)]">
                    No subscription checkout attempts recorded yet.
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)]">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--ts-border-subtle)] text-[var(--ts-text-muted)]">
                          <th className="px-3 py-2">Date</th>
                          <th className="px-3 py-2">Cycle</th>
                          <th className="px-3 py-2">Amount</th>
                          <th className="px-3 py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--ts-border-subtle)]">
                        {payments.map((p) => (
                          <tr key={p.id}>
                            <td className="px-3 py-2 text-[var(--ts-text-secondary)]">
                              {new Date(p.createdAt).toLocaleDateString()}
                            </td>
                            <td className="px-3 py-2 text-white">{p.billingCycle}</td>
                            <td className="px-3 py-2 font-medium text-white ts-tabular">
                              ₹{p.amountInr} {p.currency}
                            </td>
                            <td className="px-3 py-2 text-emerald-300">{p.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </GlassCard>

              <GlassCard padding="md" className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="flex items-center gap-2 text-base font-semibold text-white">
                    <Receipt className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                    <span>Subscription Invoices</span>
                  </h2>
                  <span className="text-xs text-[var(--ts-text-muted)]">{invoices.length} invoice(s)</span>
                </div>
                {invoices.length === 0 ? (
                  <p className="text-xs text-[var(--ts-text-muted)]">
                    Invoices are generated automatically once a subscription payment is verified.
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)]">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--ts-border-subtle)] text-[var(--ts-text-muted)]">
                          <th className="px-3 py-2">Invoice #</th>
                          <th className="px-3 py-2">Amount</th>
                          <th className="px-3 py-2">Period End</th>
                          <th className="px-3 py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--ts-border-subtle)]">
                        {invoices.map((inv) => (
                          <tr key={inv.id}>
                            <td className="px-3 py-2 font-mono text-white">{inv.invoiceNumber}</td>
                            <td className="px-3 py-2 font-medium text-white ts-tabular">
                              ₹{inv.amountInr} {inv.currency}
                            </td>
                            <td className="px-3 py-2 text-[var(--ts-text-secondary)]">
                              {new Date(inv.periodEnd).toLocaleDateString()}
                            </td>
                            <td className="px-3 py-2 text-emerald-300">{inv.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </GlassCard>
            </div>
          )}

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
