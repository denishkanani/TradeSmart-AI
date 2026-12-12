import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Mail, Scale, ShieldAlert } from 'lucide-react';
import type { NavRouteId } from '../config/navigation';
import { fetchComplianceReadinessPublicApi } from '../services/apiClient';
import type { ComplianceReadinessReportDto } from '../types/foundation';
import { GlassCard, PrimaryButton, ResponsiveContainer } from '../components/ui';

const POLICY_SECTIONS = [
  {
    id: 'financial-disclaimer',
    title: '1. Financial & Non-Advisory Disclaimer',
    body: 'TradeSmart AI is a market intelligence, research, and portfolio tracking software platform. It is NOT a SEBI-registered investment adviser, research analyst, stock broker, bank, or depository participant. All stock insights, signals, and AI summaries are strictly educational and informational—never personalized financial advice or guaranteed returns. Before launching personalized securities recommendations in India, applicable SEBI requirements and legal counsel review will be completed.',
  },
  {
    id: 'risk-disclosure',
    title: '2. Equity Market Risk Disclosure',
    body: 'Investing and trading in NSE and BSE equities involve substantial risk of capital loss. Market volatility, liquidity gaps, macro events, and company-specific risks can cause losses exceeding expectations. Users make independent investment decisions through their own bank and SEBI-registered brokerage accounts.',
  },
  {
    id: 'data-source-disclosure',
    title: '3. Market Data Source & Provenance Disclosure',
    body: 'Every price quote, index value, and historical series displayed in TradeSmart AI carries provenance metadata identifying source, exchange (NSE/BSE), market timestamp, fetch timestamp, and feed mode (LIVE, DELAYED, HISTORICAL, or MOCK). Delayed, historical, or mock data is never represented as licensed real-time exchange data.',
  },
  {
    id: 'terms-conditions',
    title: '4. Terms and Conditions (Architecture Baseline)',
    body: 'Platform access grants a non-transferable license to view market analytics, configure watchlists/alerts, and track manually entered holdings. Automated trade execution, fund custody, and scraping/redistribution of licensed exchange data are prohibited.',
  },
  {
    id: 'privacy-policy',
    title: '5. DPDP Privacy Policy & Data Rights',
    body: 'Under the Digital Personal Data Protection Act, 2023 & DPDP Rules, 2025, TradeSmart AI processes only account, subscription, and user-entered portfolio tracking records required to deliver software intelligence. Users may review/withdraw consents, export personal data in JSON, or request full account erasure from Account & Security.',
  },
  {
    id: 'cancellation-policy',
    title: '6. Subscription Cancellation Policy',
    body: 'Paid software subscriptions may be cancelled at any time before renewal. Access to Paid Intelligence Tier features continues through the remainder of the active billing period, after which the account transitions cleanly back to the Free Intelligence Tier without affecting manually tracked holdings.',
  },
  {
    id: 'refund-policy',
    title: '7. Refund & RBI Recurring Billing Policy',
    body: 'Subscription billing applies strictly to software access fees in INR (never investment capital). Duplicate-charge reversals and gateway refunds are auditable via Razorpay/Cashfree, and no raw payment card credentials are stored on TradeSmart AI servers.',
  },
] as const;

export interface LegalDisclosuresPageProps {
  onNavigate: (route: NavRouteId) => void;
}

export function LegalDisclosuresPage({ onNavigate }: LegalDisclosuresPageProps) {
  const [readiness, setReadiness] = useState<ComplianceReadinessReportDto | null>(null);
  const [retentionDays, setRetentionDays] = useState<number>(365);

  useEffect(() => {
    const controller = new AbortController();
    fetchComplianceReadinessPublicApi(controller.signal)
      .then((res) => {
        setReadiness(res.readiness);
        setRetentionDays(res.dataRetentionDays);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  return (
    <ResponsiveContainer className="space-y-6">
      <GlassCard variant="default" padding="lg" className="space-y-5">
        <div className="flex flex-col gap-3 border-b border-[var(--ts-border-subtle)] pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg border border-emerald-500/35 bg-emerald-500/10 text-emerald-400">
              <Scale className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h1 className="text-xl font-bold text-white">Legal, Risk &amp; Regulatory Disclosures</h1>
              <p className="text-xs text-[var(--ts-text-muted)]">
                Always accessible on both Free and Paid tiers — never paywalled.
              </p>
            </div>
          </div>

          <PrimaryButton size="sm" onClick={() => onNavigate('overview')}>
            Back to Overview
          </PrimaryButton>
        </div>

        <div className="flex items-start gap-3 rounded-lg border border-amber-500/35 bg-amber-500/10 p-4 text-xs leading-relaxed text-amber-100">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
          <p>
            <strong>Non-Custodial Boundary:</strong> TradeSmart AI never accepts investment deposits,
            does not provide an investment wallet, and does not execute stock trades.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {POLICY_SECTIONS.map((section) => (
            <section
              key={section.id}
              className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-4"
            >
              <h2 className="text-sm font-semibold text-white">{section.title}</h2>
              <p className="mt-2 text-xs leading-relaxed text-[var(--ts-text-secondary)]">
                {section.body}
              </p>
            </section>
          ))}
        </div>

        {/* Dynamic Regulatory Readiness & Grievance Officer Disclosure */}
        <div className="grid gap-4 md:grid-cols-2">
          <section className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-4 space-y-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <ShieldAlert className="h-4 w-4 text-emerald-400" aria-hidden="true" />
              <h2>Pre-Launch Compliance &amp; Retention Status</h2>
            </div>
            <p className="text-xs text-[var(--ts-text-secondary)]">
              Configured data retention window:{' '}
              <span className="font-semibold text-white">{retentionDays} days</span>.
            </p>
            {readiness && (
              <div className="space-y-1 text-xs text-[var(--ts-text-secondary)]">
                <p>
                  Compliance Gate:{' '}
                  <span className="font-semibold text-white">
                    {readiness.gateEnabled ? 'Enabled (Enforcing)' : 'Monitoring Mode'}
                  </span>
                </p>
                <p className="flex items-center gap-1.5">
                  <CheckCircle2
                    className={`h-3.5 w-3.5 ${
                      readiness.launchReady ? 'text-emerald-400' : 'text-amber-400'
                    }`}
                    aria-hidden="true"
                  />
                  <span>
                    {readiness.launchReady
                      ? 'All pre-launch legal, data licensing & registration flags verified.'
                      : `Pending operator sign-offs: ${readiness.missingVerifications.join(', ')}`}
                  </span>
                </p>
              </div>
            )}
          </section>

          <section className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-4 space-y-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Mail className="h-4 w-4 text-emerald-400" aria-hidden="true" />
              <h2>DPDP Grievance Officer</h2>
            </div>
            {readiness?.grievanceOfficer.configured ? (
              <div className="space-y-1 text-xs text-[var(--ts-text-secondary)]">
                <p>
                  <strong className="text-white">Name:</strong> {readiness.grievanceOfficer.name}
                </p>
                <p>
                  <strong className="text-white">Email:</strong> {readiness.grievanceOfficer.email}
                </p>
                {readiness.grievanceOfficer.phone && (
                  <p>
                    <strong className="text-white">Phone:</strong> {readiness.grievanceOfficer.phone}
                  </p>
                )}
                {readiness.grievanceOfficer.address && (
                  <p>
                    <strong className="text-white">Office:</strong> {readiness.grievanceOfficer.address}
                  </p>
                )}
              </div>
            ) : (
              <p className="text-xs text-[var(--ts-text-secondary)]">
                Grievance Officer contact details (GRIEVANCE_OFFICER_NAME, GRIEVANCE_OFFICER_EMAIL)
                must be populated in deployment configuration prior to public commercial launch.
              </p>
            )}
          </section>
        </div>
      </GlassCard>
    </ResponsiveContainer>
  );
}
