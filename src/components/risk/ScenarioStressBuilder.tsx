/**
 * @fileoverview Interactive Hypothetical Scenario Stress Testing Builder & Results Panel (Phase 9).
 * Always displays prominent "HYPOTHETICAL SCENARIO — NOT A FORECAST." banner and bounded shock inputs.
 */

import React, { useState } from 'react';
import { AlertTriangle, FlaskConical, Plus, Trash2 } from 'lucide-react';
import type {
  PortfolioTrackerWithSummaryDto,
  ScenarioShockInputDto,
  ScenarioStressReportDto,
  ScenarioTypeDto,
} from '../../types/foundation';
import { AiRiskExplanationPanel } from './RiskClassificationBadge';

interface ScenarioStressBuilderProps {
  portfolios: PortfolioTrackerWithSummaryDto[];
  selectedPortfolioId: string;
  onSelectPortfolio: (id: string) => void;
  minShockPct: number;
  maxShockPct: number;
  maxShocksAllowed: number;
  loading: boolean;
  error: string | null;
  report: ScenarioStressReportDto | null;
  onRunScenario: (params: {
    portfolioId: string;
    scenarioType: ScenarioTypeDto;
    scenarioName?: string;
    shocks: ScenarioShockInputDto[];
    volatilityMultiplier?: number;
    includeAiExplanation: boolean;
    saveToHistory: boolean;
  }) => void;
}

export const ScenarioStressBuilder: React.FC<ScenarioStressBuilderProps> = ({
  portfolios,
  selectedPortfolioId,
  onSelectPortfolio,
  minShockPct,
  maxShockPct,
  maxShocksAllowed,
  loading,
  error,
  report,
  onRunScenario,
}) => {
  const [scenarioType, setScenarioType] = useState<ScenarioTypeDto>('BROAD_MARKET_DECLINE');
  const [scenarioName, setScenarioName] = useState('Broad Market -10% Stress Test');
  const [shocks, setShocks] = useState<ScenarioShockInputDto[]>([
    { targetType: 'ALL', shockPct: -10 },
  ]);
  const [volatilityMultiplier, setVolatilityMultiplier] = useState(1.5);
  const [includeAi, setIncludeAi] = useState(false);
  const [saveToHistory, setSaveToHistory] = useState(true);

  const applyPreset = (
    type: ScenarioTypeDto,
    name: string,
    presetShocks: ScenarioShockInputDto[],
    volMult = 1.5,
  ) => {
    setScenarioType(type);
    setScenarioName(name);
    setShocks(presetShocks);
    setVolatilityMultiplier(volMult);
  };

  const addShockRow = () => {
    if (shocks.length >= maxShocksAllowed) return;
    setShocks([...shocks, { targetType: 'HOLDING', targetKey: '', shockPct: -15 }]);
  };

  const updateShockRow = (idx: number, patch: Partial<ScenarioShockInputDto>) => {
    setShocks((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  const removeShockRow = (idx: number) => {
    if (shocks.length <= 1) return;
    setShocks((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPortfolioId) return;
    onRunScenario({
      portfolioId: selectedPortfolioId,
      scenarioType,
      scenarioName: scenarioName.trim() || undefined,
      shocks,
      volatilityMultiplier: scenarioType === 'VOLATILITY_EXPANSION' ? volatilityMultiplier : undefined,
      includeAiExplanation: includeAi,
      saveToHistory,
    });
  };

  return (
    <div className="space-y-5">
      <div
        className="flex items-start gap-2.5 rounded-xl border-2 border-amber-400 bg-amber-50 px-4 py-3 text-xs text-amber-950"
        role="note"
      >
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
        <div>
          <p className="font-bold tracking-wide uppercase">
            HYPOTHETICAL SCENARIO — NOT A FORECAST.
          </p>
          <p className="mt-0.5 text-amber-900">
            Stress scenarios evaluate deterministic arithmetic under user-supplied price shocks ({minShockPct}% to +{maxShockPct}%). They do not predict market events or advise trades.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-600">Quick Presets:</span>
          <button
            type="button"
            onClick={() =>
              applyPreset('BROAD_MARKET_DECLINE', 'Broad Market -10% Pullback', [
                { targetType: 'ALL', shockPct: -10 },
              ])
            }
            className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            Market -10%
          </button>
          <button
            type="button"
            onClick={() =>
              applyPreset('BROAD_MARKET_DECLINE', 'Severe Market -20% Drawdown', [
                { targetType: 'ALL', shockPct: -20 },
              ])
            }
            className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            Market -20%
          </button>
          <button
            type="button"
            onClick={() =>
              applyPreset('CONCENTRATION_STRESS', 'Largest Holding -25% Stress', [
                { targetType: 'ALL', shockPct: -25 },
              ])
            }
            className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            Top Holding -25%
          </button>
          <button
            type="button"
            onClick={() =>
              applyPreset(
                'VOLATILITY_EXPANSION',
                '1.5x Volatility Expansion (-8% Shock)',
                [{ targetType: 'ALL', shockPct: -8 }],
                1.5,
              )
            }
            className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            1.5x Vol Expansion
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700">Tracked Portfolio</label>
            <select
              value={selectedPortfolioId}
              onChange={(e) => onSelectPortfolio(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
              disabled={portfolios.length === 0}
            >
              {portfolios.length === 0 ? (
                <option value="">No tracked portfolios</option>
              ) : (
                portfolios.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.holdingsCount} holdings)
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">Scenario Type</label>
            <select
              value={scenarioType}
              onChange={(e) => setScenarioType(e.target.value as ScenarioTypeDto)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
            >
              <option value="BROAD_MARKET_DECLINE">Broad Market Decline / Shock</option>
              <option value="SECTOR_DECLINE">Sector-Specific Decline</option>
              <option value="INDIVIDUAL_HOLDING_SHOCK">Individual Holding Shock</option>
              <option value="CONCENTRATION_STRESS">Top-Holding Concentration Stress</option>
              <option value="MULTI_HOLDING_SHOCK">Multi-Holding Custom Shock</option>
              <option value="VOLATILITY_EXPANSION">Volatility Expansion Preview</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">Scenario Label</label>
            <input
              type="text"
              value={scenarioName}
              onChange={(e) => setScenarioName(e.target.value)}
              maxLength={120}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
              placeholder="e.g., IT Sector -15% Stress"
            />
          </div>
        </div>

        {scenarioType === 'VOLATILITY_EXPANSION' && (
          <div className="max-w-xs">
            <label className="block text-xs font-semibold text-slate-700">
              Hypothetical Volatility Multiplier (1.1x – 3.0x)
            </label>
            <input
              type="number"
              min={1.1}
              max={3.0}
              step={0.1}
              value={volatilityMultiplier}
              onChange={(e) => setVolatilityMultiplier(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900"
            />
          </div>
        )}

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700">
              Hypothetical Shock Parameters ({shocks.length}/{maxShocksAllowed} allowed)
            </span>
            <button
              type="button"
              onClick={addShockRow}
              disabled={shocks.length >= maxShocksAllowed}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add Shock
            </button>
          </div>

          {shocks.map((shock, idx) => (
            <div key={idx} className="grid grid-cols-1 gap-2 rounded-lg bg-slate-50 p-2.5 sm:grid-cols-12">
              <div className="sm:col-span-3">
                <select
                  value={shock.targetType}
                  onChange={(e) =>
                    updateShockRow(idx, {
                      targetType: e.target.value as ScenarioShockInputDto['targetType'],
                      targetKey: e.target.value === 'ALL' ? undefined : shock.targetKey ?? '',
                    })
                  }
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="ALL">All Priced Holdings</option>
                  <option value="SECTOR">Specific Sector</option>
                  <option value="HOLDING">Specific Symbol</option>
                </select>
              </div>
              <div className="sm:col-span-5">
                <input
                  type="text"
                  disabled={shock.targetType === 'ALL'}
                  value={shock.targetKey ?? ''}
                  onChange={(e) => updateShockRow(idx, { targetKey: e.target.value })}
                  placeholder={
                    shock.targetType === 'SECTOR'
                      ? 'Sector name (e.g. Information Technology)'
                      : shock.targetType === 'HOLDING'
                        ? 'Symbol (e.g. NSE:TCS or TCS)'
                        : 'Applies across portfolio'
                  }
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100 disabled:text-slate-400"
                />
              </div>
              <div className="sm:col-span-3">
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    min={minShockPct}
                    max={maxShockPct}
                    step={0.5}
                    value={shock.shockPct}
                    onChange={(e) => updateShockRow(idx, { shockPct: Number(e.target.value) })}
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                  />
                  <span className="text-xs font-mono text-slate-500">%</span>
                </div>
              </div>
              <div className="flex items-center justify-end sm:col-span-1">
                <button
                  type="button"
                  onClick={() => removeShockRow(idx)}
                  disabled={shocks.length <= 1}
                  aria-label={`Remove shock ${idx + 1}`}
                  className="rounded p-1 text-slate-500 hover:bg-slate-200 disabled:opacity-40"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={includeAi}
                onChange={(e) => setIncludeAi(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>Include AI Educational Explanation</span>
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={saveToHistory}
                onChange={(e) => setSaveToHistory(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>Save to Risk History</span>
            </label>
          </div>

          <button
            type="submit"
            disabled={loading || !selectedPortfolioId}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <FlaskConical className="h-4 w-4" aria-hidden="true" />
            <span>{loading ? 'Running Stress Scenario...' : 'Run Hypothetical Stress Test'}</span>
          </button>
        </div>

        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {error}
          </div>
        )}
      </form>

      {report && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <span className="inline-block rounded bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                  {report.hypotheticalBanner}
                </span>
                <h4 className="mt-1 text-base font-semibold text-slate-900">{report.scenarioName}</h4>
              </div>
              <span className="text-xs text-slate-500 font-mono">
                Portfolio: {report.portfolioName}
              </span>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg bg-slate-50 p-3">
                <div className="text-[11px] font-medium text-slate-500">Base Valued Portfolio</div>
                <div className="mt-1 font-mono text-base font-bold text-slate-900">
                  ₹{report.summary.baseValuedPortfolioInr.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <div className="text-[11px] font-medium text-slate-500">Hypothetical Stressed Value</div>
                <div className="mt-1 font-mono text-base font-bold text-slate-900">
                  ₹{report.summary.stressedValuedPortfolioInr.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                </div>
              </div>
              <div className="rounded-lg bg-rose-50/70 p-3">
                <div className="text-[11px] font-medium text-rose-800">Hypothetical INR Impact</div>
                <div className="mt-1 font-mono text-base font-bold text-rose-900">
                  {report.summary.totalImpactInr >= 0 ? '+' : ''}
                  ₹{report.summary.totalImpactInr.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                </div>
              </div>
              <div className="rounded-lg bg-rose-50/70 p-3">
                <div className="text-[11px] font-medium text-rose-800">Hypothetical % Change</div>
                <div className="mt-1 font-mono text-base font-bold text-rose-900">
                  {report.summary.totalImpactPct !== null
                    ? `${report.summary.totalImpactPct >= 0 ? '+' : ''}${report.summary.totalImpactPct.toFixed(2)}%`
                    : 'N/A'}
                </div>
              </div>
            </div>

            {report.volatilityExpansionPreview && (
              <div className="mt-3 rounded-lg border border-indigo-200 bg-indigo-50/60 p-3 text-xs text-indigo-950">
                <strong>Volatility Expansion Preview ({report.volatilityExpansionPreview.multiplier}x):</strong>{' '}
                {report.volatilityExpansionPreview.note}
              </div>
            )}

            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[600px] border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="p-2 text-left">Instrument</th>
                    <th className="p-2 text-left">Sector</th>
                    <th className="p-2 text-right">Shock %</th>
                    <th className="p-2 text-right">Base Value</th>
                    <th className="p-2 text-right">Stressed Value</th>
                    <th className="p-2 text-right">INR Impact</th>
                    <th className="p-2 text-right">Share of Impact</th>
                  </tr>
                </thead>
                <tbody>
                  {report.holdingImpacts.map((row) => (
                    <tr key={row.holdingId} className="border-b border-slate-100">
                      <td className="p-2 font-mono font-semibold text-slate-900">{row.instrumentId}</td>
                      <td className="p-2 text-slate-600">{row.sector}</td>
                      <td className="p-2 text-right font-mono">
                        {row.assumedShockPct >= 0 ? `+${row.assumedShockPct.toFixed(2)}%` : `${row.assumedShockPct.toFixed(2)}%`}
                      </td>
                      <td className="p-2 text-right font-mono">₹{row.baseValueInr.toLocaleString('en-IN')}</td>
                      <td className="p-2 text-right font-mono">₹{row.stressedValueInr.toLocaleString('en-IN')}</td>
                      <td className="p-2 text-right font-mono font-semibold text-rose-800">
                        {row.impactInr >= 0 ? '+' : ''}₹{row.impactInr.toLocaleString('en-IN')}
                      </td>
                      <td className="p-2 text-right font-mono text-slate-600">
                        {row.contributionToPortfolioImpactPct !== null
                          ? `${row.contributionToPortfolioImpactPct.toFixed(1)}%`
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {report.unpricedHoldingsExcluded.length > 0 && (
              <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <strong>Excluded Unpriced Holdings ({report.unpricedHoldingsExcluded.length}):</strong>{' '}
                {report.unpricedHoldingsExcluded.map((u) => u.instrumentId).join(', ')} — excluded because verified market prices were unavailable.
              </div>
            )}
          </div>

          <AiRiskExplanationPanel explanation={report.aiExplanation} />
        </div>
      )}
    </div>
  );
};
