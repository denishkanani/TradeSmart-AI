/**
 * @fileoverview Phase 9 — Advanced Risk Analysis & Investment Intelligence Workspace (#/risk-analysis).
 * Integrates deterministic stock risk, manual portfolio exposure & concentration, historical drawdown
 * & rolling volatility, correlation matrix, hypothetical scenario stress testing, optional Phase 8
 * evidence-grounded AI explanations, and persisted report history.
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Briefcase,
  Clock,
  FlaskConical,
  Grid3X3,
  History,
  Info,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import type { NavRouteId } from '../config/navigation';
import { useAuth } from '../context/AuthContext';
import {
  ApiHttpError,
  deleteRiskHistoryApi,
  fetchPortfolios,
  fetchRiskEngineStatus,
  fetchRiskHistoryApi,
  fetchRiskHistoryDetailApi,
  runCorrelationAnalysisApi,
  runPortfolioRiskAnalysisApi,
  runScenarioStressApi,
  runStockRiskAnalysisApi,
} from '../services/apiClient';
import type {
  ExchangeCode,
  PortfolioRiskAnalysisReportDto,
  PortfolioTrackerWithSummaryDto,
  RiskEngineStatusDto,
  RiskHistoryListItemDto,
  RiskLookbackPeriodDto,
  ScenarioShockInputDto,
  ScenarioStressReportDto,
  ScenarioTypeDto,
  StandaloneCorrelationReportDto,
  StockRiskAnalysisReportDto,
  SubscriptionTier,
} from '../types/foundation';
import { CorrelationMatrixView } from '../components/risk/CorrelationMatrixView';
import {
  DrawdownChartPanel,
  RollingVolatilityChartPanel,
} from '../components/risk/RiskChartPanels';
import {
  AiRiskExplanationPanel,
  ConcentrationTierBadge,
  VolatilityClassificationCard,
} from '../components/risk/RiskClassificationBadge';
import { ScenarioStressBuilder } from '../components/risk/ScenarioStressBuilder';

type RiskTabId = 'overview' | 'stock' | 'portfolio' | 'correlation' | 'scenario' | 'history';

interface RiskAnalysisPageProps {
  previewTier: SubscriptionTier;
  onNavigate: (route: NavRouteId) => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
  onOpenStockChart: (exchange: ExchangeCode, symbol: string) => void;
}

const QUICK_STOCKS: Array<{ exchange: ExchangeCode; symbol: string }> = [
  { exchange: 'NSE', symbol: 'RELIANCE' },
  { exchange: 'NSE', symbol: 'TCS' },
  { exchange: 'NSE', symbol: 'HDFCBANK' },
  { exchange: 'NSE', symbol: 'INFY' },
  { exchange: 'NSE', symbol: 'ICICIBANK' },
];

export const RiskAnalysisPage: React.FC<RiskAnalysisPageProps> = ({
  previewTier,
  onNavigate,
  onOpenAuth,
  onOpenStockChart,
}) => {
  const { user, accessToken } = useAuth();
  const [activeTab, setActiveTab] = useState<RiskTabId>('overview');
  const [status, setStatus] = useState<RiskEngineStatusDto | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [showLimitationsDrawer, setShowLimitationsDrawer] = useState(false);

  // Stock risk state
  const [stockExchange, setStockExchange] = useState<ExchangeCode>('NSE');
  const [stockSymbol, setStockSymbol] = useState('RELIANCE');
  const [stockPeriod, setStockPeriod] = useState<RiskLookbackPeriodDto>('3M');
  const [stockIncludeAi, setStockIncludeAi] = useState(false);
  const [stockSaveHistory, setStockSaveHistory] = useState(false);
  const [stockLoading, setStockLoading] = useState(false);
  const [stockError, setStockError] = useState<string | null>(null);
  const [stockReport, setStockReport] = useState<StockRiskAnalysisReportDto | null>(null);

  // Portfolio state
  const [portfolios, setPortfolios] = useState<PortfolioTrackerWithSummaryDto[]>([]);
  const [selectedPortfolioId, setSelectedPortfolioId] = useState('');
  const [portfolioPeriod, setPortfolioPeriod] = useState<RiskLookbackPeriodDto>('3M');
  const [portfolioIncludeAi, setPortfolioIncludeAi] = useState(false);
  const [portfolioSaveHistory, setPortfolioSaveHistory] = useState(true);
  const [portfolioLoading, setPortfolioLoading] = useState(false);
  const [portfolioError, setPortfolioError] = useState<string | null>(null);
  const [portfolioReport, setPortfolioReport] = useState<PortfolioRiskAnalysisReportDto | null>(null);

  // Correlation state
  const [corrInstruments, setCorrInstruments] = useState<
    Array<{ exchange: ExchangeCode; symbol: string }>
  >([
    { exchange: 'NSE', symbol: 'RELIANCE' },
    { exchange: 'NSE', symbol: 'TCS' },
    { exchange: 'NSE', symbol: 'HDFCBANK' },
    { exchange: 'NSE', symbol: 'INFY' },
  ]);
  const [newCorrExchange, setNewCorrExchange] = useState<ExchangeCode>('NSE');
  const [newCorrSymbol, setNewCorrSymbol] = useState('');
  const [corrPeriod, setCorrPeriod] = useState<RiskLookbackPeriodDto>('3M');
  const [corrIncludeAi, setCorrIncludeAi] = useState(false);
  const [corrLoading, setCorrLoading] = useState(false);
  const [corrError, setCorrError] = useState<string | null>(null);
  const [corrReport, setCorrReport] = useState<StandaloneCorrelationReportDto | null>(null);

  // Scenario state
  const [scenarioLoading, setScenarioLoading] = useState(false);
  const [scenarioError, setScenarioError] = useState<string | null>(null);
  const [scenarioReport, setScenarioReport] = useState<ScenarioStressReportDto | null>(null);

  // History state
  const [historyItems, setHistoryItems] = useState<RiskHistoryListItemDto[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const effectiveTier = status?.tier ?? (user ? user.tier : previewTier);

  const loadStatus = useCallback(async () => {
    try {
      setStatusError(null);
      const res = await fetchRiskEngineStatus(accessToken);
      setStatus(res);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Unable to load risk engine status.');
    }
  }, [accessToken]);

  const loadPortfolios = useCallback(async () => {
    if (!accessToken) {
      setPortfolios([]);
      setSelectedPortfolioId('');
      return;
    }
    try {
      const res = await fetchPortfolios(accessToken);
      setPortfolios(res.portfolios);
      setSelectedPortfolioId((prev) => prev || res.portfolios[0]?.id || '');
    } catch {
      // Handled smoothly in portfolio/scenario panels
    }
  }, [accessToken]);

  const loadHistory = useCallback(async () => {
    if (!accessToken) {
      setHistoryItems([]);
      return;
    }
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const res = await fetchRiskHistoryApi(accessToken, 50);
      setHistoryItems(res.items);
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : 'Unable to fetch risk report history.');
    } finally {
      setHistoryLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    void loadPortfolios();
    void loadHistory();
  }, [loadPortfolios, loadHistory]);

  const handleRunStockRisk = async (
    override?: { exchange: ExchangeCode; symbol: string },
  ) => {
    const ex = override?.exchange ?? stockExchange;
    const sym = (override?.symbol ?? stockSymbol).trim().toUpperCase();
    if (!sym) return;
    if (override) {
      setStockExchange(ex);
      setStockSymbol(sym);
    }
    setStockLoading(true);
    setStockError(null);
    try {
      const report = await runStockRiskAnalysisApi(
        {
          exchange: ex,
          symbol: sym,
          lookbackPeriod: stockPeriod,
          includeAiExplanation: stockIncludeAi,
          saveToHistory: Boolean(accessToken && stockSaveHistory),
        },
        accessToken,
      );
      setStockReport(report);
      if (report.historyId) void loadHistory();
    } catch (err) {
      setStockError(
        err instanceof ApiHttpError
          ? err.message
          : 'Failed to calculate stock risk metrics.',
      );
    } finally {
      setStockLoading(false);
    }
  };

  const handleRunPortfolioRisk = async () => {
    if (!accessToken || !selectedPortfolioId) return;
    setPortfolioLoading(true);
    setPortfolioError(null);
    try {
      const report = await runPortfolioRiskAnalysisApi(accessToken, {
        portfolioId: selectedPortfolioId,
        lookbackPeriod: portfolioPeriod,
        includeAiExplanation: portfolioIncludeAi,
        saveToHistory: portfolioSaveHistory,
      });
      setPortfolioReport(report);
      if (report.historyId) void loadHistory();
    } catch (err) {
      setPortfolioError(
        err instanceof ApiHttpError ? err.message : 'Failed to analyze portfolio risk.',
      );
    } finally {
      setPortfolioLoading(false);
    }
  };

  const handleAddCorrInstrument = () => {
    const sym = newCorrSymbol.trim().toUpperCase();
    if (!sym) return;
    if (corrInstruments.some((i) => i.exchange === newCorrExchange && i.symbol === sym)) {
      setNewCorrSymbol('');
      return;
    }
    setCorrInstruments([...corrInstruments, { exchange: newCorrExchange, symbol: sym }]);
    setNewCorrSymbol('');
  };

  const handleRunCorrelation = async () => {
    if (corrInstruments.length < 2) return;
    setCorrLoading(true);
    setCorrError(null);
    try {
      const report = await runCorrelationAnalysisApi(
        {
          instruments: corrInstruments,
          lookbackPeriod: corrPeriod,
          includeAiExplanation: corrIncludeAi,
          saveToHistory: Boolean(accessToken),
        },
        accessToken,
      );
      setCorrReport(report);
      if (report.historyId) void loadHistory();
    } catch (err) {
      setCorrError(
        err instanceof ApiHttpError
          ? err.message
          : 'Failed to compute correlation matrix.',
      );
    } finally {
      setCorrLoading(false);
    }
  };

  const handleRunScenario = async (params: {
    portfolioId: string;
    scenarioType: ScenarioTypeDto;
    scenarioName?: string;
    shocks: ScenarioShockInputDto[];
    volatilityMultiplier?: number;
    includeAiExplanation: boolean;
    saveToHistory: boolean;
  }) => {
    if (!accessToken) return;
    setScenarioLoading(true);
    setScenarioError(null);
    try {
      const report = await runScenarioStressApi(accessToken, params);
      setScenarioReport(report);
      if (report.historyId) void loadHistory();
    } catch (err) {
      setScenarioError(
        err instanceof ApiHttpError ? err.message : 'Failed to execute scenario stress test.',
      );
    } finally {
      setScenarioLoading(false);
    }
  };

  const handleOpenHistoryItem = async (id: string) => {
    if (!accessToken) return;
    try {
      const detail = await fetchRiskHistoryDetailApi(accessToken, id);
      if (detail.reportType === 'STOCK_RISK') {
        setStockReport(detail.fullReport as StockRiskAnalysisReportDto);
        setActiveTab('stock');
      } else if (detail.reportType === 'PORTFOLIO_RISK') {
        setPortfolioReport(detail.fullReport as PortfolioRiskAnalysisReportDto);
        setActiveTab('portfolio');
      } else if (detail.reportType === 'CORRELATION_ANALYSIS') {
        setCorrReport(detail.fullReport as StandaloneCorrelationReportDto);
        setActiveTab('correlation');
      } else if (detail.reportType === 'SCENARIO_STRESS') {
        setScenarioReport(detail.fullReport as ScenarioStressReportDto);
        setActiveTab('scenario');
      }
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : 'Unable to open saved risk report.');
    }
  };

  const handleDeleteHistoryItem = async (id: string) => {
    if (!accessToken) return;
    try {
      await deleteRiskHistoryApi(accessToken, id);
      setHistoryItems((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : 'Unable to delete history item.');
    }
  };

  const tabs: Array<{ id: RiskTabId; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Risk Overview', icon: <ShieldAlert className="h-4 w-4" aria-hidden="true" /> },
    { id: 'stock', label: 'Stock Risk', icon: <Activity className="h-4 w-4" aria-hidden="true" /> },
    { id: 'portfolio', label: 'Portfolio Risk', icon: <Briefcase className="h-4 w-4" aria-hidden="true" /> },
    { id: 'correlation', label: 'Correlation Matrix', icon: <Grid3X3 className="h-4 w-4" aria-hidden="true" /> },
    { id: 'scenario', label: 'Scenario Stress', icon: <FlaskConical className="h-4 w-4" aria-hidden="true" /> },
    { id: 'history', label: `History (${historyItems.length})`, icon: <History className="h-4 w-4" aria-hidden="true" /> },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6 lg:px-8 min-w-0">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Advanced Risk Analysis &amp; Investment Intelligence
            </h1>
            <span className="rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
              {effectiveTier} Tier
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Deterministic NSE/BSE volatility, drawdown, portfolio concentration, return correlation, and bounded hypothetical stress analysis.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowLimitationsDrawer((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Info className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Methodology &amp; Limitations</span>
          </button>
          <button
            type="button"
            onClick={() => void loadStatus()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Refresh Status</span>
          </button>
        </div>
      </div>

      {/* Mandatory Always-Free Financial Risk Disclosure */}
      <div
        className="rounded-xl border border-slate-300 bg-slate-50 px-4 py-3 text-xs text-slate-700"
        role="note"
      >
        <strong className="text-slate-900">Non-Custodial &amp; Educational Risk Disclosure:</strong>{' '}
        {status?.disclaimer ||
          'Risk metrics, historical drawdown estimates, correlations, and hypothetical stress scenarios are provided strictly for educational and informational analysis. They do not predict future returns or recommend buying or selling securities.'}
      </div>

      {/* Collapsible Data Coverage & Methodology Drawer */}
      {showLimitationsDrawer && (
        <div className="rounded-xl border border-indigo-200 bg-white p-4 shadow-sm space-y-2 text-xs text-slate-700">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Risk Calculation Formulas, Data Coverage &amp; Limitations
            </h2>
            <button
              type="button"
              onClick={() => setShowLimitationsDrawer(false)}
              aria-label="Close methodology panel"
              className="rounded p-1 text-slate-500 hover:bg-slate-100"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <ul className="list-disc space-y-1 pl-4">
            <li>
              <strong>Annualized Historical Volatility:</strong> Sample standard deviation of simple close-to-close daily returns multiplied by √252 trading days.
            </li>
            <li>
              <strong>Downside Volatility:</strong> Annualized semi-deviation computed strictly on negative daily return observations below 0%.
            </li>
            <li>
              <strong>Maximum Drawdown:</strong> Largest historical peak-to-trough percentage decline across chronologically aligned verified closing prices.
            </li>
            <li>
              <strong>Concentration (HHI):</strong> Sum of squared percentage holding weights (0 to 10,000 scale). Effective holdings = 10,000 / HHI.
            </li>
            <li>
              <strong>Liquidity Scope:</strong> Derived from verified traded share volumes only. Bid/ask spreads and exchange order-book depth are not supplied.
            </li>
            <li>
              <strong>Missing Data Integrity:</strong> Unavailable prices, candles, or volumes are always kept as <code>null</code> / <code>Insufficient Data</code> and never coerced to zero.
            </li>
          </ul>
        </div>
      )}

      {/* Single-Row Scrollable Tab Navigation */}
      <div
        role="tablist"
        aria-label="Risk analysis sections"
        className="flex flex-nowrap items-center gap-1.5 overflow-x-auto border-b border-slate-200 pb-2"
      >
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                active
                  ? 'bg-slate-900 text-white'
                  : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="space-y-4">
          {statusError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              {statusError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold text-slate-500">Deterministic Risk Engine</div>
              <div className="mt-1 text-lg font-bold text-slate-900">Operational</div>
              <p className="mt-1 text-xs text-slate-600">
                All volatility, drawdown, concentration, correlation, and stress math runs deterministically on verified server data — independent of AI availability.
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold text-slate-500">Market Data Feed</div>
              <div className="mt-1 font-mono text-sm font-bold text-slate-900">
                {status?.marketDataProvider.providerId ?? 'Loading...'}
              </div>
              <p className="mt-1 text-xs text-slate-600">
                Mode: <strong>{status?.marketDataProvider.feedMode ?? '—'}</strong> · Freshness:{' '}
                <strong>{status?.marketDataProvider.freshness ?? '—'}</strong>
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold text-slate-500">AI Educational Risk Explainer</div>
              <div className="mt-1 text-sm font-bold text-slate-900">
                {status?.aiExplainer.configured
                  ? `Connected (${status.aiExplainer.modelId})`
                  : 'Unconfigured (Optional)'}
              </div>
              <p className="mt-1 text-xs text-slate-600">
                {status?.aiExplainer.configured
                  ? 'Explains validated risk metrics only; cannot invent or alter calculated numbers.'
                  : 'Deterministic risk tools remain 100% functional without an AI provider key.'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <h2 className="text-sm font-semibold text-slate-900">
                Transparent Historical Volatility Thresholds
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                Risk tiers are never opaque black-box scores. Every classification displays its exact observed annualized volatility against these configurable thresholds:
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-2.5">
                  <div className="font-semibold text-emerald-900">Low Historical Volatility</div>
                  <div className="mt-0.5 font-mono text-emerald-800">
                    &lt; {status?.thresholds.lowMaxPct ?? 15}% annualized
                  </div>
                </div>
                <div className="rounded-lg border border-sky-200 bg-sky-50 p-2.5">
                  <div className="font-semibold text-sky-900">Moderate Historical Volatility</div>
                  <div className="mt-0.5 font-mono text-sky-800">
                    {status?.thresholds.lowMaxPct ?? 15}% – {status?.thresholds.moderateMaxPct ?? 30}%
                  </div>
                </div>
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-2.5">
                  <div className="font-semibold text-amber-900">High Historical Volatility</div>
                  <div className="mt-0.5 font-mono text-amber-900">
                    {status?.thresholds.moderateMaxPct ?? 30}% – {status?.thresholds.highMaxPct ?? 50}%
                  </div>
                </div>
                <div className="rounded-lg border border-rose-300 bg-rose-50 p-2.5">
                  <div className="font-semibold text-rose-900">Very High Historical Volatility</div>
                  <div className="mt-0.5 font-mono text-rose-900">
                    ≥ {status?.thresholds.highMaxPct ?? 50}% annualized
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <h2 className="text-sm font-semibold text-slate-900">
                Your Active Risk Entitlements ({effectiveTier} Tier)
              </h2>
              <ul className="mt-2.5 space-y-1.5 text-xs text-slate-700">
                <li>
                  • Detailed Risk Diagnostics (downside vol, rolling curves, return distribution, gaps):{' '}
                  <strong>{status?.entitlements.detailedRiskAnalysis ? 'Included' : 'Paid Tier'}</strong>
                </li>
                <li>
                  • Multi-Stock &amp; Portfolio Correlation Matrix:{' '}
                  <strong>{status?.entitlements.correlationMatrixAccess ? 'Included' : 'Paid Tier'}</strong>
                </li>
                <li>
                  • Maximum Risk Lookback Window:{' '}
                  <strong className="font-mono">{status?.entitlements.maxRiskLookbackDays ?? 90} days</strong>
                </li>
                <li>
                  • Scenario Shocks per Stress Test:{' '}
                  <strong className="font-mono">{status?.entitlements.maxScenarioShocks ?? 3} shocks</strong>{' '}
                  (bounded {status?.bounds.scenarioMinPct ?? -60}% to +{status?.bounds.scenarioMaxPct ?? 60}%)
                </li>
                <li>
                  • Saved Risk History Quota:{' '}
                  <strong className="font-mono">{status?.entitlements.maxRiskHistory ?? 10} reports</strong>
                </li>
              </ul>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('stock')}
                  className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  Analyze a Stock
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('portfolio')}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Analyze Tracked Portfolio
                </button>
                {!status?.entitlements.detailedRiskAnalysis && (
                  <button
                    type="button"
                    onClick={() => onNavigate('plans-pricing')}
                    className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                  >
                    Compare Free vs Paid
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: INDIVIDUAL STOCK RISK */}
      {activeTab === 'stock' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-slate-600">Quick Symbols:</span>
              {QUICK_STOCKS.map((q) => (
                <button
                  key={`${q.exchange}:${q.symbol}`}
                  type="button"
                  onClick={() => void handleRunStockRisk(q)}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-mono font-medium text-slate-700 hover:bg-slate-100"
                >
                  {q.exchange}:{q.symbol}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700">Exchange</label>
                <select
                  value={stockExchange}
                  onChange={(e) => setStockExchange(e.target.value as ExchangeCode)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                >
                  <option value="NSE">NSE</option>
                  <option value="BSE">BSE</option>
                </select>
              </div>
              <div className="sm:col-span-4">
                <label className="block text-xs font-semibold text-slate-700">Stock Symbol</label>
                <input
                  type="text"
                  value={stockSymbol}
                  onChange={(e) => setStockSymbol(e.target.value.toUpperCase())}
                  placeholder="e.g. RELIANCE, TCS, INFY"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-xs font-semibold text-slate-700">Lookback Window</label>
                <select
                  value={stockPeriod}
                  onChange={(e) => setStockPeriod(e.target.value as RiskLookbackPeriodDto)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                >
                  <option value="1M">1 Month (~35d)</option>
                  <option value="3M">3 Months (~95d)</option>
                  <option value="6M">6 Months (Paid)</option>
                  <option value="1Y">1 Year (Paid)</option>
                </select>
              </div>
              <div className="flex items-end sm:col-span-3">
                <button
                  type="button"
                  disabled={stockLoading || !stockSymbol.trim()}
                  onClick={() => void handleRunStockRisk()}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <Search className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{stockLoading ? 'Calculating...' : 'Run Stock Risk Analysis'}</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={stockIncludeAi}
                  onChange={(e) => setStockIncludeAi(e.target.checked)}
                />
                <span>Include AI Educational Explanation</span>
              </label>
              {accessToken && (
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={stockSaveHistory}
                    onChange={(e) => setStockSaveHistory(e.target.checked)}
                  />
                  <span>Save Snapshot to History</span>
                </label>
              )}
            </div>

            {stockError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {stockError}
              </div>
            )}
          </div>

          {stockReport && (
            <div className="space-y-4">
              {/* Instrument Summary Header */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-lg font-bold text-slate-900 font-mono">
                      {stockReport.instrument.instrumentId}
                    </h3>
                    <span className="text-sm text-slate-600">
                      {stockReport.instrument.companyName}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-3 text-xs text-slate-500">
                    <span>Sector: {stockReport.instrument.sector ?? 'Unclassified'}</span>
                    <span>
                      Candles: {stockReport.dataCoverage.candleCount} ({stockReport.dataCoverage.startDate ?? '—'} to {stockReport.dataCoverage.endDate ?? '—'})
                    </span>
                    <span>
                      Feed: {stockReport.calculationMetadata.dataFeedMode} ({stockReport.calculationMetadata.freshness})
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  {stockReport.instrument.lastPrice !== null && (
                    <div className="text-right">
                      <div className="font-mono text-lg font-bold text-slate-900">
                        ₹{stockReport.instrument.lastPrice.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </div>
                      {stockReport.instrument.changePercent !== null && (
                        <div className="font-mono text-xs text-slate-600">
                          {stockReport.instrument.changePercent >= 0 ? '+' : ''}
                          {stockReport.instrument.changePercent.toFixed(2)}%
                        </div>
                      )}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      onOpenStockChart(stockReport.instrument.exchange, stockReport.instrument.symbol)
                    }
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Open Chart
                  </button>
                </div>
              </div>

              {stockReport.calculationMetadata.staleDataWarning && (
                <div className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{stockReport.calculationMetadata.stalenessDetails}</span>
                </div>
              )}

              <VolatilityClassificationCard classification={stockReport.classification} />

              {/* Core Price Risk KPI Grid */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                  <div className="text-[11px] font-medium text-slate-500">Annualized Volatility</div>
                  <div className="mt-1 font-mono text-lg font-bold text-slate-900">
                    {stockReport.priceRisk.annualizedVolatilityPct !== null
                      ? `${stockReport.priceRisk.annualizedVolatilityPct.toFixed(2)}%`
                      : 'Insufficient Data'}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono">
                    Daily: {stockReport.priceRisk.dailyVolatilityPct !== null ? `${stockReport.priceRisk.dailyVolatilityPct.toFixed(2)}%` : '—'}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                  <div className="text-[11px] font-medium text-slate-500">Maximum Drawdown</div>
                  <div className="mt-1 font-mono text-lg font-bold text-rose-700">
                    {stockReport.priceRisk.maxDrawdownPct !== null
                      ? `${stockReport.priceRisk.maxDrawdownPct.toFixed(2)}%`
                      : 'Insufficient Data'}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono">
                    Current DD: {stockReport.priceRisk.currentDrawdownFromPeakPct !== null ? `${stockReport.priceRisk.currentDrawdownFromPeakPct.toFixed(2)}%` : '—'}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                  <div className="text-[11px] font-medium text-slate-500">Downside Volatility (Paid)</div>
                  <div className="mt-1 font-mono text-lg font-bold text-slate-900">
                    {stockReport.priceRisk.downsideVolatilityAnnualizedPct !== null
                      ? `${stockReport.priceRisk.downsideVolatilityAnnualizedPct.toFixed(2)}%`
                      : stockReport.calculationMetadata.depth === 'BASIC'
                        ? 'Paid Tier'
                        : 'Insufficient Data'}
                  </div>
                  <div className="text-[11px] text-slate-500">Negative return semi-dev</div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                  <div className="text-[11px] font-medium text-slate-500">Liquidity / Avg Daily Vol</div>
                  <div className="mt-1 font-mono text-lg font-bold text-slate-900">
                    {stockReport.liquidityVolumeRisk.averageDailyVolume !== null
                      ? stockReport.liquidityVolumeRisk.averageDailyVolume.toLocaleString('en-IN')
                      : 'Unavailable'}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Coverage: {stockReport.liquidityVolumeRisk.volumeCoveragePct.toFixed(0)}% · No spread feed
                  </div>
                </div>
              </div>

              {/* Drawdown & Rolling Volatility Charts */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <DrawdownChartPanel
                  series={stockReport.priceRisk.drawdownSeries}
                  maxDrawdownPct={stockReport.priceRisk.maxDrawdownPct}
                  peakDate={stockReport.priceRisk.maxDrawdownPeakDate}
                  troughDate={stockReport.priceRisk.maxDrawdownTroughDate}
                />
                <RollingVolatilityChartPanel
                  series={stockReport.priceRisk.rollingVolatilitySeries}
                  thresholds={stockReport.classification.thresholds}
                  tierLocked={stockReport.calculationMetadata.depth === 'BASIC'}
                />
              </div>

              {/* Momentum & Liquidity Details */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
                  <h4 className="text-sm font-semibold text-slate-900">Momentum &amp; Trend Risk</h4>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded bg-slate-50 p-2">
                      <span className="text-slate-500">RSI (14):</span>{' '}
                      <strong className="font-mono">
                        {stockReport.momentumTrendRisk.rsi14 !== null
                          ? `${stockReport.momentumTrendRisk.rsi14.toFixed(2)} (${stockReport.momentumTrendRisk.rsiZone.replace('_', ' ')})`
                          : 'Unavailable'}
                      </strong>
                    </div>
                    <div className="rounded bg-slate-50 p-2">
                      <span className="text-slate-500">MACD Posture:</span>{' '}
                      <strong className="font-mono">{stockReport.momentumTrendRisk.macdStatus}</strong>
                    </div>
                    <div className="rounded bg-slate-50 p-2">
                      <span className="text-slate-500">Dist vs SMA(20):</span>{' '}
                      <strong className="font-mono">
                        {stockReport.momentumTrendRisk.distanceFromSma20Pct !== null
                          ? `${stockReport.momentumTrendRisk.distanceFromSma20Pct >= 0 ? '+' : ''}${stockReport.momentumTrendRisk.distanceFromSma20Pct.toFixed(2)}%`
                          : 'Unavailable'}
                      </strong>
                    </div>
                    <div className="rounded bg-slate-50 p-2">
                      <span className="text-slate-500">Volatility Regime:</span>{' '}
                      <strong className="font-mono">{stockReport.momentumTrendRisk.volatilityRegime}</strong>
                    </div>
                  </div>
                  <ul className="list-disc space-y-1 pl-4 text-xs text-slate-600">
                    {stockReport.momentumTrendRisk.notes.map((n, idx) => (
                      <li key={idx}>{n}</li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
                  <h4 className="text-sm font-semibold text-slate-900">Liquidity, Volume &amp; Gap Risk</h4>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded bg-slate-50 p-2">
                      <span className="text-slate-500">Vol vs Avg Ratio:</span>{' '}
                      <strong className="font-mono">
                        {stockReport.liquidityVolumeRisk.latestVolumeVsAvgRatio !== null
                          ? `${stockReport.liquidityVolumeRisk.latestVolumeVsAvgRatio.toFixed(2)}x`
                          : 'Unavailable'}
                      </strong>
                    </div>
                    <div className="rounded bg-slate-50 p-2">
                      <span className="text-slate-500">Consistency:</span>{' '}
                      <strong className="font-mono">
                        {stockReport.liquidityVolumeRisk.volumeConsistencyLabel.replace(/_/g, ' ')}
                      </strong>
                    </div>
                    <div className="rounded bg-slate-50 p-2">
                      <span className="text-slate-500">Max Overnight Gap:</span>{' '}
                      <strong className="font-mono">
                        {stockReport.priceRisk.overnightGaps?.maxAbsOvernightGapPct !== null &&
                        stockReport.priceRisk.overnightGaps
                          ? `${stockReport.priceRisk.overnightGaps.maxAbsOvernightGapPct.toFixed(2)}%`
                          : stockReport.calculationMetadata.depth === 'BASIC'
                            ? 'Paid Tier'
                            : 'N/A'}
                      </strong>
                    </div>
                    <div className="rounded bg-slate-50 p-2">
                      <span className="text-slate-500">5th Pct Daily Return:</span>{' '}
                      <strong className="font-mono">
                        {stockReport.priceRisk.returnDistribution?.percentile5DailyReturnPct !== null &&
                        stockReport.priceRisk.returnDistribution
                          ? `${stockReport.priceRisk.returnDistribution.percentile5DailyReturnPct.toFixed(2)}%`
                          : stockReport.calculationMetadata.depth === 'BASIC'
                            ? 'Paid Tier'
                            : 'N/A'}
                      </strong>
                    </div>
                  </div>
                  <ul className="list-disc space-y-1 pl-4 text-[11px] text-slate-600">
                    {stockReport.liquidityVolumeRisk.limitations.map((lim, idx) => (
                      <li key={idx}>{lim}</li>
                    ))}
                  </ul>
                </div>
              </div>

              <AiRiskExplanationPanel explanation={stockReport.aiExplanation} />
            </div>
          )}
        </div>
      )}

      {/* TAB 3: PORTFOLIO RISK & CONCENTRATION */}
      {activeTab === 'portfolio' && (
        <div className="space-y-4">
          {!accessToken ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 text-center space-y-3">
              <Lock className="mx-auto h-6 w-6 text-slate-500" aria-hidden="true" />
              <h3 className="text-base font-semibold text-slate-900">
                Sign In to Analyze Your Tracked Portfolios
              </h3>
              <p className="mx-auto max-w-md text-xs text-slate-600">
                Portfolio concentration, historical drawdown, missing-price exposure, and scenario stress tests operate strictly on your authenticated manual holdings.
              </p>
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Sign In
              </button>
            </div>
          ) : (
            <>
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                  <div className="sm:col-span-5">
                    <label className="block text-xs font-semibold text-slate-700">
                      Select Manual Portfolio
                    </label>
                    <select
                      value={selectedPortfolioId}
                      onChange={(e) => setSelectedPortfolioId(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                    >
                      {portfolios.length === 0 ? (
                        <option value="">No tracked portfolios — create one in Portfolio Tracker</option>
                      ) : (
                        portfolios.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.holdingsCount} holdings)
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-xs font-semibold text-slate-700">Lookback</label>
                    <select
                      value={portfolioPeriod}
                      onChange={(e) => setPortfolioPeriod(e.target.value as RiskLookbackPeriodDto)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                    >
                      <option value="1M">1 Month</option>
                      <option value="3M">3 Months</option>
                      <option value="6M">6 Months (Paid)</option>
                      <option value="1Y">1 Year (Paid)</option>
                    </select>
                  </div>
                  <div className="flex items-end sm:col-span-4">
                    <button
                      type="button"
                      disabled={portfolioLoading || !selectedPortfolioId}
                      onClick={() => void handleRunPortfolioRisk()}
                      className="w-full rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      {portfolioLoading ? 'Analyzing Portfolio...' : 'Run Portfolio Risk Analysis'}
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={portfolioIncludeAi}
                      onChange={(e) => setPortfolioIncludeAi(e.target.checked)}
                    />
                    <span>Include AI Educational Explanation</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={portfolioSaveHistory}
                      onChange={(e) => setPortfolioSaveHistory(e.target.checked)}
                    />
                    <span>Save to Risk History</span>
                  </label>
                </div>

                {portfolioError && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                    {portfolioError}
                  </div>
                )}
              </div>

              {portfolioReport && (
                <div className="space-y-4">
                  {/* Exposure KPIs */}
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                      <div className="text-[11px] font-medium text-slate-500">Total Invested (Manual)</div>
                      <div className="mt-1 font-mono text-base font-bold text-slate-900">
                        ₹{portfolioReport.exposure.totalInvestedAmountInr.toLocaleString('en-IN')}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {portfolioReport.exposure.holdingCount} holdings ({portfolioReport.exposure.dataCoveragePct.toFixed(0)}% priced)
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                      <div className="text-[11px] font-medium text-slate-500">Est. Current Value</div>
                      <div className="mt-1 font-mono text-base font-bold text-slate-900">
                        {portfolioReport.exposure.totalCurrentEstimatedValueInr !== null
                          ? `₹${portfolioReport.exposure.totalCurrentEstimatedValueInr.toLocaleString('en-IN')}`
                          : 'Incomplete Prices'}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Basis: {portfolioReport.exposure.valuationBasis.replace(/_/g, ' ')}
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                      <div className="text-[11px] font-medium text-slate-500">Concentration (HHI)</div>
                      <div className="mt-1 font-mono text-base font-bold text-slate-900">
                        {portfolioReport.exposure.concentration.hhiScore !== null
                          ? portfolioReport.exposure.concentration.hhiScore.toFixed(0)
                          : 'N/A'}
                      </div>
                      <div className="mt-1">
                        <ConcentrationTierBadge
                          tier={portfolioReport.exposure.concentration.concentrationTier}
                          label={portfolioReport.exposure.concentration.concentrationLabel}
                        />
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                      <div className="text-[11px] font-medium text-slate-500">Largest / Top-5 Weight</div>
                      <div className="mt-1 font-mono text-base font-bold text-slate-900">
                        {portfolioReport.exposure.concentration.largestHoldingPct !== null
                          ? `${portfolioReport.exposure.concentration.largestHoldingPct.toFixed(1)}%`
                          : '—'}{' '}
                        /{' '}
                        {portfolioReport.exposure.concentration.top5HoldingsPct !== null
                          ? `${portfolioReport.exposure.concentration.top5HoldingsPct.toFixed(1)}%`
                          : '—'}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500">
                        Top: {portfolioReport.exposure.concentration.largestHoldingSymbol ?? '—'}
                      </div>
                    </div>
                  </div>

                  {/* Missing / Stale Price Warnings */}
                  {portfolioReport.exposure.missingPriceHoldings.length > 0 && (
                    <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                      <div className="flex items-center gap-1.5 font-semibold">
                        <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>
                          Missing-Price Exposure: {portfolioReport.exposure.missingPriceHoldings.length} holding(s) (₹
                          {portfolioReport.exposure.unpricedInvestedExposureInr.toLocaleString('en-IN')} invested)
                        </span>
                      </div>
                      <p className="mt-1">
                        Missing prices are never substituted with zero. Affected:{' '}
                        {portfolioReport.exposure.missingPriceHoldings
                          .map((h) => `${h.exchange}:${h.symbol}`)
                          .join(', ')}
                      </p>
                    </div>
                  )}

                  <VolatilityClassificationCard
                    classification={portfolioReport.historicalRisk.classification}
                  />

                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <DrawdownChartPanel
                      title="Historical Portfolio Drawdown (Constant-Qty Buy & Hold)"
                      series={portfolioReport.historicalRisk.drawdownSeries}
                      maxDrawdownPct={portfolioReport.historicalRisk.maxDrawdownPct}
                      peakDate={portfolioReport.historicalRisk.maxDrawdownPeakDate}
                      troughDate={portfolioReport.historicalRisk.maxDrawdownTroughDate}
                    />
                    <RollingVolatilityChartPanel
                      title="Portfolio 20-Day Rolling Annualized Volatility"
                      series={portfolioReport.historicalRisk.rollingVolatilitySeries}
                      thresholds={portfolioReport.historicalRisk.classification.thresholds}
                      tierLocked={portfolioReport.calculationMetadata.depth === 'BASIC'}
                    />
                  </div>

                  {/* Sector & Exchange Allocations */}
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="rounded-xl border border-slate-200 bg-white p-4">
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                        Sector Exposure
                      </h4>
                      <div className="mt-2 space-y-2">
                        {portfolioReport.exposure.sectorAllocations.map((s) => (
                          <div key={s.label} className="space-y-1 text-xs">
                            <div className="flex justify-between">
                              <span className="font-medium text-slate-800">
                                {s.label} ({s.holdingCount})
                              </span>
                              <span className="font-mono font-semibold text-slate-900">
                                {s.allocationPct.toFixed(1)}%
                              </span>
                            </div>
                            <div className="h-2 w-full rounded-full bg-slate-100">
                              <div
                                className="h-2 rounded-full bg-indigo-600"
                                style={{ width: `${Math.min(100, s.allocationPct)}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-white p-4">
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                        Exchange Allocation &amp; Assumptions
                      </h4>
                      <div className="mt-2 space-y-2">
                        {portfolioReport.exposure.exchangeAllocations.map((ex) => (
                          <div key={ex.label} className="flex justify-between text-xs">
                            <span className="font-mono font-semibold text-slate-800">
                              {ex.label} ({ex.holdingCount} holdings)
                            </span>
                            <span className="font-mono text-slate-900">{ex.allocationPct.toFixed(1)}%</span>
                          </div>
                        ))}
                      </div>
                      <ul className="mt-3 list-disc space-y-1 border-t border-slate-100 pt-2 pl-4 text-[11px] text-slate-600">
                        {portfolioReport.historicalRisk.assumptions.map((a, idx) => (
                          <li key={idx}>{a}</li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  {/* Portfolio Correlation Matrix */}
                  <CorrelationMatrixView
                    correlation={portfolioReport.correlation}
                    onUpgradeClick={() => onNavigate('plans-pricing')}
                  />

                  <AiRiskExplanationPanel explanation={portfolioReport.aiExplanation} />
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 4: STANDALONE CORRELATION MATRIX */}
      {activeTab === 'correlation' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              {corrInstruments.map((inst) => (
                <span
                  key={`${inst.exchange}:${inst.symbol}`}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-mono text-slate-800"
                >
                  <span>
                    {inst.exchange}:{inst.symbol}
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove ${inst.symbol}`}
                    onClick={() =>
                      setCorrInstruments((prev) =>
                        prev.filter(
                          (x) => !(x.exchange === inst.exchange && x.symbol === inst.symbol),
                        ),
                      )
                    }
                    className="text-slate-400 hover:text-slate-700"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </span>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="sm:col-span-2">
                <select
                  value={newCorrExchange}
                  onChange={(e) => setNewCorrExchange(e.target.value as ExchangeCode)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                >
                  <option value="NSE">NSE</option>
                  <option value="BSE">BSE</option>
                </select>
              </div>
              <div className="sm:col-span-4">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newCorrSymbol}
                    onChange={(e) => setNewCorrSymbol(e.target.value.toUpperCase())}
                    placeholder="Add symbol (e.g. SBIN)"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono"
                  />
                  <button
                    type="button"
                    onClick={handleAddCorrInstrument}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Add
                  </button>
                </div>
              </div>
              <div className="sm:col-span-3">
                <select
                  value={corrPeriod}
                  onChange={(e) => setCorrPeriod(e.target.value as RiskLookbackPeriodDto)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                >
                  <option value="1M">1 Month</option>
                  <option value="3M">3 Months</option>
                  <option value="6M">6 Months</option>
                  <option value="1Y">1 Year</option>
                </select>
              </div>
              <div className="sm:col-span-3">
                <button
                  type="button"
                  disabled={corrLoading || corrInstruments.length < 2}
                  onClick={() => void handleRunCorrelation()}
                  className="w-full rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {corrLoading ? 'Computing...' : 'Compute Matrix (Paid)'}
                </button>
              </div>
            </div>

            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={corrIncludeAi}
                onChange={(e) => setCorrIncludeAi(e.target.checked)}
              />
              <span>Include AI Educational Explanation</span>
            </label>

            {corrError && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                {corrError}
              </div>
            )}
          </div>

          {corrReport && (
            <div className="space-y-4">
              <CorrelationMatrixView
                correlation={corrReport.correlation}
                onUpgradeClick={() => onNavigate('plans-pricing')}
              />
              <AiRiskExplanationPanel explanation={corrReport.aiExplanation} />
            </div>
          )}
        </div>
      )}

      {/* TAB 5: HYPOTHETICAL SCENARIO STRESS TESTING */}
      {activeTab === 'scenario' && (
        <div>
          {!accessToken ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 text-center space-y-3">
              <Lock className="mx-auto h-6 w-6 text-slate-500" aria-hidden="true" />
              <h3 className="text-base font-semibold text-slate-900">
                Sign In to Run Hypothetical Portfolio Stress Tests
              </h3>
              <p className="mx-auto max-w-md text-xs text-slate-600">
                Scenario stress tests evaluate user-defined hypothetical shocks against your authenticated tracked holdings.
              </p>
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Sign In
              </button>
            </div>
          ) : (
            <ScenarioStressBuilder
              portfolios={portfolios}
              selectedPortfolioId={selectedPortfolioId}
              onSelectPortfolio={setSelectedPortfolioId}
              minShockPct={status?.bounds.scenarioMinPct ?? -60}
              maxShockPct={status?.bounds.scenarioMaxPct ?? 60}
              maxShocksAllowed={status?.entitlements.maxScenarioShocks ?? 3}
              loading={scenarioLoading}
              error={scenarioError}
              report={scenarioReport}
              onRunScenario={handleRunScenario}
            />
          )}
        </div>
      )}

      {/* TAB 6: SAVED RISK REPORT HISTORY */}
      {activeTab === 'history' && (
        <div className="space-y-4">
          {!accessToken ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 text-center space-y-3">
              <Lock className="mx-auto h-6 w-6 text-slate-500" aria-hidden="true" />
              <h3 className="text-base font-semibold text-slate-900">
                Sign In to Access Saved Risk Reports
              </h3>
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Sign In
              </button>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">Saved Risk Report History</h3>
                <button
                  type="button"
                  onClick={() => void loadHistory()}
                  className="text-xs font-semibold text-indigo-700 hover:underline"
                >
                  Refresh
                </button>
              </div>
              {historyError && (
                <p className="mt-2 text-xs text-rose-700">{historyError}</p>
              )}
              {historyLoading ? (
                <p className="mt-3 text-xs text-slate-500">Loading saved reports...</p>
              ) : historyItems.length === 0 ? (
                <p className="mt-3 text-xs text-slate-500">
                  No risk reports saved yet. Enable “Save to Risk History” when running stock, portfolio, correlation, or scenario analyses.
                </p>
              ) : (
                <div className="mt-3 divide-y divide-slate-100">
                  {historyItems.map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                            {item.reportType}
                          </span>
                          <span className="font-semibold text-slate-900">{item.title}</span>
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                          {new Date(item.createdAt).toLocaleString()}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleOpenHistoryItem(item.id)}
                          className="rounded-md border border-slate-300 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          Open Report
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteHistoryItem(item.id)}
                          aria-label={`Delete ${item.title}`}
                          className="rounded-md border border-rose-200 p-1 text-rose-700 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
