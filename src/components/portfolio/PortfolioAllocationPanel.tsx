import React from 'react';
import { AlertTriangle, ShieldAlert } from 'lucide-react';
import type { PortfolioExposureAnalysisDto } from '../../types/foundation';
import { formatInrAmount } from '../../utils/dashboardModel';
import { GlassCard, SecondaryButton } from '../ui';

interface PortfolioAllocationPanelProps {
  allocation: PortfolioExposureAnalysisDto;
  onOpenRiskAnalysis: () => void;
}

export function PortfolioAllocationPanel({
  allocation,
  onOpenRiskAnalysis,
}: PortfolioAllocationPanelProps) {
  const { concentration } = allocation;
  const hhiTone =
    concentration.concentrationTier === 'VERY_HIGH_CONCENTRATION'
      ? 'text-rose-400'
      : concentration.concentrationTier === 'HIGH_CONCENTRATION'
        ? 'text-amber-300'
        : concentration.concentrationTier === 'MODERATE_CONCENTRATION'
          ? 'text-sky-300'
          : 'text-emerald-400';

  return (
    <div className="space-y-5">
      {/* Concentration & Phase 9 Risk Bridge */}
      <GlassCard padding="md" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-white">
              Allocation, Concentration &amp; Portfolio Risk Summary
            </h3>
            <p className="text-xs text-[var(--ts-text-muted)]">
              Reuses Phase 9 Herfindahl-Hirschman Index (HHI) and exposure weights · Basis:{' '}
              {allocation.valuationBasis.replace(/_/g, ' ')}
            </p>
          </div>
          <SecondaryButton
            size="sm"
            leftIcon={<ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={onOpenRiskAnalysis}
          >
            Open Full Risk &amp; Stress Lab
          </SecondaryButton>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3">
            <div className="text-[11px] text-[var(--ts-text-muted)]">Largest Position</div>
            <div className="mt-1 text-sm font-semibold text-white ts-tabular">
              {concentration.largestHoldingSymbol ?? '—'}{' '}
              {concentration.largestHoldingPct !== null
                ? `(${concentration.largestHoldingPct.toFixed(1)}%)`
                : ''}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3">
            <div className="text-[11px] text-[var(--ts-text-muted)]">Top 5 Holdings Weight</div>
            <div className="mt-1 text-sm font-semibold text-white ts-tabular">
              {concentration.top5HoldingsPct !== null
                ? `${concentration.top5HoldingsPct.toFixed(1)}%`
                : '—'}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3">
            <div className="text-[11px] text-[var(--ts-text-muted)]">HHI Concentration</div>
            <div className={`mt-1 text-sm font-semibold ts-tabular ${hhiTone}`}>
              {concentration.hhiScore !== null ? concentration.hhiScore.toLocaleString('en-IN') : '—'} ·{' '}
              {concentration.concentrationLabel}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3">
            <div className="text-[11px] text-[var(--ts-text-muted)]">Effective Holdings / Coverage</div>
            <div className="mt-1 text-sm font-semibold text-white ts-tabular">
              {concentration.effectiveNumberOfHoldings !== null
                ? concentration.effectiveNumberOfHoldings.toFixed(2)
                : '—'}{' '}
              · {allocation.dataCoveragePct.toFixed(0)}% priced
            </div>
          </div>
        </div>

        <div className="grid gap-5 lg:grid-cols-2">
          {/* Sector Exposure */}
          <div className="space-y-2.5">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--ts-text-muted)]">
              Sector Allocation
            </h4>
            {allocation.sectorAllocations.length === 0 ? (
              <p className="text-xs text-[var(--ts-text-muted)]">No sector allocation available.</p>
            ) : (
              <div className="space-y-2">
                {allocation.sectorAllocations.map((sec) => (
                  <div key={sec.label} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-200">
                        {sec.label}
                        {!sec.verifiedClassification && (
                          <span className="ml-1.5 text-[11px] text-amber-300">(unclassified)</span>
                        )}
                      </span>
                      <span className="text-[var(--ts-text-muted)] ts-tabular">
                        {sec.allocationPct.toFixed(1)}% · {formatInrAmount(sec.investedAmountInr)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full rounded-full bg-emerald-500/80"
                        style={{ width: `${Math.min(100, Math.max(0, sec.allocationPct))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Exchange Exposure & Holding Weights */}
          <div className="space-y-4">
            <div className="space-y-2.5">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--ts-text-muted)]">
                Exchange Allocation (NSE vs BSE)
              </h4>
              <div className="space-y-2">
                {allocation.exchangeAllocations.map((ex) => (
                  <div key={ex.label} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-200">
                        {ex.label} ({ex.holdingCount} holding{ex.holdingCount === 1 ? '' : 's'})
                      </span>
                      <span className="text-[var(--ts-text-muted)] ts-tabular">
                        {ex.allocationPct.toFixed(1)}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full rounded-full bg-sky-400/80"
                        style={{ width: `${Math.min(100, Math.max(0, ex.allocationPct))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {allocation.missingPriceHoldings.length > 0 && (
              <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-200">
                <div className="flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Missing Verified Quotes ({allocation.missingPriceHoldings.length} holding
                  {allocation.missingPriceHoldings.length === 1 ? '' : 's'})
                </div>
                <p className="mt-1 text-[11px] text-amber-100/90">
                  {allocation.missingPriceHoldings.map((m) => `${m.exchange}:${m.symbol}`).join(', ')} —{' '}
                  {allocation.unpricedExposurePctOfInvested.toFixed(1)}% of invested cost falls back to cost-basis weights rather than fabricating prices.
                </p>
              </div>
            )}
          </div>
        </div>
      </GlassCard>
    </div>
  );
}
