/**
 * @fileoverview Chart workspace types, unambiguous timeframe definitions,
 * technical indicator configurations, drawing annotations, and entitlement helper.
 */

import type { UTCTimestamp } from 'lightweight-charts';
import type { ChartIntervalDto, ExchangeCode, SubscriptionPlanDto, SubscriptionTier } from '../../types/foundation';

export type ChartVisualType = 'candlestick' | 'line' | 'area' | 'bar';

export type IndicatorKind = 'SMA' | 'EMA' | 'VWAP' | 'RSI' | 'MACD' | 'BB';

export interface ChartTimeframeDefinition {
  id: ChartIntervalDto;
  shortLabel: string;
  fullLabel: string;
  intraday: boolean;
  serverPaidOnly: boolean;
  defaultLimit: number;
}

export const CHART_TIMEFRAMES: ChartTimeframeDefinition[] = [
  { id: '1m', shortLabel: '1m', fullLabel: '1m — 1 minute', intraday: true, serverPaidOnly: true, defaultLimit: 240 },
  { id: '5m', shortLabel: '5m', fullLabel: '5m — 5 minutes', intraday: true, serverPaidOnly: false, defaultLimit: 240 },
  { id: '15m', shortLabel: '15m', fullLabel: '15m — 15 minutes', intraday: true, serverPaidOnly: false, defaultLimit: 240 },
  { id: '30m', shortLabel: '30m', fullLabel: '30m — 30 minutes', intraday: true, serverPaidOnly: false, defaultLimit: 240 },
  { id: '1h', shortLabel: '1h', fullLabel: '1h — 1 hour', intraday: true, serverPaidOnly: false, defaultLimit: 240 },
  { id: '4h', shortLabel: '4h', fullLabel: '4h — 4 hours', intraday: true, serverPaidOnly: false, defaultLimit: 200 },
  { id: '1D', shortLabel: '1D', fullLabel: '1D — 1 day', intraday: false, serverPaidOnly: false, defaultLimit: 250 },
  { id: '1W', shortLabel: '1W', fullLabel: '1W — 1 week', intraday: false, serverPaidOnly: false, defaultLimit: 180 },
  { id: '1M', shortLabel: '1M', fullLabel: '1M — 1 month', intraday: false, serverPaidOnly: false, defaultLimit: 120 },
];

export interface IndicatorConfig {
  id: string;
  kind: IndicatorKind;
  enabled: boolean;
  color: string;
  period?: number;
  stdDev?: number;
  fastPeriod?: number;
  slowPeriod?: number;
  signalPeriod?: number;
}

export const DEFAULT_INDICATORS: IndicatorConfig[] = [
  { id: 'sma-20', kind: 'SMA', enabled: true, color: '#F59E0B', period: 20 },
  { id: 'ema-20', kind: 'EMA', enabled: false, color: '#38BDF8', period: 20 },
  { id: 'vwap', kind: 'VWAP', enabled: false, color: '#A855F7' },
  { id: 'bb-20', kind: 'BB', enabled: false, color: '#38BDF8', period: 20, stdDev: 2 },
  { id: 'rsi-14', kind: 'RSI', enabled: true, color: '#34D399', period: 14 },
  { id: 'macd-12-26-9', kind: 'MACD', enabled: false, color: '#38BDF8', fastPeriod: 12, slowPeriod: 26, signalPeriod: 9 },
];

export type DrawingToolMode = 'crosshair' | 'trendline' | 'horizontal' | 'support_resistance';

export interface DrawingAnchor {
  time: UTCTimestamp;
  price: number;
}

export interface TrendlineDrawing {
  id: string;
  type: 'trendline';
  start: DrawingAnchor;
  end: DrawingAnchor;
  color: string;
  label: string;
}

export interface HorizontalLineDrawing {
  id: string;
  type: 'horizontal';
  price: number;
  color: string;
  label: string;
}

export interface SupportResistanceDrawing {
  id: string;
  type: 'support_resistance';
  price: number;
  role: 'support' | 'resistance';
  color: string;
  label: string;
}

export type ChartDrawing =
  | TrendlineDrawing
  | HorizontalLineDrawing
  | SupportResistanceDrawing;

export interface CrosshairInspection {
  time: UTCTimestamp;
  timestamp: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
  change: number;
  changePercent: number;
  indicators: Record<string, string>;
}

export interface ChartInstrumentRef {
  exchange: ExchangeCode;
  symbol: string;
  companyName: string | null;
  instrumentType?: 'EQUITY' | 'INDEX' | 'ETF';
  isin?: string | null;
}

export interface ChartEntitlementProfile {
  tier: SubscriptionTier;
  isServerVerifiedPaid: boolean;
  advancedChartsEnabled: boolean;
  advancedIndicatorsEnabled: boolean;
  maxIndicatorsPerChart: number;
  allowedChartTypes: ChartVisualType[];
  allowedIndicatorKinds: IndicatorKind[];
  allowedTimeframes: ChartIntervalDto[];
  customParametersEnabled: boolean;
  fullDrawingToolsEnabled: boolean;
}

const FREE_CHART_TYPES: ChartVisualType[] = ['candlestick', 'line'];
const PAID_CHART_TYPES: ChartVisualType[] = ['candlestick', 'line', 'area', 'bar'];

const FREE_INDICATOR_KINDS: IndicatorKind[] = ['SMA', 'EMA', 'RSI'];
const PAID_INDICATOR_KINDS: IndicatorKind[] = ['SMA', 'EMA', 'VWAP', 'RSI', 'MACD', 'BB'];

const FREE_TIMEFRAMES: ChartIntervalDto[] = ['15m', '30m', '1h', '1D', '1W', '1M'];
const PAID_TIMEFRAMES: ChartIntervalDto[] = ['1m', '5m', '15m', '30m', '1h', '4h', '1D', '1W', '1M'];

/**
 * Resolves UI chart entitlements from backend subscription metadata.
 * IMPORTANT: Never trusts unauthenticated guest preview toggles to mark `isServerVerifiedPaid`.
 * Server endpoints always enforce real JWT subscription claims independently.
 */
export function resolveChartEntitlements(params: {
  authenticatedUserTier: SubscriptionTier | null;
  plan?: SubscriptionPlanDto | null;
  providerSupportedIntervals?: ChartIntervalDto[] | null;
}): ChartEntitlementProfile {
  const effectiveServerTier: SubscriptionTier = params.authenticatedUserTier ?? 'FREE';
  const isPaid = effectiveServerTier === 'PAID';
  const advancedCharts = params.plan
    ? Boolean(params.plan.features.advancedStockCharts)
    : isPaid;
  const advancedIndicators = params.plan
    ? Boolean(params.plan.features.advancedTechnicalIndicators)
    : isPaid;
  const maxIndicators = params.plan
    ? params.plan.limits.maxIndicatorsPerChart
    : isPaid
      ? 12
      : 2;

  const tierTimeframes = advancedCharts ? PAID_TIMEFRAMES : FREE_TIMEFRAMES;
  const providerSet =
    params.providerSupportedIntervals && params.providerSupportedIntervals.length > 0
      ? new Set<ChartIntervalDto>(params.providerSupportedIntervals)
      : null;

  // Never unlock a timeframe that the active provider does not support, even on Paid tier
  const allowedTimeframes = providerSet
    ? tierTimeframes.filter((tf) => providerSet.has(tf))
    : tierTimeframes;

  return {
    tier: effectiveServerTier,
    isServerVerifiedPaid: isPaid,
    advancedChartsEnabled: advancedCharts,
    advancedIndicatorsEnabled: advancedIndicators,
    maxIndicatorsPerChart: maxIndicators,
    allowedChartTypes: advancedCharts ? PAID_CHART_TYPES : FREE_CHART_TYPES,
    allowedIndicatorKinds: advancedIndicators ? PAID_INDICATOR_KINDS : FREE_INDICATOR_KINDS,
    allowedTimeframes,
    customParametersEnabled: advancedIndicators,
    fullDrawingToolsEnabled: advancedCharts,
  };
}

export function formatIndicatorLabel(ind: IndicatorConfig): string {
  switch (ind.kind) {
    case 'SMA':
      return `SMA (${ind.period ?? 20})`;
    case 'EMA':
      return `EMA (${ind.period ?? 20})`;
    case 'VWAP':
      return 'VWAP';
    case 'RSI':
      return `RSI (${ind.period ?? 14})`;
    case 'MACD':
      return `MACD (${ind.fastPeriod ?? 12}, ${ind.slowPeriod ?? 26}, ${ind.signalPeriod ?? 9})`;
    case 'BB':
      return `BB (${ind.period ?? 20}, ${ind.stdDev ?? 2})`;
  }
}
