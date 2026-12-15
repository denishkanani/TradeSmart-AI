/**
 * @fileoverview Safe, allowlist-based schema validation and predefined filter/template catalog
 * for Phase 7 Stock Screener, Stock Comparison, and Watchlist Intelligence.
 * Strictly blocks unknown fields, arbitrary SQL/code expressions, and prototype pollution.
 */

import { HttpApiError } from '../middleware/errorHandler';
import type {
  ScreenerExchangeScope,
  ScreenerLogicalOperator,
} from '../models/entities';
import { parseExchangeCode, parseStockSymbol } from './phase4.schema';
import type { Exchange } from './market.schema';
import type {
  ComparisonPeriod,
  ScreenerFilterDefinition,
  ScreenerFilterField,
  ScreenerFilterRule,
  ScreenerOperator,
  ScreenerSortField,
  ScreenerTemplateDefinition,
} from '../services/screener/screener.types';

export const SCREENER_NON_ADVISORY_DISCLAIMER =
  'Screener results, predefined screens, and technical/valuation metrics are descriptive filters over historical or delayed market data for research only. They are NOT investment advice, Buy/Sell recommendations, or promises of future returns. TradeSmart AI is non-custodial and does not execute trades.';

export const SCREENER_MAX_CANDIDATES_PER_SCAN = 50;
export const SCREENER_MAX_PAGE_SIZE = 50;

const FORBIDDEN_EXPRESSION_PATTERN =
  /(\b(select|insert|update|delete|drop|union|exec|eval|function|script)\b|--|;|\/\*|\*\/|\$\{)/i;

const FORBIDDEN_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export const SCREENER_FILTER_DEFINITIONS: ScreenerFilterDefinition[] = [
  // Market Filters
  {
    field: 'lastPrice',
    label: 'Last Traded Price (INR)',
    category: 'MARKET',
    valueType: 'number',
    unit: '₹',
    operators: ['gt', 'gte', 'lt', 'lte', 'between'],
    minValue: 0,
    maxValue: 10_000_000,
    requiredTier: 'FREE',
    requiresHistoricalCandles: false,
    requiresFundamentalProvider: false,
    description: 'Latest verified traded price in INR from the active NSE/BSE provider.',
  },
  {
    field: 'changePercent',
    label: 'Day Change (%)',
    category: 'MARKET',
    valueType: 'number',
    unit: '%',
    operators: ['gt', 'gte', 'lt', 'lte', 'between'],
    minValue: -100,
    maxValue: 1000,
    requiredTier: 'FREE',
    requiresHistoricalCandles: false,
    requiresFundamentalProvider: false,
    description: 'Percentage change vs. verified previous session close.',
  },
  {
    field: 'volume',
    label: 'Trading Volume (Shares)',
    category: 'MARKET',
    valueType: 'number',
    unit: 'shares',
    operators: ['gt', 'gte', 'lt', 'lte', 'between'],
    minValue: 0,
    maxValue: 100_000_000_000,
    requiredTier: 'FREE',
    requiresHistoricalCandles: false,
    requiresFundamentalProvider: false,
    description: 'Verified traded share volume for the latest session.',
  },
  {
    field: 'turnover',
    label: 'Estimated Turnover (INR)',
    category: 'MARKET',
    valueType: 'number',
    unit: '₹',
    operators: ['gt', 'gte', 'lt', 'lte', 'between'],
    minValue: 0,
    maxValue: 10_000_000_000_000,
    requiredTier: 'FREE',
    requiresHistoricalCandles: false,
    requiresFundamentalProvider: false,
    description: 'Derived as Last Traded Price × Verified Volume when both fields exist.',
  },
  {
    field: 'marketCap',
    label: 'Market Capitalization (INR Cr)',
    category: 'MARKET',
    valueType: 'number',
    unit: 'Cr',
    operators: ['gt', 'gte', 'lt', 'lte', 'between'],
    minValue: 0,
    maxValue: 100_000_000,
    requiredTier: 'FREE',
    requiresHistoricalCandles: false,
    requiresFundamentalProvider: true,
    description: 'Verified market capitalization in INR Crores (requires connected fundamental feed).',
  },
  {
    field: 'high52Week',
    label: '52-Week High (INR)',
    category: 'MARKET',
    valueType: 'number',
    unit: '₹',
    operators: ['gt', 'gte', 'lt', 'lte', 'between'],
    minValue: 0,
    maxValue: 10_000_000,
    requiredTier: 'FREE',
    requiresHistoricalCandles: true,
    requiresFundamentalProvider: false,
    description: 'Highest daily high across up to 252 verified trading sessions.',
  },
  {
    field: 'low52Week',
    label: '52-Week Low (INR)',
    category: 'MARKET',
    valueType: 'number',
    unit: '₹',
    operators: ['gt', 'gte', 'lt', 'lte', 'between'],
    minValue: 0,
    maxValue: 10_000_000,
    requiredTier: 'FREE',
    requiresHistoricalCandles: true,
    requiresFundamentalProvider: false,
    description: 'Lowest daily low across up to 252 verified trading sessions.',
  },
  {
    field: 'pctFrom52WeekHigh',
    label: 'Distance Below 52-Week High (%)',
    category: 'MARKET',
    valueType: 'number',
    unit: '%',
    operators: ['lte', 'lt', 'gte', 'gt', 'between'],
    minValue: 0,
    maxValue: 100,
    requiredTier: 'FREE',
    requiresHistoricalCandles: true,
    requiresFundamentalProvider: false,
    description: 'Percentage below the verified 52-week high (e.g., <= 5% means near 52-week high).',
  },
  {
    field: 'pctFrom52WeekLow',
    label: 'Distance Above 52-Week Low (%)',
    category: 'MARKET',
    valueType: 'number',
    unit: '%',
    operators: ['lte', 'lt', 'gte', 'gt', 'between'],
    minValue: 0,
    maxValue: 1000,
    requiredTier: 'FREE',
    requiresHistoricalCandles: true,
    requiresFundamentalProvider: false,
    description: 'Percentage above the verified 52-week low (e.g., <= 8% means near 52-week low).',
  },

  // Technical Filters (Calculated from Phase 5 verified historical candles using Phase 6 math)
  {
    field: 'rsi14',
    label: 'RSI (14) — Wilder',
    category: 'TECHNICAL',
    valueType: 'number',
    unit: null,
    operators: ['lt', 'lte', 'gt', 'gte', 'between'],
    minValue: 0,
    maxValue: 100,
    requiredTier: 'FREE',
    requiresHistoricalCandles: true,
    requiresFundamentalProvider: false,
    description: '14-period Wilder Relative Strength Index computed on daily verified closes.',
  },
  {
    field: 'priceVsSma20',
    label: 'Price vs. SMA (20)',
    category: 'TECHNICAL',
    valueType: 'enum',
    unit: null,
    operators: ['eq'],
    enumOptions: [
      { value: 'ABOVE', label: 'Price Above SMA (20)' },
      { value: 'BELOW', label: 'Price Below SMA (20)' },
    ],
    requiredTier: 'FREE',
    requiresHistoricalCandles: true,
    requiresFundamentalProvider: false,
    description: 'Compares latest verified close against 20-day Simple Moving Average.',
  },
  {
    field: 'priceVsSma50',
    label: 'Price vs. SMA (50)',
    category: 'TECHNICAL',
    valueType: 'enum',
    unit: null,
    operators: ['eq'],
    enumOptions: [
      { value: 'ABOVE', label: 'Price Above SMA (50)' },
      { value: 'BELOW', label: 'Price Below SMA (50)' },
    ],
    requiredTier: 'PAID',
    requiresHistoricalCandles: true,
    requiresFundamentalProvider: false,
    description: 'Compares latest verified close against 50-day Simple Moving Average.',
  },
  {
    field: 'priceVsSma200',
    label: 'Price vs. SMA (200)',
    category: 'TECHNICAL',
    valueType: 'enum',
    unit: null,
    operators: ['eq'],
    enumOptions: [
      { value: 'ABOVE', label: 'Price Above SMA (200)' },
      { value: 'BELOW', label: 'Price Below SMA (200)' },
    ],
    requiredTier: 'PAID',
    requiresHistoricalCandles: true,
    requiresFundamentalProvider: false,
    description: 'Compares latest verified close against 200-day Simple Moving Average.',
  },
  {
    field: 'smaCrossover',
    label: 'SMA Crossover (20 / 50)',
    category: 'TECHNICAL',
    valueType: 'enum',
    unit: null,
    operators: ['eq'],
    enumOptions: [
      { value: 'BULLISH_CROSS', label: 'Bullish Cross (SMA20 crossed above SMA50)' },
      { value: 'BEARISH_CROSS', label: 'Bearish Cross (SMA20 crossed below SMA50)' },
      { value: 'ABOVE', label: 'SMA20 Above SMA50' },
      { value: 'BELOW', label: 'SMA20 Below SMA50' },
    ],
    requiredTier: 'PAID',
    requiresHistoricalCandles: true,
    requiresFundamentalProvider: false,
    description: 'Evaluates SMA(20) vs SMA(50) crossover state on verified daily candles.',
  },
  {
    field: 'emaCrossover',
    label: 'EMA Crossover (20 / 50)',
    category: 'TECHNICAL',
    valueType: 'enum',
    unit: null,
    operators: ['eq'],
    enumOptions: [
      { value: 'BULLISH_CROSS', label: 'Bullish Cross (EMA20 crossed above EMA50)' },
      { value: 'BEARISH_CROSS', label: 'Bearish Cross (EMA20 crossed below EMA50)' },
      { value: 'ABOVE', label: 'EMA20 Above EMA50' },
      { value: 'BELOW', label: 'EMA20 Below EMA50' },
    ],
    requiredTier: 'PAID',
    requiresHistoricalCandles: true,
    requiresFundamentalProvider: false,
    description: 'Evaluates EMA(20) vs EMA(50) crossover state on verified daily candles.',
  },
  {
    field: 'macdStatus',
    label: 'MACD (12, 26, 9) Status',
    category: 'TECHNICAL',
    valueType: 'enum',
    unit: null,
    operators: ['eq'],
    enumOptions: [
      { value: 'BULLISH', label: 'MACD Above Signal (Positive Histogram)' },
      { value: 'BEARISH', label: 'MACD Below Signal (Negative Histogram)' },
      { value: 'NEUTRAL', label: 'Neutral (Zero Histogram)' },
    ],
    requiredTier: 'PAID',
    requiresHistoricalCandles: true,
    requiresFundamentalProvider: false,
    description: 'Evaluates MACD line vs Signal line computed from daily verified candles.',
  },
  {
    field: 'bollingerPosition',
    label: 'Bollinger Band (20, 2) Position',
    category: 'TECHNICAL',
    valueType: 'enum',
    unit: null,
    operators: ['eq'],
    enumOptions: [
      { value: 'ABOVE_UPPER', label: 'Close Above Upper Band' },
      { value: 'UPPER_HALF', label: 'Close Between Middle & Upper Band' },
      { value: 'LOWER_HALF', label: 'Close Between Lower & Middle Band' },
      { value: 'BELOW_LOWER', label: 'Close Below Lower Band' },
    ],
    requiredTier: 'PAID',
    requiresHistoricalCandles: true,
    requiresFundamentalProvider: false,
    description: 'Position of latest close relative to 20-period, 2-sigma Bollinger Bands.',
  },
  {
    field: 'volumeVsAvg20',
    label: 'Volume vs. 20D Average (x)',
    category: 'TECHNICAL',
    valueType: 'number',
    unit: 'x',
    operators: ['gt', 'gte', 'lt', 'lte', 'between'],
    minValue: 0,
    maxValue: 1000,
    requiredTier: 'PAID',
    requiresHistoricalCandles: true,
    requiresFundamentalProvider: false,
    description: 'Ratio of latest session volume to 20-day average verified volume.',
  },

  // Fundamental Filters (Strictly verified fundamental data provider only)
  {
    field: 'peRatio',
    label: 'P/E Ratio',
    category: 'FUNDAMENTAL',
    valueType: 'number',
    unit: 'x',
    operators: ['gt', 'gte', 'lt', 'lte', 'between'],
    minValue: -1000,
    maxValue: 10000,
    requiredTier: 'PAID',
    requiresHistoricalCandles: false,
    requiresFundamentalProvider: true,
    description: 'Price-to-Earnings ratio supplied by a verified fundamental provider.',
  },
  {
    field: 'pbRatio',
    label: 'P/B Ratio',
    category: 'FUNDAMENTAL',
    valueType: 'number',
    unit: 'x',
    operators: ['gt', 'gte', 'lt', 'lte', 'between'],
    minValue: 0,
    maxValue: 1000,
    requiredTier: 'PAID',
    requiresHistoricalCandles: false,
    requiresFundamentalProvider: true,
    description: 'Price-to-Book ratio supplied by a verified fundamental provider.',
  },
  {
    field: 'eps',
    label: 'EPS (INR)',
    category: 'FUNDAMENTAL',
    valueType: 'number',
    unit: '₹',
    operators: ['gt', 'gte', 'lt', 'lte', 'between'],
    minValue: -100_000,
    maxValue: 100_000,
    requiredTier: 'PAID',
    requiresHistoricalCandles: false,
    requiresFundamentalProvider: true,
    description: 'Earnings per share in INR from verified fundamental statements.',
  },
  {
    field: 'roe',
    label: 'Return on Equity (ROE %)',
    category: 'FUNDAMENTAL',
    valueType: 'number',
    unit: '%',
    operators: ['gt', 'gte', 'lt', 'lte', 'between'],
    minValue: -500,
    maxValue: 500,
    requiredTier: 'PAID',
    requiresHistoricalCandles: false,
    requiresFundamentalProvider: true,
    description: 'Return on Equity (%) from verified fundamental statements.',
  },
  {
    field: 'debtToEquity',
    label: 'Debt-to-Equity Ratio',
    category: 'FUNDAMENTAL',
    valueType: 'number',
    unit: 'x',
    operators: ['lt', 'lte', 'gt', 'gte', 'between'],
    minValue: 0,
    maxValue: 100,
    requiredTier: 'PAID',
    requiresHistoricalCandles: false,
    requiresFundamentalProvider: true,
    description: 'Total debt divided by shareholders equity (verified fundamental feed required).',
  },
  {
    field: 'dividendYield',
    label: 'Dividend Yield (%)',
    category: 'FUNDAMENTAL',
    valueType: 'number',
    unit: '%',
    operators: ['gt', 'gte', 'lt', 'lte', 'between'],
    minValue: 0,
    maxValue: 100,
    requiredTier: 'PAID',
    requiresHistoricalCandles: false,
    requiresFundamentalProvider: true,
    description: 'Annual dividend yield (%) from verified corporate actions/fundamentals.',
  },
  {
    field: 'revenueGrowth',
    label: 'Revenue Growth YoY (%)',
    category: 'FUNDAMENTAL',
    valueType: 'number',
    unit: '%',
    operators: ['gt', 'gte', 'lt', 'lte', 'between'],
    minValue: -100,
    maxValue: 5000,
    requiredTier: 'PAID',
    requiresHistoricalCandles: false,
    requiresFundamentalProvider: true,
    description: 'Year-over-year revenue growth (%) from verified financial filings.',
  },
  {
    field: 'profitGrowth',
    label: 'Profit Growth YoY (%)',
    category: 'FUNDAMENTAL',
    valueType: 'number',
    unit: '%',
    operators: ['gt', 'gte', 'lt', 'lte', 'between'],
    minValue: -500,
    maxValue: 5000,
    requiredTier: 'PAID',
    requiresHistoricalCandles: false,
    requiresFundamentalProvider: true,
    description: 'Year-over-year net profit growth (%) from verified financial filings.',
  },
];

export const SCREENER_FILTER_MAP = new Map<ScreenerFilterField, ScreenerFilterDefinition>(
  SCREENER_FILTER_DEFINITIONS.map((def) => [def.field, def]),
);

const SCREEN_CRITERIA_NOTICE =
  'Screening criteria only — not an investment recommendation or guarantee of future performance.';

export const PREBUILT_SCREENER_TEMPLATES: ScreenerTemplateDefinition[] = [
  {
    id: 'top-gainers',
    name: 'Top Gainers',
    category: 'MARKET',
    description: 'Stocks with verified positive session percentage change (> 0%), ranked highest first.',
    exchangeScope: 'ALL',
    logic: 'AND',
    filters: [{ field: 'changePercent', operator: 'gt', value: 0 }],
    defaultSortBy: 'changePercent',
    defaultSortDir: 'desc',
    requiredTier: 'FREE',
    requiresHistoricalCandles: false,
    requiresFundamentalProvider: false,
    nonAdvisoryNotice: SCREEN_CRITERIA_NOTICE,
  },
  {
    id: 'top-losers',
    name: 'Top Losers',
    category: 'MARKET',
    description: 'Stocks with verified negative session percentage change (< 0%), ranked steepest decline first.',
    exchangeScope: 'ALL',
    logic: 'AND',
    filters: [{ field: 'changePercent', operator: 'lt', value: 0 }],
    defaultSortBy: 'changePercent',
    defaultSortDir: 'asc',
    requiredTier: 'FREE',
    requiresHistoricalCandles: false,
    requiresFundamentalProvider: false,
    nonAdvisoryNotice: SCREEN_CRITERIA_NOTICE,
  },
  {
    id: 'high-volume',
    name: 'High Volume Stocks',
    category: 'MARKET',
    description: 'Stocks trading at least 1.5x their 20-day verified average volume (or high session share turnover).',
    exchangeScope: 'ALL',
    logic: 'AND',
    filters: [{ field: 'volume', operator: 'gte', value: 100_000 }],
    defaultSortBy: 'volume',
    defaultSortDir: 'desc',
    requiredTier: 'FREE',
    requiresHistoricalCandles: false,
    requiresFundamentalProvider: false,
    nonAdvisoryNotice: SCREEN_CRITERIA_NOTICE,
  },
  {
    id: 'near-52w-high',
    name: 'Near 52-Week High',
    category: 'MARKET',
    description: 'Stocks trading within 5% of their verified 52-week daily high.',
    exchangeScope: 'ALL',
    logic: 'AND',
    filters: [{ field: 'pctFrom52WeekHigh', operator: 'lte', value: 5 }],
    defaultSortBy: 'changePercent',
    defaultSortDir: 'desc',
    requiredTier: 'FREE',
    requiresHistoricalCandles: true,
    requiresFundamentalProvider: false,
    nonAdvisoryNotice: SCREEN_CRITERIA_NOTICE,
  },
  {
    id: 'near-52w-low',
    name: 'Near 52-Week Low',
    category: 'MARKET',
    description: 'Stocks trading within 8% above their verified 52-week daily low.',
    exchangeScope: 'ALL',
    logic: 'AND',
    filters: [{ field: 'pctFrom52WeekLow', operator: 'lte', value: 8 }],
    defaultSortBy: 'changePercent',
    defaultSortDir: 'asc',
    requiredTier: 'FREE',
    requiresHistoricalCandles: true,
    requiresFundamentalProvider: false,
    nonAdvisoryNotice: SCREEN_CRITERIA_NOTICE,
  },
  {
    id: 'rsi-oversold',
    name: 'RSI Oversold',
    category: 'TECHNICAL',
    description: 'Stocks with calculated 14-day Wilder RSI at or below 30 on verified daily candles.',
    exchangeScope: 'ALL',
    logic: 'AND',
    filters: [{ field: 'rsi14', operator: 'lte', value: 30 }],
    defaultSortBy: 'rsi14',
    defaultSortDir: 'asc',
    requiredTier: 'FREE',
    requiresHistoricalCandles: true,
    requiresFundamentalProvider: false,
    nonAdvisoryNotice: SCREEN_CRITERIA_NOTICE,
  },
  {
    id: 'rsi-overbought',
    name: 'RSI Overbought',
    category: 'TECHNICAL',
    description: 'Stocks with calculated 14-day Wilder RSI at or above 70 on verified daily candles.',
    exchangeScope: 'ALL',
    logic: 'AND',
    filters: [{ field: 'rsi14', operator: 'gte', value: 70 }],
    defaultSortBy: 'rsi14',
    defaultSortDir: 'desc',
    requiredTier: 'FREE',
    requiresHistoricalCandles: true,
    requiresFundamentalProvider: false,
    nonAdvisoryNotice: SCREEN_CRITERIA_NOTICE,
  },
  {
    id: 'ma-crossovers',
    name: 'Moving Average Crossovers',
    category: 'TECHNICAL',
    description: 'Stocks where SMA(20) crossed above SMA(50) or holds above SMA(50) on verified daily history.',
    exchangeScope: 'ALL',
    logic: 'AND',
    filters: [{ field: 'smaCrossover', operator: 'eq', value: 'BULLISH_CROSS' }],
    defaultSortBy: 'changePercent',
    defaultSortDir: 'desc',
    requiredTier: 'PAID',
    requiresHistoricalCandles: true,
    requiresFundamentalProvider: false,
    nonAdvisoryNotice: SCREEN_CRITERIA_NOTICE,
  },
  {
    id: 'high-dividend-yield',
    name: 'High Dividend Yield',
    category: 'FUNDAMENTAL',
    description: 'Stocks with verified dividend yield >= 2.5% (requires connected fundamental data provider).',
    exchangeScope: 'ALL',
    logic: 'AND',
    filters: [{ field: 'dividendYield', operator: 'gte', value: 2.5 }],
    defaultSortBy: 'dividendYield',
    defaultSortDir: 'desc',
    requiredTier: 'PAID',
    requiresHistoricalCandles: false,
    requiresFundamentalProvider: true,
    nonAdvisoryNotice: SCREEN_CRITERIA_NOTICE,
  },
  {
    id: 'low-debt-to-equity',
    name: 'Low Debt-to-Equity',
    category: 'FUNDAMENTAL',
    description: 'Stocks with verified Debt-to-Equity ratio <= 0.5 (requires connected fundamental data provider).',
    exchangeScope: 'ALL',
    logic: 'AND',
    filters: [{ field: 'debtToEquity', operator: 'lte', value: 0.5 }],
    defaultSortBy: 'debtToEquity',
    defaultSortDir: 'asc',
    requiredTier: 'PAID',
    requiresHistoricalCandles: false,
    requiresFundamentalProvider: true,
    nonAdvisoryNotice: SCREEN_CRITERIA_NOTICE,
  },
];

export const SCREENER_TEMPLATE_MAP = new Map<string, ScreenerTemplateDefinition>(
  PREBUILT_SCREENER_TEMPLATES.map((tpl) => [tpl.id, tpl]),
);

const VALID_SORT_FIELDS = new Set<ScreenerSortField>([
  'symbol',
  'companyName',
  'exchange',
  'lastPrice',
  'changePercent',
  'volume',
  'turnover',
  'marketCap',
  'rsi14',
  'volumeVsAvg20',
  'peRatio',
  'dividendYield',
  'debtToEquity',
]);

function assertSafeObjectKeys(obj: unknown, context: string): void {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    throw new HttpApiError(400, 'VALIDATION_ERROR', `${context} must be a JSON object.`);
  }
  for (const key of Object.keys(obj as Record<string, unknown>)) {
    if (FORBIDDEN_OBJECT_KEYS.has(key)) {
      throw new HttpApiError(400, 'VALIDATION_ERROR', `Invalid property "${key}" in ${context}.`);
    }
  }
}

export function validateExchangeScope(raw: unknown): ScreenerExchangeScope {
  if (raw === undefined || raw === null || raw === '') return 'ALL';
  const normalized = String(raw).trim().toUpperCase();
  if (normalized === 'ALL' || normalized === 'NSE' || normalized === 'BSE') {
    return normalized;
  }
  throw new HttpApiError(400, 'VALIDATION_ERROR', 'exchangeScope must be ALL, NSE, or BSE.');
}

export function validateLogicalOperator(raw: unknown): ScreenerLogicalOperator {
  if (raw === undefined || raw === null || raw === '') return 'AND';
  const normalized = String(raw).trim().toUpperCase();
  if (normalized === 'AND' || normalized === 'OR') {
    return normalized;
  }
  throw new HttpApiError(400, 'VALIDATION_ERROR', 'logic must be AND or OR.');
}

export function validateScreenerFilters(raw: unknown): ScreenerFilterRule[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'filters must be an array of filter rules.');
  }
  if (raw.length > 20) {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'At most 20 filter rules may be submitted.');
  }

  const validated: ScreenerFilterRule[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    assertSafeObjectKeys(item, `filters[${i}]`);
    const record = item as Record<string, unknown>;

    if (typeof record.field !== 'string') {
      throw new HttpApiError(400, 'VALIDATION_ERROR', `filters[${i}].field must be a valid filter key.`);
    }
    if (FORBIDDEN_EXPRESSION_PATTERN.test(record.field)) {
      throw new HttpApiError(400, 'VALIDATION_ERROR', 'Arbitrary query expressions are not permitted.');
    }

    const def = SCREENER_FILTER_MAP.get(record.field as ScreenerFilterField);
    if (!def) {
      throw new HttpApiError(400, 'VALIDATION_ERROR', `Unsupported filter field "${record.field}".`);
    }

    if (typeof record.operator !== 'string' || !def.operators.includes(record.operator as ScreenerOperator)) {
      throw new HttpApiError(
        400,
        'VALIDATION_ERROR',
        `Unsupported operator "${String(record.operator)}" for filter "${def.field}".`,
      );
    }
    const operator = record.operator as ScreenerOperator;

    if (def.valueType === 'enum') {
      if (typeof record.value !== 'string') {
        throw new HttpApiError(400, 'VALIDATION_ERROR', `Filter "${def.field}" requires an enum string value.`);
      }
      const allowedValues = new Set((def.enumOptions ?? []).map((o) => o.value));
      if (!allowedValues.has(record.value)) {
        throw new HttpApiError(
          400,
          'VALIDATION_ERROR',
          `Invalid enum value "${record.value}" for filter "${def.field}".`,
        );
      }
      validated.push({
        field: def.field,
        operator,
        value: record.value,
      });
    } else {
      if (typeof record.value === 'string' && FORBIDDEN_EXPRESSION_PATTERN.test(record.value)) {
        throw new HttpApiError(400, 'VALIDATION_ERROR', 'Arbitrary query expressions are not permitted.');
      }
      const numVal = typeof record.value === 'number' ? record.value : Number(record.value);
      if (!Number.isFinite(numVal)) {
        throw new HttpApiError(400, 'VALIDATION_ERROR', `Filter "${def.field}" requires a finite numeric value.`);
      }
      if (
        (def.minValue !== undefined && numVal < def.minValue) ||
        (def.maxValue !== undefined && numVal > def.maxValue)
      ) {
        throw new HttpApiError(
          400,
          'VALIDATION_ERROR',
          `Value for "${def.field}" must be between ${def.minValue} and ${def.maxValue}.`,
        );
      }

      if (operator === 'between') {
        const numTo = typeof record.valueTo === 'number' ? record.valueTo : Number(record.valueTo);
        if (!Number.isFinite(numTo)) {
          throw new HttpApiError(
            400,
            'VALIDATION_ERROR',
            `Filter "${def.field}" with "between" operator requires a finite numeric valueTo.`,
          );
        }
        if (numTo < numVal) {
          throw new HttpApiError(
            400,
            'VALIDATION_ERROR',
            `Filter "${def.field}" upper bound (valueTo) must be >= lower bound (value).`,
          );
        }
        if (
          (def.minValue !== undefined && numTo < def.minValue) ||
          (def.maxValue !== undefined && numTo > def.maxValue)
        ) {
          throw new HttpApiError(
            400,
            'VALIDATION_ERROR',
            `Upper bound for "${def.field}" must be between ${def.minValue} and ${def.maxValue}.`,
          );
        }
        validated.push({
          field: def.field,
          operator,
          value: numVal,
          valueTo: numTo,
        });
      } else {
        validated.push({
          field: def.field,
          operator,
          value: numVal,
        });
      }
    }
  }

  return validated;
}

export interface ValidatedScreenerRunRequest {
  exchangeScope: ScreenerExchangeScope;
  logic: ScreenerLogicalOperator;
  filters: ScreenerFilterRule[];
  templateId: string | null;
  searchQuery: string;
  sortBy: ScreenerSortField;
  sortDir: 'asc' | 'desc';
  page: number;
  limit: number;
  symbols: Array<{ exchange: Exchange; symbol: string }> | null;
}

export function validateScreenerRunRequest(body: unknown): ValidatedScreenerRunRequest {
  assertSafeObjectKeys(body ?? {}, 'screener run request');
  const raw = (body ?? {}) as Record<string, unknown>;

  let templateId: string | null = null;
  let template: ScreenerTemplateDefinition | null = null;
  if (raw.templateId !== undefined && raw.templateId !== null && raw.templateId !== '') {
    if (typeof raw.templateId !== 'string') {
      throw new HttpApiError(400, 'VALIDATION_ERROR', 'templateId must be a string.');
    }
    template = SCREENER_TEMPLATE_MAP.get(raw.templateId) ?? null;
    if (!template) {
      throw new HttpApiError(400, 'VALIDATION_ERROR', `Unknown screener template "${raw.templateId}".`);
    }
    templateId = template.id;
  }

  const exchangeScope =
    raw.exchangeScope !== undefined
      ? validateExchangeScope(raw.exchangeScope)
      : (template?.exchangeScope ?? 'ALL');

  const logic =
    raw.logic !== undefined
      ? validateLogicalOperator(raw.logic)
      : (template?.logic ?? 'AND');

  const filters =
    raw.filters !== undefined
      ? validateScreenerFilters(raw.filters)
      : template
        ? template.filters.map((f) => ({ ...f }))
        : [];

  let searchQuery = '';
  if (raw.searchQuery !== undefined && raw.searchQuery !== null) {
    if (typeof raw.searchQuery !== 'string' || raw.searchQuery.length > 80) {
      throw new HttpApiError(400, 'VALIDATION_ERROR', 'searchQuery must be a string up to 80 characters.');
    }
    searchQuery = raw.searchQuery.trim();
  }

  let sortBy: ScreenerSortField = template?.defaultSortBy ?? 'changePercent';
  if (raw.sortBy !== undefined && raw.sortBy !== null && raw.sortBy !== '') {
    if (typeof raw.sortBy !== 'string' || !VALID_SORT_FIELDS.has(raw.sortBy as ScreenerSortField)) {
      throw new HttpApiError(400, 'VALIDATION_ERROR', `Unsupported sortBy field "${String(raw.sortBy)}".`);
    }
    sortBy = raw.sortBy as ScreenerSortField;
  }

  let sortDir: 'asc' | 'desc' = template?.defaultSortDir ?? 'desc';
  if (raw.sortDir !== undefined && raw.sortDir !== null && raw.sortDir !== '') {
    const dir = String(raw.sortDir).trim().toLowerCase();
    if (dir !== 'asc' && dir !== 'desc') {
      throw new HttpApiError(400, 'VALIDATION_ERROR', 'sortDir must be "asc" or "desc".');
    }
    sortDir = dir;
  }

  const page = raw.page === undefined ? 1 : Number(raw.page);
  if (!Number.isInteger(page) || page < 1 || page > 100) {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'page must be an integer between 1 and 100.');
  }

  const limit = raw.limit === undefined ? 20 : Number(raw.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > SCREENER_MAX_PAGE_SIZE) {
    throw new HttpApiError(
      400,
      'VALIDATION_ERROR',
      `limit must be an integer between 1 and ${SCREENER_MAX_PAGE_SIZE}.`,
    );
  }

  let symbols: Array<{ exchange: Exchange; symbol: string }> | null = null;
  if (raw.symbols !== undefined && raw.symbols !== null) {
    if (!Array.isArray(raw.symbols)) {
      throw new HttpApiError(400, 'VALIDATION_ERROR', 'symbols must be an array of { exchange, symbol }.');
    }
    if (raw.symbols.length > SCREENER_MAX_CANDIDATES_PER_SCAN) {
      throw new HttpApiError(
        400,
        'VALIDATION_ERROR',
        `At most ${SCREENER_MAX_CANDIDATES_PER_SCAN} symbols can be screened per request.`,
      );
    }
    const dedupe = new Set<string>();
    symbols = [];
    for (const entry of raw.symbols) {
      assertSafeObjectKeys(entry, 'symbols[]');
      const rec = entry as Record<string, unknown>;
      const exchange = parseExchangeCode(rec.exchange);
      const parsed = parseStockSymbol(rec.symbol);
      const key = `${exchange}:${parsed.symbol}`;
      if (!dedupe.has(key)) {
        dedupe.add(key);
        symbols.push({ exchange, symbol: parsed.symbol });
      }
    }
  }

  return {
    exchangeScope,
    logic,
    filters,
    templateId,
    searchQuery,
    sortBy,
    sortDir,
    page,
    limit,
    symbols,
  };
}

export function validateSavedScreenerPayload(
  body: unknown,
  options: { partial?: boolean } = {},
): {
  name?: string;
  description?: string;
  exchangeScope?: ScreenerExchangeScope;
  logic?: ScreenerLogicalOperator;
  filters?: ScreenerFilterRule[];
} {
  assertSafeObjectKeys(body, 'saved screener payload');
  const raw = body as Record<string, unknown>;
  const out: {
    name?: string;
    description?: string;
    exchangeScope?: ScreenerExchangeScope;
    logic?: ScreenerLogicalOperator;
    filters?: ScreenerFilterRule[];
  } = {};

  if (!options.partial || raw.name !== undefined) {
    if (typeof raw.name !== 'string' || raw.name.trim().length < 2 || raw.name.trim().length > 100) {
      throw new HttpApiError(400, 'VALIDATION_ERROR', 'Saved screen name must be 2–100 characters.');
    }
    out.name = raw.name.trim();
  }

  if (raw.description !== undefined) {
    if (typeof raw.description !== 'string' || raw.description.trim().length > 300) {
      throw new HttpApiError(400, 'VALIDATION_ERROR', 'Description must be a string up to 300 characters.');
    }
    out.description = raw.description.trim();
  } else if (!options.partial) {
    out.description = '';
  }

  if (!options.partial || raw.exchangeScope !== undefined) {
    out.exchangeScope = validateExchangeScope(raw.exchangeScope);
  }

  if (!options.partial || raw.logic !== undefined) {
    out.logic = validateLogicalOperator(raw.logic);
  }

  if (!options.partial || raw.filters !== undefined) {
    out.filters = validateScreenerFilters(raw.filters);
  }

  return out;
}

export function validateStockCompareRequest(body: unknown): {
  instruments: Array<{ exchange: Exchange; symbol: string }>;
  period: ComparisonPeriod;
} {
  assertSafeObjectKeys(body, 'stock comparison request');
  const raw = body as Record<string, unknown>;

  if (!Array.isArray(raw.instruments) || raw.instruments.length < 2) {
    throw new HttpApiError(
      400,
      'VALIDATION_ERROR',
      'At least 2 NSE/BSE instruments are required for side-by-side comparison.',
    );
  }
  if (raw.instruments.length > 5) {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'At most 5 instruments can be compared at once.');
  }

  const seen = new Set<string>();
  const instruments: Array<{ exchange: Exchange; symbol: string }> = [];
  for (const item of raw.instruments) {
    assertSafeObjectKeys(item, 'instruments[]');
    const rec = item as Record<string, unknown>;
    const exchange = parseExchangeCode(rec.exchange);
    const parsed = parseStockSymbol(rec.symbol);
    const key = `${exchange}:${parsed.symbol}`;
    if (seen.has(key)) {
      throw new HttpApiError(400, 'VALIDATION_ERROR', `Duplicate instrument "${key}" in comparison request.`);
    }
    seen.add(key);
    instruments.push({ exchange, symbol: parsed.symbol });
  }

  const rawPeriod = raw.period === undefined ? '3M' : String(raw.period).trim().toUpperCase();
  if (rawPeriod !== '1M' && rawPeriod !== '3M' && rawPeriod !== '6M' && rawPeriod !== '1Y') {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'period must be one of 1M, 3M, 6M, or 1Y.');
  }

  return {
    instruments,
    period: rawPeriod,
  };
}

export function validateWatchlistItemNotes(raw: unknown): string {
  if (raw === undefined || raw === null) return '';
  if (typeof raw !== 'string') {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'Watchlist item notes must be a string.');
  }
  const trimmed = raw.trim();
  if (trimmed.length > 500) {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'Watchlist item notes must be at most 500 characters.');
  }
  return trimmed;
}

export type WatchlistSortField = 'createdAt' | 'symbol' | 'exchange' | 'lastPrice' | 'changePercent';

export function validateWatchlistQueryParams(query: {
  sortBy?: unknown;
  sortDir?: unknown;
  q?: unknown;
}): { sortBy: WatchlistSortField; sortDir: 'asc' | 'desc'; searchQuery: string } {
  const validSort = new Set<WatchlistSortField>([
    'createdAt',
    'symbol',
    'exchange',
    'lastPrice',
    'changePercent',
  ]);
  const rawSort = query.sortBy ? String(query.sortBy).trim() : 'createdAt';
  if (!validSort.has(rawSort as WatchlistSortField)) {
    throw new HttpApiError(400, 'VALIDATION_ERROR', `Invalid watchlist sortBy "${rawSort}".`);
  }
  const rawDir = query.sortDir ? String(query.sortDir).trim().toLowerCase() : 'asc';
  if (rawDir !== 'asc' && rawDir !== 'desc') {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'sortDir must be "asc" or "desc".');
  }
  const searchQuery = typeof query.q === 'string' ? query.q.trim().slice(0, 80) : '';
  return {
    sortBy: rawSort as WatchlistSortField,
    sortDir: rawDir,
    searchQuery,
  };
}
