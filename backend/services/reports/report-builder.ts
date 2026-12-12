/**
 * @fileoverview Deterministic Daily Market Report Builder (Phase 11).
 * Aggregates verified NSE/BSE index snapshots, exchange calendar session state,
 * equity breadth, verified sector aggregates, Phase 6/7 technical observations,
 * Phase 8 intelligence feed + verified news, and Phase 9 deterministic risk context.
 * Never fabricates prices, breadth, sector performance, or corporate announcements.
 */

import crypto from 'node:crypto';
import type { AppEnvConfig } from '../../config/env';
import { toIstDateParts } from '../../providers/market_data/marketCalendar';
import type { MarketReportType } from '../../models/entities';
import type { AiIntelligenceService } from '../ai/ai.service';
import type { EvidenceReferenceItem } from '../ai/ai.types';
import type { MarketDataService, MarketOverviewPayload } from '../market_data/marketData.service';
import type { RiskAnalysisService } from '../risk/risk.service';
import type { ScreenerService } from '../screener/screener.service';
import type { ScreenerStockResult } from '../screener/screener.types';
import {
  computeAnnualizedVolatilityPct,
  computeMaxDrawdownPct,
} from '../screener/technicalMetrics';
import {
  MANDATORY_REPORT_DISCLOSURE,
  type BenchmarkSnapshot,
  type DailyMarketReport,
  type ImportantObservationsSection,
  type MarketBreadthSection,
  type MarketOverviewSection,
  type RiskAndLimitationsSection,
  type SectorIntelligenceSection,
  type SectorPerformanceItem,
  type TechnicalIntelligenceSection,
} from './report.types';

function matchIndexSnapshot(
  indices: MarketOverviewPayload['indices'],
  target: 'NIFTY' | 'SENSEX' | 'BANKNIFTY',
): BenchmarkSnapshot | null {
  const found = indices.find((idx) => {
    const code = idx.indexId.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const name = idx.name.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (target === 'BANKNIFTY') return code.includes('BANK') || name.includes('BANKNIFTY');
    if (target === 'SENSEX') return code.includes('SENSEX') || name.includes('SENSEX');
    return (code.includes('NIFTY') && !code.includes('BANK')) || name === 'NIFTY50';
  });
  if (!found) return null;
  return {
    indexId: found.indexId,
    name: found.name,
    exchange: found.exchange,
    lastPrice: found.lastPrice,
    previousClose: found.previousClose,
    change: found.change,
    changePercent: found.changePercent,
    dataTimestamp: found.provenance.exchangeTimestamp ?? found.provenance.marketTimestamp ?? null,
    freshness: found.freshness ?? 'DELAYED',
  };
}

function formatSignedPct(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return 'N/A';
  return `${val >= 0 ? '+' : ''}${val.toFixed(2)}%`;
}

export interface DeterministicReportBuildOutput {
  report: DailyMarketReport;
  verifiedNumberPool: number[];
  allowedInstrumentIds: string[];
  newsProviderConnected: boolean;
  fundamentalProviderConnected: boolean;
  deterministicFactsForAi: Record<string, unknown>;
}

export class DailyMarketReportBuilder {
  constructor(
    private readonly env: AppEnvConfig,
    private readonly marketService: MarketDataService,
    private readonly screenerService: ScreenerService,
    private readonly aiService: AiIntelligenceService,
    private readonly riskService: RiskAnalysisService,
  ) {}

  async buildDeterministicReport(options: {
    reportType: MarketReportType;
    referenceDate?: Date;
    scheduleKey?: string;
    bypassCache?: boolean;
  }): Promise<DeterministicReportBuildOutput> {
    const refDate = options.referenceDate ?? new Date();
    const { istDate, istTimeFormatted } = toIstDateParts(refDate);
    const scheduleKey = options.scheduleKey ?? `${options.reportType}:${istDate}`;
    const generatedAt = refDate.toISOString();
    const expiresAt = new Date(
      refDate.getTime() + this.env.reports.staleThresholdSeconds * 1000,
    ).toISOString();

    const overview = await this.marketService.getMarketOverview({
      bypassCache: options.bypassCache,
      referenceDate: refDate,
    });

    const fundamentalStatus = this.screenerService.getFundamentalProviderStatus();

    let screenerRows: ScreenerStockResult[] = [];
    const missingInformation: string[] = [];
    const providerLimitations: string[] = [];

    if (!overview.feed.configured || !overview.feed.operational) {
      missingInformation.push(
        overview.feed.message || 'Verified NSE/BSE market data provider is unavailable or unconfigured.',
      );
    } else {
      try {
        const scan = await this.screenerService.runScreener(
          {
            exchangeScope: 'ALL',
            logic: 'AND',
            filters: [],
            templateId: null,
            searchQuery: '',
            symbols: null,
            sortBy: 'changePercent',
            sortDir: 'desc',
            page: 1,
            limit: 30,
          },
          'PAID',
        );
        screenerRows = scan.items;
        for (const lim of scan.dataLimitations) {
          providerLimitations.push(lim);
        }
      } catch (err) {
        missingInformation.push(
          err instanceof Error
            ? `Equity universe scan unavailable (${err.message}).`
            : 'Equity universe scan unavailable.',
        );
      }
    }

    // Section A: Market Overview
    const allIndices: BenchmarkSnapshot[] = overview.indices.map((idx) => ({
      indexId: idx.indexId,
      name: idx.name,
      exchange: idx.exchange,
      lastPrice: idx.lastPrice,
      previousClose: idx.previousClose,
      change: idx.change,
      changePercent: idx.changePercent,
      dataTimestamp: idx.provenance.exchangeTimestamp ?? idx.provenance.marketTimestamp ?? null,
      freshness: idx.freshness ?? 'DELAYED',
    }));

    const nifty50 = matchIndexSnapshot(overview.indices, 'NIFTY');
    const sensex = matchIndexSnapshot(overview.indices, 'SENSEX');
    const bankNifty = matchIndexSnapshot(overview.indices, 'BANKNIFTY');

    const marketOverview: MarketOverviewSection = {
      available: overview.feed.configured && overview.feed.operational && allIndices.length > 0,
      nifty50,
      sensex,
      bankNifty,
      allIndices,
      marketSession: overview.session.nse.sessionStatus,
      sessionLabel: overview.session.nse.sessionLabel,
      exchangeCalendarNotice: overview.session.holidayCalendarNotice,
      dataSource: overview.feed.providerName ?? overview.feed.providerId ?? 'Unconfigured',
      feedMode: overview.feed.feedMode,
      dataFreshness: overview.feed.freshness,
      lastUpdatedAt: overview.feed.lastUpdatedAt,
    };

    if (!marketOverview.available) {
      missingInformation.push('Benchmark indices (NIFTY 50, SENSEX, BANK NIFTY) are currently unavailable.');
    }

    // Section B: Market Breadth (computed strictly from verified equity quotes)
    const pricedEquities = screenerRows.filter((r) => typeof r.market.changePercent === 'number');
    let marketBreadth: MarketBreadthSection;
    if (pricedEquities.length > 0) {
      let advancing = 0;
      let declining = 0;
      let unchanged = 0;
      for (const row of pricedEquities) {
        const chg = row.market.changePercent ?? 0;
        if (chg > 0.0001) advancing += 1;
        else if (chg < -0.0001) declining += 1;
        else unchanged += 1;
      }
      const ratio =
        declining > 0
          ? Number((advancing / declining).toFixed(2))
          : advancing > 0
            ? advancing
            : 0;
      const exchangesPresent = Array.from(new Set(pricedEquities.map((r) => r.exchange))).join(' & ');
      marketBreadth = {
        available: true,
        advancing,
        declining,
        unchanged,
        advanceDeclineRatio: ratio,
        totalEvaluated: pricedEquities.length,
        exchangeCoverage: `${exchangesPresent} tracked universe (${pricedEquities.length} verified instruments)`,
        unavailableReason: null,
      };
    } else {
      marketBreadth = {
        available: false,
        advancing: null,
        declining: null,
        unchanged: null,
        advanceDeclineRatio: null,
        totalEvaluated: 0,
        exchangeCoverage: 'Unavailable',
        unavailableReason:
          'Verified equity breadth requires connected equity quotes; advance/decline counts are unavailable.',
      };
      missingInformation.push('Market breadth counts are unavailable.');
    }

    // Section C: Sector Intelligence (strictly derived from instruments carrying verified sector tags)
    const sectorMap = new Map<
      string,
      { sumChangePct: number; count: number; adv: number; dec: number }
    >();
    for (const row of pricedEquities) {
      const sector = row.sector?.trim();
      const chg = row.market.changePercent;
      if (!sector || sector.toLowerCase() === 'unknown' || typeof chg !== 'number') continue;
      const curr = sectorMap.get(sector) ?? { sumChangePct: 0, count: 0, adv: 0, dec: 0 };
      curr.sumChangePct += chg;
      curr.count += 1;
      if (chg > 0.0001) curr.adv += 1;
      else if (chg < -0.0001) curr.dec += 1;
      sectorMap.set(sector, curr);
    }

    const sectorStats: SectorPerformanceItem[] = Array.from(sectorMap.entries()).map(
      ([sector, agg]) => ({
        sector,
        averageChangePercent: Number((agg.sumChangePct / agg.count).toFixed(2)),
        stockCount: agg.count,
        advancingCount: agg.adv,
        decliningCount: agg.dec,
      }),
    );

    let sectorIntelligence: SectorIntelligenceSection;
    if (sectorStats.length > 0) {
      const descSectors = [...sectorStats].sort(
        (a, b) => b.averageChangePercent - a.averageChangePercent,
      );
      const ascSectors = [...sectorStats].sort(
        (a, b) => a.averageChangePercent - b.averageChangePercent,
      );
      sectorIntelligence = {
        available: true,
        strongestSectors: descSectors.slice(0, 3),
        weakestSectors: ascSectors.slice(0, 3),
        benchmarkComparisonNote: nifty50
          ? `NIFTY 50 reference change: ${formatSignedPct(nifty50.changePercent)}. Sector figures represent equal-weighted averages of verified tracked constituents.`
          : 'Sector figures represent equal-weighted averages of verified tracked constituents.',
        unavailableReason: null,
      };
    } else {
      sectorIntelligence = {
        available: false,
        strongestSectors: [],
        weakestSectors: [],
        benchmarkComparisonNote: 'Verified sector classifications unavailable.',
        unavailableReason:
          'Active market feed did not include verified sector taxonomy for constituent instruments; TradeSmart AI never fabricates sector returns.',
      };
      missingInformation.push('Verified sector breakdown unavailable for current feed snapshot.');
    }

    // Section D: Technical Market Intelligence (deterministic Phase 6/7 calculations)
    const trendObservations: string[] = [];
    const movingAverageContext: string[] = [];
    const rsiContext: string[] = [];
    const volumeObservations: string[] = [];
    const volatilityObservations: string[] = [];
    const drawdownContext: string[] = [];
    const keyLevels: TechnicalIntelligenceSection['keyLevels'] = [];

    const rowsWithTech = screenerRows.filter((r) => r.technical !== null);
    if (rowsWithTech.length > 0) {
      let aboveSma50 = 0;
      let rsiOverbought = 0;
      let rsiOversold = 0;
      let elevatedVolume = 0;

      for (const row of rowsWithTech) {
        const t = row.technical!;
        if (t.priceVsSma50 === 'ABOVE') aboveSma50 += 1;
        if (typeof t.rsi14 === 'number') {
          if (t.rsi14 >= 70) rsiOverbought += 1;
          if (t.rsi14 <= 30) rsiOversold += 1;
        }
        if (typeof t.volumeVsAvg20 === 'number' && t.volumeVsAvg20 >= 1.5) {
          elevatedVolume += 1;
        }
      }

      trendObservations.push(
        `${rowsWithTech.length} verified instruments analyzed using daily OHLCV technical windows.`,
      );
      movingAverageContext.push(
        `${aboveSma50} of ${rowsWithTech.length} evaluated instruments closed above their 50-day SMA.`,
      );
      rsiContext.push(
        `RSI(14) distribution: ${rsiOverbought} instrument(s) >= 70 threshold, ${rsiOversold} instrument(s) <= 30 threshold, ${rowsWithTech.length - rsiOverbought - rsiOversold} neutral.`,
      );
      volumeObservations.push(
        `${elevatedVolume} instrument(s) recorded volume at least 1.5x their 20-session average.`,
      );

      // Compute deterministic volatility and drawdown on top 4 verified equities via Phase 9 helper / technical metrics
      const sampleEquities = rowsWithTech.slice(0, 4);
      const vols: number[] = [];
      const drawdowns: number[] = [];
      for (const row of sampleEquities) {
        let volPct: number | null = null;
        try {
          const hist = await this.marketService.getHistoricalCandles(
            row.exchange,
            row.symbol,
            '1D',
            60,
          );
          const closes = hist.candles.map((c) => c.close);
          volPct = computeAnnualizedVolatilityPct(closes);
          const ddPct = computeMaxDrawdownPct(closes);
          if (volPct !== null) vols.push(volPct);
          if (ddPct !== null) drawdowns.push(ddPct);
        } catch {
          volPct = null;
        }
        keyLevels.push({
          instrumentId: row.instrumentId,
          lastPrice: row.market.lastPrice,
          sma20: row.technical?.sma20 ?? null,
          sma50: row.technical?.sma50 ?? null,
          rsi14: row.technical?.rsi14 ?? null,
          annualizedVolatilityPct: volPct,
        });
      }

      if (vols.length > 0) {
        const avgVol = vols.reduce((a, b) => a + b, 0) / vols.length;
        volatilityObservations.push(
          `Sampled annualized volatility averaged ${avgVol.toFixed(2)}% across ${vols.length} verified equities.`,
        );
      } else {
        volatilityObservations.push('Annualized volatility unavailable due to insufficient candle history.');
      }

      if (drawdowns.length > 0) {
        const worstDd = Math.min(...drawdowns);
        drawdownContext.push(
          `Deepest observed peak-to-trough drawdown across sampled leaders: ${worstDd.toFixed(2)}%.`,
        );
      } else {
        drawdownContext.push('Drawdown context unavailable due to insufficient candle history.');
      }
    }

    const technicalIntelligence: TechnicalIntelligenceSection = {
      available: rowsWithTech.length > 0,
      trendObservations,
      movingAverageContext,
      rsiContext,
      volumeObservations,
      volatilityObservations,
      drawdownContext,
      keyLevels,
      unavailableReason:
        rowsWithTech.length > 0
          ? null
          : 'Historical daily candles are unavailable for technical indicator calculations.',
    };

    // Section E: Important Observations (Screener + Phase 8 Intelligence Feed + Phase 9 Risk + Verified News)
    const screenerHighlights = screenerRows.slice(0, 5).map((row) => ({
      instrumentId: row.instrumentId,
      symbol: row.symbol,
      exchange: row.exchange,
      changePercent: row.market.changePercent,
      note:
        row.market.changePercent !== null
          ? `${row.exchange}:${row.symbol} moved ${formatSignedPct(row.market.changePercent)} (Vol: ${row.market.volume !== null ? row.market.volume.toLocaleString('en-IN') : 'N/A'}).`
          : `${row.exchange}:${row.symbol} verified snapshot recorded.`,
    }));

    let intelligenceFeedItems: ImportantObservationsSection['intelligenceFeedItems'] = [];
    try {
      const feed = await this.aiService.getIntelligenceFeed({
        exchangeScope: 'ALL',
        tier: 'PAID',
        limit: 8,
      });
      intelligenceFeedItems = feed.items.map((item) => ({
        category: item.category,
        instrumentId: item.instrumentId,
        headline: item.headline,
        deterministicFact: item.deterministicFact,
      }));
    } catch {
      intelligenceFeedItems = [];
    }

    const riskObservations: string[] = [];
    for (const candidate of screenerRows.slice(0, 2)) {
      try {
        const riskReport = await this.riskService.analyzeStockRisk({
          userId: null,
          tier: 'PAID',
          exchange: candidate.exchange,
          symbol: candidate.symbol,
          lookbackPeriod: '1M',
          depth: 'BASIC',
          includeAiExplanation: false,
          saveToHistory: false,
        });
        riskObservations.push(
          `${riskReport.instrument.instrumentId} classified as ${riskReport.classification.label} volatility (${riskReport.priceRisk.annualizedVolatilityPct !== null ? `${riskReport.priceRisk.annualizedVolatilityPct.toFixed(2)}% ann.` : 'N/A'}; max drawdown ${riskReport.priceRisk.maxDrawdownPct !== null ? `${riskReport.priceRisk.maxDrawdownPct.toFixed(2)}%` : 'N/A'}).`,
        );
      } catch {
        // Non-blocking
      }
    }

    let newsHighlights: ImportantObservationsSection['newsHighlights'] = {
      configured: false,
      message: 'Verified news provider is not configured; headlines are never fabricated.',
      items: [],
    };
    try {
      const newsRes = await this.aiService.getNewsIntelligence({
        exchange: 'ALL',
        limit: 5,
        tier: 'PAID',
        userId: null,
      });
      newsHighlights = {
        configured: newsRes.providerConfigured,
        message: newsRes.message,
        items: newsRes.articles.map((art) => ({
          title: art.headline,
          source: art.sourceName,
          publishedAt: art.publishedAt,
          url: art.sourceUrl,
        })),
      };
      if (!newsRes.providerConfigured) {
        providerLimitations.push(newsRes.message);
      }
    } catch {
      providerLimitations.push('News provider fetch failed; omitted without fabrication.');
    }

    const importantObservations: ImportantObservationsSection = {
      available:
        screenerHighlights.length > 0 ||
        intelligenceFeedItems.length > 0 ||
        riskObservations.length > 0 ||
        newsHighlights.items.length > 0,
      screenerHighlights,
      intelligenceFeedItems,
      riskObservations,
      newsHighlights,
    };

    if (!fundamentalStatus.configured) {
      providerLimitations.push(fundamentalStatus.message);
    }

    // Status determination
    const hasAnyVerifiedMarketData = marketOverview.available || screenerRows.length > 0;
    let status: DailyMarketReport['status'] = 'AVAILABLE';
    let staleReason: string | null = null;
    if (!hasAnyVerifiedMarketData) {
      status = 'UNAVAILABLE';
    } else if (overview.feed.freshness === 'STALE') {
      status = 'STALE';
      staleReason = overview.feed.staleWarning ?? 'Underlying market feed timestamp exceeded freshness threshold.';
    }

    // Section F: Risk & Data Limitations
    const riskAndLimitations: RiskAndLimitationsSection = {
      dataSource: overview.feed.providerName ?? overview.feed.providerId ?? 'Unconfigured',
      providerId: overview.feed.providerId ?? 'unconfigured',
      feedMode: overview.feed.feedMode,
      dataFreshness: overview.feed.freshness,
      dataTimestamp: overview.feed.lastUpdatedAt,
      missingInformation: Array.from(new Set(missingInformation)),
      providerLimitations: Array.from(new Set(providerLimitations)),
      calculationMethodology: [
        'Benchmark and equity changes compare verified last price against verified previous session close.',
        'Market breadth counts advancing, declining, and unchanged equities across verified feed results.',
        'Technical indicators (SMA20, SMA50, RSI14, 20D average volume, annualized volatility using sqrt(252), max peak-to-trough drawdown) use deterministic OHLCV math.',
      ],
      mandatoryDisclosure: MANDATORY_REPORT_DISCLOSURE,
    };

    // Headline & Deterministic Summary Text
    const typeTitle =
      options.reportType === 'PRE_MARKET'
        ? 'Pre-Market Brief'
        : options.reportType === 'WEEKLY_SUMMARY'
          ? 'Weekly Market Wrap'
          : 'Daily Post-Market Report';

    let headline: string;
    let summaryText: string;

    if (status === 'UNAVAILABLE') {
      headline = `${typeTitle} (${istDate} IST) — Verified market data unavailable`;
      summaryText = `Verified NSE/BSE market data could not be retrieved at ${istTimeFormatted}. Session state: ${overview.session.nse.sessionLabel}. TradeSmart AI does not fabricate index levels, market breadth, or market commentary.`;
    } else {
      const idxParts: string[] = [];
      if (nifty50 && nifty50.lastPrice !== null) {
        idxParts.push(
          `NIFTY 50 at ${nifty50.lastPrice.toLocaleString('en-IN')} (${formatSignedPct(nifty50.changePercent)})`,
        );
      }
      if (sensex && sensex.lastPrice !== null) {
        idxParts.push(
          `SENSEX at ${sensex.lastPrice.toLocaleString('en-IN')} (${formatSignedPct(sensex.changePercent)})`,
        );
      }
      if (bankNifty && bankNifty.lastPrice !== null) {
        idxParts.push(
          `BANK NIFTY at ${bankNifty.lastPrice.toLocaleString('en-IN')} (${formatSignedPct(bankNifty.changePercent)})`,
        );
      }
      headline =
        idxParts.length > 0
          ? `${typeTitle} (${istDate}): ${idxParts[0]}`
          : `${typeTitle} (${istDate} IST) — Verified Equity Snapshot`;

      const breadthText = marketBreadth.available
        ? `Evaluated breadth: ${marketBreadth.advancing} advancing, ${marketBreadth.declining} declining (${marketBreadth.totalEvaluated} tracked equities).`
        : 'Market breadth unavailable.';
      summaryText = [
        idxParts.length > 0 ? idxParts.join(' · ') + '.' : 'Index benchmarks unavailable.',
        breadthText,
        `Session: ${overview.session.nse.sessionLabel}. Source: ${riskAndLimitations.dataSource} (${riskAndLimitations.feedMode} / ${riskAndLimitations.dataFreshness}).`,
      ].join(' ');
    }

    // Build Evidence References + Verified Number Pool for Phase 8 AI Orchestrator
    const evidenceSources: EvidenceReferenceItem[] = [];
    const verifiedNumbers = new Set<number>();
    const allowedInstruments = new Set<string>();

    for (const idx of allIndices) {
      const evId = `EV-IDX-${idx.indexId.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`;
      const nums = [idx.lastPrice, idx.previousClose, idx.change, idx.changePercent].filter(
        (v): v is number => typeof v === 'number' && Number.isFinite(v),
      );
      nums.forEach((n) => verifiedNumbers.add(n));
      evidenceSources.push({
        evidenceId: evId,
        sourceProvider: riskAndLimitations.providerId,
        instrumentId: `${idx.exchange}:${idx.indexId}`,
        exchange: idx.exchange,
        dataType: 'INDEX_SNAPSHOT',
        observationTimestamp: idx.dataTimestamp ?? generatedAt,
        feedMode:
          riskAndLimitations.feedMode === 'UNCONFIGURED'
            ? 'HISTORICAL'
            : (riskAndLimitations.feedMode as 'LIVE' | 'DELAYED' | 'HISTORICAL' | 'MOCK'),
        isLive: riskAndLimitations.feedMode === 'LIVE',
        isDelayed: riskAndLimitations.feedMode === 'DELAYED',
        candleDateRange: null,
        freshness:
          idx.freshness === 'FRESH' || idx.freshness === 'DELAYED' || idx.freshness === 'STALE'
            ? idx.freshness
            : 'UNAVAILABLE',
        summary: `${idx.name}: ${idx.lastPrice ?? 'N/A'} (${formatSignedPct(idx.changePercent)})`,
        verifiedNumbers: nums,
      });
    }

    if (marketBreadth.available) {
      [
        marketBreadth.advancing,
        marketBreadth.declining,
        marketBreadth.unchanged,
        marketBreadth.advanceDeclineRatio,
        marketBreadth.totalEvaluated,
      ]
        .filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
        .forEach((n) => verifiedNumbers.add(n));
    }

    for (const sec of [...sectorIntelligence.strongestSectors, ...sectorIntelligence.weakestSectors]) {
      verifiedNumbers.add(sec.averageChangePercent);
      verifiedNumbers.add(sec.stockCount);
    }

    for (const row of screenerRows.slice(0, 12)) {
      allowedInstruments.add(row.instrumentId);
      const nums = [
        row.market.lastPrice,
        row.market.previousClose,
        row.market.change,
        row.market.changePercent,
        row.market.volume,
        row.technical?.rsi14 ?? null,
        row.technical?.sma20 ?? null,
        row.technical?.sma50 ?? null,
      ].filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      nums.forEach((n) => verifiedNumbers.add(n));
      evidenceSources.push({
        evidenceId: `EV-EQ-${row.exchange}-${row.symbol.toUpperCase()}`,
        sourceProvider: row.provenance.sourceId,
        instrumentId: row.instrumentId,
        exchange: row.exchange,
        dataType: 'EQUITY_QUOTE',
        observationTimestamp:
          row.provenance.exchangeTimestamp ?? row.provenance.marketTimestamp ?? generatedAt,
        feedMode: row.provenance.feedMode,
        isLive: row.provenance.isLive,
        isDelayed: row.provenance.isDelayed,
        candleDateRange: null,
        freshness: row.freshness,
        summary: `${row.instrumentId} price ${row.market.lastPrice ?? 'N/A'} (${formatSignedPct(row.market.changePercent)})`,
        verifiedNumbers: nums,
      });
    }

    const report: DailyMarketReport = {
      id: crypto.randomUUID(),
      reportType: options.reportType,
      reportDateIst: istDate,
      scheduleKey,
      status,
      generationMode: status === 'UNAVAILABLE' ? 'UNAVAILABLE' : 'DETERMINISTIC_FALLBACK',
      generatedAt,
      expiresAt,
      isStale: status === 'STALE',
      staleReason,
      tierView: 'PAID',
      cached: false,
      headline,
      summaryText,
      marketOverview,
      marketBreadth,
      sectorIntelligence,
      technicalIntelligence,
      importantObservations,
      riskAndLimitations,
      aiEnhancement: {
        requested: false,
        applied: false,
        mode: status === 'UNAVAILABLE' ? 'UNAVAILABLE' : 'DETERMINISTIC_FALLBACK',
        providerId: 'deterministic-engine',
        modelId: 'deterministic-v1',
        headline: null,
        executiveSummary: null,
        marketOverviewNarrative: null,
        technicalNarrative: null,
        riskNarrative: null,
        keyTakeaways: [],
        evidenceIdsUsed: [],
        fallbackReason:
          status === 'UNAVAILABLE'
            ? 'Market data unavailable.'
            : 'Deterministic summary generated from verified market metrics.',
      },
      evidenceSources,
      restrictedSectionsForFreeTier: [],
    };

    const deterministicFactsForAi = {
      reportType: report.reportType,
      reportDateIst: report.reportDateIst,
      sessionLabel: marketOverview.sessionLabel,
      indices: allIndices.map((i) => ({
        name: i.name,
        lastPrice: i.lastPrice,
        changePercent: i.changePercent,
      })),
      marketBreadth,
      sectorIntelligence,
      technicalSummary: {
        trendObservations,
        movingAverageContext,
        rsiContext,
        volumeObservations,
        volatilityObservations,
        drawdownContext,
      },
      riskObservations,
      newsConfigured: newsHighlights.configured,
      newsHeadlines: newsHighlights.items.map((n) => n.title),
    };

    return {
      report,
      verifiedNumberPool: Array.from(verifiedNumbers),
      allowedInstrumentIds: Array.from(allowedInstruments),
      newsProviderConnected: newsHighlights.configured,
      fundamentalProviderConnected: fundamentalStatus.configured,
      deterministicFactsForAi,
    };
  }
}
