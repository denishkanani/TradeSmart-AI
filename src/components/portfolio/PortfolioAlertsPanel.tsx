import React, { useState } from 'react';
import { Bell, CheckCircle2, Play, Plus, Trash2 } from 'lucide-react';
import type {
  ExchangeCode,
  PortfolioAlertEventDto,
  PortfolioAlertRuleDto,
  PortfolioAlertTypeDto,
} from '../../types/foundation';
import { formatIstTimestamp } from '../../utils/marketStatus';
import {
  EmptyState,
  GlassCard,
  PrimaryButton,
  SecondaryButton,
  Select,
  TextInput,
} from '../ui';

interface PortfolioAlertsPanelProps {
  rules: PortfolioAlertRuleDto[];
  events: PortfolioAlertEventDto[];
  quota: { limit: number; remaining: number } | null;
  evaluating: boolean;
  lastEvalSummary: string | null;
  onCreateRule: (input: {
    alertType: PortfolioAlertTypeDto;
    exchange?: ExchangeCode | null;
    symbol?: string | null;
    thresholdValue: number;
    cooldownMinutes?: number;
    notes?: string;
  }) => Promise<void>;
  onToggleRule: (ruleId: string, isActive: boolean) => Promise<void>;
  onDeleteRule: (ruleId: string) => Promise<void>;
  onEvaluateNow: () => Promise<void>;
}

const ALERT_TYPE_LABELS: Record<PortfolioAlertTypeDto, string> = {
  HOLDING_PCT_MOVE: 'Holding % Daily Move',
  HOLDING_PRICE_ABOVE: 'Holding Price Above (INR)',
  HOLDING_PRICE_BELOW: 'Holding Price Below (INR)',
  PORTFOLIO_VALUE_CHANGE_PCT: 'Portfolio Value Change (%)',
  CONCENTRATION_THRESHOLD: 'Single-Holding Concentration (%)',
  DATA_STALE_OR_UNAVAILABLE: 'Stale / Missing Data Count',
};

const HOLDING_SCOPED = new Set<PortfolioAlertTypeDto>([
  'HOLDING_PCT_MOVE',
  'HOLDING_PRICE_ABOVE',
  'HOLDING_PRICE_BELOW',
]);

export function PortfolioAlertsPanel({
  rules,
  events,
  quota,
  evaluating,
  lastEvalSummary,
  onCreateRule,
  onToggleRule,
  onDeleteRule,
  onEvaluateNow,
}: PortfolioAlertsPanelProps) {
  const [alertType, setAlertType] = useState<PortfolioAlertTypeDto>('CONCENTRATION_THRESHOLD');
  const [exchange, setExchange] = useState<ExchangeCode>('NSE');
  const [symbol, setSymbol] = useState('');
  const [thresholdValue, setThresholdValue] = useState('25');
  const [cooldownMinutes, setCooldownMinutes] = useState('60');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const needsInstrument = HOLDING_SCOPED.has(alertType);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      await onCreateRule({
        alertType,
        exchange: needsInstrument ? exchange : null,
        symbol: needsInstrument ? symbol.trim().toUpperCase() : null,
        thresholdValue: Number(thresholdValue),
        cooldownMinutes: Number(cooldownMinutes) || 60,
        notes: notes.trim(),
      });
      setSymbol('');
      setNotes('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save alert rule.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <GlassCard padding="md" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-white">
              Informational Portfolio Monitoring &amp; Alert Rules
            </h3>
            <p className="text-xs text-[var(--ts-text-muted)]">
              Alerts are purely informational and deduplicated by cooldown window. They never trigger trades or brokerage orders.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {quota && (
              <span className="text-xs text-[var(--ts-text-muted)] ts-tabular">
                {rules.length} / {quota.limit} rules
              </span>
            )}
            <SecondaryButton
              size="sm"
              loading={evaluating}
              leftIcon={<Play className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() => void onEvaluateNow()}
            >
              Evaluate Rules Now
            </SecondaryButton>
          </div>
        </div>

        {lastEvalSummary && (
          <div className="flex items-center gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 p-2.5 text-xs text-emerald-200">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{lastEvalSummary}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3.5 text-xs">
          {formError && (
            <div className="rounded border border-rose-500/40 bg-rose-500/10 p-2 text-rose-200">
              {formError}
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Select
              label="Alert Condition"
              value={alertType}
              onChange={(v) => setAlertType(v as PortfolioAlertTypeDto)}
              options={Object.entries(ALERT_TYPE_LABELS).map(([value, label]) => ({
                value,
                label,
              }))}
            />
            {needsInstrument && (
              <>
                <TextInput
                  label="Ticker Symbol"
                  placeholder="e.g., TCS"
                  required
                  value={symbol}
                  onChange={(e) => setSymbol(e.target.value)}
                />
                <Select
                  label="Exchange"
                  value={exchange}
                  onChange={(v) => setExchange(v as ExchangeCode)}
                  options={[
                    { value: 'NSE', label: 'NSE' },
                    { value: 'BSE', label: 'BSE' },
                  ]}
                />
              </>
            )}
            <TextInput
              label="Threshold Value"
              type="number"
              min="0.1"
              step="any"
              required
              value={thresholdValue}
              onChange={(e) => setThresholdValue(e.target.value)}
            />
            <TextInput
              label="Cooldown (Minutes)"
              type="number"
              min="1"
              max="10080"
              required
              value={cooldownMinutes}
              onChange={(e) => setCooldownMinutes(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <TextInput
                label="Memo (Optional)"
                placeholder="e.g., Monitor single-stock concentration above 25%"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
            <PrimaryButton
              type="submit"
              size="sm"
              loading={saving}
              leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Add Alert Rule
            </PrimaryButton>
          </div>
        </form>

        {/* Active Rules List */}
        {rules.length === 0 ? (
          <EmptyState
            icon={<Bell className="h-5 w-5" aria-hidden="true" />}
            title="No alert rules configured"
            description="Create an informational threshold rule above and run Evaluate Rules Now to check current holdings."
          />
        ) : (
          <div className="divide-y divide-[var(--ts-border-subtle)] rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)]">
            {rules.map((r) => (
              <div
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="font-semibold text-white">
                    {ALERT_TYPE_LABELS[r.alertType]}
                    {r.symbol ? ` · ${r.exchange}:${r.symbol}` : ''} · Threshold:{' '}
                    <span className="text-emerald-300 ts-tabular">{r.thresholdValue}</span>
                  </div>
                  <div className="text-[11px] text-[var(--ts-text-muted)]">
                    Cooldown: {r.cooldownMinutes}m · Status: {r.isActive ? 'Active' : 'Paused'}
                    {r.lastTriggeredAt
                      ? ` · Last triggered: ${formatIstTimestamp(r.lastTriggeredAt)}`
                      : ''}
                    {r.notes ? ` · ${r.notes}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void onToggleRule(r.id, !r.isActive)}
                    className="rounded border border-[var(--ts-border-subtle)] px-2 py-1 text-[11px] text-[var(--ts-text-secondary)] hover:text-white"
                  >
                    {r.isActive ? 'Pause' : 'Resume'}
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete alert rule ${ALERT_TYPE_LABELS[r.alertType]}`}
                    onClick={() => void onDeleteRule(r.id)}
                    className="rounded p-1 text-[var(--ts-text-muted)] hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </GlassCard>

      {/* Triggered Alert History */}
      <GlassCard padding="md" className="space-y-3">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--ts-text-muted)]">
          Triggered Informational Alert Events ({events.length})
        </h4>
        {events.length === 0 ? (
          <p className="text-xs text-[var(--ts-text-muted)]">
            No alert events have triggered yet for this portfolio.
          </p>
        ) : (
          <div className="space-y-2">
            {events.map((ev) => (
              <div
                key={ev.id}
                className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`font-semibold ${
                      ev.severity === 'WARNING' ? 'text-amber-300' : 'text-emerald-300'
                    }`}
                  >
                    [{ev.severity}] {ev.title}
                  </span>
                  <span className="text-[11px] text-[var(--ts-text-muted)] ts-tabular">
                    {formatIstTimestamp(ev.triggeredAt)} · Feed: {ev.dataFreshness}
                  </span>
                </div>
                <p className="mt-1 text-[var(--ts-text-secondary)]">{ev.message}</p>
              </div>
            ))}
          </div>
        )}
      </GlassCard>
    </div>
  );
}
