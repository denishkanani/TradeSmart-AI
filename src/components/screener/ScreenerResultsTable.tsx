import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BookmarkPlus,
  CandlestickChart,
  ChevronLeft,
  ChevronRight,
  Columns,
  Download,
  GitCompare,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  ExchangeCode,
  ScreenerRunResponseDto,
  ScreenerSortFieldDto,
  ScreenerStockResultDto,
} from '../../types/foundation';
import { formatInrAmount } from '../../utils/dashboardModel';
import { formatIstTimestamp } from '../../utils/marketStatus';
import { buildVerifiedScreenerCsv, triggerCsvDownload } from '../../utils/screenerCsv';
import {
  EmptyState,
  ErrorState,
  GlassCard,
  LoadingSkeleton,
  PrimaryButton,
  SecondaryButton,
} from '../ui';

type ToggleableColumnKey =
  | 'volume'
  | 'marketCap'
  | 'technical'
  | 'source'
  | 'updated';

const COLUMN_OPTIONS: Array<{ key: ToggleableColumnKey; label: string }> = [
  { key: 'volume', label: 'Volume' },
  { key: 'marketCap', label: 'Market Cap' },
  { key: 'technical', label: 'Technical Metrics (Calculated)' },
  { key: 'source', label: 'Data Source' },
  { key: 'updated', label: 'Last Updated (IST)' },
];

function formatCompactIndianVolume(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return 'Unavailable';
  if (value >= 10_000_000) return `${(value / 10_000_000).toFixed(2)} Cr`;
  if (value >= 100_000) return `${(value / 100_000).toFixed(2)} L`;
  return value.toLocaleString('en-IN');
}

function formatMarketCapCr(marketCapInr: number | null | undefined): string {
  if (marketCapInr === null || marketCapInr === undefined || !Number.isFinite(marketCapInr)) {
    return 'Unavailable';
  }
  const cr = marketCapInr / 10_000_000;
  return `₹${cr.toLocaleString('en-IN', { maximumFractionDigits: 1 })} Cr`;
}

export interface ScreenerResultsTableProps {
  result: ScreenerRunResponseDto | null;
  loading: boolean;
  error: string | null;
  sortBy: ScreenerSortFieldDto;
  sortDir: 'asc' | 'desc';
  onSortChange: (field: ScreenerSortFieldDto) => void;
  page: number;
  onPageChange: (nextPage: number) => void;
  selectedForCompare: Array<{ exchange: ExchangeCode; symbol: string }>;
  maxCompareLimit: number;
  onToggleCompareStock: (exchange: ExchangeCode, symbol: string) => void;
  onOpenCompareSelected: () => void;
  onOpenStockChart: (exchange: ExchangeCode, symbol: string) => void;
  onAddToWatchlist: (exchange: ExchangeCode, symbol: string) => void;
  onRetry: () => void;
}

export function ScreenerResultsTable({
  result,
  loading,
  error,
  sortBy,
  sortDir,
  onSortChange,
  page,
  onPageChange,
  selectedForCompare,
  maxCompareLimit,
  onToggleCompareStock,
  onOpenCompareSelected,
  onOpenStockChart,
  onAddToWatchlist,
  onRetry,
}: ScreenerResultsTableProps) {
  const [tableSearch, setTableSearch] = useState('');
  const [showColumnMenu, setShowColumnMenu] = useState(false);
  const [visibleCols, setVisibleCols] = useState<Record<ToggleableColumnKey, boolean>>({
    volume: true,
    marketCap: true,
    technical: true,
    source: true,
    updated: true,
  });

  const selectedKeys = useMemo(
    () => new Set(selectedForCompare.map((s) => `${s.exchange}:${s.symbol}`)),
    [selectedForCompare],
  );

  const displayedRows = useMemo(() => {
    const items = result?.items ?? [];
    const q = tableSearch.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (row) =>
        row.symbol.toLowerCase().includes(q) ||
        row.companyName.toLowerCase().includes(q) ||
        row.exchange.toLowerCase().includes(q) ||
        (row.sector?.toLowerCase().includes(q) ?? false),
    );
  }, [result?.items, tableSearch]);

  const toggleColumn = (key: ToggleableColumnKey) => {
    setVisibleCols((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleExportCsv = () => {
    if (!result || displayedRows.length === 0) return;
    const csv = buildVerifiedScreenerCsv(result, displayedRows);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerCsvDownload(csv, `tradesmart-screener-verified-${stamp}.csv`);
  };

  const renderSortIcon = (field: ScreenerSortFieldDto) => {
    if (sortBy !== field) {
      return <ArrowUpDown className="h-3 w-3 opacity-50" aria-hidden="true" />;
    }
    return sortDir === 'asc' ? (
      <ArrowUp className="h-3 w-3 text-emerald-400" aria-hidden="true" />
    ) : (
      <ArrowDown className="h-3 w-3 text-emerald-400" aria-hidden="true" />
    );
  };

  return (
    <GlassCard padding="md" className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-white">Screener Results</h2>
          {result && (
            <span className="rounded border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] px-2 py-0.5 text-[11px] text-[var(--ts-text-secondary)] ts-tabular">
              {result.pagination.totalMatched} matched / {result.pagination.totalCandidatesEvaluated} evaluated
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[180px] flex-1 sm:flex-initial">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ts-text-muted)]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={tableSearch}
              onChange={(e) => setTableSearch(e.target.value)}
              placeholder="Filter displayed rows..."
              aria-label="Search within screener results"
              className="w-full rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] py-1.5 pl-8 pr-3 text-xs text-white placeholder:text-[var(--ts-text-muted)] focus:border-emerald-500/60 focus:outline-none"
            />
          </div>

          <div className="relative">
            <SecondaryButton
              size="sm"
              leftIcon={<Columns className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() => setShowColumnMenu((prev) => !prev)}
            >
              Columns
            </SecondaryButton>
            {showColumnMenu && (
              <div className="absolute right-0 z-20 mt-1.5 w-56 rounded-lg border border-[var(--ts-border-subtle)] bg-[#0f1623] p-2.5 shadow-xl">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--ts-text-muted)]">
                  Optional Columns
                </p>
                <div className="space-y-1.5">
                  {COLUMN_OPTIONS.map((opt) => (
                    <label
                      key={opt.key}
                      className="flex cursor-pointer items-center gap-2 text-xs text-slate-200 hover:text-white"
                    >
                      <input
                        type="checkbox"
                        checked={visibleCols[opt.key]}
                        onChange={() => toggleColumn(opt.key)}
                        className="rounded border-slate-600 bg-slate-900 text-emerald-500 focus:ring-emerald-500"
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>

          <SecondaryButton
            size="sm"
            disabled={selectedForCompare.length < 2}
            leftIcon={<GitCompare className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={onOpenCompareSelected}
          >
            Compare ({selectedForCompare.length}/{maxCompareLimit})
          </SecondaryButton>

          <SecondaryButton
            size="sm"
            disabled={!result || displayedRows.length === 0}
            leftIcon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={handleExportCsv}
          >
            Export CSV
          </SecondaryButton>
        </div>
      </div>

      {error && (
        <ErrorState
          title="Unable to run stock screen"
          message={error}
          onRetry={onRetry}
        />
      )}

      {loading ? (
        <LoadingSkeleton variant="table" rows={6} />
      ) : !result ? (
        <EmptyState
          icon={<SlidersHorizontal className="h-6 w-6" aria-hidden="true" />}
          title="Ready to screen NSE & BSE stocks"
          description="Select a prebuilt screen or configure verified filters above and click Apply Filters."
        />
      ) : !result.feedStatus.configured ? (
        <EmptyState
          icon={<SlidersHorizontal className="h-6 w-6" aria-hidden="true" />}
          title="Market data provider is not configured"
          description={result.feedStatus.message}
          action={
            <SecondaryButton size="sm" onClick={onRetry}>
              Recheck Provider
            </SecondaryButton>
          }
        />
      ) : displayedRows.length === 0 ? (
        <EmptyState
          icon={<SlidersHorizontal className="h-6 w-6" aria-hidden="true" />}
          title="No verified stocks match the active criteria"
          description={
            result.dataLimitations.length > 0
              ? result.dataLimitations[0]
              : 'Try broadening your threshold ranges, switching match logic from AND to OR, or clearing filters.'
          }
        />
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)]">
            <table className="w-full min-w-[780px] text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--ts-border-subtle)] text-[11px] uppercase tracking-wider text-[var(--ts-text-muted)]">
                  <th scope="col" className="w-9 px-3 py-2.5 text-center">
                    <span className="sr-only">Compare</span>
                  </th>
                  <th scope="col" className="px-3 py-2.5">
                    <button
                      type="button"
                      onClick={() => onSortChange('companyName')}
                      className="inline-flex items-center gap-1 hover:text-white"
                    >
                      Company / Symbol {renderSortIcon('companyName')}
                    </button>
                  </th>
                  <th scope="col" className="px-3 py-2.5">
                    <button
                      type="button"
                      onClick={() => onSortChange('exchange')}
                      className="inline-flex items-center gap-1 hover:text-white"
                    >
                      Exchange {renderSortIcon('exchange')}
                    </button>
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => onSortChange('lastPrice')}
                      className="inline-flex items-center justify-end gap-1 hover:text-white"
                    >
                      Last Price {renderSortIcon('lastPrice')}
                    </button>
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => onSortChange('changePercent')}
                      className="inline-flex items-center justify-end gap-1 hover:text-white"
                    >
                      Change % {renderSortIcon('changePercent')}
                    </button>
                  </th>
                  {visibleCols.volume && (
                    <th scope="col" className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => onSortChange('volume')}
                        className="inline-flex items-center justify-end gap-1 hover:text-white"
                      >
                        Volume {renderSortIcon('volume')}
                      </button>
                    </th>
                  )}
                  {visibleCols.marketCap && (
                    <th scope="col" className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => onSortChange('marketCap')}
                        className="inline-flex items-center justify-end gap-1 hover:text-white"
                      >
                        Market Cap {renderSortIcon('marketCap')}
                      </button>
                    </th>
                  )}
                  {visibleCols.technical && (
                    <th scope="col" className="px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => onSortChange('rsi14')}
                        className="inline-flex items-center gap-1 hover:text-white"
                      >
                        Technical (Calculated) {renderSortIcon('rsi14')}
                      </button>
                    </th>
                  )}
                  {visibleCols.source && (
                    <th scope="col" className="px-3 py-2.5">
                      Data Source
                    </th>
                  )}
                  {visibleCols.updated && (
                    <th scope="col" className="px-3 py-2.5 text-right">
                      Last Updated
                    </th>
                  )}
                  <th scope="col" className="px-3 py-2.5 text-right">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ts-border-subtle)]">
                {displayedRows.map((row: ScreenerStockResultDto) => {
                  const isSelected = selectedKeys.has(row.instrumentId);
                  const compareDisabled =
                    !isSelected && selectedForCompare.length >= maxCompareLimit;
                  const pct = row.market.changePercent;
                  const pctClass =
                    pct === null
                      ? 'text-[var(--ts-text-muted)]'
                      : pct > 0
                        ? 'text-emerald-400'
                        : pct < 0
                          ? 'text-rose-400'
                          : 'text-slate-300';
                  const updatedAt =
                    row.provenance.exchangeTimestamp ?? row.provenance.marketTimestamp;

                  return (
                    <tr
                      key={row.instrumentId}
                      className="transition-colors hover:bg-white/[0.02]"
                    >
                      <td className="px-3 py-2.5 text-center">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          disabled={compareDisabled}
                          aria-label={`Select ${row.exchange}:${row.symbol} for comparison`}
                          onChange={() => onToggleCompareStock(row.exchange, row.symbol)}
                          className="rounded border-slate-600 bg-slate-900 text-emerald-500 focus:ring-emerald-500 disabled:opacity-40"
                        />
                      </td>
                      <td className="px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => onOpenStockChart(row.exchange, row.symbol)}
                          className="text-left group"
                        >
                          <div className="font-semibold text-white group-hover:text-emerald-300 transition-colors">
                            {row.symbol}
                          </div>
                          <div className="max-w-[200px] truncate text-[11px] text-[var(--ts-text-muted)]">
                            {row.companyName}
                            {row.sector ? ` · ${row.sector}` : ''}
                          </div>
                        </button>
                      </td>
                      <td className="px-3 py-2.5 font-medium text-emerald-400">{row.exchange}</td>
                      <td className="px-3 py-2.5 text-right font-medium text-white ts-tabular">
                        {row.market.lastPrice !== null
                          ? formatInrAmount(row.market.lastPrice)
                          : 'Unavailable'}
                      </td>
                      <td className={`px-3 py-2.5 text-right font-semibold ts-tabular ${pctClass}`}>
                        {pct !== null ? `${pct > 0 ? '+' : ''}${pct.toFixed(2)}%` : 'Unavailable'}
                      </td>
                      {visibleCols.volume && (
                        <td className="px-3 py-2.5 text-right text-slate-200 ts-tabular">
                          {formatCompactIndianVolume(row.market.volume)}
                        </td>
                      )}
                      {visibleCols.marketCap && (
                        <td className="px-3 py-2.5 text-right text-[var(--ts-text-secondary)] ts-tabular">
                          {formatMarketCapCr(row.fundamentals?.marketCapInr)}
                        </td>
                      )}
                      {visibleCols.technical && (
                        <td className="px-3 py-2.5">
                          {row.technical ? (
                            <div className="flex flex-wrap items-center gap-1 text-[11px] ts-tabular">
                              <span className="rounded border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-surface)] px-1.5 py-0.5 text-slate-200">
                                RSI {row.technical.rsi14 !== null ? row.technical.rsi14.toFixed(1) : '—'}
                              </span>
                              {row.technical.macdStatus !== 'UNAVAILABLE' && (
                                <span
                                  className={`rounded border px-1.5 py-0.5 ${
                                    row.technical.macdStatus === 'BULLISH'
                                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                                      : row.technical.macdStatus === 'BEARISH'
                                        ? 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                                        : 'border-slate-600/40 bg-slate-700/30 text-slate-300'
                                  }`}
                                >
                                  MACD {row.technical.macdStatus}
                                </span>
                              )}
                              {row.technical.smaCrossover !== 'UNAVAILABLE' && (
                                <span className="rounded border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 text-sky-300">
                                  SMA {row.technical.smaCrossover.replace('_', ' ')}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-[11px] text-[var(--ts-text-muted)]">
                              Unavailable
                            </span>
                          )}
                        </td>
                      )}
                      {visibleCols.source && (
                        <td className="px-3 py-2.5 text-[11px]">
                          <div className="text-slate-200">{row.provenance.sourceName}</div>
                          <div className="text-[var(--ts-text-muted)]">
                            {row.provenance.feedMode} · {row.freshness}
                          </div>
                        </td>
                      )}
                      {visibleCols.updated && (
                        <td className="px-3 py-2.5 text-right text-[11px] text-[var(--ts-text-muted)] ts-tabular">
                          {formatIstTimestamp(updatedAt)}
                        </td>
                      )}
                      <td className="px-3 py-2.5 text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            aria-label={`Open chart for ${row.exchange}:${row.symbol}`}
                            title="Open Chart"
                            onClick={() => onOpenStockChart(row.exchange, row.symbol)}
                            className="rounded p-1.5 text-emerald-400 hover:bg-emerald-500/10 hover:text-emerald-300"
                          >
                            <CandlestickChart className="h-4 w-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Add ${row.exchange}:${row.symbol} to Watchlist`}
                            title="Add to Watchlist"
                            onClick={() => onAddToWatchlist(row.exchange, row.symbol)}
                            className="rounded p-1.5 text-sky-400 hover:bg-sky-500/10 hover:text-sky-300"
                          >
                            <BookmarkPlus className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {result.pagination.totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ts-text-muted)]">
              <span className="ts-tabular">
                Page <strong className="text-white">{page}</strong> of{' '}
                <strong className="text-white">{result.pagination.totalPages}</strong> (
                {result.pagination.totalMatched} matched)
              </span>
              <div className="flex items-center gap-1.5">
                <SecondaryButton
                  size="sm"
                  disabled={page <= 1}
                  leftIcon={<ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />}
                  onClick={() => onPageChange(page - 1)}
                >
                  Previous
                </SecondaryButton>
                <PrimaryButton
                  size="sm"
                  disabled={page >= result.pagination.totalPages}
                  rightIcon={<ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />}
                  onClick={() => onPageChange(page + 1)}
                >
                  Next
                </PrimaryButton>
              </div>
            </div>
          )}
        </>
      )}
    </GlassCard>
  );
}
