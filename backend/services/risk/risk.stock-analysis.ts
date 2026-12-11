/**
 * @fileoverview Deterministic individual NSE/BSE stock risk analysis engine (Phase 9).
 * Combines verified OHLCV history, Phase 6/7 technical indicators, liquidity/volume risk,
 * transparent historical volatility classification, and provenance evidence references.
 */

import type {
  FeedFreshness,
  InstrumentDirectoryRecord,
  MarketDataProvenance,
  NormalizedMarketQuote,
  NormalizedOhlcvBar,
} from '../../providers/market_data/types';
import type { Exchange } from '../../schemas/market.schema';
import type { EvidenceReferenceItem } from '../ai/ai.types';
import { calculateScreenerTechnicalMetrics } from '../screener/technicalMetrics';
import {
  computeDownsideVolatilityAnnualizedPct,
  computeDrawdownAnalysis,
  computeHistoricalPriceGaps,
  computeHistoricalVolatility,
  computeReturnDistribution,
  computeRollingVolatilitySeries,
  computeSampleStdDev,
  computeSimpleDailyReturns,
  round2,
  round4,
} from './risk.calculations';
import { classifyHistoricalVolatility } from './risk.metrics';
import { normalizeOhlcvBars } from './risk.normalization';
import type {
  RiskAnalysisDepth,
  StockLiquidityVolumeRiskMetrics,
  StockMomentumTrendRiskMetrics,
  StockPriceRiskMetrics,
  StockRiskAnalysisReport,
  VolatilityThresholdConfig,
} from './risk.types';
import { MANDATORY_RISK_DISCLAIMER } from './risk.types';
import { isFreshnessStale } from './risk.validation';

export interface StockRiskBuildInput {
  exchange: Exchange;
  symbol: string;
  instrument: InstrumentDirectoryRecord | null;
  quote: NormalizedMarketQuote | null;
  candles: NormalizedOhlcvBar[];
  provenance: MarketDataProvenance | null;
  freshness?: FeedFreshness;
  lookbackPeriod: '1M' | '3M' | '6M' | '1Y';
  effectiveLookbackDays: number;
  depth: RiskAnalysisDepth;
  tier: 'FREE' | 'PAID';
  thresholds: VolatilityThresholdConfig;
}

function buildLiquidityVolumeRisk(
  bars: Array<{ close: number; volume: number | null }>,
  latestQuoteVolume: number | null,
  latestPrice: number | null,
): StockLiquidityVolumeRiskMetrics {
  const limitations = [
    'Bid/ask spread and real-time exchange order-book depth are not supplied by the current market data feed.',
    'Volume analytics reflect historical traded share counts only and do not guarantee execution liquidity during market stress.',
  ];

  if (bars.length === 0) {
    return {
      status: 'UNAVAILABLE',
      volumeCoveragePct: 0,
      validVolumeDays: 0,
      averageDailyVolume: null,
      latestVolume: latestQuoteVolume,
      latestVolumeVsAvgRatio: null,
      volumeConsistencyCv: null,
      volumeConsistencyLabel: 'UNAVAILABLE',
      turnoverApproxInr: null,
      bidAskSpreadAvailable: false,
      orderBookDepthAvailable: false,
      limitations: ['No verified daily OHLCV bars available for volume risk evaluation.', ...limitations],
    };
  }

  const validVolumes = bars
    .map((b) => b.volume)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0);

  const coveragePct = round2((validVolumes.length / bars.length) * 100);
  if (validVolumes.length === 0) {
    return {
      status: 'UNAVAILABLE',
      volumeCoveragePct: 0,
      validVolumeDays: 0,
      averageDailyVolume: null,
      latestVolume: latestQuoteVolume,
      latestVolumeVsAvgRatio: null,
      volumeConsistencyCv: null,
      volumeConsistencyLabel: 'UNAVAILABLE',
      turnoverApproxInr: null,
      bidAskSpreadAvailable: false,
      orderBookDepthAvailable: false,
      limitations: [
        'Volume values are unavailable (null) in the historical candle series; missing volumes are never converted to zero.',
        ...limitations,
      ],
    };
  }

  const avgVol = validVolumes.reduce((acc, v) => acc + v, 0) / validVolumes.length;
  const latestBarVol = bars[bars.length - 1]?.volume ?? null;
  const effectiveLatestVol = latestQuoteVolume ?? latestBarVol;
  const latestRatio =
    effectiveLatestVol !== null && avgVol > 0 ? round2(effectiveLatestVol / avgVol) : null;

  const stdVol = computeSampleStdDev(validVolumes);
  const cv = stdVol !== null && avgVol > 0 ? round4(stdVol / avgVol) : null;
  let consistencyLabel: StockLiquidityVolumeRiskMetrics['volumeConsistencyLabel'] = 'UNAVAILABLE';
  if (cv !== null) {
    if (cv < 0.35) consistencyLabel = 'CONSISTENT_VOLUME';
    else if (cv < 0.75) consistencyLabel = 'MODERATE_VARIABILITY';
    else consistencyLabel = 'IRREGULAR_VOLUME';
  }

  const refPrice = latestPrice ?? bars[bars.length - 1]?.close ?? null;
  const turnoverApproxInr = refPrice !== null && avgVol > 0 ? round2(avgVol * refPrice) : null;

  const status: StockLiquidityVolumeRiskMetrics['status'] =
    coveragePct >= 90 ? 'AVAILABLE' : 'PARTIAL';

  if (status === 'PARTIAL') {
    limitations.unshift(
      `Only ${validVolumes.length} of ${bars.length} trading days (${coveragePct}%) included non-null volume figures.`,
    );
  }

  return {
    status,
    volumeCoveragePct: coveragePct,
    validVolumeDays: validVolumes.length,
    averageDailyVolume: Math.round(avgVol),
    latestVolume: effectiveLatestVol !== null ? Math.round(effectiveLatestVol) : null,
    latestVolumeVsAvgRatio: latestRatio,
    volumeConsistencyCv: cv,
    volumeConsistencyLabel: consistencyLabel,
    turnoverApproxInr,
    bidAskSpreadAvailable: false,
    orderBookDepthAvailable: false,
    limitations,
  };
}

function buildMomentumTrendRisk(
  rawCandles: NormalizedOhlcvBar[],
  closes: number[],
  returns: number[],
  referencePrice: number | null,
  referenceVolume: number | null,
): StockMomentumTrendRiskMetrics {
  const tech = calculateScreenerTechnicalMetrics(rawCandles, referencePrice, referenceVolume);
  const refPrice = referencePrice ?? (closes.length > 0 ? closes[closes.length - 1] : null);

  const rsi14 = tech.rsi14;
  let rsiZone: StockMomentumTrendRiskMetrics['rsiZone'] = 'UNAVAILABLE';
  if (rsi14 !== null) {
    if (rsi14 >= 70) rsiZone = 'OVERBOUGHT_ZONE';
    else if (rsi14 <= 30) rsiZone = 'OVERSOLD_ZONE';
    else rsiZone = 'NEUTRAL_ZONE';
  }

  const distSma20 =
    refPrice !== null && tech.sma20 !== null && tech.sma20 > 0
      ? round2(((refPrice - tech.sma20) / tech.sma20) * 100)
      : null;
  const distSma50 =
    refPrice !== null && tech.sma50 !== null && tech.sma50 > 0
      ? round2(((refPrice - tech.sma50) / tech.sma50) * 100)
      : null;

  // Volatility expansion: 10-day recent vol vs full-window vol
  let volExpansionRatio: number | null = null;
  let volRegime: StockMomentumTrendRiskMetrics['volatilityRegime'] = 'UNAVAILABLE';
  if (returns.length >= 20) {
    const recent10 = returns.slice(-10);
    const stdRecent = computeSampleStdDev(recent10);
    const stdAll = computeSampleStdDev(returns);
    if (stdRecent !== null && stdAll !== null && stdAll > 1e-9) {
      volExpansionRatio = round2(stdRecent / stdAll);
      if (volExpansionRatio >= 1.25) volRegime = 'EXPANDING';
      else if (volExpansionRatio <= 0.75) volRegime = 'CONTRACTING';
      else volRegime = 'STABLE';
    }
  }

  // Trend instability (choppiness proxy): proportion of sign flips in daily returns over last 20 returns
  let trendInstabilityScore: number | null = null;
  let trendStabilityLabel: StockMomentumTrendRiskMetrics['trendStabilityLabel'] = 'UNAVAILABLE';
  if (returns.length >= 10) {
    const recent = returns.slice(-20);
    let flips = 0;
    let transitions = 0;
    for (let i = 1; i < recent.length; i++) {
      if (recent[i] === 0 || recent[i - 1] === 0) continue;
      transitions += 1;
      if ((recent[i] > 0 && recent[i - 1] < 0) || (recent[i] < 0 && recent[i - 1] > 0)) {
        flips += 1;
      }
    }
    if (transitions > 0) {
      trendInstabilityScore = round2((flips / transitions) * 100);
      if (trendInstabilityScore < 40) trendStabilityLabel = 'STABLE_DIRECTION';
      else if (trendInstabilityScore < 60) trendStabilityLabel = 'MODERATE_CHOP';
      else trendStabilityLabel = 'HIGH_CHOP';
    }
  }

  // Momentum deterioration observation (descriptive, NOT a sell signal)
  let momentumDeteriorationFlag: boolean | null = null;
  if (tech.macdStatus !== null && distSma20 !== null) {
    momentumDeteriorationFlag = tech.macdStatus === 'BEARISH' && distSma20 < 0;
  }

  const notes: string[] = [];
  if (rsiZone === 'OVERBOUGHT_ZONE') {
    notes.push(`RSI(14) is ${rsi14?.toFixed(2)} (>= 70), historically indicating stretched short-term upward momentum.`);
  } else if (rsiZone === 'OVERSOLD_ZONE') {
    notes.push(`RSI(14) is ${rsi14?.toFixed(2)} (<= 30), historically indicating sustained recent selling pressure.`);
  }
  if (volRegime === 'EXPANDING' && volExpansionRatio !== null) {
    notes.push(`Recent 10-day volatility is ${volExpansionRatio.toFixed(2)}x the window baseline, reflecting widening price swings.`);
  }
  if (momentumDeteriorationFlag === true) {
    notes.push('MACD histogram is negative while price sits below SMA(20), reflecting weakening short-term momentum.');
  }
  if (notes.length === 0) {
    notes.push('Technical indicators describe historical price posture only and do not predict future direction.');
  }

  return {
    rsi14,
    rsiZone,
    sma20: tech.sma20,
    sma50: tech.sma50,
    ema20: tech.ema20,
    distanceFromSma20Pct: distSma20,
    distanceFromSma50Pct: distSma50,
    macdStatus: tech.macdStatus ?? 'UNAVAILABLE',
    bollingerPosition: tech.bollingerPosition ?? 'UNAVAILABLE',
    volatilityExpansionRatio: volExpansionRatio,
    volatilityRegime: volRegime,
    trendInstabilityScore,
    trendStabilityLabel,
    momentumDeteriorationFlag,
    notes,
  };
}

export function buildStockRiskAnalysis(input: StockRiskBuildInput): StockRiskAnalysisReport {
  const normalized = normalizeOhlcvBars(input.candles);
  const bars = normalized.bars;
  const dates = bars.map((b) => b.date);
  const closes = bars.map((b) => b.close);
  const returns = computeSimpleDailyReturns(closes);

  const hasSufficientHistory = closes.length >= 6 && returns.length >= 5;
  const vol = hasSufficientHistory
    ? computeHistoricalVolatility(closes)
    : { dailyVolatilityPct: null, annualizedVolatilityPct: null };
  const downsideVol = hasSufficientHistory
    ? computeDownsideVolatilityAnnualizedPct(returns)
    : null;
  const drawdown = hasSufficientHistory
    ? computeDrawdownAnalysis(dates, closes)
    : {
        maxDrawdownPct: null,
        maxDrawdownPeakDate: null,
        maxDrawdownTroughDate: null,
        currentDrawdownFromPeakPct: null,
        series: [],
      };

  const fullRollingSeries = hasSufficientHistory
    ? computeRollingVolatilitySeries(dates, closes, 20)
    : [];
  const rollingLatest =
    fullRollingSeries.length > 0
      ? fullRollingSeries[fullRollingSeries.length - 1].annualizedVolatilityPct
      : null;

  const isDetailed = input.depth === 'DETAILED';
  const returnDistribution =
    isDetailed && hasSufficientHistory ? computeReturnDistribution(returns) : null;
  const overnightGaps =
    isDetailed && hasSufficientHistory ? computeHistoricalPriceGaps(bars) : null;

  const priceRisk: StockPriceRiskMetrics = {
    status: hasSufficientHistory ? 'AVAILABLE' : 'INSUFFICIENT_DATA',
    observationDays: bars.length,
    dailyReturnCount: returns.length,
    dailyVolatilityPct: vol.dailyVolatilityPct,
    annualizedVolatilityPct: vol.annualizedVolatilityPct,
    downsideVolatilityAnnualizedPct: isDetailed ? downsideVol : null,
    maxDrawdownPct: drawdown.maxDrawdownPct,
    maxDrawdownPeakDate: drawdown.maxDrawdownPeakDate,
    maxDrawdownTroughDate: drawdown.maxDrawdownTroughDate,
    currentDrawdownFromPeakPct: drawdown.currentDrawdownFromPeakPct,
    rollingVolatility20dLatestPct: isDetailed ? rollingLatest : null,
    rollingVolatilitySeries: isDetailed ? fullRollingSeries : [],
    drawdownSeries: isDetailed ? drawdown.series : drawdown.series.slice(-30),
    returnDistribution,
    overnightGaps,
  };

  const classification = classifyHistoricalVolatility(
    vol.annualizedVolatilityPct,
    bars.length,
    returns.length,
    input.thresholds,
  );

  const momentumTrendRisk = buildMomentumTrendRisk(
    input.candles,
    closes,
    returns,
    input.quote?.lastPrice ?? null,
    input.quote?.volume ?? null,
  );

  const liquidityVolumeRisk = buildLiquidityVolumeRisk(
    bars,
    input.quote?.volume ?? null,
    input.quote?.lastPrice ?? null,
  );

  const freshness: FeedFreshness =
    input.freshness ?? input.quote?.freshness ?? 'UNAVAILABLE';
  const staleFlag = isFreshnessStale(freshness);
  const coverageNotes: string[] = [];
  if (!hasSufficientHistory) {
    coverageNotes.push(
      `Only ${bars.length} valid daily OHLCV bars were available (minimum 6 bars / 5 returns required for volatility & drawdown analysis).`,
    );
  }
  if (normalized.skippedInvalidCount > 0) {
    coverageNotes.push(
      `${normalized.skippedInvalidCount} invalid or non-positive OHLCV bar(s) were excluded rather than coerced to zero.`,
    );
  }
  if (staleFlag) {
    coverageNotes.push(
      `Latest quote freshness is ${freshness}; risk calculations reflect the latest verified historical dataset available.`,
    );
  }
  if (!isDetailed) {
    coverageNotes.push(
      'Free tier provides core historical volatility, max drawdown, and liquidity metrics. Upgrade to Paid for downside volatility, rolling volatility curves, return distribution, overnight gap analysis, and extended 1Y lookback.',
    );
  }

  const instrumentId = `${input.exchange}:${input.symbol.toUpperCase()}`;
  const providerId = input.provenance?.sourceId ?? input.quote?.provenance.sourceId ?? 'unconfigured';
  const feedMode = input.provenance?.feedMode ?? input.quote?.provenance.feedMode ?? 'HISTORICAL';
  const quoteTimestamp = input.quote?.provenance.marketTimestamp ?? null;
  const nowIso = new Date().toISOString();

  const isLive = feedMode === 'LIVE';
  const isDelayed = feedMode === 'DELAYED';
  const candleDateRange =
    normalized.startDate && normalized.endDate
      ? { from: normalized.startDate, to: normalized.endDate, count: bars.length }
      : null;

  const evidenceReferences: EvidenceReferenceItem[] = [];
  if (input.quote) {
    evidenceReferences.push({
      evidenceId: `EV-QUOTE-${input.exchange}-${input.symbol.toUpperCase()}`,
      sourceProvider: providerId,
      instrumentId,
      exchange: input.exchange,
      dataType: 'EQUITY_QUOTE',
      observationTimestamp: quoteTimestamp ?? nowIso,
      feedMode,
      isLive,
      isDelayed,
      candleDateRange: null,
      freshness: input.quote.freshness ?? freshness,
      summary: `Last price INR ${input.quote.lastPrice !== null ? input.quote.lastPrice.toFixed(2) : 'N/A'}, change ${input.quote.changePercent !== null ? `${input.quote.changePercent.toFixed(2)}%` : 'N/A'}.`,
      verifiedNumbers: [
        ...(input.quote.lastPrice !== null ? [input.quote.lastPrice] : []),
        ...(input.quote.changePercent !== null ? [input.quote.changePercent] : []),
      ],
    });
  }
  evidenceReferences.push({
    evidenceId: `EV-OHLCV-${input.exchange}-${input.symbol.toUpperCase()}`,
    sourceProvider: providerId,
    instrumentId,
    exchange: input.exchange,
    dataType: 'HISTORICAL_OHLCV',
    observationTimestamp: normalized.endDate ? `${normalized.endDate}T15:30:00+05:30` : nowIso,
    feedMode,
    isLive,
    isDelayed,
    candleDateRange,
    freshness,
    summary: `${bars.length} verified daily candles (${normalized.startDate ?? 'N/A'} to ${normalized.endDate ?? 'N/A'}).`,
    verifiedNumbers: [bars.length],
  });
  evidenceReferences.push({
    evidenceId: `EV-RISK-${input.exchange}-${input.symbol.toUpperCase()}`,
    sourceProvider: 'tradesmart-deterministic-risk-engine',
    instrumentId,
    exchange: input.exchange,
    dataType: 'DETERMINISTIC_RISK_METRICS',
    observationTimestamp: nowIso,
    feedMode,
    isLive,
    isDelayed,
    candleDateRange,
    freshness,
    summary: `Classification: ${classification.label}; Annualized Vol: ${vol.annualizedVolatilityPct !== null ? `${vol.annualizedVolatilityPct.toFixed(2)}%` : 'Insufficient Data'}; Max Drawdown: ${drawdown.maxDrawdownPct !== null ? `${drawdown.maxDrawdownPct.toFixed(2)}%` : 'Insufficient Data'}.`,
    verifiedNumbers: [
      ...(vol.annualizedVolatilityPct !== null ? [vol.annualizedVolatilityPct] : []),
      ...(drawdown.maxDrawdownPct !== null ? [drawdown.maxDrawdownPct] : []),
    ],
  });

  return {
    reportType: 'STOCK_RISK',
    instrument: {
      instrumentId,
      exchange: input.exchange,
      symbol: input.symbol.toUpperCase(),
      companyName: input.instrument?.companyName ?? input.quote?.companyName ?? input.symbol.toUpperCase(),
      sector: input.instrument?.sector ?? null,
      lastPrice: input.quote?.lastPrice ?? null,
      changePercent: input.quote?.changePercent ?? null,
      quoteTimestamp,
    },
    classification,
    priceRisk,
    momentumTrendRisk,
    liquidityVolumeRisk,
    dataCoverage: {
      candleCount: bars.length,
      startDate: normalized.startDate,
      endDate: normalized.endDate,
      missingOrInvalidBarsSkipped: normalized.skippedInvalidCount,
      stalePriceFlag: staleFlag,
      coverageNotes,
    },
    provenance: input.provenance,
    evidenceReferences,
    calculationMetadata: {
      calculatedAt: nowIso,
      lookbackPeriod: input.lookbackPeriod,
      effectiveLookbackDays: input.effectiveLookbackDays,
      annualizationFactor: 252,
      dataFeedMode: feedMode,
      providerId,
      freshness,
      staleDataWarning: staleFlag,
      stalenessDetails: staleFlag
        ? `Market quote freshness reported as ${freshness}. Verify timestamps before making analytical conclusions.`
        : null,
      depth: input.depth,
      tier: input.tier,
      cached: false,
    },
    aiExplanation: {
      status: 'NOT_REQUESTED',
      summary: null,
      keyRiskDrivers: [],
      educationalContext: [],
      limitations: [],
      evidenceIdsUsed: [],
      providerId: 'none',
      modelId: 'none',
      generatedAt: null,
      disclaimer: MANDATORY_RISK_DISCLAIMER,
      message: null,
    },
    disclaimer: MANDATORY_RISK_DISCLAIMER,
  };
}
