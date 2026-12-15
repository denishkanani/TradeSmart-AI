import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  GitCompare,
  Lock,
  Scale,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import type { NavRouteId } from '../config/navigation';
import { useAuth } from '../context/AuthContext';
import {
  addWatchlistSymbol,
  compareStocksApi,
  createSavedScreener,
  deleteSavedScreener,
  fetchSavedScreeners,
  fetchScreenerFilters,
  fetchScreenerTemplates,
  fetchWatchlists,
  runStockScreener,
  updateSavedScreener,
} from '../services/apiClient';
import type {
  ComparisonPeriodDto,
  ExchangeCode,
  FundamentalProviderStatusDto,
  SavedScreenerDto,
  SavedScreenersListResponseDto,
  ScreenerExchangeScopeDto,
  ScreenerFilterDefinitionDto,
  ScreenerFilterRuleDto,
  ScreenerLogicDto,
  ScreenerRunResponseDto,
  ScreenerSortFieldDto,
  ScreenerTemplateDto,
  StockComparisonResponseDto,
  SubscriptionTier,
  WatchlistWithItemsDto,
} from '../types/foundation';
import { formatIstTimestamp } from '../utils/marketStatus';
import { ScreenerFilterBuilder } from '../components/screener/ScreenerFilterBuilder';
import { ScreenerResultsTable } from '../components/screener/ScreenerResultsTable';
import { StockComparisonWorkspace } from '../components/screener/StockComparisonWorkspace';
import { SavedScreenersPanel } from '../components/screener/SavedScreenersPanel';
import {
  GlassCard,
  Modal,
  PrimaryButton,
  ResponsiveContainer,
  SecondaryButton,
  Select,
  TextInput,
  TierBadge,
} from '../components/ui';

export type ScreenerTabMode = 'screener' | 'compare' | 'saved';

export interface StockScreenerPageProps {
  previewTier: SubscriptionTier;
  initialTab?: ScreenerTabMode;
  initialCompareInstruments?: Array<{ exchange: ExchangeCode; symbol: string }>;
  onNavigate: (route: NavRouteId | 'login' | 'register') => void;
  onOpenStockChart: (exchange: ExchangeCode, symbol: string) => void;
}

const DEFAULT_LIMITS = {
  maxScreenerFilters: 2,
  maxSavedScreeners: 2,
  maxComparisonInstruments: 2,
  maxCandidatesPerScan: 50,
};

export function StockScreenerPage({
  previewTier,
  initialTab = 'screener',
  initialCompareInstruments,
  onNavigate,
  onOpenStockChart,
}: StockScreenerPageProps) {
  const { isAuthenticated, isDatabaseConnected, accessToken, executeWithAuth, user } = useAuth();
  const effectiveTier: SubscriptionTier = user?.tier ?? previewTier;

  const [activeTab, setActiveTab] = useState<ScreenerTabMode>(initialTab);
  const [catalog, setCatalog] = useState<ScreenerFilterDefinitionDto[]>([]);
  const [templates, setTemplates] = useState<ScreenerTemplateDto[]>([]);
  const [limits, setLimits] = useState(DEFAULT_LIMITS);
  const [fundamentalStatus, setFundamentalStatus] = useState<FundamentalProviderStatusDto | null>(null);

  // Active screener query state
  const [exchangeScope, setExchangeScope] = useState<ScreenerExchangeScopeDto>('ALL');
  const [logic, setLogic] = useState<ScreenerLogicDto>('AND');
  const [filters, setFilters] = useState<ScreenerFilterRuleDto[]>([]);
  const [activeTemplateId, setActiveTemplateId] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<ScreenerSortFieldDto>('changePercent');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);

  const [runResult, setRunResult] = useState<ScreenerRunResponseDto | null>(null);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);

  // Stock comparison state
  const [compareInstruments, setCompareInstruments] = useState<
    Array<{ exchange: ExchangeCode; symbol: string }>
  >(initialCompareInstruments ?? []);
  const [comparePeriod, setComparePeriod] = useState<ComparisonPeriodDto>('3M');
  const [comparisonResult, setComparisonResult] = useState<StockComparisonResponseDto | null>(null);
  const [comparing, setComparing] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);

  // Saved screeners state
  const [savedScreeners, setSavedScreeners] = useState<SavedScreenerDto[]>([]);
  const [savedQuota, setSavedQuota] = useState<SavedScreenersListResponseDto['quota'] | null>(null);
  const [loadingSaved, setLoadingSaved] = useState(false);

  // Save screen modal state
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [saveDescription, setSaveDescription] = useState('');
  const [savingScreen, setSavingScreen] = useState(false);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  // Quick Add to Watchlist modal state
  const [watchlistTarget, setWatchlistTarget] = useState<{
    exchange: ExchangeCode;
    symbol: string;
  } | null>(null);
  const [userWatchlists, setUserWatchlists] = useState<WatchlistWithItemsDto[]>([]);
  const [selectedWatchlistId, setSelectedWatchlistId] = useState<string>('');
  const [watchlistNote, setWatchlistNote] = useState('');
  const [addingToWatchlist, setAddingToWatchlist] = useState(false);

  const runAbortRef = useRef<AbortController | null>(null);
  const compareAbortRef = useRef<AbortController | null>(null);

  // Sync deep-link props when route hash changes
  useEffect(() => {
    if (initialTab) setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (initialCompareInstruments && initialCompareInstruments.length > 0) {
      setCompareInstruments(initialCompareInstruments);
    }
  }, [initialCompareInstruments]);

  // Load filter catalog and 10 prebuilt templates
  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      fetchScreenerFilters(accessToken, controller.signal),
      fetchScreenerTemplates(accessToken, controller.signal),
    ])
      .then(([filterRes, tplRes]) => {
        setCatalog(filterRes.filters);
        setLimits(filterRes.limits);
        setFundamentalStatus(filterRes.fundamentalProviderStatus);
        setTemplates(tplRes.templates);
      })
      .catch((err) => {
        if ((err as Error).name !== 'AbortError') {
          setBannerError(err instanceof Error ? err.message : 'Unable to load screener catalog.');
        }
      });

    return () => controller.abort();
  }, [accessToken]);

  const executeScreenerRun = useCallback(
    async (overrides?: {
      exchangeScope?: ScreenerExchangeScopeDto;
      logic?: ScreenerLogicDto;
      filters?: ScreenerFilterRuleDto[];
      templateId?: string | null;
      sortBy?: ScreenerSortFieldDto;
      sortDir?: 'asc' | 'desc';
      page?: number;
    }) => {
      runAbortRef.current?.abort();
      const controller = new AbortController();
      runAbortRef.current = controller;

      setRunning(true);
      setRunError(null);
      try {
        const res = await runStockScreener(
          {
            exchangeScope: overrides?.exchangeScope ?? exchangeScope,
            logic: overrides?.logic ?? logic,
            filters: overrides?.filters ?? filters,
            templateId:
              overrides && 'templateId' in overrides ? overrides.templateId : activeTemplateId,
            sortBy: overrides?.sortBy ?? sortBy,
            sortDir: overrides?.sortDir ?? sortDir,
            page: overrides?.page ?? page,
            limit: 20,
          },
          accessToken,
          controller.signal,
        );
        setRunResult(res);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setRunError(err instanceof Error ? err.message : 'Unable to execute stock screen.');
        }
      } finally {
        if (runAbortRef.current === controller) {
          setRunning(false);
        }
      }
    },
    [accessToken, activeTemplateId, exchangeScope, filters, logic, page, sortBy, sortDir],
  );

  // Initial screener fetch on mount
  useEffect(() => {
    void executeScreenerRun({ page: 1 });
    return () => {
      runAbortRef.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const executeComparison = useCallback(
    async (
      targetInstruments: Array<{ exchange: ExchangeCode; symbol: string }> = compareInstruments,
      targetPeriod: ComparisonPeriodDto = comparePeriod,
    ) => {
      if (targetInstruments.length < 2) return;
      compareAbortRef.current?.abort();
      const controller = new AbortController();
      compareAbortRef.current = controller;

      setComparing(true);
      setCompareError(null);
      try {
        const res = await compareStocksApi(
          { instruments: targetInstruments, period: targetPeriod },
          accessToken,
          controller.signal,
        );
        setComparisonResult(res);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setCompareError(err instanceof Error ? err.message : 'Unable to compare instruments.');
        }
      } finally {
        if (compareAbortRef.current === controller) {
          setComparing(false);
        }
      }
    },
    [accessToken, compareInstruments, comparePeriod],
  );

  // Auto-run comparison if deep-linked with >= 2 instruments
  useEffect(() => {
    if (activeTab === 'compare' && compareInstruments.length >= 2 && !comparisonResult && !comparing) {
      void executeComparison(compareInstruments, comparePeriod);
    }
  }, [activeTab, compareInstruments, comparePeriod, comparisonResult, comparing, executeComparison]);

  // Load saved screeners when authenticated
  const loadSavedScreeners = useCallback(async () => {
    if (!isAuthenticated) {
      setSavedScreeners([]);
      setSavedQuota(null);
      return;
    }
    setLoadingSaved(true);
    try {
      const res = await executeWithAuth((token) => fetchSavedScreeners(token));
      setSavedScreeners(res.savedScreeners);
      setSavedQuota(res.quota);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to load saved screeners.');
    } finally {
      setLoadingSaved(false);
    }
  }, [executeWithAuth, isAuthenticated]);

  useEffect(() => {
    void loadSavedScreeners();
  }, [loadSavedScreeners]);

  const handleSelectTemplate = (tpl: ScreenerTemplateDto) => {
    setBannerError(null);
    setBannerNotice(null);
    setActiveTemplateId(tpl.id);
    setExchangeScope(tpl.exchangeScope);
    setLogic(tpl.logic);
    setFilters(tpl.filters.map((f) => ({ ...f })));
    setSortBy(tpl.defaultSortBy);
    setSortDir(tpl.defaultSortDir);
    setPage(1);
    setActiveTab('screener');
    void executeScreenerRun({
      exchangeScope: tpl.exchangeScope,
      logic: tpl.logic,
      filters: tpl.filters,
      templateId: tpl.id,
      sortBy: tpl.defaultSortBy,
      sortDir: tpl.defaultSortDir,
      page: 1,
    });
  };

  const handleSortChange = (field: ScreenerSortFieldDto) => {
    const nextDir: 'asc' | 'desc' = sortBy === field && sortDir === 'desc' ? 'asc' : 'desc';
    setSortBy(field);
    setSortDir(nextDir);
    setPage(1);
    void executeScreenerRun({ sortBy: field, sortDir: nextDir, page: 1 });
  };

  const handlePageChange = (nextPage: number) => {
    setPage(nextPage);
    void executeScreenerRun({ page: nextPage });
  };

  const handleClearFilters = () => {
    setActiveTemplateId(null);
    setFilters([]);
    setPage(1);
    void executeScreenerRun({ filters: [], templateId: null, page: 1 });
  };

  const handleResetDefault = () => {
    setExchangeScope('ALL');
    setLogic('AND');
    setFilters([]);
    setActiveTemplateId(null);
    setSortBy('changePercent');
    setSortDir('desc');
    setPage(1);
    void executeScreenerRun({
      exchangeScope: 'ALL',
      logic: 'AND',
      filters: [],
      templateId: null,
      sortBy: 'changePercent',
      sortDir: 'desc',
      page: 1,
    });
  };

  const handleToggleCompareStock = (exchange: ExchangeCode, symbol: string) => {
    setCompareInstruments((prev) => {
      const exists = prev.some((i) => i.exchange === exchange && i.symbol === symbol);
      if (exists) {
        return prev.filter((i) => !(i.exchange === exchange && i.symbol === symbol));
      }
      if (prev.length >= limits.maxComparisonInstruments) return prev;
      return [...prev, { exchange, symbol }];
    });
  };

  const handleOpenCompareSelected = () => {
    setActiveTab('compare');
    if (compareInstruments.length >= 2) {
      void executeComparison(compareInstruments, comparePeriod);
    }
  };

  const handleSaveScreenSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBannerError(null);
    setBannerNotice(null);
    if (!isAuthenticated) {
      setBannerError('Please sign in to save custom screens.');
      return;
    }
    if (saveName.trim().length < 2) {
      setBannerError('Screen name must be at least 2 characters.');
      return;
    }
    setSavingScreen(true);
    try {
      const res = await executeWithAuth((token) =>
        createSavedScreener(token, {
          name: saveName.trim(),
          description: saveDescription.trim(),
          exchangeScope,
          logic,
          filters,
        }),
      );
      setSavedScreeners((prev) => [res.savedScreener, ...prev]);
      setSaveName('');
      setSaveDescription('');
      setSaveModalOpen(false);
      setBannerNotice(`Saved screen "${res.savedScreener.name}" to your account.`);
      void loadSavedScreeners();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to save screen.');
    } finally {
      setSavingScreen(false);
    }
  };

  const handleRunSavedScreen = (screen: SavedScreenerDto) => {
    setActiveTemplateId(null);
    setExchangeScope(screen.exchangeScope);
    setLogic(screen.logic);
    setFilters(screen.filters.map((f) => ({ ...f })));
    setPage(1);
    setActiveTab('screener');
    void executeScreenerRun({
      exchangeScope: screen.exchangeScope,
      logic: screen.logic,
      filters: screen.filters,
      templateId: null,
      page: 1,
    });
  };

  const handleUpdateSavedScreen = async (
    id: string,
    patch: { name: string; description: string },
  ) => {
    setBannerError(null);
    try {
      const res = await executeWithAuth((token) => updateSavedScreener(token, id, patch));
      setSavedScreeners((prev) =>
        prev.map((item) => (item.id === res.savedScreener.id ? res.savedScreener : item)),
      );
      setBannerNotice(`Updated saved screen "${res.savedScreener.name}".`);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to update saved screen.');
    }
  };

  const handleDeleteSavedScreen = async (id: string) => {
    setBannerError(null);
    try {
      await executeWithAuth((token) => deleteSavedScreener(token, id));
      setSavedScreeners((prev) => prev.filter((item) => item.id !== id));
      setBannerNotice('Deleted saved screen.');
      void loadSavedScreeners();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to delete saved screen.');
    }
  };

  const handleOpenWatchlistModal = async (exchange: ExchangeCode, symbol: string) => {
    setBannerError(null);
    setBannerNotice(null);
    if (!isAuthenticated) {
      setBannerError('Sign in to add stocks from the screener to your persisted watchlists.');
      return;
    }
    setWatchlistTarget({ exchange, symbol });
    setWatchlistNote('');
    try {
      const res = await executeWithAuth((token) => fetchWatchlists(token));
      setUserWatchlists(res.watchlists);
      setSelectedWatchlistId(res.watchlists[0]?.id ?? '');
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to load watchlists.');
    }
  };

  const handleConfirmAddToWatchlist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!watchlistTarget || !selectedWatchlistId) return;
    setAddingToWatchlist(true);
    setBannerError(null);
    try {
      const res = await executeWithAuth((token) =>
        addWatchlistSymbol(token, selectedWatchlistId, {
          exchange: watchlistTarget.exchange,
          symbol: watchlistTarget.symbol,
          notes: watchlistNote.trim() || undefined,
        }),
      );
      setWatchlistTarget(null);
      setBannerNotice(
        `Added ${watchlistTarget.exchange}:${watchlistTarget.symbol} to watchlist. ${res.validation.notice}`,
      );
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to add symbol to watchlist.');
    } finally {
      setAddingToWatchlist(false);
    }
  };

  return (
    <ResponsiveContainer className="space-y-6">
      {/* Page Header & Tab Navigation */}
      <GlassCard padding="md" className="space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold text-white">NSE &amp; BSE Stock Screener</h1>
              <TierBadge tier={effectiveTier} />
            </div>
            <p className="mt-0.5 text-xs text-[var(--ts-text-secondary)]">
              Filter and compare Indian equities using verified market quotes, calculated technical signals, and connected fundamental feeds. Non-custodial research only.
            </p>
          </div>

          <div
            className="inline-flex shrink-0 flex-wrap rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-1 text-xs"
            role="tablist"
            aria-label="Stock Screener Workspace Sections"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'screener'}
              onClick={() => setActiveTab('screener')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 font-medium transition-colors ${
                activeTab === 'screener'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'text-[var(--ts-text-muted)] hover:text-white'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              Screener
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'compare'}
              onClick={() => setActiveTab('compare')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 font-medium transition-colors ${
                activeTab === 'compare'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'text-[var(--ts-text-muted)] hover:text-white'
              }`}
            >
              <GitCompare className="h-3.5 w-3.5" aria-hidden="true" />
              Compare ({compareInstruments.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'saved'}
              onClick={() => setActiveTab('saved')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 font-medium transition-colors ${
                activeTab === 'saved'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'text-[var(--ts-text-muted)] hover:text-white'
              }`}
            >
              <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
              Saved Screens ({savedScreeners.length})
            </button>
          </div>
        </div>

        {/* Feed Provenance Status Strip */}
        {runResult && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] px-3.5 py-2 text-xs text-[var(--ts-text-secondary)]">
            <div className="flex flex-wrap items-center gap-2">
              <span>
                Market Feed:{' '}
                <strong className="text-white">
                  {runResult.feedStatus.providerName ?? 'Unconfigured'}
                </strong>{' '}
                ({runResult.feedStatus.feedMode})
              </span>
              <span className="text-[var(--ts-text-muted)]">·</span>
              <span>
                Fundamentals:{' '}
                <strong className={fundamentalStatus?.configured ? 'text-emerald-300' : 'text-amber-300'}>
                  {fundamentalStatus?.configured
                    ? fundamentalStatus.providerName
                    : 'Not Connected'}
                </strong>
              </span>
            </div>
            {runResult.feedStatus.lastUpdatedAt && (
              <span className="ts-tabular text-[var(--ts-text-muted)]">
                Latest Verified Update: {formatIstTimestamp(runResult.feedStatus.lastUpdatedAt)}
              </span>
            )}
          </div>
        )}
      </GlassCard>

      {bannerError && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
          {bannerError}
        </div>
      )}
      {bannerNotice && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-200">
          {bannerNotice}
        </div>
      )}

      {activeTab === 'screener' && (
        <div className="space-y-6">
          {/* 10 Prebuilt Stock Screens */}
          <GlassCard padding="md" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-sky-400" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-white">Prebuilt Stock Screens</h2>
              </div>
              <span className="text-[11px] text-[var(--ts-text-muted)]">
                Descriptive screening criteria only — NOT investment recommendations.
              </span>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
              {templates.map((tpl) => {
                const isActive = activeTemplateId === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => handleSelectTemplate(tpl)}
                    className={`flex flex-col justify-between rounded-lg border p-3 text-left transition-colors ${
                      isActive
                        ? 'border-emerald-500/60 bg-emerald-500/10'
                        : 'border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] hover:border-slate-500/60'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-xs font-semibold text-white">{tpl.name}</span>
                        {!tpl.availableForTier && (
                          <span
                            title="Paid Intelligence tier required"
                            className="inline-flex items-center gap-0.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-300"
                          >
                            <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                            Paid
                          </span>
                        )}
                      </div>
                      <p className="line-clamp-2 text-[11px] text-[var(--ts-text-muted)]">
                        {tpl.description}
                      </p>
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-1 text-[10px]">
                      <span className="uppercase tracking-wider text-sky-300/90">
                        {tpl.category}
                      </span>
                      {!tpl.providerSupported && (
                        <span className="text-amber-300">Feed Not Connected</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </GlassCard>

          {/* Safe Filter Builder */}
          <ScreenerFilterBuilder
            exchangeScope={exchangeScope}
            onExchangeScopeChange={(scope) => {
              setExchangeScope(scope);
              setPage(1);
            }}
            logic={logic}
            onLogicChange={setLogic}
            filters={filters}
            onFiltersChange={(next) => {
              setActiveTemplateId(null);
              setFilters(next);
            }}
            catalog={catalog}
            fundamentalStatus={fundamentalStatus}
            maxFiltersAllowed={limits.maxScreenerFilters}
            effectiveTier={effectiveTier}
            running={running}
            onApply={() => {
              setPage(1);
              void executeScreenerRun({ page: 1 });
            }}
            onClearAll={handleClearFilters}
            onResetDefault={handleResetDefault}
            onOpenSaveModal={() => {
              setBannerError(null);
              if (!isAuthenticated) {
                setBannerError('Sign in to save custom screens to your account.');
                return;
              }
              setSaveModalOpen(true);
            }}
          />

          {/* Screener Results Table */}
          <ScreenerResultsTable
            result={runResult}
            loading={running}
            error={runError}
            sortBy={sortBy}
            sortDir={sortDir}
            onSortChange={handleSortChange}
            page={page}
            onPageChange={handlePageChange}
            selectedForCompare={compareInstruments}
            maxCompareLimit={limits.maxComparisonInstruments}
            onToggleCompareStock={handleToggleCompareStock}
            onOpenCompareSelected={handleOpenCompareSelected}
            onOpenStockChart={onOpenStockChart}
            onAddToWatchlist={(exchange, symbol) => void handleOpenWatchlistModal(exchange, symbol)}
            onRetry={() => void executeScreenerRun()}
          />
        </div>
      )}

      {activeTab === 'compare' && (
        <StockComparisonWorkspace
          instruments={compareInstruments}
          onChangeInstruments={(next) => {
            setCompareInstruments(next);
            if (next.length < 2) {
              setComparisonResult(null);
            }
          }}
          period={comparePeriod}
          onChangePeriod={(nextPeriod) => {
            setComparePeriod(nextPeriod);
            if (compareInstruments.length >= 2) {
              void executeComparison(compareInstruments, nextPeriod);
            }
          }}
          maxInstruments={limits.maxComparisonInstruments}
          effectiveTier={effectiveTier}
          comparison={comparisonResult}
          loading={comparing}
          error={compareError}
          onRunComparison={() => void executeComparison(compareInstruments, comparePeriod)}
          onOpenStockChart={onOpenStockChart}
        />
      )}

      {activeTab === 'saved' && (
        <SavedScreenersPanel
          isAuthenticated={isAuthenticated}
          isDatabaseConnected={isDatabaseConnected}
          loading={loadingSaved}
          savedScreeners={savedScreeners}
          quota={savedQuota}
          onRunSaved={handleRunSavedScreen}
          onUpdateSaved={handleUpdateSavedScreen}
          onDeleteSaved={handleDeleteSavedScreen}
          onNavigate={onNavigate}
        />
      )}

      {/* Always-Free Risk & Non-Advisory Disclosure */}
      <GlassCard padding="sm" className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2 text-xs text-[var(--ts-text-muted)]">
          <Scale className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
          <span>
            Screener filters, prebuilt templates, and stock comparisons are purely descriptive analytical tools over verified market data — never investment recommendations, guaranteed returns, or trade execution.
          </span>
        </div>
        <SecondaryButton
          size="sm"
          onClick={() => onNavigate('legal-trust')}
          className="shrink-0"
        >
          Risk Disclosure
        </SecondaryButton>
      </GlassCard>

      {/* Save Screen Modal */}
      <Modal
        open={saveModalOpen}
        onClose={() => setSaveModalOpen(false)}
        title="Save Custom Stock Screen"
        description={`Persists ${filters.length} filter(s) (${exchangeScope} · ${logic}) to your account.`}
      >
        <form onSubmit={handleSaveScreenSubmit} className="space-y-3 text-xs">
          <TextInput
            label="Screen Name"
            placeholder="e.g., NSE RSI Oversold Watch"
            required
            value={saveName}
            onChange={(e) => setSaveName(e.target.value)}
          />
          <TextInput
            label="Description (optional)"
            placeholder="Notes about this screening criteria"
            value={saveDescription}
            onChange={(e) => setSaveDescription(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" size="sm" onClick={() => setSaveModalOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit" size="sm" loading={savingScreen}>
              Save Screen
            </PrimaryButton>
          </div>
        </form>
      </Modal>

      {/* Quick Add to Watchlist Modal */}
      <Modal
        open={watchlistTarget !== null}
        onClose={() => setWatchlistTarget(null)}
        title={
          watchlistTarget
            ? `Add ${watchlistTarget.exchange}:${watchlistTarget.symbol} to Watchlist`
            : 'Add to Watchlist'
        }
      >
        {userWatchlists.length === 0 ? (
          <div className="space-y-3 text-xs text-[var(--ts-text-secondary)]">
            <p>You do not have any watchlists yet. Create a watchlist first to track symbols.</p>
            <div className="flex justify-end gap-2">
              <SecondaryButton size="sm" onClick={() => setWatchlistTarget(null)}>
                Close
              </SecondaryButton>
              <PrimaryButton
                size="sm"
                onClick={() => {
                  setWatchlistTarget(null);
                  onNavigate('watchlist');
                }}
              >
                Open Watchlists
              </PrimaryButton>
            </div>
          </div>
        ) : (
          <form onSubmit={handleConfirmAddToWatchlist} className="space-y-3 text-xs">
            <Select
              label="Target Watchlist"
              value={selectedWatchlistId}
              onChange={(v) => setSelectedWatchlistId(v)}
              options={userWatchlists.map((wl) => ({
                value: wl.id,
                label: `${wl.name} (${wl.items.length} symbols)`,
              }))}
            />
            <TextInput
              label="Research Note (optional)"
              placeholder="e.g., Near 52-week high breakout zone"
              value={watchlistNote}
              onChange={(e) => setWatchlistNote(e.target.value)}
            />
            <div className="flex justify-end gap-2 pt-2">
              <SecondaryButton type="button" size="sm" onClick={() => setWatchlistTarget(null)}>
                Cancel
              </SecondaryButton>
              <PrimaryButton type="submit" size="sm" loading={addingToWatchlist}>
                Add Symbol
              </PrimaryButton>
            </div>
          </form>
        )}
      </Modal>
    </ResponsiveContainer>
  );
}
