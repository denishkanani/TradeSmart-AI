/**
 * @fileoverview Deterministic Evidence Context Builder.
 * Collects ONLY verified market data, calculated Phase 6/7 technical indicators,
 * connected fundamental records, and validated news into a fingerprinted EvidenceBundle.
 */

import crypto from 'node:crypto';
import type {
  HistoricalCandleSeries,
  NormalizedIndexQuote,
  NormalizedMarketQuote,
} from '../../providers/market_data/types';
import type { MarketOverviewPayload } from '../market_data/marketData.service';
import type {
  CalculatedTechnicalMetrics,
  ScreenerStockResult,
  VerifiedFundamentalMetrics,
} from '../screener/screener.types';
import { computeMaxDrawdownPct } from '../screener/technicalMetrics';
import { sanitizeUntrustedExternalText } from './ai.guardrails';
import type {
  EvidenceBundle,
  EvidenceReferenceItem,
  MarketIntelligenceFeedItem,
  MarketSessionPhaseLabel,
  NewsArticleItem,
} from './ai.types';

export function mapSessionStateToPhase(state: string): MarketSessionPhaseLabel {
  switch (state) {
    case 'PRE_MARKET':
      return 'PRE_MARKET';
    case 'MARKET_OPEN':
    case 'SPECIAL_SESSION':
      return 'REGULAR_SESSION';
    case 'POST_MARKET':
      return 'POST_MARKET';
    case 'HOLIDAY':
      return 'MARKET_HOLIDAY';
    default:
      return 'MARKET_CLOSED';
  }
}

export function formatIstTimestamp(date: Date = new Date()): string {
  const istMs = date.getTime() + 330 * 60_000;
  const d = new Date(istMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}+05:30`;
}

function collectFiniteNumbers(values: Array<number | null | undefined>): number[] {
  const out: number[] = [];
  for (const v of values) {
    if (typeof v === 'number' && Number.isFinite(v)) {
      out.push(Number(v.toFixed(4)));
      // Also record rounded 2-decimal and integer variants for clean narrative comparison
      out.push(Number(v.toFixed(2)));
    }
  }
  return Array.from(new Set(out));
}

function computeFingerprint(payload: unknown): string {
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 32);
}

export function buildMarketEvidenceBundle(input: {
  overview: MarketOverviewPayload;
  observations: MarketIntelligenceFeedItem[];
  screenerRows: ScreenerStockResult[];
  fundamentalProviderConnected: boolean;
  newsProviderConnected: boolean;
}): EvidenceBundle {
  const nowIso = new Date().toISOString();
  const items: EvidenceReferenceItem[] = [];
  const allowedInstrumentIds = new Set<string>();
  const allowedSymbols = new Set<string>();
  const unavailableSections: string[] = [];

  items.push({
    evidenceId: 'EV-SESSION-IST',
    sourceProvider: 'TradeSmart Market Calendar (IST)',
    instrumentId: 'MARKET:INDIA',
    exchange: 'ALL',
    dataType: 'MARKET_SESSION',
    observationTimestamp: nowIso,
    feedMode: 'CALCULATED',
    isLive: false,
    isDelayed: false,
    candleDateRange: null,
    freshness: 'CALCULATED',
    summary: `NSE status: ${input.overview.session.nse.sessionStatus}; BSE status: ${input.overview.session.bse.sessionStatus} (${input.overview.session.nse.sessionLabel}; IST ${input.overview.session.istDate} ${input.overview.session.istTimeFormatted}).`,
    verifiedNumbers: [],
  });

  const indexCodesSeen = new Set<string>();
  for (const idx of input.overview.indices) {
    const cleanCode = idx.indexId.toUpperCase().replace(/[^A-Z0-9]+/g, '_');
    indexCodesSeen.add(cleanCode);
    const evId = `EV-IDX-${cleanCode}`;
    allowedInstrumentIds.add(`${idx.exchange}:${idx.indexId}`);
    allowedSymbols.add(idx.indexId.toUpperCase());

    items.push({
      evidenceId: evId,
      sourceProvider: idx.provenance.sourceName,
      instrumentId: `${idx.exchange}:${idx.indexId}`,
      exchange: idx.exchange,
      dataType: 'INDEX_SNAPSHOT',
      observationTimestamp: idx.provenance.exchangeTimestamp ?? idx.provenance.marketTimestamp,
      feedMode: idx.provenance.feedMode,
      isLive: idx.provenance.isLive,
      isDelayed: idx.provenance.isDelayed,
      candleDateRange: null,
      freshness: idx.freshness ?? 'DELAYED',
      summary: `${idx.name} (${idx.exchange}): price ${idx.lastPrice ?? 'unavailable'}, change ${idx.change ?? 'unavailable'} (${idx.changePercent ?? 'unavailable'}%).`,
      verifiedNumbers: collectFiniteNumbers([
        idx.lastPrice,
        idx.previousClose,
        idx.change,
        idx.changePercent,
        idx.open,
        idx.high,
        idx.low,
      ]),
    });
  }

  if (input.overview.indices.length === 0) {
    unavailableSections.push('Benchmark index snapshots (NIFTY 50, SENSEX, BANK NIFTY) unavailable.');
  }
  if (input.screenerRows.length === 0) {
    unavailableSections.push('Market breadth and equity-level technical universe unavailable.');
  }
  if (!input.fundamentalProviderConnected) {
    unavailableSections.push('Verified fundamental data provider is not connected.');
  }
  if (!input.newsProviderConnected) {
    unavailableSections.push('Verified news provider is not connected.');
  }

  // Deterministic equity observations and top quotes
  for (const row of input.screenerRows.slice(0, 15)) {
    allowedInstrumentIds.add(row.instrumentId);
    allowedSymbols.add(row.symbol.toUpperCase());
    const evId = `EV-EQ-${row.exchange}-${row.symbol.toUpperCase()}`;
    items.push({
      evidenceId: evId,
      sourceProvider: row.provenance?.sourceName ?? 'Verified Market Feed',
      instrumentId: row.instrumentId,
      exchange: row.exchange,
      dataType: 'EQUITY_QUOTE',
      observationTimestamp:
        row.provenance?.exchangeTimestamp ?? row.provenance?.marketTimestamp ?? nowIso,
      feedMode: row.provenance?.feedMode ?? 'DELAYED',
      isLive: Boolean(row.provenance?.isLive),
      isDelayed: Boolean(row.provenance?.isDelayed),
      candleDateRange: null,
      freshness: row.freshness,
      summary: `${row.symbol} (${row.exchange}): price ${row.market.lastPrice ?? 'unavailable'}, change ${row.market.changePercent ?? 'unavailable'}%, vol ${row.market.volume ?? 'unavailable'}, RSI ${row.technical?.rsi14 ?? 'unavailable'}.`,
      verifiedNumbers: collectFiniteNumbers([
        row.market.lastPrice,
        row.market.previousClose,
        row.market.change,
        row.market.changePercent,
        row.market.volume,
        row.market.high52Week,
        row.market.low52Week,
        row.technical?.rsi14,
        row.technical?.sma20,
        row.technical?.sma50,
        row.technical?.sma200,
        row.technical?.ema20,
        row.technical?.ema50,
        row.technical?.volumeVsAvg20,
        row.technical?.annualizedVolatilityPct,
      ]),
    });
  }

  for (const obs of input.observations.slice(0, 12)) {
    allowedInstrumentIds.add(obs.instrumentId);
    allowedSymbols.add(obs.symbol.toUpperCase());
    items.push({
      evidenceId: `EV-OBS-${obs.id}`,
      sourceProvider: 'TradeSmart Deterministic Technical Engine',
      instrumentId: obs.instrumentId,
      exchange: obs.exchange,
      dataType: 'DETERMINISTIC_OBSERVATION',
      observationTimestamp: obs.observedAt,
      feedMode: 'CALCULATED',
      isLive: false,
      isDelayed: false,
      candleDateRange: null,
      freshness: 'CALCULATED',
      summary: `${obs.headline}: ${obs.deterministicFact}`,
      verifiedNumbers: [],
    });
  }

  const verifiedNumberPool = Array.from(new Set(items.flatMap((i) => i.verifiedNumbers)));
  const dataFingerprint = computeFingerprint({
    session: input.overview.session.nse.sessionStatus,
    indices: input.overview.indices.map((i) => ({
      code: i.indexId,
      last: i.lastPrice,
      chg: i.changePercent,
      ts: i.provenance.exchangeTimestamp ?? i.provenance.marketTimestamp,
    })),
    obsIds: input.observations.map((o) => `${o.id}:${o.deterministicFact}`),
  });

  return {
    bundleId: `BND-MKT-${dataFingerprint.slice(0, 12)}`,
    createdAt: nowIso,
    dataFingerprint,
    allowedInstrumentIds: Array.from(allowedInstrumentIds),
    allowedSymbols: Array.from(allowedSymbols),
    items,
    verifiedNumberPool,
    unavailableSections,
    fundamentalProviderConnected: input.fundamentalProviderConnected,
    newsProviderConnected: input.newsProviderConnected,
  };
}

export function buildStockResearchEvidenceBundle(input: {
  exchange: 'NSE' | 'BSE';
  symbol: string;
  companyName: string;
  sector: string | null;
  quote: NormalizedMarketQuote | null;
  history: HistoricalCandleSeries | null;
  technical: CalculatedTechnicalMetrics | null;
  fundamental: VerifiedFundamentalMetrics | null;
  fundamentalProviderConnected: boolean;
  marketIndices: NormalizedIndexQuote[];
  newsArticles: NewsArticleItem[];
  newsProviderConnected: boolean;
}): {
  bundle: EvidenceBundle;
  maxDrawdownPct: number | null;
  supportLevels: Array<{ levelInr: number; basis: string; evidenceId: string }>;
  resistanceLevels: Array<{ levelInr: number; basis: string; evidenceId: string }>;
} {
  const nowIso = new Date().toISOString();
  const cleanSymbol = input.symbol.trim().toUpperCase();
  const instrumentId = `${input.exchange}:${cleanSymbol}`;
  const items: EvidenceReferenceItem[] = [];
  const unavailableSections: string[] = [];
  const allowedInstrumentIds = new Set<string>([instrumentId]);
  const allowedSymbols = new Set<string>([cleanSymbol]);

  if (input.quote) {
    const quoteEvId = `EV-QUOTE-${input.exchange}-${cleanSymbol}`;
    items.push({
      evidenceId: quoteEvId,
      sourceProvider: input.quote.provenance.sourceName,
      instrumentId,
      exchange: input.exchange,
      dataType: 'EQUITY_QUOTE',
      observationTimestamp:
        input.quote.provenance.exchangeTimestamp ?? input.quote.provenance.marketTimestamp,
      feedMode: input.quote.provenance.feedMode,
      isLive: input.quote.provenance.isLive,
      isDelayed: input.quote.provenance.isDelayed,
      candleDateRange: null,
      freshness: input.quote.freshness ?? 'DELAYED',
      summary: `${input.companyName} (${instrumentId}) quote: LTP ${input.quote.lastPrice ?? 'unavailable'}, Prev Close ${input.quote.previousClose ?? 'unavailable'}, Change ${input.quote.change ?? 'unavailable'} (${input.quote.changePercent ?? 'unavailable'}%), Volume ${input.quote.volume ?? 'unavailable'}.`,
      verifiedNumbers: collectFiniteNumbers([
        input.quote.lastPrice,
        input.quote.previousClose,
        input.quote.change,
        input.quote.changePercent,
        input.quote.open,
        input.quote.high,
        input.quote.low,
        input.quote.volume,
      ]),
    });
  } else {
    unavailableSections.push('Latest market quote unavailable from active provider.');
  }

  let maxDrawdownPct: number | null = null;
  const supportLevels: Array<{ levelInr: number; basis: string; evidenceId: string }> = [];
  const resistanceLevels: Array<{ levelInr: number; basis: string; evidenceId: string }> = [];

  if (input.history && input.history.candles.length > 0) {
    const sorted = [...input.history.candles].sort(
      (a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp),
    );
    const closes = sorted.map((c) => c.close);
    maxDrawdownPct = computeMaxDrawdownPct(closes);
    const fromDate = sorted[0].timestamp.slice(0, 10);
    const toDate = sorted[sorted.length - 1].timestamp.slice(0, 10);
    const recent20 = sorted.slice(-20);
    const swingLow20 = Number(Math.min(...recent20.map((c) => c.low)).toFixed(2));
    const swingHigh20 = Number(Math.max(...recent20.map((c) => c.high)).toFixed(2));

    const histEvId = `EV-HIST-${input.exchange}-${cleanSymbol}`;
    items.push({
      evidenceId: histEvId,
      sourceProvider: input.history.provenance.sourceName,
      instrumentId,
      exchange: input.exchange,
      dataType: 'HISTORICAL_OHLCV',
      observationTimestamp:
        input.history.provenance.exchangeTimestamp ?? input.history.provenance.marketTimestamp,
      feedMode: input.history.provenance.feedMode,
      isLive: input.history.provenance.isLive,
      isDelayed: input.history.provenance.isDelayed,
      candleDateRange: { from: fromDate, to: toDate, count: sorted.length },
      freshness: input.history.freshness ?? 'DELAYED',
      summary: `${sorted.length} verified daily candles (${fromDate} to ${toDate}); 20-session range ${swingLow20}–${swingHigh20} INR; max drawdown ${maxDrawdownPct ?? 'unavailable'}%.`,
      verifiedNumbers: collectFiniteNumbers([
        swingLow20,
        swingHigh20,
        maxDrawdownPct,
        sorted[0].close,
        sorted[sorted.length - 1].close,
      ]),
    });

    supportLevels.push({
      levelInr: swingLow20,
      basis: `20-session verified price low (${fromDate} to ${toDate})`,
      evidenceId: histEvId,
    });
    resistanceLevels.push({
      levelInr: swingHigh20,
      basis: `20-session verified price high (${fromDate} to ${toDate})`,
      evidenceId: histEvId,
    });
  } else {
    unavailableSections.push('Historical daily OHLCV candles unavailable.');
  }

  if (input.technical && input.technical.candleCount > 0) {
    const techEvId = `EV-TECH-${input.exchange}-${cleanSymbol}`;
    items.push({
      evidenceId: techEvId,
      sourceProvider: 'TradeSmart Phase 6/7 Technical Indicator Engine',
      instrumentId,
      exchange: input.exchange,
      dataType: 'CALCULATED_TECHNICALS',
      observationTimestamp: nowIso,
      feedMode: 'CALCULATED',
      isLive: false,
      isDelayed: false,
      candleDateRange: items.find((i) => i.dataType === 'HISTORICAL_OHLCV')?.candleDateRange ?? null,
      freshness: 'CALCULATED',
      summary: `RSI(14)=${input.technical.rsi14 ?? 'N/A'}, SMA20=${input.technical.sma20 ?? 'N/A'}, SMA50=${input.technical.sma50 ?? 'N/A'}, SMA200=${input.technical.sma200 ?? 'N/A'}, MACD=${input.technical.macdStatus}, BB=${input.technical.bollingerPosition}, Vol/Avg20=${input.technical.volumeVsAvg20 ?? 'N/A'}x, AnnVol=${input.technical.annualizedVolatilityPct ?? 'N/A'}%.`,
      verifiedNumbers: collectFiniteNumbers([
        input.technical.rsi14,
        input.technical.sma20,
        input.technical.sma50,
        input.technical.sma200,
        input.technical.ema20,
        input.technical.ema50,
        input.technical.macd,
        input.technical.macdSignal,
        input.technical.macdHistogram,
        input.technical.bollingerUpper,
        input.technical.bollingerMiddle,
        input.technical.bollingerLower,
        input.technical.avgVolume20,
        input.technical.volumeVsAvg20,
        input.technical.high52Week,
        input.technical.low52Week,
        input.technical.pctFrom52WeekHigh,
        input.technical.pctFrom52WeekLow,
        input.technical.annualizedVolatilityPct,
        maxDrawdownPct,
      ]),
    });

    const refPrice = input.quote?.lastPrice ?? input.history?.candles.at(-1)?.close ?? null;
    if (input.technical.sma50 !== null && refPrice !== null) {
      if (input.technical.sma50 <= refPrice) {
        supportLevels.push({
          levelInr: input.technical.sma50,
          basis: '50-day Simple Moving Average (SMA 50)',
          evidenceId: techEvId,
        });
      } else {
        resistanceLevels.push({
          levelInr: input.technical.sma50,
          basis: '50-day Simple Moving Average (SMA 50)',
          evidenceId: techEvId,
        });
      }
    }
    if (input.technical.bollingerLower !== null) {
      supportLevels.push({
        levelInr: input.technical.bollingerLower,
        basis: 'Lower Bollinger Band (20, 2σ)',
        evidenceId: techEvId,
      });
    }
    if (input.technical.bollingerUpper !== null) {
      resistanceLevels.push({
        levelInr: input.technical.bollingerUpper,
        basis: 'Upper Bollinger Band (20, 2σ)',
        evidenceId: techEvId,
      });
    }
  } else {
    unavailableSections.push('Calculated technical indicators unavailable due to missing historical candles.');
  }

  if (input.fundamentalProviderConnected && input.fundamental) {
    const fundEvId = `EV-FUND-${input.exchange}-${cleanSymbol}`;
    items.push({
      evidenceId: fundEvId,
      sourceProvider: input.fundamental.sourceName ?? 'Connected Fundamental Provider',
      instrumentId,
      exchange: input.exchange,
      dataType: 'VERIFIED_FUNDAMENTALS',
      observationTimestamp: input.fundamental.asOf ?? nowIso,
      feedMode: 'HISTORICAL',
      isLive: false,
      isDelayed: false,
      candleDateRange: null,
      freshness: 'FRESH',
      summary: `P/E=${input.fundamental.peRatio ?? 'N/A'}, P/B=${input.fundamental.pbRatio ?? 'N/A'}, EPS=${input.fundamental.epsInr ?? 'N/A'}, ROE=${input.fundamental.roePct ?? 'N/A'}%, D/E=${input.fundamental.debtToEquity ?? 'N/A'}, DivYield=${input.fundamental.dividendYieldPct ?? 'N/A'}%.`,
      verifiedNumbers: collectFiniteNumbers([
        input.fundamental.marketCapInr,
        input.fundamental.peRatio,
        input.fundamental.pbRatio,
        input.fundamental.epsInr,
        input.fundamental.roePct,
        input.fundamental.debtToEquity,
        input.fundamental.dividendYieldPct,
        input.fundamental.revenueGrowthPct,
        input.fundamental.profitGrowthPct,
      ]),
    });
  } else {
    unavailableSections.push('Fundamental data unavailable — no verified fundamental data provider is connected.');
  }

  for (const idx of input.marketIndices.slice(0, 3)) {
    const code = idx.indexId.toUpperCase().replace(/[^A-Z0-9]+/g, '_');
    allowedInstrumentIds.add(`${idx.exchange}:${idx.indexId}`);
    allowedSymbols.add(idx.indexId.toUpperCase());
    items.push({
      evidenceId: `EV-IDX-${code}`,
      sourceProvider: idx.provenance.sourceName,
      instrumentId: `${idx.exchange}:${idx.indexId}`,
      exchange: idx.exchange,
      dataType: 'INDEX_SNAPSHOT',
      observationTimestamp: idx.provenance.exchangeTimestamp ?? idx.provenance.marketTimestamp,
      feedMode: idx.provenance.feedMode,
      isLive: idx.provenance.isLive,
      isDelayed: idx.provenance.isDelayed,
      candleDateRange: null,
      freshness: idx.freshness ?? 'DELAYED',
      summary: `Benchmark ${idx.name}: ${idx.lastPrice ?? 'N/A'} (${idx.changePercent ?? 'N/A'}%).`,
      verifiedNumbers: collectFiniteNumbers([idx.lastPrice, idx.change, idx.changePercent]),
    });
  }

  if (input.newsProviderConnected && input.newsArticles.length > 0) {
    for (const art of input.newsArticles.slice(0, 5)) {
      items.push({
        evidenceId: `EV-NEWS-${art.id}`,
        sourceProvider: sanitizeUntrustedExternalText(art.sourceName, 80),
        instrumentId,
        exchange: input.exchange,
        dataType: 'VERIFIED_NEWS',
        observationTimestamp: art.publishedAt,
        feedMode: 'HISTORICAL',
        isLive: false,
        isDelayed: false,
        candleDateRange: null,
        freshness: art.freshness === 'FRESH' ? 'FRESH' : art.freshness === 'RECENT' ? 'DELAYED' : 'STALE',
        summary: sanitizeUntrustedExternalText(`${art.headline} — ${art.summary}`, 240),
        verifiedNumbers: [],
      });
    }
  } else {
    unavailableSections.push('Verified company news feed is not connected.');
  }

  const verifiedNumberPool = Array.from(new Set(items.flatMap((i) => i.verifiedNumbers)));
  const dataFingerprint = computeFingerprint({
    instrumentId,
    quoteTs: input.quote?.provenance.exchangeTimestamp ?? input.quote?.provenance.marketTimestamp ?? null,
    quotePrice: input.quote?.lastPrice ?? null,
    candleCount: input.history?.candles.length ?? 0,
    lastClose: input.history?.candles.at(-1)?.close ?? null,
    fundamentalConnected: input.fundamentalProviderConnected,
    newsCount: input.newsArticles.length,
  });

  return {
    bundle: {
      bundleId: `BND-STK-${cleanSymbol}-${dataFingerprint.slice(0, 10)}`,
      createdAt: nowIso,
      dataFingerprint,
      allowedInstrumentIds: Array.from(allowedInstrumentIds),
      allowedSymbols: Array.from(allowedSymbols),
      items,
      verifiedNumberPool,
      unavailableSections,
      fundamentalProviderConnected: input.fundamentalProviderConnected,
      newsProviderConnected: input.newsProviderConnected,
    },
    maxDrawdownPct,
    supportLevels,
    resistanceLevels,
  };
}
