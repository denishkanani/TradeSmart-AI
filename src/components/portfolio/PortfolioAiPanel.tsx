import React, { useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { PortfolioAiExplanationResponseDto } from '../../types/foundation';
import { GlassCard, PrimaryButton, TextInput } from '../ui';

interface PortfolioAiPanelProps {
  explanation: PortfolioAiExplanationResponseDto | null;
  loading: boolean;
  onGenerate: (focusPrompt?: string) => Promise<void>;
}

export function PortfolioAiPanel({
  explanation,
  loading,
  onGenerate,
}: PortfolioAiPanelProps) {
  const [focusPrompt, setFocusPrompt] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onGenerate(focusPrompt.trim() || undefined);
  };

  return (
    <GlassCard padding="md" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-white">
            Evidence-Grounded AI Portfolio Explanation
          </h3>
          <p className="text-xs text-[var(--ts-text-muted)]">
            Explains pre-computed deterministic metrics in plain educational language. Never alters numbers, never invents prices or transactions, and never gives Buy/Sell or rebalancing advice.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1">
          <TextInput
            label="Optional Educational Focus"
            placeholder="e.g., Explain sector concentration and TWR vs XIRR differences"
            value={focusPrompt}
            onChange={(e) => setFocusPrompt(e.target.value)}
          />
        </div>
        <PrimaryButton
          type="submit"
          size="md"
          loading={loading}
          leftIcon={<Sparkles className="h-4 w-4" aria-hidden="true" />}
        >
          Explain Portfolio Metrics
        </PrimaryButton>
      </form>

      {explanation && (
        <div className="space-y-4 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ts-text-muted)]">
            <span>
              Status: <strong className="text-slate-200">{explanation.status}</strong> · Provider:{' '}
              {explanation.providerId} ({explanation.modelId})
            </span>
            <span className="ts-tabular">
              Coverage: {explanation.evidenceSummary.dataCoveragePct.toFixed(0)}% ({explanation.evidenceSummary.pricedHoldingCount}/{explanation.evidenceSummary.holdingCount} priced)
            </span>
          </div>

          {explanation.status !== 'AVAILABLE' ? (
            <div className="space-y-2 text-slate-300">
              <p>{explanation.reason ?? 'AI portfolio explanation is currently unavailable.'}</p>
            </div>
          ) : (
            <div className="space-y-3">
              {explanation.summary && (
                <p className="leading-relaxed text-slate-100">{explanation.summary}</p>
              )}

              {explanation.performanceDrivers.length > 0 && (
                <div>
                  <h4 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-emerald-300">
                    Performance Drivers
                  </h4>
                  <ul className="list-disc space-y-1 pl-4 text-slate-200">
                    {explanation.performanceDrivers.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}

              {explanation.concentrationAndExposureNotes.length > 0 && (
                <div>
                  <h4 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-sky-300">
                    Concentration &amp; Exposure Observations
                  </h4>
                  <ul className="list-disc space-y-1 pl-4 text-slate-200">
                    {explanation.concentrationAndExposureNotes.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}

              {explanation.educationalTakeaways.length > 0 && (
                <div>
                  <h4 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-300">
                    Educational Takeaways
                  </h4>
                  <ul className="list-disc space-y-1 pl-4 text-slate-300">
                    {explanation.educationalTakeaways.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}

              {explanation.dataLimitationsAndCaveats.length > 0 && (
                <div>
                  <h4 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-amber-300">
                    Data Limitations &amp; Caveats
                  </h4>
                  <ul className="list-disc space-y-1 pl-4 text-amber-200/90">
                    {explanation.dataLimitationsAndCaveats.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {explanation.citedMetrics.length > 0 && (
            <div className="grid gap-2 border-t border-[var(--ts-border-subtle)] pt-3 sm:grid-cols-3">
              {explanation.citedMetrics.map((m) => (
                <div key={m.label}>
                  <div className="text-[10px] text-[var(--ts-text-muted)]">{m.label}</div>
                  <div className="font-medium text-white ts-tabular">{m.value}</div>
                </div>
              ))}
            </div>
          )}

          <p className="border-t border-[var(--ts-border-subtle)] pt-2 text-[11px] text-[var(--ts-text-subtle)]">
            {explanation.disclaimer}
          </p>
        </div>
      )}
    </GlassCard>
  );
}
