import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Briefcase,
  Edit3,
  ExternalLink,
  Layers,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { NavRouteId } from '../config/navigation';
import { useAuth } from '../context/AuthContext';
import {
  addPortfolioHolding,
  ApiHttpError,
  createPortfolio,
  createPortfolioAlertRuleApi,
  createPortfolioTransactionApi,
  deletePortfolio,
  deletePortfolioAlertRuleApi,
  deletePortfolioHolding,
  deletePortfolioTransactionApi,
  evaluatePortfolioAlertsApi,
  fetchPortfolioAlertsApi,
  fetchPortfolioBenchmarkApi,
  fetchPortfolioDetail,
  fetchPortfolioPerformanceApi,
  fetchPortfolios,
  fetchPortfolioTransactionsApi,
  generatePortfolioAiExplanationApi,
  renamePortfolio,
  updatePortfolioAlertRuleApi,
  updatePortfolioHolding,
} from '../services/apiClient';
import type {
  ExchangeCode,
  PortfolioAiExplanationResponseDto,
  PortfolioAlertsResponseDto,
  PortfolioAnalyticsPeriodDto,
  PortfolioBenchmarkCodeDto,
  PortfolioBenchmarkComparisonDto,
  PortfolioDetailResponse,
  PortfolioHoldingPerformanceDetailDto,
  PortfolioPerformanceReportDto,
  PortfolioTrackerWithSummaryDto,
  PortfolioTransactionsListResponseDto,
} from '../types/foundation';
import { formatInrAmount } from '../utils/dashboardModel';
import { formatIstTimestamp } from '../utils/marketStatus';
import { PortfolioAiPanel } from '../components/portfolio/PortfolioAiPanel';
import { PortfolioAllocationPanel } from '../components/portfolio/PortfolioAllocationPanel';
import { PortfolioChartsPanel } from '../components/portfolio/PortfolioChartsPanel';
import { PortfolioLedgerPanel } from '../components/portfolio/PortfolioLedgerPanel';
import { PortfolioAlertsPanel } from '../components/portfolio/PortfolioAlertsPanel';
import {
  EmptyState,
  ErrorState,
  GlassCard,
  LoadingSkeleton,
  Modal,
  PortfolioSummaryCard,
  PrimaryButton,
  ResponsiveContainer,
  SecondaryButton,
  Select,
  TextInput,
  TierBadge,
  type MarketDirection,
} from '../components/ui';

export interface PortfolioTrackerPageProps {
  onNavigate: (route: NavRouteId | 'login' | 'register') => void;
  onOpenStockChart?: (exchange: ExchangeCode, symbol: string) => void;
}

type WorkspaceTab = 'overview' | 'ledger' | 'benchmarks' | 'allocation' | 'alerts' | 'ai';

const PERIODS: PortfolioAnalyticsPeriodDto[] = ['1M', '3M', '6M', '1Y', 'ALL'];

export function PortfolioTrackerPage({
  onNavigate,
  onOpenStockChart,
}: PortfolioTrackerPageProps) {
  const { isAuthenticated, isDatabaseConnected, executeWithAuth, user } = useAuth();
  const [portfolios, setPortfolios] = useState<PortfolioTrackerWithSummaryDto[]>([]);
  const [selectedPortfolioId, setSelectedPortfolioId] = useState<string | null>(null);
  const [detail, setDetail] = useState<PortfolioDetailResponse | null>(null);
  const [performance, setPerformance] = useState<PortfolioPerformanceReportDto | null>(null);
  const [transactionsData, setTransactionsData] =
    useState<PortfolioTransactionsListResponseDto | null>(null);
  const [benchmarkData, setBenchmarkData] = useState<PortfolioBenchmarkComparisonDto | null>(null);
  const [benchmarkTierRestricted, setBenchmarkTierRestricted] = useState(false);
  const [benchmarkLoading, setBenchmarkLoading] = useState(false);
  const [alertsData, setAlertsData] = useState<PortfolioAlertsResponseDto | null>(null);
  const [evaluatingAlerts, setEvaluatingAlerts] = useState(false);
  const [lastAlertEvalSummary, setLastAlertEvalSummary] = useState<string | null>(null);
  const [aiExplanation, setAiExplanation] = useState<PortfolioAiExplanationResponseDto | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  const [quota, setQuota] = useState<{
    maxTrackedPortfolios: number;
    maxHoldingsPerPortfolio: number;
  } | null>(null);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [period, setPeriod] = useState<PortfolioAnalyticsPeriodDto>('3M');
  const [benchmarkCode, setBenchmarkCode] = useState<PortfolioBenchmarkCodeDto>('NIFTY50');

  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Portfolio create / rename state
  const [newPortfolioName, setNewPortfolioName] = useState('');
  const [newPortfolioDesc, setNewPortfolioDesc] = useState('');
  const [creatingPortfolio, setCreatingPortfolio] = useState(false);
  const [editPortfolioOpen, setEditPortfolioOpen] = useState(false);
  const [editPortfolioName, setEditPortfolioName] = useState('');
  const [editPortfolioDesc, setEditPortfolioDesc] = useState('');

  // Holdings search / filter / sort
  const [holdingSearch, setHoldingSearch] = useState('');
  const [holdingExchangeFilter, setHoldingExchangeFilter] = useState<'ALL' | ExchangeCode>('ALL');
  const [holdingSortBy, setHoldingSortBy] = useState<
    'allocation' | 'invested' | 'pnlPct' | 'symbol'
  >('allocation');

  // Holding add / edit modal
  const [holdingModalOpen, setHoldingModalOpen] = useState(false);
  const [editingHoldingId, setEditingHoldingId] = useState<string | null>(null);
  const [holdingDraft, setHoldingDraft] = useState({
    symbol: '',
    exchange: 'NSE' as ExchangeCode,
    quantity: '',
    averagePurchasePriceInr: '',
    purchaseDate: new Date().toISOString().slice(0, 10),
    sector: 'Technology',
    notes: '',
    tagsText: '',
  });
  const [savingHolding, setSavingHolding] = useState(false);

  const loadPortfolios = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await executeWithAuth((token) => fetchPortfolios(token));
      setPortfolios(res.portfolios);
      setQuota({
        maxTrackedPortfolios: res.quota.maxTrackedPortfolios,
        maxHoldingsPerPortfolio: res.quota.maxHoldingsPerPortfolio,
      });
      if (res.portfolios.length > 0) {
        setSelectedPortfolioId((prev) =>
          prev && res.portfolios.some((p) => p.id === prev) ? prev : res.portfolios[0].id,
        );
      } else {
        setSelectedPortfolioId(null);
        setDetail(null);
        setPerformance(null);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to load portfolios.');
    } finally {
      setLoading(false);
    }
  }, [executeWithAuth, isAuthenticated]);

  const loadPortfolioWorkspace = useCallback(
    async (portfolioId: string, activePeriod: PortfolioAnalyticsPeriodDto) => {
      if (!isAuthenticated) return;
      try {
        const [detailRes, perfRes, txRes, alertsRes] = await Promise.all([
          executeWithAuth((token) => fetchPortfolioDetail(token, portfolioId)),
          executeWithAuth((token) =>
            fetchPortfolioPerformanceApi(token, portfolioId, activePeriod),
          ).catch((err) => {
            if (err instanceof ApiHttpError && err.code === 'FEATURE_TIER_RESTRICTED') {
              setErrorMessage(err.message);
              return null;
            }
            throw err;
          }),
          executeWithAuth((token) => fetchPortfolioTransactionsApi(token, portfolioId)),
          executeWithAuth((token) => fetchPortfolioAlertsApi(token, portfolioId)),
        ]);
        setDetail(detailRes);
        if (perfRes) setPerformance(perfRes);
        setTransactionsData(txRes);
        setAlertsData(alertsRes);
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : 'Unable to load portfolio intelligence.',
        );
      }
    },
    [executeWithAuth, isAuthenticated],
  );

  const loadBenchmark = useCallback(
    async (
      portfolioId: string,
      code: PortfolioBenchmarkCodeDto,
      activePeriod: PortfolioAnalyticsPeriodDto,
    ) => {
      if (!isAuthenticated) return;
      setBenchmarkLoading(true);
      setBenchmarkTierRestricted(false);
      try {
        const res = await executeWithAuth((token) =>
          fetchPortfolioBenchmarkApi(token, portfolioId, code, activePeriod),
        );
        setBenchmarkData(res);
      } catch (err) {
        if (err instanceof ApiHttpError && err.code === 'FEATURE_TIER_RESTRICTED') {
          setBenchmarkTierRestricted(true);
          setBenchmarkData(null);
        } else {
          setBenchmarkData(null);
        }
      } finally {
        setBenchmarkLoading(false);
      }
    },
    [executeWithAuth, isAuthenticated],
  );

  useEffect(() => {
    void loadPortfolios();
  }, [loadPortfolios]);

  useEffect(() => {
    if (selectedPortfolioId) {
      setAiExplanation(null);
      setLastAlertEvalSummary(null);
      void loadPortfolioWorkspace(selectedPortfolioId, period);
    }
  }, [selectedPortfolioId, period, loadPortfolioWorkspace]);

  useEffect(() => {
    if (selectedPortfolioId && activeTab === 'benchmarks') {
      void loadBenchmark(selectedPortfolioId, benchmarkCode, period);
    }
  }, [selectedPortfolioId, activeTab, benchmarkCode, period, loadBenchmark]);

  const handleCreatePortfolio = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (newPortfolioName.trim().length < 2) {
      setErrorMessage('Portfolio name must be at least 2 characters.');
      return;
    }
    setCreatingPortfolio(true);
    try {
      const res = await executeWithAuth((token) =>
        createPortfolio(token, newPortfolioName.trim(), newPortfolioDesc.trim()),
      );
      setNewPortfolioName('');
      setNewPortfolioDesc('');
      await loadPortfolios();
      setSelectedPortfolioId(res.portfolio.id);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to create portfolio.');
    } finally {
      setCreatingPortfolio(false);
    }
  };

  const handleUpdatePortfolioMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPortfolioId) return;
    setErrorMessage(null);
    try {
      await executeWithAuth((token) =>
        renamePortfolio(
          token,
          selectedPortfolioId,
          editPortfolioName.trim(),
          editPortfolioDesc.trim(),
        ),
      );
      setEditPortfolioOpen(false);
      await loadPortfolios();
      await loadPortfolioWorkspace(selectedPortfolioId, period);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to update portfolio details.');
    }
  };

  const handleDeletePortfolio = async (portfolioId: string) => {
    setErrorMessage(null);
    try {
      await executeWithAuth((token) => deletePortfolio(token, portfolioId));
      await loadPortfolios();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to delete portfolio.');
    }
  };

  const openAddHoldingModal = () => {
    setEditingHoldingId(null);
    setHoldingDraft({
      symbol: '',
      exchange: 'NSE',
      quantity: '',
      averagePurchasePriceInr: '',
      purchaseDate: new Date().toISOString().slice(0, 10),
      sector: 'Technology',
      notes: '',
      tagsText: '',
    });
    setHoldingModalOpen(true);
  };

  const openEditHoldingModal = (h: PortfolioHoldingPerformanceDetailDto) => {
    setEditingHoldingId(h.holdingId);
    setHoldingDraft({
      symbol: h.symbol,
      exchange: h.exchange,
      quantity: String(h.quantity),
      averagePurchasePriceInr: String(h.averagePurchasePriceInr),
      purchaseDate: h.purchaseDate,
      sector: h.sector,
      notes: h.notes,
      tagsText: (h.tags ?? []).join(', '),
    });
    setHoldingModalOpen(true);
  };

  const handleSaveHolding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPortfolioId) return;
    setErrorMessage(null);
    setSavingHolding(true);
    const parsedTags = holdingDraft.tagsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      if (editingHoldingId) {
        await executeWithAuth((token) =>
          updatePortfolioHolding(token, selectedPortfolioId, editingHoldingId, {
            quantity: Number(holdingDraft.quantity),
            averagePurchasePriceInr: Number(holdingDraft.averagePurchasePriceInr),
            purchaseDate: holdingDraft.purchaseDate,
            sector: holdingDraft.sector.trim() || 'Unclassified',
            notes: holdingDraft.notes.trim(),
            tags: parsedTags,
          }),
        );
      } else {
        await executeWithAuth((token) =>
          addPortfolioHolding(token, selectedPortfolioId, {
            exchange: holdingDraft.exchange,
            symbol: holdingDraft.symbol.trim().toUpperCase(),
            quantity: Number(holdingDraft.quantity),
            averagePurchasePriceInr: Number(holdingDraft.averagePurchasePriceInr),
            purchaseDate: holdingDraft.purchaseDate,
            sector: holdingDraft.sector.trim() || 'Unclassified',
            notes: holdingDraft.notes.trim(),
            tags: parsedTags,
          }),
        );
      }
      setHoldingModalOpen(false);
      setEditingHoldingId(null);
      await loadPortfolioWorkspace(selectedPortfolioId, period);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to save manual holding.');
    } finally {
      setSavingHolding(false);
    }
  };

  const handleDeleteHolding = async (holdingId: string) => {
    if (!selectedPortfolioId) return;
    setErrorMessage(null);
    try {
      await executeWithAuth((token) =>
        deletePortfolioHolding(token, selectedPortfolioId, holdingId),
      );
      await loadPortfolioWorkspace(selectedPortfolioId, period);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to remove holding.');
    }
  };

  const filteredHoldings = useMemo(() => {
    const list = performance?.holdings ?? [];
    const q = holdingSearch.trim().toLowerCase();
    return list
      .filter((h) => {
        if (holdingExchangeFilter !== 'ALL' && h.exchange !== holdingExchangeFilter) return false;
        if (q) {
          const inSym = h.symbol.toLowerCase().includes(q);
          const inName = h.symbol.toLowerCase().includes(q);
          const inSector = h.sector.toLowerCase().includes(q);
          const inTags = (h.tags ?? []).some((t) => t.toLowerCase().includes(q));
          if (!inSym && !inName && !inSector && !inTags) return false;
        }
        return true;
      })
      .sort((a, b) => {
        switch (holdingSortBy) {
          case 'invested':
            return b.investedAmountInr - a.investedAmountInr;
          case 'pnlPct':
            return (b.unrealizedPnlPct ?? -Infinity) - (a.unrealizedPnlPct ?? -Infinity);
          case 'symbol':
            return a.symbol.localeCompare(b.symbol);
          case 'allocation':
          default:
            return b.allocationPct - a.allocationPct;
        }
      });
  }, [performance?.holdings, holdingSearch, holdingExchangeFilter, holdingSortBy]);

  const pnlTotal = performance?.summary.unrealizedPnlInr ?? detail?.summary.totalUnrealizedPnlInr ?? null;
  const pnlPct = performance?.summary.unrealizedPnlPct ?? detail?.summary.totalUnrealizedPnlPct ?? null;
  const pnlDirection: MarketDirection =
    pnlTotal === null ? 'neutral' : pnlTotal > 0 ? 'positive' : pnlTotal < 0 ? 'negative' : 'neutral';

  const totalGain = performance?.summary.totalGainLossInr ?? null;
  const totalGainDir: MarketDirection =
    totalGain === null ? 'neutral' : totalGain > 0 ? 'positive' : totalGain < 0 ? 'negative' : 'neutral';

  return (
    <ResponsiveContainer className="space-y-6">
      {/* Section 1: Non-Custodial Workspace Header */}
      <GlassCard
        variant="emerald"
        padding="md"
        className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold text-white">
              Portfolio Intelligence &amp; Performance Tracking
            </h1>
            <TierBadge tier={user?.tier ?? 'FREE'} />
          </div>
          <p className="text-xs font-medium text-emerald-300">
            Non-Custodial Manual Portfolio Tracking — No funds held, no wallets, no trade execution.
          </p>
          <p className="text-xs text-[var(--ts-text-secondary)]">
            Track manual NSE/BSE holdings, log non-executable historical transactions, compute historical price-return/XIRR metrics, compare against Indian benchmarks, and configure informational alerts.
          </p>
        </div>

        {quota && (
          <div className="shrink-0 text-xs text-[var(--ts-text-muted)] ts-tabular">
            Portfolios: <strong className="text-white">{portfolios.length}</strong> /{' '}
            {quota.maxTrackedPortfolios} · Max holdings:{' '}
            <strong className="text-white">{quota.maxHoldingsPerPortfolio}</strong>
          </div>
        )}
      </GlassCard>

      {errorMessage && <ErrorState message={errorMessage} />}

      {!isAuthenticated ? (
        <GlassCard padding="lg">
          <EmptyState
            icon={<Briefcase className="h-6 w-6" aria-hidden="true" />}
            title="Sign in to access Portfolio Intelligence"
            description={
              isDatabaseConnected
                ? 'Manually entered NSE/BSE holdings, transaction history, performance analytics, and alert rules persist securely to your PostgreSQL account.'
                : 'PostgreSQL persistence requires DATABASE_URL configuration. Sign in once configured to save manual portfolios.'
            }
            action={
              <div className="flex flex-wrap gap-2">
                <PrimaryButton size="sm" onClick={() => onNavigate('login')}>
                  Sign In
                </PrimaryButton>
                <SecondaryButton size="sm" onClick={() => onNavigate('register')}>
                  Create Account
                </SecondaryButton>
              </div>
            }
          />
        </GlassCard>
      ) : (
        <>
          {/* Section 2: Portfolio Selector & Creation */}
          <GlassCard padding="md" className="space-y-4">
            <form
              onSubmit={handleCreatePortfolio}
              className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
            >
              <TextInput
                label="New Manual Portfolio Name"
                placeholder="e.g., Long-Term Core NSE Holdings"
                value={newPortfolioName}
                onChange={(e) => setNewPortfolioName(e.target.value)}
              />
              <TextInput
                label="Description (Optional)"
                placeholder="e.g., Dividend & large-cap research portfolio"
                value={newPortfolioDesc}
                onChange={(e) => setNewPortfolioDesc(e.target.value)}
              />
              <PrimaryButton
                type="submit"
                size="md"
                loading={creatingPortfolio}
                leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
              >
                Create Tracker
              </PrimaryButton>
            </form>

            {portfolios.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {portfolios.map((p) => (
                  <div
                    key={p.id}
                    className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs ${
                      selectedPortfolioId === p.id
                        ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                        : 'border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] text-[var(--ts-text-secondary)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedPortfolioId(p.id)}
                      className="font-medium hover:text-white"
                    >
                      {p.name}
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete portfolio ${p.name}`}
                      onClick={() => void handleDeletePortfolio(p.id)}
                      className="text-[var(--ts-text-muted)] hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </GlassCard>

          {loading ? (
            <LoadingSkeleton variant="table" rows={4} />
          ) : !detail ? (
            <GlassCard padding="lg">
              <EmptyState
                icon={<Briefcase className="h-6 w-6" aria-hidden="true" />}
                title="No portfolio trackers created yet"
                description="Create a manual portfolio tracker above to log NSE/BSE holdings and transaction records."
              />
            </GlassCard>
          ) : (
            <div className="space-y-5">
              {/* Active Portfolio Control Bar + Period Selector + Tabs */}
              <GlassCard padding="md" className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-semibold text-white">
                        {detail.portfolio.name}
                      </h2>
                      <button
                        type="button"
                        aria-label="Edit portfolio name and description"
                        onClick={() => {
                          setEditPortfolioName(detail.portfolio.name);
                          setEditPortfolioDesc(performance?.portfolio.description ?? '');
                          setEditPortfolioOpen(true);
                        }}
                        className="rounded p-1 text-[var(--ts-text-muted)] hover:text-white"
                      >
                        <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                    {performance?.portfolio.description && (
                      <p className="text-xs text-slate-300">{performance.portfolio.description}</p>
                    )}
                    {/* Section 13: Data Freshness & Coverage Strip */}
                    <p className="text-xs text-[var(--ts-text-muted)]">
                      Feed: <strong className="text-slate-200">{performance?.freshness.overallStatus ?? 'UNAVAILABLE'}</strong>
                      {performance?.freshness.providerNames.length
                        ? ` (${performance.freshness.providerNames.join(', ')})`
                        : ''}
                      {' · '}Coverage:{' '}
                      <strong className="text-slate-200 ts-tabular">
                        {performance?.summary.dataCoveragePct.toFixed(0) ?? 0}%
                      </strong>
                      {performance?.freshness.latestMarketTimestamp
                        ? ` · Market TS: ${formatIstTimestamp(performance.freshness.latestMarketTimestamp)}`
                        : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1" role="group" aria-label="Analytics period">
                      {PERIODS.map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setPeriod(p)}
                          className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                            period === p
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'text-[var(--ts-text-muted)] hover:bg-white/5 hover:text-white'
                          }`}
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                    <SecondaryButton
                      size="sm"
                      onClick={() => {
                        void loadPortfolioWorkspace(selectedPortfolioId!, period);
                        if (activeTab === 'benchmarks') {
                          void loadBenchmark(selectedPortfolioId!, benchmarkCode, period);
                        }
                      }}
                      leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
                    >
                      Refresh
                    </SecondaryButton>
                  </div>
                </div>


                {/* Workspace Navigation Tabs */}
                <div
                  className="flex flex-wrap items-center gap-1.5 border-t border-[var(--ts-border-subtle)] pt-3"
                  role="tablist"
                  aria-label="Portfolio intelligence sections"
                >
                  {(
                    [
                      ['overview', 'Overview & Holdings'],
                      ['ledger', `Transaction Ledger (${transactionsData?.totalCount ?? 0})`],
                      ['benchmarks', 'Benchmarks & History'],
                      ['allocation', 'Allocation & Risk'],
                      ['alerts', `Informational Alerts (${alertsData?.rules.length ?? 0})`],
                      ['ai', 'AI Explanation'],
                    ] as Array<[WorkspaceTab, string]>
                  ).map(([tabId, label]) => (
                    <button
                      key={tabId}
                      type="button"
                      role="tab"
                      aria-selected={activeTab === tabId}
                      onClick={() => setActiveTab(tabId)}
                      className={`whitespace-nowrap shrink-0 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                        activeTab === tabId
                          ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                          : 'border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] text-[var(--ts-text-secondary)] hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </GlassCard>

              {/* TAB 1: OVERVIEW, PERFORMANCE SUMMARY, REALIZED VS UNREALIZED, HOLDINGS TABLE */}
              {activeTab === 'overview' && (
                <div className="space-y-5">
                  {/* Top KPI Row */}
                  <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    <PortfolioSummaryCard
                      variant="emerald"
                      title="Invested Capital"
                      valueText={formatInrAmount(
                        performance?.summary.investedCapitalInr ??
                          detail.summary.totalInvestedAmountInr,
                      )}
                      deltaText={`${detail.holdings.length} holdings`}
                      deltaDirection="neutral"
                      subtitle="Manual cost basis in INR"
                      icon={<Briefcase className="h-4 w-4" aria-hidden="true" />}
                    />
                    <PortfolioSummaryCard
                      title="Estimated Market Value"
                      valueText={formatInrAmount(
                        performance?.summary.estimatedMarketValueInr ??
                          detail.summary.totalCurrentEstimatedValueInr,
                      )}
                      deltaText={
                        performance?.summary.valuationComplete
                          ? `${performance.summary.dataCoveragePct.toFixed(0)}% Priced`
                          : 'Incomplete Feed'
                      }
                      deltaDirection="neutral"
                      subtitle="Analytical estimate from verified quotes"
                      icon={<Activity className="h-4 w-4" aria-hidden="true" />}
                    />
                    <PortfolioSummaryCard
                      title="Total Gain / Loss"
                      valueText={formatInrAmount(totalGain)}
                      deltaText={
                        performance?.summary.simpleReturnPct !== null &&
                        performance?.summary.simpleReturnPct !== undefined
                          ? `${performance.summary.simpleReturnPct > 0 ? '+' : ''}${performance.summary.simpleReturnPct.toFixed(2)}%`
                          : 'Unavailable'
                      }
                      deltaDirection={totalGainDir}
                      subtitle="Unrealized + Realized + Dividends"
                      icon={<BarChart3 className="h-4 w-4" aria-hidden="true" />}
                    />
                    <PortfolioSummaryCard
                      title="Unrealized P&L"
                      valueText={formatInrAmount(pnlTotal)}
                      deltaText={
                        pnlPct === null
                          ? 'Unavailable'
                          : `${pnlPct > 0 ? '+' : ''}${pnlPct.toFixed(2)}%`
                      }
                      deltaDirection={pnlDirection}
                      subtitle="Open holdings vs verified quotes"
                      icon={<Layers className="h-4 w-4" aria-hidden="true" />}
                    />
                  </div>

                  {/* Section 5 & 6: Performance Metrics (Historical / XIRR / Simple) & Realized vs Unrealized */}
                  {performance && (
                    <div className="grid gap-5 lg:grid-cols-2">
                      <GlassCard padding="md" className="space-y-3">
                        <h3 className="text-sm font-semibold text-white">
                          Return Metrics ({period})
                        </h3>
                        <div className="grid gap-3 sm:grid-cols-3">
                          <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3">
                            <div className="text-[11px] text-[var(--ts-text-muted)]">
                              Absolute / Simple Return
                            </div>
                            <div className="mt-1 text-base font-semibold text-white ts-tabular">
                              {performance.returnMetrics.simpleReturn.valuePct !== null
                                ? `${performance.returnMetrics.simpleReturn.valuePct > 0 ? '+' : ''}${performance.returnMetrics.simpleReturn.valuePct.toFixed(2)}%`
                                : 'Unavailable'}
                            </div>
                            <div className="mt-0.5 text-[10px] text-[var(--ts-text-muted)]">
                              {performance.returnMetrics.simpleReturn.reason ?? 'Total gain / invested'}
                            </div>
                          </div>
                          <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3">
                            <div className="text-[11px] text-[var(--ts-text-muted)]">
                              Historical Return (Constant Share)
                            </div>
                            <div className="mt-1 text-base font-semibold text-white ts-tabular">
                              {performance.returnMetrics.timeWeightedReturn.valuePct !== null
                                ? `${performance.returnMetrics.timeWeightedReturn.valuePct > 0 ? '+' : ''}${performance.returnMetrics.timeWeightedReturn.valuePct.toFixed(2)}%`
                                : 'Insufficient Data'}
                            </div>
                            <div className="mt-0.5 text-[10px] text-[var(--ts-text-muted)]">
                              {performance.returnMetrics.timeWeightedReturn.annualizedPct !== null &&
                              performance.returnMetrics.timeWeightedReturn.annualizedPct !== undefined
                                ? `Annualized: ${performance.returnMetrics.timeWeightedReturn.annualizedPct.toFixed(2)}%`
                                : performance.returnMetrics.timeWeightedReturn.annualizationNote ??
                                  performance.returnMetrics.timeWeightedReturn.reason ??
                                  'Constant-share historical price return'}
                            </div>
                          </div>
                          <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3">
                            <div className="text-[11px] text-[var(--ts-text-muted)]">
                              Money-Weighted (XIRR)
                            </div>
                            <div className="mt-1 text-base font-semibold text-white ts-tabular">
                              {performance.returnMetrics.moneyWeightedReturnXirr.valuePct !== null
                                ? `${performance.returnMetrics.moneyWeightedReturnXirr.valuePct > 0 ? '+' : ''}${performance.returnMetrics.moneyWeightedReturnXirr.valuePct.toFixed(2)}%`
                                : 'Insufficient Data'}
                            </div>
                            <div className="mt-0.5 text-[10px] text-[var(--ts-text-muted)]">
                              {performance.returnMetrics.moneyWeightedReturnXirr.reason ??
                                'Annualized cash-flow IRR'}
                            </div>
                          </div>
                        </div>
                      </GlassCard>

                      <GlassCard padding="md" className="space-y-3">
                        <h3 className="text-sm font-semibold text-white">
                          Realized vs Unrealized &amp; Cash Flow Results
                        </h3>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3 text-xs">
                            <div className="text-[var(--ts-text-muted)]">Realized P&amp;L (Ledger)</div>
                            <div
                              className={`mt-1 text-base font-semibold ts-tabular ${
                                performance.summary.realizedPnlInr >= 0
                                  ? 'text-emerald-400'
                                  : 'text-rose-400'
                              }`}
                            >
                              {performance.summary.realizedPnlInr > 0 ? '+' : ''}
                              {formatInrAmount(performance.summary.realizedPnlInr)}
                            </div>
                            <div className="mt-1 text-[11px] text-[var(--ts-text-muted)]">
                              Dividends: {formatInrAmount(performance.summary.dividendIncomeInr)} ·
                              
                              Charges: {formatInrAmount(performance.summary.totalChargesInr)}
                            </div>
                          </div>
                          <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3 text-xs">
                            <div className="text-[var(--ts-text-muted)]">Top &amp; Worst Performers</div>
                            {performance.topPerformers.length === 0 ? (
                              <div className="mt-1 text-[var(--ts-text-muted)]">
                                Requires verified current prices
                              </div>
                            ) : (
                              <div className="mt-1 space-y-1">
                                <div className="flex items-center justify-between text-emerald-400 ts-tabular">
                                  <span className="flex items-center gap-1">
                                    <TrendingUp className="h-3 w-3" aria-hidden="true" />
                                    {performance.topPerformers[0].symbol}
                                  </span>
                                  <span>
                                    {(performance.topPerformers[0].unrealizedPnlPct ?? 0) > 0
                                      ? '+'
                                      : ''}
                                    {performance.topPerformers[0].unrealizedPnlPct?.toFixed(2)}%
                                  </span>
                                </div>
                                {performance.worstPerformers[0] && (
                                  <div className="flex items-center justify-between text-rose-400 ts-tabular">
                                    <span className="flex items-center gap-1">
                                      <TrendingDown className="h-3 w-3" aria-hidden="true" />
                                      {performance.worstPerformers[0].symbol}
                                    </span>
                                    <span>
                                      {(performance.worstPerformers[0].unrealizedPnlPct ?? 0) > 0
                                        ? '+'
                                        : ''}
                                      {performance.worstPerformers[0].unrealizedPnlPct?.toFixed(2)}%
                                    </span>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      </GlassCard>
                    </div>
                  )}

                  {/* Section 3: Interactive Holdings Table */}
                  <GlassCard padding="md" className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h3 className="text-sm font-semibold text-white">
                        Tracked Holdings ({filteredHoldings.length})
                      </h3>
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="relative">
                          <Search
                            className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--ts-text-muted)]"
                            aria-hidden="true"
                          />
                          <input
                            type="text"
                            value={holdingSearch}
                            onChange={(e) => setHoldingSearch(e.target.value)}
                            placeholder="Filter symbol, sector, tag"
                            aria-label="Filter holdings"
                            className="rounded-md border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] py-1 pl-8 pr-3 text-xs text-white placeholder:text-[var(--ts-text-muted)] focus:border-emerald-500/60 focus:outline-none"
                          />
                        </div>
                        <select
                          aria-label="Filter by exchange"
                          value={holdingExchangeFilter}
                          onChange={(e) =>
                            setHoldingExchangeFilter(e.target.value as 'ALL' | ExchangeCode)
                          }
                          className="rounded-md border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] px-2.5 py-1 text-xs text-slate-200"
                        >
                          <option value="ALL">All Exchanges</option>
                          <option value="NSE">NSE</option>
                          <option value="BSE">BSE</option>
                        </select>
                        <select
                          aria-label="Sort holdings"
                          value={holdingSortBy}
                          onChange={(e) =>
                            setHoldingSortBy(
                              e.target.value as 'allocation' | 'invested' | 'pnlPct' | 'symbol',
                            )
                          }
                          className="rounded-md border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] px-2.5 py-1 text-xs text-slate-200"
                        >
                          <option value="allocation">Sort: Allocation</option>
                          <option value="invested">Sort: Invested</option>
                          <option value="pnlPct">Sort: Return %</option>
                          <option value="symbol">Sort: Symbol</option>
                        </select>
                      </div>
                    </div>

                    {filteredHoldings.length === 0 ? (
                      <EmptyState
                        icon={<Briefcase className="h-5 w-5" aria-hidden="true" />}
                        title="No matching holdings"
                        description="Add manually entered NSE/BSE equity positions using Log Holding or clear your filters."
                      />
                    ) : (
                      <div className="overflow-x-auto rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)]">
                        <table className="w-full min-w-[820px] text-left text-xs">
                          <thead>
                            <tr className="border-b border-[var(--ts-border-subtle)] text-[var(--ts-text-muted)]">
                              <th scope="col" className="px-3 py-2.5">Instrument</th>
                              <th scope="col" className="px-3 py-2.5 text-right">Qty</th>
                              <th scope="col" className="px-3 py-2.5 text-right">Avg Cost</th>
                              <th scope="col" className="px-3 py-2.5 text-right">Verified Price</th>
                              <th scope="col" className="px-3 py-2.5 text-right">Invested</th>
                              <th scope="col" className="px-3 py-2.5 text-right">Est. Value / P&amp;L</th>
                              <th scope="col" className="px-3 py-2.5 text-right">Weight</th>
                              <th scope="col" className="px-3 py-2.5 text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--ts-border-subtle)]">
                            {filteredHoldings.map((row) => {
                              const rowPnl = row.unrealizedPnlInr;
                              const rowPct = row.unrealizedPnlPct;
                              const rowColor =
                                rowPnl === null
                                  ? 'text-[var(--ts-text-muted)]'
                                  : rowPnl > 0
                                    ? 'text-emerald-400'
                                    : rowPnl < 0
                                      ? 'text-rose-400'
                                      : 'text-slate-300';
                              return (
                                <tr key={row.holdingId}>
                                  <td className="px-3 py-2.5">
                                    <div className="font-semibold text-white">
                                      {row.symbol}{' '}
                                      <span className="font-normal text-emerald-400">
                                        {row.exchange}
                                      </span>
                                    </div>
                                    <div className="text-[11px] text-[var(--ts-text-subtle)]">
                                      {row.sector} · {row.purchaseDate}
                                      {row.tags.length > 0 ? ` · ${row.tags.join(', ')}` : ''}
                                    </div>
                                  </td>
                                  <td className="px-3 py-2.5 text-right text-slate-200 ts-tabular">
                                    {row.quantity}
                                  </td>
                                  <td className="px-3 py-2.5 text-right text-slate-200 ts-tabular">
                                    {formatInrAmount(row.averagePurchasePriceInr)}
                                  </td>
                                  <td className="px-3 py-2.5 text-right text-slate-200 ts-tabular">
                                    {row.currentPriceInr === null
                                      ? 'Unavailable'
                                      : formatInrAmount(row.currentPriceInr)}
                                  </td>
                                  <td className="px-3 py-2.5 text-right font-medium text-white ts-tabular">
                                    {formatInrAmount(row.investedAmountInr)}
                                  </td>
                                  <td className="px-3 py-2.5 text-right ts-tabular">
                                    {row.currentEstimatedValueInr === null ? (
                                      <span className="text-[var(--ts-text-muted)]">
                                        Price unavailable
                                      </span>
                                    ) : (
                                      <div>
                                        <div className="font-medium text-white">
                                          {formatInrAmount(row.currentEstimatedValueInr)}
                                        </div>
                                        <div className={`text-[11px] ${rowColor}`}>
                                          {rowPnl !== null
                                            ? `${rowPnl > 0 ? '+' : ''}${formatInrAmount(rowPnl)}`
                                            : '—'}
                                          {rowPct !== null
                                            ? ` (${rowPct > 0 ? '+' : ''}${rowPct.toFixed(2)}%)`
                                            : ''}
                                        </div>
                                      </div>
                                    )}
                                  </td>
                                  <td className="px-3 py-2.5 text-right text-emerald-300 ts-tabular">
                                    {row.allocationPct.toFixed(1)}%
                                  </td>
                                  <td className="px-3 py-2.5 text-right">
                                    <div className="flex items-center justify-end gap-1">
                                      {onOpenStockChart && (
                                        <button
                                          type="button"
                                          aria-label={`Open ${row.symbol} chart`}
                                          onClick={() => onOpenStockChart(row.exchange, row.symbol)}
                                          className="rounded p-1 text-[var(--ts-text-muted)] hover:text-emerald-300"
                                        >
                                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        aria-label={`Edit ${row.symbol} holding`}
                                        onClick={() => openEditHoldingModal(row)}
                                        className="rounded p-1 text-[var(--ts-text-muted)] hover:text-white"
                                      >
                                        <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                                      </button>
                                      <button
                                        type="button"
                                        aria-label={`Delete ${row.symbol} holding`}
                                        onClick={() => void handleDeleteHolding(row.holdingId)}
                                        className="rounded p-1 text-[var(--ts-text-muted)] hover:text-rose-400"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </GlassCard>

                  {/* Assumptions & Limitations */}
                  {performance && performance.assumptionsAndLimitations.length > 0 && (
                    <GlassCard padding="md" className="space-y-2 text-xs">
                      <h4 className="font-semibold text-slate-200">
                        Methodology, Data Coverage &amp; Non-Custodial Notice
                      </h4>
                      <ul className="list-disc space-y-1 pl-4 text-[var(--ts-text-muted)]">
                        {performance.assumptionsAndLimitations.map((note, idx) => (
                          <li key={idx}>{note}</li>
                        ))}
                      </ul>
                    </GlassCard>
                  )}
                </div>
              )}

              {/* TAB 2: NON-EXECUTABLE TRANSACTION LEDGER */}
              {activeTab === 'ledger' && (
                <PortfolioLedgerPanel
                  transactions={transactionsData?.transactions ?? []}
                  ledgerSummary={transactionsData?.ledgerSummary ?? null}
                  quota={transactionsData?.quota ?? null}
                  onCreateTransaction={async (input) => {
                    await executeWithAuth((token) =>
                      createPortfolioTransactionApi(token, detail.portfolio.id, input),
                    );
                    await loadPortfolioWorkspace(detail.portfolio.id, period);
                  }}
                  onDeleteTransaction={async (txId) => {
                    await executeWithAuth((token) =>
                      deletePortfolioTransactionApi(token, detail.portfolio.id, txId),
                    );
                    await loadPortfolioWorkspace(detail.portfolio.id, period);
                  }}
                />
              )}

              {/* TAB 3: BENCHMARK COMPARISON & HISTORICAL PERFORMANCE */}
              {activeTab === 'benchmarks' && (
                <PortfolioChartsPanel
                  dailySeries={performance?.dailySeries ?? []}
                  monthlyReturns={performance?.monthlyReturns ?? []}
                  historicalStatus={performance?.historicalCoverage.status ?? 'UNAVAILABLE'}
                  historicalLimitations={performance?.historicalCoverage.limitations ?? []}
                  period={period}
                  benchmarkCode={benchmarkCode}
                  onChangeBenchmark={setBenchmarkCode}
                  benchmarkData={benchmarkData}
                  benchmarkLoading={benchmarkLoading}
                  benchmarkTierRestricted={benchmarkTierRestricted}
                  onOpenSubscription={() => onNavigate('settings')}
                />
              )}

              {/* TAB 4: ALLOCATION & PHASE 9 RISK SUMMARY */}
              {activeTab === 'allocation' && performance && (
                <PortfolioAllocationPanel
                  allocation={performance.allocation}
                  onOpenRiskAnalysis={() => onNavigate('risk-analysis')}
                />
              )}

              {/* TAB 5: INFORMATIONAL MONITORING & ALERTS */}
              {activeTab === 'alerts' && (
                <PortfolioAlertsPanel
                  rules={alertsData?.rules ?? []}
                  events={alertsData?.events ?? []}
                  quota={alertsData?.quota ?? null}
                  evaluating={evaluatingAlerts}
                  lastEvalSummary={lastAlertEvalSummary}
                  onCreateRule={async (input) => {
                    await executeWithAuth((token) =>
                      createPortfolioAlertRuleApi(token, detail.portfolio.id, input),
                    );
                    await loadPortfolioWorkspace(detail.portfolio.id, period);
                  }}
                  onToggleRule={async (ruleId, isActive) => {
                    await executeWithAuth((token) =>
                      updatePortfolioAlertRuleApi(token, detail.portfolio.id, ruleId, { isActive }),
                    );
                    await loadPortfolioWorkspace(detail.portfolio.id, period);
                  }}
                  onDeleteRule={async (ruleId) => {
                    await executeWithAuth((token) =>
                      deletePortfolioAlertRuleApi(token, detail.portfolio.id, ruleId),
                    );
                    await loadPortfolioWorkspace(detail.portfolio.id, period);
                  }}
                  onEvaluateNow={async () => {
                    setEvaluatingAlerts(true);
                    try {
                      const res = await executeWithAuth((token) =>
                        evaluatePortfolioAlertsApi(token, detail.portfolio.id),
                      );
                      setLastAlertEvalSummary(
                        `Evaluated ${res.rulesEvaluated} active rule(s): ${res.newEventsCreated} new alert(s) recorded, ${res.suppressedByCooldownOrDedupe} suppressed by cooldown/dedupe, ${res.skippedInsufficientData} skipped (missing data).`,
                      );
                      await loadPortfolioWorkspace(detail.portfolio.id, period);
                    } finally {
                      setEvaluatingAlerts(false);
                    }
                  }}
                />
              )}

              {/* TAB 6: EVIDENCE-GROUNDED AI PORTFOLIO EXPLANATION */}
              {activeTab === 'ai' && (
                <PortfolioAiPanel
                  explanation={aiExplanation}
                  loading={aiLoading}
                  onGenerate={async (focusPrompt) => {
                    setAiLoading(true);
                    setErrorMessage(null);
                    try {
                      const res = await executeWithAuth((token) =>
                        generatePortfolioAiExplanationApi(token, detail.portfolio.id, {
                          period,
                          benchmarkCode,
                          focusPrompt,
                        }),
                      );
                      setAiExplanation(res);
                    } catch (err) {
                      setErrorMessage(
                        err instanceof Error ? err.message : 'Unable to generate AI explanation.',
                      );
                    } finally {
                      setAiLoading(false);
                    }
                  }}
                />
              )}
            </div>
          )}
        </>
      )}

      {/* Holding Create / Edit Modal */}
      <Modal
        open={holdingModalOpen}
        onClose={() => setHoldingModalOpen(false)}
        title={editingHoldingId ? 'Edit Tracked Holding' : 'Log Manual Portfolio Holding'}
        description="Track personal NSE/BSE holdings in PostgreSQL. No wallets, cash balances, or trade execution."
      >
        <form onSubmit={handleSaveHolding} className="space-y-3 text-xs">
          <div className="grid gap-3 sm:grid-cols-2">
            <TextInput
              label="Ticker Symbol"
              placeholder="e.g., INFY"
              required
              disabled={Boolean(editingHoldingId)}
              value={holdingDraft.symbol}
              onChange={(e) => setHoldingDraft((prev) => ({ ...prev, symbol: e.target.value }))}
            />
            <Select
              label="Exchange"
              value={holdingDraft.exchange}
              onChange={(v) =>
                setHoldingDraft((prev) => ({ ...prev, exchange: v as ExchangeCode }))
              }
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
              min="0.0001"
              step="any"
              required
              value={holdingDraft.quantity}
              onChange={(e) => setHoldingDraft((prev) => ({ ...prev, quantity: e.target.value }))}
            />
            <TextInput
              label="Avg Purchase Price (INR)"
              type="number"
                            min="0.01"
              step="any"
              required
              value={holdingDraft.averagePurchasePriceInr}
              onChange={(e) =>
                setHoldingDraft((prev) => ({
                  ...prev,
                  averagePurchasePriceInr: e.target.value,
                }))
              }
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <TextInput
              label="Purchase Date"
              type="date"
              required
              value={holdingDraft.purchaseDate}
              onChange={(e) =>
                setHoldingDraft((prev) => ({ ...prev, purchaseDate: e.target.value }))
              }
            />
            <TextInput
              label="Sector"
              value={holdingDraft.sector}
              onChange={(e) => setHoldingDraft((prev) => ({ ...prev, sector: e.target.value }))}
              placeholder="e.g., Technology"
            />
          </div>

          <TextInput
            label="Tags (comma separated)"
            value={holdingDraft.tagsText}
            onChange={(e) => setHoldingDraft((prev) => ({ ...prev, tagsText: e.target.value }))}
            placeholder="e.g., core, long-term, dividend"
          />

          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-300">Notes</label>
            <textarea
              rows={3}
              value={holdingDraft.notes}
              onChange={(e) => setHoldingDraft((prev) => ({ ...prev, notes: e.target.value }))}
              className="w-full rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] px-3 py-2 text-sm text-white placeholder:text-[var(--ts-text-muted)] focus:border-emerald-500/60 focus:outline-none"
              placeholder="Optional investment thesis or notes..."
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setHoldingModalOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit" loading={savingHolding}>
              {editingHoldingId ? 'Save Changes' : 'Add Holding'}
            </PrimaryButton>
          </div>
        </form>
      </Modal>

      {/* Portfolio Edit Modal */}
      <Modal
        open={editPortfolioOpen}
        onClose={() => setEditPortfolioOpen(false)}
        title="Edit Portfolio Details"
        description="Update the name and description of this manual portfolio tracker."
      >
        <form onSubmit={handleUpdatePortfolioMeta} className="space-y-3">
          <TextInput
            label="Portfolio Name"
            required
            value={editPortfolioName}
            onChange={(e) => setEditPortfolioName(e.target.value)}
          />
          <TextInput
            label="Description"
            value={editPortfolioDesc}
            onChange={(e) => setEditPortfolioDesc(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setEditPortfolioOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit">Save Portfolio</PrimaryButton>
          </div>
        </form>
      </Modal>
    </ResponsiveContainer>
  );
}


