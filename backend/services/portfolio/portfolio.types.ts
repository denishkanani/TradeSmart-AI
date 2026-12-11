/**
 * @fileoverview Manual Portfolio Tracking contracts.
 * TradeSmart AI tracks user-entered holdings for analytical insight ONLY.
 * No brokerage connection, no investment wallet, and no trade execution.
 */

import type { TrackedHoldingEntity } from '../../models/entities';
import type { Exchange } from '../../schemas/market.schema';

export interface ManualHoldingInput {
  exchange: Exchange;
  symbol: string;
  quantity: number;
  averagePurchasePriceInr: number;
  purchaseDate: string; // YYYY-MM-DD
  sector?: string;
  notes?: string;
}

export interface StockHoldingPerformance {
  holdingId: string;
  exchange: Exchange;
  symbol: string;
  quantity: number;
  averagePurchasePriceInr: number;
  investedAmountInr: number;
  currentPriceInr: number | null;
  currentEstimatedValueInr: number | null;
  unrealizedPnlInr: number | null;
  unrealizedPnlPct: number | null;
  allocationByCostPct: number;
  purchaseDate: string;
  notes: string;
}

export interface PortfolioTrackingSummary {
  portfolioId: string;
  totalInvestedAmountInr: number;
  totalCurrentEstimatedValueInr: number | null;
  totalUnrealizedPnlInr: number | null;
  totalUnrealizedPnlPct: number | null;
  valuationComplete: boolean;
  stockBreakdown: StockHoldingPerformance[];
  trackingNotice: string;
  valuedAt: string;
}

export interface PortfolioTrackingServiceContract {
  summarizeHoldings(
    portfolioId: string,
    holdings: TrackedHoldingEntity[],
    latestPricesByKey: Record<string, number | undefined>,
  ): PortfolioTrackingSummary;
}
