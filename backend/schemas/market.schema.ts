/**
 * @fileoverview Market query schemas and strict NSE/BSE exchange validations.
 */

import { HttpApiError } from '../middleware/errorHandler';
import { sanitizeSymbolInput } from './common.schema';

export type Exchange = 'NSE' | 'BSE';
export type ChartInterval = '1m' | '5m' | '15m' | '30m' | '1h' | '4h' | '1D' | '1W' | '1M';

export interface QuoteQuerySchema {
  exchange: Exchange;
  symbol: string;
}

export interface BatchQuotesQuerySchema {
  requests: QuoteQuerySchema[];
}

export interface InstrumentSearchQuerySchema {
  query: string;
  exchange: Exchange | 'ALL';
  page: number;
  limit: number;
}

export interface HistoricalCandleQuerySchema extends QuoteQuerySchema {
  interval: ChartInterval;
  limit: number;
  from?: string;
  to?: string;
}

const VALID_EXCHANGES = new Set<Exchange>(['NSE', 'BSE']);
const VALID_INTERVALS = new Set<ChartInterval>(['1m', '5m', '15m', '30m', '1h', '4h', '1D', '1W', '1M']);

export function validateQuoteQuery(input: { exchange?: unknown; symbol?: unknown }): QuoteQuerySchema {
  const exchangeRaw = typeof input.exchange === 'string' ? input.exchange.trim().toUpperCase() : '';
  if (!VALID_EXCHANGES.has(exchangeRaw as Exchange)) {
    throw new HttpApiError(400, 'INVALID_EXCHANGE', 'Exchange must be either NSE or BSE.');
  }
  if (typeof input.symbol !== 'string' || !input.symbol.trim()) {
    throw new HttpApiError(400, 'INVALID_SYMBOL', 'Symbol is required.');
  }
  try {
    return {
      exchange: exchangeRaw as Exchange,
      symbol: sanitizeSymbolInput(input.symbol),
    };
  } catch (err) {
    throw new HttpApiError(
      400,
      'INVALID_SYMBOL',
      err instanceof Error ? err.message : 'Invalid Indian equity/index symbol format.',
    );
  }
}

export function validateBatchSymbolsQuery(rawSymbols: unknown): BatchQuotesQuerySchema {
  if (typeof rawSymbols !== 'string' || !rawSymbols.trim()) {
    throw new HttpApiError(
      400,
      'INVALID_BATCH_QUERY',
      'Provide comma-separated exchange-qualified symbols via ?symbols=NSE:TCS,BSE:500325.',
    );
  }
  const parts = rawSymbols
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0 || parts.length > 25) {
    throw new HttpApiError(
      400,
      'INVALID_BATCH_QUERY',
      'Batch quotes endpoint accepts between 1 and 25 symbols per request.',
    );
  }

  const requests: QuoteQuerySchema[] = parts.map((part) => {
    const colonIdx = part.indexOf(':');
    if (colonIdx <= 0) {
      throw new HttpApiError(
        400,
        'INVALID_SYMBOL_QUALIFIER',
        `Symbol "${part}" must be exchange-qualified as NSE:SYMBOL or BSE:SYMBOL.`,
      );
    }
    const exchange = part.slice(0, colonIdx);
    const symbol = part.slice(colonIdx + 1);
    return validateQuoteQuery({ exchange, symbol });
  });

  return { requests };
}

export function validateInstrumentSearchQuery(input: {
  q?: unknown;
  query?: unknown;
  exchange?: unknown;
  page?: unknown;
  limit?: unknown;
}): InstrumentSearchQuerySchema {
  const rawQuery = typeof input.q === 'string' ? input.q : typeof input.query === 'string' ? input.query : '';
  const query = rawQuery.trim();
  if (query.length > 60) {
    throw new HttpApiError(400, 'INVALID_SEARCH_QUERY', 'Search query cannot exceed 60 characters.');
  }
  if (query && !/^[A-Za-z0-9 ._&-]+$/.test(query)) {
    throw new HttpApiError(
      400,
      'INVALID_SEARCH_QUERY',
      'Search query contains unsupported characters.',
    );
  }

  const exchRaw = typeof input.exchange === 'string' ? input.exchange.trim().toUpperCase() : 'ALL';
  if (exchRaw !== 'ALL' && exchRaw !== 'NSE' && exchRaw !== 'BSE') {
    throw new HttpApiError(400, 'INVALID_EXCHANGE', 'Exchange filter must be ALL, NSE, or BSE.');
  }

  const pageNum = input.page === undefined ? 1 : Number(input.page);
  if (!Number.isInteger(pageNum) || pageNum < 1 || pageNum > 1000) {
    throw new HttpApiError(400, 'INVALID_PAGINATION', 'page must be an integer between 1 and 1000.');
  }

  const limitNum = input.limit === undefined ? 20 : Number(input.limit);
  if (!Number.isInteger(limitNum) || limitNum < 1 || limitNum > 100) {
    throw new HttpApiError(400, 'INVALID_PAGINATION', 'limit must be an integer between 1 and 100.');
  }

  return {
    query,
    exchange: exchRaw as Exchange | 'ALL',
    page: pageNum,
    limit: limitNum,
  };
}

function parseOptionalIsoDate(raw: unknown, fieldName: string): string | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw !== 'string') {
    throw new HttpApiError(400, 'INVALID_DATE_RANGE', `${fieldName} must be an ISO date string (YYYY-MM-DD).`);
  }
  const trimmed = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}(T.*)?$/.test(trimmed) || Number.isNaN(Date.parse(trimmed))) {
    throw new HttpApiError(400, 'INVALID_DATE_RANGE', `${fieldName} is not a valid date.`);
  }
  return trimmed;
}

export function validateHistoricalQuery(input: {
  exchange?: unknown;
  symbol?: unknown;
  interval?: unknown;
  limit?: unknown;
  from?: unknown;
  to?: unknown;
}): HistoricalCandleQuerySchema {
  const base = validateQuoteQuery(input);
  const intervalRaw = typeof input.interval === 'string' ? input.interval.trim() : '1D';
  if (!VALID_INTERVALS.has(intervalRaw as ChartInterval)) {
    throw new HttpApiError(400, 'INVALID_INTERVAL', 'Unsupported chart interval.');
  }
  const limitNum = typeof input.limit === 'number' ? input.limit : Number(input.limit ?? 100);
  if (!Number.isInteger(limitNum) || limitNum < 1 || limitNum > 1000) {
    throw new HttpApiError(400, 'INVALID_LIMIT', 'Candle limit must be an integer between 1 and 1000.');
  }
  const from = parseOptionalIsoDate(input.from, 'from');
  const to = parseOptionalIsoDate(input.to, 'to');
  if (from && to && Date.parse(from) > Date.parse(to)) {
    throw new HttpApiError(400, 'INVALID_DATE_RANGE', 'from date cannot be later than to date.');
  }

  return {
    ...base,
    interval: intervalRaw as ChartInterval,
    limit: limitNum,
    from,
    to,
  };
}
