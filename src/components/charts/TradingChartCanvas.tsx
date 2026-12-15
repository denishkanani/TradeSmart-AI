/**
 * @fileoverview Reusable TradingView Lightweight Charts v5 rendering component.
 * Strictly separated from data-fetching logic. Handles Candlestick, Line, Area, Bar series,
 * synchronized multi-pane Volume, RSI, MACD, price-pane overlays (SMA, EMA, VWAP, Bollinger Bands),
 * responsive ResizeObserver sizing, proper lifecycle disposal, and zoom/pan-aligned SVG drawings.
 */

import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AreaSeries,
  BarSeries,
  CandlestickSeries,
  ColorType,
  createChart,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  type IChartApi,
  type ISeriesApi,
  type MouseEventParams,
  type SeriesType,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import {
  buildAreaData,
  buildBarData,
  buildCandlestickData,
  buildLineData,
  buildVolumeHistogramData,
  CHART_COLORS,
  formatUtcTimeToIst,
  type SanitizedCandle,
} from '../../utils/chartDataTransform';
import type {
  ChartDrawing,
  ChartVisualType,
  CrosshairInspection,
  DrawingAnchor,
  DrawingToolMode,
} from './chartTypes';
import type { WorkspaceIndicatorsBundle } from './computeWorkspaceIndicators';
import {
  createTrendlineDrawing,
  findHitDrawingId,
  projectDrawings,
  type ProjectedLineGeometry,
} from './drawingMath';

export interface TradingChartCanvasHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  resetView: () => void;
}

export interface TradingChartCanvasProps {
  candles: SanitizedCandle[];
  chartType: ChartVisualType;
  isIntraday: boolean;
  showVolume: boolean;
  hasVolumeData: boolean;
  indicators: WorkspaceIndicatorsBundle;
  drawings: ChartDrawing[];
  activeDrawingTool: DrawingToolMode;
  selectedDrawingId: string | null;
  height?: number;
  onAddDrawing: (drawing: ChartDrawing) => void;
  onSelectDrawing: (id: string | null) => void;
  onCrosshairInspect?: (inspection: CrosshairInspection | null) => void;
}

export const TradingChartCanvas = forwardRef<TradingChartCanvasHandle, TradingChartCanvasProps>(
  function TradingChartCanvas(
    {
      candles,
      chartType,
      isIntraday,
      showVolume,
      hasVolumeData,
      indicators,
      drawings,
      activeDrawingTool,
      selectedDrawingId,
      height = 520,
      onAddDrawing,
      onSelectDrawing,
      onCrosshairInspect,
    },
    ref,
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const chartRef = useRef<IChartApi | null>(null);
    const mainSeriesRef = useRef<ISeriesApi<SeriesType, Time> | null>(null);
    const rafIdRef = useRef<number | null>(null);

    const [projectedDrawings, setProjectedDrawings] = useState<ProjectedLineGeometry[]>([]);
    const [pendingStart, setPendingStart] = useState<DrawingAnchor | null>(null);
    const [hoverCoord, setHoverCoord] = useState<{ x: number; y: number } | null>(null);
    const [plotSize, setPlotSize] = useState<{ width: number; height: number }>({
      width: 0,
      height: 0,
    });

    const sortedTimes = useMemo(() => candles.map((c) => c.time), [candles]);
    const candleByTime = useMemo(() => {
      const map = new Map<number, SanitizedCandle>();
      for (const c of candles) map.set(Number(c.time), c);
      return map;
    }, [candles]);

    // Calculate responsive main pane height ratio so SVG drawings stay strictly inside Pane 0
    const activeSubPaneCount = useMemo(() => {
      let count = 0;
      if (showVolume && hasVolumeData) count++;
      if (indicators.rsiPanes.some((p) => p.result.status === 'ok')) count++;
      if (indicators.macdPanes.some((p) => p.result.status === 'ok')) count++;
      return count;
    }, [showVolume, hasVolumeData, indicators.rsiPanes, indicators.macdPanes]);

    const mainPaneStretch = useMemo(() => {
      if (activeSubPaneCount === 0) return 1;
      if (activeSubPaneCount === 1) return 0.76;
      if (activeSubPaneCount === 2) return 0.62;
      return 0.54;
    }, [activeSubPaneCount]);

    const recomputeDrawingProjection = useCallback(() => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
      }
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = null;
        const chart = chartRef.current;
        const series = mainSeriesRef.current;
        const el = containerRef.current;
        if (!chart || !series || !el) {
          setProjectedDrawings([]);
          return;
        }

        const priceScaleWidth = chart.priceScale('right').width();
        const plotW = Math.max(0, el.clientWidth - priceScaleWidth);
        const totalH = Math.max(0, el.clientHeight - 28); // reserve bottom time scale
        const mainPaneH = Math.max(120, Math.round(totalH * mainPaneStretch));
        setPlotSize({ width: plotW, height: mainPaneH });

        const projected = projectDrawings(
          drawings,
          {
            timeToX: (t) => {
              const coord = chart.timeScale().timeToCoordinate(t);
              return coord === null ? null : Number(coord);
            },
            priceToY: (p) => {
              const coord = series.priceToCoordinate(p);
              return coord === null ? null : Number(coord);
            },
            width: plotW,
            height: mainPaneH,
          },
          sortedTimes,
        );
        setProjectedDrawings(projected);
      });
    }, [drawings, mainPaneStretch, sortedTimes]);

    // Reset in-progress trendline when switching tools or instruments
    useEffect(() => {
      setPendingStart(null);
      setHoverCoord(null);
    }, [activeDrawingTool, candles]);

    // Cancel pending trendline on Escape key
    useEffect(() => {
      if (!pendingStart) return;
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          setPendingStart(null);
          setHoverCoord(null);
        }
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }, [pendingStart]);

    // Expose imperative zoom & reset controls
    useImperativeHandle(
      ref,
      () => ({
        zoomIn: () => {
          const chart = chartRef.current;
          if (!chart) return;
          const range = chart.timeScale().getVisibleLogicalRange();
          if (!range) return;
          const span = range.to - range.from;
          if (span <= 8) return;
          const delta = span * 0.15;
          chart.timeScale().setVisibleLogicalRange({
            from: range.from + delta,
            to: range.to - delta * 0.4,
          });
        },
        zoomOut: () => {
          const chart = chartRef.current;
          if (!chart) return;
          const range = chart.timeScale().getVisibleLogicalRange();
          if (!range) return;
          const span = range.to - range.from;
          const delta = span * 0.2;
          chart.timeScale().setVisibleLogicalRange({
            from: range.from - delta,
            to: range.to + delta * 0.4,
          });
        },
        resetView: () => {
          const chart = chartRef.current;
          if (!chart) return;
          chart.timeScale().fitContent();
          chart.priceScale('right').applyOptions({ autoScale: true });
        },
      }),
      [],
    );

    // Mount & rebuild Lightweight Charts instance cleanly when structural config changes
    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      // Clean any previous instance to guarantee zero duplicate charts
      if (chartRef.current) {
        chartRef.current.remove();
        chartRef.current = null;
        mainSeriesRef.current = null;
      }

      if (candles.length === 0) {
        setProjectedDrawings([]);
        return;
      }

      const initialWidth = Math.max(260, container.clientWidth);
      const chart = createChart(container, {
        width: initialWidth,
        height,
        layout: {
          background: { type: ColorType.Solid, color: CHART_COLORS.background },
          textColor: CHART_COLORS.text,
          fontFamily: "'JetBrains Mono', ui-monospace, monospace",
          fontSize: 11,
          attributionLogo: true,
        },
        grid: {
          vertLines: { color: CHART_COLORS.grid },
          horzLines: { color: CHART_COLORS.grid },
        },
        crosshair: {
          mode: CrosshairMode.Normal,
          vertLine: {
            color: CHART_COLORS.crosshair,
            width: 1,
            style: LineStyle.Dashed,
            labelBackgroundColor: '#1E293B',
          },
          horzLine: {
            color: CHART_COLORS.crosshair,
            width: 1,
            style: LineStyle.Dashed,
            labelBackgroundColor: '#1E293B',
          },
        },
        rightPriceScale: {
          borderColor: CHART_COLORS.border,
          scaleMargins: { top: 0.08, bottom: 0.08 },
        },
        timeScale: {
          borderColor: CHART_COLORS.border,
          timeVisible: isIntraday,
          secondsVisible: false,
          rightOffset: 4,
          minBarSpacing: 3,
        },
        localization: {
          priceFormatter: (price: number) =>
            `₹${price.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
          timeFormatter: (time: Time) => {
            if (typeof time === 'number') {
              return formatUtcTimeToIst(time as UTCTimestamp, isIntraday);
            }
            return String(time);
          },
        },
        handleScroll: {
          mouseWheel: true,
          pressedMouseMove: true,
          horzTouchDrag: true,
          vertTouchDrag: false,
        },
        handleScale: {
          axisPressedMouseMove: true,
          mouseWheel: true,
          pinch: true,
        },
      });

      chartRef.current = chart;

      // Pane 0: Main Price Series
      let mainSeries: ISeriesApi<SeriesType, Time>;
      if (chartType === 'candlestick') {
        const s = chart.addSeries(
          CandlestickSeries,
          {
            upColor: CHART_COLORS.up,
            downColor: CHART_COLORS.down,
            borderUpColor: CHART_COLORS.up,
            borderDownColor: CHART_COLORS.down,
            wickUpColor: CHART_COLORS.up,
            wickDownColor: CHART_COLORS.down,
          },
          0,
        );
        s.setData(buildCandlestickData(candles));
        mainSeries = s;
      } else if (chartType === 'bar') {
        const s = chart.addSeries(
          BarSeries,
          {
            upColor: CHART_COLORS.up,
            downColor: CHART_COLORS.down,
            thinBars: false,
          },
          0,
        );
        s.setData(buildBarData(candles));
        mainSeries = s;
      } else if (chartType === 'area') {
        const s = chart.addSeries(
          AreaSeries,
          {
            lineColor: CHART_COLORS.areaLine,
            topColor: CHART_COLORS.areaTop,
            bottomColor: CHART_COLORS.areaBottom,
            lineWidth: 2,
          },
          0,
        );
        s.setData(buildAreaData(candles));
        mainSeries = s;
      } else {
        const s = chart.addSeries(
          LineSeries,
          {
            color: CHART_COLORS.line,
            lineWidth: 2,
          },
          0,
        );
        s.setData(buildLineData(candles));
        mainSeries = s;
      }
      mainSeriesRef.current = mainSeries;

      // Pane 0 Price Overlays: SMA, EMA, VWAP
      for (const overlay of indicators.lineOverlays) {
        if (overlay.result.status !== 'ok' || overlay.result.points.length === 0) continue;
        const line = chart.addSeries(
          LineSeries,
          {
            color: overlay.config.color,
            lineWidth: overlay.config.kind === 'VWAP' ? 2 : 1,
            lineStyle: overlay.config.kind === 'VWAP' ? LineStyle.Dashed : LineStyle.Solid,
            priceLineVisible: false,
            lastValueVisible: true,
            title: overlay.label,
          },
          0,
        );
        line.setData(overlay.result.points);
      }

      // Pane 0 Price Overlays: Bollinger Bands (Upper, Middle, Lower)
      for (const bb of indicators.bollingerOverlays) {
        if (bb.result.status !== 'ok' || bb.result.points.length === 0) continue;
        const upperSeries = chart.addSeries(
          LineSeries,
          {
            color: CHART_COLORS.bbUpper,
            lineWidth: 1,
            lineStyle: LineStyle.Solid,
            priceLineVisible: false,
            lastValueVisible: false,
            title: `${bb.label} U`,
          },
          0,
        );
        const middleSeries = chart.addSeries(
          LineSeries,
          {
            color: CHART_COLORS.bbMiddle,
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            priceLineVisible: false,
            lastValueVisible: false,
            title: `${bb.label} M`,
          },
          0,
        );
        const lowerSeries = chart.addSeries(
          LineSeries,
          {
            color: CHART_COLORS.bbLower,
            lineWidth: 1,
            lineStyle: LineStyle.Solid,
            priceLineVisible: false,
            lastValueVisible: false,
            title: `${bb.label} L`,
          },
          0,
        );

        upperSeries.setData(bb.result.points.map((p) => ({ time: p.time, value: p.upper })));
        middleSeries.setData(bb.result.points.map((p) => ({ time: p.time, value: p.middle })));
        lowerSeries.setData(bb.result.points.map((p) => ({ time: p.time, value: p.lower })));
      }

      let nextPaneIndex = 1;

      // Volume Sub-pane (strictly from verified volume bars; never fabricated)
      if (showVolume && hasVolumeData) {
        const volData = buildVolumeHistogramData(candles);
        if (volData.length > 0) {
          const volSeries = chart.addSeries(
            HistogramSeries,
            {
              priceFormat: { type: 'volume' },
              priceLineVisible: false,
              lastValueVisible: false,
              title: 'Vol',
            },
            nextPaneIndex,
          );
          volSeries.setData(volData);
          nextPaneIndex++;
        }
      }

      // RSI Sub-pane
      const validRsiPanes = indicators.rsiPanes.filter(
        (p) => p.result.status === 'ok' && p.result.points.length > 0,
      );
      if (validRsiPanes.length > 0) {
        const rsiPaneIdx = nextPaneIndex;
        validRsiPanes.forEach((paneItem, idx) => {
          const rsiSeries = chart.addSeries(
            LineSeries,
            {
              color: paneItem.config.color || CHART_COLORS.rsi,
              lineWidth: 2,
              priceLineVisible: false,
              title: paneItem.label,
            },
            rsiPaneIdx,
          );
          rsiSeries.setData(paneItem.result.points);
          if (idx === 0) {
            rsiSeries.createPriceLine({
              price: 70,
              color: 'rgba(244, 63, 94, 0.45)',
              lineWidth: 1,
              lineStyle: LineStyle.Dashed,
              axisLabelVisible: true,
              title: '70',
            });
            rsiSeries.createPriceLine({
              price: 30,
              color: 'rgba(16, 185, 129, 0.45)',
              lineWidth: 1,
              lineStyle: LineStyle.Dashed,
              axisLabelVisible: true,
              title: '30',
            });
          }
        });
        nextPaneIndex++;
      }

      // MACD Sub-pane
      const validMacdPanes = indicators.macdPanes.filter(
        (p) => p.result.status === 'ok' && p.result.points.length > 0,
      );
      if (validMacdPanes.length > 0) {
        const macdPaneIdx = nextPaneIndex;
        const primaryMacd = validMacdPanes[0];
        const histSeries = chart.addSeries(
          HistogramSeries,
          {
            priceLineVisible: false,
            lastValueVisible: false,
            title: 'Hist',
          },
          macdPaneIdx,
        );
        histSeries.setData(
          primaryMacd.result.points.map((p) => ({
            time: p.time,
            value: p.histogram,
            color: p.histogram >= 0 ? CHART_COLORS.macdHistPos : CHART_COLORS.macdHistNeg,
          })),
        );

        const macdLine = chart.addSeries(
          LineSeries,
          {
            color: CHART_COLORS.macd,
            lineWidth: 2,
            priceLineVisible: false,
            title: 'MACD',
          },
          macdPaneIdx,
        );
        macdLine.setData(primaryMacd.result.points.map((p) => ({ time: p.time, value: p.macd })));

        const signalLine = chart.addSeries(
          LineSeries,
          {
            color: CHART_COLORS.macdSignal,
            lineWidth: 1,
            priceLineVisible: false,
            title: 'Signal',
          },
          macdPaneIdx,
        );
        signalLine.setData(primaryMacd.result.points.map((p) => ({ time: p.time, value: p.signal })));
        nextPaneIndex++;
      }

      // Distribute vertical pane proportions cleanly
      const panes = chart.panes();
      if (panes.length > 1) {
        const subPaneCount = panes.length - 1;
        const mainRatio = subPaneCount === 1 ? 0.76 : subPaneCount === 2 ? 0.62 : 0.54;
        const subRatio = (1 - mainRatio) / subPaneCount;
        panes[0].setStretchFactor(mainRatio);
        for (let i = 1; i < panes.length; i++) {
          panes[i].setStretchFactor(subRatio);
        }
      }

      chart.timeScale().fitContent();

      // Crosshair inspection handler
      const handleCrosshairMove = (param: MouseEventParams<Time>) => {
        if (!onCrosshairInspect) return;
        if (!param.time || typeof param.time !== 'number') {
          onCrosshairInspect(null);
          return;
        }
        const bar = candleByTime.get(param.time);
        if (!bar) {
          onCrosshairInspect(null);
          return;
        }
        const change = Number((bar.close - bar.open).toFixed(2));
        const changePercent = bar.open > 0 ? Number(((change / bar.open) * 100).toFixed(2)) : 0;
        onCrosshairInspect({
          time: bar.time,
          timestamp: bar.timestamp,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          volume: bar.volume,
          change,
          changePercent,
          indicators: indicators.getValuesAtTime(bar.time),
        });
      };

      const handleRangeChange = () => {
        recomputeDrawingProjection();
      };

      chart.subscribeCrosshairMove(handleCrosshairMove);
      chart.timeScale().subscribeVisibleLogicalRangeChange(handleRangeChange);
      chart.timeScale().subscribeVisibleTimeRangeChange(handleRangeChange);

      // Responsive ResizeObserver
      const resizeObserver = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry || !chartRef.current) return;
        const nextWidth = Math.max(240, Math.floor(entry.contentRect.width));
        chartRef.current.applyOptions({ width: nextWidth, height });
        recomputeDrawingProjection();
      });
      resizeObserver.observe(container);

      recomputeDrawingProjection();

      return () => {
        resizeObserver.disconnect();
        chart.unsubscribeCrosshairMove(handleCrosshairMove);
        chart.timeScale().unsubscribeVisibleLogicalRangeChange(handleRangeChange);
        chart.timeScale().unsubscribeVisibleTimeRangeChange(handleRangeChange);
        if (rafIdRef.current !== null) {
          cancelAnimationFrame(rafIdRef.current);
          rafIdRef.current = null;
        }
        chart.remove();
        chartRef.current = null;
        mainSeriesRef.current = null;
      };
    }, [
      candles,
      chartType,
      isIntraday,
      showVolume,
      hasVolumeData,
      indicators,
      height,
      candleByTime,
      onCrosshairInspect,
      recomputeDrawingProjection,
    ]);

    // Re-project drawings whenever drawings list changes without rebuilding the chart
    useEffect(() => {
      recomputeDrawingProjection();
    }, [drawings, recomputeDrawingProjection]);

    const handleOverlayPointerClick = (e: React.MouseEvent<SVGSVGElement>) => {
      const chart = chartRef.current;
      const series = mainSeriesRef.current;
      if (!chart || !series || candles.length === 0) return;

      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;

      if (activeDrawingTool === 'crosshair') {
        const hitId = findHitDrawingId(x, y, projectedDrawings, 12);
        onSelectDrawing(hitId);
        return;
      }

      const rawPrice = series.coordinateToPrice(y);
      if (rawPrice === null || !Number.isFinite(Number(rawPrice))) return;
      const price = Number(Number(rawPrice).toFixed(2));

      if (activeDrawingTool === 'horizontal') {
        onAddDrawing({
          id: `hl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          type: 'horizontal',
          price,
          color: '#F59E0B',
          label: 'Horizontal Level',
        });
        return;
      }

      if (activeDrawingTool === 'support_resistance') {
        const latestClose = candles[candles.length - 1]?.close ?? price;
        const role: 'support' | 'resistance' = price <= latestClose ? 'support' : 'resistance';
        onAddDrawing({
          id: `sr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          type: 'support_resistance',
          price,
          role,
          color: role === 'support' ? '#10B981' : '#F43F5E',
          label: role === 'support' ? 'User Support' : 'User Resistance',
        });
        return;
      }

      if (activeDrawingTool === 'trendline') {
        const rawTime = chart.timeScale().coordinateToTime(x);
        if (rawTime === null || typeof rawTime !== 'number') return;
        const anchor: DrawingAnchor = {
          time: rawTime as UTCTimestamp,
          price,
        };
        if (!pendingStart) {
          setPendingStart(anchor);
          setHoverCoord({ x, y });
        } else {
          onAddDrawing(createTrendlineDrawing(pendingStart, anchor));
          setPendingStart(null);
          setHoverCoord(null);
        }
      }
    };

    const handleOverlayPointerMove = (e: React.MouseEvent<SVGSVGElement>) => {
      if (activeDrawingTool !== 'trendline' || !pendingStart) return;
      const rect = e.currentTarget.getBoundingClientRect();
      setHoverCoord({ x: e.clientX - rect.left, y: e.clientY - rect.top });
    };

    const pendingStartCoord = useMemo(() => {
      if (!pendingStart || !chartRef.current || !mainSeriesRef.current) return null;
      const x = chartRef.current.timeScale().timeToCoordinate(pendingStart.time);
      const y = mainSeriesRef.current.priceToCoordinate(pendingStart.price);
      if (x === null || y === null) return null;
      return { x: Number(x), y: Number(y) };
    }, [pendingStart, hoverCoord]);

    const interactiveOverlay = activeDrawingTool !== 'crosshair';

    return (
      <div className="relative w-full overflow-hidden rounded-lg border border-[var(--ts-border-subtle)] bg-[#070B12]">
        <div
          ref={containerRef}
          data-testid="trading-chart-container"
          style={{ height: `${height}px` }}
          className="w-full"
        />

        {/* Synchronized Drawing Overlay strictly bounded to Main Price Pane */}
        {candles.length > 0 && plotSize.width > 0 && plotSize.height > 0 && (
          <svg
            aria-label="Chart drawing annotations layer"
            width={plotSize.width}
            height={plotSize.height}
            onClick={handleOverlayPointerClick}
            onMouseMove={handleOverlayPointerMove}
            className={[
              'absolute left-0 top-0 z-10',
              interactiveOverlay ? 'pointer-events-auto cursor-crosshair' : 'pointer-events-none',
            ].join(' ')}
          >
            {projectedDrawings.map((geom) => {
              const isSelected = geom.id === selectedDrawingId;
              return (
                <g
                  key={geom.id}
                  className="pointer-events-auto cursor-pointer"
                  onClick={(ev) => {
                    if (!interactiveOverlay) {
                      ev.stopPropagation();
                      onSelectDrawing(isSelected ? null : geom.id);
                    }
                  }}
                >
                  {/* Wider invisible hit area for touch/click selection */}
                  <line
                    x1={geom.x1}
                    y1={geom.y1}
                    x2={geom.x2}
                    y2={geom.y2}
                    stroke="transparent"
                    strokeWidth={14}
                  />
                  <line
                    x1={geom.x1}
                    y1={geom.y1}
                    x2={geom.x2}
                    y2={geom.y2}
                    stroke={isSelected ? '#FFFFFF' : geom.color}
                    strokeWidth={isSelected ? 2.5 : 1.75}
                    strokeDasharray={geom.dashed ? '6 4' : undefined}
                  />
                  {geom.type === 'trendline' && (
                    <>
                      <circle cx={geom.x1} cy={geom.y1} r={isSelected ? 4.5 : 3} fill={geom.color} stroke="#070B12" strokeWidth={1.5} />
                      <circle cx={geom.x2} cy={geom.y2} r={isSelected ? 4.5 : 3} fill={geom.color} stroke="#070B12" strokeWidth={1.5} />
                    </>
                  )}
                  {(geom.type === 'horizontal' || geom.type === 'support_resistance') && (
                    <g transform={`translate(8, ${Math.max(14, geom.y1 - 6)})`}>
                      <rect
                        x={-4}
                        y={-11}
                        width={Math.min(plotSize.width - 16, 178)}
                        height={15}
                        rx={3}
                        fill="rgba(7, 11, 18, 0.85)"
                        stroke={geom.color}
                        strokeOpacity={0.5}
                      />
                      <text
                        x={2}
                        y={0}
                        fill={geom.color}
                        fontSize={10}
                        fontFamily="'JetBrains Mono', monospace"
                      >
                        {geom.label} · {geom.priceText}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}

            {/* Live Trendline Draft Preview */}
            {pendingStartCoord && hoverCoord && (
              <g>
                <line
                  x1={pendingStartCoord.x}
                  y1={pendingStartCoord.y}
                  x2={hoverCoord.x}
                  y2={hoverCoord.y}
                  stroke="#38BDF8"
                  strokeWidth={1.5}
                  strokeDasharray="4 4"
                />
                <circle
                  cx={pendingStartCoord.x}
                  cy={pendingStartCoord.y}
                  r={4}
                  fill="#38BDF8"
                  stroke="#070B12"
                  strokeWidth={1.5}
                />
              </g>
            )}
          </svg>
        )}
      </div>
    );
  },
);
