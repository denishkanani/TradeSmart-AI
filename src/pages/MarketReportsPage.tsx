import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CalendarClock,
  Clock,
  Crown,
  Download,
  FileSpreadsheet,
  FileText,
  Info,
  RefreshCw,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { NavRouteId } from '../config/navigation';
import { useAuth } from '../context/AuthContext';
import {
  fetchLatestMarketReportApi,
  fetchMarketReportByIdApi,
  fetchMarketReportsListApi,
  fetchReportScheduleApi,
  generateMarketReportApi,
} from '../services/apiClient';
import type {
  DailyMarketReportDto,
  MarketReportSummaryItemDto,
  MarketReportTypeDto,
  ReportScheduleOverviewDto,
  SubscriptionTier,
} from '../types/foundation';
import { formatIstTimestamp } from '../utils/marketStatus';
import {
  EmptyState,
  ErrorState,
  GlassCard,
  LoadingSkeleton,
  PrimaryButton,
  ResponsiveContainer,
  SecondaryButton,
  Tabs,
  TierBadge,
} from '../components/ui';

type ReportWorkspaceTab = 'latest' | 'archive' | 'schedule';

export interface MarketReportsPageProps {
  previewTier: SubscriptionTier;
  onNavigate: (route: NavRouteId) => void;
  onOpenAuth?: (mode: 'login' | 'register') => void;
}

const REPORT_TYPE_OPTIONS: Array<{ id: MarketReportTypeDto; label: string }> = [
  { id: 'POST_MARKET', label: 'Daily Post-Market' },
  { id: 'PRE_MARKET', label: 'Pre-Market Brief' },
  { id: 'WEEKLY_SUMMARY', label: 'Weekly Summary' },
];

function formatInr(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return 'Unavailable';
  return `₹${val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatPct(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return `${val > 0 ? '+' : ''}${val.toFixed(2)}%`;
}

export function MarketReportsPage({
  previewTier,
  onNavigate,
  onOpenAuth,
}: MarketReportsPageProps) {
  const { accessToken, isAuthenticated, executeWithAuth, resolveEffectiveTier } = useAuth();
  const effectiveTier = resolveEffectiveTier(previewTier);

  const [reportType, setReportType] = useState<MarketReportTypeDto>('POST_MARKET');
  const [activeTab, setActiveTab] = useState<ReportWorkspaceTab>('latest');

  const [report, setReport] = useState<DailyMarketReportDto | null>(null);
  const [history, setHistory] = useState<MarketReportSummaryItemDto[]>([]);
  const [historyLimit, setHistoryLimit] = useState<number>(3);
  const [schedule, setSchedule] = useState<ReportScheduleOverviewDto | null>(null);

  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const loadWorkspace = useCallback(
    async (type: MarketReportTypeDto, signal?: AbortSignal) => {
      setLoading(true);
      setErrorMessage(null);
      try {
        const token = accessToken;
        const [latestRes, listRes, schedRes] = await Promise.all([
          fetchLatestMarketReportApi(type, token, signal),
          fetchMarketReportsListApi({ reportType: type }, token, signal),
          fetchReportScheduleApi(signal),
        ]);
        setReport(latestRes.report);
        setHistory(listRes.items);
        setHistoryLimit(listRes.tierLimitApplied);
        setSchedule(schedRes.schedule);
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
        setErrorMessage(
          err instanceof Error ? err.message : 'Unable to load daily market reports.',
        );
      } finally {
        setLoading(false);
      }
    },
    [accessToken],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadWorkspace(reportType, controller.signal);
    return () => controller.abort();
  }, [loadWorkspace, reportType]);

  const handleGenerateNow = async (includeAiSummary: boolean) => {
    if (!isAuthenticated) {
      onOpenAuth?.('login');
      return;
    }
    setGenerating(true);
    setErrorMessage(null);
    setStatusNotice(null);
    try {
      const res = await executeWithAuth((token) =>
        generateMarketReportApi(token, { reportType, includeAiSummary }),
      );
      setReport(res.report);
      setActiveTab('latest');
      setStatusNotice(
        `Generated ${res.report.reportType.replace('_', ' ')} report (${res.report.generationMode === 'AI_ENHANCED' ? 'AI-Enhanced' : 'Deterministic Summary'}) for ${res.report.reportDateIst} IST.`,
      );
      const listRes = await fetchMarketReportsListApi({ reportType }, accessToken);
      setHistory(listRes.items);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to generate market report.',
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleSelectHistoryItem = async (reportId: string) => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await fetchMarketReportByIdApi(reportId, accessToken);
      setReport(res.report);
      setActiveTab('latest');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to load archived report.');
    } finally {
      setLoading(false);
    }
  };

  const handleDownloadExport = async (format: 'json' | 'csv') => {
    if (!report) return;
    const url = `/api/v1/reports/${encodeURIComponent(report.id)}/export?format=${format}`;
    try {
      const headers: Record<string, string> = {};
      if (accessToken) {
        headers.Authorization = `Bearer ${accessToken}`;
      }
      const res = await fetch(url, { headers, credentials: 'include' });
      if (!res.ok) {
        throw new Error(`Export failed with HTTP ${res.status}`);
      }
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = `tradesmart-${report.reportType.toLowerCase()}-${report.reportDateIst}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objectUrl);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to export report.');
    }
  };

  return (
    <ResponsiveContainer className="space-y-6">
      {/* Header Bar */}
      <GlassCard padding="md" className="space-y-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ts-text-muted)]">
              <span className="font-semibold text-emerald-400">Phase 11 Research Engine</span>
              <span aria-hidden="true">·</span>
              <span>Asia/Kolkata (IST)</span>
              <span aria-hidden="true">·</span>
              <TierBadge tier={effectiveTier} />
            </div>
            <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
              Daily Market Reports &amp; IST Briefings
            </h1>
            <p className="max-w-3xl text-xs leading-relaxed text-[var(--ts-text-secondary)]">
              Deterministic NSE/BSE market wraps, verified breadth, sector strength, technical context, and optional
              evidence-grounded AI summaries. Strictly informational — no trade execution or advisory calls.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <SecondaryButton
              size="sm"
              className="whitespace-nowrap shrink-0"
              loading={loading}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() => void loadWorkspace(reportType)}
            >
              Refresh
            </SecondaryButton>
            <PrimaryButton
              size="sm"
              className="whitespace-nowrap shrink-0"
              loading={generating}
              leftIcon={<FileText className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() => void handleGenerateNow(true)}
            >
              {isAuthenticated ? 'Generate Fresh Report' : 'Sign In to Generate'}
            </PrimaryButton>
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-[var(--ts-border-subtle)] pt-3 md:flex-row md:items-center md:justify-between">
          <Tabs<MarketReportTypeDto>
            size="sm"
            ariaLabel="Market report type selector"
            activeId={reportType}
            onChange={(next) => setReportType(next)}
            items={REPORT_TYPE_OPTIONS}
          />
          <Tabs<ReportWorkspaceTab>
            size="sm"
            ariaLabel="Report workspace view"
            activeId={activeTab}
            onChange={setActiveTab}
            items={[
              { id: 'latest', label: 'Latest Report' },
              { id: 'archive', label: `Archive (${history.length})` },
              { id: 'schedule', label: 'IST Schedule' },
            ]}
          />
        </div>
      </GlassCard>

      {errorMessage && <ErrorState message={errorMessage} />}
      {statusNotice && (
        <div
          role="status"
          className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200"
        >
          {statusNotice}
        </div>
      )}

      {loading && !report && <LoadingSkeleton variant="card" rows={4} label="Loading daily market report" />}

      {/* TAB 1: LATEST REPORT */}
      {activeTab === 'latest' && report && (
        <div className="space-y-6">
          {/* Report Headline & Export Bar */}
          <GlassCard variant="emerald" padding="md" className="space-y-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ts-text-muted)] ts-tabular">
                  <span className="font-semibold text-white">{report.reportType.replace('_', ' ')}</span>
                  <span aria-hidden="true">·</span>
                  <span>{report.reportDateIst} IST</span>
                  <span aria-hidden="true">·</span>
                  <span
                    className={
                      report.status === 'AVAILABLE'
                        ? 'text-emerald-400 font-medium'
                        : report.status === 'STALE'
                          ? 'text-amber-300 font-medium'
                          : 'text-rose-300 font-medium'
                    }
                  >
                    Status: {report.status}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Mode:{' '}
                    {report.generationMode === 'AI_ENHANCED'
                      ? 'AI-Enhanced (Evidence-Grounded)'
                      : report.generationMode === 'DETERMINISTIC_FALLBACK'
                        ? 'Deterministic Summary'
                        : 'Unavailable'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Source: {report.riskAndLimitations.dataSource} ({report.riskAndLimitations.feedMode})
                  </span>
                </div>

                <h2 className="text-lg font-bold text-white sm:text-xl">{report.headline}</h2>
                <p className="text-sm leading-relaxed text-[var(--ts-text-secondary)]">
                  {report.summaryText}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <SecondaryButton
                  size="sm"
                  className="whitespace-nowrap shrink-0"
                  leftIcon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
                  onClick={() => void handleDownloadExport('json')}
                >
                  Export JSON
                </SecondaryButton>
                <SecondaryButton
                  size="sm"
                  className="whitespace-nowrap shrink-0"
                  leftIcon={<FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />}
                  onClick={() => void handleDownloadExport('csv')}
                >
                  Export CSV
                </SecondaryButton>
              </div>
            </div>

            {report.isStale && (
              <div
                role="status"
                className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200"
              >
                Stale Data Notice: {report.staleReason ?? 'Report market snapshot exceeded freshness window.'}
              </div>
            )}

            {report.aiEnhancement.fallbackReason && !report.aiEnhancement.applied && (
              <p className="text-xs text-[var(--ts-text-muted)]">
                Summary note: {report.aiEnhancement.fallbackReason}
              </p>
            )}
          </GlassCard>

          {/* AI Narrative Breakdown (Only rendered if applied) */}
          {report.aiEnhancement.applied && (
            <GlassCard padding="md" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-white">
                  AI Market Narrative (Evidence-Verified)
                </h3>
                <span className="text-xs text-[var(--ts-text-muted)] ts-tabular">
                  {report.aiEnhancement.providerId} · {report.aiEnhancement.modelId} ·{' '}
                  {report.aiEnhancement.evidenceIdsUsed.length} evidence reference(s)
                </span>
              </div>
              <div className="grid gap-3 md:grid-cols-3 text-xs">
                {report.aiEnhancement.marketOverviewNarrative && (
                  <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3.5">
                    <h4 className="font-semibold text-emerald-300">Market Overview Context</h4>
                    <p className="mt-1.5 leading-relaxed text-[var(--ts-text-secondary)]">
                      {report.aiEnhancement.marketOverviewNarrative}
                    </p>
                  </div>
                )}
                {report.aiEnhancement.technicalNarrative && (
                  <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3.5">
                    <h4 className="font-semibold text-sky-300">Technical Context</h4>
                    <p className="mt-1.5 leading-relaxed text-[var(--ts-text-secondary)]">
                      {report.aiEnhancement.technicalNarrative}
                    </p>
                  </div>
                )}
                {report.aiEnhancement.riskNarrative && (
                  <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3.5">
                    <h4 className="font-semibold text-amber-300">Risk &amp; Limitations Context</h4>
                    <p className="mt-1.5 leading-relaxed text-[var(--ts-text-secondary)]">
                      {report.aiEnhancement.riskNarrative}
                    </p>
                  </div>
                )}
              </div>
              {report.aiEnhancement.keyTakeaways.length > 0 && (
                <ul className="list-disc space-y-1 pl-5 text-xs text-[var(--ts-text-secondary)]">
                  {report.aiEnhancement.keyTakeaways.map((point, idx) => (
                    <li key={idx}>{point}</li>
                  ))}
                </ul>
              )}
            </GlassCard>
          )}

          {/* Section A: Indian Market Overview */}
          <GlassCard padding="md" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-white">A. Indian Market Overview</h3>
                <p className="text-xs text-[var(--ts-text-muted)]">
                  {report.marketOverview.sessionLabel} · {report.marketOverview.exchangeCalendarNotice}
                </p>
              </div>
              <span className="text-xs text-[var(--ts-text-subtle)] ts-tabular">
                Generated {formatIstTimestamp(report.generatedAt)}
              </span>
            </div>

            {report.marketOverview.available ? (
              <div className="grid gap-4 md:grid-cols-3">
                {[
                  { label: 'NIFTY 50', data: report.marketOverview.nifty50 },
                  { label: 'SENSEX', data: report.marketOverview.sensex },
                  { label: 'BANK NIFTY', data: report.marketOverview.bankNifty },
                ].map(({ label, data }) => {
                  const pct = data?.changePercent ?? null;
                  const dirColor =
                    pct === null
                      ? 'text-[var(--ts-text-muted)]'
                      : pct > 0
                        ? 'text-emerald-400'
                        : pct < 0
                          ? 'text-rose-400'
                          : 'text-slate-300';
                  return (
                    <div
                      key={label}
                      className="rounded-xl border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-4"
                    >
                      <div className="flex items-center justify-between text-xs text-[var(--ts-text-muted)]">
                        <span className="font-semibold text-white">{label}</span>
                        <span>{data?.exchange ?? 'NSE/BSE'}</span>
                      </div>
                      <div className="mt-2 text-2xl font-bold text-white ts-tabular">
                        {formatInr(data?.lastPrice)}
                      </div>
                      <div className={`mt-1 text-xs font-medium ts-tabular ${dirColor}`}>
                        {data?.change !== null && data?.change !== undefined
                          ? `${data.change > 0 ? '+' : ''}${data.change.toFixed(2)} (${formatPct(pct)})`
                          : 'Change unavailable'}
                      </div>
                      <div className="mt-2 border-t border-[var(--ts-border-subtle)] pt-2 text-[11px] text-[var(--ts-text-subtle)] ts-tabular">
                        Prev Close: {formatInr(data?.previousClose)} · {data?.freshness ?? 'UNAVAILABLE'}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <EmptyState
                icon={<Activity className="h-5 w-5" aria-hidden="true" />}
                title="Verified NSE/BSE benchmark indices unavailable"
                description="Connect a licensed market data feed to populate NIFTY 50, SENSEX, and BANK NIFTY values. TradeSmart AI never fabricates prices."
              />
            )}
          </GlassCard>

          {/* Sections B & C: Market Breadth + Sector Intelligence */}
          <div className="grid gap-6 lg:grid-cols-12">
            <GlassCard padding="md" className="space-y-4 lg:col-span-5">
              <h3 className="text-base font-semibold text-white">B. Market Breadth</h3>
              {report.marketBreadth.available ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3">
                      <span className="text-[var(--ts-text-muted)]">Advancing</span>
                      <p className="mt-1 text-xl font-bold text-emerald-400 ts-tabular">
                        {report.marketBreadth.advancing}
                      </p>
                    </div>
                    <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3">
                      <span className="text-[var(--ts-text-muted)]">Declining</span>
                      <p className="mt-1 text-xl font-bold text-rose-400 ts-tabular">
                        {report.marketBreadth.declining}
                      </p>
                    </div>
                    <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3">
                      <span className="text-[var(--ts-text-muted)]">Unchanged</span>
                      <p className="mt-1 text-lg font-semibold text-slate-200 ts-tabular">
                        {report.marketBreadth.unchanged}
                      </p>
                    </div>
                    <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3">
                      <span className="text-[var(--ts-text-muted)]">Advance / Decline</span>
                      <p className="mt-1 text-lg font-semibold text-white ts-tabular">
                        {report.marketBreadth.advanceDeclineRatio ?? 'N/A'}
                      </p>
                    </div>
                  </div>
                  <p className="text-xs text-[var(--ts-text-muted)]">
                    Coverage: {report.marketBreadth.exchangeCoverage}
                  </p>
                </div>
              ) : (
                <EmptyState
                  title="Market breadth unavailable"
                  description={
                    report.marketBreadth.unavailableReason ??
                    'Advance/decline counts require verified equity quotes.'
                  }
                />
              )}
            </GlassCard>

            <GlassCard padding="md" className="space-y-4 lg:col-span-7">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-white">C. Sector Intelligence</h3>
                {effectiveTier === 'FREE' && (
                  <button
                    type="button"
                    onClick={() => onNavigate('plans-pricing')}
                    className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400 hover:text-emerald-300"
                  >
                    <Crown className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Unlock full sector breakdown</span>
                  </button>
                )}
              </div>

              {report.sectorIntelligence.available ? (
                <div className="space-y-3 text-xs">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3 space-y-2">
                      <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
                        <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Strongest Verified Sectors</span>
                      </div>
                      {report.sectorIntelligence.strongestSectors.map((sec) => (
                        <div key={sec.sector} className="flex items-center justify-between gap-2">
                          <span className="text-white">{sec.sector}</span>
                          <span className="text-emerald-400 ts-tabular">
                            {formatPct(sec.averageChangePercent)} ({sec.stockCount} stocks)
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3 space-y-2">
                      <div className="flex items-center gap-1.5 font-semibold text-rose-300">
                        <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Weakest Verified Sectors</span>
                      </div>
                      {report.sectorIntelligence.weakestSectors.length > 0 ? (
                        report.sectorIntelligence.weakestSectors.map((sec) => (
                          <div key={sec.sector} className="flex items-center justify-between gap-2">
                            <span className="text-white">{sec.sector}</span>
                            <span className="text-rose-400 ts-tabular">
                              {formatPct(sec.averageChangePercent)} ({sec.stockCount} stocks)
                            </span>
                          </div>
                        ))
                      ) : (
                        <p className="text-[var(--ts-text-muted)]">
                          Weakest sector laggards are included in Paid Intelligence plans.
                        </p>
                      )}
                    </div>
                  </div>
                  <p className="text-[var(--ts-text-muted)]">
                    {report.sectorIntelligence.benchmarkComparisonNote}
                  </p>
                </div>
              ) : (
                <EmptyState
                  title="Sector performance unavailable"
                  description={
                    report.sectorIntelligence.unavailableReason ??
                    'Verified sector tags unavailable in current feed.'
                  }
                />
              )}
            </GlassCard>
          </div>

          {/* Section D: Technical Market Intelligence */}
          <GlassCard padding="md" className="space-y-4">
            <h3 className="text-base font-semibold text-white">
              D. Technical Market Intelligence (Deterministic OHLCV Context)
            </h3>
            {report.technicalIntelligence.available ? (
              <div className="space-y-4">
                <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3 text-xs">
                  {[
                    { title: 'Trend Context', items: report.technicalIntelligence.trendObservations },
                    { title: 'Moving Averages', items: report.technicalIntelligence.movingAverageContext },
                    { title: 'RSI(14) Posture', items: report.technicalIntelligence.rsiContext },
                    { title: 'Volume Regime', items: report.technicalIntelligence.volumeObservations },
                    { title: 'Volatility', items: report.technicalIntelligence.volatilityObservations },
                    { title: 'Drawdown Context', items: report.technicalIntelligence.drawdownContext },
                  ].map((group) => (
                    <div
                      key={group.title}
                      className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3"
                    >
                      <h4 className="font-semibold text-white">{group.title}</h4>
                      {group.items.length > 0 ? (
                        <ul className="mt-1.5 space-y-1 text-[var(--ts-text-secondary)]">
                          {group.items.map((line, i) => (
                            <li key={i}>{line}</li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-1.5 text-[var(--ts-text-muted)]">
                          Full technical breakdown unlocks on Paid Intelligence plans.
                        </p>
                      )}
                    </div>
                  ))}
                </div>

                {report.technicalIntelligence.keyLevels.length > 0 && (
                  <div className="overflow-x-auto rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)]">
                    <table className="w-full min-w-[560px] text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--ts-border-subtle)] text-[var(--ts-text-muted)]">
                          <th scope="col" className="px-3 py-2.5">Instrument</th>
                          <th scope="col" className="px-3 py-2.5 text-right">Last Price</th>
                          <th scope="col" className="px-3 py-2.5 text-right">SMA 20</th>
                          <th scope="col" className="px-3 py-2.5 text-right">SMA 50</th>
                          <th scope="col" className="px-3 py-2.5 text-right">RSI(14)</th>
                          <th scope="col" className="px-3 py-2.5 text-right">Ann. Volatility</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--ts-border-subtle)] ts-tabular">
                        {report.technicalIntelligence.keyLevels.map((lvl) => (
                          <tr key={lvl.instrumentId}>
                            <td className="px-3 py-2 font-semibold text-white">{lvl.instrumentId}</td>
                            <td className="px-3 py-2 text-right text-slate-200">{formatInr(lvl.lastPrice)}</td>
                            <td className="px-3 py-2 text-right text-slate-200">{formatInr(lvl.sma20)}</td>
                            <td className="px-3 py-2 text-right text-slate-200">{formatInr(lvl.sma50)}</td>
                            <td className="px-3 py-2 text-right text-slate-200">
                              {lvl.rsi14 !== null ? lvl.rsi14.toFixed(1) : '—'}
                            </td>
                            <td className="px-3 py-2 text-right text-slate-200">
                              {lvl.annualizedVolatilityPct !== null
                                ? `${lvl.annualizedVolatilityPct.toFixed(2)}%`
                                : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ) : (
              <EmptyState
                title="Technical calculations unavailable"
                description={
                  report.technicalIntelligence.unavailableReason ??
                  'Historical candles required for SMA, RSI, volatility, and drawdown context.'
                }
              />
            )}
          </GlassCard>

          {/* Section E: Important Observations */}
          <GlassCard padding="md" className="space-y-4">
            <h3 className="text-base font-semibold text-white">
              E. Important Market Observations (Screener, Intelligence &amp; Risk)
            </h3>
            <div className="grid gap-4 lg:grid-cols-2 text-xs">
              <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3.5 space-y-2">
                <h4 className="font-semibold text-white">Screener &amp; Volatility Highlights</h4>
                {report.importantObservations.screenerHighlights.length > 0 ? (
                  <ul className="space-y-1.5 text-[var(--ts-text-secondary)]">
                    {report.importantObservations.screenerHighlights.map((item) => (
                      <li key={item.instrumentId} className="ts-tabular">
                        {item.note}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[var(--ts-text-muted)]">No screener movers available in snapshot.</p>
                )}

                {report.importantObservations.riskObservations.length > 0 && (
                  <div className="border-t border-[var(--ts-border-subtle)] pt-2 space-y-1">
                    <span className="font-semibold text-amber-300">Phase 9 Risk Observations</span>
                    {report.importantObservations.riskObservations.map((obs, idx) => (
                      <p key={idx} className="text-[var(--ts-text-secondary)]">{obs}</p>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3.5 space-y-2">
                <h4 className="font-semibold text-white">Verified News &amp; Intelligence Feed</h4>
                {report.importantObservations.newsHighlights.items.length > 0 ? (
                  <ul className="space-y-2">
                    {report.importantObservations.newsHighlights.items.map((news, idx) => (
                      <li key={idx}>
                        <p className="font-medium text-white">{news.title}</p>
                        <p className="text-[11px] text-[var(--ts-text-muted)] ts-tabular">
                          {news.source} · {formatIstTimestamp(news.publishedAt)}
                        </p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[var(--ts-text-muted)]">
                    {report.importantObservations.newsHighlights.message}
                  </p>
                )}

                {report.importantObservations.intelligenceFeedItems.length > 0 && (
                  <div className="border-t border-[var(--ts-border-subtle)] pt-2 space-y-1.5">
                    {report.importantObservations.intelligenceFeedItems.slice(0, 4).map((feed, idx) => (
                      <p key={idx} className="text-[var(--ts-text-secondary)]">
                        <strong className="text-white">{feed.instrumentId}:</strong> {feed.deterministicFact}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </GlassCard>

          {/* Section F: Risk & Data Limitations + Mandatory Disclosure */}
          <GlassCard padding="md" className="space-y-3 text-xs">
            <div className="flex items-center gap-2 text-sm font-semibold text-amber-300">
              <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>F. Data Provenance, Methodology &amp; Mandatory Non-Advisory Disclosure</span>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <div className="space-y-1.5 text-[var(--ts-text-secondary)]">
                <p>
                  <strong className="text-white">Source:</strong> {report.riskAndLimitations.dataSource} · Mode:{' '}
                  {report.riskAndLimitations.feedMode} · Freshness: {report.riskAndLimitations.dataFreshness}
                </p>
                <p>
                  <strong className="text-white">Market Timestamp:</strong>{' '}
                  {report.riskAndLimitations.dataTimestamp
                    ? formatIstTimestamp(report.riskAndLimitations.dataTimestamp)
                    : 'Unavailable'}
                </p>
                {report.riskAndLimitations.missingInformation.length > 0 && (
                  <div>
                    <strong className="text-white">Missing Information:</strong>
                    <ul className="list-disc pl-4 text-[var(--ts-text-muted)]">
                      {report.riskAndLimitations.missingInformation.map((m, i) => (
                        <li key={i}>{m}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <div className="space-y-1.5 text-[var(--ts-text-muted)]">
                <strong className="text-white">Calculation Methodology:</strong>
                <ul className="list-disc pl-4">
                  {report.riskAndLimitations.calculationMethodology.map((c, i) => (
                    <li key={i}>{c}</li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-slate-200">
              <span className="inline-flex items-start gap-2">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                <span>{report.riskAndLimitations.mandatoryDisclosure}</span>
              </span>
            </div>
          </GlassCard>
        </div>
      )}

      {/* TAB 2: ARCHIVE */}
      {activeTab === 'archive' && (
        <GlassCard padding="md" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-white">Historical Daily Market Reports</h2>
              <p className="text-xs text-[var(--ts-text-muted)] ts-tabular">
                Showing up to {historyLimit} report(s) for {effectiveTier} tier.
              </p>
            </div>
            {effectiveTier === 'FREE' && (
              <SecondaryButton size="sm" onClick={() => onNavigate('plans-pricing')}>
                Expand History on Paid Plan
              </SecondaryButton>
            )}
          </div>

          {history.length === 0 ? (
            <EmptyState
              icon={<FileText className="h-5 w-5" aria-hidden="true" />}
              title="No archived reports yet"
              description="Generate a report or run the IST scheduler to store historical NSE/BSE market briefs."
            />
          ) : (
            <div className="overflow-x-auto rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)]">
              <table className="w-full min-w-[600px] text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--ts-border-subtle)] text-[var(--ts-text-muted)]">
                    <th scope="col" className="px-4 py-2.5">IST Date / Type</th>
                    <th scope="col" className="px-4 py-2.5">Headline</th>
                    <th scope="col" className="px-4 py-2.5">Status / Mode</th>
                    <th scope="col" className="px-4 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ts-border-subtle)]">
                  {history.map((item) => (
                    <tr key={item.id}>
                      <td className="px-4 py-3 ts-tabular">
                        <div className="font-semibold text-white">{item.reportDateIst}</div>
                        <div className="text-[11px] text-[var(--ts-text-muted)]">
                          {item.reportType.replace('_', ' ')}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-200">{item.headline}</td>
                      <td className="px-4 py-3 text-[var(--ts-text-muted)]">
                        {item.status} · {item.generationMode}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <SecondaryButton
                          size="sm"
                          onClick={() => void handleSelectHistoryItem(item.id)}
                        >
                          Open
                        </SecondaryButton>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </GlassCard>
      )}

      {/* TAB 3: IST SCHEDULE */}
      {activeTab === 'schedule' && schedule && (
        <div className="space-y-6">
          <GlassCard padding="md" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CalendarClock className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                <h2 className="text-base font-semibold text-white">
                  IST Market Report Schedule ({schedule.timezone})
                </h2>
              </div>
              <span className="text-xs text-[var(--ts-text-muted)] ts-tabular">
                <Clock className="mr-1 inline h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
                {schedule.currentIstDate} {schedule.currentIstTime} ·{' '}
                {schedule.isTradingDay
                  ? 'Exchange Trading Day'
                  : schedule.holidayName
                    ? `Holiday (${schedule.holidayName})`
                    : 'Exchange Closed (Weekend)'}
              </span>
            </div>

            <div className="grid gap-4 md:grid-cols-3 text-xs">
              {schedule.slots.map((slot) => (
                <div
                  key={slot.reportType}
                  className="rounded-xl border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-4 space-y-1.5"
                >
                  <div className="font-semibold text-white">{slot.label}</div>
                  <div className="text-emerald-400 ts-tabular">{slot.istTime}</div>
                  <div className="text-[var(--ts-text-muted)]">{slot.frequency}</div>
                  <div className="border-t border-[var(--ts-border-subtle)] pt-2 text-[11px] text-[var(--ts-text-subtle)] ts-tabular">
                    Last Run: {slot.lastRunIstDate ?? 'Not yet run'} · Status: {slot.lastJobStatus}
                  </div>
                </div>
              ))}
            </div>
          </GlassCard>

          <GlassCard padding="md" className="space-y-3">
            <h3 className="text-sm font-semibold text-white">Recent Scheduled Job Execution History</h3>
            {schedule.recentJobs.length === 0 ? (
              <EmptyState
                title="No scheduled executions recorded yet"
                description="Scheduled jobs log execution status, holiday skips, and retry tracking here once triggered."
              />
            ) : (
              <div className="overflow-x-auto rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)]">
                <table className="w-full min-w-[580px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--ts-border-subtle)] text-[var(--ts-text-muted)]">
                      <th scope="col" className="px-4 py-2.5">Job Key</th>
                      <th scope="col" className="px-4 py-2.5">Scheduled IST</th>
                      <th scope="col" className="px-4 py-2.5">Status</th>
                      <th scope="col" className="px-4 py-2.5 text-right">Attempts</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--ts-border-subtle)] ts-tabular">
                    {schedule.recentJobs.map((job) => (
                      <tr key={job.id}>
                        <td className="px-4 py-2.5 font-medium text-white">{job.jobKey}</td>
                        <td className="px-4 py-2.5 text-[var(--ts-text-secondary)]">{job.scheduledForIst}</td>
                        <td className="px-4 py-2.5 text-slate-200">
                          {job.status}
                          {job.lastErrorMessage ? ` (${job.lastErrorMessage})` : ''}
                        </td>
                        <td className="px-4 py-2.5 text-right text-[var(--ts-text-muted)]">
                          {job.attemptCount} / {job.maxAttempts}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </GlassCard>
        </div>
      )}
    </ResponsiveContainer>
  );
}
