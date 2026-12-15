/**
 * @fileoverview Phase 8 AI Market Intelligence & Stock Research Workspace (`#/ai-intelligence`).
 *
 * Strictly evidence-grounded, non-custodial, non-advisory NSE/BSE research engine.
 * Never fabricates live prices, fundamentals, news headlines, or AI commentary when
 * external providers are not configured.
 */

import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BrainCircuit,
  Clock,
  Crown,
  FileSearch,
  History,
  Loader2,
  Lock,
  Newspaper,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import type { NavRouteId } from '../config/navigation';
import { useAuth } from '../context/AuthContext';
import {
  ApiHttpError,
  deleteAiResearchHistory,
  fetchAiResearchHistory,
  fetchAiStatus,
  fetchAiUsage,
  fetchDailyMarketSummary,
  fetchIntelligenceFeed,
  fetchMarketTrends,
  fetchNewsIntelligence,
  generateStockResearchApi,
  searchMarketInstruments,
} from '../services/apiClient';
import type {
  AiResearchHistoryItemDto,
  AiServiceStatusDto,
  AiUsageSummaryDto,
  DailyMarketSummaryDto,
  ExchangeCode,
  InstrumentDirectoryRecordDto,
  MarketIntelligenceFeedResponseDto,
  MarketTrendAnalysisDto,
  NewsIntelligenceResponseDto,
  ScreenerExchangeScopeDto,
  StockResearchDepthDto,
  StockResearchReportDto,
  SubscriptionTier,
} from '../types/foundation';
import { GlassCard } from '../components/ui/GlassCard';
import {
  AiProviderStatusBar,
  DailyMarketSummaryPanel,
  IntelligenceFeedPanel,
  MarketTrendIntelligencePanel,
  NewsIntelligencePanel,
} from '../components/ai/MarketIntelligencePanels';
import { StockResearchReportView } from '../components/ai/StockResearchReportView';

export type AiWorkspaceTab = 'overview' | 'research' | 'trends' | 'history';

const MANDATORY_NON_ADVISORY_NOTICE =
  'TradeSmart AI provides AI-generated market intelligence, analytical summaries, and educational stock research based on available market data. It does not provide investment advice, guaranteed returns, brokerage services, or trade execution. Users must independently verify all information and make their own investment decisions through their own brokerage accounts.';

interface AiIntelligencePageProps {
  previewTier: SubscriptionTier;
  initialExchange?: ExchangeCode;
  initialSymbol?: string;
  onNavigate: (route: NavRouteId) => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
  onOpenStockChart: (exchange: ExchangeCode, symbol: string) => void;
}

export function AiIntelligencePage({
  previewTier,
  initialExchange,
  initialSymbol,
  onNavigate,
  onOpenAuth,
  onOpenStockChart,
}: AiIntelligencePageProps) {
  const { user, accessToken } = useAuth();
  const isAuthenticated = Boolean(user && accessToken);

  const [activeTab, setActiveTab] = useState<AiWorkspaceTab>(
    initialSymbol ? 'research' : 'overview',
  );
  const [exchangeScope, setExchangeScope] = useState<ScreenerExchangeScopeDto>('ALL');

  // Market & Service state
  const [status, setStatus] = useState<AiServiceStatusDto | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);

  const [summary, setSummary] = useState<DailyMarketSummaryDto | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  const [trends, setTrends] = useState<MarketTrendAnalysisDto | null>(null);
  const [trendsLoading, setTrendsLoading] = useState(true);

  const [feed, setFeed] = useState<MarketIntelligenceFeedResponseDto | null>(null);
  const [feedLoading, setFeedLoading] = useState(true);

  const [news, setNews] = useState<NewsIntelligenceResponseDto | null>(null);
  const [newsLoading, setNewsLoading] = useState(true);

  // Authenticated usage & history
  const [usage, setUsage] = useState<AiUsageSummaryDto | null>(null);
  const [historyItems, setHistoryItems] = useState<AiResearchHistoryItemDto[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [deletingHistoryId, setDeletingHistoryId] = useState<string | null>(null);

  // Stock Research Form & Report state
  const [selectedExchange, setSelectedExchange] = useState<ExchangeCode>(initialExchange ?? 'NSE');
  const [symbolInput, setSymbolInput] = useState(initialSymbol ?? 'RELIANCE');
  const [searchQuery, setSearchQuery] = useState(initialSymbol ?? '');
  const [searchResults, setSearchResults] = useState<InstrumentDirectoryRecordDto[]>([]);
  const [searchingInstruments, setSearchingInstruments] = useState(false);
  const [depth, setDepth] = useState<StockResearchDepthDto>('BASIC');
  const [focusQuery, setFocusQuery] = useState('');
  const [generatingReport, setGeneratingReport] = useState(false);
  const [researchError, setResearchError] = useState<{ code: string; message: string } | null>(
    null,
  );
  const [activeReport, setActiveReport] = useState<StockResearchReportDto | null>(null);

  const effectiveBackendTier: SubscriptionTier =
    usage?.tier ?? status?.tierLimits.tier ?? previewTier;
  const detailedAllowed =
    usage?.detailedResearchAllowed ??
    status?.tierLimits.detailedResearchAllowed ??
    effectiveBackendTier === 'PAID';

  const loadOverviewData = useCallback(
    async (refresh = false) => {
      setStatusLoading(true);
      setSummaryLoading(true);
      setSummaryError(null);
      setTrendsLoading(true);
      setFeedLoading(true);
      setNewsLoading(true);

      const [statusRes, summaryRes, trendsRes, feedRes, newsRes] = await Promise.allSettled([
        fetchAiStatus(accessToken),
        fetchDailyMarketSummary({ refresh }, accessToken),
        fetchMarketTrends({ exchangeScope, refresh }, accessToken),
        fetchIntelligenceFeed({ exchangeScope, limit: 12 }, accessToken),
        fetchNewsIntelligence({ limit: 8 }, accessToken),
      ]);

      if (statusRes.status === 'fulfilled') setStatus(statusRes.value);
      setStatusLoading(false);

      if (summaryRes.status === 'fulfilled') {
        setSummary(summaryRes.value);
      } else {
        setSummaryError(
          summaryRes.reason instanceof Error
            ? summaryRes.reason.message
            : 'Unable to load daily market summary.',
        );
      }
      setSummaryLoading(false);

      if (trendsRes.status === 'fulfilled') setTrends(trendsRes.value);
      setTrendsLoading(false);

      if (feedRes.status === 'fulfilled') setFeed(feedRes.value);
      setFeedLoading(false);

      if (newsRes.status === 'fulfilled') setNews(newsRes.value);
      setNewsLoading(false);
    },
    [accessToken, exchangeScope],
  );

  const loadAccountAiData = useCallback(async () => {
    if (!accessToken) {
      setUsage(null);
      setHistoryItems([]);
      return;
    }
    setHistoryLoading(true);
    setHistoryError(null);
    const [usageRes, historyRes] = await Promise.allSettled([
      fetchAiUsage(accessToken),
      fetchAiResearchHistory(accessToken, { limit: 25 }),
    ]);
    if (usageRes.status === 'fulfilled') setUsage(usageRes.value);
    if (historyRes.status === 'fulfilled') {
      setHistoryItems(historyRes.value.items);
    } else {
      setHistoryError(
        historyRes.reason instanceof Error
          ? historyRes.reason.message
          : 'Unable to load saved research history.',
      );
    }
    setHistoryLoading(false);
  }, [accessToken]);

  useEffect(() => {
    void loadOverviewData(false);
  }, [loadOverviewData]);

  useEffect(() => {
    void loadAccountAiData();
  }, [loadAccountAiData]);

  // Debounced Phase 5 instrument search
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSearchResults([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setSearchingInstruments(true);
      try {
        const res = await searchMarketInstruments({
          q: trimmed,
          exchange: selectedExchange,
          limit: 6,
        });
        if (!cancelled) {
          setSearchResults(res.items);
        }
      } catch {
        if (!cancelled) setSearchResults([]);
      } finally {
        if (!cancelled) setSearchingInstruments(false);
      }
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, selectedExchange]);

  const handleSelectInstrument = (inst: InstrumentDirectoryRecordDto) => {
    setSelectedExchange(inst.exchange);
    setSymbolInput(inst.symbol);
    setSearchQuery('');
    setSearchResults([]);
    setResearchError(null);
  };

  const handleGenerateResearch = async (refresh = false) => {
    setResearchError(null);
    if (!isAuthenticated || !accessToken) {
      setResearchError({
        code: 'AUTH_REQUIRED',
        message: 'Sign in to run evidence-grounded AI stock research and save research history.',
      });
      return;
    }

    const cleanSymbol = symbolInput.trim().toUpperCase();
    if (!cleanSymbol || !/^[A-Z0-9._&-]{1,24}$/.test(cleanSymbol)) {
      setResearchError({
        code: 'VALIDATION_ERROR',
        message: 'Enter a valid NSE or BSE ticker symbol (e.g., RELIANCE, TCS, INFY, HDFCBANK).',
      });
      return;
    }

    setGeneratingReport(true);
    try {
      const res = await generateStockResearchApi(accessToken, {
        exchange: selectedExchange,
        symbol: cleanSymbol,
        depth,
        focusQuery: focusQuery.trim() || undefined,
        refresh,
      });
      setActiveReport(res.report);
      void loadAccountAiData();
    } catch (err) {
      if (err instanceof ApiHttpError) {
        setResearchError({ code: err.code, message: err.message });
      } else {
        setResearchError({
          code: 'REQUEST_FAILED',
          message: err instanceof Error ? err.message : 'Stock research request failed.',
        });
      }
    } finally {
      setGeneratingReport(false);
    }
  };

  const handleJumpToStockResearch = (exchange: ExchangeCode, symbol: string) => {
    setSelectedExchange(exchange);
    setSymbolInput(symbol);
    setActiveTab('research');
    setResearchError(null);
  };

  const handleDeleteHistory = async (id: string) => {
    if (!accessToken) return;
    setDeletingHistoryId(id);
    try {
      await deleteAiResearchHistory(accessToken, id);
      setHistoryItems((prev) => prev.filter((item) => item.id !== id));
      if (activeReport?.historyId === id) {
        setActiveReport(null);
      }
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : 'Failed to delete research item.');
    } finally {
      setDeletingHistoryId(null);
    }
  };

  const tabs: Array<{ id: AiWorkspaceTab; label: string; icon: typeof BrainCircuit }> = [
    { id: 'overview', label: 'Market Overview', icon: BrainCircuit },
    { id: 'research', label: 'Stock Research', icon: FileSearch },
    { id: 'trends', label: 'Trends & Feed', icon: TrendingUp },
    { id: 'history', label: 'History & News', icon: History },
  ];

  return (
    <div className="mx-auto max-w-[1440px] space-y-5">
      {/* Header & Refresh Controls */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Phase 8 · Evidence-Grounded AI Research
            </span>
            <span className="rounded-md border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-[11px] font-medium text-slate-300">
              NSE &amp; BSE Non-Custodial Intelligence
            </span>
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-white">
            AI Market Intelligence &amp; Stock Research Engine
          </h1>
          <p className="mt-1 text-sm text-[var(--ts-text-secondary)]">
            Structured Indian market summaries, multi-horizon trend intelligence, and 16-section
            evidence-backed stock research with zero fabricated data.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="ai-exchange-scope">
            Exchange Scope
          </label>
          <select
            id="ai-exchange-scope"
            value={exchangeScope}
            onChange={(e) => setExchangeScope(e.target.value as ScreenerExchangeScopeDto)}
            className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] px-3 py-2 text-xs font-medium text-white focus:border-emerald-500 focus:outline-none"
          >
            <option value="ALL">All Exchanges (NSE + BSE)</option>
            <option value="NSE">NSE Only</option>
            <option value="BSE">BSE Only</option>
          </select>
          <button
            type="button"
            onClick={() => void loadOverviewData(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] px-3 py-2 text-xs font-semibold text-white transition hover:border-emerald-500/50 hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh Data
          </button>
        </div>
      </div>

      {/* Permanent Mandatory Non-Advisory Disclosure Banner */}
      <div
        role="note"
        aria-label="Mandatory Non-Advisory Research Disclosure"
        className="flex items-start gap-3 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs leading-relaxed text-amber-100"
      >
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
        <p>
          <strong className="text-amber-200">Research &amp; Educational Disclosure:</strong>{' '}
          {MANDATORY_NON_ADVISORY_NOTICE}
        </p>
      </div>

      {/* AI Provider, Fundamental & News Connectivity Status Bar */}
      <AiProviderStatusBar status={status} loading={statusLoading} />

      {/* Workspace Tabs — Single Row with horizontal overflow scroll on narrow mobile */}
      <div className="flex items-center justify-between gap-3 border-b border-[var(--ts-border-subtle)] pb-2">
        <div
          role="tablist"
          aria-label="AI Market Intelligence Workspace Sections"
          className="flex items-center gap-1.5 overflow-x-auto"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                  active
                    ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40'
                    : 'text-[var(--ts-text-secondary)] hover:bg-[var(--ts-bg-elevated)] hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {usage && (
          <div className="hidden shrink-0 items-center gap-2 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] px-3 py-1.5 text-[11px] text-[var(--ts-text-secondary)] md:flex">
            <span>Daily AI Quota:</span>
            <span className="ts-tabular font-semibold text-white">
              {usage.dailyUsed} / {usage.dailyLimit}
            </span>
            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
              {usage.tier}
            </span>
          </div>
        )}
      </div>

      {/* TAB 1: MARKET OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="space-y-5">
          <DailyMarketSummaryPanel
            summary={summary}
            loading={summaryLoading}
            error={summaryError}
            onRetry={() => void loadOverviewData(true)}
          />
          <div className="grid gap-5 xl:grid-cols-2">
            <IntelligenceFeedPanel
              feed={feed}
              loading={feedLoading}
              onResearchStock={handleJumpToStockResearch}
            />
            <NewsIntelligencePanel news={news} loading={newsLoading} />
          </div>
        </div>
      )}

      {/* TAB 2: STOCK RESEARCH ENGINE */}
      {activeTab === 'research' && (
        <div className="space-y-5">
          <GlassCard padding="md" className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  AI Stock Research Engine (16-Section Structured Report)
                </h2>
                <p className="mt-0.5 text-xs text-[var(--ts-text-secondary)]">
                  Select a verified NSE/BSE instrument to synthesize market data, technical
                  indicators, volatility risk, and verified fundamentals (when connected).
                </p>
              </div>
              {usage ? (
                <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] px-3 py-1.5 text-xs">
                  <span className="text-[var(--ts-text-muted)]">Quota Remaining: </span>
                  <strong className="ts-tabular text-white">
                    {usage.dailyRemaining} / {usage.dailyLimit}
                  </strong>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => onOpenAuth('login')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                >
                  <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                  Sign In for Stock Research
                </button>
              )}
            </div>

            {/* Instrument Search & Parameter Controls */}
            <div className="grid gap-3 md:grid-cols-12">
              <div className="md:col-span-2">
                <label
                  htmlFor="research-exchange"
                  className="block text-[11px] font-medium text-[var(--ts-text-muted)]"
                >
                  Exchange
                </label>
                <select
                  id="research-exchange"
                  value={selectedExchange}
                  onChange={(e) => setSelectedExchange(e.target.value as ExchangeCode)}
                  className="mt-1 w-full rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] px-3 py-2 text-xs text-white focus:border-emerald-500 focus:outline-none"
                >
                  <option value="NSE">NSE</option>
                  <option value="BSE">BSE</option>
                </select>
              </div>

              <div className="relative md:col-span-4">
                <label
                  htmlFor="research-symbol"
                  className="block text-[11px] font-medium text-[var(--ts-text-muted)]"
                >
                  NSE / BSE Symbol or Search
                </label>
                <div className="relative mt-1">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[var(--ts-text-muted)]"
                    aria-hidden="true"
                  />
                  <input
                    id="research-symbol"
                    type="text"
                    value={symbolInput}
                    onChange={(e) => {
                      const val = e.target.value.toUpperCase();
                      setSymbolInput(val);
                      setSearchQuery(val);
                    }}
                    placeholder="e.g. RELIANCE, TCS, HDFCBANK"
                    className="w-full rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] py-2 pl-8 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                {(searchingInstruments || searchResults.length > 0) && (
                  <div className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-surface)] shadow-xl">
                    {searchingInstruments ? (
                      <div className="p-2.5 text-xs text-[var(--ts-text-muted)]">
                        Searching NSE/BSE directory…
                      </div>
                    ) : (
                      searchResults.map((inst) => (
                        <button
                          key={inst.instrumentId}
                          type="button"
                          onClick={() => handleSelectInstrument(inst)}
                          className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-slate-800"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-white">{inst.symbol}</p>
                            <p className="truncate text-[11px] text-[var(--ts-text-muted)]">
                              {inst.companyName}
                            </p>
                          </div>
                          <span className="shrink-0 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
                            {inst.exchange}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>

              <div className="md:col-span-3">
                <label
                  htmlFor="research-depth"
                  className="block text-[11px] font-medium text-[var(--ts-text-muted)]"
                >
                  Research Depth
                </label>
                <select
                  id="research-depth"
                  value={depth}
                  onChange={(e) => setDepth(e.target.value as StockResearchDepthDto)}
                  className="mt-1 w-full rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] px-3 py-2 text-xs text-white focus:border-emerald-500 focus:outline-none"
                >
                  <option value="BASIC">Basic Research (Free &amp; Paid)</option>
                  <option value="DETAILED">
                    Detailed Research {detailedAllowed ? '(Paid Active)' : '(Paid Tier)'}
                  </option>
                </select>
              </div>

              <div className="flex items-end md:col-span-3">
                <button
                  type="button"
                  disabled={generatingReport}
                  onClick={() => void handleGenerateResearch(false)}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {generatingReport ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      Analyzing Evidence…
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      Generate AI Research
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Optional Focus Question */}
            <div>
              <label
                htmlFor="research-focus"
                className="block text-[11px] font-medium text-[var(--ts-text-muted)]"
              >
                Optional Research Focus (educational context only — advisory or trade-instruction
                prompts are blocked)
              </label>
              <input
                id="research-focus"
                type="text"
                maxLength={240}
                value={focusQuery}
                onChange={(e) => setFocusQuery(e.target.value)}
                placeholder="e.g. Summarize recent moving-average structure and 52-week volatility context"
                className="mt-1 w-full rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            {!detailedAllowed && depth === 'DETAILED' && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-indigo-500/35 bg-indigo-500/10 p-3 text-xs text-indigo-100">
                <div className="flex items-center gap-2">
                  <Crown className="h-4 w-4 text-indigo-300" aria-hidden="true" />
                  <span>
                    Detailed AI Stock Research is enforced server-side for Paid Intelligence
                    subscribers. Free tier accounts can run Basic Stock Research.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('plans-pricing')}
                  className="rounded-md bg-indigo-600 px-3 py-1 text-xs font-semibold text-white hover:bg-indigo-500"
                >
                  Compare Plans
                </button>
              </div>
            )}

            {researchError && (
              <div className="flex items-start gap-2.5 rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-100">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
                <div>
                  <p className="font-semibold text-rose-200">{researchError.code}</p>
                  <p className="mt-0.5">{researchError.message}</p>
                </div>
              </div>
            )}
          </GlassCard>

          {activeReport ? (
            <StockResearchReportView
              report={activeReport}
              onOpenStockChart={onOpenStockChart}
            />
          ) : (
            <GlassCard padding="md" className="text-center">
              <FileSearch className="mx-auto h-8 w-8 text-[var(--ts-text-muted)]" aria-hidden="true" />
              <h3 className="mt-2 text-sm font-semibold text-white">
                Ready for Evidence-Grounded Stock Research
              </h3>
              <p className="mx-auto mt-1 max-w-xl text-xs text-[var(--ts-text-secondary)]">
                Select any NSE or BSE listed stock above and click{' '}
                <strong className="text-white">Generate AI Research</strong>. Every numerical metric
                in the 16-section report is validated against verified market data, calculated
                indicators, and connected fundamental feeds.
              </p>
            </GlassCard>
          )}
        </div>
      )}

      {/* TAB 3: MARKET TRENDS & INTELLIGENCE FEED */}
      {activeTab === 'trends' && (
        <div className="space-y-5">
          <MarketTrendIntelligencePanel trends={trends} loading={trendsLoading} />
          <IntelligenceFeedPanel
            feed={feed}
            loading={feedLoading}
            onResearchStock={handleJumpToStockResearch}
          />
        </div>
      )}

      {/* TAB 4: RECENT RESEARCH HISTORY & NEWS INTELLIGENCE */}
      {activeTab === 'history' && (
        <div className="grid gap-5 xl:grid-cols-12">
          <div className="space-y-4 xl:col-span-7">
            <GlassCard padding="md" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <History className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-white">Recent AI Research History</h2>
                </div>
                {usage && (
                  <span className="ts-tabular text-[11px] text-[var(--ts-text-muted)]">
                    Saved: {historyItems.length} / {usage.maxResearchHistory}
                  </span>
                )}
              </div>

              {!isAuthenticated ? (
                <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-4 text-xs text-[var(--ts-text-secondary)]">
                  <p>Sign in to view and manage your private AI research history.</p>
                  <button
                    type="button"
                    onClick={() => onOpenAuth('login')}
                    className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                  >
                    Sign In
                  </button>
                </div>
              ) : historyLoading ? (
                <div className="space-y-2">
                  {[1, 2, 3].map((k) => (
                    <div key={k} className="h-16 animate-pulse rounded-lg bg-slate-800/60" />
                  ))}
                </div>
              ) : historyError ? (
                <p className="text-xs text-rose-300">{historyError}</p>
              ) : historyItems.length === 0 ? (
                <p className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-4 text-xs text-[var(--ts-text-secondary)]">
                  No AI stock research reports saved yet. Run a report in the Stock Research tab to
                  archive it here.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {historyItems.map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-white">
                            {item.exchange}:{item.symbol}
                          </span>
                          <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-indigo-300">
                            {item.researchType.replace(/_/g, ' ')}
                          </span>
                          <span className="inline-flex items-center gap-1 text-[10px] text-[var(--ts-text-muted)]">
                            <Clock className="h-3 w-3" aria-hidden="true" />
                            {new Date(item.createdAt).toLocaleString('en-IN')}
                          </span>
                        </div>
                        <p className="mt-1 truncate text-[11px] text-[var(--ts-text-secondary)]">
                          Model: {item.modelId} ({item.providerId})
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveReport(item.structuredResult);
                            setSelectedExchange(item.exchange);
                            setSymbolInput(item.symbol);
                            setActiveTab('research');
                          }}
                          className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
                        >
                          Open Report
                        </button>
                        <button
                          type="button"
                          disabled={deletingHistoryId === item.id}
                          onClick={() => void handleDeleteHistory(item.id)}
                          aria-label={`Delete research report for ${item.symbol}`}
                          className="rounded-md border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </GlassCard>

            {usage && (
              <GlassCard padding="md" className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-white">AI Usage &amp; Quota Summary</h3>
                  <span className="text-[11px] text-[var(--ts-text-muted)]">
                    Window: {usage.resetWindowUtc}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[
                    { label: 'Tier', value: usage.tier },
                    { label: 'Used Today', value: `${usage.dailyUsed} / ${usage.dailyLimit}` },
                    { label: 'Remaining', value: String(usage.dailyRemaining) },
                    {
                      label: 'Tokens Today',
                      value: usage.totalTokensToday.toLocaleString('en-IN'),
                    },
                  ].map((m) => (
                    <div
                      key={m.label}
                      className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-2.5"
                    >
                      <p className="text-[10px] uppercase text-[var(--ts-text-muted)]">{m.label}</p>
                      <p className="ts-tabular mt-0.5 text-sm font-bold text-white">{m.value}</p>
                    </div>
                  ))}
                </div>
              </GlassCard>
            )}
          </div>

          <div className="space-y-4 xl:col-span-5">
            <NewsIntelligencePanel news={news} loading={newsLoading} />
            <GlassCard padding="sm" className="flex items-start gap-2 text-[11px] text-[var(--ts-text-secondary)]">
              <Newspaper className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" aria-hidden="true" />
              <p>
                News intelligence only summarizes articles returned by a configured, verified
                news provider with source attribution, publication timestamps, and freshness
                labels. Unverified web scraping is prohibited.
              </p>
            </GlassCard>
          </div>
        </div>
      )}
    </div>
  );
}
