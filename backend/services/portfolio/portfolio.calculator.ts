/**
 * @fileoverview Deterministic manual portfolio tracking calculator.
 * Computes invested amount, estimated market value, unrealized P&L, and allocation without touching any wallet or order engine.
 */

import type { TrackedHoldingEntity } from '../../models/entities';
import type { PortfolioTrackingSummary, StockHoldingPerformance } from './portfolio.types';

function round2(value: number): number {
  return Number(value.toFixed(2));
}

export function calculatePortfolioTrackingSummary(
  portfolioId: string,
  holdings: TrackedHoldingEntity[],
  latestPricesByKey: Record<string, number | undefined> = {},
): PortfolioTrackingSummary {
  let totalInvested = 0;
  const rawInvested = holdings.map((h) => {
    const avgPrice = Number(h.averagePurchasePriceInr);
    if (!Number.isFinite(avgPrice) || avgPrice < 0 || !Number.isFinite(h.quantity) || h.quantity < 0) {
      throw new Error(`Invalid holding quantity or average price for ${h.exchange}:${h.symbol}.`);
    }
    const invested = round2(h.quantity * avgPrice);
    totalInvested += invested;
    return { holding: h, avgPrice, invested };
  });

  totalInvested = round2(totalInvested);

  let valuationComplete = holdings.length > 0;
  let totalEstimatedValue = 0;

  const stockBreakdown: StockHoldingPerformance[] = rawInvested.map(({ holding, avgPrice, invested }) => {
    const normalizedSymbol = holding.symbol.trim().toUpperCase().replace(/-EQ$/, '');
    const key = `${holding.exchange}:${normalizedSymbol}`;
    const latestPrice = latestPricesByKey[key];
    const hasPrice = typeof latestPrice === 'number' && Number.isFinite(latestPrice) && latestPrice > 0;

    if (!hasPrice) {
      valuationComplete = false;
    }

    const currentEstimatedValueInr = hasPrice ? round2(holding.quantity * latestPrice) : null;
    if (currentEstimatedValueInr !== null) {
      totalEstimatedValue += currentEstimatedValueInr;
    }

    const unrealizedPnlInr =
      currentEstimatedValueInr !== null ? round2(currentEstimatedValueInr - invested) : null;
    const unrealizedPnlPct =
      unrealizedPnlInr !== null && invested > 0 ? round2((unrealizedPnlInr / invested) * 100) : null;

    const allocationByCostPct = totalInvested > 0 ? round2((invested / totalInvested) * 100) : 0;

    return {
      holdingId: holding.id,
      exchange: holding.exchange,
      symbol: holding.symbol,
      quantity: holding.quantity,
      averagePurchasePriceInr: round2(avgPrice),
      investedAmountInr: invested,
      currentPriceInr: hasPrice ? round2(latestPrice) : null,
      currentEstimatedValueInr,
      unrealizedPnlInr,
      unrealizedPnlPct,
      allocationByCostPct,
      purchaseDate: holding.purchaseDate,
      notes: holding.notes,
    };
  });

  const totalCurrentEstimatedValueInr = valuationComplete ? round2(totalEstimatedValue) : null;
  const totalUnrealizedPnlInr =
    totalCurrentEstimatedValueInr !== null ? round2(totalCurrentEstimatedValueInr - totalInvested) : null;
  const totalUnrealizedPnlPct =
    totalUnrealizedPnlInr !== null && totalInvested > 0
      ? round2((totalUnrealizedPnlInr / totalInvested) * 100)
      : null;

  return {
    portfolioId,
    totalInvestedAmountInr: totalInvested,
    totalCurrentEstimatedValueInr,
    totalUnrealizedPnlInr,
    totalUnrealizedPnlPct,
    valuationComplete,
    stockBreakdown,
    trackingNotice:
      'Portfolio Tracking Only: TradeSmart AI calculates analytical estimates from manually logged holdings. It does not hold investment funds or execute trades.',
    valuedAt: new Date().toISOString(),
  };
}
