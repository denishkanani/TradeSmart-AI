import React, { useEffect, useRef, useState } from 'react';
import {
  ColorType,
  CrosshairMode,
  LineSeries,
  LineStyle,
  createChart,
  type IChartApi,
} from 'lightweight-charts';
import {
  AlertTriangle,
  CandlestickChart,
  GitCompare,
  Plus,
  RefreshCw,
  X,
} from 'lucide-react';
import type {
  ComparisonPeriodDto,
  ExchangeCode,
  StockComparisonResponseDto,
  SubscriptionTier,
} from '../../types/foundation';
import { formatInrAmount } from '../../utils/dashboardModel';
import { formatIstTimestamp } from '../../utils/marketStatus';
import {
  EmptyState,
  ErrorState,
  GlassCard,
  LoadingSkeleton,
  PrimaryButton,
  SecondaryButton,
} from '../ui';

const SERIES_COLORS = ['#10b981', '#38bdf8', '#f59e0b', '#a855f7', '#fb7185'];

export interface StockComparisonWorkspaceProps {
  instruments: Array<{ exchange: ExchangeCode; symbol: string }>;
  onChangeInstruments: (next: Array<{ exchange: ExchangeCode; symbol: string }>) => void;
  period: ComparisonPeriodDto;
  onChangePeriod: (period: ComparisonPeriodDto) => void;
  maxInstruments: number;
  effectiveTier: SubscriptionTier;
  comparison: StockComparisonResponseDto | null;
  loading: boolean;
  error: string | null;
  onRunComparison: () => void;
  onOpenStockChart: (exchange: ExchangeCode, symbol: string) => void;
}

export function StockComparisonWorkspace({
  instruments,
  onChangeInstruments,
  period,
  onChangePeriod,
  maxInstruments,
  effectiveTier,
  comparison,
  loading,
  error,
  onRunComparison,
  onOpenStockChart,
}: StockComparisonWorkspaceProps) {
  const [symbolInput, setSymbolInput] = useState('');
  const [exchangeInput, setExchangeInput] = useState<ExchangeCode>('NSE');
  const [inputError, setInputError] = useState<string | null>(null);

  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const chartApiRef = useRef<IChartApi | null>(null);

  const handleAddInstrument = (e: React.FormEvent) => {
    e.preventDefault();
    setInputError(null);
    const clean = symbolInput.trim().toUpperCase();
    if (!/^[A-Z0-9._&-]{1,24}$/.test(clean)) {
      setInputError('Enter a valid NSE/BSE ticker symbol (e.g., TCS, INFY, RELIANCE).');
      return;
    }
    if (instruments.length >= maxInstruments) {
      setInputError(
        `Your ${effectiveTier} tier supports comparing up to ${maxInstruments} instruments side by side.`,
      );
      return;
    }
    const key = `${exchangeInput}:${clean}`;
    if (instruments.some((i) => `${i.exchange}:${i.symbol}` === key)) {
      setInputError(`${key} is already added to the comparison.`);
      return;
    }
    onChangeInstruments([...instruments, { exchange: exchangeInput, symbol: clean }]);
    setSymbolInput('');
  };

  const handleRemoveInstrument = (exchange: ExchangeCode, symbol: string) => {
    onChangeInstruments(
      instruments.filter((i) => !(i.exchange === exchange && i.symbol === symbol)),
    );
  };

  // Render TradingView Lightweight Charts multi-line normalized % comparison chart
  useEffect(() => {
    const container = chartContainerRef.current;
    if (!container) return;

    if (chartApiRef.current) {
      chartApiRef.current.remove();
      chartApiRef.current = null;
    }

    if (!comparison || comparison.normalizedSeries.length < 2) {
      return;
    }

    const availableItems = comparison.items.filter((item) => item.available);
    if (availableItems.length === 0) return;

    const chart = createChart(container, {
      width: Math.max(container.clientWidth, 280),
      height: 300,
      layout: {
        background: { type: ColorType.Solid, color: '#0c121e' },
        textColor: '#94a3b8',
        fontFamily: 'Inter, system-ui, sans-serif',
      },
      grid: {
        vertLines: { color: 'rgba(148, 163, 184, 0.08)' },
        horzLines: { color: 'rgba(148, 163, 184, 0.08)' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { style: LineStyle.Dashed, color: 'rgba(148, 163, 184, 0.4)' },
        horzLine: { style: LineStyle.Dashed, color: 'rgba(148, 163, 184, 0.4)' },
      },
      rightPriceScale: {
        borderColor: 'rgba(148, 163, 184, 0.16)',
      },
      timeScale: {
        borderColor: 'rgba(148, 163, 184, 0.16)',
        timeVisible: false,
      },
      localization: {
        priceFormatter: (val: number) => `${val > 0 ? '+' : ''}${val.toFixed(2)}%`,
      },
    });

    chartApiRef.current = chart;

    availableItems.forEach((item, index) => {
      const color = SERIES_COLORS[index % SERIES_COLORS.length];
      const series = chart.addSeries(LineSeries, {
        color,
        lineWidth: 2,
        title: `${item.exchange}:${item.symbol}`,
        priceFormat: {
          type: 'custom',
          formatter: (val: number) => `${val > 0 ? '+' : ''}${val.toFixed(2)}%`,
        },
      });

      const dataPoints = comparison.normalizedSeries
        .map((pt) => {
          const val = pt.values[item.instrumentId];
          if (val === null || val === undefined || !Number.isFinite(val)) return null;
          return { time: pt.date, value: val };
        })
        .filter((d): d is { time: string; value: number } => d !== null);

      if (dataPoints.length > 0) {
        series.setData(dataPoints);
      }
    });

    chart.timeScale().fitContent();

    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || !chartApiRef.current) return;
      const w = Math.floor(entry.contentRect.width);
      if (w > 0) {
        chartApiRef.current.applyOptions({ width: w });
      }
    });
    ro.observe(container);

    return () => {
      ro.disconnect();
      if (chartApiRef.current) {
        chartApiRef.current.remove();
        chartApiRef.current = null;
      }
    };
  }, [comparison]);

  return (
    <div className="space-y-5">
      <GlassCard padding="md" className="space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <GitCompare className="h-4 w-4 text-emerald-400" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-white">Side-by-Side Stock Comparison</h2>
            </div>
            <p className="text-xs text-[var(--ts-text-muted)]">
              Compare verified NSE/BSE instruments across normalized historical returns, volatility, max drawdown, technical signals, and available valuation ratios ({instruments.length}/{maxInstruments} for {effectiveTier} tier).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-0.5 text-xs"
              role="group"
              aria-label="Comparison Period"
            >
              {(['1M', '3M', '6M', '1Y'] as ComparisonPeriodDto[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => onChangePeriod(p)}
                  className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                    period === p
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'text-[var(--ts-text-muted)] hover:text-white'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>

            <PrimaryButton
              size="sm"
              loading={loading}
              disabled={instruments.length < 2}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={onRunComparison}
            >
              Compare Stocks
            </PrimaryButton>
          </div>
        </div>

        <form onSubmit={handleAddInstrument} className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <select
            aria-label="Comparison Exchange"
            value={exchangeInput}
            onChange={(e) => setExchangeInput(e.target.value as ExchangeCode)}
            className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] px-3 py-2 text-xs text-white focus:border-emerald-500/60 focus:outline-none sm:w-28"
          >
            <option value="NSE">NSE</option>
            <option value="BSE">BSE</option>
          </select>
          <input
            type="text"
            value={symbolInput}
            onChange={(e) => setSymbolInput(e.target.value)}
            placeholder="Add symbol to compare (e.g., TCS, INFY, RELIANCE)"
            aria-label="Add symbol to compare"
            className="flex-1 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] px-3 py-2 text-xs text-white placeholder:text-[var(--ts-text-muted)] focus:border-emerald-500/60 focus:outline-none"
          />
          <SecondaryButton
            type="submit"
            size="sm"
            disabled={instruments.length >= maxInstruments}
            leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Add Instrument
          </SecondaryButton>
        </form>

        {inputError && <p className="text-xs text-rose-400">{inputError}</p>}

        <div className="flex flex-wrap items-center gap-2">
          {instruments.length === 0 ? (
            <span className="text-xs text-[var(--ts-text-muted)]">
              Add at least 2 NSE/BSE instruments above or select rows in the Screener Results table.
            </span>
          ) : (
            instruments.map((inst, idx) => (
              <span
                key={`${inst.exchange}:${inst.symbol}`}
                className="inline-flex items-center gap-2 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] px-2.5 py-1 text-xs font-medium text-white"
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: SERIES_COLORS[idx % SERIES_COLORS.length] }}
                  aria-hidden="true"
                />
                <span>
                  {inst.exchange}:{inst.symbol}
                </span>
                <button
                  type="button"
                  aria-label={`Remove ${inst.exchange}:${inst.symbol} from comparison`}
                  onClick={() => handleRemoveInstrument(inst.exchange, inst.symbol)}
                  className="text-[var(--ts-text-muted)] hover:text-rose-400"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </span>
            ))
          )}
        </div>
      </GlassCard>

      {error && <ErrorState title="Comparison failed" message={error} onRetry={onRunComparison} />}

      {loading ? (
        <LoadingSkeleton variant="table" rows={6} />
      ) : !comparison ? (
        <GlassCard padding="lg">
          <EmptyState
            icon={<GitCompare className="h-6 w-6" aria-hidden="true" />}
            title="Select at least 2 stocks to compare"
            description="Choose instruments from the Screener table, Watchlist, or add NSE/BSE tickers above and click Compare Stocks."
          />
        </GlassCard>
      ) : (
        <>
          {comparison.alignment.dateRangeMismatchWarning && (
            <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
              <span>{comparison.alignment.dateRangeMismatchWarning}</span>
            </div>
          )}

          <GlassCard padding="md" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Normalized Performance Comparison ({comparison.period})
                </h3>
                <p className="text-xs text-[var(--ts-text-muted)]">
                  Indexed to 0.00% on the common starting trading session
                  {comparison.alignment.commonStartDate && comparison.alignment.commonEndDate
                    ? ` (${comparison.alignment.commonStartDate} → ${comparison.alignment.commonEndDate})`
                    : ''}
                  .
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                {comparison.items
                  .filter((i) => i.available)
                  .map((item, idx) => (
                    <span key={item.instrumentId} className="inline-flex items-center gap-1.5 text-slate-200">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: SERIES_COLORS[idx % SERIES_COLORS.length] }}
                        aria-hidden="true"
                      />
                      {item.symbol}
                    </span>
                  ))}
              </div>
            </div>

            {comparison.normalizedSeries.length >= 2 && comparison.alignment.comparableCount >= 2 ? (
              <div className="space-y-2">
                <div
                  ref={chartContainerRef}
                  className="h-[300px] w-full overflow-hidden rounded-lg border border-[var(--ts-border-subtle)] bg-[#0c121e]"
                />
                <p className="text-right text-[11px] text-[var(--ts-text-muted)]">
                  Chart engine powered by TradingView Lightweight Charts™ · Historical verified closes only.
                </p>
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-6 text-center text-xs text-[var(--ts-text-muted)]">
                Normalized comparison chart requires verified overlapping historical candles for at least 2 selected instruments.
              </div>
            )}
          </GlassCard>

          <GlassCard padding="md" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-white">Side-by-Side Metrics Matrix</h3>
              <span className="text-[11px] text-[var(--ts-text-muted)]">
                Missing or disconnected provider fields display as Unavailable (never 0).
              </span>
            </div>

            <div className="overflow-x-auto rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)]">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--ts-border-subtle)] text-[var(--ts-text-muted)]">
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Metric
                    </th>
                    {comparison.items.map((item) => (
                      <th key={item.instrumentId} scope="col" className="px-3 py-2.5 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <span className="font-semibold text-white">{item.symbol}</span>
                          <span className="text-[10px] text-emerald-400">{item.exchange}</span>
                          <button
                            type="button"
                            aria-label={`Open chart for ${item.exchange}:${item.symbol}`}
                            onClick={() => onOpenStockChart(item.exchange, item.symbol)}
                            className="rounded p-1 text-emerald-400 hover:bg-emerald-500/10"
                          >
                            <CandlestickChart className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                        <div className="truncate text-[10px] font-normal text-[var(--ts-text-muted)]">
                          {item.companyName}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ts-border-subtle)] ts-tabular">
                  <tr>
                    <td className="px-3 py-2 text-[var(--ts-text-secondary)]">Last Price (INR)</td>
                    {comparison.items.map((item) => (
                      <td key={item.instrumentId} className="px-3 py-2 text-right font-medium text-white">
                        {item.market.lastPrice !== null
                          ? formatInrAmount(item.market.lastPrice)
                          : 'Unavailable'}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-3 py-2 text-[var(--ts-text-secondary)]">Day Change (%)</td>
                    {comparison.items.map((item) => {
                      const pct = item.market.changePercent;
                      return (
                        <td
                          key={item.instrumentId}
                          className={`px-3 py-2 text-right font-medium ${
                            pct === null
                              ? 'text-[var(--ts-text-muted)]'
                              : pct > 0
                                ? 'text-emerald-400'
                                : pct < 0
                                  ? 'text-rose-400'
                                  : 'text-slate-300'
                          }`}
                        >
                          {pct !== null ? `${pct > 0 ? '+' : ''}${pct.toFixed(2)}%` : 'Unavailable'}
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="px-3 py-2 text-[var(--ts-text-secondary)]">
                      {comparison.period} Period Return (%)
                    </td>
                    {comparison.items.map((item) => {
                      const r = item.performance.periodReturnPct;
                      return (
                        <td
                          key={item.instrumentId}
                          className={`px-3 py-2 text-right font-semibold ${
                            r === null
                              ? 'text-[var(--ts-text-muted)]'
                              : r > 0
                                ? 'text-emerald-400'
                                : r < 0
                                  ? 'text-rose-400'
                                  : 'text-slate-300'
                          }`}
                        >
                          {r !== null ? `${r > 0 ? '+' : ''}${r.toFixed(2)}%` : 'Unavailable'}
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="px-3 py-2 text-[var(--ts-text-secondary)]">
                      Annualized Volatility (%) [Calculated]
                    </td>
                    {comparison.items.map((item) => (
                      <td key={item.instrumentId} className="px-3 py-2 text-right text-slate-200">
                        {item.risk.annualizedVolatilityPct !== null
                          ? `${item.risk.annualizedVolatilityPct.toFixed(2)}%`
                          : 'Unavailable'}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-3 py-2 text-[var(--ts-text-secondary)]">
                      Max Drawdown ({comparison.period}) [Calculated]
                    </td>
                    {comparison.items.map((item) => (
                      <td key={item.instrumentId} className="px-3 py-2 text-right text-rose-300">
                        {item.risk.maxDrawdownPct !== null
                          ? `${item.risk.maxDrawdownPct.toFixed(2)}%`
                          : 'Unavailable'}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-3 py-2 text-[var(--ts-text-secondary)]">Volume (Shares)</td>
                    {comparison.items.map((item) => (
                      <td key={item.instrumentId} className="px-3 py-2 text-right text-slate-200">
                        {item.market.volume !== null
                          ? item.market.volume.toLocaleString('en-IN')
                          : 'Unavailable'}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-3 py-2 text-[var(--ts-text-secondary)]">
                      RSI (14) [Calculated]
                    </td>
                    {comparison.items.map((item) => (
                      <td key={item.instrumentId} className="px-3 py-2 text-right text-slate-200">
                        {item.technical?.rsi14 !== null && item.technical?.rsi14 !== undefined
                          ? item.technical.rsi14.toFixed(2)
                          : 'Unavailable'}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-3 py-2 text-[var(--ts-text-secondary)]">
                      MACD Status [Calculated]
                    </td>
                    {comparison.items.map((item) => (
                      <td key={item.instrumentId} className="px-3 py-2 text-right text-slate-200">
                        {item.technical && item.technical.macdStatus !== 'UNAVAILABLE'
                          ? item.technical.macdStatus
                          : 'Unavailable'}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-3 py-2 text-[var(--ts-text-secondary)]">
                      Market Cap (INR Cr) [Fundamental]
                    </td>
                    {comparison.items.map((item) => (
                      <td key={item.instrumentId} className="px-3 py-2 text-right text-[var(--ts-text-secondary)]">
                        {item.fundamentals?.marketCapInr !== null &&
                        item.fundamentals?.marketCapInr !== undefined
                          ? `₹${(item.fundamentals.marketCapInr / 10_000_000).toLocaleString('en-IN', { maximumFractionDigits: 1 })} Cr`
                          : 'Unavailable'}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-3 py-2 text-[var(--ts-text-secondary)]">
                      P/E Ratio [Fundamental]
                    </td>
                    {comparison.items.map((item) => (
                      <td key={item.instrumentId} className="px-3 py-2 text-right text-[var(--ts-text-secondary)]">
                        {item.fundamentals?.peRatio !== null &&
                        item.fundamentals?.peRatio !== undefined
                          ? `${item.fundamentals.peRatio.toFixed(2)}x`
                          : 'Unavailable'}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-3 py-2 text-[var(--ts-text-secondary)]">
                      Dividend Yield (%) [Fundamental]
                    </td>
                    {comparison.items.map((item) => (
                      <td key={item.instrumentId} className="px-3 py-2 text-right text-[var(--ts-text-secondary)]">
                        {item.fundamentals?.dividendYieldPct !== null &&
                        item.fundamentals?.dividendYieldPct !== undefined
                          ? `${item.fundamentals.dividendYieldPct.toFixed(2)}%`
                          : 'Unavailable'}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-3 py-2 text-[var(--ts-text-secondary)]">
                      Debt-to-Equity [Fundamental]
                    </td>
                    {comparison.items.map((item) => (
                      <td key={item.instrumentId} className="px-3 py-2 text-right text-[var(--ts-text-secondary)]">
                        {item.fundamentals?.debtToEquity !== null &&
                        item.fundamentals?.debtToEquity !== undefined
                          ? `${item.fundamentals.debtToEquity.toFixed(2)}x`
                          : 'Unavailable'}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-3 py-2 text-[var(--ts-text-secondary)]">
                      Data Source &amp; Freshness
                    </td>
                    {comparison.items.map((item) => (
                      <td key={item.instrumentId} className="px-3 py-2 text-right text-[11px] text-[var(--ts-text-muted)]">
                        {item.provenance ? (
                          <div>
                            <div className="text-slate-200">{item.provenance.sourceName}</div>
                            <div>
                              {item.provenance.feedMode} · {item.freshness}
                            </div>
                            <div>
                              {formatIstTimestamp(
                                item.provenance.exchangeTimestamp ?? item.provenance.marketTimestamp,
                              )}
                            </div>
                          </div>
                        ) : (
                          item.unavailableReason ?? 'Unavailable'
                        )}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </GlassCard>
        </>
      )}
    </div>
  );
}
