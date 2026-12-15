/**
 * @fileoverview Computes all active workspace technical indicators from sanitized candles
 * and produces both series data for TradingChartCanvas and human-readable summaries for the UI.
 */

import type { UTCTimestamp } from 'lightweight-charts';
import { formatChartPrice, type SanitizedCandle } from '../../utils/chartDataTransform';
import {
  calculateBollingerBands,
  calculateEMA,
  calculateMACD,
  calculateRSI,
  calculateSMA,
  calculateVWAP,
  type BollingerBandsResult,
  type IndicatorComputationStatus,
  type MacdResult,
  type SingleSeriesIndicatorResult,
} from '../../utils/technicalIndicators';
import { formatIndicatorLabel, type IndicatorConfig, type IndicatorKind } from './chartTypes';

export interface ComputedSingleOverlay {
  config: IndicatorConfig;
  label: string;
  result: SingleSeriesIndicatorResult;
  byTime: Map<number, number>;
}

export interface ComputedBollingerOverlay {
  config: IndicatorConfig;
  label: string;
  result: BollingerBandsResult;
  byTime: Map<number, { upper: number; middle: number; lower: number }>;
}

export interface ComputedRsiPane {
  config: IndicatorConfig;
  label: string;
  result: SingleSeriesIndicatorResult;
  byTime: Map<number, number>;
}

export interface ComputedMacdPane {
  config: IndicatorConfig;
  label: string;
  result: MacdResult;
  byTime: Map<number, { macd: number; signal: number; histogram: number }>;
}

export interface IndicatorSummaryItem {
  id: string;
  kind: IndicatorKind;
  label: string;
  color: string;
  status: IndicatorComputationStatus;
  latestText: string;
  note: string | null;
}

export interface WorkspaceIndicatorsBundle {
  lineOverlays: ComputedSingleOverlay[];
  bollingerOverlays: ComputedBollingerOverlay[];
  rsiPanes: ComputedRsiPane[];
  macdPanes: ComputedMacdPane[];
  summaries: IndicatorSummaryItem[];
  getValuesAtTime: (time: UTCTimestamp) => Record<string, string>;
}

export function computeWorkspaceIndicators(
  candles: SanitizedCandle[],
  configs: IndicatorConfig[],
  isIntraday: boolean,
): WorkspaceIndicatorsBundle {
  const lineOverlays: ComputedSingleOverlay[] = [];
  const bollingerOverlays: ComputedBollingerOverlay[] = [];
  const rsiPanes: ComputedRsiPane[] = [];
  const macdPanes: ComputedMacdPane[] = [];
  const summaries: IndicatorSummaryItem[] = [];

  for (const config of configs) {
    if (!config.enabled) continue;
    const label = formatIndicatorLabel(config);

    if (config.kind === 'SMA' || config.kind === 'EMA' || config.kind === 'VWAP') {
      const result =
        config.kind === 'SMA'
          ? calculateSMA(candles, config.period ?? 20)
          : config.kind === 'EMA'
            ? calculateEMA(candles, config.period ?? 20)
            : calculateVWAP(candles, { resetByIstSession: isIntraday });

      const byTime = new Map<number, number>();
      for (const pt of result.points) {
        byTime.set(Number(pt.time), pt.value);
      }

      lineOverlays.push({ config, label, result, byTime });
      summaries.push({
        id: config.id,
        kind: config.kind,
        label,
        color: config.color,
        status: result.status,
        latestText: result.latest !== null ? formatChartPrice(result.latest) : 'Unavailable',
        note: result.reason ?? null,
      });
    } else if (config.kind === 'BB') {
      const result = calculateBollingerBands(candles, config.period ?? 20, config.stdDev ?? 2);
      const byTime = new Map<number, { upper: number; middle: number; lower: number }>();
      for (const pt of result.points) {
        byTime.set(Number(pt.time), { upper: pt.upper, middle: pt.middle, lower: pt.lower });
      }
      bollingerOverlays.push({ config, label, result, byTime });
      summaries.push({
        id: config.id,
        kind: 'BB',
        label,
        color: config.color,
        status: result.status,
        latestText: result.latest
          ? `U ${formatChartPrice(result.latest.upper)} · M ${formatChartPrice(result.latest.middle)} · L ${formatChartPrice(result.latest.lower)}`
          : 'Unavailable',
        note: result.reason ?? null,
      });
    } else if (config.kind === 'RSI') {
      const result = calculateRSI(candles, config.period ?? 14);
      const byTime = new Map<number, number>();
      for (const pt of result.points) {
        byTime.set(Number(pt.time), pt.value);
      }
      rsiPanes.push({ config, label, result, byTime });
      summaries.push({
        id: config.id,
        kind: 'RSI',
        label,
        color: config.color,
        status: result.status,
        latestText: result.latest !== null ? result.latest.toFixed(2) : 'Unavailable',
        note: result.reason ?? null,
      });
    } else if (config.kind === 'MACD') {
      const result = calculateMACD(
        candles,
        config.fastPeriod ?? 12,
        config.slowPeriod ?? 26,
        config.signalPeriod ?? 9,
      );
      const byTime = new Map<number, { macd: number; signal: number; histogram: number }>();
      for (const pt of result.points) {
        byTime.set(Number(pt.time), {
          macd: pt.macd,
          signal: pt.signal,
          histogram: pt.histogram,
        });
      }
      macdPanes.push({ config, label, result, byTime });
      summaries.push({
        id: config.id,
        kind: 'MACD',
        label,
        color: config.color,
        status: result.status,
        latestText: result.latest
          ? `MACD ${result.latest.macd.toFixed(2)} · Sig ${result.latest.signal.toFixed(2)} · Hist ${result.latest.histogram.toFixed(2)}`
          : 'Unavailable',
        note: result.reason ?? null,
      });
    }
  }

  const getValuesAtTime = (time: UTCTimestamp): Record<string, string> => {
    const t = Number(time);
    const out: Record<string, string> = {};
    for (const item of lineOverlays) {
      const val = item.byTime.get(t);
      if (val !== undefined) out[item.label] = formatChartPrice(val);
    }
    for (const item of bollingerOverlays) {
      const val = item.byTime.get(t);
      if (val !== undefined) {
        out[item.label] = `${val.upper.toFixed(2)} / ${val.middle.toFixed(2)} / ${val.lower.toFixed(2)}`;
      }
    }
    for (const item of rsiPanes) {
      const val = item.byTime.get(t);
      if (val !== undefined) out[item.label] = val.toFixed(2);
    }
    for (const item of macdPanes) {
      const val = item.byTime.get(t);
      if (val !== undefined) {
        out[item.label] = `${val.macd.toFixed(2)} / ${val.signal.toFixed(2)}`;
      }
    }
    return out;
  };

  return {
    lineOverlays,
    bollingerOverlays,
    rsiPanes,
    macdPanes,
    summaries,
    getValuesAtTime,
  };
}
