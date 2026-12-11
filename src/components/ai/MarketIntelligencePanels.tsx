/**
 * @fileoverview Phase 8 AI Market Overview, Daily Market Summary, Market Trend Intelligence,
 * Deterministic Intelligence Feed, AI Provider Status, and News Intelligence UI panels.
 */

import {
  Activity,
  AlertTriangle,
  BarChart3,
  Clock,
  ExternalLink,
  Newspaper,
  Radio,
  RefreshCw,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type {
  AiServiceStatusDto,
  DailyMarketSummaryDto,
  ExchangeCode,
  MarketIntelligenceFeedResponseDto,
  MarketTrendAnalysisDto,
  MarketTrendHorizonBlockDto,
  NewsIntelligenceResponseDto,
} from '../../types/foundation';
import { GlassCard } from '../ui/GlassCard';
import { EvidenceDrawer } from './EvidenceDrawer';

function formatInr(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return 'Unavailable';
  return value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatPct(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return 'Unavailable';
  return `${value >= 0 ? '+' : ''}${value.toFixed(2)}%`;
}

function sessionBadgeColor(phase: string): string {
  switch (phase) {
    case 'REGULAR_SESSION':
      return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300';
    case 'PRE_MARKET':
    case 'POST_MARKET':
      return 'border-amber-500/40 bg-amber-500/15 text-amber-300';
    default:
      return 'border-slate-600 bg-slate-800 text-slate-300';
  }
}

function trendBadgeStyle(direction: MarketTrendHorizonBlockDto['direction']): string {
  switch (direction) {
    case 'UPTREND_BIAS':
      return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300';
    case 'DOWNTREND_BIAS':
      return 'border-rose-500/40 bg-rose-500/15 text-rose-300';
    case 'SIDEWAYS_CONSOLIDATION':
      return 'border-amber-500/40 bg-amber-500/15 text-amber-300';
    default:
      return 'border-slate-600 bg-slate-800 text-slate-300';
  }
}

export function AiProviderStatusBar({
  status,
  loading,
}: {
  status: AiServiceStatusDto | null;
  loading: boolean;
}) {
  if (loading && !status) {
    return (
      <div className="grid gap-3 md:grid-cols-3">
        {[1, 2, 3].map((k) => (
          <div
            key={k}
            className="h-20 animate-pulse rounded-xl border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)]"
          />
        ))}
      </div>
    );
  }
  if (!status) return null;

  return (
    <div className="grid gap-3 md:grid-cols-3">
      <GlassCard padding="sm" className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--ts-text-muted)]">
            AI Research Provider
          </span>
          <span
            className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${
              status.aiProvider.configured
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
            }`}
          >
            {status.aiProvider.configured ? 'CONFIGURED' : 'NOT CONFIGURED'}
          </span>
        </div>
        <p className="text-xs font-semibold text-white">{status.aiProvider.displayName}</p>
        <p className="text-[11px] text-[var(--ts-text-secondary)]">
          Model: <span className="font-mono text-slate-200">{status.aiProvider.modelId}</span>
        </p>
      </GlassCard>

      <GlassCard padding="sm" className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--ts-text-muted)]">
            Fundamental Data Feed
          </span>
          <span
            className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${
              status.fundamentalProvider.configured
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
            }`}
          >
            {status.fundamentalProvider.configured ? 'CONNECTED' : 'NOT CONNECTED'}
          </span>
        </div>
        <p className="text-xs font-semibold text-white">
          {status.fundamentalProvider.providerName ?? 'No Fundamental Feed Connected'}
        </p>
        <p className="line-clamp-2 text-[11px] text-[var(--ts-text-secondary)]">
          {status.fundamentalProvider.configured
            ? 'Verified ratios available for AI research.'
            : 'Fundamental metrics stay strictly unavailable and are never estimated.'}
        </p>
      </GlassCard>

      <GlassCard padding="sm" className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--ts-text-muted)]">
            News Intelligence Feed
          </span>
          <span
            className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${
              status.newsProvider.configured
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
            }`}
          >
            {status.newsProvider.configured ? 'CONNECTED' : 'NOT CONNECTED'}
          </span>
        </div>
        <p className="text-xs font-semibold text-white">{status.newsProvider.displayName}</p>
        <p className="line-clamp-2 text-[11px] text-[var(--ts-text-secondary)]">
          {status.newsProvider.configured
            ? 'Verified news articles available for AI summarization.'
            : 'Zero fabricated headlines or unauthorized scraping.'}
        </p>
      </GlassCard>
    </div>
  );
}

export function DailyMarketSummaryPanel({
  summary,
  loading,
  error,
  onRetry,
}: {
  summary: DailyMarketSummaryDto | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  if (loading && !summary) {
    return (
      <GlassCard padding="md" className="space-y-3">
        <div className="h-5 w-56 animate-pulse rounded bg-slate-800" />
        <div className="h-16 animate-pulse rounded bg-slate-800/70" />
        <div className="grid gap-3 md:grid-cols-3">
          {[1, 2, 3].map((k) => (
            <div key={k} className="h-24 animate-pulse rounded-lg bg-slate-800/60" />
          ))}
        </div>
      </GlassCard>
    );
  }

  if (error) {
    return (
      <GlassCard padding="md" className="space-y-3 border-rose-500/30">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-rose-300">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            <span className="text-sm font-semibold">Unable to load Daily Market Summary</span>
          </div>
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </button>
        </div>
        <p className="text-xs text-rose-200/90">{error}</p>
      </GlassCard>
    );
  }

  if (!summary) return null;

  const benchmarkCards = [
    { label: 'NIFTY 50', data: summary.indicesOverview.nifty50 },
    { label: 'SENSEX', data: summary.indicesOverview.sensex },
    { label: 'BANK NIFTY', data: summary.indicesOverview.bankNifty },
  ];

  return (
    <GlassCard padding="md" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Activity className="h-4 w-4 text-sky-400" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-white">Daily Indian Market Summary</h2>
            <span
              className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${sessionBadgeColor(summary.sessionPhase)}`}
            >
              {summary.sessionPhase.replace(/_/g, ' ')}
            </span>
            {summary.providerMeta.cached && (
              <span className="rounded border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium text-sky-300">
                Cached
              </span>
            )}
          </div>
          <p className="text-xs font-medium text-slate-200">{summary.headline}</p>
        </div>
        <div className="flex items-center gap-1.5 text-[11px] text-[var(--ts-text-muted)]">
          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="ts-tabular">IST: {summary.istTimestamp}</span>
        </div>
      </div>

      {summary.status === 'AI_NOT_CONFIGURED' && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
          <strong>AI Provider Not Configured:</strong> Server-side AI credentials are not active, so
          AI narrative synthesis is disabled. TradeSmart AI never displays fabricated AI market
          commentary.
        </div>
      )}

      {summary.status === 'INSUFFICIENT_DATA' && (
        <div className="rounded-lg border border-slate-600/60 bg-slate-800/50 p-3 text-xs text-slate-200">
          <strong>Insufficient Verified Market Data:</strong> Connect a verified NSE/BSE market data
          provider to populate index levels and AI market summaries.
        </div>
      )}

      <p className="text-xs leading-relaxed text-[var(--ts-text-secondary)]">
        {summary.executiveOverview}
      </p>

      {/* Benchmark Index Cards */}
      <div className="grid gap-3 md:grid-cols-3">
        {benchmarkCards.map(({ label, data }) => (
          <div
            key={label}
            className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3"
          >
            <div className="flex items-center justify-between text-[11px] text-[var(--ts-text-muted)]">
              <span className="font-semibold text-white">{label}</span>
              <span>{data?.exchange ?? 'NSE/BSE'}</span>
            </div>
            {data && data.lastPrice !== null ? (
              <>
                <div className="mt-1.5 flex items-baseline gap-2">
                  <span className="ts-tabular text-base font-bold text-white">
                    {formatInr(data.lastPrice)}
                  </span>
                  <span
                    className={`ts-tabular text-xs font-semibold ${
                      (data.changePercent ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {formatPct(data.changePercent)}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-[var(--ts-text-secondary)]">
                  {data.observation}
                </p>
              </>
            ) : (
              <p className="mt-2 text-xs text-[var(--ts-text-muted)]">
                Benchmark snapshot unavailable
              </p>
            )}
          </div>
        ))}
      </div>

      {/* Market Context Grid */}
      <div className="grid gap-3 sm:grid-cols-2">
        {[
          { title: 'Market Breadth Context', value: summary.marketBreadthContext },
          { title: 'Sector Performance Context', value: summary.sectorPerformanceContext },
          { title: 'Trading Volume Context', value: summary.volumeContext },
          { title: 'Volatility Context', value: summary.volatilityContext },
        ].map((item) => (
          <div
            key={item.title}
            className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3"
          >
            <h3 className="text-[11px] font-semibold uppercase tracking-wide text-[var(--ts-text-muted)]">
              {item.title}
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[var(--ts-text-secondary)]">
              {item.value}
            </p>
          </div>
        ))}
      </div>

      {summary.keyTechnicalMovements.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-xs font-semibold text-white">Observed Technical Movements</h3>
          <div className="grid gap-2 md:grid-cols-2">
            {summary.keyTechnicalMovements.map((mv, idx) => (
              <div
                key={`${mv.title}-${idx}`}
                className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3 text-xs"
              >
                <p className="font-semibold text-white">{mv.title}</p>
                <p className="mt-1 text-[var(--ts-text-secondary)]">{mv.detail}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {summary.dataLimitations.length > 0 && (
        <div className="rounded-lg border border-amber-500/25 bg-amber-500/5 p-3">
          <h3 className="text-[11px] font-semibold uppercase tracking-wide text-amber-300">
            Data Limitations & Coverage Disclosures
          </h3>
          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-amber-100/90">
            {summary.dataLimitations.map((lim, idx) => (
              <li key={idx}>{lim}</li>
            ))}
          </ul>
        </div>
      )}

      <EvidenceDrawer evidenceSources={summary.evidenceSources} />
    </GlassCard>
  );
}

export function MarketTrendIntelligencePanel({
  trends,
  loading,
}: {
  trends: MarketTrendAnalysisDto | null;
  loading: boolean;
}) {
  if (loading && !trends) {
    return (
      <GlassCard padding="md" className="space-y-3">
        <div className="h-5 w-48 animate-pulse rounded bg-slate-800" />
        <div className="grid gap-3 md:grid-cols-3">
          {[1, 2, 3].map((k) => (
            <div key={k} className="h-28 animate-pulse rounded-lg bg-slate-800/60" />
          ))}
        </div>
      </GlassCard>
    );
  }
  if (!trends) return null;

  const horizons: Array<{ title: string; block: MarketTrendHorizonBlockDto }> = [
    { title: 'Short-Term Trend', block: trends.trends.shortTerm },
    { title: 'Medium-Term Trend', block: trends.trends.mediumTerm },
    { title: 'Long-Term Trend', block: trends.trends.longTerm },
  ];

  return (
    <GlassCard padding="md" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-indigo-400" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-white">Market Trend Intelligence</h2>
          <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-medium text-[var(--ts-text-secondary)]">
            Scope: {trends.exchangeScope}
          </span>
        </div>
        <span className="ts-tabular text-[11px] text-[var(--ts-text-muted)]">
          Generated: {new Date(trends.providerMeta.generatedAt).toLocaleString('en-IN')}
        </span>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        {horizons.map(({ title, block }) => (
          <div
            key={block.horizon}
            className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white">{title}</span>
              <span
                className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${trendBadgeStyle(block.direction)}`}
              >
                {block.direction.replace(/_/g, ' ')}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-[var(--ts-text-muted)]">
              Strength: <strong className="text-slate-200">{block.strength.replace(/_/g, ' ')}</strong>
            </p>
            <p className="mt-2 text-xs leading-relaxed text-[var(--ts-text-secondary)]">
              {block.explanation}
            </p>
          </div>
        ))}
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        {[
          { label: 'Momentum', text: trends.momentumContext },
          { label: 'Volatility', text: trends.volatilityContext },
          { label: 'Volume Behavior', text: trends.volumeBehavior },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3 text-xs"
          >
            <p className="font-semibold text-white">{item.label}</p>
            <p className="mt-1 text-[var(--ts-text-secondary)]">{item.text}</p>
          </div>
        ))}
      </div>

      {trends.technicalLevels.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-xs font-semibold text-white">Verified Technical Reference Levels</h3>
          <div className="overflow-x-auto rounded-lg border border-[var(--ts-border-subtle)]">
            <table className="w-full min-w-[480px] text-left text-xs">
              <thead className="bg-[var(--ts-bg-elevated)] text-[11px] text-[var(--ts-text-muted)]">
                <tr>
                  <th className="px-3 py-2 font-medium">Instrument</th>
                  <th className="px-3 py-2 font-medium">Type</th>
                  <th className="px-3 py-2 text-right font-medium">Level (INR)</th>
                  <th className="px-3 py-2 font-medium">Evidence Basis</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ts-border-subtle)]">
                {trends.technicalLevels.map((lvl, idx) => (
                  <tr key={`${lvl.instrumentId}-${idx}`}>
                    <td className="px-3 py-2 font-semibold text-white">{lvl.instrumentId}</td>
                    <td className="px-3 py-2 text-[var(--ts-text-secondary)]">
                      {lvl.levelType.replace(/_/g, ' ')}
                    </td>
                    <td className="ts-tabular px-3 py-2 text-right font-semibold text-sky-300">
                      ₹{formatInr(lvl.value)}
                    </td>
                    <td className="px-3 py-2 text-[var(--ts-text-secondary)]">{lvl.basis}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <EvidenceDrawer title="Trend Analysis Evidence Sources" evidenceSources={trends.evidenceSources} />
    </GlassCard>
  );
}

export function IntelligenceFeedPanel({
  feed,
  loading,
  onResearchStock,
}: {
  feed: MarketIntelligenceFeedResponseDto | null;
  loading: boolean;
  onResearchStock: (exchange: ExchangeCode, symbol: string) => void;
}) {
  if (loading && !feed) {
    return (
      <GlassCard padding="md" className="space-y-2">
        <div className="h-5 w-48 animate-pulse rounded bg-slate-800" />
        <div className="h-24 animate-pulse rounded bg-slate-800/60" />
      </GlassCard>
    );
  }
  if (!feed) return null;

  return (
    <GlassCard padding="md" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Radio className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-white">Market Intelligence Feed</h2>
        </div>
        <span className="text-[11px] text-[var(--ts-text-muted)]">
          Deterministic research observations only — never trade instructions.
        </span>
      </div>

      {feed.items.length === 0 ? (
        <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-4 text-xs text-[var(--ts-text-secondary)]">
          {feed.message}
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {feed.items.map((item) => (
            <div
              key={item.id}
              className="flex flex-col justify-between gap-2 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3.5"
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                    {item.category.includes('DOWN') ? (
                      <TrendingDown className="h-3.5 w-3.5 text-rose-400" aria-hidden="true" />
                    ) : (
                      <TrendingUp className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                    )}
                    {item.symbol} ({item.exchange})
                  </span>
                  <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-medium text-sky-300">
                    {item.category.replace(/_/g, ' ')}
                  </span>
                </div>
                <p className="mt-1 text-xs font-medium text-slate-100">{item.headline}</p>
                <p className="mt-1 text-[11px] leading-relaxed text-[var(--ts-text-secondary)]">
                  {item.deterministicFact}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--ts-border-subtle)] pt-2 text-[10px] text-[var(--ts-text-muted)]">
                <span>
                  {item.feedMode} · {item.freshness}
                </span>
                <button
                  type="button"
                  onClick={() => onResearchStock(item.exchange, item.symbol)}
                  className="font-semibold text-emerald-400 hover:text-emerald-300"
                >
                  Open Stock Research →
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </GlassCard>
  );
}

export function NewsIntelligencePanel({
  news,
  loading,
}: {
  news: NewsIntelligenceResponseDto | null;
  loading: boolean;
}) {
  if (loading && !news) {
    return (
      <GlassCard padding="md" className="space-y-2">
        <div className="h-5 w-44 animate-pulse rounded bg-slate-800" />
        <div className="h-20 animate-pulse rounded bg-slate-800/60" />
      </GlassCard>
    );
  }
  if (!news) return null;

  return (
    <GlassCard padding="md" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Newspaper className="h-4 w-4 text-sky-400" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-white">Verified News & Event Intelligence</h2>
        </div>
        <span
          className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${
            news.providerConfigured
              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
              : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
          }`}
        >
          {news.providerConfigured ? news.providerName : 'Provider Not Connected'}
        </span>
      </div>

      {!news.providerConfigured ? (
        <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3.5 text-xs text-amber-100">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
          <div>
            <p className="font-semibold text-amber-200">News provider not connected</p>
            <p className="mt-0.5 text-amber-100/80">{news.message}</p>
          </div>
        </div>
      ) : (
        <>
          {news.aiDigest && (
            <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 p-3 text-xs text-sky-100">
              <p className="font-semibold text-white">AI Verified News Digest</p>
              <p className="mt-1 leading-relaxed">{news.aiDigest.summary}</p>
              {news.aiDigest.keyThemes.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {news.aiDigest.keyThemes.map((t, idx) => (
                    <span
                      key={idx}
                      className="rounded bg-sky-500/20 px-2 py-0.5 text-[11px] text-sky-200"
                    >
                      {t}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {news.articles.length === 0 ? (
            <p className="text-xs text-[var(--ts-text-muted)]">{news.message}</p>
          ) : (
            <div className="space-y-2.5">
              {news.articles.map((art) => (
                <div
                  key={art.id}
                  className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <a
                      href={art.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-white hover:text-sky-300"
                    >
                      {art.headline}
                      <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                    </a>
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-[var(--ts-text-secondary)]">
                      {art.freshness}
                    </span>
                  </div>
                  <p className="mt-1 text-[var(--ts-text-secondary)]">{art.summary}</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[10px] text-[var(--ts-text-muted)]">
                    <span>Source: {art.sourceName}</span>
                    <span className="ts-tabular">Published: {art.publishedAt}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </GlassCard>
  );
}
