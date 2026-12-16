import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bookmark,
  BrainCircuit,
  Briefcase,
  CandlestickChart,
  Clock,
  Crown,
  Layers,
  Newspaper,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import type { NavRouteId } from '../config/navigation';
import { useAuth } from '../context/AuthContext';
import {
  ApiHttpError,
  fetchMarketOverview,
  fetchMarketQuote,
  fetchPortfolios,
  fetchSubscriptionPlans,
  fetchWatchlists,
  searchMarketInstruments,
} from '../services/apiClient';
import type {
  InstrumentDirectoryRecordDto,
  MarketOverviewResponseDto,
  NormalizedMarketQuoteDto,
  SubscriptionCatalogResponse,
  SubscriptionTier,
} from '../types/foundation';
import { evaluateIndianMarketStatus, formatIstTimestamp } from '../utils/marketStatus';
import {
  computeManualPortfolioMetrics,
  formatInrAmount,
  validateManualHoldingDraft,
  type ExchangeCode,
  type ManualHoldingInput,
  type WatchlistPreviewEntry,
} from '../utils/dashboardModel';
import {
  EmptyState,
  ErrorState,
  FeatureAccessGate,
  GlassCard,
  LoadingSkeleton,
  MarketStatusBadge,
  Modal,
  PortfolioSummaryCard,
  PrimaryButton,
  ResponsiveContainer,
  SearchInput,
  SecondaryButton,
  Select,
  StockPriceCard,
  Tabs,
  TextInput,
  TierBadge,
  type MarketDirection,
} from '../components/ui';

type MarketIntelCategory = 'gainers' | 'losers' | 'active' | 'trending' | 'movers';
type NewsCategory = 'ALL' | 'MARKETS' | 'EQUITIES' | 'MACRO';

const MARKET_BENCHMARKS = [
  { id: 'nifty50', name: 'NIFTY 50', exchange: 'NSE' as const },
  { id: 'sensex', name: 'SENSEX', exchange: 'BSE' as const },
  { id: 'banknifty', name: 'BANK NIFTY', exchange: 'NSE' as const },
];

const AI_STRUCTURE_ITEMS = [
  { title: 'Bullish & Bearish Signals', detail: 'Directional factor summary based on verified indicators (Coming Soon)' },
  { title: 'Technical Analysis', detail: 'Multi-timeframe trend & momentum readings (Not Connected)' },
  { title: 'Fundamental Analysis', detail: 'Earnings, valuation ratios & balance-sheet context (Coming Soon)' },
  { title: 'Trend Analysis', detail: 'Primary vs intermediate exchange trend posture (Not Connected)' },
  { title: 'Volatility', detail: 'Realized range & ATR regime classification (Coming Soon)' },
  { title: 'Support & Resistance', detail: 'Key structural demand and supply zones in INR (Not Connected)' },
  { title: 'Risk Indicators', detail: 'Drawdown sensitivity & concentration flags (Coming Soon)' },
  { title: 'Upside & Downside Scenarios', detail: 'Balanced conditional outcomes without return promises (Coming Soon)' },
] as const;

export interface MainDashboardPageProps {
  previewTier: SubscriptionTier;
  globalSearch: string;
  onNavigate: (route: NavRouteId) => void;
  onOpenStockChart?: (exchange: ExchangeCode, symbol: string) => void;
  onOpenLanding: () => void;
  onOpenDesignSystem: () => void;
}

export function MainDashboardPage({
  previewTier,
  globalSearch,
  onNavigate,
  onOpenStockChart,
  onOpenLanding,
  onOpenDesignSystem,
}: MainDashboardPageProps) {
  const { user, isAuthenticated, executeWithAuth, resolveEffectiveTier } = useAuth();
  const effectiveTier = resolveEffectiveTier(previewTier);
  const [catalog, setCatalog] = useState<SubscriptionCatalogResponse | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  // Live / Verified Market Overview State
  const [marketOverview, setMarketOverview] = useState<MarketOverviewResponseDto | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  // Persisted Account Summary State
  const [persistedWatchlistCount, setPersistedWatchlistCount] = useState<number | null>(null);
  const [persistedPortfolioInvested, setPersistedPortfolioInvested] = useState<number | null>(null);
  const [persistedPortfolioValue, setPersistedPortfolioValue] = useState<number | null>(null);
  const [persistedPortfolioPnl, setPersistedPortfolioPnl] = useState<number | null>(null);
  const [persistedHoldingsCount, setPersistedHoldingsCount] = useState<number | null>(null);

  // Market Intelligence Tabs
  const [intelTab, setIntelTab] = useState<MarketIntelCategory>('gainers');

  // Stock Search State (wired to /api/v1/instruments/search)
  const [searchInput, setSearchInput] = useState('');
  const [exchangeFilter, setExchangeFilter] = useState<'ALL' | ExchangeCode>('ALL');
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchResults, setSearchResults] = useState<InstrumentDirectoryRecordDto[]>([]);
  const [searchMessage, setSearchMessage] = useState<string | null>(null);
  const [selectedQuote, setSelectedQuote] = useState<NormalizedMarketQuoteDto | null>(null);
  const [selectedQuoteLoading, setSelectedQuoteLoading] = useState(false);
  const [selectedQuoteError, setSelectedQuoteError] = useState<string | null>(null);

  // Watchlist Preview
  const [watchlistEntries, setWatchlistEntries] = useState<WatchlistPreviewEntry[]>([]);
  const [watchlistModalOpen, setWatchlistModalOpen] = useState(false);
  const [watchlistDraft, setWatchlistDraft] = useState({
    watchlistName: 'Core NSE Watchlist',
    symbol: '',
    exchange: 'NSE' as ExchangeCode,
  });
  const [watchlistFormError, setWatchlistFormError] = useState<string | null>(null);

  // Manual Portfolio Tracking Preview
  const [holdings, setHoldings] = useState<ManualHoldingInput[]>([]);
  const [holdingModalOpen, setHoldingModalOpen] = useState(false);
  const [holdingDraft, setHoldingDraft] = useState({
    symbol: '',
    exchange: 'NSE' as ExchangeCode,
    quantity: '',
    averagePurchasePriceInr: '',
    purchaseDate: '2026-02-01',
    notes: '',
  });
  const [holdingError, setHoldingError] = useState<string | null>(null);

  // Market News Filter State
  const [newsCategory, setNewsCategory] = useState<NewsCategory>('ALL');

  const loadOverview = useCallback(async (refresh = false, signal?: AbortSignal) => {
    setOverviewLoading(true);
    setOverviewError(null);
    try {
      const data = await fetchMarketOverview(refresh, signal);
      setMarketOverview(data);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setOverviewError(err instanceof Error ? err.message : 'Unable to fetch market overview.');
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchSubscriptionPlans(controller.signal)
      .then(setCatalog)
      .catch((err: unknown) => {
        if (err instanceof Error && err.name === 'AbortError') return;
        setCatalogError(err instanceof Error ? err.message : 'Unable to fetch subscription metadata.');
      });
    void loadOverview(false, controller.signal);
    return () => controller.abort();
  }, [loadOverview]);

  useEffect(() => {
    if (!isAuthenticated) {
      setPersistedWatchlistCount(null);
      setPersistedPortfolioInvested(null);
      setPersistedPortfolioValue(null);
      setPersistedPortfolioPnl(null);
      setPersistedHoldingsCount(null);
      return;
    }
    Promise.all([
      executeWithAuth((token) => fetchWatchlists(token)),
      executeWithAuth((token) => fetchPortfolios(token)),
    ])
      .then(([wlRes, pfRes]) => {
        setPersistedWatchlistCount(wlRes.watchlists.length);
        const flatWatchlistItems: WatchlistPreviewEntry[] = wlRes.watchlists.flatMap((wl) =>
          wl.items.map((item) => ({
            id: item.id,
            watchlistName: wl.name,
            symbol: item.symbol,
            exchange: item.exchange,
            lastAvailablePriceInr: item.quote?.lastPrice ?? null,
            priceChangePct: item.quote?.changePercent ?? null,
            dataTimestamp: item.quote?.provenance.exchangeTimestamp
              ? formatIstTimestamp(item.quote.provenance.exchangeTimestamp)
              : null,
          })),
        );
        setWatchlistEntries(flatWatchlistItems);

        const totalInvested = pfRes.portfolios.reduce(
          (sum, p) => sum + p.summary.totalInvestedAmountInr,
          0,
        );
        const totalHoldings = pfRes.portfolios.reduce((sum, p) => sum + p.holdingsCount, 0);
        const allComplete =
          pfRes.portfolios.length > 0 &&
          pfRes.portfolios.every((p) => p.summary.valuationComplete && p.summary.totalCurrentEstimatedValueInr !== null);
        const totalValue = allComplete
          ? Number(
              pfRes.portfolios
                .reduce((sum, p) => sum + (p.summary.totalCurrentEstimatedValueInr ?? 0), 0)
                .toFixed(2),
            )
          : null;
        const totalPnl =
          totalValue !== null ? Number((totalValue - totalInvested).toFixed(2)) : null;

        setPersistedPortfolioInvested(Number(totalInvested.toFixed(2)));
        setPersistedPortfolioValue(totalValue);
        setPersistedPortfolioPnl(totalPnl);
        setPersistedHoldingsCount(totalHoldings);
      })
      .catch(() => {
        // Ignore transient background fetch error on dashboard overview
      });
  }, [executeWithAuth, isAuthenticated]);

  // Keep market overview fresh while the dashboard is visible.
  useEffect(() => {
    let refreshTimer: ReturnType<typeof setInterval> | null = null;

    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible') {
        void loadOverview(true);
      }
    };

    const startRefreshTimer = () => {
      if (refreshTimer !== null) clearInterval(refreshTimer);

      refreshTimer = setInterval(() => {
        if (document.visibilityState === 'visible') {
          void loadOverview(true);
        }
      }, 60_000);
    };

    startRefreshTimer();
    document.addEventListener('visibilitychange', refreshIfVisible);

    return () => {
      if (refreshTimer !== null) clearInterval(refreshTimer);
      document.removeEventListener('visibilitychange', refreshIfVisible);
    };
  }, [loadOverview]);
  const effectiveSearchQuery = searchInput || globalSearch;

  useEffect(() => {
    const trimmed = effectiveSearchQuery.trim();
    if (!trimmed) {
      setSearchLoading(false);
      setSearchResults([]);
      setSearchMessage(null);
      return;
    }

    const controller = new AbortController();
    setSearchLoading(true);
    setSearchMessage(null);

    const timer = setTimeout(() => {
      searchMarketInstruments(
        { q: trimmed, exchange: exchangeFilter, page: 1, limit: 15 },
        controller.signal,
      )
        .then((res) => {
          setSearchResults(res.items);
          setSearchMessage(res.items.length === 0 ? `No verified symbols matching "${trimmed}".` : null);
        })
        .catch((err: unknown) => {
          if (err instanceof Error && err.name === 'AbortError') return;
          setSearchResults([]);
          if (err instanceof ApiHttpError && err.code === 'PROVIDER_NOT_CONFIGURED') {
            setSearchMessage('Market data provider is not configured.');
          } else {
            setSearchMessage(err instanceof Error ? err.message : 'Unable to search verified instruments.');
          }
        })
        .finally(() => {
          setSearchLoading(false);
        });
    }, 220);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [effectiveSearchQuery, exchangeFilter]);

  const handleInspectInstrument = async (inst: InstrumentDirectoryRecordDto) => {
    setSelectedQuoteLoading(true);
    setSelectedQuoteError(null);
    try {
      const res = await fetchMarketQuote(inst.exchange, inst.symbol);
      setSelectedQuote(res.quote);
    } catch (err) {
      setSelectedQuote(null);
      setSelectedQuoteError(err instanceof Error ? err.message : 'Price unavailable.');
    } finally {
      setSelectedQuoteLoading(false);
    }
  };

  const fallbackClock = useMemo(() => evaluateIndianMarketStatus(new Date(), false, null), []);
  const nseSession = marketOverview?.session.nse;
  const feedInfo = marketOverview?.feed;
  const sessionLabel = nseSession?.sessionLabel ?? fallbackClock.sessionLabel;
  const istTimeFormatted = nseSession?.istTimeFormatted ?? fallbackClock.istTimeFormatted;
  const sessionBadgeState =
    nseSession?.sessionStatus === 'MARKET_CLOSED' || nseSession?.sessionStatus === 'WEEKEND' || nseSession?.sessionStatus === 'HOLIDAY'
      ? 'closed'
      : 'delayed';

  const portfolioMetrics = useMemo(() => computeManualPortfolioMetrics(holdings, {}), [holdings]);
  const displayInvested = persistedPortfolioInvested ?? portfolioMetrics.totalInvestedInr;
  const displayCurrentValue = persistedPortfolioValue ?? portfolioMetrics.estimatedCurrentValueInr;
  const displayUnrealizedPnl = persistedPortfolioPnl ?? portfolioMetrics.unrealizedPnlInr;
  const pnlDirection: MarketDirection =
    displayUnrealizedPnl === null
      ? 'neutral'
      : displayUnrealizedPnl > 0
        ? 'positive'
        : displayUnrealizedPnl < 0
          ? 'negative'
          : 'neutral';

  const activePlan = catalog?.plans.find((p) => p.tier === effectiveTier);
  const maxWatchlistsQuota = activePlan?.limits.maxWatchlists ?? (effectiveTier === 'PAID' ? 25 : 2);
  const maxHoldingsQuota = activePlan?.limits.maxHoldingsPerPortfolio ?? (effectiveTier === 'PAID' ? 500 : 20);
  const maxAlertsQuota = activePlan?.limits.maxAlerts ?? (effectiveTier === 'PAID' ? 100 : 3);

  const handleAddWatchlistSlot = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSymbol = watchlistDraft.symbol.trim().toUpperCase();
    if (!cleanSymbol || !/^[A-Z0-9._&-]{1,24}$/.test(cleanSymbol)) {
      setWatchlistFormError('Enter a valid uppercase NSE/BSE symbol (e.g., TCS or RELIANCE).');
      return;
    }
    setWatchlistEntries((prev) => [
      ...prev,
      {
        id: `wl_${Date.now()}`,
        watchlistName: watchlistDraft.watchlistName.trim() || 'Default Watchlist',
        symbol: cleanSymbol,
        exchange: watchlistDraft.exchange,
        lastAvailablePriceInr: null,
        priceChangePct: null,
        dataTimestamp: null,
      },
    ]);
    setWatchlistDraft((prev) => ({ ...prev, symbol: '' }));
    setWatchlistFormError(null);
    setWatchlistModalOpen(false);
  };

  const handleAddManualHolding = (e: React.FormEvent) => {
    e.preventDefault();
    const validationError = validateManualHoldingDraft(holdingDraft);
    if (validationError) {
      setHoldingError(validationError);
      return;
    }
    setHoldings((prev) => [
      ...prev,
      {
        id: `hold_${Date.now()}`,
        symbol: holdingDraft.symbol.trim().toUpperCase(),
        exchange: holdingDraft.exchange,
        quantity: Number(holdingDraft.quantity),
        averagePurchasePriceInr: Number(holdingDraft.averagePurchasePriceInr),
        purchaseDate: holdingDraft.purchaseDate,
        notes: holdingDraft.notes.trim(),
      },
    ]);
    setHoldingDraft({
      symbol: '',
      exchange: 'NSE',
      quantity: '',
      averagePurchasePriceInr: '',
      purchaseDate: '2026-02-01',
      notes: '',
    });
    setHoldingError(null);
    setHoldingModalOpen(false);
  };

  return (
    <ResponsiveContainer className="space-y-6">
      {/* Top Workspace Header & Access Context */}
      <GlassCard padding="md" className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ts-text-muted)]">
            <span className="font-semibold text-emerald-400">Main Market Intelligence Workspace</span>
            <span aria-hidden="true">·</span>
            <span>NSE &amp; BSE</span>
            <span aria-hidden="true" className="hidden sm:inline">·</span>
            <TierBadge tier={effectiveTier} />
            {isAuthenticated && user && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-300">Signed in: {user.email}</span>
              </>
            )}
          </div>
          <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
            Indian Stock Market Intelligence Dashboard
          </h1>
          <p className="max-w-3xl text-xs leading-relaxed text-[var(--ts-text-secondary)]">
            Non-custodial workspace. Review IST market status, query verified NSE/BSE symbols, and track manual
            portfolio cost basis. No deposits, wallets, or automated trade execution exist on TradeSmart AI.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <SecondaryButton size="sm" onClick={onOpenLanding}>
            Public Landing
          </SecondaryButton>
          <SecondaryButton
            size="sm"
            onClick={() => onNavigate('market-reports')}
          >
            Daily IST Reports
          </SecondaryButton>
          <SecondaryButton
            size="sm"
            leftIcon={<Layers className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={onOpenDesignSystem}
          >
            Design System &amp; API
          </SecondaryButton>
          <PrimaryButton
            size="sm"
            leftIcon={<Crown className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => onNavigate('plans-pricing')}
          >
            Free vs Paid Plans
          </PrimaryButton>
        </div>
      </GlassCard>

      {catalogError && <ErrorState message={catalogError} />}
      {overviewError && <ErrorState message={overviewError} />}

      {/* A. Market Overview (IST Calendar vs Feed Availability Decoupled) */}
      <section aria-label="Market overview" className="space-y-3">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div>
            <h2 className="text-base font-semibold text-white">Market Overview (NSE &amp; BSE)</h2>
            <p className="text-xs text-[var(--ts-text-muted)]">
              IST exchange session schedule and verified market data provenance are displayed independently.
            </p>
          </div>
          <div className="flex flex-wrap xl:flex-nowrap items-center gap-2 shrink-0 text-xs">
            <MarketStatusBadge
              state={sessionBadgeState}
              label={`${sessionLabel} · ${istTimeFormatted}`}
            />
            <MarketStatusBadge
              state={
                !feedInfo?.configured
                  ? 'awaiting_feed'
                  : feedInfo.feedMode === 'LIVE' && feedInfo.freshness === 'FRESH'
                    ? 'live_licensed'
                    : 'delayed'
              }
              label={
                !feedInfo?.configured
                  ? 'Feed: Not Configured'
                  : `Feed: ${feedInfo.feedMode}${feedInfo.isCached ? ' (Cached)' : ''}`
              }
            />
            <SecondaryButton
              size="sm"
              loading={overviewLoading}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() => void loadOverview(true)}
            >
              Refresh
            </SecondaryButton>
          </div>
        </div>

        {feedInfo?.staleWarning && (
          <div
            role="status"
            className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200"
          >
            {feedInfo.staleWarning}
          </div>
        )}

        <div className="grid gap-4 md:grid-cols-3">
          {MARKET_BENCHMARKS.map((bench) => {
            const match = marketOverview?.indices.find((i) => i.indexId === bench.id);
            const pct = match?.changePercent ?? null;
            const chg = match?.change ?? null;
            const deltaDir: MarketDirection =
              pct === null ? 'neutral' : pct > 0 ? 'positive' : pct < 0 ? 'negative' : 'neutral';
            const deltaText =
              pct === null
                ? '—%'
                : `${chg !== null ? `${chg > 0 ? '+' : ''}${chg.toFixed(2)} ` : ''}(${pct > 0 ? '+' : ''}${pct.toFixed(2)}%)`;

            return (
              <PortfolioSummaryCard
                key={bench.id}
                loading={overviewLoading && !marketOverview}
                title={`${bench.name} (${bench.exchange})`}
                valueText={match ? formatInrAmount(match.lastPrice) : '₹ —.—'}
                deltaText={deltaText}
                deltaDirection={deltaDir}
                subtitle={
                  match
                    ? `${match.provenance.feedMode} · ${formatIstTimestamp(match.provenance.exchangeTimestamp ?? match.provenance.marketTimestamp)} · ${match.provenance.sourceName}`
                    : feedInfo?.message ?? 'Market data provider is not configured.'
                }
                icon={<Activity className="h-4 w-4" aria-hidden="true" />}
              />
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] px-4 py-2.5 text-xs text-[var(--ts-text-muted)]">
          <span className="inline-flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
            <span>
              NSE/BSE IST Session: <strong className="text-slate-200">{sessionLabel}</strong> ({istTimeFormatted})
            </span>
          </span>
          <span className="ts-tabular">
            Source: <strong className="text-slate-200">{feedInfo?.providerName ?? 'Unconfigured'}</strong> · Last Synced:{' '}
            {feedInfo?.lastUpdatedAt ? formatIstTimestamp(feedInfo.lastUpdatedAt) : 'Not synced'}
          </span>
        </div>
      </section>

      {/* D. Stock Search + E. Watchlist Preview Split */}
      <div className="grid gap-6 xl:grid-cols-12">
        {/* D. Stock Search */}
        <GlassCard padding="md" className="space-y-4 xl:col-span-7">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-white">Stock Search (NSE &amp; BSE)</h2>
              <p className="text-xs text-[var(--ts-text-muted)]">
                Search exchange-qualified instruments (NSE:SYMBOL or BSE:SCODE) via verified market providers.
              </p>
            </div>
            <TierBadge tier="FREE" />
          </div>

          <div className="grid gap-3 sm:grid-cols-[150px_1fr]">
            <Select
              aria-label="Stock search exchange filter"
              compact
              value={exchangeFilter}
              onChange={(val) => setExchangeFilter(val as 'ALL' | ExchangeCode)}
              options={[
                { value: 'ALL', label: 'All (NSE/BSE)' },
                { value: 'NSE', label: 'NSE Only' },
                { value: 'BSE', label: 'BSE Only' },
              ]}
            />
            <SearchInput
              compact
              value={searchInput}
              onChange={setSearchInput}
              label="Search NSE or BSE company name or symbol"
              placeholder="Company name or symbol (TCS, RELIANCE, 500325)..."
            />
          </div>

          {searchLoading ? (
            <LoadingSkeleton variant="line" rows={3} label="Searching verified instrument registry" />
          ) : searchResults.length > 0 ? (
            <div className="space-y-3">
              <ul className="divide-y divide-[var(--ts-border-subtle)] rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)]">
                {searchResults.map((inst) => (
                  <li key={inst.instrumentId} className="flex items-center justify-between gap-3 px-4 py-3 text-xs">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-white">{inst.symbol}</span>
                        <span className="text-emerald-400">{inst.exchange}</span>
                        <span className="text-[11px] text-[var(--ts-text-subtle)]">{inst.instrumentType}</span>
                      </div>
                      <p className="truncate text-[var(--ts-text-muted)]">{inst.companyName}</p>
                    </div>
                    <SecondaryButton size="sm" onClick={() => void handleInspectInstrument(inst)}>
                      Fetch Quote
                    </SecondaryButton>
                  </li>
                ))}
              </ul>

              {selectedQuoteLoading && <LoadingSkeleton variant="card" label="Loading instrument quote" />}
              {selectedQuoteError && <ErrorState message={selectedQuoteError} />}
              {selectedQuote && (
                <StockPriceCard
                  exchange={selectedQuote.exchange}
                  symbol={selectedQuote.symbol}
                  companyName={selectedQuote.companyName ?? selectedQuote.instrumentId ?? selectedQuote.symbol}
                  priceText={formatInrAmount(selectedQuote.lastPrice)}
                  changeText={
                    selectedQuote.changePercent === null
                      ? 'Unavailable'
                      : `${selectedQuote.changePercent > 0 ? '+' : ''}${selectedQuote.changePercent.toFixed(2)}%`
                  }
                  direction={
                    selectedQuote.changePercent === null
                      ? 'neutral'
                      : selectedQuote.changePercent > 0
                        ? 'positive'
                        : selectedQuote.changePercent < 0
                          ? 'negative'
                          : 'neutral'
                  }
                  provenanceLabel={`${selectedQuote.provenance.sourceName} · ${selectedQuote.provenance.feedMode} · ${formatIstTimestamp(selectedQuote.provenance.exchangeTimestamp ?? selectedQuote.provenance.marketTimestamp)}`}
                  onInspectChart={() =>
                    onOpenStockChart
                      ? onOpenStockChart(selectedQuote.exchange, selectedQuote.symbol)
                      : onNavigate('stock-charts')
                  }
                />
              )}
            </div>
          ) : (
            <EmptyState
              icon={<Search className="h-5 w-5" aria-hidden="true" />}
              title={
                searchMessage ??
                (effectiveSearchQuery.trim()
                  ? `No verified symbols matching "${effectiveSearchQuery.trim()}"`
                  : feedInfo?.configured
                    ? 'Type a symbol or company name to search'
                    : 'Market data provider is not configured.')
              }
              description={
                feedInfo?.configured
                  ? 'Results are returned directly from the active NSE/BSE provider instrument directory with exchange qualification.'
                  : 'Connect a licensed NSE/BSE market data provider in server configuration to browse live instrument directories and quotes.'
              }
              action={
                <SecondaryButton
                  size="sm"
                  leftIcon={<CandlestickChart className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => onNavigate('stock-charts')}
                >
                  Open Chart Workspace
                </SecondaryButton>
              }
            />
          )}
        </GlassCard>

        {/* E. Watchlist Summary / Preview */}
        <GlassCard padding="md" className="space-y-4 xl:col-span-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-white">
                {isAuthenticated ? 'Saved Watchlists' : 'Watchlist Preview'}
              </h2>
              <p className="text-xs text-[var(--ts-text-muted)] ts-tabular">
                Tier Limit: {persistedWatchlistCount ?? watchlistEntries.length} / {maxWatchlistsQuota} watchlists
              </p>
            </div>
            {isAuthenticated ? (
              <SecondaryButton size="sm" onClick={() => onNavigate('watchlist')}>
                Manage Watchlists
              </SecondaryButton>
            ) : (
              <SecondaryButton
                size="sm"
                leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => setWatchlistModalOpen(true)}
              >
                Add Slot
              </SecondaryButton>
            )}
          </div>

          {watchlistEntries.length === 0 ? (
            <EmptyState
              icon={<Bookmark className="h-5 w-5" aria-hidden="true" />}
              title="Your watchlist is empty"
              description="Track NSE and BSE symbols with last verified price, change %, and exchange timestamp."
              action={
                <SecondaryButton size="sm" onClick={() => setWatchlistModalOpen(true)}>
                  Preview Watchlist Entry
                </SecondaryButton>
              }
            />
          ) : (
            <div className="overflow-x-auto rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)]">
              <table className="w-full min-w-[360px] text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--ts-border-subtle)] text-[var(--ts-text-muted)]">
                    <th scope="col" className="px-3 py-2.5">Watchlist / Symbol</th>
                    <th scope="col" className="px-3 py-2.5 text-right">Last Price</th>
                    <th scope="col" className="px-3 py-2.5 text-right">Timestamp</th>
                    <th scope="col" className="px-2 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ts-border-subtle)]">
                  {watchlistEntries.map((item) => (
                    <tr key={item.id}>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-white">
                          {item.symbol} <span className="text-emerald-400 font-normal">{item.exchange}</span>
                        </div>
                        <div className="text-[11px] text-[var(--ts-text-subtle)]">{item.watchlistName}</div>
                      </td>
                      <td className="px-3 py-2.5 text-right ts-tabular text-slate-200">
                        <div>
                          {item.lastAvailablePriceInr === null
                            ? 'Price unavailable.'
                            : formatInrAmount(item.lastAvailablePriceInr)}
                        </div>
                        <div className="text-[11px] text-[var(--ts-text-muted)]">
                          {item.priceChangePct === null
                            ? 'Change: —'
                            : `${item.priceChangePct > 0 ? '+' : ''}${item.priceChangePct.toFixed(2)}%`}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right text-[11px] text-[var(--ts-text-subtle)]">
                        {item.dataTimestamp ?? 'Unavailable'}
                      </td>
                      <td className="px-2 py-2.5 text-right">
                        <button
                          type="button"
                          aria-label={`Remove ${item.symbol} from watchlist preview`}
                          onClick={() => setWatchlistEntries((prev) => prev.filter((e) => e.id !== item.id))}
                          className="rounded p-1 text-[var(--ts-text-muted)] hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </GlassCard>
      </div>

      {/* B. Market Intelligence (Gainers / Losers / Active / Trending / Movers) */}
      <GlassCard padding="md" className="space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-base font-semibold text-white">Market Intelligence</h2>
            <p className="text-xs text-[var(--ts-text-muted)]">
              Live exchange movers populate strictly from licensed NSE/BSE screener feeds.
            </p>
          </div>
          <Tabs<MarketIntelCategory>
            size="sm"
            ariaLabel="Market intelligence categories"
            activeId={intelTab}
            onChange={setIntelTab}
            items={[
              { id: 'gainers', label: 'Top Gainers' },
              { id: 'losers', label: 'Top Losers' },
              { id: 'active', label: 'Most Active' },
              { id: 'trending', label: 'Trending' },
              { id: 'movers', label: 'Market Movers' },
            ]}
          />
        </div>

        <EmptyState
          icon={<BarChart3 className="h-5 w-5" aria-hidden="true" />}
          title={`No ${intelTab} market snapshot available yet`}
          description="Exchange-wide gainers/losers rankings require a broad market breadth snapshot feed beyond single-symbol quotes."
        />
      </GlassCard>

      {/* C. AI Intelligence Preview (Structured Framework Only — Coming Soon / Not Connected) */}
      <GlassCard padding="md" className="space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-white">AI Intelligence Preview</h2>
              <TierBadge tier={previewTier === 'PAID' ? 'PAID' : 'BOTH'} />
            </div>
            <p className="text-xs text-[var(--ts-text-muted)]">
              Structured analytical framework preview (Coming Soon · Not Connected). Educational insights never promise
              guaranteed returns.
            </p>
          </div>
          <span className="text-xs font-medium text-amber-300 whitespace-nowrap">Coming Soon · Phase 7</span>
        </div>

        <FeatureAccessGate
          currentTier={effectiveTier}
          requiredTier="PAID"
          featureName="Detailed AI Research, Deep Risk & Scenario Analysis"
          usageSummary={`Free tier shows summary overview & up to ${maxAlertsQuota} alerts. Paid unlocks deep multi-factor research & 100 alerts.`}
          onUpgradeClick={() => onNavigate('plans-pricing')}
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {AI_STRUCTURE_ITEMS.map((block) => (
              <div
                key={block.title}
                className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-white">{block.title}</h3>
                  <BrainCircuit className="h-3.5 w-3.5 shrink-0 text-sky-300" aria-hidden="true" />
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--ts-text-muted)]">{block.detail}</p>
              </div>
            ))}
          </div>
        </FeatureAccessGate>

        <div className="flex flex-col gap-2 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3 text-xs text-[var(--ts-text-secondary)] sm:flex-row sm:items-center sm:justify-between">
          <span className="inline-flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
            <span>
              Essential Risk Disclosure: AI summaries are non-advisory analytical studies only—never personalized SEBI
              investment recommendations.
            </span>
          </span>
          <button
            type="button"
            onClick={() => onNavigate('legal-trust')}
            className="text-left font-medium text-emerald-400 hover:text-emerald-300 whitespace-nowrap shrink-0"
          >
            Read Full Risk Disclosure →
          </button>
        </div>
      </GlassCard>

      {/* F. Manual Portfolio Tracking Summary / Preview */}
      <GlassCard padding="md" className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-white">
                {isAuthenticated ? 'Saved Manual Portfolio Overview' : 'Manual Portfolio Preview'}
              </h2>
              <TierBadge tier="FREE" />
            </div>
            <p className="mt-0.5 text-xs font-medium text-emerald-400">
              Manual Portfolio Tracking — No trading or fund custody.
            </p>
          </div>

          {isAuthenticated ? (
            <PrimaryButton size="sm" onClick={() => onNavigate('portfolio')}>
              Open Portfolio Tracker
            </PrimaryButton>
          ) : (
            <PrimaryButton
              size="sm"
              leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
              onClick={() => setHoldingModalOpen(true)}
            >
              Log Manual Holding
            </PrimaryButton>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <PortfolioSummaryCard
            variant="emerald"
            title="Total Invested Amount"
            valueText={formatInrAmount(displayInvested)}
            deltaText={`${persistedHoldingsCount ?? portfolioMetrics.holdingsCount} / ${maxHoldingsQuota} holdings`}
            deltaDirection="neutral"
            subtitle="Calculated from manually entered purchase prices & quantities"
            icon={<Briefcase className="h-4 w-4" aria-hidden="true" />}
          />
          <PortfolioSummaryCard
            title="Estimated Current Value"
            valueText={formatInrAmount(displayCurrentValue)}
            deltaText={displayCurrentValue !== null ? feedInfo?.feedMode ?? 'Verified' : 'Unavailable'}
            deltaDirection="neutral"
            subtitle="Requires verified NSE/BSE market prices for every holding"
            icon={<Activity className="h-4 w-4" aria-hidden="true" />}
          />
          <PortfolioSummaryCard
            title="Unrealized P&L"
            valueText={formatInrAmount(displayUnrealizedPnl)}
            deltaText={
              displayUnrealizedPnl !== null && displayInvested > 0
                ? `${((displayUnrealizedPnl / displayInvested) * 100).toFixed(2)}%`
                : 'Price unavailable'
            }
            deltaDirection={pnlDirection}
            subtitle="Computed strictly when verified market quotes exist"
            icon={<BarChart3 className="h-4 w-4" aria-hidden="true" />}
          />
          <PortfolioSummaryCard
            title="Portfolio Allocation"
            valueText={
              portfolioMetrics.allocations.length > 0
                ? `${portfolioMetrics.allocations[0].symbol} ${portfolioMetrics.allocations[0].allocationPct}%`
                : `${persistedHoldingsCount ?? 0} holdings`
            }
            deltaText="Cost Basis"
            deltaDirection="neutral"
            subtitle="Allocation breakdown across manually tracked equities"
            icon={<Layers className="h-4 w-4" aria-hidden="true" />}
          />
        </div>

        {!isAuthenticated && portfolioMetrics.allocations.length === 0 ? (
          <EmptyState
            icon={<Briefcase className="h-5 w-5" aria-hidden="true" />}
            title="No manual holdings logged yet"
            description="Add external brokerage holdings manually (symbol, quantity, average purchase price, date, notes) to calculate cost basis and portfolio allocation without fund custody."
            action={
              <SecondaryButton size="sm" onClick={() => setHoldingModalOpen(true)}>
                Log First Holding
              </SecondaryButton>
            }
          />
        ) : !isAuthenticated ? (
          <div className="overflow-x-auto rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)]">
            <table className="w-full min-w-[600px] text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--ts-border-subtle)] text-[var(--ts-text-muted)]">
                  <th scope="col" className="px-4 py-2.5">Instrument</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Qty</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Avg Price</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Invested</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Allocation</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Est. Value / P&amp;L</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ts-border-subtle)]">
                {portfolioMetrics.allocations.map((row) => (
                  <tr key={row.id}>
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-white">
                        {row.symbol} <span className="text-emerald-400 font-normal">{row.exchange}</span>
                      </div>
                      <div className="text-[11px] text-[var(--ts-text-subtle)]">
                        {row.purchaseDate}{row.notes ? ` · ${row.notes}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-right ts-tabular text-slate-200">{row.quantity}</td>
                    <td className="px-4 py-2.5 text-right ts-tabular text-slate-200">
                      {formatInrAmount(row.averagePurchasePriceInr)}
                    </td>
                    <td className="px-4 py-2.5 text-right ts-tabular font-medium text-white">
                      {formatInrAmount(row.investedAmountInr)}
                    </td>
                    <td className="px-4 py-2.5 text-right ts-tabular text-emerald-300">{row.allocationPct}%</td>
                    <td className="px-4 py-2.5 text-right ts-tabular text-[var(--ts-text-muted)]">
                      Price unavailable.
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        aria-label={`Remove ${row.symbol} manual holding`}
                        onClick={() => setHoldings((prev) => prev.filter((item) => item.id !== row.id))}
                        className="rounded p-1 text-[var(--ts-text-muted)] hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </GlassCard>

      {/* G. Market News Preview */}
      <GlassCard padding="md" className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-white">Market News Preview</h2>
            <p className="text-xs text-[var(--ts-text-muted)]">
              Headlines, sources, published timestamps, and categories appear once a verified news feed connects.
            </p>
          </div>
          <Tabs<NewsCategory>
            size="sm"
            ariaLabel="Market news category filters"
            activeId={newsCategory}
            onChange={setNewsCategory}
            items={[
              { id: 'ALL', label: 'All News' },
              { id: 'MARKETS', label: 'Markets' },
              { id: 'EQUITIES', label: 'NSE/BSE' },
              { id: 'MACRO', label: 'Macro' },
            ]}
          />
        </div>

        <EmptyState
          icon={<Newspaper className="h-5 w-5" aria-hidden="true" />}
          title={`No verified ${newsCategory === 'ALL' ? '' : `${newsCategory.toLowerCase()} `}news feed connected`}
          description="Only verified publishers with authentic timestamps will render here. TradeSmart AI never fabricates headlines, sources, or news stories."
        />
      </GlassCard>

      {/* Modal: Log Manual Portfolio Holding */}
      <Modal
        open={holdingModalOpen}
        onClose={() => {
          setHoldingModalOpen(false);
          setHoldingError(null);
        }}
        title="Log Manual Portfolio Holding"
        description="Track personal holdings for cost basis and allocation analysis. No funds or orders leave your broker."
      >
        <form onSubmit={handleAddManualHolding} className="space-y-3 text-xs">
          {holdingError && <ErrorState title="Invalid holding entry" message={holdingError} />}

          <div className="grid gap-3 sm:grid-cols-2">
            <TextInput
              label="Ticker Symbol"
              placeholder="e.g., TCS"
              value={holdingDraft.symbol}
              onChange={(e) => setHoldingDraft((prev) => ({ ...prev, symbol: e.target.value }))}
            />
            <Select
              label="Exchange"
              value={holdingDraft.exchange}
              onChange={(val) => setHoldingDraft((prev) => ({ ...prev, exchange: val as ExchangeCode }))}
              options={[
                { value: 'NSE', label: 'NSE' },
                { value: 'BSE', label: 'BSE' },
              ]}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <TextInput
              label="Quantity"
              type="number"
              min="1"
              step="1"
              placeholder="e.g., 10"
              value={holdingDraft.quantity}
              onChange={(e) => setHoldingDraft((prev) => ({ ...prev, quantity: e.target.value }))}
            />
            <TextInput
              label="Avg Purchase Price (INR)"
              type="number"
              min="0.01"
              step="0.01"
              placeholder="e.g., 3500"
              value={holdingDraft.averagePurchasePriceInr}
              onChange={(e) => setHoldingDraft((prev) => ({ ...prev, averagePurchasePriceInr: e.target.value }))}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <TextInput
              label="Purchase Date"
              type="date"
              value={holdingDraft.purchaseDate}
              onChange={(e) => setHoldingDraft((prev) => ({ ...prev, purchaseDate: e.target.value }))}
            />
            <TextInput
              label="Notes (Optional)"
              placeholder="Long-term research thesis..."
              value={holdingDraft.notes}
              onChange={(e) => setHoldingDraft((prev) => ({ ...prev, notes: e.target.value }))}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton
              type="button"
              size="sm"
              onClick={() => {
                setHoldingModalOpen(false);
                setHoldingError(null);
              }}
            >
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit" size="sm">
              Save Holding Preview
            </PrimaryButton>
          </div>
        </form>
      </Modal>

      {/* Modal: Add Watchlist Preview Slot */}
      <Modal
        open={watchlistModalOpen}
        onClose={() => {
          setWatchlistModalOpen(false);
          setWatchlistFormError(null);
        }}
        title="Add Watchlist Preview Slot"
        description="Preview symbol tracking layout. Verified prices populate automatically when a market data provider is configured."
      >
        <form onSubmit={handleAddWatchlistSlot} className="space-y-3 text-xs">
          {watchlistFormError && <ErrorState title="Invalid symbol" message={watchlistFormError} />}
          <TextInput
            label="Watchlist Name"
            value={watchlistDraft.watchlistName}
            onChange={(e) => setWatchlistDraft((prev) => ({ ...prev, watchlistName: e.target.value }))}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <TextInput
              label="Symbol"
              placeholder="e.g., RELIANCE"
              value={watchlistDraft.symbol}
              onChange={(e) => setWatchlistDraft((prev) => ({ ...prev, symbol: e.target.value }))}
            />
            <Select
              label="Exchange"
              value={watchlistDraft.exchange}
              onChange={(val) => setWatchlistDraft((prev) => ({ ...prev, exchange: val as ExchangeCode }))}
              options={[
                { value: 'NSE', label: 'NSE' },
                { value: 'BSE', label: 'BSE' },
              ]}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" size="sm" onClick={() => setWatchlistModalOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit" size="sm">
              Add Watchlist Slot
            </PrimaryButton>
          </div>
        </form>
      </Modal>
    </ResponsiveContainer>
  );
}
