/**
 * @fileoverview Phase 7 Stock Screener & Side-by-Side Stock Comparison service.
 * Evaluates safe, allowlisted market, technical (Phase 6 math), and verified fundamental
 * filters over Phase 5 market data providers. Never fabricates prices, candles, or
 * financial ratios; missing data stays strictly null and never evaluates as 0.
 */

import type { AppEnvConfig } from '../../config/env';
import { HttpApiError } from '../../middleware/errorHandler';
import type { SubscriptionTier } from '../../models/entities';
import type {
  FeedFreshness,
  InstrumentDirectoryRecord,
  NormalizedMarketQuote,
  NormalizedOhlcvBar,
} from '../../providers/market_data/types';
import type { Exchange } from '../../schemas/market.schema';
import {
  PREBUILT_SCREENER_TEMPLATES,
  SCREENER_FILTER_DEFINITIONS,
  SCREENER_FILTER_MAP,
  SCREENER_MAX_CANDIDATES_PER_SCAN,
  SCREENER_NON_ADVISORY_DISCLAIMER,
  SCREENER_TEMPLATE_MAP,
  type ValidatedScreenerRunRequest,
} from '../../schemas/screener.schema';
import type { MarketDataService } from '../market_data/marketData.service';
import { EntitlementService } from '../subscription/entitlement.service';
import type {
  ComparisonPeriod,
  FundamentalDataProvider,
  ScreenerFilterField,
  ScreenerFilterRule,
  ScreenerRunResult,
  ScreenerSortField,
  ScreenerStockResult,
  StockComparisonItem,
  StockComparisonResult,
  VerifiedFundamentalMetrics,
} from './screener.types';
import {
  buildAlignedComparisonSeries,
  calculateScreenerTechnicalMetrics,
  computeAnnualizedVolatilityPct,
  computeMaxDrawdownPct,
  periodToTradingDayLimit,
} from './technicalMetrics';

const INR_PER_CRORE = 10_000_000;

/**
 * Default honest provider when no licensed Indian fundamental financial feed is configured.
 * Never returns fabricated ratios or zeroes.
 */
export class UnconfiguredFundamentalDataProvider implements FundamentalDataProvider {
  readonly providerId = 'unconfigured-fundamentals';
  readonly displayName = 'No Fundamental Provider Connected';
  readonly isConfigured = false;

  async getBatchFundamentals(
    requests: Array<{ exchange: Exchange; symbol: string }>,
  ): Promise<Record<string, VerifiedFundamentalMetrics | null>> {
    const out: Record<string, VerifiedFundamentalMetrics | null> = {};
    for (const req of requests) {
      out[`${req.exchange}:${req.symbol.trim().toUpperCase()}`] = null;
    }
    return out;
  }
}

/**
 * Extracts a single verified metric value for filter evaluation or sorting.
 * Returns null whenever data is missing or UNAVAILABLE (never coerces null to 0).
 */
export function extractMetricValue(
  stock: ScreenerStockResult,
  field: ScreenerFilterField,
): number | string | null {
  switch (field) {
    case 'lastPrice':
      return stock.market.lastPrice;
    case 'changePercent':
      return stock.market.changePercent;
    case 'volume':
      return stock.market.volume;
    case 'turnover':
      return stock.market.turnover;
    case 'marketCap':
      return stock.fundamentals?.marketCapInr !== null &&
        stock.fundamentals?.marketCapInr !== undefined
        ? Number((stock.fundamentals.marketCapInr / INR_PER_CRORE).toFixed(2))
        : null;
    case 'high52Week':
      return stock.market.high52Week;
    case 'low52Week':
      return stock.market.low52Week;
    case 'pctFrom52WeekHigh':
      return stock.market.pctFrom52WeekHigh;
    case 'pctFrom52WeekLow':
      return stock.market.pctFrom52WeekLow;
    case 'rsi14':
      return stock.technical?.rsi14 ?? null;
    case 'smaCrossover':
      return stock.technical && stock.technical.smaCrossover !== 'UNAVAILABLE'
        ? stock.technical.smaCrossover
        : null;
    case 'emaCrossover':
      return stock.technical && stock.technical.emaCrossover !== 'UNAVAILABLE'
        ? stock.technical.emaCrossover
        : null;
    case 'macdStatus':
      return stock.technical && stock.technical.macdStatus !== 'UNAVAILABLE'
        ? stock.technical.macdStatus
        : null;
    case 'bollingerPosition':
      return stock.technical && stock.technical.bollingerPosition !== 'UNAVAILABLE'
        ? stock.technical.bollingerPosition
        : null;
    case 'priceVsSma20':
      return stock.technical && stock.technical.priceVsSma20 !== 'UNAVAILABLE'
        ? stock.technical.priceVsSma20
        : null;
    case 'priceVsSma50':
      return stock.technical && stock.technical.priceVsSma50 !== 'UNAVAILABLE'
        ? stock.technical.priceVsSma50
        : null;
    case 'priceVsSma200':
      return stock.technical && stock.technical.priceVsSma200 !== 'UNAVAILABLE'
        ? stock.technical.priceVsSma200
        : null;
    case 'volumeVsAvg20':
      return stock.technical?.volumeVsAvg20 ?? null;
    case 'peRatio':
      return stock.fundamentals?.peRatio ?? null;
    case 'pbRatio':
      return stock.fundamentals?.pbRatio ?? null;
    case 'eps':
      return stock.fundamentals?.epsInr ?? null;
    case 'roe':
      return stock.fundamentals?.roePct ?? null;
    case 'debtToEquity':
      return stock.fundamentals?.debtToEquity ?? null;
    case 'dividendYield':
      return stock.fundamentals?.dividendYieldPct ?? null;
    case 'revenueGrowth':
      return stock.fundamentals?.revenueGrowthPct ?? null;
    case 'profitGrowth':
      return stock.fundamentals?.profitGrowthPct ?? null;
  }
}

/**
 * Evaluates a single allowlisted filter rule against a stock result.
 * Strictly returns false when the underlying metric is null/unavailable.
 */
export function evaluateFilterRule(stock: ScreenerStockResult, rule: ScreenerFilterRule): boolean {
  const actual = extractMetricValue(stock, rule.field);
  if (actual === null || actual === undefined) {
    return false;
  }

  if (rule.operator === 'eq') {
    return actual === rule.value;
  }

  if (typeof actual !== 'number' || !Number.isFinite(actual) || typeof rule.value !== 'number') {
    return false;
  }

  switch (rule.operator) {
    case 'gt':
      return actual > rule.value;
    case 'gte':
      return actual >= rule.value;
    case 'lt':
      return actual < rule.value;
    case 'lte':
      return actual <= rule.value;
    case 'between':
      return (
        typeof rule.valueTo === 'number' &&
        Number.isFinite(rule.valueTo) &&
        actual >= rule.value &&
        actual <= rule.valueTo
      );
    default:
      return false;
  }
}

export function evaluateFilterSet(
  stock: ScreenerStockResult,
  rules: ScreenerFilterRule[],
  logic: 'AND' | 'OR',
): boolean {
  if (rules.length === 0) return true;
  if (logic === 'OR') {
    return rules.some((rule) => evaluateFilterRule(stock, rule));
  }
  return rules.every((rule) => evaluateFilterRule(stock, rule));
}

function extractSortValue(stock: ScreenerStockResult, sortBy: ScreenerSortField): number | string | null {
  switch (sortBy) {
    case 'symbol':
      return stock.symbol;
    case 'companyName':
      return stock.companyName;
    case 'exchange':
      return stock.exchange;
    case 'lastPrice':
      return stock.market.lastPrice;
    case 'changePercent':
      return stock.market.changePercent;
    case 'volume':
      return stock.market.volume;
    case 'turnover':
      return stock.market.turnover;
    case 'marketCap':
      return stock.fundamentals?.marketCapInr ?? null;
    case 'rsi14':
      return stock.technical?.rsi14 ?? null;
    case 'volumeVsAvg20':
      return stock.technical?.volumeVsAvg20 ?? null;
    case 'peRatio':
      return stock.fundamentals?.peRatio ?? null;
    case 'dividendYield':
      return stock.fundamentals?.dividendYieldPct ?? null;
    case 'debtToEquity':
      return stock.fundamentals?.debtToEquity ?? null;
  }
}

/**
 * Sorts screener rows deterministically while always placing missing/null values last.
 */
export function sortScreenerResults(
  items: ScreenerStockResult[],
  sortBy: ScreenerSortField,
  sortDir: 'asc' | 'desc',
): ScreenerStockResult[] {
  const factor = sortDir === 'asc' ? 1 : -1;
  return [...items].sort((a, b) => {
    const va = extractSortValue(a, sortBy);
    const vb = extractSortValue(b, sortBy);
    if (va === null && vb === null) return a.symbol.localeCompare(b.symbol);
    if (va === null) return 1;
    if (vb === null) return -1;
    if (typeof va === 'string' && typeof vb === 'string') {
      const cmp = va.localeCompare(vb);
      return cmp !== 0 ? cmp * factor : a.symbol.localeCompare(b.symbol);
    }
    if (typeof va === 'number' && typeof vb === 'number') {
      if (va === vb) return a.symbol.localeCompare(b.symbol);
      return (va - vb) * factor;
    }
    return 0;
  });
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, Math.max(1, items.length)) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx]);
    }
  });
  await Promise.all(workers);
  return results;
}

export class ScreenerService {
  private readonly entitlements: EntitlementService;
  private readonly fundamentalProvider: FundamentalDataProvider;

  constructor(
    private readonly env: AppEnvConfig,
    private readonly marketDataService: MarketDataService,
    fundamentalProvider?: FundamentalDataProvider,
  ) {
    this.entitlements = new EntitlementService(env);
    this.fundamentalProvider = fundamentalProvider ?? new UnconfiguredFundamentalDataProvider();
  }

  getFundamentalProviderStatus(): {
    configured: boolean;
    providerName: string | null;
    message: string;
  } {
    if (this.fundamentalProvider.isConfigured) {
      return {
        configured: true,
        providerName: this.fundamentalProvider.displayName,
        message: `${this.fundamentalProvider.displayName} connected for verified fundamental screening.`,
      };
    }
    return {
      configured: false,
      providerName: null,
      message:
        'Fundamental data provider is not connected. P/E, P/B, EPS, ROE, Debt-to-Equity, Dividend Yield, Revenue Growth, Profit Growth, and Market Cap remain unavailable and are never fabricated.',
    };
  }

  async getVerifiedFundamentalsForInstrument(
    exchange: Exchange,
    symbol: string,
  ): Promise<VerifiedFundamentalMetrics | null> {
    if (!this.fundamentalProvider.isConfigured) return null;
    const cleanSymbol = symbol.trim().toUpperCase();
    const map = await this.fundamentalProvider.getBatchFundamentals([
      { exchange, symbol: cleanSymbol },
    ]);
    return map[`${exchange}:${cleanSymbol}`] ?? null;
  }

  /**
   * Enforces server-side tier limits and Paid filter gating for both screener execution and saving.
   */
  assertFiltersAllowedForTier(
    filters: ScreenerFilterRule[],
    tier: SubscriptionTier,
    templateId?: string | null,
  ): void {
    const quota = this.entitlements.checkQuota(tier, 'screenerFilters', filters.length);
    if (filters.length > quota.limit) {
      throw new HttpApiError(
        403,
        'SUBSCRIPTION_QUOTA_EXCEEDED',
        `Your ${tier} tier allows up to ${quota.limit} active screener filters per screen. Upgrade to Paid Intelligence for up to ${this.entitlements.getPlan('PAID').limits.maxScreenerFilters} filters.`,
        {
          resource: 'screenerFilters',
          limit: quota.limit,
          requestedCount: filters.length,
        },
      );
    }

    if (templateId) {
      const template = SCREENER_TEMPLATE_MAP.get(templateId);
      if (template && template.requiredTier === 'PAID' && tier !== 'PAID') {
        throw new HttpApiError(
          403,
          'SUBSCRIPTION_TIER_REQUIRED',
          `Prebuilt screen "${template.name}" requires a Paid Intelligence subscription.`,
          { templateId: template.id, requiredTier: 'PAID' },
        );
      }
    }

    if (tier !== 'PAID') {
      for (const rule of filters) {
        const def = SCREENER_FILTER_MAP.get(rule.field);
        if (def && def.requiredTier === 'PAID') {
          throw new HttpApiError(
            403,
            'SUBSCRIPTION_TIER_REQUIRED',
            `Filter "${def.label}" requires a Paid Intelligence subscription.`,
            { field: def.field, requiredTier: 'PAID' },
          );
        }
      }
    }
  }

  getFilterCatalog(tier: SubscriptionTier) {
    const plan = this.entitlements.getPlan(tier);
    const fundamentalStatus = this.getFundamentalProviderStatus();

    return {
      tier,
      limits: {
        maxScreenerFilters: plan.limits.maxScreenerFilters,
        maxSavedScreeners: plan.limits.maxSavedScreeners,
        maxComparisonInstruments: plan.limits.maxComparisonInstruments,
        maxCandidatesPerScan: SCREENER_MAX_CANDIDATES_PER_SCAN,
      },
      fundamentalProviderStatus: fundamentalStatus,
      filters: SCREENER_FILTER_DEFINITIONS.map((def) => ({
        ...def,
        availableForTier: def.requiredTier === 'FREE' || tier === 'PAID',
        providerSupported: !def.requiresFundamentalProvider || fundamentalStatus.configured,
      })),
      nonAdvisoryDisclaimer: SCREENER_NON_ADVISORY_DISCLAIMER,
    };
  }

  getTemplates(tier: SubscriptionTier) {
    const fundamentalStatus = this.getFundamentalProviderStatus();
    return {
      tier,
      fundamentalProviderStatus: fundamentalStatus,
      templates: PREBUILT_SCREENER_TEMPLATES.map((tpl) => ({
        ...tpl,
        availableForTier: tpl.requiredTier === 'FREE' || tier === 'PAID',
        providerSupported: !tpl.requiresFundamentalProvider || fundamentalStatus.configured,
      })),
      nonAdvisoryDisclaimer: SCREENER_NON_ADVISORY_DISCLAIMER,
    };
  }

  async runScreener(
    req: ValidatedScreenerRunRequest,
    tier: SubscriptionTier,
  ): Promise<ScreenerRunResult> {
    this.assertFiltersAllowedForTier(req.filters, tier, req.templateId);

    const fundamentalProviderStatus = this.getFundamentalProviderStatus();
    const providerReport = await this.marketDataService.getProviderStatusReport();

    if (!providerReport.runtimeFeedConfigured) {
      return {
        items: [],
        pagination: {
          page: req.page,
          limit: req.limit,
          totalMatched: 0,
          totalPages: 0,
          totalCandidatesEvaluated: 0,
          maxCandidatesPerScan: SCREENER_MAX_CANDIDATES_PER_SCAN,
        },
        appliedQuery: {
          exchangeScope: req.exchangeScope,
          logic: req.logic,
          filters: req.filters,
          templateId: req.templateId,
          sortBy: req.sortBy,
          sortDir: req.sortDir,
          searchQuery: req.searchQuery,
        },
        feedStatus: {
          configured: false,
          providerId: null,
          providerName: null,
          feedMode: 'UNCONFIGURED',
          freshness: 'UNAVAILABLE',
          lastUpdatedAt: null,
          message:
            'Market data provider is not configured. Configure a verified NSE/BSE market data provider to run stock screens.',
        },
        fundamentalProviderStatus,
        dataLimitations: [
          'No verified NSE/BSE market data provider is configured; zero stocks returned.',
          ...(fundamentalProviderStatus.configured ? [] : [fundamentalProviderStatus.message]),
        ],
        nonAdvisoryDisclaimer: SCREENER_NON_ADVISORY_DISCLAIMER,
      };
    }

    const dataLimitations: string[] = [];
    const usesFundamentalFilter = req.filters.some(
      (f) => SCREENER_FILTER_MAP.get(f.field)?.requiresFundamentalProvider,
    );
    if (!fundamentalProviderStatus.configured) {
      if (usesFundamentalFilter) {
        dataLimitations.push(
          'One or more active filters require a verified fundamental data provider, which is not connected. Missing fundamental fields are never treated as zero.',
        );
      } else {
        dataLimitations.push(fundamentalProviderStatus.message);
      }
    }

    // Resolve bounded candidate universe (strictly <= SCREENER_MAX_CANDIDATES_PER_SCAN)
    let candidates: Array<{
      exchange: Exchange;
      symbol: string;
      companyName?: string;
      sector?: string | null;
    }> = [];

    if (req.symbols && req.symbols.length > 0) {
      candidates = req.symbols
        .filter((s) => req.exchangeScope === 'ALL' || s.exchange === req.exchangeScope)
        .slice(0, SCREENER_MAX_CANDIDATES_PER_SCAN);
    } else {
      try {
        const searchRes = await this.marketDataService.searchInstruments({
          query: req.searchQuery || '',
          exchange: req.exchangeScope,
          page: 1,
          limit: SCREENER_MAX_CANDIDATES_PER_SCAN,
        });
        candidates = searchRes.items.slice(0, SCREENER_MAX_CANDIDATES_PER_SCAN).map((inst: InstrumentDirectoryRecord) => ({
          exchange: inst.exchange,
          symbol: inst.symbol,
          companyName: inst.companyName,
          sector: inst.sector ?? null,
        }));
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to fetch verified instrument directory.';
        return {
          items: [],
          pagination: {
            page: req.page,
            limit: req.limit,
            totalMatched: 0,
            totalPages: 0,
            totalCandidatesEvaluated: 0,
            maxCandidatesPerScan: SCREENER_MAX_CANDIDATES_PER_SCAN,
          },
          appliedQuery: {
            exchangeScope: req.exchangeScope,
            logic: req.logic,
            filters: req.filters,
            templateId: req.templateId,
            sortBy: req.sortBy,
            sortDir: req.sortDir,
            searchQuery: req.searchQuery,
          },
          feedStatus: {
            configured: true,
            providerId: providerReport.activeProviderId,
            providerName:
              providerReport.providers.find((p) => p.providerId === providerReport.activeProviderId)
                ?.displayName ?? null,
            feedMode: 'UNCONFIGURED',
            freshness: 'UNAVAILABLE',
            lastUpdatedAt: null,
            message: msg,
          },
          fundamentalProviderStatus,
          dataLimitations: [msg, ...dataLimitations],
          nonAdvisoryDisclaimer: SCREENER_NON_ADVISORY_DISCLAIMER,
        };
      }
    }

    if (candidates.length === 0) {
      const activeProvider = providerReport.providers.find(
        (p) => p.providerId === providerReport.activeProviderId,
      );
      return {
        items: [],
        pagination: {
          page: req.page,
          limit: req.limit,
          totalMatched: 0,
          totalPages: 0,
          totalCandidatesEvaluated: 0,
          maxCandidatesPerScan: SCREENER_MAX_CANDIDATES_PER_SCAN,
        },
        appliedQuery: {
          exchangeScope: req.exchangeScope,
          logic: req.logic,
          filters: req.filters,
          templateId: req.templateId,
          sortBy: req.sortBy,
          sortDir: req.sortDir,
          searchQuery: req.searchQuery,
        },
        feedStatus: {
          configured: true,
          providerId: activeProvider?.providerId ?? null,
          providerName: activeProvider?.displayName ?? null,
          feedMode: activeProvider?.supportedModes[0] ?? 'UNCONFIGURED',
          freshness: 'UNAVAILABLE',
          lastUpdatedAt: null,
          message: 'No verified NSE/BSE instruments matched the selected scope.',
        },
        fundamentalProviderStatus,
        dataLimitations,
        nonAdvisoryDisclaimer: SCREENER_NON_ADVISORY_DISCLAIMER,
      };
    }

    // Fetch batch verified quotes
    const batchQuotes = await this.marketDataService.getBatchQuotes(
      candidates.map((c) => ({ exchange: c.exchange, symbol: c.symbol })),
    );
    const quoteByKey = new Map<string, NormalizedMarketQuote>();
    for (const q of batchQuotes.items) {
      quoteByKey.set(`${q.exchange}:${q.symbol.toUpperCase()}`, q);
    }

    if (batchQuotes.unavailable.length > 0) {
      dataLimitations.push(
        `${batchQuotes.unavailable.length} candidate instrument(s) lacked verified quote snapshots and were excluded from price-dependent metrics.`,
      );
    }

    // Fetch batch fundamentals strictly if a verified fundamental provider is connected
    const fundamentalsByKey: Record<string, VerifiedFundamentalMetrics | null> =
      this.fundamentalProvider.isConfigured
        ? await this.fundamentalProvider.getBatchFundamentals(
            candidates.map((c) => ({ exchange: c.exchange, symbol: c.symbol })),
          )
        : {};

    // Fetch verified daily candles for technical & 52W metrics (bounded concurrency, cached by MarketDataService)
    const quotedCandidates = candidates.filter((c) =>
      quoteByKey.has(`${c.exchange}:${c.symbol.toUpperCase()}`),
    );
    const candlesByKey = new Map<string, NormalizedOhlcvBar[]>();
    let historicalUnavailableCount = 0;

    await mapWithConcurrency(quotedCandidates, 6, async (candidate) => {
      const key = `${candidate.exchange}:${candidate.symbol.toUpperCase()}`;
      try {
        const series = await this.marketDataService.getHistoricalCandles(
          candidate.exchange,
          candidate.symbol,
          '1D',
          252,
        );
        if (series.candles.length > 0) {
          candlesByKey.set(key, series.candles);
        }
      } catch {
        historicalUnavailableCount += 1;
      }
    });

    if (historicalUnavailableCount > 0) {
      dataLimitations.push(
        `Historical daily candles were unavailable for ${historicalUnavailableCount} instrument(s); their calculated technical and 52-week fields remain unavailable.`,
      );
    }

    // Assemble honest ScreenerStockResult rows separating raw market data, calculated signals, and verified fundamentals
    const evaluatedRows: ScreenerStockResult[] = [];
    let latestUpdatedIso: string | null = null;
    let aggregateFreshness: FeedFreshness = 'FRESH';

    for (const candidate of quotedCandidates) {
      const key = `${candidate.exchange}:${candidate.symbol.toUpperCase()}`;
      const quote = quoteByKey.get(key);
      if (!quote) continue;

      const candles = candlesByKey.get(key) ?? [];
      const technical =
        candles.length > 0
          ? calculateScreenerTechnicalMetrics(candles, quote.lastPrice, quote.volume)
          : null;
      const fundamentals = fundamentalsByKey[key] ?? null;

      const turnover =
        quote.lastPrice !== null && quote.volume !== null
          ? Number((quote.lastPrice * quote.volume).toFixed(2))
          : null;

      const rowLimitations: string[] = [];
      if (!technical) {
        rowLimitations.push('Historical daily candles unavailable for technical calculations.');
      }
      if (!fundamentals) {
        rowLimitations.push('Verified fundamental ratios unavailable.');
      }

      const ts = quote.provenance.exchangeTimestamp ?? quote.provenance.marketTimestamp;
      if (!latestUpdatedIso || ts > latestUpdatedIso) {
        latestUpdatedIso = ts;
      }
      if (quote.freshness === 'STALE') {
        aggregateFreshness = 'STALE';
      } else if (quote.freshness === 'DELAYED' && aggregateFreshness === 'FRESH') {
        aggregateFreshness = 'DELAYED';
      }

      evaluatedRows.push({
        instrumentId: key,
        exchange: quote.exchange,
        symbol: quote.symbol,
        companyName: quote.companyName || candidate.companyName || quote.symbol,
        sector: candidate.sector ?? null,
        market: {
          lastPrice: quote.lastPrice,
          previousClose: quote.previousClose,
          change: quote.change,
          changePercent: quote.changePercent,
          open: quote.open,
          high: quote.high,
          low: quote.low,
          volume: quote.volume,
          turnover,
          high52Week: technical?.high52Week ?? null,
          low52Week: technical?.low52Week ?? null,
          pctFrom52WeekHigh: technical?.pctFrom52WeekHigh ?? null,
          pctFrom52WeekLow: technical?.pctFrom52WeekLow ?? null,
        },
        technical,
        fundamentals,
        freshness: quote.freshness ?? 'DELAYED',
        provenance: quote.provenance,
        dataLimitations: rowLimitations,
      });
    }

    // Apply search-within-results + filter rules
    const searchLower = req.searchQuery.toLowerCase();
    const matched = evaluatedRows.filter((row) => {
      if (searchLower) {
        const matchesText =
          row.symbol.toLowerCase().includes(searchLower) ||
          row.companyName.toLowerCase().includes(searchLower) ||
          row.exchange.toLowerCase().includes(searchLower);
        if (!matchesText) return false;
      }
      return evaluateFilterSet(row, req.filters, req.logic);
    });

    // Sort deterministically (nulls last) & paginate
    const sorted = sortScreenerResults(matched, req.sortBy, req.sortDir);
    const totalMatched = sorted.length;
    const totalPages = totalMatched === 0 ? 0 : Math.ceil(totalMatched / req.limit);
    const startIdx = (req.page - 1) * req.limit;
    const pageItems = sorted.slice(startIdx, startIdx + req.limit);

    const firstQuote = batchQuotes.items[0];
    const activeProvider = providerReport.providers.find(
      (p) => p.providerId === providerReport.activeProviderId,
    );

    return {
      items: pageItems,
      pagination: {
        page: req.page,
        limit: req.limit,
        totalMatched,
        totalPages,
        totalCandidatesEvaluated: evaluatedRows.length,
        maxCandidatesPerScan: SCREENER_MAX_CANDIDATES_PER_SCAN,
      },
      appliedQuery: {
        exchangeScope: req.exchangeScope,
        logic: req.logic,
        filters: req.filters,
        templateId: req.templateId,
        sortBy: req.sortBy,
        sortDir: req.sortDir,
        searchQuery: req.searchQuery,
      },
      feedStatus: {
        configured: true,
        providerId: firstQuote?.provenance.sourceId ?? activeProvider?.providerId ?? null,
        providerName: firstQuote?.provenance.sourceName ?? activeProvider?.displayName ?? null,
        feedMode: firstQuote?.provenance.feedMode ?? activeProvider?.supportedModes[0] ?? 'UNCONFIGURED',
        freshness: evaluatedRows.length > 0 ? aggregateFreshness : 'UNAVAILABLE',
        lastUpdatedAt: latestUpdatedIso,
        message:
          evaluatedRows.length > 0
            ? `Evaluated ${evaluatedRows.length} verified ${req.exchangeScope === 'ALL' ? 'NSE/BSE' : req.exchangeScope} instrument(s).`
            : 'No verified quotes returned by the active market data provider.',
      },
      fundamentalProviderStatus,
      dataLimitations,
      nonAdvisoryDisclaimer: SCREENER_NON_ADVISORY_DISCLAIMER,
    };
  }

  async compareStocks(
    instruments: Array<{ exchange: Exchange; symbol: string }>,
    period: ComparisonPeriod,
    tier: SubscriptionTier,
  ): Promise<StockComparisonResult> {
    const quota = this.entitlements.checkQuota(tier, 'comparisonInstruments', instruments.length);
    if (instruments.length > quota.limit) {
      throw new HttpApiError(
        403,
        'SUBSCRIPTION_QUOTA_EXCEEDED',
        `Your ${tier} tier allows comparing up to ${quota.limit} instruments side by side. Upgrade to Paid Intelligence to compare up to ${this.entitlements.getPlan('PAID').limits.maxComparisonInstruments} instruments.`,
        {
          resource: 'comparisonInstruments',
          limit: quota.limit,
          requestedCount: instruments.length,
        },
      );
    }

    const fundamentalProviderStatus = this.getFundamentalProviderStatus();
    const providerReport = await this.marketDataService.getProviderStatusReport();

    if (!providerReport.runtimeFeedConfigured) {
      return {
        period,
        items: instruments.map((inst) => ({
          instrumentId: `${inst.exchange}:${inst.symbol}`,
          exchange: inst.exchange,
          symbol: inst.symbol,
          companyName: inst.symbol,
          available: false,
          unavailableReason: 'Market data provider is not configured.',
          market: {
            lastPrice: null,
            change: null,
            changePercent: null,
            volume: null,
            turnover: null,
          },
          performance: {
            period,
            periodReturnPct: null,
            periodHigh: null,
            periodLow: null,
            startDate: null,
            endDate: null,
            candleCount: 0,
          },
          risk: {
            annualizedVolatilityPct: null,
            maxDrawdownPct: null,
          },
          technical: null,
          fundamentals: null,
          freshness: 'UNAVAILABLE',
          provenance: null,
          limitations: ['Market data provider is not configured.'],
        })),
        normalizedSeries: [],
        alignment: {
          comparableCount: 0,
          commonStartDate: null,
          commonEndDate: null,
          dateRangeMismatchWarning:
            'Market data provider is not configured; normalized performance comparison is unavailable.',
        },
        fundamentalProviderStatus,
        nonAdvisoryDisclaimer: SCREENER_NON_ADVISORY_DISCLAIMER,
      };
    }

    const periodDays = periodToTradingDayLimit(period);
    const batchQuotes = await this.marketDataService.getBatchQuotes(instruments);
    const quoteByKey = new Map<string, NormalizedMarketQuote>();
    for (const q of batchQuotes.items) {
      quoteByKey.set(`${q.exchange}:${q.symbol.toUpperCase()}`, q);
    }

    const fundamentalsByKey: Record<string, VerifiedFundamentalMetrics | null> =
      this.fundamentalProvider.isConfigured
        ? await this.fundamentalProvider.getBatchFundamentals(instruments)
        : {};

    const periodCandlesByInstrument: Record<string, NormalizedOhlcvBar[]> = {};

    const items: StockComparisonItem[] = await mapWithConcurrency(instruments, 5, async (inst) => {
      const key = `${inst.exchange}:${inst.symbol.toUpperCase()}`;
      const quote = quoteByKey.get(key) ?? null;
      const fundamentals = fundamentalsByKey[key] ?? null;
      const limitations: string[] = [];

      let fullCandles: NormalizedOhlcvBar[] = [];
      let historyProvenance = quote?.provenance ?? null;
      let historyFreshness: FeedFreshness = quote?.freshness ?? 'UNAVAILABLE';
      let historyError: string | null = null;

      try {
        const series = await this.marketDataService.getHistoricalCandles(
          inst.exchange,
          inst.symbol,
          '1D',
          Math.max(252, periodDays),
        );
        fullCandles = [...series.candles].sort(
          (a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp),
        );
        if (!historyProvenance) {
          historyProvenance = series.provenance;
          historyFreshness = series.freshness ?? 'DELAYED';
        }
      } catch (err) {
        historyError = err instanceof Error ? err.message : 'Historical candles unavailable.';
        limitations.push(historyError);
      }

      if (!quote && fullCandles.length === 0) {
        return {
          instrumentId: key,
          exchange: inst.exchange,
          symbol: inst.symbol,
          companyName: inst.symbol,
          available: false,
          unavailableReason: historyError ?? 'Verified quote and historical candles are unavailable.',
          market: {
            lastPrice: null,
            change: null,
            changePercent: null,
            volume: null,
            turnover: null,
          },
          performance: {
            period,
            periodReturnPct: null,
            periodHigh: null,
            periodLow: null,
            startDate: null,
            endDate: null,
            candleCount: 0,
          },
          risk: {
            annualizedVolatilityPct: null,
            maxDrawdownPct: null,
          },
          technical: null,
          fundamentals,
          freshness: 'UNAVAILABLE',
          provenance: null,
          limitations,
        };
      }

      const periodSlice = fullCandles.slice(-periodDays);
      if (periodSlice.length > 0) {
        periodCandlesByInstrument[key] = periodSlice;
      }

      const periodCloses = periodSlice.map((c) => c.close);
      let periodReturnPct: number | null = null;
      let periodHigh: number | null = null;
      let periodLow: number | null = null;
      let startDate: string | null = null;
      let endDate: string | null = null;

      if (periodSlice.length >= 2) {
        const firstClose = periodSlice[0].close;
        const lastClose = periodSlice[periodSlice.length - 1].close;
        if (firstClose > 0) {
          periodReturnPct = Number((((lastClose - firstClose) / firstClose) * 100).toFixed(2));
        }
        periodHigh = Number(Math.max(...periodSlice.map((c) => c.high)).toFixed(2));
        periodLow = Number(Math.min(...periodSlice.map((c) => c.low)).toFixed(2));
        startDate = periodSlice[0].timestamp.slice(0, 10);
        endDate = periodSlice[periodSlice.length - 1].timestamp.slice(0, 10);
      } else if (periodSlice.length === 1) {
        periodHigh = Number(periodSlice[0].high.toFixed(2));
        periodLow = Number(periodSlice[0].low.toFixed(2));
        startDate = periodSlice[0].timestamp.slice(0, 10);
        endDate = periodSlice[0].timestamp.slice(0, 10);
        limitations.push('At least 2 verified sessions are needed to compute period return.');
      }

      if (!fundamentals) {
        limitations.push('Verified valuation and fundamental ratios unavailable.');
      }

      const technical =
        fullCandles.length > 0
          ? calculateScreenerTechnicalMetrics(fullCandles, quote?.lastPrice, quote?.volume)
          : null;

      const turnover =
        quote && quote.lastPrice !== null && quote.volume !== null
          ? Number((quote.lastPrice * quote.volume).toFixed(2))
          : null;

      return {
        instrumentId: key,
        exchange: inst.exchange,
        symbol: inst.symbol,
        companyName: quote?.companyName || inst.symbol,
        available: true,
        unavailableReason: null,
        market: {
          lastPrice: quote?.lastPrice ?? (periodCloses.length > 0 ? periodCloses[periodCloses.length - 1] : null),
          change: quote?.change ?? null,
          changePercent: quote?.changePercent ?? null,
          volume: quote?.volume ?? null,
          turnover,
        },
        performance: {
          period,
          periodReturnPct,
          periodHigh,
          periodLow,
          startDate,
          endDate,
          candleCount: periodSlice.length,
        },
        risk: {
          annualizedVolatilityPct: computeAnnualizedVolatilityPct(periodCloses),
          maxDrawdownPct: computeMaxDrawdownPct(periodCloses),
        },
        technical,
        fundamentals,
        freshness: historyFreshness,
        provenance: historyProvenance,
        limitations,
      };
    });

    const aligned = buildAlignedComparisonSeries(periodCandlesByInstrument);
    const comparableCount = Object.keys(periodCandlesByInstrument).length;

    return {
      period,
      items,
      normalizedSeries: aligned.points,
      alignment: {
        comparableCount,
        commonStartDate: aligned.commonStartDate,
        commonEndDate: aligned.commonEndDate,
        dateRangeMismatchWarning: aligned.dateRangeMismatchWarning,
      },
      fundamentalProviderStatus,
      nonAdvisoryDisclaimer: SCREENER_NON_ADVISORY_DISCLAIMER,
    };
  }
}
