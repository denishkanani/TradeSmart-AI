/**
 * @fileoverview Chart Workspace Side Panel displaying verified Stock Details,
 * authenticated Watchlist integration, Technical Indicator summary, complete
 * MarketDataProvenance attribution, and always-accessible Risk Disclosure.
 */

import { Bookmark, Check, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import type { NavRouteId } from '../../config/navigation';
import type {
  ExchangeCode,
  FeedFreshness,
  HistoricalCandleSeriesDto,
  InstrumentDirectoryRecordDto,
  MarketDataProvenanceDto,
  NormalizedMarketQuoteDto,
  WatchlistWithItemsDto,
} from '../../types/foundation';
import { formatVolumeCompact } from '../../utils/chartDataTransform';
import { formatInrAmount } from '../../utils/dashboardModel';
import { formatIstTimestamp } from '../../utils/marketStatus';
import { PrimaryButton, SecondaryButton } from '../ui/Button';
import { GlassCard } from '../ui/GlassCard';
import { Select } from '../ui/Select';
import type { ChartInstrumentRef } from './chartTypes';
import type { IndicatorSummaryItem } from './computeWorkspaceIndicators';

export interface ChartSidePanelProps {
  instrument: ChartInstrumentRef;
  instrumentDetail: InstrumentDirectoryRecordDto | null;
  quote: NormalizedMarketQuoteDto | null;
  series: HistoricalCandleSeriesDto | null;
  indicatorSummaries: IndicatorSummaryItem[];
  isAuthenticated: boolean;
  watchlists: WatchlistWithItemsDto[];
  selectedWatchlistId: string;
  watchlistBusy: boolean;
  watchlistFeedback: string | null;
  watchlistError: string | null;
  onSelectWatchlistId: (id: string) => void;
  onAddCurrentToWatchlist: () => void;
  onRemoveCurrentFromWatchlist: (watchlistId: string, itemId: string) => void;
  onSelectInstrument: (exchange: ExchangeCode, symbol: string, companyName?: string | null) => void;
  onNavigate: (route: NavRouteId | 'login' | 'register') => void;
}

export function ChartSidePanel({
  instrument,
  instrumentDetail,
  quote,
  series,
  indicatorSummaries,
  isAuthenticated,
  watchlists,
  selectedWatchlistId,
  watchlistBusy,
  watchlistFeedback,
  watchlistError,
  onSelectWatchlistId,
  onAddCurrentToWatchlist,
  onRemoveCurrentFromWatchlist,
  onSelectInstrument,
  onNavigate,
}: ChartSidePanelProps) {
  const provenance: MarketDataProvenanceDto | null =
    series?.provenance ?? quote?.provenance ?? instrumentDetail?.provenance ?? null;
  const freshness: FeedFreshness =
    series?.freshness ?? quote?.freshness ?? (provenance ? 'DELAYED' : 'UNAVAILABLE');

  const activeWatchlist =
    watchlists.find((w) => w.id === selectedWatchlistId) ?? watchlists[0] ?? null;

  const matchingEntry = activeWatchlist?.items.find(
    (item) =>
      item.exchange === instrument.exchange &&
      item.symbol.toUpperCase() === instrument.symbol.toUpperCase(),
  );

  const latestCandle =
    series && series.candles.length > 0 ? series.candles[series.candles.length - 1] : null;

  const displayOpen = quote?.open ?? latestCandle?.open ?? null;
  const displayHigh = quote?.high ?? latestCandle?.high ?? null;
  const displayLow = quote?.low ?? latestCandle?.low ?? null;
  const displayPrevClose = quote?.previousClose ?? null;
  const displayVolume = quote?.volume ?? latestCandle?.volume ?? null;

  return (
    <aside aria-label="Chart details and provenance panel" className="space-y-4">
      {/* 1. Stock Details */}
      <GlassCard padding="md" className="space-y-3">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--ts-border-subtle)] pb-2">
          <h2 className="text-sm font-semibold text-white">Stock Details</h2>
          <span className="text-xs text-[var(--ts-text-muted)] ts-tabular">
            {instrument.exchange}:{instrument.symbol}
          </span>
        </div>

        <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
          <div>
            <dt className="text-[var(--ts-text-muted)]">Exchange</dt>
            <dd className="mt-0.5 font-medium text-white">{instrument.exchange}</dd>
          </div>
          <div>
            <dt className="text-[var(--ts-text-muted)]">Type</dt>
            <dd className="mt-0.5 font-medium text-white">
              {instrumentDetail?.instrumentType ?? quote?.instrumentType ?? instrument.instrumentType ?? 'Unavailable'}
            </dd>
          </div>
          <div>
            <dt className="text-[var(--ts-text-muted)]">Open</dt>
            <dd className="mt-0.5 font-medium text-white ts-tabular">{formatInrAmount(displayOpen)}</dd>
          </div>
          <div>
            <dt className="text-[var(--ts-text-muted)]">Prev Close</dt>
            <dd className="mt-0.5 font-medium text-white ts-tabular">{formatInrAmount(displayPrevClose)}</dd>
          </div>
          <div>
            <dt className="text-[var(--ts-text-muted)]">High</dt>
            <dd className="mt-0.5 font-medium text-emerald-300 ts-tabular">{formatInrAmount(displayHigh)}</dd>
          </div>
          <div>
            <dt className="text-[var(--ts-text-muted)]">Low</dt>
            <dd className="mt-0.5 font-medium text-rose-300 ts-tabular">{formatInrAmount(displayLow)}</dd>
          </div>
          <div>
            <dt className="text-[var(--ts-text-muted)]">Volume</dt>
            <dd className="mt-0.5 font-medium text-white ts-tabular">{formatVolumeCompact(displayVolume)}</dd>
          </div>
          <div>
            <dt className="text-[var(--ts-text-muted)]">ISIN</dt>
            <dd className="mt-0.5 font-medium text-white ts-tabular truncate">
              {instrumentDetail?.isin ?? instrument.isin ?? 'Unavailable'}
            </dd>
          </div>
        </dl>
      </GlassCard>

      {/* 2. Watchlist Integration */}
      <GlassCard padding="md" className="space-y-3">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--ts-border-subtle)] pb-2">
          <div className="flex items-center gap-1.5">
            <Bookmark className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-white">Watchlists</h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('watchlist')}
            className="text-xs font-medium text-emerald-400 hover:text-emerald-300"
          >
            Manage All
          </button>
        </div>

        {!isAuthenticated ? (
          <div className="space-y-2.5 text-xs text-[var(--ts-text-secondary)]">
            <p>Sign in to save {instrument.exchange}:{instrument.symbol} to your persistent watchlists and switch between tracked instruments.</p>
            <div className="flex flex-wrap gap-2">
              <PrimaryButton size="sm" onClick={() => onNavigate('login')}>
                Sign In
              </PrimaryButton>
              <SecondaryButton size="sm" onClick={() => onNavigate('register')}>
                Create Account
              </SecondaryButton>
            </div>
          </div>
        ) : watchlists.length === 0 ? (
          <div className="space-y-2 text-xs text-[var(--ts-text-secondary)]">
            <p>You have no saved watchlists yet.</p>
            <SecondaryButton size="sm" onClick={() => onNavigate('watchlist')}>
              Create Watchlist
            </SecondaryButton>
          </div>
        ) : (
          <div className="space-y-3">
            <Select
              aria-label="Select active watchlist"
              compact
              value={activeWatchlist?.id ?? ''}
              onChange={onSelectWatchlistId}
              options={watchlists.map((w) => ({
                value: w.id,
                label: `${w.name} (${w.items.length})`,
              }))}
            />

            {matchingEntry && activeWatchlist ? (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--ts-border-emerald)] bg-[var(--ts-color-primary-muted)] px-3 py-2 text-xs">
                <span className="inline-flex items-center gap-1.5 text-emerald-300">
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>In {activeWatchlist.name}</span>
                </span>
                <button
                  type="button"
                  disabled={watchlistBusy}
                  onClick={() => onRemoveCurrentFromWatchlist(activeWatchlist.id, matchingEntry.id)}
                  className="inline-flex items-center gap-1 text-rose-300 hover:text-rose-200 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Remove</span>
                </button>
              </div>
            ) : (
              <SecondaryButton
                size="sm"
                className="w-full"
                loading={watchlistBusy}
                leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={onAddCurrentToWatchlist}
              >
                Add {instrument.exchange}:{instrument.symbol}
              </SecondaryButton>
            )}

            {watchlistFeedback && (
              <p className="text-[11px] text-emerald-300">{watchlistFeedback}</p>
            )}
            {watchlistError && (
              <p className="text-[11px] text-rose-300">{watchlistError}</p>
            )}

            {activeWatchlist && activeWatchlist.items.length > 0 && (
              <div className="space-y-1">
                <p className="text-[11px] text-[var(--ts-text-muted)]">Watched Instruments</p>
                <ul className="max-h-48 divide-y divide-[var(--ts-border-subtle)] overflow-y-auto rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)]">
                  {activeWatchlist.items.map((item) => {
                    const active =
                      item.exchange === instrument.exchange &&
                      item.symbol.toUpperCase() === instrument.symbol.toUpperCase();
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() =>
                            onSelectInstrument(
                              item.exchange,
                              item.symbol,
                              item.quote?.companyName ?? null,
                            )
                          }
                          className={[
                            'flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors',
                            active
                              ? 'bg-[var(--ts-color-primary-muted)] text-white'
                              : 'text-[var(--ts-text-secondary)] hover:bg-[var(--ts-bg-surface)] hover:text-white',
                          ].join(' ')}
                        >
                          <span className="truncate font-medium">
                            {item.symbol}{' '}
                            <span className="font-normal text-emerald-400">{item.exchange}</span>
                          </span>
                          <span className="ts-tabular text-[11px] text-[var(--ts-text-muted)] shrink-0">
                            {item.quote && item.quote.lastPrice !== null
                              ? formatInrAmount(item.quote.lastPrice)
                              : 'Unavailable'}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>
        )}
      </GlassCard>

      {/* 3. Technical Indicator Summary */}
      <GlassCard padding="md" className="space-y-3">
        <div className="border-b border-[var(--ts-border-subtle)] pb-2">
          <h2 className="text-sm font-semibold text-white">Indicator Summary</h2>
          <p className="text-[11px] text-[var(--ts-text-muted)]">
            Descriptive historical math only — never buy/sell instructions.
          </p>
        </div>

        {indicatorSummaries.length === 0 ? (
          <p className="text-xs text-[var(--ts-text-muted)]">
            No indicators enabled. Use the Indicators menu above the chart to add SMA, EMA, VWAP, RSI, MACD, or Bollinger Bands.
          </p>
        ) : (
          <ul className="space-y-2.5 text-xs">
            {indicatorSummaries.map((item) => (
              <li
                key={item.id}
                className="space-y-1 border-b border-[var(--ts-border-subtle)] pb-2 last:border-b-0 last:pb-0"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-medium text-white">
                    <span
                      className="h-2 w-2 rounded-sm shrink-0"
                      style={{ backgroundColor: item.color }}
                      aria-hidden="true"
                    />
                    <span>{item.label}</span>
                  </span>
                  <span className="ts-tabular text-[var(--ts-text-secondary)] text-right">
                    {item.status === 'ok' ? item.latestText : 'Insufficient / Unavailable'}
                  </span>
                </div>
                {item.note && (
                  <p className="text-[11px] text-amber-300/90">{item.note}</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </GlassCard>

      {/* 4. Market Data Provenance */}
      <GlassCard padding="md" className="space-y-2.5">
        <div className="border-b border-[var(--ts-border-subtle)] pb-2">
          <h2 className="text-sm font-semibold text-white">Market Data Provenance</h2>
        </div>

        {provenance ? (
          <dl className="space-y-1.5 text-xs">
            <div className="flex justify-between gap-2">
              <dt className="text-[var(--ts-text-muted)]">Provider</dt>
              <dd className="font-medium text-white text-right">{provenance.sourceName}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[var(--ts-text-muted)]">Exchange</dt>
              <dd className="font-medium text-white">{instrument.exchange}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[var(--ts-text-muted)]">Feed Mode</dt>
              <dd className="font-medium text-white">
                {provenance.feedMode}
                {provenance.isLive
                  ? ' (Live)'
                  : provenance.isDelayed && provenance.delayMinutes
                    ? ` (${provenance.delayMinutes}m delay)`
                    : ''}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[var(--ts-text-muted)]">Availability</dt>
              <dd className="font-medium text-white">{freshness}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[var(--ts-text-muted)]">Source Time</dt>
              <dd className="ts-tabular text-slate-200 text-right">
                {formatIstTimestamp(provenance.sourceTimestamp ?? provenance.exchangeTimestamp ?? provenance.marketTimestamp)}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[var(--ts-text-muted)]">Received Time</dt>
              <dd className="ts-tabular text-slate-200 text-right">
                {formatIstTimestamp(provenance.receivedAt ?? provenance.fetchedAt)}
              </dd>
            </div>
            <p className="pt-1.5 text-[11px] leading-relaxed text-[var(--ts-text-subtle)] border-t border-[var(--ts-border-subtle)]">
              {provenance.disclaimer}
            </p>
          </dl>
        ) : (
          <p className="text-xs leading-relaxed text-[var(--ts-text-muted)]">
            No verified NSE/BSE market data provider is configured. Historical candles and quotes will appear with full
            source attribution once a licensed provider is connected.
          </p>
        )}

        <p className="text-[11px] text-[var(--ts-text-subtle)] border-t border-[var(--ts-border-subtle)] pt-2">
          Charting powered by{' '}
          <a
            href="https://www.tradingview.com/lightweight-charts/"
            target="_blank"
            rel="noreferrer"
            className="text-sky-400 hover:text-sky-300 underline"
          >
            TradingView Lightweight Charts
          </a>{' '}
          (Apache-2.0).
        </p>
      </GlassCard>

      {/* 5. Always-Accessible Risk Disclosure */}
      <GlassCard padding="md" className="space-y-2">
        <div className="flex items-center gap-1.5 text-amber-300">
          <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-white">Risk Disclosure</h2>
        </div>
        <p className="text-xs leading-relaxed text-[var(--ts-text-secondary)]">
          TradeSmart AI is a non-custodial market research platform and is not SEBI-registered as an Investment Adviser
          or Research Analyst. Charts, technical indicators, and user-drawn annotations are strictly informational and
          never constitute buy/sell advice or guaranteed outcomes.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('legal-trust')}
          className="text-xs font-medium text-emerald-400 hover:text-emerald-300"
        >
          Read Complete Legal &amp; Risk Disclosures →
        </button>
      </GlassCard>
    </aside>
  );
}
