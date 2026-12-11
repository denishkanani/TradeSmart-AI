/**
 * @fileoverview Deterministic Risk & Data Limitation Context Service.
 * Evaluates measurable volatility, drawdown, liquidity, and data-availability limitations
 * without invoking an LLM for deterministic checks.
 */

import type { FeedFreshness } from '../../providers/market_data/types';
import type { CalculatedTechnicalMetrics } from '../screener/screener.types';

export interface DeterministicRiskContext {
  deterministicRisks: string[];
  missingOrUnavailable: string[];
}

export function buildDeterministicStockRiskContext(input: {
  hasQuote: boolean;
  quoteFreshness: FeedFreshness;
  feedMode: string;
  candleCount: number;
  technical: CalculatedTechnicalMetrics | null;
  maxDrawdownPct: number | null;
  fundamentalProviderConnected: boolean;
  newsProviderConnected: boolean;
}): DeterministicRiskContext {
  const risks: string[] = [];
  const missing: string[] = [];

  if (!input.hasQuote) {
    missing.push('Latest market quote is unavailable from the active market data provider.');
  } else if (input.quoteFreshness === 'STALE') {
    risks.push('Latest verified quote is marked STALE; current exchange prices may differ materially.');
  } else if (input.feedMode === 'DELAYED' || input.feedMode === 'HISTORICAL') {
    risks.push(`Underlying market feed is ${input.feedMode} and does not represent real-time order-book pricing.`);
  }

  if (input.candleCount === 0) {
    missing.push('Historical OHLCV candles are unavailable; technical indicators and trend calculations could not be computed.');
  } else if (input.candleCount < 50) {
    missing.push(`Only ${input.candleCount} daily candles are available; medium/long-term indicators (SMA 50, SMA 200) require longer history.`);
  } else if (input.candleCount < 200) {
    missing.push(`Only ${input.candleCount} daily candles are available; SMA 200 requires at least 200 sessions.`);
  }

  if (input.technical?.annualizedVolatilityPct !== null && input.technical?.annualizedVolatilityPct !== undefined) {
    if (input.technical.annualizedVolatilityPct >= 35) {
      risks.push(
        `Elevated historical volatility observed (${input.technical.annualizedVolatilityPct}% annualized); wide price swings increase capital risk.`,
      );
    }
  }

  if (input.maxDrawdownPct !== null && input.maxDrawdownPct <= -15) {
    risks.push(
      `Significant historical peak-to-trough drawdown observed (${input.maxDrawdownPct}%) over the analyzed candle window.`,
    );
  }

  if (input.technical?.rsi14 !== null && input.technical?.rsi14 !== undefined) {
    if (input.technical.rsi14 >= 70) {
      risks.push(`RSI(14) at ${input.technical.rsi14} indicates stretched upward momentum relative to recent sessions.`);
    } else if (input.technical.rsi14 <= 30) {
      risks.push(`RSI(14) at ${input.technical.rsi14} indicates heavy recent downward pressure.`);
    }
  }

  if (!input.fundamentalProviderConnected) {
    missing.push('Fundamental data unavailable — no verified fundamental data provider is connected (P/E, P/B, EPS, ROE, debt, and dividend yield are omitted).');
    risks.push('Valuation and balance-sheet risk cannot be evaluated without a connected verified fundamental data feed.');
  }

  if (!input.newsProviderConnected) {
    missing.push('Verified news and corporate announcement feed is not connected.');
    risks.push('Recent earnings, regulatory filings, or corporate actions may not be reflected in price-only analysis.');
  }

  risks.push('Historical price patterns and technical indicators do not predict or guarantee future market performance.');

  return {
    deterministicRisks: risks,
    missingOrUnavailable: missing,
  };
}
