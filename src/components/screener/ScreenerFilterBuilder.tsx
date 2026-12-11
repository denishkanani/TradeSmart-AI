import React from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  Filter,
  Lock,
  Play,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type {
  FundamentalProviderStatusDto,
  ScreenerExchangeScopeDto,
  ScreenerFilterDefinitionDto,
  ScreenerFilterRuleDto,
  ScreenerLogicDto,
  ScreenerOperatorDto,
  SubscriptionTier,
} from '../../types/foundation';
import { GlassCard, PrimaryButton, SecondaryButton } from '../ui';

const OPERATOR_LABELS: Record<ScreenerOperatorDto, string> = {
  gt: 'Greater than (>)',
  gte: 'At least (>=)',
  lt: 'Less than (<)',
  lte: 'At most (<=)',
  between: 'Between',
  eq: 'Equals',
};

export interface ScreenerFilterBuilderProps {
  exchangeScope: ScreenerExchangeScopeDto;
  onExchangeScopeChange: (scope: ScreenerExchangeScopeDto) => void;
  logic: ScreenerLogicDto;
  onLogicChange: (logic: ScreenerLogicDto) => void;
  filters: ScreenerFilterRuleDto[];
  onFiltersChange: (filters: ScreenerFilterRuleDto[]) => void;
  catalog: ScreenerFilterDefinitionDto[];
  fundamentalStatus: FundamentalProviderStatusDto | null;
  maxFiltersAllowed: number;
  effectiveTier: SubscriptionTier;
  running: boolean;
  onApply: () => void;
  onClearAll: () => void;
  onResetDefault: () => void;
  onOpenSaveModal: () => void;
}

export function ScreenerFilterBuilder({
  exchangeScope,
  onExchangeScopeChange,
  logic,
  onLogicChange,
  filters,
  onFiltersChange,
  catalog,
  fundamentalStatus,
  maxFiltersAllowed,
  effectiveTier,
  running,
  onApply,
  onClearAll,
  onResetDefault,
  onOpenSaveModal,
}: ScreenerFilterBuilderProps) {
  const catalogMap = new Map(catalog.map((def) => [def.field, def]));

  const marketDefs = catalog.filter((d) => d.category === 'MARKET');
  const technicalDefs = catalog.filter((d) => d.category === 'TECHNICAL');
  const fundamentalDefs = catalog.filter((d) => d.category === 'FUNDAMENTAL');

  const createDefaultRule = (fieldName?: string): ScreenerFilterRuleDto => {
    const fallbackDef =
      (fieldName ? catalogMap.get(fieldName) : undefined) ??
      catalog.find((d) => d.availableForTier && d.providerSupported) ??
      catalog[0];

    if (!fallbackDef) {
      return { field: 'changePercent', operator: 'gt', value: 0 };
    }
    const operator = fallbackDef.operators[0] ?? 'gte';
    if (fallbackDef.valueType === 'enum') {
      return {
        field: fallbackDef.field,
        operator: 'eq',
        value: fallbackDef.enumOptions?.[0]?.value ?? 'ABOVE',
      };
    }
    return {
      field: fallbackDef.field,
      operator,
      value: fallbackDef.field === 'rsi14' ? 30 : 0,
      ...(operator === 'between' ? { valueTo: 70 } : {}),
    };
  };

  const handleAddFilter = () => {
    if (filters.length >= maxFiltersAllowed) return;
    const used = new Set(filters.map((f) => f.field));
    const nextDef =
      catalog.find((d) => d.availableForTier && d.providerSupported && !used.has(d.field)) ??
      catalog.find((d) => d.availableForTier) ??
      catalog[0];
    onFiltersChange([...filters, createDefaultRule(nextDef?.field)]);
  };

  const handleFieldChange = (index: number, newField: string) => {
    const next = [...filters];
    next[index] = createDefaultRule(newField);
    onFiltersChange(next);
  };

  const handleOperatorChange = (index: number, newOp: ScreenerOperatorDto) => {
    const next = [...filters];
    const current = next[index];
    const baseNum = typeof current.value === 'number' ? current.value : 0;
    next[index] = {
      ...current,
      operator: newOp,
      valueTo: newOp === 'between' ? (current.valueTo ?? baseNum + 10) : undefined,
    };
    onFiltersChange(next);
  };

  const handleValueChange = (index: number, raw: string, isEnum: boolean) => {
    const next = [...filters];
    if (isEnum) {
      next[index] = { ...next[index], value: raw };
    } else {
      const parsed = raw === '' ? 0 : Number(raw);
      next[index] = { ...next[index], value: Number.isFinite(parsed) ? parsed : 0 };
    }
    onFiltersChange(next);
  };

  const handleValueToChange = (index: number, raw: string) => {
    const next = [...filters];
    const parsed = raw === '' ? 0 : Number(raw);
    next[index] = { ...next[index], valueTo: Number.isFinite(parsed) ? parsed : 0 };
    onFiltersChange(next);
  };

  const handleRemoveFilter = (index: number) => {
    onFiltersChange(filters.filter((_, i) => i !== index));
  };

  const hasUnavailableFundamentalRule = filters.some(
    (rule) => catalogMap.get(rule.field)?.requiresFundamentalProvider && !fundamentalStatus?.configured,
  );

  return (
    <GlassCard padding="md" className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-white">Filter Builder</h2>
          </div>

          <div
            className="inline-flex rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-0.5 text-xs"
            role="group"
            aria-label="Exchange Filter"
          >
            {(['ALL', 'NSE', 'BSE'] as ScreenerExchangeScopeDto[]).map((scope) => (
              <button
                key={scope}
                type="button"
                onClick={() => onExchangeScopeChange(scope)}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                  exchangeScope === scope
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'text-[var(--ts-text-muted)] hover:text-white'
                }`}
              >
                {scope === 'ALL' ? 'All Exchanges' : scope}
              </button>
            ))}
          </div>

          <div
            className="inline-flex rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-0.5 text-xs"
            role="group"
            aria-label="Filter Logical Operator"
          >
            {(['AND', 'OR'] as ScreenerLogicDto[]).map((op) => (
              <button
                key={op}
                type="button"
                onClick={() => onLogicChange(op)}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                  logic === op
                    ? 'bg-sky-500/20 text-sky-300'
                    : 'text-[var(--ts-text-muted)] hover:text-white'
                }`}
              >
                Match {op}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ts-text-muted)] ts-tabular">
          <span>
            Active Filters: <strong className="text-white">{filters.length}</strong> / {maxFiltersAllowed} ({effectiveTier})
          </span>
        </div>
      </div>

      {fundamentalStatus && !fundamentalStatus.configured && (
        <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
          <div>
            <span className="font-semibold text-amber-100">Fundamental Screening Not Connected:</span>{' '}
            {fundamentalStatus.message}
          </div>
        </div>
      )}

      {hasUnavailableFundamentalRule && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
          One or more active rules filter on fundamental ratios while no verified fundamental provider is connected. Missing fundamental fields are never coerced to zero and will match zero stocks.
        </div>
      )}

      {filters.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)]/60 p-4 text-center text-xs text-[var(--ts-text-muted)]">
          No custom filter rules applied. Run the screener to inspect all verified {exchangeScope === 'ALL' ? 'NSE & BSE' : exchangeScope} candidates, select a prebuilt screen above, or click <strong>Add Filter</strong>.
        </div>
      ) : (
        <div className="space-y-2.5">
          {filters.map((rule, index) => {
            const def = catalogMap.get(rule.field);
            const isEnum = def?.valueType === 'enum';
            const operators = def?.operators ?? ['gt', 'gte', 'lt', 'lte'];
            const lockedForTier = def ? !def.availableForTier : false;
            const unsupportedProvider = def ? !def.providerSupported : false;

            return (
              <div
                key={`${rule.field}-${index}`}
                className="grid grid-cols-1 gap-2 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3 sm:grid-cols-12 sm:items-center"
              >
                <div className="sm:col-span-4">
                  <label className="sr-only" htmlFor={`screener-field-${index}`}>
                    Filter Metric
                  </label>
                  <select
                    id={`screener-field-${index}`}
                    value={rule.field}
                    onChange={(e) => handleFieldChange(index, e.target.value)}
                    className="w-full rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-surface)] px-2.5 py-2 text-xs text-white focus:border-emerald-500/60 focus:outline-none"
                  >
                    <optgroup label="Market Data (Verified)">
                      {marketDefs.map((d) => (
                        <option key={d.field} value={d.field}>
                          {d.label}
                          {!d.availableForTier ? ' [Paid]' : ''}
                          {!d.providerSupported ? ' [Feed Not Connected]' : ''}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Technical Signals (Calculated)">
                      {technicalDefs.map((d) => (
                        <option key={d.field} value={d.field}>
                          {d.label}
                          {!d.availableForTier ? ' [Paid]' : ''}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Fundamentals (Verified Provider Only)">
                      {fundamentalDefs.map((d) => (
                        <option key={d.field} value={d.field}>
                          {d.label}
                          {!d.availableForTier ? ' [Paid]' : ''}
                          {!d.providerSupported ? ' [Not Connected]' : ''}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </div>

                <div className="sm:col-span-3">
                  <label className="sr-only" htmlFor={`screener-op-${index}`}>
                    Filter Operator
                  </label>
                  <select
                    id={`screener-op-${index}`}
                    value={rule.operator}
                    onChange={(e) => handleOperatorChange(index, e.target.value as ScreenerOperatorDto)}
                    className="w-full rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-surface)] px-2.5 py-2 text-xs text-white focus:border-emerald-500/60 focus:outline-none"
                  >
                    {operators.map((op) => (
                      <option key={op} value={op}>
                        {OPERATOR_LABELS[op]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-4">
                  {isEnum ? (
                    <select
                      aria-label={`Value for ${def?.label ?? rule.field}`}
                      value={String(rule.value ?? '')}
                      onChange={(e) => handleValueChange(index, e.target.value, true)}
                      className="w-full rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-surface)] px-2.5 py-2 text-xs text-white focus:border-emerald-500/60 focus:outline-none"
                    >
                      {(def?.enumOptions ?? []).map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  ) : rule.operator === 'between' ? (
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="number"
                        step="any"
                        aria-label={`Minimum value for ${def?.label ?? rule.field}`}
                        value={rule.value ?? 0}
                        onChange={(e) => handleValueChange(index, e.target.value, false)}
                        className="w-full rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-surface)] px-2.5 py-2 text-xs text-white ts-tabular focus:border-emerald-500/60 focus:outline-none"
                        placeholder="Min"
                      />
                      <input
                        type="number"
                        step="any"
                        aria-label={`Maximum value for ${def?.label ?? rule.field}`}
                        value={rule.valueTo ?? 0}
                        onChange={(e) => handleValueToChange(index, e.target.value)}
                        className="w-full rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-surface)] px-2.5 py-2 text-xs text-white ts-tabular focus:border-emerald-500/60 focus:outline-none"
                        placeholder="Max"
                      />
                    </div>
                  ) : (
                    <div className="relative">
                      <input
                        type="number"
                        step="any"
                        aria-label={`Threshold for ${def?.label ?? rule.field}`}
                        value={rule.value ?? 0}
                        onChange={(e) => handleValueChange(index, e.target.value, false)}
                        className="w-full rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-surface)] px-2.5 py-2 pr-10 text-xs text-white ts-tabular focus:border-emerald-500/60 focus:outline-none"
                      />
                      {def?.unit && (
                        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-[var(--ts-text-muted)]">
                          {def.unit}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 sm:col-span-1 sm:justify-end">
                  {(lockedForTier || unsupportedProvider) && (
                    <span
                      title={
                        lockedForTier
                          ? 'Requires Paid Intelligence tier (enforced server-side)'
                          : 'Fundamental provider not connected'
                      }
                      className="inline-flex items-center text-amber-400"
                    >
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                  )}
                  <button
                    type="button"
                    aria-label={`Remove filter ${def?.label ?? rule.field}`}
                    onClick={() => handleRemoveFilter(index)}
                    className="rounded p-1.5 text-[var(--ts-text-muted)] hover:bg-rose-500/10 hover:text-rose-400"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--ts-border-subtle)] pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <SecondaryButton
            size="sm"
            disabled={filters.length >= maxFiltersAllowed || catalog.length === 0}
            leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={handleAddFilter}
          >
            Add Filter
          </SecondaryButton>
          <SecondaryButton
            size="sm"
            disabled={filters.length === 0}
            onClick={onClearAll}
          >
            Clear All
          </SecondaryButton>
          <SecondaryButton
            size="sm"
            leftIcon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={onResetDefault}
          >
            Reset Default
          </SecondaryButton>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SecondaryButton
            size="sm"
            leftIcon={<BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={onOpenSaveModal}
          >
            Save Screen
          </SecondaryButton>
          <PrimaryButton
            size="sm"
            loading={running}
            leftIcon={<Play className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={onApply}
          >
            Apply Filters
          </PrimaryButton>
        </div>
      </div>
    </GlassCard>
  );
}
