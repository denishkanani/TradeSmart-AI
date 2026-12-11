/**
 * @fileoverview Strict server-side input validation schemas for Phase 10
 * Manual Portfolio Intelligence, Non-Executable Transaction Ledger, Benchmark Comparison,
 * and Informational Portfolio Alerts.
 */

import { HttpApiError } from '../middleware/errorHandler';
import type {
  PortfolioAlertType,
  PortfolioTransactionType,
} from '../models/entities';
import { sanitizeSymbolInput } from './common.schema';
import type { Exchange } from './market.schema';

function parseExchange(value: unknown): Exchange {
  const normalized = typeof value === 'string' ? value.trim().toUpperCase() : '';
  if (normalized !== 'NSE' && normalized !== 'BSE') {
    throw new HttpApiError(400, 'INVALID_EXCHANGE', 'Exchange must be either NSE or BSE.');
  }
  return normalized;
}

function parseSymbol(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new HttpApiError(400, 'INVALID_SYMBOL', 'Symbol is required.');
  }
  try {
    return sanitizeSymbolInput(value);
  } catch (err) {
    throw new HttpApiError(
      400,
      'INVALID_SYMBOL',
      err instanceof Error ? err.message : 'Invalid Indian equity symbol format.',
    );
  }
}
import type {
  PortfolioAlertRuleInput,
  PortfolioAnalyticsPeriod,
  PortfolioBenchmarkCode,
  PortfolioTransactionInput,
  PortfolioTransactionPatch,
} from '../services/portfolio/portfolio.intelligence.types';

const PROHIBITED_NON_CUSTODIAL_KEYS = new Set([
  'walletId',
  'walletBalance',
  'depositAmount',
  'withdrawAmount',
  'brokerOrderId',
  'brokerAccountId',
  'executeTrade',
  'placeOrder',
  'autoRebalance',
  'orderType',
  'custodyAccount',
]);

const PROTOTYPE_POLLUTION_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function assertSafePortfolioPayload(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'Request body must be a JSON object.');
  }
  const obj = body as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (PROTOTYPE_POLLUTION_KEYS.has(key)) {
      throw new HttpApiError(400, 'VALIDATION_ERROR', 'Invalid payload property key.');
    }
    if (PROHIBITED_NON_CUSTODIAL_KEYS.has(key)) {
      throw new HttpApiError(
        400,
        'NON_CUSTODIAL_POLICY_VIOLATION',
        `Field "${key}" is prohibited. TradeSmart AI is a non-custodial manual portfolio tracker and does not support wallets, deposits, withdrawals, or trade execution.`,
      );
    }
  }
  return obj;
}

export function parsePortfolioDescription(raw: unknown): string {
  if (raw === undefined || raw === null) return '';
  if (typeof raw !== 'string') {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'Portfolio description must be a string.');
  }
  const trimmed = raw.trim();
  if (trimmed.length > 400) {
    throw new HttpApiError(
      400,
      'VALIDATION_ERROR',
      'Portfolio description must not exceed 400 characters.',
    );
  }
  return trimmed;
}

export function parseHoldingTags(raw: unknown): string[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'Holding tags must be an array of strings.');
  }
  if (raw.length > 10) {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'A holding can have at most 10 tags.');
  }
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') {
      throw new HttpApiError(400, 'VALIDATION_ERROR', 'Each holding tag must be a string.');
    }
    const clean = item.trim();
    if (!clean) continue;
    if (clean.length > 32) {
      throw new HttpApiError(
        400,
        'VALIDATION_ERROR',
        'Each holding tag must be 32 characters or fewer.',
      );
    }
    const lower = clean.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      tags.push(clean);
    }
  }
  return tags;
}

const VALID_TX_TYPES: ReadonlySet<PortfolioTransactionType> = new Set([
  'MANUAL_BUY_RECORD',
  'MANUAL_SELL_RECORD',
  'DIVIDEND_RECORD',
  'BONUS_RECORD',
  'SPLIT_ADJUSTMENT',
  'OTHER_ADJUSTMENT',
]);

function parseIsoDateNotFuture(raw: unknown, fieldName: string): string {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) {
    throw new HttpApiError(
      400,
      'VALIDATION_ERROR',
      `${fieldName} must be a valid YYYY-MM-DD calendar date.`,
    );
  }
  const clean = raw.trim();
  const [y, m, d] = clean.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    throw new HttpApiError(400, 'VALIDATION_ERROR', `${fieldName} is not a real calendar date.`);
  }
  // Allow up to +1 day from UTC now to account for Asia/Kolkata (+05:30)
  const maxAllowedMs = Date.now() + 36 * 60 * 60_000;
  if (dt.getTime() > maxAllowedMs) {
    throw new HttpApiError(
      400,
      'VALIDATION_ERROR',
      `${fieldName} cannot be set to a future date for historical recordkeeping.`,
    );
  }
  return clean;
}

function parseNonNegNumber(raw: unknown, fieldName: string, defaultVal?: number): number {
  if (raw === undefined || raw === null || raw === '') {
    if (defaultVal !== undefined) return defaultVal;
    throw new HttpApiError(400, 'VALIDATION_ERROR', `${fieldName} is required.`);
  }
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 1e12) {
    throw new HttpApiError(
      400,
      'VALIDATION_ERROR',
      `${fieldName} must be a finite non-negative number.`,
    );
  }
  return n;
}

export function parseCreatePortfolioTransactionBody(body: unknown): PortfolioTransactionInput {
  const obj = assertSafePortfolioPayload(body);

  const rawType = typeof obj.entryType === 'string' ? obj.entryType.trim().toUpperCase() : '';
  if (!VALID_TX_TYPES.has(rawType as PortfolioTransactionType)) {
    throw new HttpApiError(
      400,
      'VALIDATION_ERROR',
      'entryType must be one of MANUAL_BUY_RECORD, MANUAL_SELL_RECORD, DIVIDEND_RECORD, BONUS_RECORD, SPLIT_ADJUSTMENT, or OTHER_ADJUSTMENT.',
    );
  }
  const entryType = rawType as PortfolioTransactionType;
  const entryDate = parseIsoDateNotFuture(obj.entryDate, 'entryDate');
  const exchange = parseExchange(obj.exchange);
  const symbol = parseSymbol(obj.symbol);

  const quantity = parseNonNegNumber(obj.quantity, 'quantity', 0);
  const recordedPriceInr = parseNonNegNumber(obj.recordedPriceInr, 'recordedPriceInr', 0);
  const chargesInr = parseNonNegNumber(obj.chargesInr, 'chargesInr', 0);

  let cashAmountInr: number | null = null;
  if (obj.cashAmountInr !== undefined && obj.cashAmountInr !== null && obj.cashAmountInr !== '') {
    cashAmountInr = parseNonNegNumber(obj.cashAmountInr, 'cashAmountInr');
  }

  let splitRatio: number | null = null;
  if (obj.splitRatio !== undefined && obj.splitRatio !== null && obj.splitRatio !== '') {
    const r = typeof obj.splitRatio === 'number' ? obj.splitRatio : Number(obj.splitRatio);
    if (!Number.isFinite(r) || r <= 0 || r > 1000) {
      throw new HttpApiError(
        400,
        'VALIDATION_ERROR',
        'splitRatio must be a positive number up to 1000 (e.g. 2 for a 2-for-1 stock split).',
      );
    }
    splitRatio = r;
  }

  // Entry-type specific completeness validation
  if (entryType === 'MANUAL_BUY_RECORD' || entryType === 'MANUAL_SELL_RECORD') {
    if (quantity <= 0 || recordedPriceInr <= 0) {
      throw new HttpApiError(
        400,
        'VALIDATION_ERROR',
        `${entryType} requires both quantity > 0 and recordedPriceInr > 0.`,
      );
    }
  } else if (entryType === 'BONUS_RECORD') {
    if (quantity <= 0) {
      throw new HttpApiError(400, 'VALIDATION_ERROR', 'BONUS_RECORD requires quantity > 0.');
    }
  } else if (entryType === 'SPLIT_ADJUSTMENT') {
    if (splitRatio === null || splitRatio <= 0) {
      throw new HttpApiError(
        400,
        'VALIDATION_ERROR',
        'SPLIT_ADJUSTMENT requires a positive splitRatio.',
      );
    }
  } else if (entryType === 'DIVIDEND_RECORD') {
    const implied = cashAmountInr ?? quantity * recordedPriceInr;
    if (implied <= 0) {
      throw new HttpApiError(
        400,
        'VALIDATION_ERROR',
        'DIVIDEND_RECORD requires cashAmountInr > 0 (or quantity * recordedPriceInr > 0).',
      );
    }
  }

  const notes =
    typeof obj.notes === 'string'
      ? obj.notes.trim()
      : obj.notes === undefined || obj.notes === null
        ? ''
        : (() => {
            throw new HttpApiError(400, 'VALIDATION_ERROR', 'notes must be a string.');
          })();
  if (notes.length > 500) {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'notes must not exceed 500 characters.');
  }

  let referenceKey: string | null = null;
  if (obj.referenceKey !== undefined && obj.referenceKey !== null && obj.referenceKey !== '') {
    if (typeof obj.referenceKey !== 'string') {
      throw new HttpApiError(400, 'VALIDATION_ERROR', 'referenceKey must be a string.');
    }
    const cleanRef = obj.referenceKey.trim();
    if (!/^[A-Za-z0-9._:-]{1,120}$/.test(cleanRef)) {
      throw new HttpApiError(
        400,
        'VALIDATION_ERROR',
        'referenceKey must be 1–120 characters containing only letters, digits, ., _, :, or -.',
      );
    }
    referenceKey = cleanRef;
  }

  return {
    entryType,
    entryDate,
    exchange,
    symbol,
    quantity,
    recordedPriceInr,
    chargesInr,
    cashAmountInr,
    splitRatio,
    notes,
    referenceKey,
  };
}

export function parseUpdatePortfolioTransactionBody(body: unknown): PortfolioTransactionPatch {
  const obj = assertSafePortfolioPayload(body);
  const patch: PortfolioTransactionPatch = {};

  if (obj.entryType !== undefined) {
    const rawType = typeof obj.entryType === 'string' ? obj.entryType.trim().toUpperCase() : '';
    if (!VALID_TX_TYPES.has(rawType as PortfolioTransactionType)) {
      throw new HttpApiError(400, 'VALIDATION_ERROR', 'Invalid transaction entryType.');
    }
    patch.entryType = rawType as PortfolioTransactionType;
  }
  if (obj.entryDate !== undefined) {
    patch.entryDate = parseIsoDateNotFuture(obj.entryDate, 'entryDate');
  }
  if (obj.quantity !== undefined) {
    patch.quantity = parseNonNegNumber(obj.quantity, 'quantity');
  }
  if (obj.recordedPriceInr !== undefined) {
    patch.recordedPriceInr = parseNonNegNumber(obj.recordedPriceInr, 'recordedPriceInr');
  }
  if (obj.chargesInr !== undefined) {
    patch.chargesInr = parseNonNegNumber(obj.chargesInr, 'chargesInr');
  }
  if (obj.cashAmountInr !== undefined) {
    patch.cashAmountInr =
      obj.cashAmountInr === null || obj.cashAmountInr === ''
        ? null
        : parseNonNegNumber(obj.cashAmountInr, 'cashAmountInr');
  }
  if (obj.splitRatio !== undefined) {
    if (obj.splitRatio === null || obj.splitRatio === '') {
      patch.splitRatio = null;
    } else {
      const r = Number(obj.splitRatio);
      if (!Number.isFinite(r) || r <= 0 || r > 1000) {
        throw new HttpApiError(400, 'VALIDATION_ERROR', 'splitRatio must be positive up to 1000.');
      }
      patch.splitRatio = r;
    }
  }
  if (obj.notes !== undefined) {
    if (typeof obj.notes !== 'string' || obj.notes.trim().length > 500) {
      throw new HttpApiError(
        400,
        'VALIDATION_ERROR',
        'notes must be a string up to 500 characters.',
      );
    }
    patch.notes = obj.notes.trim();
  }

  if (Object.keys(patch).length === 0) {
    throw new HttpApiError(
      400,
      'VALIDATION_ERROR',
      'Provide at least one transaction field to update.',
    );
  }
  return patch;
}

const VALID_ALERT_TYPES: ReadonlySet<PortfolioAlertType> = new Set([
  'HOLDING_PCT_MOVE',
  'HOLDING_PRICE_ABOVE',
  'HOLDING_PRICE_BELOW',
  'PORTFOLIO_VALUE_CHANGE_PCT',
  'CONCENTRATION_THRESHOLD',
  'DATA_STALE_OR_UNAVAILABLE',
]);

const HOLDING_SCOPED_ALERTS: ReadonlySet<PortfolioAlertType> = new Set([
  'HOLDING_PCT_MOVE',
  'HOLDING_PRICE_ABOVE',
  'HOLDING_PRICE_BELOW',
]);

export function parseCreatePortfolioAlertRuleBody(body: unknown): PortfolioAlertRuleInput {
  const obj = assertSafePortfolioPayload(body);

  const rawType = typeof obj.alertType === 'string' ? obj.alertType.trim().toUpperCase() : '';
  if (!VALID_ALERT_TYPES.has(rawType as PortfolioAlertType)) {
    throw new HttpApiError(
      400,
      'VALIDATION_ERROR',
      'alertType must be one of HOLDING_PCT_MOVE, HOLDING_PRICE_ABOVE, HOLDING_PRICE_BELOW, PORTFOLIO_VALUE_CHANGE_PCT, CONCENTRATION_THRESHOLD, or DATA_STALE_OR_UNAVAILABLE.',
    );
  }
  const alertType = rawType as PortfolioAlertType;

  let exchange: 'NSE' | 'BSE' | null = null;
  let symbol: string | null = null;
  if (HOLDING_SCOPED_ALERTS.has(alertType)) {
    exchange = parseExchange(obj.exchange);
    symbol = parseSymbol(obj.symbol);
  } else if (obj.exchange || obj.symbol) {
    exchange = obj.exchange ? parseExchange(obj.exchange) : null;
    symbol = obj.symbol ? parseSymbol(obj.symbol) : null;
  }

  const thresholdValue = Number(obj.thresholdValue);
  if (!Number.isFinite(thresholdValue) || thresholdValue <= 0) {
    throw new HttpApiError(
      400,
      'VALIDATION_ERROR',
      'thresholdValue must be a finite positive number.',
    );
  }
  if (alertType === 'CONCENTRATION_THRESHOLD' && (thresholdValue < 1 || thresholdValue > 100)) {
    throw new HttpApiError(
      400,
      'VALIDATION_ERROR',
      'CONCENTRATION_THRESHOLD must be between 1 and 100 (%).',
    );
  }
  if (
    (alertType === 'HOLDING_PCT_MOVE' || alertType === 'PORTFOLIO_VALUE_CHANGE_PCT') &&
    (thresholdValue < 0.1 || thresholdValue > 500)
  ) {
    throw new HttpApiError(
      400,
      'VALIDATION_ERROR',
      'Percentage move alert threshold must be between 0.1 and 500 (%).',
    );
  }

  const cooldownMinutes =
    obj.cooldownMinutes === undefined
      ? 60
      : Math.floor(Number(obj.cooldownMinutes));
  if (!Number.isFinite(cooldownMinutes) || cooldownMinutes < 1 || cooldownMinutes > 10080) {
    throw new HttpApiError(
      400,
      'VALIDATION_ERROR',
      'cooldownMinutes must be an integer between 1 and 10080 (7 days).',
    );
  }

  const isActive = obj.isActive === undefined ? true : Boolean(obj.isActive);
  const notes =
    typeof obj.notes === 'string'
      ? obj.notes.trim()
      : obj.notes === undefined || obj.notes === null
        ? ''
        : (() => {
            throw new HttpApiError(400, 'VALIDATION_ERROR', 'notes must be a string.');
          })();
  if (notes.length > 300) {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'notes must not exceed 300 characters.');
  }

  return {
    alertType,
    exchange,
    symbol,
    thresholdValue,
    cooldownMinutes,
    isActive,
    notes,
  };
}

export function parseUpdatePortfolioAlertRuleBody(body: unknown): {
  thresholdValue?: number;
  cooldownMinutes?: number;
  isActive?: boolean;
  notes?: string;
} {
  const obj = assertSafePortfolioPayload(body);
  const patch: {
    thresholdValue?: number;
    cooldownMinutes?: number;
    isActive?: boolean;
    notes?: string;
  } = {};

  if (obj.thresholdValue !== undefined) {
    const t = Number(obj.thresholdValue);
    if (!Number.isFinite(t) || t <= 0 || t > 1e9) {
      throw new HttpApiError(400, 'VALIDATION_ERROR', 'thresholdValue must be a positive number.');
    }
    patch.thresholdValue = t;
  }
  if (obj.cooldownMinutes !== undefined) {
    const c = Math.floor(Number(obj.cooldownMinutes));
    if (!Number.isFinite(c) || c < 1 || c > 10080) {
      throw new HttpApiError(
        400,
        'VALIDATION_ERROR',
        'cooldownMinutes must be between 1 and 10080.',
      );
    }
    patch.cooldownMinutes = c;
  }
  if (obj.isActive !== undefined) {
    if (typeof obj.isActive !== 'boolean') {
      throw new HttpApiError(400, 'VALIDATION_ERROR', 'isActive must be a boolean.');
    }
    patch.isActive = obj.isActive;
  }
  if (obj.notes !== undefined) {
    if (typeof obj.notes !== 'string' || obj.notes.trim().length > 300) {
      throw new HttpApiError(
        400,
        'VALIDATION_ERROR',
        'notes must be a string up to 300 characters.',
      );
    }
    patch.notes = obj.notes.trim();
  }

  if (Object.keys(patch).length === 0) {
    throw new HttpApiError(
      400,
      'VALIDATION_ERROR',
      'Provide at least one alert rule field to update.',
    );
  }
  return patch;
}

export function parsePortfolioAnalyticsPeriod(raw: unknown): PortfolioAnalyticsPeriod {
  if (raw === undefined || raw === null || raw === '') return '3M';
  const upper = String(raw).trim().toUpperCase();
  if (upper === '1M' || upper === '3M' || upper === '6M' || upper === '1Y' || upper === 'ALL') {
    return upper;
  }
  throw new HttpApiError(
    400,
    'VALIDATION_ERROR',
    'period must be one of 1M, 3M, 6M, 1Y, or ALL.',
  );
}

export function parsePortfolioBenchmarkCode(raw: unknown): PortfolioBenchmarkCode {
  if (raw === undefined || raw === null || raw === '') return 'NIFTY50';
  const upper = String(raw).trim().toUpperCase().replace(/\s+/g, '');
  if (upper === 'NIFTY50' || upper === 'NIFTY') return 'NIFTY50';
  if (upper === 'SENSEX' || upper === 'BSESENSEX') return 'SENSEX';
  if (upper === 'BANKNIFTY' || upper === 'NIFTYBANK') return 'BANKNIFTY';
  throw new HttpApiError(
    400,
    'VALIDATION_ERROR',
    'benchmark must be one of NIFTY50, SENSEX, or BANKNIFTY.',
  );
}

export function parsePortfolioAiExplanationBody(body: unknown): {
  period: PortfolioAnalyticsPeriod;
  benchmarkCode?: PortfolioBenchmarkCode;
  focusPrompt?: string;
} {
  if (body === undefined || body === null) {
    return { period: '3M' };
  }
  const obj = assertSafePortfolioPayload(body);
  const period = parsePortfolioAnalyticsPeriod(obj.period);
  const benchmarkCode =
    obj.benchmarkCode !== undefined && obj.benchmarkCode !== null && obj.benchmarkCode !== ''
      ? parsePortfolioBenchmarkCode(obj.benchmarkCode)
      : undefined;

  let focusPrompt: string | undefined;
  if (obj.focusPrompt !== undefined && obj.focusPrompt !== null && obj.focusPrompt !== '') {
    if (typeof obj.focusPrompt !== 'string') {
      throw new HttpApiError(400, 'VALIDATION_ERROR', 'focusPrompt must be a string.');
    }
    const clean = obj.focusPrompt.trim();
    if (clean.length > 400) {
      throw new HttpApiError(
        400,
        'VALIDATION_ERROR',
        'focusPrompt must not exceed 400 characters.',
      );
    }
    focusPrompt = clean;
  }

  return { period, benchmarkCode, focusPrompt };
}
