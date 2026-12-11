import { AlertTriangle, Scale } from 'lucide-react';
import type { NavRouteId } from '../config/navigation';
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
    title: '5. Privacy Policy (Architecture Baseline)',
    body: 'TradeSmart AI collects only account, subscription, and user-entered portfolio tracking records required to operate the service. No bank passwords, demat credentials, or brokerage trading PINs are ever requested or stored.',
  },
  {
    id: 'cancellation-policy',
    title: '6. Subscription Cancellation Policy',
    body: 'Paid software subscriptions may be cancelled at any time before renewal. Access to Paid Intelligence Tier features continues through the remainder of the active billing period, after which the account transitions cleanly back to the Free Intelligence Tier without affecting manually tracked holdings.',
  },
  {
    id: 'refund-policy',
    title: '7. Refund Policy',
    body: 'Subscription billing is strictly for software access fees (never investment capital). Refund eligibility windows, duplicate-charge reversals, and pro-rata statutory handling will be governed by the approved payment gateway policy published prior to commercial billing launch.',
  },
] as const;

export interface LegalDisclosuresPageProps {
  onNavigate: (route: NavRouteId) => void;
}

export function LegalDisclosuresPage({ onNavigate }: LegalDisclosuresPageProps) {
  return (
    <ResponsiveContainer className="space-y-6">
      <GlassCard variant="default" padding="lg" className="space-y-4">
        <div className="flex flex-col gap-3 border-b border-[var(--ts-border-subtle)] pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg border border-emerald-500/35 bg-emerald-500/10 text-emerald-400">
              <Scale className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h1 className="text-xl font-bold text-white">Legal, Risk &amp; Data Source Disclosures</h1>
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
            <strong>Non-Custodial Boundary:</strong> TradeSmart AI never accepts investment deposits, does not provide an
            investment wallet, and does not execute stock trades.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {POLICY_SECTIONS.map((section) => (
            <section
              key={section.id}
              className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-4"
            >
              <h2 className="text-sm font-semibold text-white">{section.title}</h2>
              <p className="mt-2 text-xs leading-relaxed text-[var(--ts-text-secondary)]">{section.body}</p>
            </section>
          ))}
        </div>
      </GlassCard>
    </ResponsiveContainer>
  );
}
