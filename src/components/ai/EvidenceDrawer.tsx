/**
 * @fileoverview Expandable Evidence & Data Provenance Inspector for Phase 8 AI Research.
 */

import { useState } from 'react';
import { ChevronDown, ChevronUp, Database, ShieldCheck } from 'lucide-react';
import type { EvidenceReferenceDto } from '../../types/foundation';

interface EvidenceDrawerProps {
  title?: string;
  evidenceSources: EvidenceReferenceDto[];
  defaultExpanded?: boolean;
}

function feedBadgeStyle(feedMode: string): string {
  switch (feedMode) {
    case 'LIVE':
      return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300';
    case 'DELAYED':
      return 'border-amber-500/40 bg-amber-500/15 text-amber-300';
    case 'HISTORICAL':
      return 'border-sky-500/40 bg-sky-500/15 text-sky-300';
    case 'CALCULATED':
      return 'border-indigo-500/40 bg-indigo-500/15 text-indigo-300';
    default:
      return 'border-slate-600 bg-slate-800/80 text-slate-300';
  }
}

export function EvidenceDrawer({
  title = 'Evidence & Verified Data Sources',
  evidenceSources,
  defaultExpanded = false,
}: EvidenceDrawerProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  return (
    <div className="rounded-xl border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)]">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-white/[0.02]"
        aria-expanded={expanded}
      >
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <span className="text-xs font-semibold text-white">{title}</span>
          <span className="ts-tabular rounded bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-[var(--ts-text-secondary)]">
            {evidenceSources.length} source{evidenceSources.length === 1 ? '' : 's'}
          </span>
        </div>
        {expanded ? (
          <ChevronUp className="h-4 w-4 text-[var(--ts-text-muted)]" aria-hidden="true" />
        ) : (
          <ChevronDown className="h-4 w-4 text-[var(--ts-text-muted)]" aria-hidden="true" />
        )}
      </button>

      {expanded && (
        <div className="border-t border-[var(--ts-border-subtle)] p-4">
          {evidenceSources.length === 0 ? (
            <p className="text-xs text-[var(--ts-text-muted)]">
              No verified external evidence items were available for this view.
            </p>
          ) : (
            <div className="grid gap-2.5 md:grid-cols-2">
              {evidenceSources.map((ev) => (
                <div
                  key={ev.evidenceId}
                  className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-surface)] p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="ts-tabular font-mono text-[11px] font-semibold text-sky-300">
                      {ev.evidenceId}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${feedBadgeStyle(ev.feedMode)}`}
                      >
                        {ev.feedMode}
                      </span>
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-[var(--ts-text-secondary)]">
                        {ev.freshness}
                      </span>
                    </div>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--ts-text-secondary)]">
                    {ev.summary}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-[var(--ts-text-muted)]">
                    <span className="inline-flex items-center gap-1">
                      <Database className="h-3 w-3" aria-hidden="true" />
                      {ev.sourceProvider}
                    </span>
                    <span>{ev.instrumentId}</span>
                    <span className="ts-tabular">Observed: {ev.observationTimestamp}</span>
                    {ev.candleDateRange && (
                      <span className="ts-tabular">
                        Candles: {ev.candleDateRange.from} → {ev.candleDateRange.to} (
                        {ev.candleDateRange.count})
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
