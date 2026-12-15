/**
 * @fileoverview Deterministic Portfolio Benchmark Comparison engine (Phase 10).
 * Compares aligned portfolio daily return curves against verified NSE/BSE benchmark index
 * candles (NIFTY 50, SENSEX, BANK NIFTY) strictly on overlapping IST trading dates.
 * NEVER fabricates benchmark prices or pads missing trading sessions.
 */

import type {
  MarketDataProvenance,
  NormalizedOhlcvBar,
} from '../../providers/market_data/types';
import type { Exchange } from '../../schemas/market.schema';
import { normalizeOhlcvBars } from '../risk/risk.normalization';
import {
  BENCHMARK_COMPARISON_DISCLAIMER,
  type BenchmarkSeriesPoint,
  type DailyPerformancePoint,
  type PortfolioAnalyticsPeriod,
  type PortfolioBenchmarkCode,
  type PortfolioBenchmarkComparison,
} from './portfolio.intelligence.types';

function round2(value: number): number {
  return Number(value.toFixed(2));
}

export interface BenchmarkDefinition {
  code: PortfolioBenchmarkCode;
  label: string;
  exchange: Exchange;
  primarySymbol: string;
  candidateSymbols: string[];
}

export const PORTFOLIO_BENCHMARKS: Record<PortfolioBenchmarkCode, BenchmarkDefinition> = {
  NIFTY50: {
    code: 'NIFTY50',
    label: 'NIFTY 50',
    exchange: 'NSE',
    primarySymbol: 'NIFTY50',
    candidateSymbols: ['NIFTY50', 'NIFTY 50', 'NIFTY'],
  },
  SENSEX: {
    code: 'SENSEX',
    label: 'BSE SENSEX',
    exchange: 'BSE',
    primarySymbol: 'SENSEX',
    candidateSymbols: ['SENSEX', 'BSESN'],
  },
  BANKNIFTY: {
    code: 'BANKNIFTY',
    label: 'NIFTY BANK',
    exchange: 'NSE',
    primarySymbol: 'BANKNIFTY',
    candidateSymbols: ['BANKNIFTY', 'NIFTY BANK'],
  },
};

export function resolveBenchmarkDefinition(code: PortfolioBenchmarkCode): BenchmarkDefinition {
  return PORTFOLIO_BENCHMARKS[code];
}

export function buildPortfolioBenchmarkComparison(input: {
  portfolioId: string;
  portfolioName: string;
  period: PortfolioAnalyticsPeriod;
  benchmarkCode: PortfolioBenchmarkCode;
  portfolioDailySeries: DailyPerformancePoint[];
  benchmarkBars: NormalizedOhlcvBar[] | null;
  benchmarkProvenance: MarketDataProvenance | null;
  resolvedBenchmarkSymbol?: string;
  unavailableReason?: string | null;
  nowIso?: string;
}): PortfolioBenchmarkComparison {
  const def = resolveBenchmarkDefinition(input.benchmarkCode);
  const computedAt = input.nowIso ?? new Date().toISOString();
  const resolvedSymbol = input.resolvedBenchmarkSymbol ?? def.primarySymbol;

  if (input.portfolioDailySeries.length < 2) {
    return {
      portfolioId: input.portfolioId,
      portfolioName: input.portfolioName,
      period: input.period,
      benchmarkCode: def.code,
      benchmarkLabel: def.label,
      benchmarkExchange: def.exchange,
      benchmarkSymbol: resolvedSymbol,
      status: 'PORTFOLIO_HISTORY_UNAVAILABLE',
      reason:
        'Portfolio historical daily return series is unavailable or has fewer than 2 verified trading sessions.',
      alignedTradingDays: 0,
      startDate: null,
      endDate: null,
      portfolioReturnPct: null,
      benchmarkReturnPct: null,
      relativeDifferencePctPoints: null,
      series: [],
      benchmarkProvenance: input.benchmarkProvenance,
      assumptionsAndLimitations: [
        'Benchmark comparison requires at least 2 verified trading days of portfolio historical valuation.',
      ],
      disclaimer: BENCHMARK_COMPARISON_DISCLAIMER,
      computedAt,
    };
  }

  if (!input.benchmarkBars || input.benchmarkBars.length < 2) {
    return {
      portfolioId: input.portfolioId,
      portfolioName: input.portfolioName,
      period: input.period,
      benchmarkCode: def.code,
      benchmarkLabel: def.label,
      benchmarkExchange: def.exchange,
      benchmarkSymbol: resolvedSymbol,
      status: 'BENCHMARK_UNAVAILABLE',
      reason:
        input.unavailableReason ??
        `Verified historical daily candles for ${def.label} (${def.exchange}:${resolvedSymbol}) are unavailable from the active market data provider. Benchmark values were not fabricated.`,
      alignedTradingDays: 0,
      startDate: null,
      endDate: null,
      portfolioReturnPct: null,
      benchmarkReturnPct: null,
      relativeDifferencePctPoints: null,
      series: [],
      benchmarkProvenance: input.benchmarkProvenance,
      assumptionsAndLimitations: [
        `Active market data provider did not return verified daily historical candles for ${def.label}.`,
      ],
      disclaimer: BENCHMARK_COMPARISON_DISCLAIMER,
      computedAt,
    };
  }

  const normalizedBench = normalizeOhlcvBars(input.benchmarkBars);
  const benchCloseByDate = new Map<string, number>();
  for (const b of normalizedBench.bars) {
    benchCloseByDate.set(b.date, b.close);
  }

  const overlapping: Array<{
    date: string;
    portfolioValue: number;
    benchmarkClose: number;
  }> = [];

  for (const pt of input.portfolioDailySeries) {
    const bClose = benchCloseByDate.get(pt.date);
    if (typeof bClose === 'number' && Number.isFinite(bClose) && bClose > 0 && pt.estimatedValueInr > 0) {
      overlapping.push({
        date: pt.date,
        portfolioValue: pt.estimatedValueInr,
        benchmarkClose: bClose,
      });
    }
  }

  if (overlapping.length < 2) {
    return {
      portfolioId: input.portfolioId,
      portfolioName: input.portfolioName,
      period: input.period,
      benchmarkCode: def.code,
      benchmarkLabel: def.label,
      benchmarkExchange: def.exchange,
      benchmarkSymbol: resolvedSymbol,
      status: 'INSUFFICIENT_OVERLAP',
      reason: `Only ${overlapping.length} overlapping IST trading date(s) matched between the portfolio and ${def.label}. At least 2 overlapping dates are required.`,
      alignedTradingDays: overlapping.length,
      startDate: overlapping[0]?.date ?? null,
      endDate: overlapping.length > 0 ? overlapping[overlapping.length - 1].date : null,
      portfolioReturnPct: null,
      benchmarkReturnPct: null,
      relativeDifferencePctPoints: null,
      series: [],
      benchmarkProvenance: input.benchmarkProvenance,
      assumptionsAndLimitations: [
        'Only exact matching IST trading dates are aligned; missing sessions are never forward-filled.',
      ],
      disclaimer: BENCHMARK_COMPARISON_DISCLAIMER,
      computedAt,
    };
  }

  const anchorPortfolioVal = overlapping[0].portfolioValue;
  const anchorBenchClose = overlapping[0].benchmarkClose;

  const series: BenchmarkSeriesPoint[] = overlapping.map((pt) => {
    const pRatio = pt.portfolioValue / anchorPortfolioVal;
    const bRatio = pt.benchmarkClose / anchorBenchClose;
    const pCumPct = round2((pRatio - 1) * 100);
    const bCumPct = round2((bRatio - 1) * 100);
    return {
      date: pt.date,
      portfolioNormalized: round2(pRatio * 100),
      benchmarkNormalized: round2(bRatio * 100),
      portfolioCumulativePct: pCumPct,
      benchmarkCumulativePct: bCumPct,
      spreadPctPoints: round2(pCumPct - bCumPct),
    };
  });

  const last = series[series.length - 1];
  const skippedPortfolioDays = input.portfolioDailySeries.length - overlapping.length;
  const limitations: string[] = [
    `Aligned ${overlapping.length} overlapping IST trading sessions from ${overlapping[0].date} to ${overlapping[overlapping.length - 1].date} (both series normalized to base 100 on ${overlapping[0].date}).`,
    `Comparison uses ${def.label} price index closes and constant-share portfolio valuation; dividends, taxes, and brokerage charges are excluded from index comparison.`,
  ];
  if (skippedPortfolioDays > 0) {
    limitations.push(
      `${skippedPortfolioDays} portfolio trading session(s) had no matching ${def.label} candle and were excluded rather than forward-filled.`,
    );
  }

  return {
    portfolioId: input.portfolioId,
    portfolioName: input.portfolioName,
    period: input.period,
    benchmarkCode: def.code,
    benchmarkLabel: def.label,
    benchmarkExchange: def.exchange,
    benchmarkSymbol: resolvedSymbol,
    status: 'CALCULATED',
    reason: null,
    alignedTradingDays: overlapping.length,
    startDate: overlapping[0].date,
    endDate: overlapping[overlapping.length - 1].date,
    portfolioReturnPct: last.portfolioCumulativePct,
    benchmarkReturnPct: last.benchmarkCumulativePct,
    relativeDifferencePctPoints: last.spreadPctPoints,
    series,
    benchmarkProvenance: input.benchmarkProvenance,
    assumptionsAndLimitations: limitations,
    disclaimer: BENCHMARK_COMPARISON_DISCLAIMER,
    computedAt,
  };
}
