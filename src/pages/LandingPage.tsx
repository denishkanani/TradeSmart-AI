import { useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Bookmark,
  BrainCircuit,
  Briefcase,
  CandlestickChart,
  Check,
  Crown,
  FileText,
  Menu,
  ShieldAlert,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { NavRouteId } from '../config/navigation';
import { useAuth } from '../context/AuthContext';
import { fetchMarketOverview, fetchSubscriptionPlans } from '../services/apiClient';
import type {
  MarketOverviewResponseDto,
  SubscriptionCatalogResponse,
  SubscriptionTier,
} from '../types/foundation';
import { formatInrAmount } from '../utils/dashboardModel';
import { formatIstTimestamp } from '../utils/marketStatus';
import {
  CinematicBullVisual,
  ErrorState,
  GlassCard,
  IconButton,
  LoadingSkeleton,
  PrimaryButton,
  ResponsiveContainer,
  SecondaryButton,
} from '../components/ui';

export interface LandingPageProps {
  onEnterDashboard: (tier?: SubscriptionTier, targetRoute?: NavRouteId) => void;
  onNavigate: (route: NavRouteId) => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
}

const BENCHMARK_SLOTS = [
  { id: 'nifty50', symbol: 'NIFTY 50', exchange: 'NSE' },
  { id: 'sensex', symbol: 'SENSEX', exchange: 'BSE' },
  { id: 'banknifty', symbol: 'BANK NIFTY', exchange: 'NSE' },
] as const;

const FEATURE_CATALOG = [
  {
    number: '01',
    title: 'Market Intelligence',
    span: 'lg:col-span-2',
    icon: Activity,
    tierNote: 'Free + Paid',
    description:
      'Structured NSE & BSE index tracking, breadth views, gainers/losers, and active stock panels wired to strict data-provenance rules so delayed, historical, and live feeds are never confused.',
  },
  {
    number: '02',
    title: 'Advanced Stock Charts',
    span: 'lg:col-span-1',
    icon: CandlestickChart,
    tierNote: 'Free Basic · Paid Pro',
    description:
      'Multi-timeframe candlestick, line, and area layouts with configurable indicator overlays and clean technical drawing controls.',
  },
  {
    number: '03',
    title: 'Stock Screener',
    span: 'lg:col-span-1',
    icon: SlidersHorizontal,
    tierNote: 'Paid Tier',
    description:
      'Filter NSE and BSE equities across fundamental, technical, trend, and volatility metrics using verified exchange instruments.',
  },
  {
    number: '04',
    title: 'AI-Powered Market Research',
    span: 'lg:col-span-2',
    icon: BrainCircuit,
    tierNote: 'Paid Tier · Educational Insights',
    description:
      'Transparent analytical breakdowns covering technical posture, fundamentals, trend bias, support/resistance zones, and upside/downside scenarios—always paired with limitations and never promising guaranteed returns.',
  },
  {
    number: '05',
    title: 'Risk Analysis',
    span: 'lg:col-span-1',
    icon: ShieldAlert,
    tierNote: 'Essential Disclosures Free · Deep Analytics Paid',
    description:
      'Volatility regimes, concentration checks, and downside scenario framing with unrestricted access to financial risk disclosures.',
  },
  {
    number: '06',
    title: 'Watchlists',
    span: 'lg:col-span-1',
    icon: Bookmark,
    tierNote: 'Quota-Managed',
    description:
      'Organize tracked NSE and BSE equities across dedicated watchlists with last verified price slots and timestamp transparency.',
  },
  {
    number: '07',
    title: 'Manual Portfolio Tracking',
    span: 'lg:col-span-1',
    icon: Briefcase,
    tierNote: 'No Fund Custody',
    description:
      'Log holdings, quantities, purchase prices, dates, and research notes to monitor invested cost, allocation, and unrealized estimates without linking bank or brokerage custody.',
  },
  {
    number: '08',
    title: 'Market Reports',
    span: 'lg:col-span-1',
    icon: FileText,
    tierNote: 'Paid Tier',
    description:
      'Structured daily NSE/BSE market wraps, risk summaries, and exportable portfolio tracking snapshots.',
  },
  {
    number: '09',
    title: 'Free and Paid Subscription Plans',
    span: 'lg:col-span-2',
    icon: Crown,
    tierNote: 'Software Access Only',
    description:
      'Modular two-tier access strictly for intelligence tools and research quotas. Subscription fees remain 100% separate from customer investment capital.',
  },
] as const;

const WORKFLOW_STEPS = [
  {
    step: 'Step 01',
    title: 'Explore NSE/BSE stocks and market information',
    description:
      'Review NIFTY 50, SENSEX, BANK NIFTY, and individual equities with explicit exchange timestamps and verified data provenance.',
  },
  {
    step: 'Step 02',
    title: 'Analyze charts, insights, and risks',
    description:
      'Study candlestick structures, technical levels, volatility cues, and scenario risks without misleading certainty claims.',
  },
  {
    step: 'Step 03',
    title: 'Track your own portfolio manually',
    description:
      'Enter your external brokerage holdings to calculate cost basis, allocation, and unrealized P&L while executing trades on your own registered broker.',
  },
] as const;

export function LandingPage({ onEnterDashboard, onNavigate, onOpenAuth }: LandingPageProps) {
  const { isAuthenticated, user } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [catalog, setCatalog] = useState<SubscriptionCatalogResponse | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [marketOverview, setMarketOverview] = useState<MarketOverviewResponseDto | null>(null);

  const loadPlans = (signal?: AbortSignal) => {
    setCatalogError(null);
    fetchSubscriptionPlans(signal)
      .then(setCatalog)
      .catch((err: unknown) => {
        if (err instanceof Error && err.name === 'AbortError') return;
        setCatalogError(err instanceof Error ? err.message : 'Unable to load subscription configuration.');
      });
  };

  useEffect(() => {
    const controller = new AbortController();
    loadPlans(controller.signal);
    fetchMarketOverview(false, controller.signal)
      .then(setMarketOverview)
      .catch(() => {
        // Ignore transient overview failure on landing hero
      });
    return () => controller.abort();
  }, []);

  const scrollToSection = (sectionId: string) => {
    setMobileMenuOpen(false);
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const freePlan = catalog?.plans.find((p) => p.tier === 'FREE');
  const paidPlan = catalog?.plans.find((p) => p.tier === 'PAID');
  const paidPriceText =
    paidPlan && paidPlan.billing.monthlyPriceInr !== null
      ? `₹${paidPlan.billing.monthlyPriceInr} / month`
      : 'Pricing will be announced soon.';

  return (
    <div className="flex min-h-screen w-full max-w-full flex-col overflow-x-clip bg-[var(--ts-bg-canvas)] text-[var(--ts-text-primary)]">
      {/* 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-[var(--ts-z-sticky)] w-full border-b border-[var(--ts-border-subtle)] bg-[var(--ts-bg-glass-strong)] backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-4 px-4 sm:gap-8 sm:px-6 lg:px-8">
          {/* Zone 1: Single-line Wordmark */}
          <a
            href="#/"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            TradeSmart AI
          </a>

          {/* Zone 2: Concise single-line navigation links */}
          <nav
            aria-label="Landing page navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-[var(--ts-text-secondary)]"
          >
            <button
              type="button"
              onClick={() => scrollToSection('landing-features')}
              className="whitespace-nowrap shrink-0 transition-colors hover:text-white hover:underline underline-offset-4"
            >
              Features
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('landing-workflow')}
              className="whitespace-nowrap shrink-0 transition-colors hover:text-white hover:underline underline-offset-4"
            >
              How It Works
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('landing-plans')}
              className="whitespace-nowrap shrink-0 transition-colors hover:text-white hover:underline underline-offset-4"
            >
              Plans
            </button>
            <button
              type="button"
              onClick={() => onNavigate('legal-trust')}
              className="whitespace-nowrap shrink-0 transition-colors hover:text-white hover:underline underline-offset-4"
            >
              Disclosures
            </button>
          </nav>

          {/* Zone 3: Primary CTA + Mobile Menu Toggle */}
          <div className="flex items-center gap-2 shrink-0">
            <PrimaryButton size="sm" onClick={() => onEnterDashboard('FREE', 'overview')}>
              Explore Markets
            </PrimaryButton>
            <div className="md:hidden">
              <IconButton
                size="sm"
                label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                icon={mobileMenuOpen ? <X className="h-4 w-4" aria-hidden="true" /> : <Menu className="h-4 w-4" aria-hidden="true" />}
                onClick={() => setMobileMenuOpen((prev) => !prev)}
              />
            </div>
          </div>
        </div>

        {/* Mobile Nav Drawer Strip */}
        {mobileMenuOpen && (
          <nav
            aria-label="Mobile landing navigation"
            className="border-t border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] px-4 py-3 md:hidden"
          >
            <div className="flex flex-wrap items-center gap-4 text-sm font-medium text-[var(--ts-text-secondary)]">
              <button type="button" onClick={() => scrollToSection('landing-features')} className="hover:text-white">
                Features
              </button>
              <button type="button" onClick={() => scrollToSection('landing-workflow')} className="hover:text-white">
                How It Works
              </button>
              <button type="button" onClick={() => scrollToSection('landing-plans')} className="hover:text-white">
                Plans
              </button>
              <button type="button" onClick={() => onNavigate('legal-trust')} className="text-emerald-400 hover:text-emerald-300">
                Disclosures
              </button>
            </div>
          </nav>
        )}
      </header>

      <main className="flex-1">
        {/* Hero Section */}
        <section id="landing-about" className="relative overflow-hidden border-b border-[var(--ts-border-subtle)] py-10 sm:py-14 lg:py-16">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_22%_18%,rgba(16,185,129,0.12),transparent_52%),radial-gradient(ellipse_at_82%_45%,rgba(56,189,248,0.10),transparent_48%)]"
          />

          <ResponsiveContainer className="relative z-10 space-y-8">
            <div className="grid items-stretch gap-8 lg:grid-cols-12">
              <div className="flex flex-col justify-between space-y-6 lg:col-span-7">
                <div className="space-y-4">
                  <p className="text-xs font-medium text-[var(--ts-text-secondary)]">
                    <span className="text-emerald-400">NSE &amp; BSE Market Intelligence</span>
                    <span aria-hidden="true"> · </span>
                    <span>Research &amp; Manual Portfolio Tracking</span>
                    <span aria-hidden="true"> · </span>
                    <span className="text-sky-300">Non-Brokerage Platform</span>
                  </p>

                  <h1 className="max-w-2xl text-[clamp(2.1rem,4vw,3.5rem)] font-bold leading-[1.1] tracking-tight text-white [text-wrap:balance]">
                    Invest Smarter. Understand the Market Better.
                  </h1>

                  <p className="max-w-xl text-base leading-relaxed text-[var(--ts-text-secondary)] sm:text-lg">
                    Explore Indian stock markets with intelligent insights, advanced charts, research tools, and
                    portfolio tracking.
                  </p>

                  <p className="max-w-xl text-xs leading-relaxed text-[var(--ts-text-muted)]">
                    TradeSmart AI is an analytical and portfolio tracking software platform. It does not execute trades,
                    accept deposits, or hold customer investment funds—you manage capital directly via your own bank and
                    registered brokerage account.
                  </p>
                </div>

                <div className="space-y-4 pt-2">
                  <div className="flex flex-wrap items-center gap-3">
                    <PrimaryButton
                      size="lg"
                      rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
                      onClick={() => onEnterDashboard('FREE', 'overview')}
                    >
                      Explore Markets
                    </PrimaryButton>
                    <SecondaryButton
                      size="lg"
                      leftIcon={<Crown className="h-4 w-4 text-amber-400" aria-hidden="true" />}
                      onClick={() => scrollToSection('landing-plans')}
                    >
                      Explore Premium
                    </SecondaryButton>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--ts-text-muted)]">
                    {isAuthenticated && user ? (
                      <>
                        <span>
                          Signed in as <strong className="text-white">{user.email}</strong> ({user.tier})
                        </span>
                        <span aria-hidden="true">·</span>
                        <button
                          type="button"
                          onClick={() => onEnterDashboard(user.tier, 'portfolio')}
                          className="font-semibold text-emerald-400 underline-offset-4 hover:text-emerald-300 hover:underline"
                        >
                          Open Saved Portfolio
                        </button>
                      </>
                    ) : (
                      <>
                        <span>Account access:</span>
                        <button
                          type="button"
                          onClick={() => onOpenAuth('login')}
                          className="font-semibold text-white underline-offset-4 hover:text-emerald-400 hover:underline"
                        >
                          Log In
                        </button>
                        <span aria-hidden="true">·</span>
                        <button
                          type="button"
                          onClick={() => onOpenAuth('register')}
                          className="font-semibold text-emerald-400 underline-offset-4 hover:text-emerald-300 hover:underline"
                        >
                          Sign Up
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="lg:col-span-5">
                <CinematicBullVisual />
              </div>
            </div>

            {/* Market Overview Strip (Full Width Below Hero Split — Connected to /api/v1/market/overview) */}
            <section aria-label="Indian market overview status" className="space-y-3 pt-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ts-text-muted)]">
                <span className="font-semibold text-white">Indian Market Benchmark Overview (NSE / BSE)</span>
                <span>
                  {marketOverview && marketOverview.feed.configured
                    ? `${marketOverview.session.nse.sessionLabel} · ${marketOverview.feed.providerName} (${marketOverview.feed.feedMode})`
                    : marketOverview?.feed.message ?? 'Market data provider is not configured.'}
                </span>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                {BENCHMARK_SLOTS.map((slot) => {
                  const match = marketOverview?.indices.find((i) => i.indexId === slot.id);
                  const pct = match?.changePercent ?? null;
                  const pctText =
                    pct === null ? '—%' : `${pct > 0 ? '+' : ''}${pct.toFixed(2)}%`;
                  const pctColor =
                    pct === null
                      ? 'text-[var(--ts-text-subtle)]'
                      : pct > 0
                        ? 'text-emerald-400'
                        : pct < 0
                          ? 'text-rose-400'
                          : 'text-[var(--ts-text-secondary)]';

                  return (
                    <GlassCard key={slot.id} padding="sm" className="flex flex-col justify-between gap-2">
                      <div className="flex items-center justify-between gap-2 text-xs text-[var(--ts-text-muted)]">
                        <span className="font-semibold text-white">{slot.symbol}</span>
                        <span className="text-emerald-400">{slot.exchange}</span>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xl font-semibold text-white ts-tabular">
                          {match ? formatInrAmount(match.lastPrice) : '₹ —.—'}
                        </span>
                        <span className={`text-xs ts-tabular ${pctColor}`}>{pctText}</span>
                      </div>
                      <p className="text-[11px] text-[var(--ts-text-subtle)]">
                        {match
                          ? `${match.provenance.feedMode} · ${formatIstTimestamp(match.provenance.exchangeTimestamp ?? match.provenance.marketTimestamp)}`
                          : 'Market data provider is not configured.'}
                      </p>
                    </GlassCard>
                  );
                })}
              </div>
            </section>
          </ResponsiveContainer>
        </section>

        {/* Feature Showcase (All 9 Capabilities) */}
        <section id="landing-features" className="border-b border-[var(--ts-border-subtle)] py-14 sm:py-16">
          <ResponsiveContainer className="space-y-8">
            <div className="max-w-2xl space-y-2">
              <p className="text-xs font-semibold text-emerald-400">Platform Capabilities</p>
              <h2 className="text-2xl font-bold tracking-tight text-white sm:text-3xl [text-wrap:balance]">
                Research, charting, and manual portfolio tools built for Indian equities
              </h2>
              <p className="text-sm leading-relaxed text-[var(--ts-text-secondary)]">
                Every capability separates objective analytics from brokerage execution—giving you clarity across NSE
                and BSE markets without fund custody.
              </p>
            </div>

            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {FEATURE_CATALOG.map((feature) => {
                const Icon = feature.icon;
                return (
                  <GlassCard
                    key={feature.number}
                    padding="md"
                    className={`flex flex-col justify-between gap-4 ${feature.span}`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-xs font-semibold text-emerald-400 ts-tabular">
                          {feature.number}. {feature.tierNote}
                        </span>
                        <Icon className="h-4 w-4 shrink-0 text-sky-300" aria-hidden="true" />
                      </div>
                      <h3 className="text-lg font-semibold text-white">{feature.title}</h3>
                      <p className="text-sm leading-relaxed text-[var(--ts-text-secondary)]">
                        {feature.description}
                      </p>
                    </div>
                  </GlassCard>
                );
              })}
            </div>
          </ResponsiveContainer>
        </section>

        {/* How It Works (3-Step Workflow) */}
        <section id="landing-workflow" className="border-b border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)]/40 py-14 sm:py-16">
          <ResponsiveContainer className="space-y-8">
            <div className="max-w-2xl space-y-2">
              <p className="text-xs font-semibold text-sky-300">How It Works</p>
              <h2 className="text-2xl font-bold tracking-tight text-white sm:text-3xl [text-wrap:balance]">
                Three disciplined steps from market discovery to personal tracking
              </h2>
              <p className="text-sm text-[var(--ts-text-secondary)]">
                TradeSmart AI assists your study and tracking workflow. Real buy/sell execution always stays inside your
                own external brokerage account.
              </p>
            </div>

            <div className="grid gap-6 md:grid-cols-3">
              {WORKFLOW_STEPS.map((item) => (
                <GlassCard key={item.step} padding="md" className="space-y-3">
                  <span className="block text-xs font-semibold text-emerald-400 ts-tabular">{item.step}</span>
                  <h3 className="text-base font-semibold text-white">{item.title}</h3>
                  <p className="text-sm leading-relaxed text-[var(--ts-text-secondary)]">{item.description}</p>
                </GlassCard>
              ))}
            </div>
          </ResponsiveContainer>
        </section>

        {/* Subscription Preview (API-Backed, Zero Hardcoded Pricing) */}
        <section id="landing-plans" className="border-b border-[var(--ts-border-subtle)] py-14 sm:py-16">
          <ResponsiveContainer className="space-y-8">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div className="max-w-2xl space-y-2">
                <p className="text-xs font-semibold text-emerald-400">Free &amp; Paid Plans</p>
                <h2 className="text-2xl font-bold tracking-tight text-white sm:text-3xl [text-wrap:balance]">
                  Transparent software tiers—never connected to investment funds
                </h2>
                <p className="text-sm text-[var(--ts-text-secondary)]">
                  Subscriptions strictly unlock TradeSmart AI research tools, screener depth, and alert quotas. They do
                  not fund stock purchases or custody accounts.
                </p>
              </div>
              <SecondaryButton size="sm" onClick={() => onNavigate('plans-pricing')}>
                View Full Feature Matrix
              </SecondaryButton>
            </div>

            {catalogError && <ErrorState message={catalogError} onRetry={() => loadPlans()} />}
            {!catalog && !catalogError && <LoadingSkeleton variant="table" rows={4} />}

            {catalog && (
              <div className="grid gap-6 md:grid-cols-2">
                {/* Free Tier Card */}
                <GlassCard padding="lg" className="flex flex-col justify-between gap-6">
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-emerald-400">Free Intelligence Tier</span>
                      <span className="text-[var(--ts-text-muted)]">No payment required</span>
                    </div>
                    <p className="text-2xl font-bold text-white ts-tabular">₹0</p>
                    <p className="text-sm text-[var(--ts-text-secondary)]">
                      {freePlan?.description ??
                        'Core NSE/BSE market overview, stock search, basic charts, manual portfolio tracking, and essential disclosures.'}
                    </p>
                    <ul className="space-y-2 border-t border-[var(--ts-border-subtle)] pt-4 text-xs text-[var(--ts-text-secondary)]">
                      <li className="flex items-center gap-2">
                        <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                        <span>Basic NSE/BSE market overview &amp; symbol search</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                        <span className="ts-tabular">
                          Up to {freePlan?.limits.maxWatchlists ?? 2} watchlists &amp; {freePlan?.limits.maxAlerts ?? 3} basic alerts
                        </span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                        <span>Manual portfolio tracking &amp; always-free risk disclosures</span>
                      </li>
                    </ul>
                  </div>

                  <SecondaryButton onClick={() => onEnterDashboard('FREE', 'overview')}>
                    Open Free Workspace Preview
                  </SecondaryButton>
                </GlassCard>

                {/* Paid Tier Card */}
                <GlassCard variant="emerald" padding="lg" className="flex flex-col justify-between gap-6">
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-amber-300">Paid Intelligence Tier</span>
                      <span className="text-[var(--ts-text-muted)]">Software access subscription</span>
                    </div>
                    <p className="text-xl font-bold text-white ts-tabular">{paidPriceText}</p>
                    <p className="text-sm text-[var(--ts-text-secondary)]">
                      {paidPlan?.description ??
                        'Advanced technical charting, AI market intelligence, deep stock screening, risk analytics, daily reports, and multi-channel alerts.'}
                    </p>
                    <ul className="space-y-2 border-t border-[var(--ts-border-subtle)] pt-4 text-xs text-[var(--ts-text-secondary)]">
                      <li className="flex items-center gap-2">
                        <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                        <span>Advanced charts, technical indicators &amp; multi-factor stock screener</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                        <span className="ts-tabular">
                          Up to {paidPlan?.limits.maxWatchlists ?? 25} watchlists &amp; {paidPlan?.limits.maxAlerts ?? 100} alerts
                        </span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                        <span>AI research synthesis, risk analysis &amp; daily market reports</span>
                      </li>
                    </ul>
                  </div>

                  <PrimaryButton onClick={() => onEnterDashboard('PAID', 'overview')}>
                    Preview Paid Tier Workspace
                  </PrimaryButton>
                </GlassCard>
              </div>
            )}
          </ResponsiveContainer>
        </section>
      </main>

      {/* Footer with Required Legal & Disclosure Links */}
      <footer className="bg-[var(--ts-bg-elevated)] py-10 text-xs text-[var(--ts-text-muted)]">
        <ResponsiveContainer className="space-y-6">
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-2 lg:col-span-2">
              <p className="text-sm font-bold text-white">TradeSmart AI</p>
              <p className="max-w-md leading-relaxed">
                Indian Stock Market Intelligence, Research, Investment Insights, and Manual Portfolio Tracking Platform
                for NSE &amp; BSE. Not a stockbroker, bank, wallet, or SEBI-registered investment adviser.
              </p>
            </div>

            <div className="space-y-2">
              <p className="font-semibold text-white">Platform</p>
              <ul className="space-y-1.5">
                <li>
                  <button type="button" onClick={() => scrollToSection('landing-about')} className="hover:text-white">
                    About TradeSmart AI
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => scrollToSection('landing-features')} className="hover:text-white">
                    Features
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => onNavigate('plans-pricing')} className="hover:text-white">
                    Plans
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => onNavigate('help-support')} className="hover:text-white">
                    Contact
                  </button>
                </li>
              </ul>
            </div>

            <div className="space-y-2">
              <p className="font-semibold text-white">Legal &amp; Disclosures (Always Free)</p>
              <ul className="space-y-1.5">
                <li>
                  <button type="button" onClick={() => onNavigate('legal-trust')} className="text-emerald-400 hover:text-emerald-300">
                    Risk Disclosure
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => onNavigate('legal-trust')} className="hover:text-white">
                    Market Data Disclaimer
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => onNavigate('legal-trust')} className="hover:text-white">
                    Privacy Policy
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => onNavigate('legal-trust')} className="hover:text-white">
                    Terms and Conditions
                  </button>
                </li>
              </ul>
            </div>
          </div>

          <div className="border-t border-[var(--ts-border-subtle)] pt-4 text-[11px] leading-relaxed text-[var(--ts-text-subtle)]">
            Pre-launch intelligence workspace notice: Market insights are strictly educational. TradeSmart AI never holds
            customer investment funds or places real-money exchange orders.
          </div>
        </ResponsiveContainer>
      </footer>
    </div>
  );
}
