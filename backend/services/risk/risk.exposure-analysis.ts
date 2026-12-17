/**
 * @fileoverview Deterministic manual portfolio exposure and concentration analyzer (Phase 9).
 * Reuses Phase 4's calculatePortfolioTrackingSummary and exposes missing-price exposure,
 * stale-price flags, sector/exchange allocations, and HHI concentration transparently.
 */

import type { TrackedHoldingEntity } from '../../models/entities';
import type {
  FeedFreshness,
  InstrumentDirectoryRecord,
  NormalizedMarketQuote,
} from '../../providers/market_data/types';
import { calculatePortfolioTrackingSummary } from '../portfolio/portfolio.calculator';
import { computeConcentrationHhi, round2 } from './risk.calculations';
import type {
  BucketAllocationItem,
  PortfolioExposureAnalysis,
  PortfolioHoldingExposureItem,
} from './risk.types';
import { isFreshnessStale } from './risk.validation';

export interface PortfolioExposureInput {
  portfolioId: string;
  portfolioName: string;
  holdings: TrackedHoldingEntity[];
  quotesByKey: Record<string, NormalizedMarketQuote | null | undefined>;
  instrumentsByKey: Record<string, InstrumentDirectoryRecord | null | undefined>;
}

export function buildPortfolioExposureAnalysis(
  input: PortfolioExposureInput,
): PortfolioExposureAnalysis {
  const latestPricesByKey: Record<string, number | undefined> = {};
  for (const h of input.holdings) {
    const normalizedSymbol = h.symbol.trim().toUpperCase().replace(/-EQ$/, '');
    const key = `${h.exchange}:${normalizedSymbol}`;
    const q = input.quotesByKey[key];
    if (q && typeof q.lastPrice === 'number' && Number.isFinite(q.lastPrice) && q.lastPrice > 0) {
      latestPricesByKey[key] = q.lastPrice;
    }
  }

  const baseSummary = calculatePortfolioTrackingSummary(
    input.portfolioId,
    input.holdings,
    latestPricesByKey,
  );

  let pricedHoldingCount = 0;
  let unpricedHoldingCount = 0;
  let staleHoldingCount = 0;
  let pricedCurrentEstimatedValueInr = 0;
  let unpricedInvestedExposureInr = 0;

  // Determine effective valuation weight basis:
  // If all holdings have verified prices -> CURRENT_MARKET_VALUE
  // If some have verified prices -> MIXED_WITH_COST_FALLBACK (current market value for priced, invested cost for unpriced, explicitly disclosed)
  // If none have verified prices -> COST_BASIS_ONLY
  const holdingMeta = baseSummary.stockBreakdown.map((row, idx) => {
    const holding = input.holdings[idx];
    const normalizedSymbol = row.symbol.trim().toUpperCase().replace(/-EQ$/, '');
    const key = `${row.exchange}:${normalizedSymbol}`;
    const quote = input.quotesByKey[key] ?? null;
    const instrument = input.instrumentsByKey[key] ?? null;

    // Freshness is a quality label, not a price-availability test. A stale quote
    // remains numerically usable for an explicitly estimated valuation while its
    // stale flag is surfaced separately to the caller.
    const hasUsablePrice =
      typeof quote?.lastPrice === 'number' &&
      Number.isFinite(quote.lastPrice) &&
      quote.lastPrice > 0 &&
      row.currentPriceInr !== null;
    const missingPrice = !hasUsablePrice;
    const freshness: FeedFreshness | 'MISSING' = quote ? (quote.freshness ?? 'FRESH') : 'MISSING';
    const stalePrice = hasUsablePrice && isFreshnessStale(quote?.freshness ?? 'FRESH');

    if (missingPrice) {
      unpricedHoldingCount += 1;
      unpricedInvestedExposureInr += row.investedAmountInr;
    } else {
      pricedHoldingCount += 1;
      pricedCurrentEstimatedValueInr += row.currentEstimatedValueInr ?? 0;
    }
    if (stalePrice) {
      staleHoldingCount += 1;
    }

    const rawHoldingSector = holding.sector?.trim() ?? '';
    let sector = 'Unclassified';
    let sectorSource: PortfolioHoldingExposureItem['sectorSource'] = 'UNCLASSIFIED';
    if (instrument?.sector && instrument.sector.trim() && instrument.sector !== 'Unclassified') {
      sector = instrument.sector.trim();
      sectorSource = 'INSTRUMENT_MASTER';
    } else if (rawHoldingSector && rawHoldingSector.toLowerCase() !== 'unclassified') {
      sector = rawHoldingSector;
      sectorSource = 'HOLDING_RECORD';
    }

    const weightNumerator =
      row.currentEstimatedValueInr !== null ? row.currentEstimatedValueInr : row.investedAmountInr;
    const allocationBasis: PortfolioHoldingExposureItem['allocationBasis'] =
      row.currentEstimatedValueInr !== null ? 'CURRENT_MARKET_VALUE' : 'COST_BASIS_FALLBACK';

    return {
      row,
      holding,
      key,
      quote,
      sector,
      sectorSource,
      missingPrice,
      stalePrice,
      freshness,
      weightNumerator,
      allocationBasis,
    };
  });

  pricedCurrentEstimatedValueInr = round2(pricedCurrentEstimatedValueInr);
  unpricedInvestedExposureInr = round2(unpricedInvestedExposureInr);

  const valuationBasis: PortfolioExposureAnalysis['valuationBasis'] =
    input.holdings.length === 0
      ? 'COST_BASIS_ONLY'
      : unpricedHoldingCount === 0
        ? 'CURRENT_MARKET_VALUE'
        : pricedHoldingCount === 0
          ? 'COST_BASIS_ONLY'
          : 'MIXED_WITH_COST_FALLBACK';

  const totalWeightBase = holdingMeta.reduce((acc, m) => acc + m.weightNumerator, 0);

  const holdingAllocations: PortfolioHoldingExposureItem[] = holdingMeta
    .map((m) => ({
      holdingId: m.row.holdingId,
      instrumentId: m.key,
      exchange: m.row.exchange,
      symbol: m.row.symbol,
      sector: m.sector,
      sectorSource: m.sectorSource,
      quantity: m.row.quantity,
      averagePurchasePriceInr: m.row.averagePurchasePriceInr,
      investedAmountInr: m.row.investedAmountInr,
      currentPriceInr: m.row.currentPriceInr,
      currentEstimatedValueInr: m.row.currentEstimatedValueInr,
      unrealizedPnlInr: m.row.unrealizedPnlInr,
      unrealizedPnlPct: m.row.unrealizedPnlPct,
      allocationBasis: m.allocationBasis,
      allocationPct: totalWeightBase > 0 ? round2((m.weightNumerator / totalWeightBase) * 100) : 0,
      priceFreshness: m.freshness,
      stalePriceFlag: m.stalePrice,
      missingPriceFlag: m.missingPrice,
    }))
    .sort((a, b) => b.allocationPct - a.allocationPct);

  // Aggregate by instrument for concentration (merge duplicate symbols if present)
  const instrumentWeightMap = new Map<string, number>();
  for (const item of holdingAllocations) {
    instrumentWeightMap.set(
      item.instrumentId,
      (instrumentWeightMap.get(item.instrumentId) ?? 0) + item.allocationPct,
    );
  }
  const sortedInstrumentWeights = [...instrumentWeightMap.entries()].sort((a, b) => b[1] - a[1]);

  const largestEntry = sortedInstrumentWeights[0] ?? null;
  const top5Pct =
    sortedInstrumentWeights.length > 0
      ? round2(
          sortedInstrumentWeights.slice(0, 5).reduce((acc, [, w]) => acc + w, 0),
        )
      : null;

  const hhi = computeConcentrationHhi(sortedInstrumentWeights.map(([, w]) => w));

  // Sector buckets
  const sectorMap = new Map<
    string,
    {
      holdingCount: number;
      invested: number;
      currentVal: number | null;
      weightSum: number;
      verified: boolean;
    }
  >();
  for (const item of holdingAllocations) {
    const existing = sectorMap.get(item.sector) ?? {
      holdingCount: 0,
      invested: 0,
      currentVal: 0,
      weightSum: 0,
      verified: item.sectorSource !== 'UNCLASSIFIED',
    };
    existing.holdingCount += 1;
    existing.invested = round2(existing.invested + item.investedAmountInr);
    if (existing.currentVal !== null && item.currentEstimatedValueInr !== null) {
      existing.currentVal = round2(existing.currentVal + item.currentEstimatedValueInr);
    } else {
      existing.currentVal = null;
    }
    existing.weightSum += item.allocationPct;
    existing.verified = existing.verified && item.sectorSource !== 'UNCLASSIFIED';
    sectorMap.set(item.sector, existing);
  }

  const sectorAllocations: BucketAllocationItem[] = [...sectorMap.entries()]
    .map(([label, agg]) => ({
      label,
      holdingCount: agg.holdingCount,
      investedAmountInr: agg.invested,
      currentEstimatedValueInr: agg.currentVal,
      allocationPct: round2(agg.weightSum),
      verifiedClassification: agg.verified,
    }))
    .sort((a, b) => b.allocationPct - a.allocationPct);

  // Exchange buckets
  const exchangeMap = new Map<
    string,
    { holdingCount: number; invested: number; currentVal: number | null; weightSum: number }
  >();
  for (const item of holdingAllocations) {
    const existing = exchangeMap.get(item.exchange) ?? {
      holdingCount: 0,
      invested: 0,
      currentVal: 0,
      weightSum: 0,
    };
    existing.holdingCount += 1;
    existing.invested = round2(existing.invested + item.investedAmountInr);
    if (existing.currentVal !== null && item.currentEstimatedValueInr !== null) {
      existing.currentVal = round2(existing.currentVal + item.currentEstimatedValueInr);
    } else {
      existing.currentVal = null;
    }
    existing.weightSum += item.allocationPct;
    exchangeMap.set(item.exchange, existing);
  }

  const exchangeAllocations: BucketAllocationItem[] = [...exchangeMap.entries()]
    .map(([label, agg]) => ({
      label,
      holdingCount: agg.holdingCount,
      investedAmountInr: agg.invested,
      currentEstimatedValueInr: agg.currentVal,
      allocationPct: round2(agg.weightSum),
      verifiedClassification: true,
    }))
    .sort((a, b) => b.allocationPct - a.allocationPct);

  const missingPriceHoldings = holdingMeta
    .filter((m) => m.missingPrice)
    .map((m) => ({
      holdingId: m.row.holdingId,
      exchange: m.row.exchange,
      symbol: m.row.symbol,
      investedAmountInr: m.row.investedAmountInr,
      reason: 'No verified market quote available from active market data provider.',
    }));

  const stalePriceHoldings = holdingMeta
    .filter((m) => m.stalePrice && m.quote !== null)
    .map((m) => ({
      holdingId: m.row.holdingId,
      exchange: m.row.exchange,
      symbol: m.row.symbol,
      quoteTimestamp: m.quote?.provenance.marketTimestamp ?? null,
      freshness: m.quote!.freshness ?? 'STALE',
    }));

  const dataCoveragePct =
    input.holdings.length > 0
      ? round2((pricedHoldingCount / input.holdings.length) * 100)
      : 0;
  const unpricedExposurePctOfInvested =
    baseSummary.totalInvestedAmountInr > 0
      ? round2((unpricedInvestedExposureInr / baseSummary.totalInvestedAmountInr) * 100)
      : 0;

  const assumptionsAndLimitations: string[] = [
    'Portfolio metrics are calculated strictly from manually logged holdings. TradeSmart AI does not custody funds, hold cash balances, or execute brokerage orders.',
    'Brokerage fees, STT, stamp duty, taxes, dividends, and unrecorded corporate actions are not reflected in cost-basis or P&L estimates.',
  ];
  if (unpricedHoldingCount > 0) {
    assumptionsAndLimitations.push(
      `${unpricedHoldingCount} holding(s) (${unpricedExposurePctOfInvested.toFixed(1)}% of invested cost) lacked verified market quotes; total current portfolio value and unrealized P&L remain null rather than substituting zero.`,
    );
  }
  if (staleHoldingCount > 0) {
    assumptionsAndLimitations.push(
      `${staleHoldingCount} holding(s) used stale market quotes. Verify quote timestamps before relying on exposure weights.`,
    );
  }

  return {
    portfolioId: input.portfolioId,
    portfolioName: input.portfolioName,
    holdingCount: input.holdings.length,
    pricedHoldingCount,
    unpricedHoldingCount,
    staleHoldingCount,
    totalInvestedAmountInr: baseSummary.totalInvestedAmountInr,
    totalCurrentEstimatedValueInr: baseSummary.totalCurrentEstimatedValueInr,
    pricedCurrentEstimatedValueInr,
    unpricedInvestedExposureInr,
    unpricedExposurePctOfInvested,
    totalUnrealizedPnlInr: baseSummary.totalUnrealizedPnlInr,
    totalUnrealizedPnlPct: baseSummary.totalUnrealizedPnlPct,
    valuationBasis,
    valuationComplete: baseSummary.valuationComplete,
    dataCoveragePct,
    concentration: {
      largestHoldingSymbol: largestEntry ? largestEntry[0] : null,
      largestHoldingPct: largestEntry ? round2(largestEntry[1]) : null,
      top5HoldingsPct: top5Pct,
      hhiScore: hhi.hhiScore,
      effectiveNumberOfHoldings: hhi.effectiveNumberOfHoldings,
      concentrationTier: hhi.tier,
      concentrationLabel: hhi.label,
      concentrationDescription: hhi.description,
    },
    holdingAllocations,
    sectorAllocations,
    exchangeAllocations,
    missingPriceHoldings,
    stalePriceHoldings,
    assumptionsAndLimitations,
  };
}