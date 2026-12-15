/**
 * @fileoverview Technical indicator configuration panel supporting SMA, EMA, VWAP, RSI, MACD,
 * and Bollinger Bands with parameter validation, entitlement quota awareness, and clear non-advisory notice.
 */

import { Lock, RotateCcw, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { SecondaryButton } from '../ui/Button';
import {
  formatIndicatorLabel,
  type ChartEntitlementProfile,
  type IndicatorConfig,
  type IndicatorKind,
} from './chartTypes';

export interface IndicatorControlsPanelProps {
  indicators: IndicatorConfig[];
  entitlements: ChartEntitlementProfile;
  onToggleIndicator: (id: string) => void;
  onUpdateIndicator: (id: string, patch: Partial<IndicatorConfig>) => void;
  onRemoveIndicator: (id: string) => void;
  onAddIndicator: (kind: IndicatorKind) => void;
  onResetDefaults: () => void;
  onClose?: () => void;
  onUpgradeClick: () => void;
}

const INDICATOR_CATALOG: Array<{
  kind: IndicatorKind;
  category: 'Trend' | 'Momentum' | 'Volatility';
  name: string;
  summary: string;
}> = [
  { kind: 'SMA', category: 'Trend', name: 'Simple Moving Average (SMA)', summary: 'Rolling arithmetic mean of close prices' },
  { kind: 'EMA', category: 'Trend', name: 'Exponential Moving Average (EMA)', summary: 'Recency-weighted moving average' },
  { kind: 'VWAP', category: 'Trend', name: 'VWAP', summary: 'Volume-weighted typical price (requires volume)' },
  { kind: 'RSI', category: 'Momentum', name: 'Relative Strength Index (RSI)', summary: 'Wilder momentum oscillator (0–100)' },
  { kind: 'MACD', category: 'Momentum', name: 'MACD', summary: 'Fast/slow EMA convergence & histogram' },
  { kind: 'BB', category: 'Volatility', name: 'Bollinger Bands', summary: 'SMA envelope with ±k standard deviations' },
];

export function IndicatorControlsPanel({
  indicators,
  entitlements,
  onToggleIndicator,
  onUpdateIndicator,
  onRemoveIndicator,
  onAddIndicator,
  onResetDefaults,
  onClose,
  onUpgradeClick,
}: IndicatorControlsPanelProps) {
  const activeCount = indicators.filter((i) => i.enabled).length;
  const atQuotaLimit = activeCount >= entitlements.maxIndicatorsPerChart;

  return (
    <div
      role="region"
      aria-label="Technical indicator settings"
      className="rounded-lg border border-[var(--ts-border-default)] bg-[var(--ts-bg-elevated)] p-4 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ts-border-subtle)] pb-3">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-white">Technical Indicators</h3>
          <span className="text-xs text-[var(--ts-text-muted)] ts-tabular">
            {activeCount} / {entitlements.maxIndicatorsPerChart} active
          </span>
        </div>

        <div className="flex items-center gap-2">
          <SecondaryButton
            size="sm"
            leftIcon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={onResetDefaults}
          >
            Reset
          </SecondaryButton>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close indicator settings"
              className="rounded-md p-1.5 text-[var(--ts-text-muted)] hover:bg-[var(--ts-bg-surface)] hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Add / Enable Catalog */}
      <div className="space-y-2">
        <p className="text-xs font-medium text-[var(--ts-text-secondary)]">Available Studies</p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {INDICATOR_CATALOG.map((item) => {
            const allowedByTier = entitlements.allowedIndicatorKinds.includes(item.kind);
            const existing = indicators.find((ind) => ind.kind === item.kind);
            const isEnabled = Boolean(existing?.enabled);
            const blockedByQuota = !isEnabled && atQuotaLimit;

            return (
              <div
                key={item.kind}
                className="flex flex-col justify-between gap-2 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-surface)] p-3"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white">{item.name}</span>
                    <span className="text-[11px] text-[var(--ts-text-subtle)]">{item.category}</span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-[var(--ts-text-muted)]">
                    {item.summary}
                  </p>
                </div>

                {!allowedByTier ? (
                  <button
                    type="button"
                    onClick={onUpgradeClick}
                    className="inline-flex items-center justify-center gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-500/20"
                  >
                    <Lock className="h-3 w-3" aria-hidden="true" />
                    <span>Paid Tier Feature</span>
                  </button>
                ) : existing ? (
                  <button
                    type="button"
                    disabled={blockedByQuota}
                    onClick={() => onToggleIndicator(existing.id)}
                    className={[
                      'rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors',
                      isEnabled
                        ? 'border-[var(--ts-border-emerald)] bg-[var(--ts-color-primary-muted)] text-emerald-300'
                        : blockedByQuota
                          ? 'border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] text-[var(--ts-text-subtle)] cursor-not-allowed'
                          : 'border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] text-[var(--ts-text-secondary)] hover:text-white',
                    ].join(' ')}
                  >
                    {isEnabled ? 'Enabled (Click to Disable)' : blockedByQuota ? 'Tier Limit Reached' : 'Enable'}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={atQuotaLimit}
                    onClick={() => onAddIndicator(item.kind)}
                    className="rounded-md border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--ts-text-secondary)] hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Add Indicator
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Configured Indicator Parameters */}
      {indicators.length > 0 && (
        <div className="space-y-2 border-t border-[var(--ts-border-subtle)] pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium text-[var(--ts-text-secondary)]">Configured Parameters</p>
            {!entitlements.customParametersEnabled && (
              <span className="text-[11px] text-[var(--ts-text-muted)]">
                Custom parameter tuning unlocks on Paid Intelligence Tier
              </span>
            )}
          </div>

          <div className="space-y-2">
            {indicators.map((ind) => {
              const allowedKind = entitlements.allowedIndicatorKinds.includes(ind.kind);
              if (!allowedKind && !ind.enabled) return null;

              return (
                <div
                  key={ind.id}
                  className="flex flex-col gap-2 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-surface)] px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      aria-label={`Toggle ${formatIndicatorLabel(ind)}`}
                      checked={ind.enabled}
                      disabled={!ind.enabled && atQuotaLimit}
                      onChange={() => onToggleIndicator(ind.id)}
                      className="h-4 w-4 accent-emerald-500"
                    />
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-sm"
                      style={{ backgroundColor: ind.color }}
                      aria-hidden="true"
                    />
                    <span className="truncate text-xs font-medium text-white ts-tabular">
                      {formatIndicatorLabel(ind)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {(ind.kind === 'SMA' || ind.kind === 'EMA' || ind.kind === 'RSI') && (
                      <label className="inline-flex items-center gap-1.5 text-[var(--ts-text-muted)]">
                        <span>Period</span>
                        <input
                          type="number"
                          min={ind.kind === 'RSI' ? 2 : 1}
                          max={200}
                          disabled={!entitlements.customParametersEnabled}
                          value={ind.period ?? 14}
                          onChange={(e) => {
                            const val = Math.max(
                              ind.kind === 'RSI' ? 2 : 1,
                              Math.min(200, Math.trunc(Number(e.target.value) || 14)),
                            );
                            onUpdateIndicator(ind.id, { period: val });
                          }}
                          className="w-16 rounded border border-[var(--ts-border-default)] bg-[var(--ts-bg-elevated)] px-2 py-1 text-right text-white ts-tabular disabled:opacity-50"
                        />
                      </label>
                    )}

                    {ind.kind === 'BB' && (
                      <>
                        <label className="inline-flex items-center gap-1 text-[var(--ts-text-muted)]">
                          <span>Period</span>
                          <input
                            type="number"
                            min={2}
                            max={200}
                            disabled={!entitlements.customParametersEnabled}
                            value={ind.period ?? 20}
                            onChange={(e) => {
                              const val = Math.max(2, Math.min(200, Math.trunc(Number(e.target.value) || 20)));
                              onUpdateIndicator(ind.id, { period: val });
                            }}
                            className="w-16 rounded border border-[var(--ts-border-default)] bg-[var(--ts-bg-elevated)] px-2 py-1 text-right text-white ts-tabular disabled:opacity-50"
                          />
                        </label>
                        <label className="inline-flex items-center gap-1 text-[var(--ts-text-muted)]">
                          <span>StdDev</span>
                          <input
                            type="number"
                            min={0.5}
                            max={5}
                            step={0.5}
                            disabled={!entitlements.customParametersEnabled}
                            value={ind.stdDev ?? 2}
                            onChange={(e) => {
                              const val = Math.max(0.5, Math.min(5, Number(e.target.value) || 2));
                              onUpdateIndicator(ind.id, { stdDev: val });
                            }}
                            className="w-16 rounded border border-[var(--ts-border-default)] bg-[var(--ts-bg-elevated)] px-2 py-1 text-right text-white ts-tabular disabled:opacity-50"
                          />
                        </label>
                      </>
                    )}

                    {ind.kind === 'MACD' && (
                      <>
                        <label className="inline-flex items-center gap-1 text-[var(--ts-text-muted)]">
                          <span>Fast</span>
                          <input
                            type="number"
                            min={2}
                            max={50}
                            disabled={!entitlements.customParametersEnabled}
                            value={ind.fastPeriod ?? 12}
                            onChange={(e) => {
                              const fast = Math.max(2, Math.min(50, Math.trunc(Number(e.target.value) || 12)));
                              const slow = Math.max(fast + 1, ind.slowPeriod ?? 26);
                              onUpdateIndicator(ind.id, { fastPeriod: fast, slowPeriod: slow });
                            }}
                            className="w-14 rounded border border-[var(--ts-border-default)] bg-[var(--ts-bg-elevated)] px-2 py-1 text-right text-white ts-tabular disabled:opacity-50"
                          />
                        </label>
                        <label className="inline-flex items-center gap-1 text-[var(--ts-text-muted)]">
                          <span>Slow</span>
                          <input
                            type="number"
                            min={3}
                            max={100}
                            disabled={!entitlements.customParametersEnabled}
                            value={ind.slowPeriod ?? 26}
                            onChange={(e) => {
                              const slow = Math.max((ind.fastPeriod ?? 12) + 1, Math.min(100, Math.trunc(Number(e.target.value) || 26)));
                              onUpdateIndicator(ind.id, { slowPeriod: slow });
                            }}
                            className="w-14 rounded border border-[var(--ts-border-default)] bg-[var(--ts-bg-elevated)] px-2 py-1 text-right text-white ts-tabular disabled:opacity-50"
                          />
                        </label>
                        <label className="inline-flex items-center gap-1 text-[var(--ts-text-muted)]">
                          <span>Sig</span>
                          <input
                            type="number"
                            min={1}
                            max={50}
                            disabled={!entitlements.customParametersEnabled}
                            value={ind.signalPeriod ?? 9}
                            onChange={(e) => {
                              const sig = Math.max(1, Math.min(50, Math.trunc(Number(e.target.value) || 9)));
                              onUpdateIndicator(ind.id, { signalPeriod: sig });
                            }}
                            className="w-14 rounded border border-[var(--ts-border-default)] bg-[var(--ts-bg-elevated)] px-2 py-1 text-right text-white ts-tabular disabled:opacity-50"
                          />
                        </label>
                      </>
                    )}

                    <button
                      type="button"
                      aria-label={`Remove ${formatIndicatorLabel(ind)}`}
                      onClick={() => onRemoveIndicator(ind.id)}
                      className="rounded p-1.5 text-[var(--ts-text-muted)] hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <p className="text-[11px] leading-relaxed text-[var(--ts-text-subtle)]">
        Technical indicators are mathematical transformations of historical OHLCV data for educational research only.
        They are not predictions or automated buy/sell instructions.
      </p>
    </div>
  );
}
