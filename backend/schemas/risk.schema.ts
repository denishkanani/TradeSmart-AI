/**
 * @fileoverview Strict request schema validation for Phase 9 Risk Analysis endpoints.
 * Blocks invalid symbols/exchanges, out-of-range scenario shocks, prototype-pollution keys,
 * and prohibited custody/order-execution fields.
 */

import { HttpApiError } from '../middleware/errorHandler';
import type { Exchange } from './market.schema';
import type {
  RiskAnalysisDepth,
  RiskLookbackPeriod,
  ScenarioShockInput,
  ScenarioType,
} from '../services/risk/risk.types';

const VALID_EXCHANGES = new Set<Exchange>(['NSE', 'BSE']);
const VALID_PERIODS = new Set<RiskLookbackPeriod>(['1M', '3M', '6M', '1Y']);
const VALID_DEPTHS = new Set<RiskAnalysisDepth>(['BASIC', 'DETAILED']);
const VALID_SCENARIO_TYPES = new Set<ScenarioType>([
  'BROAD_MARKET_DECLINE',
  'SECTOR_DECLINE',
  'INDIVIDUAL_HOLDING_SHOCK',
  'VOLATILITY_EXPANSION',
  'MULTI_HOLDING_SHOCK',
  'CONCENTRATION_STRESS',
]);
const VALID_SHOCK_TARGETS = new Set<ScenarioShockInput['targetType']>(['ALL', 'SECTOR', 'HOLDING']);

const SYMBOL_REGEX = /^[A-Z0-9._&-]{1,24}$/;
const UUID_OR_ID_REGEX = /^[A-Za-z0-9_-]{8,80}$/;

const PROHIBITED_NON_CUSTODIAL_FIELDS = [
  'executeTrade',
  'executeOrder',
  'placeOrder',
  'orderQuantity',
  'brokerOrderId',
  'walletBalance',
  'depositAmount',
  'withdrawAmount',
  'autoTrade',
  'autoRebalance',
  'subscriptionTierOverride',
];

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function assertPlainObjectSafe(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpApiError(400, 'INVALID_REQUEST_BODY', 'Request body must be a JSON object.');
  }
  const obj = body as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (DANGEROUS_KEYS.has(key)) {
      throw new HttpApiError(400, 'INVALID_REQUEST_KEY', 'Request contains disallowed object key.');
    }
    if (PROHIBITED_NON_CUSTODIAL_FIELDS.includes(key)) {
      throw new HttpApiError(
        400,
        'NON_CUSTODIAL_BOUNDARY_VIOLATION',
        `Field "${key}" is prohibited. TradeSmart AI is a non-custodial analytical intelligence platform and never executes trades or holds funds.`,
      );
    }
  }
  return obj;
}

function parseExchange(raw: unknown): Exchange {
  const val = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  if (!VALID_EXCHANGES.has(val as Exchange)) {
    throw new HttpApiError(400, 'INVALID_EXCHANGE', 'exchange must be NSE or BSE.');
  }
  return val as Exchange;
}

function parseSymbol(raw: unknown): string {
  const val = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  if (!val || !SYMBOL_REGEX.test(val)) {
    throw new HttpApiError(400, 'INVALID_SYMBOL', 'symbol must be 1–24 alphanumeric/ticker characters.');
  }
  return val;
}

function parsePeriod(raw: unknown, fallback: RiskLookbackPeriod = '3M'): RiskLookbackPeriod {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const val = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  if (!VALID_PERIODS.has(val as RiskLookbackPeriod)) {
    throw new HttpApiError(400, 'INVALID_LOOKBACK_PERIOD', 'lookbackPeriod must be one of 1M, 3M, 6M, 1Y.');
  }
  return val as RiskLookbackPeriod;
}

function parseOptionalDepth(raw: unknown): RiskAnalysisDepth | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const val = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  if (!VALID_DEPTHS.has(val as RiskAnalysisDepth)) {
    throw new HttpApiError(400, 'INVALID_ANALYSIS_DEPTH', 'depth must be BASIC or DETAILED.');
  }
  return val as RiskAnalysisDepth;
}

function parseOptionalFocusPrompt(raw: unknown): string | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw !== 'string') {
    throw new HttpApiError(400, 'INVALID_FOCUS_PROMPT', 'focusPrompt must be a string.');
  }
  if (raw.length > 300) {
    throw new HttpApiError(400, 'FOCUS_PROMPT_TOO_LONG', 'focusPrompt must not exceed 300 characters.');
  }
  return raw;
}

export function validateStockRiskRequest(body: unknown) {
  const obj = assertPlainObjectSafe(body);
  return {
    exchange: parseExchange(obj.exchange ?? 'NSE'),
    symbol: parseSymbol(obj.symbol),
    lookbackPeriod: parsePeriod(obj.lookbackPeriod ?? obj.period, '3M'),
    depth: parseOptionalDepth(obj.depth),
    includeAiExplanation: obj.includeAiExplanation === true,
    focusPrompt: parseOptionalFocusPrompt(obj.focusPrompt ?? obj.focusQuery),
    saveToHistory: obj.saveToHistory === true,
    bypassCache: obj.bypassCache === true || obj.refresh === true,
  };
}

export function validatePortfolioRiskRequest(body: unknown) {
  const obj = assertPlainObjectSafe(body);
  const portfolioId = typeof obj.portfolioId === 'string' ? obj.portfolioId.trim() : '';
  if (!portfolioId || !UUID_OR_ID_REGEX.test(portfolioId)) {
    throw new HttpApiError(400, 'INVALID_PORTFOLIO_ID', 'portfolioId must be a valid portfolio identifier.');
  }
  return {
    portfolioId,
    lookbackPeriod: parsePeriod(obj.lookbackPeriod ?? obj.period, '3M'),
    depth: parseOptionalDepth(obj.depth),
    includeAiExplanation: obj.includeAiExplanation === true,
    focusPrompt: parseOptionalFocusPrompt(obj.focusPrompt ?? obj.focusQuery),
    saveToHistory: obj.saveToHistory === true,
  };
}

export function validateCorrelationRequest(body: unknown) {
  const obj = assertPlainObjectSafe(body);
  if (!Array.isArray(obj.instruments) || obj.instruments.length < 2 || obj.instruments.length > 15) {
    throw new HttpApiError(
      400,
      'INVALID_INSTRUMENTS_LIST',
      'instruments must be an array of between 2 and 15 exchange/symbol pairs.',
    );
  }
  const instruments: Array<{ exchange: Exchange; symbol: string }> = obj.instruments.map((item, idx) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new HttpApiError(400, 'INVALID_INSTRUMENT_ENTRY', `instruments[${idx}] must be an object.`);
    }
    const rec = item as Record<string, unknown>;
    return {
      exchange: parseExchange(rec.exchange ?? 'NSE'),
      symbol: parseSymbol(rec.symbol),
    };
  });

  return {
    instruments,
    lookbackPeriod: parsePeriod(obj.lookbackPeriod ?? obj.period, '3M'),
    includeAiExplanation: obj.includeAiExplanation === true,
    focusPrompt: parseOptionalFocusPrompt(obj.focusPrompt ?? obj.focusQuery),
    saveToHistory: obj.saveToHistory === true,
  };
}

export function validateScenarioStressRequest(body: unknown) {
  const obj = assertPlainObjectSafe(body);
  const portfolioId = typeof obj.portfolioId === 'string' ? obj.portfolioId.trim() : '';
  if (!portfolioId || !UUID_OR_ID_REGEX.test(portfolioId)) {
    throw new HttpApiError(400, 'INVALID_PORTFOLIO_ID', 'portfolioId must be a valid portfolio identifier.');
  }

  const scenarioType =
    typeof obj.scenarioType === 'string' ? obj.scenarioType.trim().toUpperCase() : '';
  if (!VALID_SCENARIO_TYPES.has(scenarioType as ScenarioType)) {
    throw new HttpApiError(
      400,
      'INVALID_SCENARIO_TYPE',
      'scenarioType must be one of BROAD_MARKET_DECLINE, SECTOR_DECLINE, INDIVIDUAL_HOLDING_SHOCK, VOLATILITY_EXPANSION, MULTI_HOLDING_SHOCK, or CONCENTRATION_STRESS.',
    );
  }

  let scenarioName: string | undefined;
  if (obj.scenarioName !== undefined && obj.scenarioName !== null && obj.scenarioName !== '') {
    if (typeof obj.scenarioName !== 'string' || obj.scenarioName.trim().length > 120) {
      throw new HttpApiError(
        400,
        'INVALID_SCENARIO_NAME',
        'scenarioName must be a string up to 120 characters.',
      );
    }
    scenarioName = obj.scenarioName.trim();
  }

  if (!Array.isArray(obj.shocks) || obj.shocks.length === 0 || obj.shocks.length > 50) {
    throw new HttpApiError(
      400,
      'INVALID_SCENARIO_SHOCKS',
      'shocks must be a non-empty array of bounded shock definitions.',
    );
  }

  const shocks: ScenarioShockInput[] = obj.shocks.map((rawShock, idx) => {
    if (!rawShock || typeof rawShock !== 'object' || Array.isArray(rawShock)) {
      throw new HttpApiError(400, 'INVALID_SHOCK_ITEM', `shocks[${idx}] must be an object.`);
    }
    const rec = rawShock as Record<string, unknown>;
    for (const k of Object.keys(rec)) {
      if (DANGEROUS_KEYS.has(k)) {
        throw new HttpApiError(400, 'INVALID_REQUEST_KEY', 'Shock object contains disallowed key.');
      }
    }
    const targetType =
      typeof rec.targetType === 'string' ? rec.targetType.trim().toUpperCase() : '';
    if (!VALID_SHOCK_TARGETS.has(targetType as ScenarioShockInput['targetType'])) {
      throw new HttpApiError(
        400,
        'INVALID_SHOCK_TARGET_TYPE',
        `shocks[${idx}].targetType must be ALL, SECTOR, or HOLDING.`,
      );
    }
    const shockPct = Number(rec.shockPct);
    if (!Number.isFinite(shockPct)) {
      throw new HttpApiError(
        400,
        'INVALID_SHOCK_PERCENT',
        `shocks[${idx}].shockPct must be a finite numeric percentage.`,
      );
    }
    let targetKey: string | undefined;
    if (rec.targetKey !== undefined && rec.targetKey !== null && rec.targetKey !== '') {
      if (typeof rec.targetKey !== 'string' || rec.targetKey.trim().length > 80) {
        throw new HttpApiError(
          400,
          'INVALID_SHOCK_TARGET_KEY',
          `shocks[${idx}].targetKey must be a string up to 80 characters.`,
        );
      }
      targetKey = rec.targetKey.trim();
    }
    return {
      targetType: targetType as ScenarioShockInput['targetType'],
      targetKey,
      shockPct,
    };
  });

  let volatilityMultiplier: number | undefined;
  if (obj.volatilityMultiplier !== undefined && obj.volatilityMultiplier !== null) {
    const mult = Number(obj.volatilityMultiplier);
    if (!Number.isFinite(mult) || mult < 1.1 || mult > 3.0) {
      throw new HttpApiError(
        400,
        'INVALID_VOLATILITY_MULTIPLIER',
        'volatilityMultiplier must be between 1.1 and 3.0.',
      );
    }
    volatilityMultiplier = mult;
  }

  return {
    portfolioId,
    scenarioType: scenarioType as ScenarioType,
    scenarioName,
    shocks,
    volatilityMultiplier,
    includeAiExplanation: obj.includeAiExplanation === true,
    focusPrompt: parseOptionalFocusPrompt(obj.focusPrompt ?? obj.focusQuery),
    saveToHistory: obj.saveToHistory === true,
  };
}

export function validateRiskHistoryLimit(raw: unknown): number {
  if (raw === undefined || raw === null || raw === '') return 25;
  const parsed = Number.parseInt(String(raw), 10);
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > 200) {
    throw new HttpApiError(400, 'INVALID_LIMIT', 'limit must be an integer between 1 and 200.');
  }
  return parsed;
}
