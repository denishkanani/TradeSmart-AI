import React from 'react';
import { BarChart3, Lock, TrendingDown, TrendingUp } from 'lucide-react';
import type {
  PortfolioAnalyticsPeriodDto,
  PortfolioBenchmarkCodeDto,
  PortfolioBenchmarkComparisonDto,
  PortfolioDailyPointDto,
  PortfolioMonthlyPointDto,
} from '../../types/foundation';
import { formatInrAmount } from '../../utils/dashboardModel';
import { GlassCard, SecondaryButton } from '../ui';

interface PortfolioChartsPanelProps {
  dailySeries: PortfolioDailyPointDto[];
  monthlyReturns: PortfolioMonthlyPointDto[];
  historicalStatus: string;
  historicalLimitations: string[];
  period: PortfolioAnalyticsPeriodDto;
  benchmarkCode: PortfolioBenchmarkCodeDto;
  onChangeBenchmark: (code: PortfolioBenchmarkCodeDto) => void;
  benchmarkData: PortfolioBenchmarkComparisonDto | null;
  benchmarkLoading: boolean;
  benchmarkTierRestricted: boolean;
  onOpenSubscription: () => void;
}

const BENCHMARK_OPTIONS: Array<{ code: PortfolioBenchmarkCodeDto; label: string }> = [
  { code: 'NIFTY50', label: 'NIFTY 50' },
  { code: 'SENSEX', label: 'SENSEX' },
  { code: 'BANKNIFTY', label: 'BANK NIFTY' },
];

function buildPolylinePath(
  values: number[],
  width: number,
  height: number,
  padX: number,
  padY: number,
  minVal: number,
  maxVal: number,
): string {
  if (values.length < 2) return '';
  const span = maxVal - minVal || 1;
  const usableW = width - padX * 2;
  const usableH = height - padY * 2;
  return values
    .map((v, idx) => {
      const x = padX + (idx / (values.length - 1)) * usableW;
      const y = padY + (1 - (v - minVal) / span) * usableH;
      return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');
}

export function PortfolioChartsPanel({
  dailySeries,
  monthlyReturns,
  historicalStatus,
  historicalLimitations,
  period,
  benchmarkCode,
  onChangeBenchmark,
  benchmarkData,
  benchmarkLoading,
  benchmarkTierRestricted,
  onOpenSubscription,
}: PortfolioChartsPanelProps) {
  const chartW = 680;
  const chartH = 220;
  const padX = 48;
  const padY = 20;

  // Historical curve bounds
  const histValues = dailySeries.map((p) => p.normalizedIndex);
  const histMin = histValues.length > 0 ? Math.min(...histValues, 100) : 95;
  const histMax = histValues.length > 0 ? Math.max(...histValues, 100) : 105;
  const histPath = buildPolylinePath(histValues, chartW, chartH, padX, padY, histMin, histMax);

  // Benchmark comparison bounds
  const benchSeries = benchmarkData?.series ?? [];
  const benchPortfolioVals = benchSeries.map((p) => p.portfolioNormalized);
  const benchIndexVals = benchSeries.map((p) => p.benchmarkNormalized);
  const benchAllVals = [...benchPortfolioVals, ...benchIndexVals, 100];
  const benchMin = benchAllVals.length > 0 ? Math.min(...benchAllVals) : 95;
  const benchMax = benchAllVals.length > 0 ? Math.max(...benchAllVals) : 105;
  const benchPortPath = buildPolylinePath(
    benchPortfolioVals,
    chartW,
    chartH,
    padX,
    padY,
    benchMin,
    benchMax,
  );
  const benchIdxPath = buildPolylinePath(
    benchIndexVals,
    chartW,
    chartH,
    padX,
    padY,
    benchMin,
    benchMax,
  );

  return (
    <div className="space-y-5">
      {/* Benchmark Comparison Card */}
      <GlassCard padding="md" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-white">Benchmark Comparison ({period})</h3>
            <p className="text-xs text-[var(--ts-text-muted)]">
              Normalized base-100 return alignment on exact overlapping IST trading sessions
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Select benchmark index">
            {BENCHMARK_OPTIONS.map((opt) => (
              <button
                key={opt.code}
                type="button"
                onClick={() => onChangeBenchmark(opt.code)}
                className={`whitespace-nowrap shrink-0 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                  benchmarkCode === opt.code
                    ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                    : 'border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] text-[var(--ts-text-secondary)] hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {benchmarkTierRestricted ? (
          <div className="flex flex-col gap-3 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
              <div className="space-y-1">
                <p className="text-xs font-semibold text-white">
                  Benchmark Comparison is a PAID tier capability
                </p>
                <p className="text-xs text-[var(--ts-text-muted)]">
                  Compare aligned portfolio return curves against NIFTY 50, BSE SENSEX, and NIFTY BANK with percentage-point relative spread analytics.
                </p>
              </div>
            </div>
            <SecondaryButton size="sm" onClick={onOpenSubscription}>
              View Plans
            </SecondaryButton>
          </div>
        ) : benchmarkLoading ? (
          <div className="h-44 animate-pulse rounded-lg bg-[var(--ts-bg-elevated)]" />
        ) : !benchmarkData || benchmarkData.status !== 'CALCULATED' ? (
          <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-4 text-xs text-[var(--ts-text-muted)]">
            <p className="font-medium text-slate-200">
              Benchmark curve unavailable ({benchmarkData?.status ?? 'UNAVAILABLE'})
            </p>
            <p className="mt-1">
              {benchmarkData?.reason ??
                'Verified historical daily candles for the selected benchmark or portfolio holdings are currently unavailable. Benchmark series are never fabricated.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3">
                <div className="text-[11px] text-[var(--ts-text-muted)]">Portfolio Return</div>
                <div
                  className={`mt-1 flex items-center gap-1 text-base font-semibold ts-tabular ${
                    (benchmarkData.portfolioReturnPct ?? 0) >= 0
                      ? 'text-emerald-400'
                      : 'text-rose-400'
                  }`}
                >
                  {(benchmarkData.portfolioReturnPct ?? 0) >= 0 ? (
                    <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {benchmarkData.portfolioReturnPct !== null
                    ? `${benchmarkData.portfolioReturnPct > 0 ? '+' : ''}${benchmarkData.portfolioReturnPct.toFixed(2)}%`
                    : '—'}
                </div>
              </div>
              <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3">
                <div className="text-[11px] text-[var(--ts-text-muted)]">
                  {benchmarkData.benchmarkLabel} Return
                </div>
                <div
                  className={`mt-1 text-base font-semibold ts-tabular ${
                    (benchmarkData.benchmarkReturnPct ?? 0) >= 0
                      ? 'text-sky-300'
                      : 'text-rose-400'
                  }`}
                >
                  {benchmarkData.benchmarkReturnPct !== null
                    ? `${benchmarkData.benchmarkReturnPct > 0 ? '+' : ''}${benchmarkData.benchmarkReturnPct.toFixed(2)}%`
                    : '—'}
                </div>
              </div>
              <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3">
                <div className="text-[11px] text-[var(--ts-text-muted)]">
                  Relative Spread (pp)
                </div>
                <div
                  className={`mt-1 text-base font-semibold ts-tabular ${
                    (benchmarkData.relativeDifferencePctPoints ?? 0) >= 0
                      ? 'text-emerald-400'
                      : 'text-rose-400'
                  }`}
                >
                  {benchmarkData.relativeDifferencePctPoints !== null
                    ? `${benchmarkData.relativeDifferencePctPoints > 0 ? '+' : ''}${benchmarkData.relativeDifferencePctPoints.toFixed(2)} pp`
                    : '—'}
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[#06090F] p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ts-text-muted)]">
                <span>
                  {benchmarkData.startDate} to {benchmarkData.endDate} · {benchmarkData.alignedTradingDays} aligned sessions
                </span>
                <span className="flex items-center gap-4">
                  <span className="flex items-center gap-1.5 text-emerald-300">
                    <span className="inline-block h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
                    Portfolio (Base 100)
                  </span>
                  <span className="flex items-center gap-1.5 text-sky-300">
                    <span className="inline-block h-2 w-2 rounded-full bg-sky-400" aria-hidden="true" />
                    {benchmarkData.benchmarkLabel} (Base 100)
                  </span>
                </span>
              </div>
              <svg
                viewBox={`0 0 ${chartW} ${chartH}`}
                className="h-52 w-full"
                role="img"
                aria-label={`Normalized performance comparison of portfolio versus ${benchmarkData.benchmarkLabel}`}
              >
                <line
                  x1={padX}
                  x2={chartW - padX}
                  y1={padY + (1 - (100 - benchMin) / (benchMax - benchMin || 1)) * (chartH - padY * 2)}
                  y2={padY + (1 - (100 - benchMin) / (benchMax - benchMin || 1)) * (chartH - padY * 2)}
                  stroke="rgba(148,163,184,0.22)"
                  strokeDasharray="4 4"
                />
                <text x={6} y={padY + 4} fill="#94A3B8" fontSize="10" className="ts-tabular">
                  {benchMax.toFixed(1)}
                </text>
                <text x={6} y={chartH - padY} fill="#94A3B8" fontSize="10" className="ts-tabular">
                  {benchMin.toFixed(1)}
                </text>
                <path
                  d={benchIdxPath}
                  fill="none"
                  stroke="#38BDF8"
                  strokeWidth="1.8"
                  strokeDasharray="5 3"
                />
                <path
                  d={benchPortPath}
                  fill="none"
                  stroke="#10B981"
                  strokeWidth="2.2"
                />
              </svg>
            </div>
            <p className="text-[11px] text-[var(--ts-text-subtle)]">{benchmarkData.disclaimer}</p>
          </div>
        )}
      </GlassCard>

      {/* Historical Growth & Monthly Returns */}
      <GlassCard padding="md" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white">Historical Portfolio Performance</h3>
            <p className="text-xs text-[var(--ts-text-muted)]">
              Chain-linked daily normalized curve and monthly compounded returns from verified closes
            </p>
          </div>
          <span className="text-xs text-[var(--ts-text-muted)] ts-tabular">
            Coverage: {historicalStatus} · {dailySeries.length} sessions
          </span>
        </div>

        {dailySeries.length < 2 ? (
          <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-4 text-xs text-[var(--ts-text-muted)]">
            <div className="flex items-center gap-2 font-medium text-slate-200">
              <BarChart3 className="h-4 w-4 text-slate-400" aria-hidden="true" />
              Insufficient verified historical candles for {period}
            </div>
            {historicalLimitations.length > 0 && (
              <ul className="mt-2 list-disc space-y-1 pl-4">
                {historicalLimitations.map((lim, idx) => (
                  <li key={idx}>{lim}</li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[#06090F] p-3">
              <div className="mb-1.5 flex items-center justify-between text-[11px] text-[var(--ts-text-muted)] ts-tabular">
                <span>Start: {dailySeries[0].date} ({formatInrAmount(dailySeries[0].estimatedValueInr)})</span>
                <span>
                  Latest: {dailySeries[dailySeries.length - 1].date} (
                  {formatInrAmount(dailySeries[dailySeries.length - 1].estimatedValueInr)})
                </span>
              </div>
              <svg
                viewBox={`0 0 ${chartW} ${chartH}`}
                className="h-48 w-full"
                role="img"
                aria-label="Historical normalized portfolio index curve"
              >
                <text x={6} y={padY + 4} fill="#94A3B8" fontSize="10" className="ts-tabular">
                  {histMax.toFixed(1)}
                </text>
                <text x={6} y={chartH - padY} fill="#94A3B8" fontSize="10" className="ts-tabular">
                  {histMin.toFixed(1)}
                </text>
                <path d={histPath} fill="none" stroke="#10B981" strokeWidth="2.2" />
              </svg>
            </div>

            {monthlyReturns.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)]">
                <table className="w-full min-w-[480px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--ts-border-subtle)] text-[var(--ts-text-muted)]">
                      <th scope="col" className="px-3 py-2">Month</th>
                      <th scope="col" className="px-3 py-2 text-right">Sessions</th>
                      <th scope="col" className="px-3 py-2 text-right">Start Value</th>
                      <th scope="col" className="px-3 py-2 text-right">End Value</th>
                      <th scope="col" className="px-3 py-2 text-right">Monthly Return</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--ts-border-subtle)]">
                    {monthlyReturns.map((m) => (
                      <tr key={m.month}>
                        <td className="px-3 py-2 font-medium text-white ts-tabular">{m.month}</td>
                        <td className="px-3 py-2 text-right text-slate-300 ts-tabular">{m.tradingDays}</td>
                        <td className="px-3 py-2 text-right text-slate-300 ts-tabular">
                          {formatInrAmount(m.startValueInr)}
                        </td>
                        <td className="px-3 py-2 text-right text-white ts-tabular">
                          {formatInrAmount(m.endValueInr)}
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-semibold ts-tabular ${
                            m.returnPct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {m.returnPct > 0 ? '+' : ''}
                          {m.returnPct.toFixed(2)}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </GlassCard>
    </div>
  );
}
