/**
 * @fileoverview Deterministic Portfolio Performance Engine (Phase 10).
 * Computes invested capital, unrealized/realized P&L, dividends, charges, simple return,
 * constant-share historical return, Money-Weighted Return (XIRR), daily return curves,
 * monthly return summaries, top/worst performers, and reuses Phase 9 exposure/HHI analytics.
 *
 * Strictly non-custodial. Never fabricates prices, candles, or transactions.
 */

import type {
  PortfolioPerformanceSnapshotEntity,
  PortfolioTrackerEntity,
  PortfolioTransactionEntity,
  TrackedHoldingEntity,
} from '../../models/entities';
import type {
  FeedFreshness,
  InstrumentDirectoryRecord,
  NormalizedMarketQuote,
  NormalizedOhlcvBar,
} from '../../providers/market_data/types';
import { buildPortfolioExposureAnalysis } from '../risk/risk.exposure-analysis';
import {
  buildAlignedReturnMatrix,
  normalizeOhlcvBars,
  toIstDateString,
  type CleanDailyBar,
} from '../risk/risk.normalization';
import { isFreshnessStale } from '../risk/risk.validation';
import { buildXirrCashFlows, replayPortfolioLedger } from './portfolio.ledger';
import {
  MANDATORY_PORTFOLIO_DISCLAIMER,
  type DailyPerformancePoint,
  type HoldingPerformanceDetail,
  type LedgerCashFlowPoint,
  type MonthlyPerformancePoint,
  type PortfolioAnalyticsPeriod,
  type PortfolioPerformanceReport,
  type ReturnMetricResult,
} from './portfolio.intelligence.types';

/**
 * Resolve quote freshness without treating old timestamps as fresh.
 * Explicit provider classifications take precedence.
 * Unclassified quotes older than 60 minutes are stale.
 */
function resolvePortfolioQuoteFreshness(
  quote: NormalizedMarketQuote,
  nowIso: string,
): FeedFreshness {
  if (quote.freshness) {
    return quote.freshness;
  }

  const timestamp =
    quote.provenance.exchangeTimestamp ??
    quote.provenance.marketTimestamp;

  const marketTime = timestamp ? Date.parse(timestamp) : Number.NaN;
  const nowTime = Date.parse(nowIso);

  if (
    Number.isFinite(marketTime) &&
    Number.isFinite(nowTime)
  ) {
    const ageMs = nowTime - marketTime;

    // Future timestamps are not automatically classified as stale.
    if (ageMs > 60 * 60 * 1000) {
      return 'STALE';
    }
  }

  return quote.provenance.isDelayed ? 'DELAYED' : 'FRESH';
}
function round2(value: number): number {
  return Number(value.toFixed(2));
}

function round4(value: number): number {
  return Number(value.toFixed(4));
}

function parseUtcDateDays(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Math.floor(Date.UTC(y, (m || 1) - 1, d || 1) / 86_400_000);
}

/**
 * Deterministic XIRR solver using Newton-Raphson with bracketed bisection fallback.
 * Requires at least 2 dated cash flows containing both negative (outflow) and positive (inflow)
 * values spanning at least 7 calendar days. Never fabricates values when convergence fails.
 */
export function computeXirr(cashFlows: LedgerCashFlowPoint[]): {
  ratePct: number | null;
  status: 'CALCULATED' | 'INSUFFICIENT_DATA';
  reason: string | null;
} {
  const validFlows = cashFlows.filter(
    (cf) => /^\d{4}-\d{2}-\d{2}$/.test(cf.date) && Number.isFinite(cf.amountInr) && cf.amountInr !== 0,
  );

  if (validFlows.length < 2) {
    return {
      ratePct: null,
      status: 'INSUFFICIENT_DATA',
      reason: 'At least two non-zero dated cash flows are required to compute XIRR.',
    };
  }

  const hasNeg = validFlows.some((f) => f.amountInr < 0);
  const hasPos = validFlows.some((f) => f.amountInr > 0);
  if (!hasNeg || !hasPos) {
    return {
      ratePct: null,
      status: 'INSUFFICIENT_DATA',
      reason: 'XIRR requires at least one capital outflow and one inflow or terminal valuation.',
    };
  }

  const sorted = [...validFlows].sort((a, b) => a.date.localeCompare(b.date));
  const t0 = parseUtcDateDays(sorted[0].date);
  const tLast = parseUtcDateDays(sorted[sorted.length - 1].date);
  const spanDays = tLast - t0;

  if (spanDays < 7) {
    return {
      ratePct: null,
      status: 'INSUFFICIENT_DATA',
      reason: `Cash flow span (${spanDays} day(s)) is shorter than the 7-day minimum for mathematically meaningful annualized XIRR.`,
    };
  }

  const points = sorted.map((cf) => ({
    amount: cf.amountInr,
    years: (parseUtcDateDays(cf.date) - t0) / 365.0,
  }));

  const npv = (rate: number): number => {
    const base = 1 + rate;
    if (base <= 0) return Number.NaN;
    let sum = 0;
    for (const p of points) {
      sum += p.amount / Math.pow(base, p.years);
    }
    return sum;
  };

  const dNpv = (rate: number): number => {
    const base = 1 + rate;
    if (base <= 0) return Number.NaN;
    let sum = 0;
    for (const p of points) {
      if (p.years === 0) continue;
      sum -= (p.years * p.amount) / Math.pow(base, p.years + 1);
    }
    return sum;
  };

  // 1) Try Newton-Raphson from multiple safe initial guesses
  const initialGuesses = [0.1, 0.0, 0.25, -0.15, 0.5];
  for (const guess of initialGuesses) {
    let r = guess;
    for (let iter = 0; iter < 60; iter++) {
      const f = npv(r);
      const df = dNpv(r);
      if (!Number.isFinite(f) || !Number.isFinite(df) || Math.abs(df) < 1e-12) {
        break;
      }
      const next = r - f / df;
      if (!Number.isFinite(next) || next <= -0.9999 || next > 1000) {
        break;
      }
      if (Math.abs(next - r) < 1e-8 && Math.abs(npv(next)) < 1e-3) {
        return {
          ratePct: round2(next * 100),
          status: 'CALCULATED',
          reason: null,
        };
      }
      r = next;
    }
  }

  // 2) Deterministic bracketed bisection fallback
  const scanGrid = [
    -0.99, -0.9, -0.75, -0.5, -0.25, -0.1, 0.0, 0.1, 0.25, 0.5, 1.0, 2.0, 5.0, 10.0, 50.0, 100.0,
  ];
  let low: number | null = null;
  let high: number | null = null;
  let fLow = 0;

  for (let i = 0; i < scanGrid.length - 1; i++) {
    const a = scanGrid[i];
    const b = scanGrid[i + 1];
    const fa = npv(a);
    const fb = npv(b);
    if (!Number.isFinite(fa) || !Number.isFinite(fb)) continue;
    if (Math.abs(fa) < 1e-4) {
      return { ratePct: round2(a * 100), status: 'CALCULATED', reason: null };
    }
    if (fa * fb < 0) {
      low = a;
      high = b;
      fLow = fa;
      break;
    }
  }

  if (low !== null && high !== null) {
    let lo: number = low;
    let hi: number = high;
    for (let iter = 0; iter < 100; iter++) {
      const mid: number = (lo + hi) / 2;
      const fMid = npv(mid);
      if (!Number.isFinite(fMid)) break;
      if (Math.abs(fMid) < 1e-4 || Math.abs(hi - lo) < 1e-8) {
        return { ratePct: round2(mid * 100), status: 'CALCULATED', reason: null };
      }
      if (fLow * fMid <= 0) {
        hi = mid;
      } else {
        lo = mid;
        fLow = fMid;
      }
    }
  }

  return {
    ratePct: null,
    status: 'INSUFFICIENT_DATA',
    reason: 'XIRR did not converge to a stable annualized rate for the recorded cash flow schedule.',
  };
}

export function resolvePortfolioPeriodDays(period: PortfolioAnalyticsPeriod): number | null {
  switch (period) {
    case '1M':
      return 35;
    case '3M':
      return 95;
    case '6M':
      return 185;
    case '1Y':
      return 365;
    case 'ALL':
      return null;
  }
}

export interface PortfolioHistoricalPerformanceOutput {
  dailySeries: DailyPerformancePoint[];
  monthlyReturns: MonthlyPerformancePoint[];
  timeWeightedReturn: ReturnMetricResult;
  coverage: {
    status: 'COMPLETE' | 'PARTIAL' | 'INSUFFICIENT_DATA' | 'UNAVAILABLE';
    alignedTradingDays: number;
    startDate: string | null;
    endDate: string | null;
    missingSymbols: string[];
    limitations: string[];
  };
}

/**
 * Computes a constant-share historical price return, daily value/return series,
 * and monthly performance table using verified historical daily OHLCV closes.
 * This is not account-level TWR: daily share quantities are held constant and
 * historical buys/sells are not replayed into daily holdings. Never forward-fills
 * missing dates or fabricates prices. The legacy DTO field remains named
 * `timeWeightedReturn` for API compatibility; its `method` identifies the actual method.
 */
export function computePortfolioHistoricalSeries(input: {
  holdings: TrackedHoldingEntity[];
  transactions: PortfolioTransactionEntity[];
  historicalBarsByKey: Record<string, NormalizedOhlcvBar[] | undefined>;
  period: PortfolioAnalyticsPeriod;
}): PortfolioHistoricalPerformanceOutput {
  const limitations: string[] = [];

  if (input.holdings.length === 0) {
    return {
      dailySeries: [],
      monthlyReturns: [],
      timeWeightedReturn: {
        valuePct: null,
        status: 'INSUFFICIENT_DATA',
        method: 'CONSTANT_SHARE_HISTORICAL_RETURN',
        reason: 'Add at least one manually tracked holding to compute historical performance.',
      },
      coverage: {
        status: 'INSUFFICIENT_DATA',
        alignedTradingDays: 0,
        startDate: null,
        endDate: null,
        missingSymbols: [],
        limitations: ['No holdings are recorded in this portfolio.'],
      },
    };
  }

  // Merge duplicate holdings by instrumentId for quantity tracking
  const qtyByInstrument = new Map<string, number>();
  for (const h of input.holdings) {
    const key = `${h.exchange}:${h.symbol.toUpperCase()}`;
    qtyByInstrument.set(key, (qtyByInstrument.get(key) ?? 0) + h.quantity);
  }

  const instrumentKeys = [...qtyByInstrument.keys()];
  const missingSymbols: string[] = [];
  const normalizedSeries: Array<{ instrumentId: string; bars: CleanDailyBar[] }> = [];

  for (const key of instrumentKeys) {
    const raw = input.historicalBarsByKey[key];
    if (!raw || raw.length === 0) {
      missingSymbols.push(key);
      continue;
    }
    const clean = normalizeOhlcvBars(raw);
    if (clean.bars.length < 2) {
      missingSymbols.push(key);
      continue;
    }
    normalizedSeries.push({ instrumentId: key, bars: clean.bars });
  }

  if (missingSymbols.length > 0) {
    limitations.push(
      `Historical daily OHLCV candles are unavailable for ${missingSymbols.length} holding(s) (${missingSymbols.join(', ')}). Portfolio historical curve and constant-share historical return require complete verified history across all active holdings and will not substitute fabricated prices.`,
    );
    return {
      dailySeries: [],
      monthlyReturns: [],
      timeWeightedReturn: {
        valuePct: null,
        status: normalizedSeries.length === 0 ? 'UNAVAILABLE' : 'INSUFFICIENT_DATA',
        method: 'CONSTANT_SHARE_HISTORICAL_RETURN',
        reason: `Verified historical candles are missing for ${missingSymbols.join(', ')}.`,
      },
      coverage: {
        status: normalizedSeries.length === 0 ? 'UNAVAILABLE' : 'PARTIAL',
        alignedTradingDays: 0,
        startDate: null,
        endDate: null,
        missingSymbols,
        limitations,
      },
    };
  }

  const matrix = buildAlignedReturnMatrix(normalizedSeries);
  if (matrix.alignedDatesWithAnchor.length < 2) {
    limitations.push(
      'Fewer than 2 overlapping verified IST trading sessions were found across portfolio holdings.',
    );
    return {
      dailySeries: [],
      monthlyReturns: [],
      timeWeightedReturn: {
        valuePct: null,
        status: 'INSUFFICIENT_DATA',
        method: 'CONSTANT_SHARE_HISTORICAL_RETURN',
        reason: 'Insufficient overlapping trading dates across portfolio holdings.',
      },
      coverage: {
        status: 'INSUFFICIENT_DATA',
        alignedTradingDays: matrix.alignedDatesWithAnchor.length,
        startDate: matrix.alignedDatesWithAnchor[0] ?? null,
        endDate:
          matrix.alignedDatesWithAnchor.length > 0
            ? matrix.alignedDatesWithAnchor[matrix.alignedDatesWithAnchor.length - 1]
            : null,
        missingSymbols: [],
        limitations,
      },
    };
  }

  // Filter aligned dates to the requested lookback window relative to the latest verified trading date
  const allDates = matrix.alignedDatesWithAnchor;
  const lookbackDays = resolvePortfolioPeriodDays(input.period);
  let startIdx = 0;
  if (lookbackDays !== null) {
    const endDays = parseUtcDateDays(allDates[allDates.length - 1]);
    const cutoffDays = endDays - lookbackDays;
    const foundIdx = allDates.findIndex((d) => parseUtcDateDays(d) >= cutoffDays);
    startIdx = foundIdx >= 0 ? foundIdx : 0;
  }

  const windowDates = allDates.slice(startIdx);
  if (windowDates.length < 2) {
    return {
      dailySeries: [],
      monthlyReturns: [],
      timeWeightedReturn: {
        valuePct: null,
        status: 'INSUFFICIENT_DATA',
        method: 'CONSTANT_SHARE_HISTORICAL_RETURN',
        reason: `Insufficient verified trading dates within the ${input.period} window.`,
      },
      coverage: {
        status: 'INSUFFICIENT_DATA',
        alignedTradingDays: windowDates.length,
        startDate: windowDates[0] ?? null,
        endDate: windowDates[windowDates.length - 1] ?? null,
        missingSymbols: [],
        limitations: [`Fewer than 2 aligned sessions exist in the selected ${input.period} window.`],
      },
    };
  }

  // Map external cash flows by date from recorded transactions (informational adjustment on dates within window)
  const cashFlowByDate = new Map<string, number>();
  for (const tx of input.transactions) {
    let flow = 0;
    if (tx.entryType === 'MANUAL_BUY_RECORD') {
      flow = tx.quantity * Number(tx.recordedPriceInr) + Number(tx.chargesInr);
    } else if (tx.entryType === 'MANUAL_SELL_RECORD') {
      flow = -(tx.quantity * Number(tx.recordedPriceInr) - Number(tx.chargesInr));
    }
    if (flow !== 0) {
      cashFlowByDate.set(tx.entryDate, round2((cashFlowByDate.get(tx.entryDate) ?? 0) + flow));
    }
  }

  // Compute daily portfolio value on each aligned session using current holding share counts
  // (explicitly disclosed as constant-share historical valuation unless full daily share replay is recorded)
  const quantities = matrix.instrumentIds.map((id) => qtyByInstrument.get(id) ?? 0);
  const dailySeries: DailyPerformancePoint[] = [];
  let cumulativeFactor = 1.0;

  let prevValue = 0;
  for (let idx = 0; idx < windowDates.length; idx++) {
    const matrixCol = startIdx + idx;
    const date = windowDates[idx];
    let dayValue = 0;
    for (let i = 0; i < matrix.instrumentIds.length; i++) {
      dayValue += quantities[i] * matrix.closesByInstrument[i][matrixCol];
    }
    dayValue = round2(dayValue);

    const extCf = cashFlowByDate.get(date) ?? 0;

    let dailyRet = 0;
    if (idx > 0 && prevValue > 0) {
      dailyRet = (dayValue - prevValue) / prevValue;
      cumulativeFactor *= 1 + dailyRet;
    }

    dailySeries.push({
      date,
      estimatedValueInr: dayValue,
      dailyReturnPct: round4(dailyRet * 100),
      cumulativeReturnPct: round2((cumulativeFactor - 1) * 100),
      normalizedIndex: round2(cumulativeFactor * 100),
      externalCashFlowInr: extCf,
    });

    prevValue = dayValue;
  }

  const totalTwrPct = round2((cumulativeFactor - 1) * 100);
  const calendarDays =
    parseUtcDateDays(windowDates[windowDates.length - 1]) - parseUtcDateDays(windowDates[0]);
  let annualizedPct: number | null = null;
  let annualizationNote: string | null = null;

  if (calendarDays >= 90 && cumulativeFactor > 0) {
    annualizedPct = round2((Math.pow(cumulativeFactor, 365 / calendarDays) - 1) * 100);
  } else {
    annualizationNote = `Annualized return is omitted because the aligned history spans ${calendarDays} calendar day(s) (< 90-day minimum).`;
  }

  // Monthly performance aggregation (compounded daily returns inside each YYYY-MM)
  const monthBuckets = new Map<
    string,
    { factor: number; days: number; startValue: number; endValue: number }
  >();
  for (let i = 1; i < dailySeries.length; i++) {
    const pt = dailySeries[i];
    const prevPt = dailySeries[i - 1];
    const month = pt.date.slice(0, 7);
    const existing = monthBuckets.get(month) ?? {
      factor: 1.0,
      days: 0,
      startValue: prevPt.estimatedValueInr,
      endValue: pt.estimatedValueInr,
    };
    existing.factor *= 1 + pt.dailyReturnPct / 100;
    existing.days += 1;
    existing.endValue = pt.estimatedValueInr;
    monthBuckets.set(month, existing);
  }

  const monthlyReturns: MonthlyPerformancePoint[] = [...monthBuckets.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([month, agg]) => ({
      month,
      returnPct: round2((agg.factor - 1) * 100),
      tradingDays: agg.days,
      startValueInr: agg.startValue,
      endValueInr: agg.endValue,
    }));

  limitations.push(
    'Historical daily curve values the portfolio using current tracked share quantities across overlapping verified daily closes (constant-share historical attribution).',
  );

  return {
    dailySeries,
    monthlyReturns,
    timeWeightedReturn: {
      valuePct: totalTwrPct,
      status: 'CALCULATED',
      method: 'CONSTANT_SHARE_HISTORICAL_RETURN',
      reason: null,
      annualizedPct,
      annualizationNote,
    },
    coverage: {
      status: 'COMPLETE',
      alignedTradingDays: windowDates.length,
      startDate: windowDates[0],
      endDate: windowDates[windowDates.length - 1],
      missingSymbols: [],
      limitations,
    },
  };
}

export interface BuildPortfolioPerformanceInput {
  portfolio: PortfolioTrackerEntity;
  holdings: TrackedHoldingEntity[];
  transactions: PortfolioTransactionEntity[];
  quotesByKey: Record<string, NormalizedMarketQuote | null | undefined>;
  instrumentsByKey: Record<string, InstrumentDirectoryRecord | null | undefined>;
  historicalBarsByKey: Record<string, NormalizedOhlcvBar[] | undefined>;
  snapshots: PortfolioPerformanceSnapshotEntity[];
  period: PortfolioAnalyticsPeriod;
  nowIso?: string;
}

export function buildPortfolioPerformanceReport(
  input: BuildPortfolioPerformanceInput,
): PortfolioPerformanceReport {
  const valuedAt = input.nowIso ?? new Date().toISOString();
  const valuationDate = toIstDateString(valuedAt) ?? valuedAt.slice(0, 10);

  // 1) Reuse Phase 9 exposure analysis (which reuses Phase 4 calculatePortfolioTrackingSummary)
  const allocation = buildPortfolioExposureAnalysis({
    portfolioId: input.portfolio.id,
    portfolioName: input.portfolio.name,
    holdings: input.holdings,
    quotesByKey: input.quotesByKey,
    instrumentsByKey: input.instrumentsByKey,
  });

  // 2) Replay non-executable transaction ledger
  const ledger = replayPortfolioLedger(input.transactions, input.holdings);

  // 3) Historical daily series & constant-share historical return
  const historical = computePortfolioHistoricalSeries({
    holdings: input.holdings,
    transactions: input.transactions,
    historicalBarsByKey: input.historicalBarsByKey,
    period: input.period,
  });

  // 4) Holding-level enriched performance table
  const holdingById = new Map<string, TrackedHoldingEntity>();
  for (const h of input.holdings) {
    holdingById.set(h.id, h);
  }

  const holdingsDetail: HoldingPerformanceDetail[] = allocation.holdingAllocations.map((alloc) => {
    const entity = holdingById.get(alloc.holdingId);
    const quote = input.quotesByKey[alloc.instrumentId] ?? null;
    const ledgerSym = ledger.bySymbol[alloc.instrumentId];

    const realizedPnlInr = ledgerSym?.realizedPnlInr ?? 0;
    const dividendIncomeInr = ledgerSym?.dividendIncomeInr ?? 0;
    const chargesInr = ledgerSym?.chargesInr ?? 0;

    const totalGainLossInr =
      alloc.unrealizedPnlInr !== null
        ? round2(alloc.unrealizedPnlInr + realizedPnlInr + dividendIncomeInr)
        : null;
    const totalReturnPct =
      totalGainLossInr !== null && alloc.investedAmountInr > 0
        ? round2((totalGainLossInr / alloc.investedAmountInr) * 100)
        : null;

    return {
      holdingId: alloc.holdingId,
      instrumentId: alloc.instrumentId,
      exchange: alloc.exchange,
      symbol: alloc.symbol,
      sector: alloc.sector,
      tags: entity?.tags ?? [],
      quantity: alloc.quantity,
      averagePurchasePriceInr: alloc.averagePurchasePriceInr,
      investedAmountInr: alloc.investedAmountInr,
      currentPriceInr: alloc.currentPriceInr,
      dayChangePct:
        quote &&
        typeof quote.changePercent === 'number' &&
        Number.isFinite(quote.changePercent)
          ? round2(quote.changePercent)
          : quote &&
              typeof quote.lastPrice === 'number' &&
              Number.isFinite(quote.lastPrice) &&
              quote.lastPrice > 0 &&
              typeof quote.previousClose === 'number' &&
              Number.isFinite(quote.previousClose) &&
              quote.previousClose > 0
            ? round2(((quote.lastPrice - quote.previousClose) / quote.previousClose) * 100)
            : null,
      currentEstimatedValueInr: alloc.currentEstimatedValueInr,
      unrealizedPnlInr: alloc.unrealizedPnlInr,
      unrealizedPnlPct: alloc.unrealizedPnlPct,
      realizedPnlInr,
      dividendIncomeInr,
      chargesInr,
      totalGainLossInr,
      totalReturnPct,
      allocationPct: alloc.allocationPct,
      allocationBasis: alloc.allocationBasis,
      priceFreshness: alloc.priceFreshness,
      stalePriceFlag: alloc.stalePriceFlag,
      missingPriceFlag: alloc.missingPriceFlag,
      purchaseDate: entity?.purchaseDate ?? '',
      notes: entity?.notes ?? '',
      quoteTimestamp: quote?.provenance.marketTimestamp ?? null,
    };
  });

  // Top & worst performers strictly from holdings with verified prices
  const pricedHoldings = holdingsDetail.filter((h) => h.unrealizedPnlPct !== null);
  const sortedByPerf = [...pricedHoldings].sort(
    (a, b) => (b.unrealizedPnlPct ?? 0) - (a.unrealizedPnlPct ?? 0),
  );
  const topPerformers = sortedByPerf.slice(0, 3);
  const worstPerformers = [...sortedByPerf].reverse().slice(0, 3);

  // Portfolio-level totals
  const totalGainLossInr =
    allocation.totalUnrealizedPnlInr !== null
      ? round2(
          allocation.totalUnrealizedPnlInr +
            ledger.totalRealizedPnlInr +
            ledger.totalDividendIncomeInr +
            ledger.totalOtherAdjustmentsInr,
        )
      : null;

  const simpleReturnPct =
    totalGainLossInr !== null && allocation.totalInvestedAmountInr > 0
      ? round2((totalGainLossInr / allocation.totalInvestedAmountInr) * 100)
      : null;

  const simpleReturn: ReturnMetricResult =
    simpleReturnPct !== null
      ? {
          valuePct: simpleReturnPct,
          status: 'CALCULATED',
          method: 'TOTAL_GAIN_OVER_INVESTED_COST',
          reason: null,
        }
      : {
          valuePct: null,
          status: input.holdings.length === 0 ? 'INSUFFICIENT_DATA' : 'UNAVAILABLE',
          method: 'TOTAL_GAIN_OVER_INVESTED_COST',
          reason:
            input.holdings.length === 0
              ? 'No holdings recorded in this portfolio.'
              : 'Current market prices are missing for one or more holdings.',
        };

  // 5) Money-Weighted Return (XIRR)
  const xirrFlowPrep = buildXirrCashFlows({
    holdings: input.holdings,
    ledger,
    valuationDate,
    terminalEstimatedValueInr: allocation.totalCurrentEstimatedValueInr,
  });

  let moneyWeightedReturnXirr: ReturnMetricResult;
  if (xirrFlowPrep.source === 'UNAVAILABLE') {
    moneyWeightedReturnXirr = {
      valuePct: null,
      status: 'INSUFFICIENT_DATA',
      method: 'XIRR_NEWTON_RAPHSON_BISECTION',
      reason: xirrFlowPrep.reason,
    };
  } else {
    const solved = computeXirr(xirrFlowPrep.cashFlows);
    moneyWeightedReturnXirr = {
      valuePct: solved.ratePct,
      status: solved.status,
      method:
        xirrFlowPrep.source === 'LEDGER_EXACT'
          ? 'XIRR_LEDGER_CASH_FLOWS'
          : 'XIRR_HOLDING_DATES_AND_LEDGER',
      reason: solved.reason,
    };
  }

  // 6) Data freshness aggregation
  const providerSet = new Set<string>();
  const staleSymbols: string[] = [];
  const missingSymbols: string[] = [];
  let missingHoldingCount = 0;
  let latestMarketTs: string | null = null;
  let hasDelayed = false;

  for (const h of holdingsDetail) {
    const quote = input.quotesByKey[h.instrumentId];
    const hasUsablePrice =
      !!quote &&
      typeof quote.lastPrice === 'number' &&
      Number.isFinite(quote.lastPrice) &&
      quote.lastPrice > 0 &&
      !h.missingPriceFlag;

    if (!hasUsablePrice) {
      missingHoldingCount++;
      if (!missingSymbols.includes(h.instrumentId)) {
        missingSymbols.push(h.instrumentId);
      }
      continue;
    }
    if (quote.provenance.sourceName) {
      providerSet.add(quote.provenance.sourceName);
    }
    const freshness: FeedFreshness = resolvePortfolioQuoteFreshness(quote, valuedAt);
    if (isFreshnessStale(freshness)) {
      staleSymbols.push(h.instrumentId);
    } else if (freshness === 'DELAYED' || quote.provenance.isDelayed) {
      hasDelayed = true;
    }
    if (
      quote.provenance.marketTimestamp &&
      (!latestMarketTs || quote.provenance.marketTimestamp > latestMarketTs)
    ) {
      latestMarketTs = quote.provenance.marketTimestamp;
    }
  }

  const overallFreshness: PortfolioPerformanceReport['freshness']['overallStatus'] =
    input.holdings.length === 0
      ? 'UNAVAILABLE'
      : missingHoldingCount === input.holdings.length
        ? 'UNAVAILABLE'
        : missingSymbols.length > 0
          ? 'PARTIAL'
          : staleSymbols.length > 0
            ? 'STALE'
            : hasDelayed
              ? 'DELAYED'
              : 'FRESH';

  const assumptionsAndLimitations = [
    ...allocation.assumptionsAndLimitations,
    ...ledger.warnings,
    ...historical.coverage.limitations,
  ];

  const { cashFlows: _omittedCashFlows, ...ledgerSummary } = ledger;

  return {
    portfolio: input.portfolio,
    period: input.period,
    valuedAt,
    trackingPolicy: 'MANUAL_TRACKING_ONLY',
    summary: {
      holdingCount: allocation.holdingCount,
      pricedHoldingCount: allocation.pricedHoldingCount,
      unpricedHoldingCount: allocation.unpricedHoldingCount,
      staleHoldingCount: allocation.staleHoldingCount,
      transactionCount: ledger.transactionCount,
      investedCapitalInr: allocation.totalInvestedAmountInr,
      estimatedMarketValueInr: allocation.totalCurrentEstimatedValueInr,
      pricedMarketValueInr: allocation.pricedCurrentEstimatedValueInr,
      unpricedInvestedExposureInr: allocation.unpricedInvestedExposureInr,
      unrealizedPnlInr: allocation.totalUnrealizedPnlInr,
      unrealizedPnlPct: allocation.totalUnrealizedPnlPct,
      realizedPnlInr: ledger.totalRealizedPnlInr,
      dividendIncomeInr: ledger.totalDividendIncomeInr,
      totalChargesInr: ledger.totalChargesInr,
      otherAdjustmentsInr: ledger.totalOtherAdjustmentsInr,
      totalGainLossInr,
      simpleReturnPct,
      valuationComplete: allocation.valuationComplete,
      dataCoveragePct: allocation.dataCoveragePct,
    },
    returnMetrics: {
      simpleReturn,
      timeWeightedReturn: historical.timeWeightedReturn,
      moneyWeightedReturnXirr,
    },
    holdings: holdingsDetail,
    topPerformers,
    worstPerformers,
    ledgerSummary,
    dailySeries: historical.dailySeries,
    monthlyReturns: historical.monthlyReturns,
    historicalCoverage: historical.coverage,
    allocation,
    freshness: {
      overallStatus: overallFreshness,
      providerNames: [...providerSet],
      latestMarketTimestamp: latestMarketTs,
      staleSymbols,
      missingSymbols,
    },
    snapshots: input.snapshots,
    assumptionsAndLimitations: [...new Set(assumptionsAndLimitations)],
    disclaimer: MANDATORY_PORTFOLIO_DISCLAIMER,
  };
}
