/**
 * @fileoverview 16-Section Evidence-Grounded Stock Research Report Renderer (Phase 8).
 */

import {
  AlertTriangle,
  CandlestickChart,
  CheckCircle2,
  Clock,
  Info,
  ShieldAlert,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type {
  ExchangeCode,
  StockResearchReportDto,
  StockResearchSectionBlockDto,
} from '../../types/foundation';
import { GlassCard } from '../ui/GlassCard';
import { EvidenceDrawer } from './EvidenceDrawer';

function fmtInr(v: number | null): string {
  if (v === null || !Number.isFinite(v)) return 'Unavailable';
  return `₹${v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtNum(v: number | null, suffix = ''): string {
  if (v === null || !Number.isFinite(v)) return 'Unavailable';
  return `${v.toLocaleString('en-IN', { maximumFractionDigits: 2 })}${suffix}`;
}

function SectionCard({
  number,
  title,
  block,
}: {
  number: string;
  title: string;
  block: StockResearchSectionBlockDto;
}) {
  const statusColor =
    block.status === 'AVAILABLE'
      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
      : 'border-amber-500/30 bg-amber-500/10 text-amber-300';

  return (
    <GlassCard padding="md" className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-white">
          <span className="mr-1.5 text-[var(--ts-text-muted)]">{number}.</span>
          {title}
        </h3>
        <span className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${statusColor}`}>
          {block.status.replace(/_/g, ' ')}
        </span>
      </div>
      <p className="text-xs leading-relaxed text-[var(--ts-text-secondary)]">{block.summary}</p>
      {block.keyPoints.length > 0 && (
        <ul className="list-disc space-y-1 pl-4 text-xs text-slate-200/90">
          {block.keyPoints.map((pt, idx) => (
            <li key={idx}>{pt}</li>
          ))}
        </ul>
      )}
      {block.evidenceIds.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-1">
          {block.evidenceIds.map((evId) => (
            <span
              key={evId}
              className="rounded bg-slate-800/90 px-1.5 py-0.5 font-mono text-[10px] text-sky-300"
            >
              {evId}
            </span>
          ))}
        </div>
      )}
    </GlassCard>
  );
}

export function StockResearchReportView({
  report,
  onOpenStockChart,
}: {
  report: StockResearchReportDto;
  onOpenStockChart: (exchange: ExchangeCode, symbol: string) => void;
}) {
  const snap = report.currentDataSnapshot;
  const tech = report.technicalIndicatorSummary.metrics;
  const fund = report.fundamentalOverview;

  return (
    <div className="space-y-4">
      {/* Section 1: Company & Instrument Overview + Meta */}
      <GlassCard padding="md" className="space-y-3 border-emerald-500/30">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Sparkles className="h-4 w-4 text-emerald-400" aria-hidden="true" />
              <h2 className="text-base font-bold text-white">
                {report.companyOverview.companyName}
              </h2>
              <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-xs font-semibold text-sky-300">
                {report.companyOverview.exchange}:{report.companyOverview.symbol}
              </span>
              <span className="rounded border border-indigo-500/40 bg-indigo-500/15 px-2 py-0.5 text-[10px] font-semibold text-indigo-200">
                {report.depth} RESEARCH
              </span>
              {report.providerMeta.cached && (
                <span className="rounded border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] text-sky-300">
                  Cached
                </span>
              )}
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[var(--ts-text-secondary)]">
              <strong className="text-slate-200">1. Overview:</strong>{' '}
              {report.companyOverview.overviewText}
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              onOpenStockChart(report.companyOverview.exchange, report.companyOverview.symbol)
            }
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
          >
            <CandlestickChart className="h-3.5 w-3.5" aria-hidden="true" />
            Open Chart
          </button>
        </div>

        {/* Section 2: Current Data Snapshot */}
        <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3.5">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="font-semibold text-white">2. Current Verified Data Snapshot</span>
            <div className="flex flex-wrap items-center gap-2 text-[var(--ts-text-muted)]">
              <span className="rounded border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 font-semibold text-sky-300">
                {snap.feedMode}
              </span>
              <span>{snap.freshness}</span>
              {snap.sourceName && <span>Source: {snap.sourceName}</span>}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {[
              { label: 'Last Price', value: fmtInr(snap.lastPriceInr) },
              {
                label: 'Change %',
                value:
                  snap.changePercent !== null
                    ? `${snap.changePercent >= 0 ? '+' : ''}${snap.changePercent.toFixed(2)}%`
                    : 'Unavailable',
              },
              { label: 'Day High / Low', value: `${fmtInr(snap.highInr)} / ${fmtInr(snap.lowInr)}` },
              { label: 'Volume', value: fmtNum(snap.volume) },
              { label: '52W High', value: fmtInr(snap.high52WeekInr) },
              { label: '52W Low', value: fmtInr(snap.low52WeekInr) },
            ].map((cell) => (
              <div key={cell.label}>
                <p className="text-[10px] uppercase tracking-wide text-[var(--ts-text-muted)]">
                  {cell.label}
                </p>
                <p className="ts-tabular mt-0.5 text-xs font-semibold text-white">{cell.value}</p>
              </div>
            ))}
          </div>
        </div>
      </GlassCard>

      {/* Sections 3, 4, 5, 6: Price/Trend, Technicals, Momentum, Volume */}
      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard number="3" title="Price & Trend Analysis" block={report.priceAndTrendAnalysis} />
        <GlassCard padding="md" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-white">
              <span className="mr-1.5 text-[var(--ts-text-muted)]">4.</span>
              Technical Indicator Summary
            </h3>
            <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-sky-300">
              {tech.candleCount} verified 1D candles
            </span>
          </div>
          <p className="text-xs leading-relaxed text-[var(--ts-text-secondary)]">
            {report.technicalIndicatorSummary.summary}
          </p>
          <div className="grid grid-cols-2 gap-2 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-2.5 text-[11px] sm:grid-cols-4">
            <div>
              <span className="text-[var(--ts-text-muted)]">RSI (14)</span>
              <p className="ts-tabular font-semibold text-white">{fmtNum(tech.rsi14)}</p>
            </div>
            <div>
              <span className="text-[var(--ts-text-muted)]">SMA 20 / 50</span>
              <p className="ts-tabular font-semibold text-white">
                {fmtNum(tech.sma20)} / {fmtNum(tech.sma50)}
              </p>
            </div>
            <div>
              <span className="text-[var(--ts-text-muted)]">MACD</span>
              <p className="font-semibold text-white">{tech.macdStatus}</p>
            </div>
            <div>
              <span className="text-[var(--ts-text-muted)]">Bollinger</span>
              <p className="font-semibold text-white">{tech.bollingerPosition.replace(/_/g, ' ')}</p>
            </div>
          </div>
        </GlassCard>
        <SectionCard number="5" title="Momentum Analysis" block={report.momentumAnalysis} />
        <SectionCard number="6" title="Volume Analysis" block={report.volumeAnalysis} />
      </div>

      {/* Sections 7 & 8: Volatility Context + Support & Resistance */}
      <div className="grid gap-4 lg:grid-cols-2">
        <GlassCard padding="md" className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-white">
              <span className="mr-1.5 text-[var(--ts-text-muted)]">7.</span>
              Volatility Context
            </h3>
            <span className="ts-tabular text-[11px] text-[var(--ts-text-secondary)]">
              Ann. Vol: <strong className="text-white">{fmtNum(report.volatilityContext.annualizedVolatilityPct, '%')}</strong> · Max DD:{' '}
              <strong className="text-rose-300">{fmtNum(report.volatilityContext.maxDrawdownPct, '%')}</strong>
            </span>
          </div>
          <p className="text-xs leading-relaxed text-[var(--ts-text-secondary)]">
            {report.volatilityContext.summary}
          </p>
        </GlassCard>

        <GlassCard padding="md" className="space-y-2.5">
          <h3 className="text-xs font-semibold text-white">
            <span className="mr-1.5 text-[var(--ts-text-muted)]">8.</span>
            Support & Resistance Observations
          </h3>
          <p className="text-xs leading-relaxed text-[var(--ts-text-secondary)]">
            {report.supportAndResistance.summary}
          </p>
          {report.supportAndResistance.levels.length > 0 && (
            <div className="grid gap-1.5 sm:grid-cols-2">
              {report.supportAndResistance.levels.map((lvl, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between rounded-md border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] px-2.5 py-1.5 text-[11px]"
                >
                  <div>
                    <span
                      className={`font-semibold ${
                        lvl.type === 'SUPPORT' ? 'text-emerald-300' : 'text-rose-300'
                      }`}
                    >
                      {lvl.type}
                    </span>
                    <p className="text-[10px] text-[var(--ts-text-muted)]">{lvl.basis}</p>
                  </div>
                  <span className="ts-tabular font-semibold text-white">{fmtInr(lvl.levelInr)}</span>
                </div>
              ))}
            </div>
          )}
        </GlassCard>
      </div>

      {/* Section 9: Fundamental Overview */}
      <GlassCard padding="md" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-white">
            <span className="mr-1.5 text-[var(--ts-text-muted)]">9.</span>
            Fundamental Overview
          </h3>
          <span
            className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${
              fund.providerConnected
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
            }`}
          >
            {fund.providerConnected ? 'VERIFIED FEED' : 'FUNDAMENTAL DATA UNAVAILABLE'}
          </span>
        </div>
        <p className="text-xs leading-relaxed text-[var(--ts-text-secondary)]">{fund.summary}</p>
        {fund.providerConnected && (
          <div className="grid grid-cols-2 gap-2.5 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3 text-xs sm:grid-cols-4">
            {[
              { label: 'P/E Ratio', value: fmtNum(fund.metrics.peRatio) },
              { label: 'P/B Ratio', value: fmtNum(fund.metrics.pbRatio) },
              { label: 'EPS (INR)', value: fmtInr(fund.metrics.epsInr) },
              { label: 'ROE %', value: fmtNum(fund.metrics.roePct, '%') },
              { label: 'Debt/Equity', value: fmtNum(fund.metrics.debtToEquity) },
              { label: 'Div Yield', value: fmtNum(fund.metrics.dividendYieldPct, '%') },
              { label: 'Rev Growth', value: fmtNum(fund.metrics.revenueGrowthPct, '%') },
              { label: 'Profit Growth', value: fmtNum(fund.metrics.profitGrowthPct, '%') },
            ].map((m) => (
              <div key={m.label}>
                <span className="text-[10px] text-[var(--ts-text-muted)]">{m.label}</span>
                <p className="ts-tabular font-semibold text-white">{m.value}</p>
              </div>
            ))}
          </div>
        )}
      </GlassCard>

      {/* Sections 10, 11, 12: Strengths & Weaknesses, Key Risks, Missing Information */}
      <div className="grid gap-4 lg:grid-cols-3">
        <GlassCard padding="md" className="space-y-2.5">
          <h3 className="text-xs font-semibold text-white">
            <span className="mr-1.5 text-[var(--ts-text-muted)]">10.</span>
            Observed Strengths & Weaknesses
          </h3>
          <div className="space-y-2 text-xs">
            <div>
              <p className="flex items-center gap-1 font-semibold text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Strengths
              </p>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-[var(--ts-text-secondary)]">
                {report.strengthsAndWeaknesses.strengths.length > 0 ? (
                  report.strengthsAndWeaknesses.strengths.map((s, i) => <li key={i}>{s}</li>)
                ) : (
                  <li>Insufficient verified evidence.</li>
                )}
              </ul>
            </div>
            <div>
              <p className="flex items-center gap-1 font-semibold text-rose-300">
                <XCircle className="h-3.5 w-3.5" aria-hidden="true" /> Weaknesses
              </p>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-[var(--ts-text-secondary)]">
                {report.strengthsAndWeaknesses.weaknesses.length > 0 ? (
                  report.strengthsAndWeaknesses.weaknesses.map((w, i) => <li key={i}>{w}</li>)
                ) : (
                  <li>Insufficient verified evidence.</li>
                )}
              </ul>
            </div>
          </div>
        </GlassCard>

        <GlassCard padding="md" className="space-y-2.5">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold text-white">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
            <span>11. Key Risks</span>
          </h3>
          <ul className="list-disc space-y-1.5 pl-4 text-xs text-[var(--ts-text-secondary)]">
            {report.keyRisks.items.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
        </GlassCard>

        <GlassCard padding="md" className="space-y-2.5">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold text-white">
            <Info className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
            <span>12. Missing or Unavailable Info</span>
          </h3>
          {report.missingOrUnavailableInformation.length === 0 ? (
            <p className="text-xs text-[var(--ts-text-secondary)]">
              All core market and fundamental feeds were present for this report.
            </p>
          ) : (
            <ul className="list-disc space-y-1.5 pl-4 text-xs text-amber-100/90">
              {report.missingOrUnavailableInformation.map((m, i) => (
                <li key={i}>{m}</li>
              ))}
            </ul>
          )}
        </GlassCard>
      </div>

      {/* Section 13: Research Summary */}
      <GlassCard padding="md" className="space-y-2">
        <h3 className="text-xs font-semibold text-white">
          <span className="mr-1.5 text-[var(--ts-text-muted)]">13.</span>
          Research Summary
        </h3>
        <p className="text-xs leading-relaxed text-slate-200">{report.researchSummary.summaryText}</p>
      </GlassCard>

      {/* Section 14: Expandable Evidence & Data Sources */}
      <EvidenceDrawer
        title="14. Evidence & Verified Data Sources"
        evidenceSources={report.evidenceSources}
      />

      {/* Section 15 & 16: Generated Timestamp + Mandatory Non-Advisory Disclaimer */}
      <GlassCard padding="sm" className="space-y-2 border-amber-500/30 bg-amber-500/5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ts-text-muted)]">
          <span className="inline-flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            15. Generated: {new Date(report.generatedAt).toLocaleString('en-IN')}
          </span>
          <span className="ts-tabular">
            Provider: {report.providerMeta.providerId} ({report.providerMeta.modelId}) ·{' '}
            {report.providerMeta.latencyMs}ms
          </span>
        </div>
        <div className="flex items-start gap-2 text-[11px] leading-relaxed text-amber-100/90">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
          <p>
            <strong className="text-amber-200">16. Disclaimer:</strong> {report.disclaimer}
          </p>
        </div>
      </GlassCard>
    </div>
  );
}
