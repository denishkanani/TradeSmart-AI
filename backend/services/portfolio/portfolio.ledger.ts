/**
 * @fileoverview Deterministic non-executable historical transaction ledger accounting engine (Phase 10).
 * Uses Weighted-Average Cost Basis accounting for partial/full sales, tracks dividends,
 * brokerage/statutory charges, bonus share issues, and split ratio adjustments.
 * NEVER invents missing buy lots or executes brokerage orders.
 */

import type {
  PortfolioTransactionEntity,
  PortfolioTransactionType,
  TrackedHoldingEntity,
} from '../../models/entities';
import type {
  LedgerAccountingSummary,
  LedgerCashFlowPoint,
  LedgerSymbolSummary,
} from './portfolio.intelligence.types';

function round2(value: number): number {
  return Number(value.toFixed(2));
}

function round4(value: number): number {
  return Number(value.toFixed(4));
}

const SAME_DAY_ORDER: Record<PortfolioTransactionType, number> = {
  SPLIT_ADJUSTMENT: 1,
  BONUS_RECORD: 2,
  MANUAL_BUY_RECORD: 3,
  DIVIDEND_RECORD: 4,
  OTHER_ADJUSTMENT: 5,
  MANUAL_SELL_RECORD: 6,
};

function sortTransactionsChronologically(
  transactions: PortfolioTransactionEntity[],
): PortfolioTransactionEntity[] {
  return [...transactions].sort((a, b) => {
    const dateCmp = a.entryDate.localeCompare(b.entryDate);
    if (dateCmp !== 0) return dateCmp;
    const typeCmp = (SAME_DAY_ORDER[a.entryType] ?? 99) - (SAME_DAY_ORDER[b.entryType] ?? 99);
    if (typeCmp !== 0) return typeCmp;
    return a.createdAt.localeCompare(b.createdAt);
  });
}

export function replayPortfolioLedger(
  transactions: PortfolioTransactionEntity[],
  holdings: TrackedHoldingEntity[],
): LedgerAccountingSummary {
  const ordered = sortTransactionsChronologically(transactions);

  const bySymbolMap = new Map<string, LedgerSymbolSummary>();
  const cashFlows: LedgerCashFlowPoint[] = [];
  const warnings: string[] = [];

  let totalRealizedPnl = 0;
  let totalDividendIncome = 0;
  let totalCharges = 0;
  let totalOtherAdjustments = 0;
  let totalBuyCost = 0;
  let totalSellProceeds = 0;
  let corporateActionCount = 0;
  let historyComplete = true;

  const getOrInitSymbol = (exchange: 'NSE' | 'BSE', symbol: string): LedgerSymbolSummary => {
    const upper = symbol.toUpperCase();
    const key = `${exchange}:${upper}`;
    let existing = bySymbolMap.get(key);
    if (!existing) {
      existing = {
        instrumentId: key,
        exchange,
        symbol: upper,
        buyCount: 0,
        sellCount: 0,
        dividendCount: 0,
        corporateActionCount: 0,
        adjustmentCount: 0,
        totalBoughtQty: 0,
        totalSoldQty: 0,
        ledgerOpenQty: 0,
        ledgerAverageCostInr: null,
        ledgerOpenCostBasisInr: 0,
        realizedPnlInr: 0,
        dividendIncomeInr: 0,
        chargesInr: 0,
        otherAdjustmentsInr: 0,
        oversoldWarning: false,
      };
      bySymbolMap.set(key, existing);
    }
    return existing;
  };

  for (const tx of ordered) {
    const sym = getOrInitSymbol(tx.exchange, tx.symbol);
    const qty = Number.isFinite(tx.quantity) && tx.quantity >= 0 ? tx.quantity : 0;
    const price = Number(tx.recordedPriceInr);
    const safePrice = Number.isFinite(price) && price >= 0 ? price : 0;
    const charges = Number(tx.chargesInr);
    const safeCharges = Number.isFinite(charges) && charges >= 0 ? charges : 0;
    const cashAmount = tx.cashAmountInr !== null ? Number(tx.cashAmountInr) : null;
    const safeCashAmount =
      cashAmount !== null && Number.isFinite(cashAmount) && cashAmount >= 0 ? cashAmount : null;

    sym.chargesInr = round2(sym.chargesInr + safeCharges);
    totalCharges = round2(totalCharges + safeCharges);

    switch (tx.entryType) {
      case 'MANUAL_BUY_RECORD': {
        const grossCost = qty * safePrice;
        const netOutflow = grossCost + safeCharges;
        sym.buyCount += 1;
        sym.totalBoughtQty = round4(sym.totalBoughtQty + qty);
        sym.ledgerOpenQty = round4(sym.ledgerOpenQty + qty);
        sym.ledgerOpenCostBasisInr = round2(sym.ledgerOpenCostBasisInr + netOutflow);
        sym.ledgerAverageCostInr =
          sym.ledgerOpenQty > 0 ? round2(sym.ledgerOpenCostBasisInr / sym.ledgerOpenQty) : null;
        totalBuyCost = round2(totalBuyCost + netOutflow);
        if (netOutflow > 0) {
          cashFlows.push({
            date: tx.entryDate,
            amountInr: round2(-netOutflow),
            label: `Manual buy record: ${sym.instrumentId} (${qty} sh)`,
          });
        }
        break;
      }

      case 'MANUAL_SELL_RECORD': {
        sym.sellCount += 1;
        sym.totalSoldQty = round4(sym.totalSoldQty + qty);
        const grossProceeds = qty * safePrice;
        const netProceeds = grossProceeds - safeCharges;
        totalSellProceeds = round2(totalSellProceeds + netProceeds);

        if (qty > sym.ledgerOpenQty + 1e-6) {
          sym.oversoldWarning = true;
          historyComplete = false;
          warnings.push(
            `Recorded sell of ${qty} shares for ${sym.instrumentId} on ${tx.entryDate} exceeds prior recorded ledger balance (${sym.ledgerOpenQty}). Realized P&L is computed only on the covered quantity; missing historical buy entries were not fabricated.`,
          );
          const coveredQty = Math.max(0, sym.ledgerOpenQty);
          const avgCost = coveredQty > 0 ? sym.ledgerOpenCostBasisInr / coveredQty : 0;
          const coveredProceeds = qty > 0 ? (netProceeds * coveredQty) / qty : 0;
          const realized = round2(coveredProceeds - coveredQty * avgCost);
          sym.realizedPnlInr = round2(sym.realizedPnlInr + realized);
          totalRealizedPnl = round2(totalRealizedPnl + realized);
          sym.ledgerOpenQty = 0;
          sym.ledgerOpenCostBasisInr = 0;
          sym.ledgerAverageCostInr = null;
        } else if (qty > 0) {
          const avgCost = sym.ledgerOpenQty > 0 ? sym.ledgerOpenCostBasisInr / sym.ledgerOpenQty : 0;
          const costOfSold = qty * avgCost;
          const realized = round2(netProceeds - costOfSold);
          sym.realizedPnlInr = round2(sym.realizedPnlInr + realized);
          totalRealizedPnl = round2(totalRealizedPnl + realized);
          sym.ledgerOpenQty = round4(Math.max(0, sym.ledgerOpenQty - qty));
          sym.ledgerOpenCostBasisInr =
            sym.ledgerOpenQty > 0
              ? round2(Math.max(0, sym.ledgerOpenCostBasisInr - costOfSold))
              : 0;
          sym.ledgerAverageCostInr =
            sym.ledgerOpenQty > 0 ? round2(sym.ledgerOpenCostBasisInr / sym.ledgerOpenQty) : null;
        }

        if (netProceeds !== 0) {
          cashFlows.push({
            date: tx.entryDate,
            amountInr: round2(netProceeds),
            label: `Manual sell record: ${sym.instrumentId} (${qty} sh)`,
          });
        }
        break;
      }

      case 'DIVIDEND_RECORD': {
        const dividendGross = safeCashAmount !== null ? safeCashAmount : round2(qty * safePrice);
        const dividendNet = round2(dividendGross - safeCharges);
        sym.dividendCount += 1;
        sym.dividendIncomeInr = round2(sym.dividendIncomeInr + dividendGross);
        totalDividendIncome = round2(totalDividendIncome + dividendGross);
        if (dividendNet !== 0) {
          cashFlows.push({
            date: tx.entryDate,
            amountInr: dividendNet,
            label: `Dividend record: ${sym.instrumentId}`,
          });
        }
        break;
      }

      case 'BONUS_RECORD': {
        sym.corporateActionCount += 1;
        corporateActionCount += 1;
        if (qty > 0) {
          sym.totalBoughtQty = round4(sym.totalBoughtQty + qty);
          sym.ledgerOpenQty = round4(sym.ledgerOpenQty + qty);
          sym.ledgerAverageCostInr =
            sym.ledgerOpenQty > 0 ? round2(sym.ledgerOpenCostBasisInr / sym.ledgerOpenQty) : null;
        }
        break;
      }

      case 'SPLIT_ADJUSTMENT': {
        sym.corporateActionCount += 1;
        corporateActionCount += 1;
        const ratio =
          tx.splitRatio !== null && Number.isFinite(tx.splitRatio) && tx.splitRatio > 0
            ? tx.splitRatio
            : null;
        if (ratio !== null && sym.ledgerOpenQty > 0) {
          sym.ledgerOpenQty = round4(sym.ledgerOpenQty * ratio);
          sym.ledgerAverageCostInr =
            sym.ledgerOpenQty > 0 ? round2(sym.ledgerOpenCostBasisInr / sym.ledgerOpenQty) : null;
        } else if (ratio === null) {
          historyComplete = false;
          warnings.push(
            `Split adjustment for ${sym.instrumentId} on ${tx.entryDate} is missing a valid positive splitRatio.`,
          );
        }
        break;
      }

      case 'OTHER_ADJUSTMENT': {
        sym.adjustmentCount += 1;
        const delta = (safeCashAmount ?? 0) - safeCharges;
        sym.otherAdjustmentsInr = round2(sym.otherAdjustmentsInr + delta);
        totalOtherAdjustments = round2(totalOtherAdjustments + delta);
        break;
      }
    }
  }

  // Reconcile holdings against ledger entries to flag missing ledger coverage honestly
  const holdingsWithoutLedgerBuys: string[] = [];
  for (const h of holdings) {
    const key = `${h.exchange}:${h.symbol.toUpperCase()}`;
    const ledgerSym = bySymbolMap.get(key);
    if (!ledgerSym || ledgerSym.buyCount === 0) {
      holdingsWithoutLedgerBuys.push(key);
    }
  }

  if (holdings.length > 0 && transactions.length === 0) {
    historyComplete = false;
    warnings.push(
      'No manual transaction ledger entries have been recorded yet. Performance metrics use manually entered holding cost basis and purchase dates; realized P&L and dividends remain zero until recorded.',
    );
  } else if (holdingsWithoutLedgerBuys.length > 0) {
    historyComplete = false;
    warnings.push(
      `${holdingsWithoutLedgerBuys.length} holding(s) (${holdingsWithoutLedgerBuys.slice(0, 5).join(', ')}) have no matching buy ledger records. Open position metrics use tracked holding records; ledger history is partial.`,
    );
  }

  const bySymbol: Record<string, LedgerSymbolSummary> = {};
  for (const [key, value] of bySymbolMap.entries()) {
    bySymbol[key] = value;
  }

  return {
    costBasisMethod: 'WEIGHTED_AVERAGE',
    transactionCount: ordered.length,
    totalRealizedPnlInr: round2(totalRealizedPnl),
    totalDividendIncomeInr: round2(totalDividendIncome),
    totalChargesInr: round2(totalCharges),
    totalOtherAdjustmentsInr: round2(totalOtherAdjustments),
    totalBuyCostInr: round2(totalBuyCost),
    totalSellProceedsInr: round2(totalSellProceeds),
    corporateActionCount,
    bySymbol,
    cashFlows,
    historyComplete,
    warnings,
  };
}

/**
 * Builds dated external cash flows for XIRR calculation.
 * Never fabricates missing dates or terminal valuations.
 */
export function buildXirrCashFlows(input: {
  holdings: TrackedHoldingEntity[];
  ledger: LedgerAccountingSummary;
  valuationDate: string; // YYYY-MM-DD
  terminalEstimatedValueInr: number | null;
}): {
  cashFlows: LedgerCashFlowPoint[];
  source: 'LEDGER_EXACT' | 'HOLDING_PURCHASE_DATES_AND_LEDGER' | 'UNAVAILABLE';
  reason: string | null;
} {
  if (input.holdings.length === 0 && input.ledger.cashFlows.length === 0) {
    return {
      cashFlows: [],
      source: 'UNAVAILABLE',
      reason: 'Portfolio has no holdings or transaction cash flows for XIRR computation.',
    };
  }

  if (input.holdings.length > 0 && input.terminalEstimatedValueInr === null) {
    return {
      cashFlows: [],
      source: 'UNAVAILABLE',
      reason:
        'XIRR cannot be computed because one or more active holdings lack verified current market prices.',
    };
  }

  const flows: LedgerCashFlowPoint[] = [];
  let source: 'LEDGER_EXACT' | 'HOLDING_PURCHASE_DATES_AND_LEDGER' = 'LEDGER_EXACT';

  if (input.ledger.historyComplete && input.ledger.cashFlows.length > 0) {
    flows.push(...input.ledger.cashFlows);
  } else {
    source = 'HOLDING_PURCHASE_DATES_AND_LEDGER';
    // Add ledger cash flows for symbols that have recorded buy history
    const ledgerCoveredSymbols = new Set<string>();
    for (const [key, sym] of Object.entries(input.ledger.bySymbol)) {
      if (sym.buyCount > 0) {
        ledgerCoveredSymbols.add(key);
      }
    }
    flows.push(...input.ledger.cashFlows);

    // For holdings without buy ledger entries, use the manually entered holding purchaseDate and invested cost
    for (const h of input.holdings) {
      const key = `${h.exchange}:${h.symbol.toUpperCase()}`;
      if (ledgerCoveredSymbols.has(key)) continue;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(h.purchaseDate)) {
        return {
          cashFlows: [],
          source: 'UNAVAILABLE',
          reason: `Holding ${key} is missing a valid YYYY-MM-DD purchase date required for XIRR.`,
        };
      }
      const invested = round2(h.quantity * Number(h.averagePurchasePriceInr));
      if (invested > 0) {
        flows.push({
          date: h.purchaseDate,
          amountInr: round2(-invested),
          label: `Tracked holding cost basis: ${key}`,
        });
      }
    }
  }

  if (
    input.terminalEstimatedValueInr !== null &&
    Number.isFinite(input.terminalEstimatedValueInr) &&
    input.terminalEstimatedValueInr > 0
  ) {
    flows.push({
      date: input.valuationDate,
      amountInr: round2(input.terminalEstimatedValueInr),
      label: 'Estimated current portfolio market value',
    });
  }

  flows.sort((a, b) => a.date.localeCompare(b.date));
  return { cashFlows: flows, source, reason: null };
}
