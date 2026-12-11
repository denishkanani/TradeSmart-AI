/**
 * @fileoverview Accessible Correlation Matrix table with numeric + text-tier labels (never color alone).
 */

import React from 'react';
import { AlertTriangle, Grid3X3, Lock } from 'lucide-react';
import type { CorrelationMatrixResultDto } from '../../types/foundation';

function cellAppearance(val: number | null, isDiagonal: boolean): { cls: string; tag: string } {
  if (val === null) {
    return { cls: 'bg-slate-50 text-slate-400', tag: 'N/A' };
  }
  if (isDiagonal) {
    return { cls: 'bg-slate-100 text-slate-600 font-semibold', tag: 'Self' };
  }
  if (val >= 0.7) return { cls: 'bg-rose-100 text-rose-900 font-semibold', tag: 'Strong +' };
  if (val >= 0.35) return { cls: 'bg-amber-50 text-amber-900', tag: 'Mod +' };
  if (val <= -0.7) return { cls: 'bg-emerald-100 text-emerald-900 font-semibold', tag: 'Strong -' };
  if (val <= -0.35) return { cls: 'bg-teal-50 text-teal-900', tag: 'Mod -' };
  return { cls: 'bg-white text-slate-700', tag: 'Low' };
}

export const CorrelationMatrixView: React.FC<{
  correlation: CorrelationMatrixResultDto;
  onUpgradeClick?: () => void;
}> = ({ correlation, onUpgradeClick }) => {
  if (correlation.status === 'TIER_RESTRICTED') {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-5">
        <div className="flex items-center gap-2 text-sm font-semibold text-amber-950">
          <Lock className="h-4 w-4 text-amber-700" aria-hidden="true" />
          <span>Correlation Matrix Requires Paid Tier</span>
        </div>
        <p className="mt-2 text-xs text-slate-700">
          {correlation.limitations[0] ||
            'Full multi-instrument Pearson correlation matrices and correlated cluster detection are available on the Paid Intelligence tier.'}
        </p>
        {onUpgradeClick && (
          <button
            type="button"
            onClick={onUpgradeClick}
            className="mt-3 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
          >
            View Plans &amp; Upgrade
          </button>
        )}
      </div>
    );
  }

  if (correlation.status === 'INSUFFICIENT_DATA') {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <AlertTriangle className="h-4 w-4 text-amber-600" aria-hidden="true" />
          <span>Correlation Matrix Unavailable — Insufficient Aligned History</span>
        </div>
        <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-slate-600">
          {correlation.limitations.map((msg, i) => (
            <li key={i}>{msg}</li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Grid3X3 className="h-4 w-4 text-indigo-600" aria-hidden="true" />
            <span>Historical Return Correlation Matrix</span>
          </div>
          <div className="flex flex-wrap gap-3 text-xs font-mono text-slate-600">
            <span>Aligned Days: {correlation.alignedTradingDays}</span>
            <span>
              Avg Pairwise r:{' '}
              <strong>
                {correlation.averagePairwiseCorrelation !== null
                  ? correlation.averagePairwiseCorrelation.toFixed(2)
                  : 'N/A'}
              </strong>
            </span>
          </div>
        </div>

        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[420px] border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50">
                <th className="p-2 text-left font-semibold text-slate-700">Instrument</th>
                {correlation.instruments.map((inst) => (
                  <th
                    key={inst.instrumentId}
                    className="p-2 text-center font-mono font-semibold text-slate-700"
                  >
                    {inst.symbol}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {correlation.instruments.map((rowInst, rIdx) => (
                <tr key={rowInst.instrumentId} className="border-b border-slate-100">
                  <td className="p-2 font-mono font-semibold text-slate-800 whitespace-nowrap">
                    {rowInst.exchange}:{rowInst.symbol}
                  </td>
                  {correlation.instruments.map((colInst, cIdx) => {
                    const val = correlation.matrix[rIdx]?.[cIdx] ?? null;
                    const { cls, tag } = cellAppearance(val, rIdx === cIdx);
                    return (
                      <td
                        key={`${rowInst.instrumentId}-${colInst.instrumentId}`}
                        className={`border border-slate-100 p-2 text-center ${cls}`}
                      >
                        <div className="font-mono text-xs">
                          {val !== null ? (val >= 0 ? `+${val.toFixed(2)}` : val.toFixed(2)) : '—'}
                        </div>
                        <div className="text-[10px] opacity-80">{tag}</div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
            Highly Correlated Pairs (r ≥ +0.70)
          </h4>
          {correlation.highCorrelationPairs.length === 0 ? (
            <p className="mt-2 text-xs text-slate-500">
              No instrument pairs exceeded the +0.70 strong positive correlation threshold in this window.
            </p>
          ) : (
            <ul className="mt-2 space-y-1.5 text-xs">
              {correlation.highCorrelationPairs.map((pair) => (
                <li
                  key={`${pair.instrumentA}-${pair.instrumentB}`}
                  className="flex items-center justify-between rounded-lg bg-rose-50/70 px-2.5 py-1.5"
                >
                  <span className="font-mono font-medium text-slate-800">
                    {pair.instrumentA} ↔ {pair.instrumentB}
                  </span>
                  <span className="font-mono font-semibold text-rose-800">
                    +{pair.correlation.toFixed(2)} ({pair.alignedObservations}d)
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
            Correlated Clusters &amp; Diversifiers
          </h4>
          {correlation.correlatedClusters.length > 0 ? (
            <ul className="mt-2 space-y-1.5 text-xs text-slate-700">
              {correlation.correlatedClusters.map((c) => (
                <li key={c.clusterId} className="rounded-lg bg-amber-50/70 p-2">
                  <div className="font-mono font-semibold text-amber-950">
                    {c.instruments.join(' · ')}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-600">{c.description}</div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-xs text-slate-500">
              No dense high-correlation clusters (r ≥ +0.70) detected.
            </p>
          )}
          {correlation.negativeCorrelationPairs.length > 0 && (
            <div className="mt-3 border-t border-slate-100 pt-2">
              <div className="text-[11px] font-semibold text-emerald-800">
                Inverse Historical Relationships (r ≤ -0.35)
              </div>
              <ul className="mt-1 space-y-1 text-xs">
                {correlation.negativeCorrelationPairs.slice(0, 3).map((pair) => (
                  <li
                    key={`${pair.instrumentA}-${pair.instrumentB}`}
                    className="flex items-center justify-between font-mono text-emerald-900"
                  >
                    <span>
                      {pair.instrumentA} ↔ {pair.instrumentB}
                    </span>
                    <span>{pair.correlation.toFixed(2)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-600">
        {correlation.limitations.map((lim, idx) => (
          <p key={idx} className={idx > 0 ? 'mt-1' : undefined}>
            • {lim}
          </p>
        ))}
      </div>
    </div>
  );
};
