/**
 * @fileoverview Domain validation helpers for Phase 9 risk analysis and scenario bounds.
 */

import type { FeedFreshness } from '../../providers/market_data/types';
import type { ScenarioShockInput } from './risk.types';

export interface ScenarioBoundsConfig {
  minPct: number;
  maxPct: number;
  maxShocks: number;
}

export function validateScenarioShocksDomain(
  shocks: ScenarioShockInput[],
  bounds: ScenarioBoundsConfig,
): { ok: true } | { ok: false; code: string; message: string } {
  if (!Array.isArray(shocks) || shocks.length === 0) {
    return {
      ok: false,
      code: 'RISK_SCENARIO_EMPTY',
      message: 'At least one hypothetical shock parameter is required.',
    };
  }
  if (shocks.length > bounds.maxShocks) {
    return {
      ok: false,
      code: 'RISK_SCENARIO_QUOTA_EXCEEDED',
      message: `Your subscription tier allows up to ${bounds.maxShocks} shock inputs per scenario.`,
    };
  }
  for (let i = 0; i < shocks.length; i++) {
    const s = shocks[i];
    if (typeof s.shockPct !== 'number' || !Number.isFinite(s.shockPct)) {
      return {
        ok: false,
        code: 'RISK_SCENARIO_INVALID_SHOCK',
        message: `Shock #${i + 1} must be a finite numeric percentage.`,
      };
    }
    if (s.shockPct < bounds.minPct || s.shockPct > bounds.maxPct) {
      return {
        ok: false,
        code: 'RISK_SCENARIO_OUT_OF_BOUNDS',
        message: `Shock #${i + 1} (${s.shockPct}%) is outside the permitted hypothetical range (${bounds.minPct}% to +${bounds.maxPct}%).`,
      };
    }
    if ((s.targetType === 'SECTOR' || s.targetType === 'HOLDING') && (!s.targetKey || !s.targetKey.trim())) {
      return {
        ok: false,
        code: 'RISK_SCENARIO_MISSING_TARGET',
        message: `Shock #${i + 1} with targetType ${s.targetType} requires a non-empty targetKey.`,
      };
    }
  }
  return { ok: true };
}

export function isFreshnessStale(freshness: FeedFreshness | undefined | null): boolean {
  return freshness === 'STALE' || freshness === 'UNAVAILABLE';
}
