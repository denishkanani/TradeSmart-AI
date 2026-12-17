import type { NormalizedMarketQuoteDto } from '../types/foundation';

export interface AngelOneLiveQuoteTick {
  exchange: 'NSE' | 'BSE';
  symbol: string;
  lastPrice: number;
  exchangeTimestamp: string;
  receivedAt: string;
}

function normalizeCashSymbol(value: string): string {
  return value.trim().toUpperCase().replace(/-EQ$/, '');
}

/**
 * Apply a validated Angel One WebSocket tick to a matching REST quote snapshot.
 * If REST has not returned yet, build a tick-only quote: previous-close/change
 * fields stay null rather than being fabricated.
 */
export function applyAngelOneLiveQuoteTick(
  previousQuote: NormalizedMarketQuoteDto | null,
  tick: AngelOneLiveQuoteTick,
): NormalizedMarketQuoteDto | null {
  if (
    (previousQuote && (
      previousQuote.exchange !== tick.exchange ||
      normalizeCashSymbol(previousQuote.symbol) !== normalizeCashSymbol(tick.symbol)
    )) ||
    !Number.isFinite(tick.lastPrice) ||
    tick.lastPrice <= 0 ||
    !Number.isFinite(Date.parse(tick.exchangeTimestamp)) ||
    !Number.isFinite(Date.parse(tick.receivedAt))
  ) {
    return previousQuote;
  }

  const previousClose = previousQuote?.previousClose ?? null;
  const change =
    typeof previousClose === 'number' && Number.isFinite(previousClose)
      ? tick.lastPrice - previousClose
      : null;
  const changePercent =
    typeof previousClose === 'number' && Number.isFinite(previousClose) && previousClose > 0
      ? ((tick.lastPrice - previousClose) / previousClose) * 100
      : null;

  return {
    ...(previousQuote ?? {}),
    exchange: tick.exchange,
    symbol: normalizeCashSymbol(tick.symbol),
    companyName: previousQuote?.companyName ?? null,
    instrumentType: previousQuote?.instrumentType ?? 'EQUITY',
    currency: 'INR',
    lastPrice: tick.lastPrice,
    previousClose,
    change,
    changePercent,
    open: previousQuote?.open ?? null,
    high: previousQuote?.high ?? null,
    low: previousQuote?.low ?? null,
    volume: previousQuote?.volume ?? null,
    freshness: 'FRESH',
    isCached: false,
    cachedAt: null,
    provenance: {
      ...(previousQuote?.provenance ?? {
        delayMinutes: null,
      }),
      sourceId: 'ANGEL_ONE',
      sourceName: 'Angel One SmartAPI WebSocket',
      feedMode: 'LIVE',
      isLive: true,
      isDelayed: false,
      delayMinutes: null,
      marketTimestamp: tick.exchangeTimestamp,
      exchangeTimestamp: tick.exchangeTimestamp,
      sourceTimestamp: tick.exchangeTimestamp,
      fetchedAt: tick.receivedAt,
      receivedAt: tick.receivedAt,
      timezone: 'Asia/Kolkata',
      disclaimer:
        'Live market-data tick supplied by Angel One SmartAPI; informational only and not an execution quote.',
    },
  };
}
