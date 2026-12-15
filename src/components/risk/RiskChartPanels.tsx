/**
 * @fileoverview Responsive SVG Drawdown Curve and Rolling 20-Day Volatility Charts for Phase 9.
 * Uses strictly deterministic series data; displays honest unavailable states when insufficient data.
 */

import React, { useState } from 'react';
import { Activity, TrendingDown } from 'lucide-react';
import type {
  DrawdownSeriesPointDto,
  RollingVolatilityPointDto,
} from '../../types/foundation';

interface DrawdownChartPanelProps {
  title?: string;
  series: DrawdownSeriesPointDto[];
  maxDrawdownPct: number | null;
  peakDate: string | null;
  troughDate: string | null;
}

export const DrawdownChartPanel: React.FC<DrawdownChartPanelProps> = ({
  title = 'Historical Drawdown Curve',
  series,
  maxDrawdownPct,
  peakDate,
  troughDate,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (series.length < 2) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <TrendingDown className="h-4 w-4 text-rose-600" aria-hidden="true" />
          <span>{title}</span>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          Insufficient verified historical candles to plot a drawdown curve. At least 6 aligned trading days are required.
        </p>
      </div>
    );
  }

  const width = 640;
  const height = 200;
  const padL = 48;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const minVal = Math.min(-5, ...series.map((p) => p.drawdownPct));
  const yMin = Math.floor(minVal / 5) * 5;
  const yMax = 0;

  const xOf = (i: number) => padL + (i / (series.length - 1)) * plotW;
  const yOf = (val: number) => padT + ((yMax - val) / Math.max(1, yMax - yMin)) * plotH;

  const lineCoords = series.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.drawdownPct).toFixed(1)}`);
  const linePath = `M ${lineCoords.join(' L ')}`;
  const areaPath = `M ${xOf(0).toFixed(1)},${yOf(0).toFixed(1)} L ${lineCoords.join(' L ')} L ${xOf(series.length - 1).toFixed(1)},${yOf(0).toFixed(1)} Z`;

  const activePoint = hoverIdx !== null ? series[hoverIdx] : series[series.length - 1];
  const yTicks = [0, yMin / 2, yMin];

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <TrendingDown className="h-4 w-4 text-rose-600" aria-hidden="true" />
          <h4 className="text-sm font-semibold text-slate-900">{title}</h4>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 font-mono">
          <span>
            Max DD:{' '}
            <strong className="text-rose-700">
              {maxDrawdownPct !== null ? `${maxDrawdownPct.toFixed(2)}%` : 'N/A'}
            </strong>
          </span>
          {peakDate && troughDate && (
            <span className="text-slate-500">
              ({peakDate} → {troughDate})
            </span>
          )}
        </div>
      </div>

      {activePoint && (
        <div className="mt-2 flex flex-wrap items-center gap-4 rounded-lg bg-slate-50 px-3 py-1.5 text-xs text-slate-700">
          <span className="font-mono font-semibold">{activePoint.date}</span>
          <span>
            Drawdown:{' '}
            <strong className="font-mono text-rose-700">{activePoint.drawdownPct.toFixed(2)}%</strong>
          </span>
          <span>
            Close/Value: <strong className="font-mono">₹{activePoint.closeValue.toLocaleString('en-IN')}</strong>
          </span>
          <span>
            Running Peak: <strong className="font-mono">₹{activePoint.runningPeak.toLocaleString('en-IN')}</strong>
          </span>
        </div>
      )}

      <div className="mt-2 w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-48 w-full min-w-[320px]"
          role="img"
          aria-label={`${title} showing peak-to-trough percentage declines`}
          onMouseLeave={() => setHoverIdx(null)}
        >
          {yTicks.map((tick) => {
            const y = yOf(tick);
            return (
              <g key={tick}>
                <line
                  x1={padL}
                  y1={y}
                  x2={width - padR}
                  y2={y}
                  stroke="#e2e8f0"
                  strokeDasharray={tick === 0 ? undefined : '3 3'}
                />
                <text
                  x={padL - 6}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-500 text-[10px] font-mono"
                >
                  {tick.toFixed(0)}%
                </text>
              </g>
            );
          })}

          <path d={areaPath} fill="rgba(225, 29, 72, 0.14)" />
          <path d={linePath} fill="none" stroke="#e11d48" strokeWidth={2} />

          {/* Interactive hit zones */}
          {series.map((pt, idx) => {
            const cx = xOf(idx);
            const cy = yOf(pt.drawdownPct);
            const sliceW = plotW / Math.max(1, series.length - 1);
            return (
              <g key={pt.date}>
                <rect
                  x={cx - sliceW / 2}
                  y={padT}
                  width={Math.max(4, sliceW)}
                  height={plotH}
                  fill="transparent"
                  onMouseEnter={() => setHoverIdx(idx)}
                />
                {hoverIdx === idx && (
                  <circle cx={cx} cy={cy} r={4} fill="#be123c" stroke="#ffffff" strokeWidth={1.5} />
                )}
              </g>
            );
          })}

          <text x={padL} y={height - 6} className="fill-slate-500 text-[10px] font-mono">
            {series[0].date}
          </text>
          <text
            x={width - padR}
            y={height - 6}
            textAnchor="end"
            className="fill-slate-500 text-[10px] font-mono"
          >
            {series[series.length - 1].date}
          </text>
        </svg>
      </div>
    </div>
  );
};

interface RollingVolatilityChartPanelProps {
  title?: string;
  series: RollingVolatilityPointDto[];
  thresholds?: { lowMaxPct: number; moderateMaxPct: number; highMaxPct: number };
  tierLocked?: boolean;
}

export const RollingVolatilityChartPanel: React.FC<RollingVolatilityChartPanelProps> = ({
  title = 'Rolling 20-Day Annualized Volatility',
  series,
  thresholds = { lowMaxPct: 15, moderateMaxPct: 30, highMaxPct: 50 },
  tierLocked = false,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (tierLocked) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <Activity className="h-4 w-4 text-amber-600" aria-hidden="true" />
          <span>{title}</span>
          <span className="rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
            Paid Tier Feature
          </span>
        </div>
        <p className="mt-2 text-xs text-slate-600">
          Rolling 20-day volatility curves and downside volatility diagnostics are included on the Paid Intelligence tier.
        </p>
      </div>
    );
  }

  if (series.length < 2) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <Activity className="h-4 w-4 text-indigo-600" aria-hidden="true" />
          <span>{title}</span>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          At least 22 verified daily candles are needed to plot a 20-day rolling annualized volatility series.
        </p>
      </div>
    );
  }

  const width = 640;
  const height = 200;
  const padL = 48;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxData = Math.max(thresholds.moderateMaxPct + 5, ...series.map((p) => p.annualizedVolatilityPct));
  const yMax = Math.ceil(maxData / 10) * 10;
  const yMin = 0;

  const xOf = (i: number) => padL + (i / (series.length - 1)) * plotW;
  const yOf = (val: number) => padT + ((yMax - val) / Math.max(1, yMax - yMin)) * plotH;

  const lineCoords = series.map(
    (p, i) => `${xOf(i).toFixed(1)},${yOf(p.annualizedVolatilityPct).toFixed(1)}`,
  );
  const linePath = `M ${lineCoords.join(' L ')}`;

  const activePoint = hoverIdx !== null ? series[hoverIdx] : series[series.length - 1];
  const yTicks = [0, yMax / 2, yMax];

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-indigo-600" aria-hidden="true" />
          <h4 className="text-sm font-semibold text-slate-900">{title}</h4>
        </div>
        <div className="text-xs text-slate-600 font-mono">
          Latest 20D Vol:{' '}
          <strong className="text-indigo-700">
            {series[series.length - 1].annualizedVolatilityPct.toFixed(2)}%
          </strong>
        </div>
      </div>

      {activePoint && (
        <div className="mt-2 flex flex-wrap items-center gap-4 rounded-lg bg-slate-50 px-3 py-1.5 text-xs text-slate-700">
          <span className="font-mono font-semibold">{activePoint.date}</span>
          <span>
            20D Annualized Volatility:{' '}
            <strong className="font-mono text-indigo-700">
              {activePoint.annualizedVolatilityPct.toFixed(2)}%
            </strong>
          </span>
          <span className="text-slate-500">
            Thresholds: Low &lt;{thresholds.lowMaxPct}% · Mod &lt;{thresholds.moderateMaxPct}% · High &lt;{thresholds.highMaxPct}%
          </span>
        </div>
      )}

      <div className="mt-2 w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-48 w-full min-w-[320px]"
          role="img"
          aria-label={`${title} plotted against historical volatility thresholds`}
          onMouseLeave={() => setHoverIdx(null)}
        >
          {yTicks.map((tick) => {
            const y = yOf(tick);
            return (
              <g key={tick}>
                <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="#e2e8f0" strokeDasharray="3 3" />
                <text
                  x={padL - 6}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-500 text-[10px] font-mono"
                >
                  {tick.toFixed(0)}%
                </text>
              </g>
            );
          })}

          {thresholds.moderateMaxPct <= yMax && (
            <line
              x1={padL}
              y1={yOf(thresholds.moderateMaxPct)}
              x2={width - padR}
              y2={yOf(thresholds.moderateMaxPct)}
              stroke="#d97706"
              strokeWidth={1}
              strokeDasharray="4 4"
            />
          )}

          <path d={linePath} fill="none" stroke="#4f46e5" strokeWidth={2} />

          {series.map((pt, idx) => {
            const cx = xOf(idx);
            const cy = yOf(pt.annualizedVolatilityPct);
            const sliceW = plotW / Math.max(1, series.length - 1);
            return (
              <g key={pt.date}>
                <rect
                  x={cx - sliceW / 2}
                  y={padT}
                  width={Math.max(4, sliceW)}
                  height={plotH}
                  fill="transparent"
                  onMouseEnter={() => setHoverIdx(idx)}
                />
                {hoverIdx === idx && (
                  <circle cx={cx} cy={cy} r={4} fill="#3730a3" stroke="#ffffff" strokeWidth={1.5} />
                )}
              </g>
            );
          })}

          <text x={padL} y={height - 6} className="fill-slate-500 text-[10px] font-mono">
            {series[0].date}
          </text>
          <text
            x={width - padR}
            y={height - 6}
            textAnchor="end"
            className="fill-slate-500 text-[10px] font-mono"
          >
            {series[series.length - 1].date}
          </text>
        </svg>
      </div>
    </div>
  );
};
