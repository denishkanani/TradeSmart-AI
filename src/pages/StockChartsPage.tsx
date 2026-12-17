/**
 * @fileoverview Phase 6 — Advanced Stock Charts & Technical Analysis Workspace.
 * Connects strictly to verified Phase 5 NSE/BSE market data endpoints, preserves complete
 * MarketDataProvenance, enforces Free vs Paid server entitlements, and integrates with
 * authenticated persistent watchlists. Never fabricates prices, candles, volume, or signals.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart2,
  Bookmark,
  Crosshair,
  Eraser,
  Lock,
  Maximize2,
  Minimize2,
  Minus,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  TrendingUp,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { NavRouteId } from '../config/navigation';
import { useAuth } from '../context/AuthContext';
import {
  addWatchlistSymbol,
  ApiHttpError,
  fetchHistoricalCandles,
  fetchAngelOneHistoricalCandles,
  fetchAngelOneQuotes,
  fetchAngelOneSession,
  resolveAngelOneCashEquityInstruments,
  subscribeAngelOneFeed,
  unsubscribeAngelOneFeed,
  openAngelOneFeedStream,
  fetchInstrumentDetail,
  fetchMarketQuote,
  fetchProviderStatusReport,
  fetchWatchlists,
  removeWatchlistSymbol,
  searchMarketInstruments,
  searchAngelOneInstruments,
} from '../services/apiClient';
import type {
  AngelOneInstrumentDto,
  ChartIntervalDto,
  ExchangeCode,
  HistoricalCandleSeriesDto,
  InstrumentDirectoryRecordDto,
  NormalizedMarketQuoteDto,
  ProviderStatusReportDto,
  SubscriptionTier,
  WatchlistWithItemsDto,
} from '../types/foundation';
import {
  formatChartPrice,
  formatUtcTimeToIst,
  formatVolumeCompact,
  sanitizeCandles,
} from '../utils/chartDataTransform';
import { formatInrAmount } from '../utils/dashboardModel';
import { formatIstTimestamp } from '../utils/marketStatus';
import { getAngelOneChartBucket } from '../utils/angelone-chart-buckets';
import { applyAngelOneLiveQuoteTick } from '../utils/angelone-live-quote';
import {
  applyAngelOneLiveTickToSeries,
  matchesAngelOneLiveChartTick,
  isRecentAngelOneLiveChartTick,
  type AngelOneLiveChartTick,
} from '../utils/angelone-live-chart';
import {
  CHART_TIMEFRAMES,
  DEFAULT_INDICATORS,
  resolveChartEntitlements,
  type ChartDrawing,
  type ChartInstrumentRef,
  type ChartVisualType,
  type CrosshairInspection,
  type DrawingToolMode,
  type IndicatorConfig,
  type IndicatorKind,
} from '../components/charts/chartTypes';
import { ChartSidePanel } from '../components/charts/ChartSidePanel';
import { computeWorkspaceIndicators } from '../components/charts/computeWorkspaceIndicators';
import { IndicatorControlsPanel } from '../components/charts/IndicatorControlsPanel';
import {
  TradingChartCanvas,
  type TradingChartCanvasHandle,
} from '../components/charts/TradingChartCanvas';
import {
  GlassCard,
  IconButton,
  LoadingSkeleton,
  MarketStatusBadge,
  PrimaryButton,
  ProfitLossBadge,
  ResponsiveContainer,
  SecondaryButton,
  Select,
  TierBadge,
} from '../components/ui';

const RECENT_INSTRUMENTS_KEY = 'tradesmart_recent_chart_instruments_v1';
const MAX_RECENT_INSTRUMENTS = 6;
const SYMBOL_REGEX = /^[A-Z0-9._&-]{1,24}$/;

type AngelOneHistoryInterval =
  | 'ONE_MINUTE'
  | 'FIVE_MINUTE'
  | 'FIFTEEN_MINUTE'
  | 'THIRTY_MINUTE'
  | 'ONE_HOUR'
  | 'ONE_DAY';

const ANGEL_ONE_CHART_INTERVALS: Partial<
  Record<ChartIntervalDto, AngelOneHistoryInterval>
> = {
  '1m': 'ONE_MINUTE',
  '5m': 'FIVE_MINUTE',
  '15m': 'FIFTEEN_MINUTE',
  '30m': 'THIRTY_MINUTE',
  '1h': 'ONE_HOUR',
  '1D': 'ONE_DAY',
};

function formatAngelOneIstDate(date: Date): string {
  const ist = new Date(date.getTime() + 330 * 60 * 1000);
  const pad = (value: number) => String(value).padStart(2, '0');

  return (
    `${ist.getUTCFullYear()}-${pad(ist.getUTCMonth() + 1)}-${pad(ist.getUTCDate())} ` +
    `${pad(ist.getUTCHours())}:${pad(ist.getUTCMinutes())}`
  );
}

function normalizeAngelOneCandleTimestamp(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;

  const raw = value.trim();
  const hasTimezone = /(?:Z|[+-]\d{2}:\d{2})$/i.test(raw);
  const normalized = hasTimezone
    ? raw
    : `${raw.replace(' ', 'T')}+05:30`;

  const parsed = new Date(normalized);
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : null;
}

function extractAngelOneCandleRows(payload: unknown): unknown[] {
  let current: unknown = payload;

  // SmartAPI normally returns { status, message, data: [[...], ...] }.
  // The route may wrap that response in its own data envelope.
  for (let depth = 0; depth < 4; depth += 1) {
    if (Array.isArray(current)) return current;
    if (!current || typeof current !== 'object') return [];

    const record = current as Record<string, unknown>;
    if (Array.isArray(record.data)) return record.data;
    current = record.data;
  }

  return [];
}

function mapAngelOneCandleRows(rows: unknown[]): {
  candles: HistoricalCandleSeriesDto['candles'];
  duplicateCountRemoved: number;
} {
  const mapped: HistoricalCandleSeriesDto['candles'] = [];

  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 5) continue;

    const timestamp = normalizeAngelOneCandleTimestamp(row[0]);
    const open = Number(row[1]);
    const high = Number(row[2]);
    const low = Number(row[3]);
    const close = Number(row[4]);

    if (
      !timestamp ||
      !Number.isFinite(open) ||
      !Number.isFinite(high) ||
      !Number.isFinite(low) ||
      !Number.isFinite(close) ||
      open <= 0 ||
      high <= 0 ||
      low <= 0 ||
      close <= 0 ||
      high < Math.max(open, close) ||
      low > Math.min(open, close) ||
      high < low
    ) {
      continue;
    }

    let volume: number | null = null;

    if (row.length > 5 && row[5] !== null && row[5] !== undefined) {
      const parsedVolume = Number(row[5]);

      if (!Number.isFinite(parsedVolume) || parsedVolume < 0) {
        continue;
      }

      volume = Math.trunc(parsedVolume);
    }

    mapped.push({
      timestamp,
      open,
      high,
      low,
      close,
      volume,
    });
  }

  const unique = new Map<string, (typeof mapped)[number]>();
  for (const candle of mapped) unique.set(candle.timestamp, candle);

  const candles = [...unique.values()].sort(
    (a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp),
  );

  return {
    candles,
    duplicateCountRemoved: mapped.length - candles.length,
  };
}

async function loadAngelOneHistoricalSeries(
  executeWithAuth: <T>(operation: (token: string) => Promise<T>) => Promise<T>,
  input: {
    exchange: ExchangeCode;
    symbol: string;
    interval: ChartIntervalDto;
    limit: number;
    signal: AbortSignal;
  },
): Promise<HistoricalCandleSeriesDto | null> {
  const angelInterval = ANGEL_ONE_CHART_INTERVALS[input.interval];

  // Angel One's resolver is specifically for NSE/BSE cash equities.
  // Unsupported chart intervals are deliberately not approximated.
  if (
    !angelInterval ||
    (input.exchange !== 'NSE' && input.exchange !== 'BSE') ||
    input.signal.aborted
  ) {
    return null;
  }

  const lookbackDays: Record<ChartIntervalDto, number> = {
    '1m': 10,
    '5m': 30,
    '15m': 90,
    '30m': 120,
    '1h': 365,
    '4h': 365,
    '1D': 1500,
    '1W': 1500,
    '1M': 1500,
  };

  const now = new Date();
  const from = new Date(now.getTime() - lookbackDays[input.interval] * 86400000);

  const resolved = await executeWithAuth((token) =>
    resolveAngelOneCashEquityInstruments(
      token,
      [{ exchange: input.exchange as 'NSE' | 'BSE', symbol: input.symbol }],
      input.signal,
    ),
  );

  if (input.signal.aborted) return null;

  const instruments = resolved.instruments ?? [];
  const expectedSymbol = `${input.symbol}-EQ`.toUpperCase();

  const instrument =
    instruments.find(
      (item) =>
        item.exch_seg.toUpperCase() === input.exchange &&
        item.symbol.toUpperCase() === expectedSymbol,
    ) ??
    instruments.find(
      (item) =>
        item.exch_seg.toUpperCase() === input.exchange &&
        item.symbol.toUpperCase() === input.symbol.toUpperCase(),
    );

  if (!instrument || !/^\d{1,25}$/.test(instrument.token)) return null;

  const history = await executeWithAuth((token) =>
    fetchAngelOneHistoricalCandles(
      token,
      {
        exchange: input.exchange as 'NSE' | 'BSE',
        symbolToken: instrument.token,
        interval: angelInterval,
        fromDate: formatAngelOneIstDate(from),
        toDate: formatAngelOneIstDate(now),
      },
      input.signal,
    ),
  );

  if (input.signal.aborted) return null;

  const mappedHistory = mapAngelOneCandleRows(
    extractAngelOneCandleRows(history.data),
  );
  const candles = mappedHistory.candles.slice(-input.limit);

  if (candles.length === 0) return null;

  const fetchedAt = new Date().toISOString();
  const lastCandle = candles[candles.length - 1];

  return {
    exchange: input.exchange,
    symbol: input.symbol,
    interval: input.interval,
    currency: 'INR',
    candles,
    isCached: false,
    duplicateCountRemoved: mappedHistory.duplicateCountRemoved,
    provenance: {
      sourceId: 'ANGEL_ONE',
      sourceName: 'Angel One SmartAPI',
      feedMode: 'HISTORICAL' as HistoricalCandleSeriesDto['provenance']['feedMode'],
      isLive: false,
      isDelayed: false,
      delayMinutes: null,
      marketTimestamp: lastCandle.timestamp,
      sourceTimestamp: lastCandle.timestamp,
      fetchedAt,
      receivedAt: fetchedAt,
      timezone: 'Asia/Kolkata',
      disclaimer:
        'Historical candles supplied by the connected Angel One account. Historical data is not a live market feed.',
    },
  };
}

async function loadAngelOneChartQuote(
  executeWithAuth: <T>(operation: (token: string) => Promise<T>) => Promise<T>,
  input: {
    exchange: ExchangeCode;
    symbol: string;
    signal: AbortSignal;
  },
): Promise<NormalizedMarketQuoteDto | null> {
  if (
    input.signal.aborted ||
    (input.exchange !== 'NSE' && input.exchange !== 'BSE')
  ) {
    return null;
  }

  const resolved = await executeWithAuth((token) =>
    resolveAngelOneCashEquityInstruments(
      token,
      [{ exchange: input.exchange as 'NSE' | 'BSE', symbol: input.symbol }],
      input.signal,
    ),
  );

  if (input.signal.aborted) return null;

  const expectedSymbol = `${input.symbol}-EQ`.toUpperCase();
  const instrument =
    (resolved.instruments ?? []).find(
      (item) =>
        item.exch_seg.toUpperCase() === input.exchange &&
        item.symbol.toUpperCase() === expectedSymbol,
    ) ??
    (resolved.instruments ?? []).find(
      (item) =>
        item.exch_seg.toUpperCase() === input.exchange &&
        item.symbol.toUpperCase() === input.symbol.toUpperCase(),
    );

  if (!instrument || !/^\d{1,25}$/.test(instrument.token)) return null;

  const response = await executeWithAuth((token) =>
    fetchAngelOneQuotes(
      token,
      {
        mode: 'FULL',
        exchangeTokens: {
          [input.exchange]: [instrument.token],
        },
      },
      input.signal,
    ),
  );

  if (input.signal.aborted) return null;

  const payload = response.data as Record<string, unknown> | null;
  if (!payload || typeof payload !== 'object') return null;

  const containers = [
    payload,
    payload.data,
    payload.response,
    payload.result,
  ].filter(
    (value): value is Record<string, unknown> =>
      Boolean(value) && typeof value === 'object' && !Array.isArray(value),
  );

  let fetched: Record<string, unknown> | undefined;

  for (const container of containers) {
    const rows = container.fetched;
    if (Array.isArray(rows)) {
      fetched = rows.find((row) => {
        if (!row || typeof row !== 'object') return false;
        const item = row as Record<string, unknown>;
        return String(item.symbolToken ?? item.token ?? '') === instrument.token;
      }) as Record<string, unknown> | undefined;

      if (fetched) break;
    }
  }

  if (!fetched) return null;

  const numeric = (value: unknown): number | null => {
    if (value === null || value === undefined || value === '') return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  };

  const lastPrice = numeric(fetched.ltp);
  if (lastPrice === null || lastPrice <= 0) return null;

  const previousClose = numeric(fetched.close);
  const change =
    numeric(fetched.netChange) ??
    (previousClose !== null ? lastPrice - previousClose : null);

  const changePercent =
    numeric(fetched.percentChange) ??
    (previousClose !== null && previousClose !== 0 && change !== null
      ? (change / previousClose) * 100
      : null);

  const fetchedAt = new Date().toISOString();
  const rawTimestamp =
    fetched.exchFeedTime ??
    fetched.exchangeTimeStamp ??
    fetched.timestamp;

  const parsedTimestamp = rawTimestamp ? new Date(String(rawTimestamp)) : null;
  const marketTimestamp =
    parsedTimestamp && Number.isFinite(parsedTimestamp.getTime())
      ? parsedTimestamp.toISOString()
      : fetchedAt;

  return {
    exchange: input.exchange,
    symbol: input.symbol,
    companyName: instrument.name ?? null,
    instrumentType: 'EQUITY',
    currency: 'INR',
    lastPrice,
    previousClose,
    change,
    changePercent,
    open: numeric(fetched.open),
    high: numeric(fetched.high),
    low: numeric(fetched.low),
    volume: numeric(fetched.tradeVolume),
    freshness: 'DELAYED',
    isCached: false,
    cachedAt: null,
    provenance: {
      sourceId: 'ANGEL_ONE',
      sourceName: 'Angel One SmartAPI REST Quote',
      feedMode: 'DELAYED',
      isLive: false,
      isDelayed: true,
      delayMinutes: null,
      marketTimestamp,
      exchangeTimestamp: marketTimestamp,
      sourceTimestamp: marketTimestamp,
      fetchedAt,
      receivedAt: fetchedAt,
      timezone: 'Asia/Kolkata',
      disclaimer:
        'Angel One REST quote. Exchange entitlement and real-time delivery status are not independently verified. Use the connected WebSocket feed for live tick updates.',
    },
  };
}
export interface StockChartsPageProps {
  previewTier: SubscriptionTier;
  initialExchange?: ExchangeCode;
  initialSymbol?: string;
  onNavigate: (route: NavRouteId | 'login' | 'register') => void;
}

function loadRecentInstruments(): ChartInstrumentRef[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_INSTRUMENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is ChartInstrumentRef =>
          item &&
          (item.exchange === 'NSE' || item.exchange === 'BSE') &&
          typeof item.symbol === 'string' &&
          SYMBOL_REGEX.test(item.symbol),
      )
      .slice(0, MAX_RECENT_INSTRUMENTS);
  } catch {
    return [];
  }
}

function persistRecentInstruments(items: ChartInstrumentRef[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      RECENT_INSTRUMENTS_KEY,
      JSON.stringify(items.slice(0, MAX_RECENT_INSTRUMENTS)),
    );
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

interface ChartLoadErrorState {
  code: string;
  status: number;
  message: string;
}

export function StockChartsPage({
  previewTier,
  initialExchange,
  initialSymbol,
  onNavigate,
}: StockChartsPageProps) {
  const { user, accessToken, plan, isAuthenticated, executeWithAuth } = useAuth();
  const canvasRef = useRef<TradingChartCanvasHandle | null>(null);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  // Retain the newest validated broker tick while initial REST history/quote
  // requests are in flight, then replay it so slower REST responses cannot
  // overwrite a newer live market event.
  const latestLiveTickRef = useRef<
    (AngelOneLiveChartTick & { sequence: bigint }) | null
  >(null);

  // Selected instrument (exchange-qualified; never claims listing until verified)
  const [instrument, setInstrument] = useState<ChartInstrumentRef>(() => ({
    exchange: initialExchange ?? 'NSE',
    symbol: (initialSymbol ?? 'TCS').trim().toUpperCase(),
    companyName: null,
  }));

  // Sync deep-linked exchange/symbol prop updates
  useEffect(() => {
    if (initialExchange && initialSymbol) {
      const clean = initialSymbol.trim().toUpperCase();
      if (SYMBOL_REGEX.test(clean)) {
        setInstrument((prev) =>
          prev.exchange === initialExchange && prev.symbol === clean
            ? prev
            : { exchange: initialExchange, symbol: clean, companyName: null },
        );
      }
    }
  }, [initialExchange, initialSymbol]);

  // Provider capability report
  const [providerReport, setProviderReport] = useState<ProviderStatusReportDto | null>(null);

  // Instrument search state
  const [searchExchange, setSearchExchange] = useState<'ALL' | ExchangeCode>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchResults, setSearchResults] = useState<InstrumentDirectoryRecordDto[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [recentInstruments, setRecentInstruments] = useState<ChartInstrumentRef[]>(loadRecentInstruments);

  // Verified market data state
  const [timeframe, setTimeframe] = useState<ChartIntervalDto>('1D');
  const [chartType, setChartType] = useState<ChartVisualType>('candlestick');
  const [series, setSeries] = useState<HistoricalCandleSeriesDto | null>(null);
  const [quote, setQuote] = useState<NormalizedMarketQuoteDto | null>(null);
  const [instrumentDetail, setInstrumentDetail] = useState<InstrumentDirectoryRecordDto | null>(null);
  const [loadingChart, setLoadingChart] = useState(false);
  const [chartError, setChartError] = useState<ChartLoadErrorState | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [liveChartStatus, setLiveChartStatus] = useState<
    'DISCONNECTED' | 'CONNECTING' | 'WAITING_FOR_TICK' | 'CONNECTED' | 'RECONNECTING' | 'UNAVAILABLE' | 'EXPIRED'
  >('DISCONNECTED');
  const [liveChartUpdatedAt, setLiveChartUpdatedAt] = useState<string | null>(null);

  // A connected socket is not sufficient evidence of a fresh price. Once the
  // last actual exchange tick ages out, downgrade its provenance until a new
  // tick arrives rather than continuing to label an old value as live.
  useEffect(() => {
    if (!liveChartUpdatedAt) return;

    const markStaleWhenNeeded = () => {
      const tickAge = Date.now() - Date.parse(liveChartUpdatedAt);
      if (!Number.isFinite(tickAge) || tickAge <= 60_000) return;

      setQuote((previous) => previous?.provenance.sourceId === 'ANGEL_ONE' && previous.provenance.isLive
        ? {
            ...previous,
            freshness: 'STALE',
            provenance: {
              ...previous.provenance,
              isLive: false,
              disclaimer: 'The last Angel One WebSocket tick is older than 60 seconds; awaiting a new exchange tick.',
            },
          }
        : previous);

      setSeries((previous) => previous?.provenance.sourceId === 'ANGEL_ONE' && previous.provenance.isLive
        ? {
            ...previous,
            freshness: 'STALE',
            provenance: {
              ...previous.provenance,
              isLive: false,
              disclaimer: 'The last Angel One WebSocket tick is older than 60 seconds; awaiting a new exchange tick.',
            },
          }
        : previous);

      setLiveChartStatus((current) => current === 'CONNECTED' ? 'WAITING_FOR_TICK' : current);
    };

    const timer = window.setInterval(markStaleWhenNeeded, 5_000);
    markStaleWhenNeeded();
    return () => window.clearInterval(timer);
  }, [liveChartUpdatedAt]);


  // Indicators, Volume, Crosshair, Drawings, Fullscreen
  const [indicators, setIndicators] = useState<IndicatorConfig[]>(DEFAULT_INDICATORS);
  const [indicatorPanelOpen, setIndicatorPanelOpen] = useState(false);
  const [showVolume, setShowVolume] = useState(true);
  const [crosshair, setCrosshair] = useState<CrosshairInspection | null>(null);
  const [drawingTool, setDrawingTool] = useState<DrawingToolMode>('crosshair');
  const [drawingsByInstrument, setDrawingsByInstrument] = useState<Record<string, ChartDrawing[]>>({});
  const [selectedDrawingId, setSelectedDrawingId] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [chartHeight, setChartHeight] = useState(520);

  // Watchlist integration state
  const [watchlists, setWatchlists] = useState<WatchlistWithItemsDto[]>([]);
  const [selectedWatchlistId, setSelectedWatchlistId] = useState('');
  const [watchlistBusy, setWatchlistBusy] = useState(false);
  const [watchlistFeedback, setWatchlistFeedback] = useState<string | null>(null);
  const [watchlistError, setWatchlistError] = useState<string | null>(null);

  const activeProviderCap = useMemo(() => {
    if (!providerReport) return null;
    return (
      providerReport.providers.find((p) => p.providerId === providerReport.activeProviderId) ?? null
    );
  }, [providerReport]);

  const providerConfigured = Boolean(providerReport?.runtimeFeedConfigured);
  const providerSupportedIntervals = activeProviderCap?.supportedIntervals ?? null;

  // Strictly server-driven entitlement resolution (guest preview switcher NEVER overrides real server tier)
  const entitlements = useMemo(
    () =>
      resolveChartEntitlements({
        authenticatedUserTier: isAuthenticated && user ? user.tier : null,
        plan: isAuthenticated ? plan : null,
        providerSupportedIntervals,
      }),
    [isAuthenticated, user, plan, providerSupportedIntervals],
  );

  // Responsive chart height matching desktop/tablet/mobile viewports
  useEffect(() => {
    const updateHeight = () => {
      if (isFullscreen) {
        setChartHeight(Math.max(420, window.innerHeight - 280));
        return;
      }
      if (window.innerWidth < 640) {
        setChartHeight(360);
      } else if (window.innerWidth < 1024) {
        setChartHeight(440);
      } else {
        setChartHeight(520);
      }
    };
    updateHeight();
    window.addEventListener('resize', updateHeight);
    return () => window.removeEventListener('resize', updateHeight);
  }, [isFullscreen]);

  // Close search dropdown on outside click
  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  // Load provider capability report once on mount
  useEffect(() => {
    const controller = new AbortController();
    fetchProviderStatusReport(controller.signal)
      .then(setProviderReport)
      .catch(() => {
        // Keep null; chart endpoint itself will report honest provider error
      });
    return () => controller.abort();
  }, []);

  // Load authenticated user's persistent watchlists
  const loadWatchlists = useCallback(async () => {
    if (!isAuthenticated) {
      setWatchlists([]);
      setSelectedWatchlistId('');
      return;
    }
    try {
      const res = await executeWithAuth((token) => fetchWatchlists(token));
      setWatchlists(res.watchlists);
      setSelectedWatchlistId((prev) =>
        prev && res.watchlists.some((w) => w.id === prev)
          ? prev
          : res.watchlists[0]?.id ?? '',
      );
    } catch {
      // Non-fatal on chart view
    }
  }, [executeWithAuth, isAuthenticated]);

  useEffect(() => {
    void loadWatchlists();
  }, [loadWatchlists]);

  // Debounced instrument search: connected users use their Angel One instrument master.
  useEffect(() => {
    const trimmed = searchQuery.trim();

    if (!trimmed) {
      setSearchLoading(false);
      setSearchResults([]);
      setSearchError(null);
      return;
    }

    const controller = new AbortController();
    setSearchLoading(true);
    setSearchError(null);

    const timer = setTimeout(() => {
      const loadResults = async () => {
        try {
          let items: InstrumentDirectoryRecordDto[];

          if (isAuthenticated) {
            const result = await executeWithAuth((token) =>
              searchAngelOneInstruments(
                token,
                {
                  query: trimmed,
                  exchange: searchExchange,
                  limit: 12,
                },
                controller.signal,
              ),
            );

            const fetchedAt = new Date().toISOString();

            items = (result.instruments ?? [])
              .filter((item) =>
                ['NSE', 'BSE'].includes(item.exch_seg.toUpperCase()),
              )
              .map((item: AngelOneInstrumentDto): InstrumentDirectoryRecordDto => ({
                instrumentId: `ANGEL_ONE:${item.exch_seg.toUpperCase()}:${item.token}`,
                exchange: item.exch_seg.toUpperCase() as ExchangeCode,
                symbol: item.symbol.replace(/-EQ$/i, ''),
                companyName: item.name || item.symbol.replace(/-EQ$/i, ''),
                instrumentType: 'EQUITY',
                isin: null,
                exchangeToken: item.token,
                tradingStatus: null,
                sector: null,
                directoryUpdatedAt: fetchedAt,
                provenance: {
                  sourceId: 'ANGEL_ONE',
                  sourceName: 'Angel One SmartAPI Instrument Master',
                  feedMode: 'HISTORICAL',
                  isLive: false,
                  isDelayed: false,
                  delayMinutes: null,
                  marketTimestamp: fetchedAt,
                  sourceTimestamp: fetchedAt,
                  fetchedAt,
                  receivedAt: fetchedAt,
                  timezone: 'Asia/Kolkata',
                  disclaimer:
                    'Instrument metadata supplied by the connected Angel One instrument master. This does not represent a live quote.',
                },
              }));
          } else {
            const result = await searchMarketInstruments(
              { q: trimmed, exchange: searchExchange, page: 1, limit: 12 },
              controller.signal,
            );

            items = result.items;
          }

          if (controller.signal.aborted) return;

          setSearchResults(items);

          if (items.length === 0) {
            setSearchError(
              `No verified NSE/BSE instruments found matching "${trimmed}".`,
            );
          }
        } catch (err: unknown) {
          if (
            controller.signal.aborted ||
            (err instanceof Error && err.name === 'AbortError')
          ) {
            return;
          }

          setSearchResults([]);

          if (
            err instanceof ApiHttpError &&
            err.code === 'PROVIDER_NOT_CONFIGURED'
          ) {
            setSearchError(
              isAuthenticated
                ? 'Angel One instrument search is unavailable. Check your broker connection and try again.'
                : 'Chart data unavailable — configure a verified market data provider.',
            );
          } else {
            setSearchError(
              err instanceof Error
                ? err.message
                : 'Unable to search instrument master.',
            );
          }
        } finally {
          if (!controller.signal.aborted) {
            setSearchLoading(false);
          }
        }
      };

      void loadResults();
    }, 240);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery, searchExchange, isAuthenticated, executeWithAuth]);
  // Load historical candles, verified quote, and instrument details with cancellation on instrument/timeframe change
  useEffect(() => {
    const controller = new AbortController();
    const tfDef = CHART_TIMEFRAMES.find((t) => t.id === timeframe) ?? CHART_TIMEFRAMES[6];
    const isManualRefresh = refreshNonce > 0;
    const bufferedTick = latestLiveTickRef.current;
    if (!matchesAngelOneLiveChartTick(bufferedTick, {
      exchange: instrument.exchange,
      symbol: instrument.symbol,
      interval: timeframe,
    }) || !isRecentAngelOneLiveChartTick(bufferedTick)) {
      latestLiveTickRef.current = null;
    }

    setLoadingChart(true);
    setChartError(null);
    setCrosshair(null);

    const loadAll = async () => {
      try {
        const historyPromise = (async () => {
          if (isAuthenticated) {
            const angelOneSeries = await loadAngelOneHistoricalSeries(
              executeWithAuth,
              {
                exchange: instrument.exchange,
                symbol: instrument.symbol,
                interval: timeframe,
                limit: tfDef.defaultLimit,
                signal: controller.signal,
              },
            );

            if (controller.signal.aborted) {
              throw new DOMException('Request aborted', 'AbortError');
            }

            if (!angelOneSeries) {
              throw new Error(
                'Angel One historical candles are unavailable for this instrument or timeframe. No alternate provider was used.',
              );
            }

            return { series: angelOneSeries };
          }

          return fetchHistoricalCandles(
            {
              exchange: instrument.exchange,
              symbol: instrument.symbol,
              interval: timeframe,
              limit: tfDef.defaultLimit,
              refresh: isManualRefresh,
            },
            accessToken,
            controller.signal,
          );
        })();

        const quotePromise = isAuthenticated
          ? loadAngelOneChartQuote(executeWithAuth, {
              exchange: instrument.exchange,
              symbol: instrument.symbol,
              signal: controller.signal,
            })
          : fetchMarketQuote(
              instrument.exchange,
              instrument.symbol,
              isManualRefresh,
              controller.signal,
            ).then((result) => result.quote);

        const detailPromise = isAuthenticated
          ? executeWithAuth((token) =>
              resolveAngelOneCashEquityInstruments(
                token,
                [{
                  exchange: instrument.exchange as 'NSE' | 'BSE',
                  symbol: instrument.symbol,
                }],
                controller.signal,
              ),
            ).then((result) => {
              const expectedSymbol = `${instrument.symbol}-EQ`.toUpperCase();

              const resolvedInstrument =
                (result.instruments ?? []).find(
                  (item) =>
                    item.exch_seg.toUpperCase() === instrument.exchange &&
                    item.symbol.toUpperCase() === expectedSymbol,
                ) ??
                (result.instruments ?? []).find(
                  (item) =>
                    item.exch_seg.toUpperCase() === instrument.exchange &&
                    item.symbol.toUpperCase() === instrument.symbol.toUpperCase(),
                );

              if (!resolvedInstrument) {
                throw new Error('Instrument details are unavailable in the Angel One instrument master.');
              }

              const fetchedAt = new Date().toISOString();

              return {
                instrument: {
                  instrumentId: `ANGEL_ONE:${instrument.exchange}:${resolvedInstrument.token}`,
                  exchange: instrument.exchange,
                  symbol: resolvedInstrument.symbol.replace(/-EQ$/i, ''),
                  companyName:
                    resolvedInstrument.name ||
                    resolvedInstrument.symbol.replace(/-EQ$/i, ''),
                  instrumentType: 'EQUITY' as const,
                  isin: null,
                  exchangeToken: resolvedInstrument.token,
                  tradingStatus: null,
                  sector: null,
                  directoryUpdatedAt: fetchedAt,
                  provenance: {
                    sourceId: 'ANGEL_ONE',
                    sourceName: 'Angel One SmartAPI Instrument Master',
                    feedMode: 'HISTORICAL' as const,
                    isLive: false,
                    isDelayed: false,
                    delayMinutes: null,
                    marketTimestamp: fetchedAt,
                    sourceTimestamp: fetchedAt,
                    fetchedAt,
                    receivedAt: fetchedAt,
                    timezone: 'Asia/Kolkata',
                    disclaimer:
                      'Instrument details supplied by the connected Angel One instrument master. Company fundamentals, sector and ISIN are not provided by this lookup.',
                  },
                },
              };
            })
          : fetchInstrumentDetail(
              instrument.exchange,
              instrument.symbol,
              controller.signal,
            );

        const [historyOutcome, quoteOutcome, detailOutcome] = await Promise.allSettled([
          historyPromise,
          quotePromise,
          detailPromise,
        ]);

        if (controller.signal.aborted) return;

        if (detailOutcome.status === 'fulfilled') {
          setInstrumentDetail(detailOutcome.value.instrument);
          const verifiedName = detailOutcome.value.instrument.companyName;
          setInstrument((prev) =>
            prev.exchange === instrument.exchange &&
            prev.symbol === instrument.symbol &&
            prev.companyName !== verifiedName
              ? {
                  ...prev,
                  companyName: verifiedName,
                  instrumentType: detailOutcome.value.instrument.instrumentType,
                  isin: detailOutcome.value.instrument.isin,
                }
              : prev,
          );
          setRecentInstruments((prev) => {
            const next: ChartInstrumentRef[] = [
              {
                exchange: instrument.exchange,
                symbol: instrument.symbol,
                companyName: verifiedName,
                instrumentType: detailOutcome.value.instrument.instrumentType,
                isin: detailOutcome.value.instrument.isin,
              },
              ...prev.filter(
                (r) => !(r.exchange === instrument.exchange && r.symbol === instrument.symbol),
              ),
            ].slice(0, MAX_RECENT_INSTRUMENTS);
            persistRecentInstruments(next);
            return next;
          });
        } else {
          setInstrumentDetail(null);
        }

        if (quoteOutcome.status === 'fulfilled') {
          const resolvedQuote = quoteOutcome.value;
          const latestTick = latestLiveTickRef.current;
          const quoteWithLatestTick = matchesAngelOneLiveChartTick(latestTick, {
            exchange: instrument.exchange,
            symbol: instrument.symbol,
            interval: timeframe,
          }) && isRecentAngelOneLiveChartTick(latestTick)
            ? applyAngelOneLiveQuoteTick(resolvedQuote, latestTick)
            : resolvedQuote;
          setQuote(quoteWithLatestTick);
          const qName = quoteWithLatestTick?.companyName;
          if (qName) {
            setInstrument((prev) =>
              prev.companyName ? prev : { ...prev, companyName: qName },
            );
          }
        } else {
          const latestTick = latestLiveTickRef.current;
          setQuote(matchesAngelOneLiveChartTick(latestTick, {
            exchange: instrument.exchange,
            symbol: instrument.symbol,
            interval: timeframe,
          }) && isRecentAngelOneLiveChartTick(latestTick)
            ? applyAngelOneLiveQuoteTick(null, latestTick)
            : null);
        }

        if (historyOutcome.status === 'fulfilled') {
          const latestTick = latestLiveTickRef.current;
          const loadedSeries = historyOutcome.value.series;
          const seriesWithLatestTick = matchesAngelOneLiveChartTick(latestTick, {
            exchange: instrument.exchange,
            symbol: instrument.symbol,
            interval: timeframe,
          }) && isRecentAngelOneLiveChartTick(latestTick)
            ? applyAngelOneLiveTickToSeries(loadedSeries, latestTick)
            : loadedSeries;
          setSeries(seriesWithLatestTick);
          setChartError(null);
        } else {
          const reason = historyOutcome.reason;
          if (reason instanceof Error && reason.name === 'AbortError') return;
          setSeries(null);
          if (reason instanceof ApiHttpError) {
            setChartError({
              code: reason.code,
              status: reason.status,
              message: reason.message,
            });
          } else {
            setChartError({
              code: 'NETWORK_ERROR',
              status: 0,
              message: reason instanceof Error ? reason.message : 'Unable to fetch historical candle data.',
            });
          }
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoadingChart(false);
        }
      }
    };

    void loadAll();
    return () => controller.abort();
  }, [instrument.exchange, instrument.symbol, timeframe, accessToken, isAuthenticated, executeWithAuth, refreshNonce]);

  // Angel One live chart feed: server-side broker session, authenticated SSE,
  // cash-equity token resolution, and in-place OHLC candle updates.
  useEffect(() => {
    if (
      !isAuthenticated ||
      (instrument.exchange !== 'NSE' && instrument.exchange !== 'BSE') ||
      !ANGEL_ONE_CHART_INTERVALS[timeframe]
    ) {
      setLiveChartStatus('DISCONNECTED');
      setLiveChartUpdatedAt(null);
      return;
    }

    const controller = new AbortController();
    let active = true;
    let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
    let subscriptionStarted = false;
    let tokenList: Array<{ exchangeType: 1 | 3; tokens: string[] }> = [];

    const stopFeed = async () => {
      active = false;
      controller.abort();

      try {
        await reader?.cancel();
      } catch {
        // Stream may already be closed.
      }

      if (subscriptionStarted && tokenList.length > 0) {
        await executeWithAuth((token) =>
          unsubscribeAngelOneFeed(token, { mode: 2, tokenList }),
        ).catch(() => undefined);
      }
    };

    const startFeed = async () => {
      try {
        setLiveChartStatus('CONNECTING');
        setLiveChartUpdatedAt(null);

        const session = await executeWithAuth((token) =>
          fetchAngelOneSession(token, controller.signal),
        );

        if (controller.signal.aborted || !session.connected) {
          if (active) setLiveChartStatus('DISCONNECTED');
          return;
        }

        const resolved = await executeWithAuth((token) =>
          resolveAngelOneCashEquityInstruments(
            token,
            [{ exchange: instrument.exchange as 'NSE' | 'BSE', symbol: instrument.symbol }],
            controller.signal,
          ),
        );

        if (controller.signal.aborted) return;

        const expected = `${instrument.symbol}-EQ`.toUpperCase();
        const match =
          resolved.instruments?.find(
            (item) =>
              item.exch_seg.toUpperCase() === instrument.exchange &&
              item.symbol.toUpperCase() === expected,
          ) ??
          resolved.instruments?.find(
            (item) =>
              item.exch_seg.toUpperCase() === instrument.exchange &&
              item.symbol.toUpperCase() === instrument.symbol.toUpperCase(),
          );

        if (!match || !/^\d{1,25}$/.test(match.token)) {
          if (active) setLiveChartStatus('UNAVAILABLE');
          return;
        }

        const exchangeType: 1 | 3 = instrument.exchange === 'NSE' ? 1 : 3;
        tokenList = [{ exchangeType, tokens: [String(match.token)] }];

        let lastAppliedExchangeTime = 0;
        let lastAppliedSequence = -1n;
        let sessionExpired = false;

        const consume = async () => {
          const currentReader = reader;
          if (!currentReader) return;

          const decoder = new TextDecoder();
          let buffer = '';

          while (active && !controller.signal.aborted && !sessionExpired) {
            const result = await currentReader.read();
            if (result.done) return;

            buffer += decoder.decode(result.value, { stream: true });
            const frames = buffer.split(/\r?\n\r?\n/);
            buffer = frames.pop() ?? '';

            for (const frame of frames) {
              let eventName = 'message';
              const dataLines: string[] = [];

              for (const line of frame.split(/\r?\n/)) {
                if (line.startsWith('event:')) eventName = line.slice(6).trim();
                if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
              }

              if (!dataLines.length) continue;

              let payload: any;
              try {
                payload = JSON.parse(dataLines.join('\n'));
              } catch {
                continue;
              }

              if (!active) return;

              if (eventName === 'status') {
                const status = String(payload?.status ?? '').toUpperCase();

                if (status === 'CONNECTED') {
                  setLiveChartStatus('WAITING_FOR_TICK');
                } else if (status === 'CONNECTING') {
                  setLiveChartStatus('RECONNECTING');
                } else if (status === 'EXPIRED') {
                  sessionExpired = true;
                  setLiveChartStatus('EXPIRED');
                  return;
                } else if (status === 'DISCONNECTED' || status === 'STOPPED') {
                  setLiveChartStatus('DISCONNECTED');
                }
                continue;
              }

              if (eventName === 'feed-error' || eventName === 'feedError') {
                setLiveChartStatus('UNAVAILABLE');
                return;
              }

              if (eventName !== 'tick') continue;
              if (
                String(payload?.token ?? '') !== String(match.token) ||
                Number(payload?.exchangeType) !== exchangeType
              ) continue;

              const price = Number(payload?.lastTradedPrice);
              const exchangeTime = Number(payload?.exchangeTimestamp);
              const sequenceRaw = String(payload?.sequenceNumber ?? '');

              if (
                !Number.isFinite(price) ||
                price <= 0 ||
                !Number.isSafeInteger(exchangeTime) ||
                exchangeTime <= 0 ||
                !/^\d+$/.test(sequenceRaw)
              ) continue;

              let sequence: bigint;
              try {
                sequence = BigInt(sequenceRaw);
              } catch {
                continue;
              }

              // Reject out-of-order and duplicate exchange ticks, including
              // duplicates replayed after an SSE transport reconnect.
              if (
                exchangeTime < lastAppliedExchangeTime ||
                (exchangeTime === lastAppliedExchangeTime &&
                  sequence <= lastAppliedSequence)
              ) continue;

              const bucket = getAngelOneChartBucket(exchangeTime, timeframe);
              if (!bucket) continue;

              lastAppliedExchangeTime = exchangeTime;
              lastAppliedSequence = sequence;

              const receivedAt =
                typeof payload?.receivedAt === 'string'
                  ? payload.receivedAt
                  : new Date().toISOString();

              const exchangeTimestampIso = new Date(
                exchangeTime < 1_000_000_000_000 ? exchangeTime * 1000 : exchangeTime,
              ).toISOString();
              const liveTick: AngelOneLiveChartTick & { sequence: bigint } = {
                exchange: instrument.exchange,
                symbol: instrument.symbol,
                interval: timeframe,
                lastPrice: price,
                exchangeTimestamp: exchangeTimestampIso,
                receivedAt,
                sequence,
              };
              latestLiveTickRef.current = liveTick;

              setQuote((previousQuote) =>
                applyAngelOneLiveQuoteTick(previousQuote, {
                  exchange: instrument.exchange,
                  symbol: instrument.symbol,
                  lastPrice: price,
                  exchangeTimestamp: exchangeTimestampIso,
                  receivedAt,
                }),
              );

              setSeries((previous) => applyAngelOneLiveTickToSeries(previous, liveTick));

              setLiveChartUpdatedAt(receivedAt);
              setLiveChartStatus('CONNECTED');
            }
          }
        };

        const markChartStale = () => {
          setSeries((previous) =>
            previous?.provenance.sourceId === 'ANGEL_ONE' && previous.provenance.isLive
              ? {
                  ...previous,
                  freshness: 'STALE',
                  provenance: {
                    ...previous.provenance,
                    feedMode: 'HISTORICAL',
                    isLive: false,
                  },
                }
              : previous,
          );
        };

        const waitBeforeReconnect = (delayMs: number) =>
          new Promise<void>((resolve) => {
            let timer: ReturnType<typeof window.setTimeout> | undefined;
            let settled = false;
            const finish = () => {
              if (settled) return;
              settled = true;
              if (timer !== undefined) window.clearTimeout(timer);
              controller.signal.removeEventListener('abort', finish);
              resolve();
            };
            if (controller.signal.aborted) {
              finish();
              return;
            }
            controller.signal.addEventListener('abort', finish, { once: true });
            timer = window.setTimeout(finish, delayMs);
          });

        // Re-open the authenticated SSE transport if it drops. The broker
        // subscription is restored idempotently on each transport connection;
        // the backend retains the per-user SmartAPI subscription across SSE
        // reconnects and broker socket reconnects.
        let reconnectAttempt = 0;
        const maxReconnectAttempts = 8;

        while (
          active &&
          !controller.signal.aborted &&
          !sessionExpired &&
          reconnectAttempt <= maxReconnectAttempts
        ) {
          try {
            setLiveChartStatus(reconnectAttempt === 0 ? 'CONNECTING' : 'RECONNECTING');

            if (reconnectAttempt > 0) {
              const currentSession = await executeWithAuth((token) =>
                fetchAngelOneSession(token, controller.signal),
              );
              if (!currentSession.connected) {
                sessionExpired = true;
                setLiveChartStatus('EXPIRED');
                break;
              }
            }

            const response = await executeWithAuth((token) =>
              openAngelOneFeedStream(token, controller.signal),
            );
            if (!response.ok) {
              throw new Error(`Angel One chart stream returned HTTP ${response.status}.`);
            }
            if (!response.body) throw new Error('Angel One chart stream is unavailable.');
            reader = response.body.getReader();

            await executeWithAuth((token) =>
              subscribeAngelOneFeed(token, { mode: 2, tokenList }),
            );
            subscriptionStarted = true;
            if (!active || controller.signal.aborted) {
              await executeWithAuth((token) =>
                unsubscribeAngelOneFeed(token, { mode: 2, tokenList }),
              ).catch(() => undefined);
              subscriptionStarted = false;
              break;
            }
            await consume();
          } catch {
            // Transport errors are retried below with bounded exponential
            // backoff. Authentication/session expiry is reported separately.
          } finally {
            const finishedReader = reader;
            reader = null;
            if (finishedReader) {
              try {
                await finishedReader.cancel();
              } catch {
                // The transport may already have closed.
              }
              try {
                finishedReader.releaseLock();
              } catch {
                // A cancelled/closed reader may already be unlocked.
              }
            }
          }

          if (!active || controller.signal.aborted || sessionExpired) break;

          markChartStale();
          if (reconnectAttempt >= maxReconnectAttempts) break;

          setLiveChartStatus('RECONNECTING');
          const delayMs = Math.min(1_000 * 2 ** reconnectAttempt, 15_000);
          await waitBeforeReconnect(delayMs);
          reconnectAttempt += 1;
        }

        if (active && !controller.signal.aborted) {
          if (sessionExpired) {
            setLiveChartStatus('EXPIRED');
          } else if (reconnectAttempt >= maxReconnectAttempts) {
            setLiveChartStatus('UNAVAILABLE');
          } else {
            setLiveChartStatus('DISCONNECTED');
          }
        }

      } catch {
        if (active && !controller.signal.aborted) {
          setLiveChartStatus('UNAVAILABLE');
        }
      }
    };

    void startFeed();

    return () => {
      void stopFeed();
    };
  }, [
    isAuthenticated,
    instrument.exchange,
    instrument.symbol,
    timeframe,
    executeWithAuth,
  ]);
  const selectInstrument = useCallback(
    (exchange: ExchangeCode, symbol: string, companyName?: string | null) => {
      const clean = symbol.trim().toUpperCase();
      if (!SYMBOL_REGEX.test(clean)) return;
      setInstrument({ exchange, symbol: clean, companyName: companyName ?? null });
      setSearchOpen(false);
      setSearchQuery('');
      setSelectedDrawingId(null);
      setWatchlistFeedback(null);
      setWatchlistError(null);
      if (typeof window !== 'undefined') {
        window.location.hash = `#/stock-charts?exchange=${encodeURIComponent(exchange)}&symbol=${encodeURIComponent(clean)}`;
      }
    },
    [],
  );

  // Enforce entitlement cap when switching to Free tier
  const effectiveIndicators = useMemo(() => {
    let enabledSeen = 0;
    return indicators.map((ind) => {
      const allowedKind = entitlements.allowedIndicatorKinds.includes(ind.kind);
      if (!allowedKind || !ind.enabled) {
        return { ...ind, enabled: false };
      }
      enabledSeen++;
      if (enabledSeen > entitlements.maxIndicatorsPerChart) {
        return { ...ind, enabled: false };
      }
      return ind;
    });
  }, [indicators, entitlements]);

  const sanitized = useMemo(() => sanitizeCandles(series?.candles ?? []), [series]);
  const activeTimeframeDef =
    CHART_TIMEFRAMES.find((tf) => tf.id === timeframe) ?? CHART_TIMEFRAMES[6];

  const indicatorBundle = useMemo(
    () =>
      computeWorkspaceIndicators(
        sanitized.candles,
        effectiveIndicators,
        activeTimeframeDef.intraday,
      ),
    [sanitized.candles, effectiveIndicators, activeTimeframeDef.intraday],
  );

  const instrumentKey = `${instrument.exchange}:${instrument.symbol}`;
  const currentDrawings = drawingsByInstrument[instrumentKey] ?? [];

  const handleAddDrawing = useCallback(
    (drawing: ChartDrawing) => {
      setDrawingsByInstrument((prev) => ({
        ...prev,
        [instrumentKey]: [...(prev[instrumentKey] ?? []), drawing],
      }));
      setSelectedDrawingId(drawing.id);
      setDrawingTool('crosshair');
    },
    [instrumentKey],
  );

  const handleRemoveSelectedDrawing = () => {
    if (!selectedDrawingId) return;
    setDrawingsByInstrument((prev) => ({
      ...prev,
      [instrumentKey]: (prev[instrumentKey] ?? []).filter((d) => d.id !== selectedDrawingId),
    }));
    setSelectedDrawingId(null);
  };

  const handleClearDrawings = () => {
    setDrawingsByInstrument((prev) => ({ ...prev, [instrumentKey]: [] }));
    setSelectedDrawingId(null);
  };

  const handleToggleIndicator = (id: string) => {
    setIndicators((prev) => {
      const target = prev.find((i) => i.id === id);
      if (!target) return prev;
      if (!target.enabled) {
        const enabledCount = prev.filter(
          (i) => i.enabled && entitlements.allowedIndicatorKinds.includes(i.kind),
        ).length;
        if (enabledCount >= entitlements.maxIndicatorsPerChart) return prev;
      }
      return prev.map((i) => (i.id === id ? { ...i, enabled: !i.enabled } : i));
    });
  };

  const handleUpdateIndicator = (id: string, patch: Partial<IndicatorConfig>) => {
    setIndicators((prev) => prev.map((i) => (i.id === id ? { ...i, ...patch } : i)));
  };

  const handleRemoveIndicator = (id: string) => {
    setIndicators((prev) => prev.filter((i) => i.id !== id));
  };

  const handleAddIndicator = (kind: IndicatorKind) => {
    const preset = DEFAULT_INDICATORS.find((d) => d.kind === kind);
    const id = `${kind.toLowerCase()}-${Date.now()}`;
    setIndicators((prev) => [
      ...prev,
      preset
        ? { ...preset, id, enabled: true }
        : { id, kind, enabled: true, color: '#38BDF8', period: 14 },
    ]);
  };

  const handleAddCurrentToWatchlist = async () => {
    if (!isAuthenticated || !selectedWatchlistId) return;
    setWatchlistBusy(true);
    setWatchlistFeedback(null);
    setWatchlistError(null);
    try {
      const res = await executeWithAuth((token) =>
        addWatchlistSymbol(token, selectedWatchlistId, {
          exchange: instrument.exchange,
          symbol: instrument.symbol,
        }),
      );
      setWatchlistFeedback(res.validation.notice);
      await loadWatchlists();
    } catch (err) {
      setWatchlistError(err instanceof Error ? err.message : 'Unable to add symbol to watchlist.');
    } finally {
      setWatchlistBusy(false);
    }
  };

  const handleRemoveCurrentFromWatchlist = async (watchlistId: string, itemId: string) => {
    setWatchlistBusy(true);
    setWatchlistFeedback(null);
    setWatchlistError(null);
    try {
      await executeWithAuth((token) => removeWatchlistSymbol(token, watchlistId, itemId));
      setWatchlistFeedback(`Removed ${instrument.exchange}:${instrument.symbol} from watchlist.`);
      await loadWatchlists();
    } catch (err) {
      setWatchlistError(err instanceof Error ? err.message : 'Unable to remove symbol.');
    } finally {
      setWatchlistBusy(false);
    }
  };

  // Header display values (strictly from verified quote/series — NEVER fabricated)
  const latestCandle =
    sanitized.candles.length > 0 ? sanitized.candles[sanitized.candles.length - 1] : null;
  const activeInspection: CrosshairInspection | null = useMemo(() => {
    if (crosshair) return crosshair;
    if (!latestCandle) return null;
    const change = Number((latestCandle.close - latestCandle.open).toFixed(2));
    const changePercent =
      latestCandle.open > 0 ? Number(((change / latestCandle.open) * 100).toFixed(2)) : 0;
    return {
      time: latestCandle.time,
      timestamp: latestCandle.timestamp,
      open: latestCandle.open,
      high: latestCandle.high,
      low: latestCandle.low,
      close: latestCandle.close,
      volume: latestCandle.volume,
      change,
      changePercent,
      indicators: indicatorBundle.getValuesAtTime(latestCandle.time),
    };
  }, [crosshair, latestCandle, indicatorBundle]);

  const headerPrice = quote?.lastPrice ?? latestCandle?.close ?? null;
  const headerChange = quote?.change ?? null;
  const headerChangePct = quote?.changePercent ?? null;
  const headerProvenance = series?.provenance ?? quote?.provenance ?? null;
  const headerFreshness = series?.freshness ?? quote?.freshness ?? 'UNAVAILABLE';
  const isStale = headerFreshness === 'STALE';

  const feedVisualState = (() => {
    if (!headerProvenance) return 'awaiting_feed' as const;
    if (headerProvenance.feedMode === 'LIVE' && headerProvenance.isLive && headerFreshness === 'FRESH') {
      return 'live_licensed' as const;
    }
    return 'delayed' as const;
  })();

  const feedStatusText = (() => {
    if (!headerProvenance) return 'Feed Unconfigured';
    if (headerProvenance.feedMode === 'LIVE') {
      return headerProvenance.isLive && !isStale ? 'Verified Live' : 'Live Tick Stale';
    }
    if (headerProvenance.feedMode === 'DELAYED') {
      return headerProvenance.delayMinutes
        ? `Delayed (${headerProvenance.delayMinutes}m)`
        : 'Delayed Feed';
    }
    if (headerProvenance.feedMode === 'HISTORICAL') {
      return isStale ? 'Historical (Stale)' : 'Historical OHLCV';
    }
    return headerProvenance.feedMode;
  })();

  const activeWatchlistObj =
    watchlists.find((w) => w.id === selectedWatchlistId) ?? watchlists[0] ?? null;
  const isCurrentWatchlisted = Boolean(
    activeWatchlistObj?.items.some(
      (i) =>
        i.exchange === instrument.exchange &&
        i.symbol.toUpperCase() === instrument.symbol.toUpperCase(),
    ),
  );

  const handleManualSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = searchQuery.trim().toUpperCase();
    if (!raw) return;
    if (searchResults.length > 0) {
      const first = searchResults[0];
      selectInstrument(first.exchange, first.symbol, first.companyName);
      return;
    }
    const colonIdx = raw.indexOf(':');
    if (colonIdx > 0) {
      const exchPart = raw.slice(0, colonIdx);
      const symPart = raw.slice(colonIdx + 1);
      if ((exchPart === 'NSE' || exchPart === 'BSE') && SYMBOL_REGEX.test(symPart)) {
        selectInstrument(exchPart, symPart, null);
        return;
      }
    }
    if (SYMBOL_REGEX.test(raw)) {
      const fallbackExchange: ExchangeCode = searchExchange === 'BSE' ? 'BSE' : instrument.exchange;
      selectInstrument(fallbackExchange, raw, null);
    } else {
      setSearchError('Enter a valid NSE/BSE ticker symbol (e.g., TCS, RELIANCE, or BSE:500325).');
    }
  };

  const activeIndicatorCount = effectiveIndicators.filter((i) => i.enabled).length;
  const guestPreviewPaidMismatch = !isAuthenticated && previewTier === 'PAID';

  const errorBannerContent = (() => {
    if (!chartError) return null;
    if (chartError.code === 'PROVIDER_NOT_CONFIGURED') {
      return {
        title: 'Chart data unavailable — configure a verified market data provider.',
        detail:
          'Configure Twelve Data, Zerodha Kite Connect, or Upstox v2 server credentials in .env to render verified NSE/BSE OHLCV candles. No synthetic or mock chart bars are displayed.',
        canUpgrade: false,
      };
    }
    if (chartError.code === 'SUBSCRIPTION_TIER_REQUIRED') {
      return {
        title: 'Paid Intelligence Subscription Required (Server-Enforced)',
        detail: chartError.message,
        canUpgrade: true,
      };
    }
    if (chartError.code === 'ANGELONE_SESSION_REAUTH_REQUIRED') {
      return {
        title: 'Angel One Session Expired — Reconnect Required',
        detail:
          'Your Angel One broker session is no longer valid. Open Account & Security, reconnect your Angel One account, and then refresh the chart. No fallback provider was used for this expired session.',
        canUpgrade: false,
      };
    }
    if (chartError.code === 'CAPABILITY_NOT_SUPPORTED') {
      return {
        title: `Timeframe "${activeTimeframeDef.fullLabel}" Unavailable from Active Provider`,
        detail: chartError.message,
        canUpgrade: false,
      };
    }
    if (chartError.code === 'SYMBOL_NOT_FOUND') {
      return {
        title: `Instrument ${instrument.exchange}:${instrument.symbol} Not Found`,
        detail:
          'This symbol was not found in the active exchange directory. Verify the NSE/BSE exchange selection or search for a listed ticker.',
        canUpgrade: false,
      };
    }
    if (chartError.code === 'RATE_LIMITED') {
      return {
        title: 'Provider Rate Limit Reached',
        detail: 'Upstream market data provider throttled requests. Please retry after a brief pause.',
        canUpgrade: false,
      };
    }
    if (chartError.code === 'INVALID_RESPONSE') {
      return {
        title: 'Upstream OHLCV Validation Failed',
        detail: chartError.message,
        canUpgrade: false,
      };
    }
    return {
      title: 'Unable to Load Verified Historical Candles',
      detail: chartError.message,
      canUpgrade: false,
    };
  })();

  return (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-[var(--ts-z-overlay)] overflow-y-auto bg-[var(--ts-bg-canvas)] p-3 sm:p-5'
          : ''
      }
    >
      <ResponsiveContainer className="space-y-4">
        {/* Top Instrument Search & Quick Selector Bar */}
        <GlassCard padding="sm" className="space-y-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <form
              onSubmit={handleManualSearchSubmit}
              className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center"
            >
              <div className="w-full sm:w-32 shrink-0">
                <Select
                  aria-label="Search exchange filter"
                  compact
                  value={searchExchange}
                  onChange={(val) => setSearchExchange(val as 'ALL' | ExchangeCode)}
                  options={[
                    { value: 'ALL', label: 'NSE & BSE' },
                    { value: 'NSE', label: 'NSE Only' },
                    { value: 'BSE', label: 'BSE Only' },
                  ]}
                />
              </div>

              <div ref={searchBoxRef} className="relative flex-1 min-w-0 sm:max-w-md">
                <div className="relative flex items-center">
                  <Search
                    className="pointer-events-none absolute left-3 h-4 w-4 text-[var(--ts-text-muted)]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    aria-label="Search NSE or BSE company name or stock symbol"
                    placeholder="Search company or symbol (TCS, RELIANCE, 500325)..."
                    value={searchQuery}
                    onFocus={() => setSearchOpen(true)}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setSearchOpen(true);
                    }}
                    className="w-full rounded-lg border border-[var(--ts-border-default)] bg-[var(--ts-bg-elevated)] py-2 pl-9 pr-3 text-xs text-white placeholder:text-[var(--ts-text-subtle)] focus:border-[var(--ts-border-focus)]"
                  />
                </div>

                {searchOpen && (searchQuery.trim().length > 0 || searchResults.length > 0) && (
                  <div
                    role="listbox"
                    aria-label="Instrument search suggestions"
                    className="absolute left-0 right-0 top-full z-[var(--ts-z-dropdown)] mt-1.5 max-h-72 overflow-y-auto rounded-lg border border-[var(--ts-border-default)] bg-[var(--ts-bg-elevated)] shadow-[var(--ts-shadow-elevated)]"
                  >
                    {searchLoading ? (
                      <div className="p-3">
                        <LoadingSkeleton variant="line" rows={2} label="Searching verified instrument master" />
                      </div>
                    ) : searchResults.length > 0 ? (
                      <ul className="divide-y divide-[var(--ts-border-subtle)]">
                        {searchResults.map((item) => (
                          <li key={item.instrumentId}>
                            <button
                              type="button"
                              onClick={() =>
                                selectInstrument(item.exchange, item.symbol, item.companyName)
                              }
                              className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-xs hover:bg-[var(--ts-bg-surface)]"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="font-semibold text-white">{item.symbol}</span>
                                  <span className="text-emerald-400">{item.exchange}</span>
                                  <span className="text-[11px] text-[var(--ts-text-subtle)]">
                                    {item.instrumentType}
                                  </span>
                                </div>
                                <p className="truncate text-[var(--ts-text-muted)]">{item.companyName}</p>
                              </div>
                              {item.isin && (
                                <span className="hidden sm:inline text-[11px] text-[var(--ts-text-subtle)] ts-tabular shrink-0">
                                  {item.isin}
                                </span>
                              )}
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <div className="p-3 text-xs text-[var(--ts-text-muted)]">
                        {searchError ?? 'Type a company name or NSE/BSE ticker symbol.'}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <Select
                  aria-label="Active chart exchange"
                  compact
                  value={instrument.exchange}
                  onChange={(val) => selectInstrument(val as ExchangeCode, instrument.symbol, null)}
                  options={[
                    { value: 'NSE', label: 'NSE' },
                    { value: 'BSE', label: 'BSE' },
                  ]}
                />
                <SecondaryButton type="submit" size="sm">
                  Load
                </SecondaryButton>
              </div>
            </form>

            {/* Tier & Server Verification Context */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <TierBadge tier={entitlements.tier} />
              <span className="text-[var(--ts-text-muted)] ts-tabular">
                Indicators: {activeIndicatorCount}/{entitlements.maxIndicatorsPerChart}
              </span>
            </div>
          </div>

          {/* Recently Viewed Verified Instruments */}
          {recentInstruments.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto border-t border-[var(--ts-border-subtle)] pt-2 text-xs ts-no-scrollbar">
              <span className="shrink-0 text-[11px] text-[var(--ts-text-subtle)]">Recent:</span>
              {recentInstruments.map((rec) => {
                const isCurrent =
                  rec.exchange === instrument.exchange && rec.symbol === instrument.symbol;
                return (
                  <button
                    key={`${rec.exchange}:${rec.symbol}`}
                    type="button"
                    onClick={() => selectInstrument(rec.exchange, rec.symbol, rec.companyName)}
                    className={[
                      'shrink-0 whitespace-nowrap rounded-md border px-2 py-1 text-xs transition-colors',
                      isCurrent
                        ? 'border-[var(--ts-border-emerald)] bg-[var(--ts-color-primary-muted)] text-emerald-300'
                        : 'border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] text-[var(--ts-text-secondary)] hover:text-white',
                    ].join(' ')}
                  >
                    {rec.exchange}:{rec.symbol}
                  </button>
                );
              })}
            </div>
          )}
        </GlassCard>

        {/* Guest Preview Notice (Prevents illusion of bypassing backend entitlements) */}
        {guestPreviewPaidMismatch && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-4 py-2 text-xs text-amber-200"
          >
            <span>
              Guest UI preview mode does not unlock server-enforced Paid chart entitlements (such as 1-minute historical
              candles or advanced indicator tiers). Sign in with a Paid account to access Paid features.
            </span>
            <button
              type="button"
              onClick={() => onNavigate('plans-pricing')}
              className="font-medium text-emerald-300 hover:text-emerald-200 whitespace-nowrap"
            >
              View Plans →
            </button>
          </div>
        )}

        {/* Selected Instrument Header */}
        <GlassCard padding="md" className="space-y-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-bold text-white sm:text-xl truncate">
                  {instrumentDetail?.companyName ??
                    quote?.companyName ??
                    instrument.companyName ??
                    `${instrument.exchange}:${instrument.symbol}`}
                </h1>
                <span className="text-xs font-medium text-emerald-400 ts-tabular whitespace-nowrap">
                  {instrument.exchange}:{instrument.symbol}
                </span>
                <MarketStatusBadge state={feedVisualState} label={feedStatusText} />
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--ts-text-muted)]">
                <span>
                  Source: <strong className="text-slate-200">{headerProvenance?.sourceName ?? 'Unconfigured'}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span className="ts-tabular">
                  Updated:{' '}
                  {headerProvenance
                    ? formatIstTimestamp(
                        headerProvenance.sourceTimestamp ??
                          headerProvenance.exchangeTimestamp ??
                          headerProvenance.marketTimestamp,
                      )
                    : 'Not synced'}
                </span>
                {series?.isCached && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Cached response</span>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--ts-border-subtle)] pt-3 lg:border-t-0 lg:pt-0">
              <div>
                <div className="flex items-baseline gap-2.5">
                  <span className="text-2xl font-bold text-white ts-tabular">
                    {headerPrice !== null ? formatInrAmount(headerPrice) : 'Unavailable'}
                  </span>
                  {headerChangePct !== null ? (
                    <ProfitLossBadge
                      direction={
                        headerChangePct > 0
                          ? 'positive'
                          : headerChangePct < 0
                            ? 'negative'
                            : 'neutral'
                      }
                      valueText={`${headerChange !== null ? `${headerChange > 0 ? '+' : ''}${headerChange.toFixed(2)} ` : ''}(${headerChangePct > 0 ? '+' : ''}${headerChangePct.toFixed(2)}%)`}
                    />
                  ) : (
                    <span className="text-xs text-[var(--ts-text-subtle)] ts-tabular">
                      Change unavailable
                    </span>
                  )}
                </div>
                {headerProvenance && !headerProvenance.isLive && (
                  <p className="mt-0.5 text-[11px] text-[var(--ts-text-subtle)]">
                    {headerProvenance.feedMode === 'LIVE'
                      ? 'Last observed Angel One tick is stale; waiting for a new exchange tick.'
                      : headerProvenance.feedMode === 'DELAYED'
                        ? 'Delayed market quote — not real-time exchange tick data.'
                        : 'Historical candle close — not a live real-time price.'}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <SecondaryButton
                  size="sm"
                  active={isCurrentWatchlisted}
                  loading={watchlistBusy}
                  leftIcon={<Bookmark className="h-3.5 w-3.5" aria-hidden="true" />}
                  onClick={() => {
                    if (!isAuthenticated) {
                      onNavigate('login');
                    } else if (isCurrentWatchlisted && activeWatchlistObj) {
                      const entry = activeWatchlistObj.items.find(
                        (i) =>
                          i.exchange === instrument.exchange &&
                          i.symbol.toUpperCase() === instrument.symbol.toUpperCase(),
                      );
                      if (entry) void handleRemoveCurrentFromWatchlist(activeWatchlistObj.id, entry.id);
                    } else if (selectedWatchlistId) {
                      void handleAddCurrentToWatchlist();
                    } else {
                      onNavigate('watchlist');
                    }
                  }}
                >
                  {isCurrentWatchlisted ? 'Watchlisted' : 'Watchlist'}
                </SecondaryButton>

                <IconButton
                  size="sm"
                  label="Refresh market data"
                  icon={<RefreshCw className={`h-4 w-4 ${loadingChart ? 'animate-spin' : ''}`} aria-hidden="true" />}
                  onClick={() => setRefreshNonce((n) => n + 1)}
                />

                <IconButton
                  size="sm"
                  active={isFullscreen}
                  label={isFullscreen ? 'Exit fullscreen chart' : 'Fullscreen chart'}
                  icon={
                    isFullscreen ? (
                      <Minimize2 className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Maximize2 className="h-4 w-4" aria-hidden="true" />
                    )
                  }
                  onClick={() => setIsFullscreen((prev) => !prev)}
                />
              </div>
            </div>
          </div>
        </GlassCard>

        {/* Stale Data Warning */}
        {isStale && headerProvenance && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
            <span>
              Stale data notice: latest verified candle timestamp is{' '}
              <strong className="ts-tabular">
                {formatIstTimestamp(headerProvenance.exchangeTimestamp ?? headerProvenance.marketTimestamp)}
              </strong>
              . Do not interpret stale historical candles as current live market prices.
            </span>
          </div>
        )}

        {/* Main Workspace Grid: Chart Column + Side Panel */}
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_320px] items-start">
          {/* Main Chart Area */}
          <GlassCard padding="md" className="min-w-0 space-y-3">
            {/* Chart Controls Toolbar (Compact on Mobile, Full on Desktop) */}
            <div className="flex flex-col gap-2.5 border-b border-[var(--ts-border-subtle)] pb-3">
              {/* Row 1: Chart Type + Timeframe */}
              <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
                {/* Chart Type Selector */}
                <div
                  role="group"
                  aria-label="Chart type selector"
                  className="inline-flex items-center gap-1 overflow-x-auto rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-1 ts-no-scrollbar"
                >
                  {(
                    [
                      { id: 'candlestick', label: 'Candlestick' },
                      { id: 'line', label: 'Line' },
                      { id: 'area', label: 'Area' },
                      { id: 'bar', label: 'Bar' },
                    ] as Array<{ id: ChartVisualType; label: string }>
                  ).map((ct) => {
                    const allowed = entitlements.allowedChartTypes.includes(ct.id);
                    const active = chartType === ct.id;
                    return (
                      <button
                        key={ct.id}
                        type="button"
                        aria-pressed={active}
                        title={allowed ? ct.label : `${ct.label} chart requires Paid Intelligence Tier`}
                        onClick={() => {
                          if (!allowed) {
                            onNavigate('plans-pricing');
                            return;
                          }
                          setChartType(ct.id);
                        }}
                        className={[
                          'inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors',
                          active
                            ? 'bg-[var(--ts-bg-surface-active)] text-white'
                            : allowed
                              ? 'text-[var(--ts-text-muted)] hover:text-white'
                              : 'text-[var(--ts-text-subtle)] hover:text-amber-300',
                        ].join(' ')}
                      >
                        <span>{ct.label}</span>
                        {!allowed && <Lock className="h-3 w-3 text-amber-400" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>

                {/* Timeframe Selector (All 9 intervals with unambiguous labels) */}
                <div
                  role="group"
                  aria-label="Chart timeframe selector"
                  className="flex flex-wrap items-center gap-1 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-1 sm:inline-flex sm:flex-nowrap sm:overflow-x-auto ts-no-scrollbar"
                >
                  {CHART_TIMEFRAMES.map((tf) => {
                    const active = timeframe === tf.id;
                    const angelOneCanServe =
                      isAuthenticated &&
                      (instrument.exchange === 'NSE' || instrument.exchange === 'BSE') &&
                      Boolean(ANGEL_ONE_CHART_INTERVALS[tf.id]);

                    const supportedByProvider =
                      providerConfigured &&
                      (providerSupportedIntervals?.includes(tf.id) ?? false);

                    const supportedByAnySource =
                      supportedByProvider || angelOneCanServe;

                    const paidLocked =
                      tf.serverPaidOnly &&
                      (!entitlements.isServerVerifiedPaid || !entitlements.advancedChartsEnabled);

                    return (
                      <button
                        key={tf.id}
                        type="button"
                        disabled={paidLocked || !supportedByAnySource}
                        aria-pressed={active}
                        title={
                          !supportedByAnySource
                            ? `${tf.fullLabel} — Not supported by active provider`
                            : paidLocked
                              ? `${tf.fullLabel} — Paid Intelligence Tier (Server-enforced)`
                              : tf.fullLabel
                        }
                        onClick={() => {
                          if (paidLocked || !supportedByAnySource) return;
                          setTimeframe(tf.id);
                        }}
                        className={[
                          'inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium ts-tabular whitespace-nowrap shrink-0 transition-colors disabled:cursor-not-allowed disabled:opacity-60',
                          active
                            ? 'bg-[var(--ts-color-primary-muted)] text-emerald-300 border border-[var(--ts-border-emerald)]'
                            : !supportedByAnySource
                              ? 'text-[var(--ts-text-subtle)] opacity-55 hover:opacity-80'
                              : 'text-[var(--ts-text-muted)] hover:text-white',
                        ].join(' ')}
                      >
                        <span>{tf.shortLabel}</span>
                        {paidLocked && <Lock className="h-2.5 w-2.5 text-amber-400" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Row 2: Indicators, Volume, Drawing Tools, Zoom Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  className="flex flex-wrap items-center gap-2 text-xs"
                  role="status"
                  aria-live="polite"
                >
                  <span
                    className={`rounded-full border px-2.5 py-1 font-semibold tracking-wide ${
                      liveChartStatus === 'CONNECTED'
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                        : liveChartStatus === 'CONNECTING' || liveChartStatus === 'WAITING_FOR_TICK' || liveChartStatus === 'RECONNECTING'
                          ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                          : liveChartStatus === 'EXPIRED'
                            ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                            : 'border-slate-500/30 bg-slate-500/10 text-slate-400'
                    }`}
                  >
                    {liveChartStatus === 'CONNECTED'
                      ? 'LIVE FEED'
                      : liveChartStatus === 'WAITING_FOR_TICK'
                        ? 'WAITING FOR TICK'
                        : liveChartStatus === 'CONNECTING'
                        ? 'CONNECTING'
                        : liveChartStatus === 'RECONNECTING'
                          ? 'RECONNECTING'
                          : liveChartStatus === 'EXPIRED'
                            ? 'SESSION EXPIRED'
                            : liveChartStatus === 'UNAVAILABLE'
                              ? 'LIVE FEED UNAVAILABLE'
                              : 'LIVE FEED DISCONNECTED'}
                  </span>
                  {liveChartUpdatedAt && (
                    <span className="text-[var(--ts-text-muted)] ts-tabular">
                      Last tick: {new Date(liveChartUpdatedAt).toLocaleTimeString('en-IN', {
                        timeZone: 'Asia/Kolkata',
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <SecondaryButton
                    size="sm"
                    active={indicatorPanelOpen}
                    leftIcon={<SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />}
                    onClick={() => setIndicatorPanelOpen((prev) => !prev)}
                  >
                    Indicators ({activeIndicatorCount})
                  </SecondaryButton>

                  <SecondaryButton
                    size="sm"
                    active={showVolume}
                    leftIcon={<BarChart2 className="h-3.5 w-3.5" aria-hidden="true" />}
                    onClick={() => setShowVolume((prev) => !prev)}
                  >
                    Volume
                  </SecondaryButton>

                  <div
                    role="toolbar"
                    aria-label="Chart drawing tools"
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-1"
                  >
                    <IconButton
                      size="sm"
                      active={drawingTool === 'crosshair'}
                      label="Crosshair & select tool"
                      icon={<Crosshair className="h-3.5 w-3.5" aria-hidden="true" />}
                      onClick={() => setDrawingTool('crosshair')}
                    />
                    <IconButton
                      size="sm"
                      active={drawingTool === 'trendline'}
                      label="Draw trendline (click 2 points)"
                      icon={<TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />}
                      onClick={() => setDrawingTool('trendline')}
                    />
                    <IconButton
                      size="sm"
                      active={drawingTool === 'horizontal'}
                      label="Draw horizontal price line"
                      icon={<Minus className="h-3.5 w-3.5" aria-hidden="true" />}
                      onClick={() => setDrawingTool('horizontal')}
                    />
                    <button
                      type="button"
                      aria-pressed={drawingTool === 'support_resistance'}
                      title="Annotate user Support / Resistance level (not financial advice)"
                      onClick={() => setDrawingTool('support_resistance')}
                      className={[
                        'rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors',
                        drawingTool === 'support_resistance'
                          ? 'bg-[var(--ts-color-primary-muted)] text-emerald-300'
                          : 'text-[var(--ts-text-muted)] hover:text-white',
                      ].join(' ')}
                    >
                      S/R
                    </button>
                    {selectedDrawingId && (
                      <IconButton
                        size="sm"
                        label="Remove selected drawing"
                        icon={<Trash2 className="h-3.5 w-3.5 text-rose-400" aria-hidden="true" />}
                        onClick={handleRemoveSelectedDrawing}
                      />
                    )}
                    {currentDrawings.length > 0 && (
                      <IconButton
                        size="sm"
                        label="Clear all drawings"
                        icon={<Eraser className="h-3.5 w-3.5" aria-hidden="true" />}
                        onClick={handleClearDrawings}
                      />
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  <IconButton
                    size="sm"
                    label="Zoom in chart"
                    icon={<ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />}
                    onClick={() => canvasRef.current?.zoomIn()}
                  />
                  <IconButton
                    size="sm"
                    label="Zoom out chart"
                    icon={<ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />}
                    onClick={() => canvasRef.current?.zoomOut()}
                  />
                  <IconButton
                    size="sm"
                    label="Reset chart zoom and scale"
                    icon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
                    onClick={() => canvasRef.current?.resetView()}
                  />
                </div>
              </div>
            </div>

            {/* Expandable Technical Indicator Configuration Panel */}
            {indicatorPanelOpen && (
              <IndicatorControlsPanel
                indicators={indicators}
                entitlements={entitlements}
                onToggleIndicator={handleToggleIndicator}
                onUpdateIndicator={handleUpdateIndicator}
                onRemoveIndicator={handleRemoveIndicator}
                onAddIndicator={handleAddIndicator}
                onResetDefaults={() => setIndicators(DEFAULT_INDICATORS)}
                onClose={() => setIndicatorPanelOpen(false)}
                onUpgradeClick={() => onNavigate('plans-pricing')}
              />
            )}

            {/* Active Drawing Tool Hint & Session-Local Notice */}
            {(drawingTool !== 'crosshair' || currentDrawings.length > 0) && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] px-3 py-1.5 text-[11px] text-[var(--ts-text-muted)]">
                <span>
                  {drawingTool === 'trendline'
                    ? 'Trendline tool active: click two points on the price chart (Esc to cancel).'
                    : drawingTool === 'horizontal'
                      ? 'Horizontal line tool active: click on the price chart to mark a level.'
                      : drawingTool === 'support_resistance'
                        ? 'Support/Resistance tool active: click below close for User Support or above close for User Resistance.'
                        : `${currentDrawings.length} session-local drawing(s) on ${instrumentKey}. Click any line to select and remove.`}
                </span>
                <span className="text-[var(--ts-text-subtle)]">
                  Session-local only · User-drawn annotations are not verified financial advice
                </span>
              </div>
            )}

            {/* OHLCV + Indicator Legend Bar */}
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs ts-tabular text-[var(--ts-text-muted)]">
              {activeInspection ? (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="text-slate-300">
                    {formatUtcTimeToIst(activeInspection.time, activeTimeframeDef.intraday)}
                  </span>
                  <span>
                    O <strong className="text-white">{formatChartPrice(activeInspection.open)}</strong>
                  </span>
                  <span>
                    H <strong className="text-emerald-300">{formatChartPrice(activeInspection.high)}</strong>
                  </span>
                  <span>
                    L <strong className="text-rose-300">{formatChartPrice(activeInspection.low)}</strong>
                  </span>
                  <span>
                    C <strong className="text-white">{formatChartPrice(activeInspection.close)}</strong>
                  </span>
                  <span>
                    Vol{' '}
                    <strong className="text-slate-200">
                      {formatVolumeCompact(activeInspection.volume)}
                    </strong>
                  </span>
                </div>
              ) : (
                <span>
                  {activeTimeframeDef.fullLabel} · OHLCV values display when verified candles load
                </span>
              )}

              {activeInspection && Object.keys(activeInspection.indicators).length > 0 && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                  {Object.entries(activeInspection.indicators).map(([label, val]) => (
                    <span key={label} className="text-sky-300">
                      {label}: <strong className="text-white">{val}</strong>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Chart Viewport / Honest State Handling */}
            {loadingChart ? (
              <div
                style={{ height: `${chartHeight}px` }}
                className="flex flex-col items-center justify-center rounded-lg border border-[var(--ts-border-subtle)] bg-[#070B12] p-6"
              >
                <LoadingSkeleton
                  variant="card"
                  label={`Loading verified ${activeTimeframeDef.fullLabel} candles for ${instrumentKey}`}
                />
              </div>
            ) : errorBannerContent ? (
              <div
                style={{ minHeight: `${Math.min(chartHeight, 380)}px` }}
                className="flex flex-col items-center justify-center rounded-lg border border-[var(--ts-border-subtle)] bg-[#070B12] p-6 text-center"
              >
                <AlertTriangle className="h-7 w-7 text-amber-400" aria-hidden="true" />
                <h2 className="mt-3 text-base font-semibold text-white">
                  {errorBannerContent.title}
                </h2>
                <p className="mt-1.5 max-w-lg text-xs leading-relaxed text-[var(--ts-text-muted)]">
                  {errorBannerContent.detail}
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  <SecondaryButton
                    size="sm"
                    leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
                    onClick={() => setRefreshNonce((n) => n + 1)}
                  >
                    Retry
                  </SecondaryButton>
                  {errorBannerContent.canUpgrade && (
                    <PrimaryButton size="sm" onClick={() => onNavigate('plans-pricing')}>
                      Compare Free vs Paid Plans
                    </PrimaryButton>
                  )}
                  {timeframe !== '1D' && (
                    <SecondaryButton size="sm" onClick={() => setTimeframe('1D')}>
                      Switch to 1D
                    </SecondaryButton>
                  )}
                </div>
              </div>
            ) : sanitized.candles.length === 0 ? (
              <div
                style={{ minHeight: `${Math.min(chartHeight, 360)}px` }}
                className="flex flex-col items-center justify-center rounded-lg border border-[var(--ts-border-subtle)] bg-[#070B12] p-6 text-center"
              >
                <h2 className="text-sm font-semibold text-white">
                  No verified historical candles returned for {instrumentKey} ({activeTimeframeDef.shortLabel})
                </h2>
                <p className="mt-1.5 max-w-md text-xs text-[var(--ts-text-muted)]">
                  {series?.missingIntervalsNote ??
                    'The active provider returned an empty dataset for this interval. TradeSmart AI never generates artificial candles.'}
                </p>
                <div className="mt-4">
                  <SecondaryButton size="sm" onClick={() => setRefreshNonce((n) => n + 1)}>
                    Retry Request
                  </SecondaryButton>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <TradingChartCanvas
                  ref={canvasRef}
                  candles={sanitized.candles}
                  chartType={chartType}
                  isIntraday={activeTimeframeDef.intraday}
                  showVolume={showVolume}
                  hasVolumeData={sanitized.hasVolumeData}
                  indicators={indicatorBundle}
                  drawings={currentDrawings}
                  activeDrawingTool={drawingTool}
                  selectedDrawingId={selectedDrawingId}
                  height={chartHeight}
                  onAddDrawing={handleAddDrawing}
                  onSelectDrawing={setSelectedDrawingId}
                  onCrosshairInspect={setCrosshair}
                />

                {/* Honest data-quality notices (missing volume, rejected bars, intraday gaps) */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ts-text-subtle)]">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="ts-tabular">
                      Bars: {sanitized.candles.length} ({activeTimeframeDef.fullLabel})
                    </span>
                    {showVolume && !sanitized.hasVolumeData && (
                      <span className="text-amber-300">
                        Volume unavailable from active provider for this interval (no synthetic volume plotted).
                      </span>
                    )}
                    {sanitized.rejectedCount > 0 && (
                      <span className="text-amber-300">
                        {sanitized.rejectedCount} malformed bar(s) filtered.
                      </span>
                    )}
                    {series?.missingIntervalsNote && (
                      <span className="text-sky-300">{series.missingIntervalsNote}</span>
                    )}
                  </div>
                  <span>IST (Asia/Kolkata) · INR (₹)</span>
                </div>
              </div>
            )}
          </GlassCard>

          {/* Responsive Side Panel */}
          <ChartSidePanel
            instrument={instrument}
            instrumentDetail={instrumentDetail}
            quote={quote}
            series={series}
            indicatorSummaries={indicatorBundle.summaries}
            isAuthenticated={isAuthenticated}
            watchlists={watchlists}
            selectedWatchlistId={selectedWatchlistId}
            watchlistBusy={watchlistBusy}
            watchlistFeedback={watchlistFeedback}
            watchlistError={watchlistError}
            onSelectWatchlistId={setSelectedWatchlistId}
            onAddCurrentToWatchlist={() => void handleAddCurrentToWatchlist()}
            onRemoveCurrentFromWatchlist={(wlId, itemId) =>
              void handleRemoveCurrentFromWatchlist(wlId, itemId)
            }
            onSelectInstrument={selectInstrument}
            onNavigate={onNavigate}
          />
        </div>
      </ResponsiveContainer>
    </div>
  );
}
















