/**
 * @fileoverview Accessible risk classification badges (never color-only) and Phase 8 AI Risk Explanation panel.
 */

import React from 'react';
import {
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  HelpCircle,
  Info,
  ShieldAlert,
} from 'lucide-react';
import type {
  AiRiskExplanationBlockDto,
  ConcentrationRiskTierDto,
  TransparentRiskClassificationDto,
  VolatilityClassificationCodeDto,
} from '../../types/foundation';

const VOL_STYLE_MAP: Record<
  VolatilityClassificationCodeDto,
  { bg: string; text: string; border: string; icon: React.ReactNode }
> = {
  LOW_HISTORICAL_VOLATILITY: {
    bg: 'bg-emerald-50',
    text: 'text-emerald-800',
    border: 'border-emerald-200',
    icon: <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />,
  },
  MODERATE_HISTORICAL_VOLATILITY: {
    bg: 'bg-sky-50',
    text: 'text-sky-800',
    border: 'border-sky-200',
    icon: <Info className="h-4 w-4 shrink-0" aria-hidden="true" />,
  },
  HIGH_HISTORICAL_VOLATILITY: {
    bg: 'bg-amber-50',
    text: 'text-amber-900',
    border: 'border-amber-300',
    icon: <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />,
  },
  VERY_HIGH_HISTORICAL_VOLATILITY: {
    bg: 'bg-rose-50',
    text: 'text-rose-900',
    border: 'border-rose-300',
    icon: <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />,
  },
  INSUFFICIENT_DATA: {
    bg: 'bg-slate-100',
    text: 'text-slate-700',
    border: 'border-slate-300',
    icon: <HelpCircle className="h-4 w-4 shrink-0" aria-hidden="true" />,
  },
};

export const VolatilityClassificationCard: React.FC<{
  classification: TransparentRiskClassificationDto;
}> = ({ classification }) => {
  const style = VOL_STYLE_MAP[classification.code];
  return (
    <div className={`rounded-xl border p-4 ${style.bg} ${style.border}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className={`inline-flex items-center gap-2 font-semibold text-sm ${style.text}`}>
          {style.icon}
          <span>{classification.label}</span>
        </div>
        <span className="font-mono text-xs font-semibold text-slate-700">
          {classification.observedValuePct !== null
            ? `${classification.observedValuePct.toFixed(2)}% Annualized Vol (${classification.sampleReturnCount} returns)`
            : 'Insufficient Return Samples'}
        </span>
      </div>
      <p className="mt-2 text-xs text-slate-700">{classification.description}</p>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-600 font-mono">
        <span>Low: &lt;{classification.thresholds.lowMaxPct}%</span>
        <span>Moderate: {classification.thresholds.lowMaxPct}–{classification.thresholds.moderateMaxPct}%</span>
        <span>High: {classification.thresholds.moderateMaxPct}–{classification.thresholds.highMaxPct}%</span>
        <span>Very High: ≥{classification.thresholds.highMaxPct}%</span>
      </div>
      <p className="mt-1.5 text-[11px] text-slate-600">{classification.methodology}</p>
    </div>
  );
};

const CONC_STYLE_MAP: Record<ConcentrationRiskTierDto, { bg: string; text: string; border: string }> = {
  LOW_CONCENTRATION: { bg: 'bg-emerald-50', text: 'text-emerald-800', border: 'border-emerald-200' },
  MODERATE_CONCENTRATION: { bg: 'bg-sky-50', text: 'text-sky-800', border: 'border-sky-200' },
  HIGH_CONCENTRATION: { bg: 'bg-amber-50', text: 'text-amber-900', border: 'border-amber-300' },
  VERY_HIGH_CONCENTRATION: { bg: 'bg-rose-50', text: 'text-rose-900', border: 'border-rose-300' },
  UNAVAILABLE: { bg: 'bg-slate-100', text: 'text-slate-700', border: 'border-slate-300' },
};

export const ConcentrationTierBadge: React.FC<{
  tier: ConcentrationRiskTierDto;
  label: string;
}> = ({ tier, label }) => {
  const s = CONC_STYLE_MAP[tier];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold ${s.bg} ${s.text} ${s.border}`}
    >
      {tier === 'HIGH_CONCENTRATION' || tier === 'VERY_HIGH_CONCENTRATION' ? (
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      ) : (
        <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      )}
      <span>{label}</span>
    </span>
  );
};

export const AiRiskExplanationPanel: React.FC<{
  explanation: AiRiskExplanationBlockDto;
}> = ({ explanation }) => {
  if (explanation.status === 'NOT_REQUESTED') {
    return null;
  }

  return (
    <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-indigo-950">
          <BrainCircuit className="h-4 w-4 text-indigo-600" aria-hidden="true" />
          <span>AI Educational Risk Explanation</span>
        </div>
        <span className="rounded border border-indigo-200 bg-white px-2 py-0.5 text-[11px] font-mono text-indigo-800">
          Status: {explanation.status}
        </span>
      </div>

      {explanation.status === 'GENERATED' && explanation.summary ? (
        <div className="mt-3 space-y-3 text-xs text-slate-700">
          <p className="leading-relaxed text-slate-900">{explanation.summary}</p>
          {explanation.keyRiskDrivers.length > 0 && (
            <div>
              <h5 className="font-semibold text-slate-900">Key Validated Risk Drivers</h5>
              <ul className="mt-1 list-disc space-y-1 pl-4">
                {explanation.keyRiskDrivers.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          )}
          {explanation.educationalContext.length > 0 && (
            <div>
              <h5 className="font-semibold text-slate-900">Educational Context</h5>
              <ul className="mt-1 list-disc space-y-1 pl-4">
                {explanation.educationalContext.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          )}
          {explanation.limitations.length > 0 && (
            <div>
              <h5 className="font-semibold text-slate-900">Limitations Noted</h5>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-slate-600">
                {explanation.limitations.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2 border-t border-indigo-200/70 pt-2 text-[11px] text-slate-500">
            <span className="font-mono">
              Provider: {explanation.providerId} ({explanation.modelId})
            </span>
            {explanation.evidenceIdsUsed.length > 0 && (
              <span className="font-mono">
                Evidence: {explanation.evidenceIdsUsed.join(', ')}
              </span>
            )}
          </div>
        </div>
      ) : (
        <p className="mt-2 text-xs text-slate-700">
          {explanation.message ||
            'AI explanation was not generated. Deterministic risk calculations above remain complete and unaffected.'}
        </p>
      )}
    </div>
  );
};
