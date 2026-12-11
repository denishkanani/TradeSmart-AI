/**
 * @fileoverview Pure frontend helpers for TradeSmart AI Phase 3 Main Dashboard:
 * honest stock search, watchlist quota evaluation, and manual portfolio tracking math.
 */

export type ExchangeCode = 'NSE' | 'BSE';

export interface VerifiedInstrumentRecord {
  symbol: string;
  exchange: ExchangeCode;
  companyName: string;
  lastPriceInr: number | null;
  changePercent: number | null;
  dataTimestamp: string | null;
}

export interface WatchlistPreviewEntry {
  id: string;
  watchlistName: string;
  symbol: string;
  exchange: ExchangeCode;
  lastAvailablePriceInr: number | null;
  priceChangePct: number | null;
  dataTimestamp: string | null;
}

export interface ManualHoldingInput {
  id: string;
  symbol: string;
  exchange: ExchangeCode;
  quantity: number;
  averagePurchasePriceInr: number;
  purchaseDate: string;
  notes: string;
}

export interface ComputedHoldingAllocation {
  id: string;
  symbol: string;
  exchange: ExchangeCode;
  quantity: number;
  averagePurchasePriceInr: number;
  investedAmountInr: number;
  allocationPct: number;
  estimatedCurrentValueInr: number | null;
  unrealizedPnlInr: number | null;
  purchaseDate: string;
  notes: string;
}

export interface ManualPortfolioMetrics {
  holdingsCount: number;
  totalInvestedInr: number;
  estimatedCurrentValueInr: number | null;
  unrealizedPnlInr: number | null;
  unrealizedPnlPct: number | null;
  hasMissingMarketPrices: boolean;
  allocations: ComputedHoldingAllocation[];
}

function round2(value: number): number {
  return Number(value.toFixed(2));
}

export function formatInrAmount(amount: number | null): string {
  if (amount === null || !Number.isFinite(amount)) {
    return 'Unavailable';
  }
  return `₹${amount.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function validateManualHoldingDraft(draft: {
  symbol: string;
  exchange: string;
  quantity: string;
  averagePurchasePriceInr: string;
  purchaseDate: string;
}): string | null {
  const cleanSymbol = draft.symbol.trim().toUpperCase();
  if (!cleanSymbol || !/^[A-Z0-9._-]{1,20}$/.test(cleanSymbol)) {
    return 'Enter a valid NSE/BSE ticker symbol (1-20 uppercase alphanumeric characters).';
  }
  if (draft.exchange !== 'NSE' && draft.exchange !== 'BSE') {
    return 'Select NSE or BSE exchange.';
  }
  const qty = Number(draft.quantity);
  if (!Number.isFinite(qty) || qty <= 0) {
    return 'Quantity must be greater than zero.';
  }
  const avgPrice = Number(draft.averagePurchasePriceInr);
  if (!Number.isFinite(avgPrice) || avgPrice <= 0) {
    return 'Average purchase price (INR) must be greater than zero.';
  }
  if (!draft.purchaseDate || Number.isNaN(Date.parse(draft.purchaseDate))) {
    return 'Provide a valid purchase date.';
  }
  return null;
}

/**
 * Searches ONLY across verified/available instruments supplied to the function.
 * Never fabricates fallback symbols or prices when the feed list is empty.
 */
export function filterAvailableInstruments(
  instruments: VerifiedInstrumentRecord[],
  query: string,
  exchangeFilter: 'ALL' | ExchangeCode,
): VerifiedInstrumentRecord[] {
  const normalized = query.trim().toLowerCase();
  return instruments.filter((item) => {
    if (exchangeFilter !== 'ALL' && item.exchange !== exchangeFilter) {
      return false;
    }
    if (!normalized) return true;
    return (
      item.symbol.toLowerCase().includes(normalized) ||
      item.companyName.toLowerCase().includes(normalized)
    );
  });
}

/**
 * Computes manual portfolio cost basis and allocation purely from user-entered holdings.
 * Market values and unrealized P&L strictly return null unless verified market prices exist for every holding.
 */
export function computeManualPortfolioMetrics(
  holdings: ManualHoldingInput[],
  verifiedMarketPrices: Record<string, number | undefined> = {},
): ManualPortfolioMetrics {
  if (holdings.length === 0) {
    return {
      holdingsCount: 0,
      totalInvestedInr: 0,
      estimatedCurrentValueInr: null,
      unrealizedPnlInr: null,
      unrealizedPnlPct: null,
      hasMissingMarketPrices: false,
      allocations: [],
    };
  }

  let totalInvested = 0;
  const prepared = holdings.map((holding) => {
    const invested = round2(holding.quantity * holding.averagePurchasePriceInr);
    totalInvested += invested;
    return { holding, invested };
  });

  totalInvested = round2(totalInvested);

  let allPricesPresent = true;
  let totalEstimated = 0;

  const allocations: ComputedHoldingAllocation[] = prepared.map(({ holding, invested }) => {
    const key = `${holding.exchange}:${holding.symbol.toUpperCase()}`;
    const price = verifiedMarketPrices[key];
    const validPrice = typeof price === 'number' && Number.isFinite(price) && price >= 0;

    if (!validPrice) {
      allPricesPresent = false;
    }

    const estimatedCurrentValueInr = validPrice ? round2(holding.quantity * price) : null;
    if (estimatedCurrentValueInr !== null) {
      totalEstimated += estimatedCurrentValueInr;
    }

    const unrealizedPnlInr =
      estimatedCurrentValueInr !== null ? round2(estimatedCurrentValueInr - invested) : null;
    const allocationPct = totalInvested > 0 ? round2((invested / totalInvested) * 100) : 0;

    return {
      id: holding.id,
      symbol: holding.symbol.toUpperCase(),
      exchange: holding.exchange,
      quantity: holding.quantity,
      averagePurchasePriceInr: round2(holding.averagePurchasePriceInr),
      investedAmountInr: invested,
      allocationPct,
      estimatedCurrentValueInr,
      unrealizedPnlInr,
      purchaseDate: holding.purchaseDate,
      notes: holding.notes,
    };
  });

  const estimatedCurrentValueInr = allPricesPresent ? round2(totalEstimated) : null;
  const unrealizedPnlInr =
    estimatedCurrentValueInr !== null ? round2(estimatedCurrentValueInr - totalInvested) : null;
  const unrealizedPnlPct =
    unrealizedPnlInr !== null && totalInvested > 0 ? round2((unrealizedPnlInr / totalInvested) * 100) : null;

  return {
    holdingsCount: holdings.length,
    totalInvestedInr: totalInvested,
    estimatedCurrentValueInr,
    unrealizedPnlInr,
    unrealizedPnlPct,
    hasMissingMarketPrices: !allPricesPresent,
    allocations,
  };
}
