import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Webhook,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  fetchAdminAuditLogsApi,
  fetchAdminMonitoringOverviewApi,
  fetchAdminPaymentsApi,
  fetchAdminWebhookEventsApi,
  issueAdminRefundApi,
} from '../services/apiClient';
import type {
  AdminMonitoringOverviewDto,
  AuditLogRecordDto,
  ComponentHealthStateDto,
  PaymentRefundRecordDto,
  PaymentWebhookEventRecordDto,
  SubscriptionPaymentRecordDto,
} from '../types/foundation';
import {
  EmptyState,
  ErrorState,
  GlassCard,
  LoadingSkeleton,
  PrimaryButton,
  ResponsiveContainer,
  SecondaryButton,
  TextInput,
} from '../components/ui';

function statusBadgeClasses(state: ComponentHealthStateDto | undefined): string {
  if (state === 'Operational') return 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300';
  if (state === 'Degraded') return 'border-amber-500/40 bg-amber-500/10 text-amber-200';
  if (state === 'Unavailable') return 'border-rose-500/40 bg-rose-500/10 text-rose-300';
  return 'border-slate-500/40 bg-slate-500/10 text-slate-300';
}

export function AdminMonitoringPage() {
  const { user, isAuthenticated, executeWithAuth } = useAuth();
  const isAdmin = Boolean(isAuthenticated && user?.role === 'ADMIN');

  const [overview, setOverview] = useState<AdminMonitoringOverviewDto | null>(null);
  const [payments, setPayments] = useState<SubscriptionPaymentRecordDto[]>([]);
  const [refunds, setRefunds] = useState<PaymentRefundRecordDto[]>([]);
  const [webhooks, setWebhooks] = useState<PaymentWebhookEventRecordDto[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecordDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [refundTargetId, setRefundTargetId] = useState<string | null>(null);
  const [refundReason, setRefundReason] = useState('');
  const [busyRefund, setBusyRefund] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadMonitoringData = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    setErrorMessage(null);
    try {
      const [ov, payRes, whRes, logRes] = await Promise.all([
        executeWithAuth((token) => fetchAdminMonitoringOverviewApi(token)),
        executeWithAuth((token) => fetchAdminPaymentsApi(token, 40)),
        executeWithAuth((token) => fetchAdminWebhookEventsApi(token, 40)),
        executeWithAuth((token) => fetchAdminAuditLogsApi(token, 40)),
      ]);
      setOverview(ov);
      setPayments(payRes.payments);
      setRefunds(payRes.refunds);
      setWebhooks(whRes.events);
      setAuditLogs(logRes.logs);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to load admin monitoring data.');
    } finally {
      setLoading(false);
    }
  }, [executeWithAuth, isAdmin]);

  useEffect(() => {
    void loadMonitoringData();
  }, [loadMonitoringData]);

  const handleIssueRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundTargetId) return;
    setErrorMessage(null);
    setStatusNotice(null);
    setBusyRefund(true);
    try {
      const res = await executeWithAuth((token) =>
        issueAdminRefundApi(token, refundTargetId, { reason: refundReason.trim() }),
      );
      setStatusNotice(
        `Refund ${res.refund.gatewayRefundId ?? res.refund.id} issued for ₹${res.refund.amountInr}.`,
      );
      setRefundTargetId(null);
      setRefundReason('');
      await loadMonitoringData();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Refund processing failed.');
    } finally {
      setBusyRefund(false);
    }
  };

  if (!isAdmin) {
    return (
      <ResponsiveContainer>
        <GlassCard padding="lg">
          <EmptyState
            icon={<ShieldAlert className="h-6 w-6 text-amber-400" aria-hidden="true" />}
            title="ADMIN Role Required"
            description="Infrastructure diagnostics, payment refunds, webhook inspection, compliance gate telemetry, and audit logs are strictly restricted to authenticated ADMIN accounts."
          />
        </GlassCard>
      </ResponsiveContainer>
    );
  }

  return (
    <ResponsiveContainer className="space-y-6">
      <GlassCard
        padding="md"
        className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
      >
        <div>
          <p className="text-xs font-semibold text-emerald-400">Admin Observability &amp; Operations</p>
          <h1 className="text-xl font-bold text-white">
            Payments, Redis Scaling, Rate Limits &amp; Compliance Readiness
          </h1>
        </div>
        <SecondaryButton
          size="sm"
          loading={loading}
          onClick={() => void loadMonitoringData()}
          leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
        >
          Refresh Telemetry
        </SecondaryButton>
      </GlassCard>

      {errorMessage && <ErrorState message={errorMessage} />}
      {statusNotice && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-200">
          <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <span>{statusNotice}</span>
        </div>
      )}

      {!overview && loading && <LoadingSkeleton variant="table" rows={6} />}

      {overview && (
        <>
          {/* Infrastructure & Compliance Summary Grid */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <GlassCard padding="md" className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 text-[var(--ts-text-muted)]">
                  <Database className="h-3.5 w-3.5" aria-hidden="true" />
                  Redis Cache
                </span>
                <span
                  className={`rounded border px-2 py-0.5 text-[11px] font-medium ${statusBadgeClasses(
                    overview.redis.health?.status,
                  )}`}
                >
                  {overview.redis.health?.status ?? 'Unconfigured'}
                </span>
              </div>
              <p className="text-sm font-semibold text-white">
                {overview.redis.diagnostics?.backend ?? 'in-memory-ttl'}
              </p>
              <p className="text-xs text-[var(--ts-text-secondary)] ts-tabular">
                Hits {overview.redis.diagnostics?.hits ?? 0} · Misses{' '}
                {overview.redis.diagnostics?.misses ?? 0} · Fallbacks{' '}
                {overview.redis.diagnostics?.fallbackCount ?? 0}
              </p>
            </GlassCard>

            <GlassCard padding="md" className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 text-[var(--ts-text-muted)]">
                  <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                  Rate Limiter
                </span>
                <span className="text-[11px] text-emerald-300">Active Policies</span>
              </div>
              <p className="text-sm font-semibold text-white ts-tabular">
                {overview.rateLimiting?.totalBlocked ?? 0} Blocked /{' '}
                {overview.rateLimiting?.totalAllowed ?? 0} Allowed
              </p>
              <p className="text-xs text-[var(--ts-text-secondary)]">
                Recent events: {overview.rateLimiting?.recentBlockedEvents.length ?? 0}
              </p>
            </GlassCard>

            <GlassCard padding="md" className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 text-[var(--ts-text-muted)]">
                  <Webhook className="h-3.5 w-3.5" aria-hidden="true" />
                  Subscriptions &amp; Revenue
                </span>
                <span className="text-[11px] text-emerald-300">INR SaaS Fees</span>
              </div>
              <p className="text-sm font-semibold text-white ts-tabular">
                ₹{overview.paymentSummary.capturedVolumeInr.toFixed(2)} Captured
              </p>
              <p className="text-xs text-[var(--ts-text-secondary)] ts-tabular">
                Paid Active: {overview.subscriptionSummary.paidActive} · Cancelled:{' '}
                {overview.subscriptionSummary.paidCancelled} · Failed Webhooks:{' '}
                {overview.paymentSummary.webhookFailedCount}
              </p>
            </GlassCard>

            <GlassCard padding="md" className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 text-[var(--ts-text-muted)]">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  Compliance Gate
                </span>
                <span
                  className={`rounded border px-2 py-0.5 text-[11px] font-medium ${statusBadgeClasses(
                    overview.compliance?.status,
                  )}`}
                >
                  {overview.compliance?.status ?? 'Unconfigured'}
                </span>
              </div>
              <p className="text-sm font-semibold text-white">
                {overview.compliance?.gateEnabled ? 'Gate Enforcing' : 'Advisory Check'}
              </p>
              <p className="text-xs text-[var(--ts-text-secondary)]">
                Missing: {overview.compliance?.missingVerifications.length ?? 0} sign-off(s)
              </p>
            </GlassCard>
          </div>

          {/* Compliance Gate Checklist & Payment Providers */}
          <div className="grid gap-6 lg:grid-cols-2">
            <GlassCard padding="md" className="space-y-3">
              <h2 className="text-base font-semibold text-white">Pre-Launch Compliance Checklist</h2>
              {overview.compliance && (
                <div className="grid gap-2 sm:grid-cols-2 text-xs">
                  {Object.entries(overview.compliance.checks).map(([key, passed]) => (
                    <div
                      key={key}
                      className="flex items-center justify-between rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] px-3 py-2"
                    >
                      <span className="text-[var(--ts-text-secondary)]">{key}</span>
                      {passed ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                      ) : (
                        <AlertTriangle className="h-4 w-4 text-amber-400" aria-hidden="true" />
                      )}
                    </div>
                  ))}
                </div>
              )}
            </GlassCard>

            <GlassCard padding="md" className="space-y-3">
              <h2 className="text-base font-semibold text-white">Payment Gateway Providers</h2>
              <div className="space-y-2 text-xs">
                {overview.paymentProviders.map((prov) => (
                  <div
                    key={prov.providerId}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3"
                  >
                    <div>
                      <p className="font-semibold text-white uppercase">{prov.providerId}</p>
                      <p className="text-[var(--ts-text-secondary)]">{prov.message}</p>
                    </div>
                    <span
                      className={`shrink-0 rounded border px-2 py-0.5 text-[11px] font-medium ${statusBadgeClasses(
                        prov.status,
                      )}`}
                    >
                      {prov.status}
                    </span>
                  </div>
                ))}
              </div>
            </GlassCard>
          </div>

          {/* Refund Modal Form */}
          {refundTargetId && (
            <GlassCard variant="emerald" padding="md" className="space-y-3">
              <h2 className="text-sm font-semibold text-white">
                Issue Full Refund for Payment {refundTargetId}
              </h2>
              <form onSubmit={handleIssueRefund} className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="flex-1">
                  <TextInput
                    label="Audit Refund Reason"
                    value={refundReason}
                    onChange={(e) => setRefundReason(e.target.value)}
                    placeholder="e.g., Duplicate charge verified or within statutory refund window"
                    required
                  />
                </div>
                <div className="flex gap-2">
                  <PrimaryButton type="submit" size="sm" loading={busyRefund}>
                    Confirm Gateway Refund
                  </PrimaryButton>
                  <SecondaryButton size="sm" onClick={() => setRefundTargetId(null)}>
                    Cancel
                  </SecondaryButton>
                </div>
              </form>
            </GlassCard>
          )}

          {/* Payments & Refunds Table */}
          <GlassCard padding="md" className="space-y-3">
            <h2 className="text-base font-semibold text-white">
              Subscription Payments &amp; Refunds ({payments.length} / {refunds.length})
            </h2>
            <div className="overflow-x-auto rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)]">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--ts-border-subtle)] text-[var(--ts-text-muted)]">
                    <th className="px-3 py-2">Payment ID</th>
                    <th className="px-3 py-2">Gateway</th>
                    <th className="px-3 py-2">Amount</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ts-border-subtle)]">
                  {payments.map((p) => (
                    <tr key={p.id}>
                      <td className="px-3 py-2 font-mono text-white">{p.id.slice(0, 12)}</td>
                      <td className="px-3 py-2 text-[var(--ts-text-secondary)]">
                        {p.gatewayProvider} ({p.billingCycle})
                      </td>
                      <td className="px-3 py-2 font-medium text-white ts-tabular">
                        ₹{p.amountInr} {p.currency}
                      </td>
                      <td className="px-3 py-2 text-emerald-300">{p.status}</td>
                      <td className="px-3 py-2">
                        {p.status === 'CAPTURED' && (
                          <SecondaryButton
                            size="sm"
                            onClick={() => setRefundTargetId(p.id)}
                            leftIcon={<RotateCcw className="h-3 w-3" aria-hidden="true" />}
                          >
                            Refund
                          </SecondaryButton>
                        )}
                      </td>
                    </tr>
                  ))}
                  {payments.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-3 py-4 text-center text-[var(--ts-text-muted)]">
                        No payment records found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </GlassCard>

          {/* Webhook Events & Audit Logs */}
          <div className="grid gap-6 lg:grid-cols-2">
            <GlassCard padding="md" className="space-y-3">
              <h2 className="text-base font-semibold text-white">
                Payment Webhook Events ({webhooks.length})
              </h2>
              <div className="overflow-x-auto rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)]">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--ts-border-subtle)] text-[var(--ts-text-muted)]">
                      <th className="px-3 py-2">Event</th>
                      <th className="px-3 py-2">Sig Verified</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--ts-border-subtle)]">
                    {webhooks.map((w) => (
                      <tr key={w.id}>
                        <td className="px-3 py-2 text-white">
                          <span className="font-medium">{w.eventType}</span>
                          <span className="block font-mono text-[10px] text-[var(--ts-text-muted)]">
                            {w.eventId}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-emerald-300">
                          {w.signatureVerified ? 'HMAC OK' : 'Invalid'}
                        </td>
                        <td className="px-3 py-2 text-[var(--ts-text-secondary)]">
                          {w.processingStatus}
                        </td>
                      </tr>
                    ))}
                    {webhooks.length === 0 && (
                      <tr>
                        <td colSpan={3} className="px-3 py-4 text-center text-[var(--ts-text-muted)]">
                          No webhook events recorded yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </GlassCard>

            <GlassCard padding="md" className="space-y-3">
              <h2 className="text-base font-semibold text-white">
                Compliance &amp; Security Audit Trail ({auditLogs.length})
              </h2>
              <div className="overflow-x-auto rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)]">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--ts-border-subtle)] text-[var(--ts-text-muted)]">
                      <th className="px-3 py-2">Action</th>
                      <th className="px-3 py-2">Resource</th>
                      <th className="px-3 py-2">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--ts-border-subtle)]">
                    {auditLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="px-3 py-2 font-medium text-white">{log.action}</td>
                        <td className="px-3 py-2 text-[var(--ts-text-secondary)]">{log.resourceType}</td>
                        <td className="px-3 py-2 text-[var(--ts-text-muted)]">
                          {new Date(log.createdAt).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                    {auditLogs.length === 0 && (
                      <tr>
                        <td colSpan={3} className="px-3 py-4 text-center text-[var(--ts-text-muted)]">
                          No audit logs recorded yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </GlassCard>
          </div>
        </>
      )}
    </ResponsiveContainer>
  );
}
