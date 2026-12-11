import { useState } from 'react';
import {
  Bookmark,
  Crosshair,
  Maximize2,
  Minimize2,
  MousePointer,
  Ruler,
  Sliders,
  TrendingUp,
} from 'lucide-react';
import { GlassCard } from '../ui/GlassCard';
import { IconButton, SecondaryButton } from '../ui/Button';
import { SearchInput } from '../ui/Inputs';
import { Select } from '../ui/Select';
import { Tabs } from '../ui/Tabs';
import { MarketStatusBadge, ProfitLossBadge } from '../market/Badges';

type ChartType = 'candlestick' | 'line' | 'area';
type Timeframe = '1D' | '1W' | '1M' | '3M' | '6M' | '1Y' | 'ALL';
type DrawingTool = 'cursor' | 'crosshair' | 'trendline' | 'measure';

const CHART_PRESET_SYMBOLS = [
  { exchange: 'NSE' as const, symbol: 'TCS', name: 'Tata Consultancy Services Ltd.' },
  { exchange: 'NSE' as const, symbol: 'RELIANCE', name: 'Reliance Industries Ltd.' },
  { exchange: 'NSE' as const, symbol: 'HDFCBANK', name: 'HDFC Bank Ltd.' },
  { exchange: 'BSE' as const, symbol: '500325', name: 'Reliance Industries (BSE)' },
];

const INDICATORS = ['EMA 20', 'SMA 50', 'RSI 14', 'MACD', 'Bollinger Bands'] as const;

export function ChartWorkspaceFoundation() {
  const [exchange, setExchange] = useState<'NSE' | 'BSE'>('NSE');
  const [symbolQuery, setSymbolQuery] = useState('TCS');
  const [chartType, setChartType] = useState<ChartType>('candlestick');
  const [timeframe, setTimeframe] = useState<Timeframe>('1D');
  const [activeIndicators, setActiveIndicators] = useState<string[]>(['EMA 20', 'RSI 14']);
  const [drawingTool, setDrawingTool] = useState<DrawingTool>('crosshair');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [watchlisted, setWatchlisted] = useState(false);

  const normalizedQuery = symbolQuery.trim().toUpperCase() || 'TCS';
  const matchedPreset = CHART_PRESET_SYMBOLS.find(
    (s) => s.symbol === normalizedQuery && s.exchange === exchange,
  );
  const displayName = matchedPreset?.name ?? `${exchange} Instrument Slot (Awaiting Phase 3 Lookup)`;

  const toggleIndicator = (indicator: string) => {
    setActiveIndicators((prev) =>
      prev.includes(indicator) ? prev.filter((item) => item !== indicator) : [...prev, indicator],
    );
  };

  return (
    <div className={isFullscreen ? 'fixed inset-0 z-[var(--ts-z-overlay)] overflow-y-auto bg-[var(--ts-bg-canvas)] p-4 sm:p-6' : 'space-y-4'}>
      <GlassCard padding="md" className="space-y-4">
        {/* Top Search & Instrument Header */}
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
            <div className="w-full sm:w-28 shrink-0">
              <Select
                aria-label="Select exchange"
                compact
                value={exchange}
                onChange={(val) => setExchange(val as 'NSE' | 'BSE')}
                options={[
                  { value: 'NSE', label: 'NSE' },
                  { value: 'BSE', label: 'BSE' },
                ]}
              />
            </div>
            <div className="w-full sm:max-w-xs">
              <SearchInput
                compact
                value={symbolQuery}
                onChange={setSymbolQuery}
                label="Search NSE or BSE symbol for chart"
                placeholder="Search symbol (TCS, RELIANCE)..."
              />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold text-white">
                  {exchange}:{normalizedQuery}
                </h2>
                <MarketStatusBadge state="awaiting_feed" />
              </div>
              <p className="text-xs text-[var(--ts-text-muted)] truncate">{displayName}</p>
            </div>
          </div>

          {/* Price Placeholder & Actions */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--ts-border-subtle)] pt-3 lg:border-t-0 lg:pt-0">
            <div>
              <div className="flex items-baseline gap-2.5">
                <span className="text-2xl font-semibold text-white ts-tabular">₹ —.—</span>
                <ProfitLossBadge direction="neutral" valueText="—%" label="Placeholder" />
              </div>
              <p className="text-[11px] text-[var(--ts-text-subtle)]">
                Price &amp; OHLCV feed connects in Phase 3
              </p>
            </div>

            <div className="flex items-center gap-2">
              <SecondaryButton
                size="sm"
                active={watchlisted}
                leftIcon={<Bookmark className="h-4 w-4" aria-hidden="true" />}
                onClick={() => setWatchlisted((prev) => !prev)}
              >
                {watchlisted ? 'Watchlisted' : 'Watchlist'}
              </SecondaryButton>

              <IconButton
                size="sm"
                active={isFullscreen}
                label={isFullscreen ? 'Exit fullscreen chart layout' : 'Expand fullscreen chart layout'}
                icon={isFullscreen ? <Minimize2 className="h-4 w-4" aria-hidden="true" /> : <Maximize2 className="h-4 w-4" aria-hidden="true" />}
                onClick={() => setIsFullscreen((prev) => !prev)}
              />
            </div>
          </div>
        </div>

        {/* Chart Controls Row */}
        <div className="flex flex-col gap-3 border-y border-[var(--ts-border-subtle)] py-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <Tabs<ChartType>
              size="sm"
              ariaLabel="Chart type selector"
              activeId={chartType}
              onChange={setChartType}
              items={[
                { id: 'candlestick', label: 'Candlestick' },
                { id: 'line', label: 'Line' },
                { id: 'area', label: 'Area' },
              ]}
            />

            <Tabs<Timeframe>
              size="sm"
              ariaLabel="Chart timeframe selector"
              activeId={timeframe}
              onChange={setTimeframe}
              items={[
                { id: '1D', label: '1D' },
                { id: '1W', label: '1W' },
                { id: '1M', label: '1M' },
                { id: '3M', label: '3M' },
                { id: '6M', label: '6M' },
                { id: '1Y', label: '1Y' },
                { id: 'ALL', label: 'ALL' },
              ]}
            />
          </div>

          {/* Technical Indicator Selector */}
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Technical indicator toggles">
            <span className="inline-flex items-center gap-1 pr-1 text-xs text-[var(--ts-text-muted)]">
              <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Indicators:</span>
            </span>
            {INDICATORS.map((indicator) => {
              const selected = activeIndicators.includes(indicator);
              return (
                <button
                  key={indicator}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => toggleIndicator(indicator)}
                  className={[
                    'rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors',
                    selected
                      ? 'border-[var(--ts-border-emerald)] bg-[var(--ts-color-primary-muted)] text-emerald-300'
                      : 'border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] text-[var(--ts-text-muted)] hover:text-white',
                  ].join(' ')}
                >
                  {indicator}
                </button>
              );
            })}
          </div>
        </div>

        {/* Drawing Toolbar + Candlestick Container + Volume Panel */}
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-[48px_1fr]">
          {/* Drawing Tools Toolbar */}
          <div
            role="toolbar"
            aria-label="Chart drawing tools"
            className="flex flex-row items-center gap-1.5 overflow-x-auto rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-1.5 lg:flex-col"
          >
            <IconButton
              size="sm"
              active={drawingTool === 'cursor'}
              label="Pointer tool"
              icon={<MousePointer className="h-4 w-4" aria-hidden="true" />}
              onClick={() => setDrawingTool('cursor')}
            />
            <IconButton
              size="sm"
              active={drawingTool === 'crosshair'}
              label="Crosshair tool"
              icon={<Crosshair className="h-4 w-4" aria-hidden="true" />}
              onClick={() => setDrawingTool('crosshair')}
            />
            <IconButton
              size="sm"
              active={drawingTool === 'trendline'}
              label="Trendline drawing tool"
              icon={<TrendingUp className="h-4 w-4" aria-hidden="true" />}
              onClick={() => setDrawingTool('trendline')}
            />
            <IconButton
              size="sm"
              active={drawingTool === 'measure'}
              label="Price range measurement tool"
              icon={<Ruler className="h-4 w-4" aria-hidden="true" />}
              onClick={() => setDrawingTool('measure')}
            />
          </div>

          {/* Main Candlestick & Volume Layout Frame */}
          <div className="space-y-2">
            {/* Candlestick Canvas Container */}
            <div className="relative flex min-h-[280px] flex-col justify-between overflow-hidden rounded-lg border border-[var(--ts-border-subtle)] bg-[#070B12] p-4 sm:min-h-[340px]">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ts-text-muted)]">
                <span className="ts-tabular">
                  Type: <strong className="text-slate-200">{chartType}</strong> · Timeframe:{' '}
                  <strong className="text-slate-200">{timeframe}</strong> · Tool:{' '}
                  <strong className="text-slate-200">{drawingTool}</strong>
                </span>
                <span className="ts-tabular">
                  Active Overlays: {activeIndicators.length > 0 ? activeIndicators.join(', ') : 'None'}
                </span>
              </div>

              <div className="my-auto flex flex-col items-center justify-center py-8 text-center">
                <p className="text-sm font-medium text-slate-200">
                  Candlestick Chart Canvas Container ({exchange}:{normalizedQuery})
                </p>
                <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[var(--ts-text-muted)]">
                  Visual layout reserved for TradingView Lightweight Charts in Phase 3. No live or simulated OHLC bars
                  are rendered until the market data adapter is connected.
                </p>
              </div>

              <div className="flex items-center justify-between border-t border-[var(--ts-border-subtle)] pt-2 text-[11px] text-[var(--ts-text-subtle)] ts-tabular">
                <span>Time Axis (IST)</span>
                <span>Price Axis (INR)</span>
              </div>
            </div>

            {/* Volume Panel Container */}
            <div className="flex h-20 items-center justify-between rounded-lg border border-[var(--ts-border-subtle)] bg-[#070B12] px-4 text-xs text-[var(--ts-text-muted)]">
              <span>Volume Histogram Panel ({exchange}:{normalizedQuery})</span>
              <span className="ts-tabular text-[var(--ts-text-subtle)]">Awaiting Phase 3 OHLCV Feed</span>
            </div>
          </div>
        </div>
      </GlassCard>
    </div>
  );
}
