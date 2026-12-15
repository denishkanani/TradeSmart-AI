/**
 * @fileoverview Shared frontend TypeScript contracts for Phase 1-5 endpoints.
 */

export interface ApiEnvelope<T> {
  success: boolean;
  data: T | null;
  error: {
    code: string;
    message: string;
    requestId?: string;
  } | null;
  meta: {
    timestamp: string;
    apiVersion: 'v1';
    phase: string;
  };
}

export interface PlannedSubsystem {
  id: string;
  name: string;
  targetPhase: string;
  implemented: boolean;
}

export type ChartIntervalDto = '1m' | '5m' | '15m' | '30m' | '1h' | '4h' | '1D' | '1W' | '1M';

export interface MarketProviderCapability {
  providerId: string;
  displayName: string;
  supportedExchanges: ('NSE' | 'BSE')[];
  supportedModes: ('LIVE' | 'DELAYED' | 'HISTORICAL' | 'MOCK')[];
  supportedIntervals?: ChartIntervalDto[];
  requiresPaidLicenseForLive: boolean;
  commercialRedistributionAllowed?: boolean;
  isConfigured: boolean;
  supportsQuotes?: boolean;
  supportsHistorical?: boolean;
  supportsIndices?: boolean;
  supportsInstruments?: boolean;
  notes: string;
}

export interface ArchitectureOverview {
  project: string;
  productIdentity?: string;
  custodyModel?: string;
  phase: string;
  marketsSupported: ('NSE' | 'BSE')[];
  registeredMarketProviders: MarketProviderCapability[];
  plannedSubsystems: PlannedSubsystem[];
}

export type SubscriptionTier = 'FREE' | 'PAID';

export interface SubscriptionPlanDto {
  tier: SubscriptionTier;
  code: string;
  displayName: string;
  description: string;
  billing: {
    currency: 'INR';
    monthlyPriceInr: number | null;
    annualPriceInr: number | null;
    pricingConfigured: boolean;
    billingCategory: string;
    custodyDisclaimer: string;
  };
  features: Record<string, boolean>;
  limits: {
    maxWatchlists: number;
    maxSymbolsPerWatchlist: number;
    maxAlerts: number;
    maxTrackedPortfolios: number;
    maxHoldingsPerPortfolio: number;
    maxIndicatorsPerChart: number;
    maxSavedScreeners?: number;
    maxScreenerFilters?: number;
    maxComparisonInstruments?: number;
  };
}

export interface SubscriptionCatalogResponse {
  currency: 'INR';
  paymentGatewayConfigured: boolean;
  paymentGatewayProvider: string;
  pricingConfigured?: boolean;
  complianceGate?: {
    gateEnabled: boolean;
    checkoutAllowed: boolean;
    missingVerifications: string[];
  } | null;
  custodyPolicy: string;
  plans: SubscriptionPlanDto[];
}

export type UserRole = 'USER' | 'ADMIN' | 'SUPPORT';
export type AccountStatus = 'ACTIVE' | 'SUSPENDED' | 'PENDING_VERIFICATION' | 'DEACTIVATED';
export type ExchangeCode = 'NSE' | 'BSE';
export type DataFeedMode = 'LIVE' | 'DELAYED' | 'HISTORICAL' | 'MOCK';
export type FeedFreshness = 'FRESH' | 'DELAYED' | 'STALE' | 'UNAVAILABLE';

export interface MarketDataProvenanceDto {
  sourceId: string;
  sourceName: string;
  feedMode: DataFeedMode;
  isLive: boolean;
  isDelayed: boolean;
  delayMinutes: number | null;
  marketTimestamp: string;
  exchangeTimestamp?: string;
  sourceTimestamp?: string;
  fetchedAt: string;
  receivedAt?: string;
  timezone?: string;
  disclaimer: string;
}

export interface NormalizedMarketQuoteDto {
  instrumentId?: string;
  exchange: ExchangeCode;
  symbol: string;
  companyName?: string | null;
  instrumentType: 'EQUITY' | 'INDEX' | 'ETF';
  currency: 'INR';
  lastPrice: number | null;
  previousClose: number | null;
  change: number | null;
  changePercent: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  volume: number | null;
  freshness?: FeedFreshness;
  isCached?: boolean;
  cachedAt?: string | null;
  provenance: MarketDataProvenanceDto;
}

export interface NormalizedIndexQuoteDto {
  indexId: string;
  name: string;
  exchange: ExchangeCode;
  symbol: string;
  lastPrice: number | null;
  previousClose: number | null;
  change: number | null;
  changePercent: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  freshness: FeedFreshness;
  isCached: boolean;
  cachedAt: string | null;
  provenance: MarketDataProvenanceDto;
}

export interface InstrumentDirectoryRecordDto {
  instrumentId: string;
  exchange: ExchangeCode;
  symbol: string;
  companyName: string;
  instrumentType: 'EQUITY' | 'INDEX' | 'ETF';
  isin: string | null;
  exchangeToken: string | null;
  tradingStatus: string | null;
  sector: string | null;
  directoryUpdatedAt: string;
  provenance: MarketDataProvenanceDto;
}

export interface InstrumentSearchResponseDto {
  items: InstrumentDirectoryRecordDto[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
  isCached: boolean;
  provenance: MarketDataProvenanceDto;
}

export interface HistoricalCandleDto {
  timestamp: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
}

export interface HistoricalCandleSeriesDto {
  instrumentId?: string;
  exchange: ExchangeCode;
  symbol: string;
  interval: ChartIntervalDto;
  currency: 'INR';
  candles: HistoricalCandleDto[];
  freshness?: FeedFreshness;
  isCached?: boolean;
  cachedAt?: string | null;
  duplicateCountRemoved?: number;
  missingIntervalsNote?: string | null;
  provenance: MarketDataProvenanceDto;
}

export interface ExchangeSessionEvaluationDto {
  exchange: ExchangeCode;
  sessionStatus:
    | 'PRE_MARKET'
    | 'MARKET_OPEN'
    | 'POST_MARKET'
    | 'HOLIDAY'
    | 'WEEKEND'
    | 'SPECIAL_SESSION'
    | 'MARKET_CLOSED';
  sessionLabel: string;
  isTradingDay: boolean;
  isWeekend: boolean;
  isHoliday: boolean;
  holidayName: string | null;
  isSpecialSession: boolean;
  specialSessionName: string | null;
  holidayCalendarConfigured: boolean;
  istDate: string;
  istTimeFormatted: string;
  regularHoursIst: string;
}

export interface IndianMarketCalendarEvaluationDto {
  timezone: 'Asia/Kolkata';
  istDate: string;
  istTimeFormatted: string;
  nse: ExchangeSessionEvaluationDto;
  bse: ExchangeSessionEvaluationDto;
  feedAvailability: 'UNAVAILABLE' | 'DELAYED' | 'HISTORICAL' | 'MOCK' | 'LIVE';
  providerConfigured: boolean;
  providerId: string;
  holidayCalendarNotice: string;
}

export interface MarketOverviewResponseDto {
  session: IndianMarketCalendarEvaluationDto;
  feed: {
    configured: boolean;
    operational: boolean;
    providerId: string | null;
    providerName: string | null;
    feedMode: DataFeedMode | 'UNCONFIGURED';
    freshness: FeedFreshness;
    isCached: boolean;
    cachedAt: string | null;
    lastUpdatedAt: string | null;
    message: string;
    staleWarning: string | null;
  };
  indices: NormalizedIndexQuoteDto[];
  provenance: MarketDataProvenanceDto | null;
}

export interface ProviderStatusReportDto {
  activeProviderId: string;
  runtimeFeedConfigured: boolean;
  allowedModes: DataFeedMode[];
  providers: Array<
    MarketProviderCapability & {
      health: {
        providerId: string;
        displayName?: string;
        configured: boolean;
        operational: boolean;
        feedMode: DataFeedMode | 'UNCONFIGURED';
        checkedAt: string;
        latencyMs?: number | null;
        lastSuccessAt?: string | null;
        lastErrorCode?: string | null;
        message: string;
      };
    }
  >;
  cache: {
    backend: 'in-memory-ttl' | 'redis';
    distributed: boolean;
    redisConfigured: boolean;
    ttlSeconds: number;
    entriesCount: number;
    hits: number;
    misses: number;
    invalidations: number;
    inFlightCoalesced: number;
    limitationNote: string;
  };
}

export interface SafeUserProfileDto {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  tier: SubscriptionTier;
  accountStatus: AccountStatus;
  emailVerifiedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DatabaseHealthDto {
  configured: boolean;
  connected: boolean;
  driver: string;
  status: 'CONNECTED' | 'NOT_CONFIGURED' | 'CONNECTION_ERROR';
  message: string;
}

export interface HealthStatusResponse {
  service: string;
  status: string;
  phase: string;
  uptimeSeconds: number;
  configuration: {
    services: {
      postgresql: { configured: boolean };
      authentication: { configured: boolean };
      emailDelivery: { provider: string; configured: boolean };
      subscriptionBilling: { provider: string; configured: boolean };
    };
  };
  database: DatabaseHealthDto;
}

export interface AuthBundleResponse {
  user: SafeUserProfileDto;
  accessToken: string;
  expiresInSeconds: number;
  plan: SubscriptionPlanDto;
}

export interface UserSubscriptionDto {
  id: string;
  userId: string;
  tier: SubscriptionTier;
  planCode: string;
  status: string;
  billingCycle: 'NONE' | 'MONTHLY' | 'ANNUAL';
  startedAt: string;
  expiresAt: string | null;
  cancelledAt: string | null;
  autoRenew: boolean;
  gatewayProvider: string;
}

export interface AuthMeResponse {
  user: SafeUserProfileDto;
  subscription: UserSubscriptionDto | null;
  entitlements: SubscriptionPlanDto;
  usage: {
    watchlistsCount: number;
    portfoliosCount: number;
  };
}

export interface SessionSummaryDto {
  id: string;
  deviceLabel: string | null;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export interface WatchlistItemDto {
  id: string;
  watchlistId: string;
  symbol: string;
  exchange: ExchangeCode;
  notes?: string;
  createdAt: string;
  quote?: NormalizedMarketQuoteDto | null;
}

export interface WatchlistWithItemsDto {
  id: string;
  userId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  totalItemCount?: number;
  items: WatchlistItemDto[];
}

export interface FeedStatusBannerDto {
  configured: boolean;
  feedMode: DataFeedMode | 'UNCONFIGURED';
  providerName: string | null;
  lastUpdatedAt: string | null;
  staleWarning: string | null;
  message: string;
}

export interface WatchlistsListResponse {
  watchlists: WatchlistWithItemsDto[];
  quotes?: Record<string, NormalizedMarketQuoteDto | null>;
  appliedQuery?: {
    sortBy: WatchlistSortFieldDto;
    sortDir: 'asc' | 'desc';
    searchQuery: string;
  };
  feedStatus?: FeedStatusBannerDto;
  quota: {
    tier: SubscriptionTier;
    maxWatchlists: number;
    remainingWatchlists: number;
    maxSymbolsPerWatchlist: number;
    maxComparisonInstruments?: number;
  };
}

export interface TrackedHoldingDto {
  id: string;
  portfolioId: string;
  exchange: ExchangeCode;
  symbol: string;
  quantity: number;
  averagePurchasePriceInr: string;
  purchaseDate: string;
  sector: string;
  notes: string;
  updatedAt: string;
}

export interface StockHoldingPerformanceDto {
  holdingId: string;
  exchange: ExchangeCode;
  symbol: string;
  quantity: number;
  averagePurchasePriceInr: number;
  investedAmountInr: number;
  currentPriceInr: number | null;
  currentEstimatedValueInr: number | null;
  unrealizedPnlInr: number | null;
  unrealizedPnlPct: number | null;
  allocationByCostPct: number;
  purchaseDate: string;
  notes: string;
}

export interface PortfolioSummaryDto {
  portfolioId: string;
  totalInvestedAmountInr: number;
  totalCurrentEstimatedValueInr: number | null;
  totalUnrealizedPnlInr: number | null;
  totalUnrealizedPnlPct: number | null;
  valuationComplete: boolean;
  stockBreakdown: StockHoldingPerformanceDto[];
  trackingNotice: string;
  valuedAt: string;
}

export interface PortfolioTrackerWithSummaryDto {
  id: string;
  userId: string;
  name: string;
  currency: 'INR';
  trackingMode: 'MANUAL_HOLDINGS_ONLY';
  createdAt: string;
  updatedAt: string;
  holdingsCount: number;
  summary: PortfolioSummaryDto;
}

export interface PortfoliosListResponse {
  trackingPolicy: string;
  portfolios: PortfolioTrackerWithSummaryDto[];
  feedStatus?: FeedStatusBannerDto;
  quota: {
    tier: SubscriptionTier;
    maxTrackedPortfolios: number;
    remainingPortfolios: number;
    maxHoldingsPerPortfolio: number;
  };
}

export interface PortfolioDetailResponse {
  portfolio: {
    id: string;
    userId: string;
    name: string;
    currency: 'INR';
    trackingMode: 'MANUAL_HOLDINGS_ONLY';
    createdAt: string;
    updatedAt: string;
  };
  holdings: TrackedHoldingDto[];
  summary: PortfolioSummaryDto;
  quotes?: Record<string, NormalizedMarketQuoteDto | null>;
  trackingPolicy: string;
  liveValuationStatus: {
    available: boolean;
    feedConfigured?: boolean;
    feedMode?: DataFeedMode | 'UNCONFIGURED';
    providerName?: string | null;
    lastUpdatedAt?: string | null;
    staleWarning?: string | null;
    reason: string;
  };
}

export interface SubscriptionMeResponse {
  effectiveTier: SubscriptionTier;
  subscription: UserSubscriptionDto | null;
  plan: SubscriptionPlanDto;
  usage: {
    watchlistsUsed: number;
    portfoliosUsed: number;
  };
  paymentGatewayConfigured: boolean;
  paymentGatewayProvider: string;
  billingPolicy: string;
}

// Phase 7 — Stock Screener, Stock Comparison & Watchlist Intelligence DTOs
export type WatchlistSortFieldDto =
  | 'createdAt'
  | 'symbol'
  | 'exchange'
  | 'lastPrice'
  | 'changePercent';

export type ScreenerExchangeScopeDto = 'ALL' | 'NSE' | 'BSE';
export type ScreenerLogicDto = 'AND' | 'OR';
export type ScreenerCategoryDto = 'MARKET' | 'TECHNICAL' | 'FUNDAMENTAL';
export type ScreenerOperatorDto = 'gt' | 'gte' | 'lt' | 'lte' | 'between' | 'eq';
export type ComparisonPeriodDto = '1M' | '3M' | '6M' | '1Y';

export type ScreenerSortFieldDto =
  | 'symbol'
  | 'companyName'
  | 'exchange'
  | 'lastPrice'
  | 'changePercent'
  | 'volume'
  | 'turnover'
  | 'marketCap'
  | 'rsi14'
  | 'volumeVsAvg20'
  | 'peRatio'
  | 'dividendYield'
  | 'debtToEquity';

export interface ScreenerFilterRuleDto {
  field: string;
  operator: ScreenerOperatorDto;
  value?: number | string;
  valueTo?: number;
}

export interface ScreenerFilterDefinitionDto {
  field: string;
  label: string;
  category: ScreenerCategoryDto;
  valueType: 'number' | 'enum';
  unit: string | null;
  operators: ScreenerOperatorDto[];
  enumOptions?: Array<{ value: string; label: string }>;
  minValue?: number;
  maxValue?: number;
  requiredTier: SubscriptionTier;
  requiresHistoricalCandles: boolean;
  requiresFundamentalProvider: boolean;
  description: string;
  availableForTier: boolean;
  providerSupported: boolean;
}

export interface FundamentalProviderStatusDto {
  configured: boolean;
  providerName: string | null;
  message: string;
}

export interface ScreenerFilterCatalogResponseDto {
  tier: SubscriptionTier;
  limits: {
    maxScreenerFilters: number;
    maxSavedScreeners: number;
    maxComparisonInstruments: number;
    maxCandidatesPerScan: number;
  };
  fundamentalProviderStatus: FundamentalProviderStatusDto;
  filters: ScreenerFilterDefinitionDto[];
  nonAdvisoryDisclaimer: string;
}

export interface ScreenerTemplateDto {
  id: string;
  name: string;
  category: ScreenerCategoryDto;
  description: string;
  exchangeScope: ScreenerExchangeScopeDto;
  logic: ScreenerLogicDto;
  filters: ScreenerFilterRuleDto[];
  defaultSortBy: ScreenerSortFieldDto;
  defaultSortDir: 'asc' | 'desc';
  requiredTier: SubscriptionTier;
  requiresHistoricalCandles: boolean;
  requiresFundamentalProvider: boolean;
  nonAdvisoryNotice: string;
  availableForTier: boolean;
  providerSupported: boolean;
}

export interface ScreenerTemplatesResponseDto {
  tier: SubscriptionTier;
  fundamentalProviderStatus: FundamentalProviderStatusDto;
  templates: ScreenerTemplateDto[];
  nonAdvisoryDisclaimer: string;
}

export interface CalculatedTechnicalMetricsDto {
  rsi14: number | null;
  sma20: number | null;
  sma50: number | null;
  sma200: number | null;
  ema20: number | null;
  ema50: number | null;
  macd: number | null;
  macdSignal: number | null;
  macdHistogram: number | null;
  macdStatus: 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'UNAVAILABLE';
  smaCrossover: 'BULLISH_CROSS' | 'BEARISH_CROSS' | 'ABOVE' | 'BELOW' | 'UNAVAILABLE';
  emaCrossover: 'BULLISH_CROSS' | 'BEARISH_CROSS' | 'ABOVE' | 'BELOW' | 'UNAVAILABLE';
  bollingerUpper: number | null;
  bollingerMiddle: number | null;
  bollingerLower: number | null;
  bollingerPosition: 'ABOVE_UPPER' | 'UPPER_HALF' | 'LOWER_HALF' | 'BELOW_LOWER' | 'UNAVAILABLE';
  priceVsSma20: 'ABOVE' | 'BELOW' | 'UNAVAILABLE';
  priceVsSma50: 'ABOVE' | 'BELOW' | 'UNAVAILABLE';
  priceVsSma200: 'ABOVE' | 'BELOW' | 'UNAVAILABLE';
  avgVolume20: number | null;
  volumeVsAvg20: number | null;
  high52Week: number | null;
  low52Week: number | null;
  pctFrom52WeekHigh: number | null;
  pctFrom52WeekLow: number | null;
  annualizedVolatilityPct: number | null;
  candleCount: number;
  calculatedFromInterval: '1D' | null;
}

export interface VerifiedFundamentalMetricsDto {
  marketCapInr: number | null;
  peRatio: number | null;
  pbRatio: number | null;
  epsInr: number | null;
  roePct: number | null;
  debtToEquity: number | null;
  dividendYieldPct: number | null;
  revenueGrowthPct: number | null;
  profitGrowthPct: number | null;
  asOf: string | null;
  sourceName: string | null;
}

export interface ScreenerStockResultDto {
  instrumentId: string;
  exchange: ExchangeCode;
  symbol: string;
  companyName: string;
  sector: string | null;
  market: {
    lastPrice: number | null;
    previousClose: number | null;
    change: number | null;
    changePercent: number | null;
    open: number | null;
    high: number | null;
    low: number | null;
    volume: number | null;
    turnover: number | null;
    high52Week: number | null;
    low52Week: number | null;
    pctFrom52WeekHigh: number | null;
    pctFrom52WeekLow: number | null;
  };
  technical: CalculatedTechnicalMetricsDto | null;
  fundamentals: VerifiedFundamentalMetricsDto | null;
  freshness: FeedFreshness;
  provenance: MarketDataProvenanceDto;
  dataLimitations: string[];
}

export interface ScreenerRunResponseDto {
  items: ScreenerStockResultDto[];
  pagination: {
    page: number;
    limit: number;
    totalMatched: number;
    totalPages: number;
    totalCandidatesEvaluated: number;
    maxCandidatesPerScan: number;
  };
  appliedQuery: {
    exchangeScope: ScreenerExchangeScopeDto;
    logic: ScreenerLogicDto;
    filters: ScreenerFilterRuleDto[];
    templateId: string | null;
    sortBy: ScreenerSortFieldDto;
    sortDir: 'asc' | 'desc';
    searchQuery: string;
  };
  feedStatus: {
    configured: boolean;
    providerId: string | null;
    providerName: string | null;
    feedMode: DataFeedMode | 'UNCONFIGURED';
    freshness: FeedFreshness;
    lastUpdatedAt: string | null;
    message: string;
  };
  fundamentalProviderStatus: FundamentalProviderStatusDto;
  dataLimitations: string[];
  nonAdvisoryDisclaimer: string;
}

export interface SavedScreenerDto {
  id: string;
  userId: string;
  name: string;
  description: string;
  exchangeScope: ScreenerExchangeScopeDto;
  logic: ScreenerLogicDto;
  filters: ScreenerFilterRuleDto[];
  createdAt: string;
  updatedAt: string;
}

export interface SavedScreenersListResponseDto {
  savedScreeners: SavedScreenerDto[];
  quota: {
    tier: SubscriptionTier;
    maxSavedScreeners: number;
    remainingSavedScreeners: number;
    maxScreenerFilters: number;
  };
}

export interface StockComparisonPointDto {
  date: string;
  values: Record<string, number | null>;
  rawCloses: Record<string, number | null>;
}

export interface StockComparisonItemDto {
  instrumentId: string;
  exchange: ExchangeCode;
  symbol: string;
  companyName: string;
  available: boolean;
  unavailableReason: string | null;
  market: {
    lastPrice: number | null;
    change: number | null;
    changePercent: number | null;
    volume: number | null;
    turnover: number | null;
  };
  performance: {
    period: ComparisonPeriodDto;
    periodReturnPct: number | null;
    periodHigh: number | null;
    periodLow: number | null;
    startDate: string | null;
    endDate: string | null;
    candleCount: number;
  };
  risk: {
    annualizedVolatilityPct: number | null;
    maxDrawdownPct: number | null;
  };
  technical: CalculatedTechnicalMetricsDto | null;
  fundamentals: VerifiedFundamentalMetricsDto | null;
  freshness: FeedFreshness;
  provenance: MarketDataProvenanceDto | null;
  limitations: string[];
}

export interface StockComparisonResponseDto {
  period: ComparisonPeriodDto;
  items: StockComparisonItemDto[];
  normalizedSeries: StockComparisonPointDto[];
  alignment: {
    comparableCount: number;
    commonStartDate: string | null;
    commonEndDate: string | null;
    dateRangeMismatchWarning: string | null;
  };
  fundamentalProviderStatus: FundamentalProviderStatusDto;
  nonAdvisoryDisclaimer: string;
}

// Phase 8 — AI Market Intelligence, Stock Research & News Intelligence DTOs
export type MarketSessionPhaseDto =
  | 'PRE_MARKET'
  | 'REGULAR_SESSION'
  | 'POST_MARKET'
  | 'MARKET_HOLIDAY'
  | 'MARKET_CLOSED';

export interface EvidenceReferenceDto {
  evidenceId: string;
  sourceProvider: string;
  instrumentId: string;
  exchange: ExchangeCode | 'ALL';
  dataType: string;
  observationTimestamp: string;
  feedMode: DataFeedMode | 'CALCULATED' | 'UNCONFIGURED';
  isLive: boolean;
  isDelayed: boolean;
  candleDateRange: { from: string; to: string; count: number } | null;
  freshness: FeedFreshness | 'CALCULATED';
  summary: string;
  verifiedNumbers: number[];
}

export interface AiServiceStatusDto {
  aiProvider: {
    providerId: string;
    displayName: string;
    configured: boolean;
    operational: boolean;
    modelId: string;
    checkedAt: string;
    message: string;
  };
  newsProvider: {
    providerId: string;
    displayName: string;
    configured: boolean;
  };
  fundamentalProvider: FundamentalProviderStatusDto;
  capabilities: {
    dailyMarketSummary: boolean;
    marketTrendAnalysis: boolean;
    deterministicIntelligenceFeed: boolean;
    stockResearchBasic: boolean;
    stockResearchDetailed: boolean;
    newsIntelligence: boolean;
  };
  config: {
    timeoutMs: number;
    maxRetries: number;
    cacheTtlSeconds: number;
  };
  tierLimits: {
    tier: SubscriptionTier;
    maxDailyAiRequests: number;
    maxAiResearchHistory: number;
    detailedResearchAllowed: boolean;
  };
  disclaimer: string;
}

export interface IndexSummaryEntryDto {
  indexCode: string;
  exchange: ExchangeCode;
  lastPrice: number | null;
  change: number | null;
  changePercent: number | null;
  observation: string;
  evidenceIds: string[];
}

export interface DailyMarketSummaryDto {
  status: 'AVAILABLE' | 'INSUFFICIENT_DATA' | 'AI_NOT_CONFIGURED';
  sessionPhase: MarketSessionPhaseDto;
  sessionLabel: string;
  istTimestamp: string;
  headline: string;
  executiveOverview: string;
  indicesOverview: {
    nifty50: IndexSummaryEntryDto | null;
    sensex: IndexSummaryEntryDto | null;
    bankNifty: IndexSummaryEntryDto | null;
  };
  marketBreadthContext: string;
  sectorPerformanceContext: string;
  volumeContext: string;
  volatilityContext: string;
  keyTechnicalMovements: Array<{
    title: string;
    detail: string;
    evidenceIds: string[];
  }>;
  dataLimitations: string[];
  evidenceSources: EvidenceReferenceDto[];
  providerMeta: {
    aiConfigured: boolean;
    providerId: string;
    modelId: string;
    cached: boolean;
    cacheExpiresAt: string | null;
    generatedAt: string;
  };
  disclaimer: string;
}

export interface MarketTrendHorizonBlockDto {
  horizon: 'SHORT_TERM' | 'MEDIUM_TERM' | 'LONG_TERM';
  direction: 'UPTREND_BIAS' | 'DOWNTREND_BIAS' | 'SIDEWAYS_CONSOLIDATION' | 'INSUFFICIENT_DATA';
  strength: 'STRONG' | 'MODERATE' | 'WEAK' | 'INSUFFICIENT_DATA';
  explanation: string;
  evidenceIds: string[];
}

export interface MarketTrendAnalysisDto {
  status: 'AVAILABLE' | 'INSUFFICIENT_DATA' | 'AI_NOT_CONFIGURED';
  exchangeScope: ScreenerExchangeScopeDto;
  sessionPhase: MarketSessionPhaseDto;
  istTimestamp: string;
  trends: {
    shortTerm: MarketTrendHorizonBlockDto;
    mediumTerm: MarketTrendHorizonBlockDto;
    longTerm: MarketTrendHorizonBlockDto;
  };
  momentumContext: string;
  volatilityContext: string;
  volumeBehavior: string;
  technicalLevels: Array<{
    instrumentId: string;
    levelType: string;
    value: number;
    basis: string;
    evidenceIds: string[];
  }>;
  dataLimitations: string[];
  evidenceSources: EvidenceReferenceDto[];
  providerMeta: {
    aiConfigured: boolean;
    providerId: string;
    modelId: string;
    cached: boolean;
    cacheExpiresAt: string | null;
    generatedAt: string;
  };
  disclaimer: string;
}

export interface MarketIntelligenceFeedItemDto {
  id: string;
  category: string;
  exchange: ExchangeCode;
  symbol: string;
  companyName: string;
  instrumentId: string;
  headline: string;
  deterministicFact: string;
  aiExplanation: string | null;
  severity: 'HIGH' | 'MEDIUM' | 'INFO';
  observedAt: string;
  feedMode: DataFeedMode | 'CALCULATED';
  freshness: FeedFreshness;
  evidenceIds: string[];
  isAdvisory: false;
}

export interface MarketIntelligenceFeedResponseDto {
  exchangeScope: ScreenerExchangeScopeDto;
  sessionPhase: MarketSessionPhaseDto;
  istTimestamp: string;
  marketDataConfigured: boolean;
  aiConfigured: boolean;
  items: MarketIntelligenceFeedItemDto[];
  evidenceSources: EvidenceReferenceDto[];
  message: string;
  disclaimer: string;
}

export type StockResearchDepthDto = 'BASIC' | 'DETAILED';

export interface StockResearchSectionBlockDto {
  status: 'AVAILABLE' | 'UNAVAILABLE' | 'INSUFFICIENT_DATA';
  summary: string;
  keyPoints: string[];
  evidenceIds: string[];
}

export interface StockResearchReportDto {
  historyId: string | null;
  researchType: string;
  depth: StockResearchDepthDto;
  companyOverview: {
    instrumentId: string;
    exchange: ExchangeCode;
    symbol: string;
    companyName: string;
    sector: string | null;
    overviewText: string;
    evidenceIds: string[];
  };
  currentDataSnapshot: {
    lastPriceInr: number | null;
    previousCloseInr: number | null;
    changeInr: number | null;
    changePercent: number | null;
    openInr: number | null;
    highInr: number | null;
    lowInr: number | null;
    volume: number | null;
    high52WeekInr: number | null;
    low52WeekInr: number | null;
    feedMode: DataFeedMode | 'UNCONFIGURED';
    freshness: FeedFreshness;
    sourceName: string | null;
    observationTimestamp: string | null;
    evidenceIds: string[];
  };
  priceAndTrendAnalysis: StockResearchSectionBlockDto;
  technicalIndicatorSummary: StockResearchSectionBlockDto & {
    metrics: {
      rsi14: number | null;
      sma20: number | null;
      sma50: number | null;
      sma200: number | null;
      ema20: number | null;
      ema50: number | null;
      macdStatus: string;
      smaCrossover: string;
      emaCrossover: string;
      bollingerPosition: string;
      candleCount: number;
    };
  };
  momentumAnalysis: StockResearchSectionBlockDto;
  volumeAnalysis: StockResearchSectionBlockDto;
  volatilityContext: StockResearchSectionBlockDto & {
    annualizedVolatilityPct: number | null;
    maxDrawdownPct: number | null;
  };
  supportAndResistance: {
    status: 'AVAILABLE' | 'UNAVAILABLE' | 'INSUFFICIENT_DATA';
    summary: string;
    levels: Array<{
      type: 'SUPPORT' | 'RESISTANCE';
      levelInr: number;
      basis: string;
      evidenceIds: string[];
    }>;
    evidenceIds: string[];
  };
  fundamentalOverview: StockResearchSectionBlockDto & {
    providerConnected: boolean;
    metrics: {
      marketCapInr: number | null;
      peRatio: number | null;
      pbRatio: number | null;
      epsInr: number | null;
      roePct: number | null;
      debtToEquity: number | null;
      dividendYieldPct: number | null;
      revenueGrowthPct: number | null;
      profitGrowthPct: number | null;
    };
  };
  strengthsAndWeaknesses: {
    status: 'AVAILABLE' | 'INSUFFICIENT_DATA';
    strengths: string[];
    weaknesses: string[];
    evidenceIds: string[];
  };
  keyRisks: {
    items: string[];
    evidenceIds: string[];
  };
  missingOrUnavailableInformation: string[];
  researchSummary: {
    summaryText: string;
    evidenceIds: string[];
  };
  evidenceSources: EvidenceReferenceDto[];
  generatedAt: string;
  providerMeta: {
    providerId: string;
    modelId: string;
    latencyMs: number;
    tokenUsage: {
      promptTokens: number;
      completionTokens: number;
      totalTokens: number;
    };
    tier: SubscriptionTier;
    cached: boolean;
  };
  disclaimer: string;
}

export interface AiResearchHistoryItemDto {
  id: string;
  userId: string;
  instrumentId: string;
  exchange: ExchangeCode;
  symbol: string;
  researchType: string;
  structuredResult: StockResearchReportDto;
  providerId: string;
  modelId: string;
  evidenceMetadata: Record<string, unknown>;
  createdAt: string;
}

export interface AiResearchHistoryListDto {
  items: AiResearchHistoryItemDto[];
  tier: SubscriptionTier;
  maxHistoryLimit: number;
}

export interface AiUsageSummaryDto {
  tier: SubscriptionTier;
  dailyLimit: number;
  dailyUsed: number;
  dailyRemaining: number;
  totalRequests: number;
  totalTokensToday: number;
  maxResearchHistory: number;
  detailedResearchAllowed: boolean;
  recentLogs: Array<{
    id: string;
    requestType: string;
    providerId: string;
    modelId: string;
    totalTokens: number;
    executionTimeMs: number;
    status: string;
    createdAt: string;
  }>;
  resetWindowUtc: string;
  disclaimer: string;
}

export interface NewsArticleItemDto {
  id: string;
  headline: string;
  summary: string;
  sourceName: string;
  sourceUrl: string;
  publishedAt: string;
  retrievedAt: string;
  relatedInstruments: string[];
  freshness: 'FRESH' | 'RECENT' | 'STALE';
}

export interface NewsIntelligenceResponseDto {
  providerConfigured: boolean;
  providerId: string;
  providerName: string | null;
  aiSummaryAvailable: boolean;
  aiDigest: {
    summary: string;
    keyThemes: string[];
    evidenceIds: string[];
  } | null;
  articles: NewsArticleItemDto[];
  evidenceSources: EvidenceReferenceDto[];
  message: string;
  generatedAt: string;
  disclaimer: string;
}

// Phase 9 — Advanced Risk Analysis & Investment Intelligence DTOs
export type RiskLookbackPeriodDto = '1M' | '3M' | '6M' | '1Y';
export type RiskAnalysisDepthDto = 'BASIC' | 'DETAILED';
export type RiskReportTypeDto =
  | 'STOCK_RISK'
  | 'PORTFOLIO_RISK'
  | 'CORRELATION_ANALYSIS'
  | 'SCENARIO_STRESS';

export type VolatilityClassificationCodeDto =
  | 'LOW_HISTORICAL_VOLATILITY'
  | 'MODERATE_HISTORICAL_VOLATILITY'
  | 'HIGH_HISTORICAL_VOLATILITY'
  | 'VERY_HIGH_HISTORICAL_VOLATILITY'
  | 'INSUFFICIENT_DATA';

export type ConcentrationRiskTierDto =
  | 'LOW_CONCENTRATION'
  | 'MODERATE_CONCENTRATION'
  | 'HIGH_CONCENTRATION'
  | 'VERY_HIGH_CONCENTRATION'
  | 'UNAVAILABLE';

export interface TransparentRiskClassificationDto {
  code: VolatilityClassificationCodeDto;
  label: string;
  description: string;
  basisMetric: 'ANNUALIZED_HISTORICAL_VOLATILITY_PCT';
  observedValuePct: number | null;
  observationPeriodDays: number;
  sampleReturnCount: number;
  thresholds: {
    lowMaxPct: number;
    moderateMaxPct: number;
    highMaxPct: number;
  };
  methodology: string;
  limitations: string[];
}

export interface DrawdownSeriesPointDto {
  date: string;
  closeValue: number;
  runningPeak: number;
  drawdownPct: number;
}

export interface RollingVolatilityPointDto {
  date: string;
  windowDays: number;
  annualizedVolatilityPct: number;
}

export interface RiskCalculationMetadataDto {
  calculatedAt: string;
  lookbackPeriod: RiskLookbackPeriodDto;
  effectiveLookbackDays: number;
  annualizationFactor: 252;
  dataFeedMode: DataFeedMode;
  providerId: string;
  freshness: FeedFreshness;
  staleDataWarning: boolean;
  stalenessDetails: string | null;
  depth: RiskAnalysisDepthDto;
  tier: SubscriptionTier;
  cached: boolean;
}

export interface AiRiskExplanationBlockDto {
  status: 'GENERATED' | 'UNCONFIGURED' | 'VALIDATION_FAILED' | 'NOT_REQUESTED' | 'QUOTA_EXCEEDED';
  summary: string | null;
  keyRiskDrivers: string[];
  educationalContext: string[];
  limitations: string[];
  evidenceIdsUsed: string[];
  providerId: string;
  modelId: string;
  generatedAt: string | null;
  disclaimer: string;
  message: string | null;
}

export interface RiskEngineStatusDto {
  operational: true;
  deterministicCalculationsReady: true;
  marketDataProvider: {
    providerId: string;
    feedMode: DataFeedMode;
    freshness: FeedFreshness;
  };
  aiExplainer: {
    configured: boolean;
    providerId: string;
    modelId: string;
    message: string;
  };
  thresholds: {
    lowMaxPct: number;
    moderateMaxPct: number;
    highMaxPct: number;
  };
  bounds: {
    correlationMinSamples: number;
    scenarioMinPct: number;
    scenarioMaxPct: number;
  };
  tier: SubscriptionTier;
  entitlements: {
    detailedRiskAnalysis: boolean;
    correlationMatrixAccess: boolean;
    maxComparisonInstruments: number;
    maxScenarioShocks: number;
    maxRiskLookbackDays: number;
    maxRiskHistory: number;
  };
  disclaimer: string;
}

export interface StockRiskAnalysisReportDto {
  reportType: 'STOCK_RISK';
  instrument: {
    instrumentId: string;
    exchange: ExchangeCode;
    symbol: string;
    companyName: string;
    sector: string | null;
    lastPrice: number | null;
    changePercent: number | null;
    quoteTimestamp: string | null;
  };
  classification: TransparentRiskClassificationDto;
  priceRisk: {
    status: 'AVAILABLE' | 'INSUFFICIENT_DATA';
    observationDays: number;
    dailyReturnCount: number;
    dailyVolatilityPct: number | null;
    annualizedVolatilityPct: number | null;
    downsideVolatilityAnnualizedPct: number | null;
    maxDrawdownPct: number | null;
    maxDrawdownPeakDate: string | null;
    maxDrawdownTroughDate: string | null;
    currentDrawdownFromPeakPct: number | null;
    rollingVolatility20dLatestPct: number | null;
    rollingVolatilitySeries: RollingVolatilityPointDto[];
    drawdownSeries: DrawdownSeriesPointDto[];
    returnDistribution: {
      sampleSize: number;
      meanDailyReturnPct: number | null;
      medianDailyReturnPct: number | null;
      minDailyReturnPct: number | null;
      maxDailyReturnPct: number | null;
      skewness: number | null;
      percentile5DailyReturnPct: number | null;
      positiveDays: number;
      negativeDays: number;
      flatDays: number;
    } | null;
    overnightGaps: {
      evaluatedTransitions: number;
      maxAbsOvernightGapPct: number | null;
      maxAbsGapDate: string | null;
      gapsOver2PctCount: number;
      gapsOver5PctCount: number;
      averageAbsGapPct: number | null;
    } | null;
  };
  momentumTrendRisk: {
    rsi14: number | null;
    rsiZone: 'OVERBOUGHT_ZONE' | 'OVERSOLD_ZONE' | 'NEUTRAL_ZONE' | 'UNAVAILABLE';
    sma20: number | null;
    sma50: number | null;
    ema20: number | null;
    distanceFromSma20Pct: number | null;
    distanceFromSma50Pct: number | null;
    macdStatus: 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'UNAVAILABLE';
    bollingerPosition: 'ABOVE_UPPER' | 'UPPER_HALF' | 'LOWER_HALF' | 'BELOW_LOWER' | 'UNAVAILABLE';
    volatilityExpansionRatio: number | null;
    volatilityRegime: 'EXPANDING' | 'CONTRACTING' | 'STABLE' | 'UNAVAILABLE';
    trendInstabilityScore: number | null;
    trendStabilityLabel: 'STABLE_DIRECTION' | 'MODERATE_CHOP' | 'HIGH_CHOP' | 'UNAVAILABLE';
    momentumDeteriorationFlag: boolean | null;
    notes: string[];
  };
  liquidityVolumeRisk: {
    status: 'AVAILABLE' | 'PARTIAL' | 'UNAVAILABLE';
    volumeCoveragePct: number;
    validVolumeDays: number;
    averageDailyVolume: number | null;
    latestVolume: number | null;
    latestVolumeVsAvgRatio: number | null;
    volumeConsistencyCv: number | null;
    volumeConsistencyLabel: 'CONSISTENT_VOLUME' | 'MODERATE_VARIABILITY' | 'IRREGULAR_VOLUME' | 'UNAVAILABLE';
    turnoverApproxInr: number | null;
    bidAskSpreadAvailable: false;
    orderBookDepthAvailable: false;
    limitations: string[];
  };
  dataCoverage: {
    candleCount: number;
    startDate: string | null;
    endDate: string | null;
    missingOrInvalidBarsSkipped: number;
    stalePriceFlag: boolean;
    coverageNotes: string[];
  };
  provenance: MarketDataProvenanceDto | null;
  evidenceReferences: EvidenceReferenceDto[];
  calculationMetadata: RiskCalculationMetadataDto;
  aiExplanation: AiRiskExplanationBlockDto;
  disclaimer: string;
  historyId?: string | null;
}

export interface PortfolioExposureAnalysisDto {
  portfolioId: string;
  portfolioName: string;
  holdingCount: number;
  pricedHoldingCount: number;
  unpricedHoldingCount: number;
  staleHoldingCount: number;
  totalInvestedAmountInr: number;
  totalCurrentEstimatedValueInr: number | null;
  pricedCurrentEstimatedValueInr: number;
  unpricedInvestedExposureInr: number;
  unpricedExposurePctOfInvested: number;
  totalUnrealizedPnlInr: number | null;
  totalUnrealizedPnlPct: number | null;
  valuationBasis: 'CURRENT_MARKET_VALUE' | 'MIXED_WITH_COST_FALLBACK' | 'COST_BASIS_ONLY';
  valuationComplete: boolean;
  dataCoveragePct: number;
  concentration: {
    largestHoldingSymbol: string | null;
    largestHoldingPct: number | null;
    top5HoldingsPct: number | null;
    hhiScore: number | null;
    effectiveNumberOfHoldings: number | null;
    concentrationTier: ConcentrationRiskTierDto;
    concentrationLabel: string;
    concentrationDescription: string;
  };
  holdingAllocations: Array<{
    holdingId: string;
    instrumentId: string;
    exchange: ExchangeCode;
    symbol: string;
    sector: string;
    sectorSource: 'HOLDING_RECORD' | 'INSTRUMENT_MASTER' | 'UNCLASSIFIED';
    quantity: number;
    averagePurchasePriceInr: number;
    investedAmountInr: number;
    currentPriceInr: number | null;
    currentEstimatedValueInr: number | null;
    unrealizedPnlInr: number | null;
    unrealizedPnlPct: number | null;
    allocationBasis: 'CURRENT_MARKET_VALUE' | 'COST_BASIS_FALLBACK';
    allocationPct: number;
    priceFreshness: FeedFreshness | 'MISSING';
    stalePriceFlag: boolean;
    missingPriceFlag: boolean;
  }>;
  sectorAllocations: Array<{
    label: string;
    holdingCount: number;
    investedAmountInr: number;
    currentEstimatedValueInr: number | null;
    allocationPct: number;
    verifiedClassification: boolean;
  }>;
  exchangeAllocations: Array<{
    label: string;
    holdingCount: number;
    investedAmountInr: number;
    currentEstimatedValueInr: number | null;
    allocationPct: number;
    verifiedClassification: boolean;
  }>;
  missingPriceHoldings: Array<{
    holdingId: string;
    exchange: ExchangeCode;
    symbol: string;
    investedAmountInr: number;
    reason: string;
  }>;
  stalePriceHoldings: Array<{
    holdingId: string;
    exchange: ExchangeCode;
    symbol: string;
    quoteTimestamp: string | null;
    freshness: FeedFreshness;
  }>;
  assumptionsAndLimitations: string[];
}

export interface CorrelationMatrixResultDto {
  status: 'AVAILABLE' | 'INSUFFICIENT_DATA' | 'TIER_RESTRICTED';
  minRequiredSamples: number;
  alignedTradingDays: number;
  startDate: string | null;
  endDate: string | null;
  instruments: Array<{
    instrumentId: string;
    exchange: ExchangeCode;
    symbol: string;
    sampleCount: number;
  }>;
  matrix: Array<Array<number | null>>;
  highCorrelationPairs: Array<{
    instrumentA: string;
    instrumentB: string;
    correlation: number;
    alignedObservations: number;
    strengthLabel: string;
  }>;
  negativeCorrelationPairs: Array<{
    instrumentA: string;
    instrumentB: string;
    correlation: number;
    alignedObservations: number;
    strengthLabel: string;
  }>;
  correlatedClusters: Array<{
    clusterId: string;
    instruments: string[];
    averagePairwiseCorrelation: number;
    description: string;
  }>;
  averagePairwiseCorrelation: number | null;
  limitations: string[];
}

export interface PortfolioRiskAnalysisReportDto {
  reportType: 'PORTFOLIO_RISK';
  portfolioId: string;
  portfolioName: string;
  exposure: PortfolioExposureAnalysisDto;
  historicalRisk: {
    status: 'AVAILABLE' | 'INSUFFICIENT_DATA';
    alignedTradingDays: number;
    coveredHoldingCount: number;
    totalHoldingCount: number;
    coveredWeightPct: number;
    startDate: string | null;
    endDate: string | null;
    dailyVolatilityPct: number | null;
    annualizedVolatilityPct: number | null;
    downsideVolatilityAnnualizedPct: number | null;
    maxDrawdownPct: number | null;
    maxDrawdownPeakDate: string | null;
    maxDrawdownTroughDate: string | null;
    currentDrawdownFromPeakPct: number | null;
    rollingVolatility20dLatestPct: number | null;
    rollingVolatilitySeries: RollingVolatilityPointDto[];
    drawdownSeries: DrawdownSeriesPointDto[];
    worstDailyPeriods: Array<{ date: string; portfolioReturnPct: number }>;
    classification: TransparentRiskClassificationDto;
    assumptions: string[];
    limitations: string[];
  };
  correlation: CorrelationMatrixResultDto;
  evidenceReferences: EvidenceReferenceDto[];
  calculationMetadata: RiskCalculationMetadataDto;
  aiExplanation: AiRiskExplanationBlockDto;
  disclaimer: string;
  historyId?: string | null;
}

export interface StandaloneCorrelationReportDto {
  reportType: 'CORRELATION_ANALYSIS';
  correlation: CorrelationMatrixResultDto;
  evidenceReferences: EvidenceReferenceDto[];
  calculationMetadata: RiskCalculationMetadataDto;
  aiExplanation: AiRiskExplanationBlockDto;
  disclaimer: string;
  historyId?: string | null;
}

export type ScenarioTypeDto =
  | 'BROAD_MARKET_DECLINE'
  | 'SECTOR_DECLINE'
  | 'INDIVIDUAL_HOLDING_SHOCK'
  | 'VOLATILITY_EXPANSION'
  | 'MULTI_HOLDING_SHOCK'
  | 'CONCENTRATION_STRESS';

export interface ScenarioShockInputDto {
  targetType: 'ALL' | 'SECTOR' | 'HOLDING';
  targetKey?: string;
  shockPct: number;
}

export interface ScenarioStressReportDto {
  reportType: 'SCENARIO_STRESS';
  hypotheticalBanner: string;
  portfolioId: string;
  portfolioName: string;
  scenarioType: ScenarioTypeDto;
  scenarioName: string;
  appliedShocks: ScenarioShockInputDto[];
  volatilityExpansionPreview: {
    baseAnnualizedVolatilityPct: number | null;
    multiplier: number;
    hypotheticalExpandedVolatilityPct: number | null;
    note: string;
  } | null;
  summary: {
    valuedHoldingCount: number;
    unpricedExcludedCount: number;
    baseValuedPortfolioInr: number;
    stressedValuedPortfolioInr: number;
    totalImpactInr: number;
    totalImpactPct: number | null;
    largestImpactedHolding: {
      instrumentId: string;
      impactInr: number;
      assumedShockPct: number;
    } | null;
  };
  holdingImpacts: Array<{
    holdingId: string;
    instrumentId: string;
    exchange: ExchangeCode;
    symbol: string;
    sector: string;
    quantity: number;
    basePriceInr: number;
    assumedShockPct: number;
    stressedPriceInr: number;
    baseValueInr: number;
    stressedValueInr: number;
    impactInr: number;
    impactPctOfHolding: number;
    contributionToPortfolioImpactPct: number | null;
  }>;
  unpricedHoldingsExcluded: Array<{
    holdingId: string;
    instrumentId: string;
    investedAmountInr: number;
    reason: string;
  }>;
  assumptions: string[];
  limitations: string[];
  evidenceReferences: EvidenceReferenceDto[];
  calculationMetadata: RiskCalculationMetadataDto;
  aiExplanation: AiRiskExplanationBlockDto;
  disclaimer: string;
  historyId?: string | null;
}

export interface RiskHistoryListItemDto {
  id: string;
  reportType: RiskReportTypeDto;
  title: string;
  subjectKey: string;
  portfolioId: string | null;
  summaryMetrics: Record<string, unknown>;
  calculationMetadata: Record<string, unknown>;
  createdAt: string;
}

export interface RiskHistoryDetailDto extends RiskHistoryListItemDto {
  userId: string;
  fullReport:
    | StockRiskAnalysisReportDto
    | PortfolioRiskAnalysisReportDto
    | StandaloneCorrelationReportDto
    | ScenarioStressReportDto;
}

// Phase 10 — Advanced Portfolio Intelligence & Performance Tracking DTOs
export type PortfolioAnalyticsPeriodDto = '1M' | '3M' | '6M' | '1Y' | 'ALL';
export type PortfolioBenchmarkCodeDto = 'NIFTY50' | 'SENSEX' | 'BANKNIFTY';
export type PortfolioTransactionTypeDto =
  | 'MANUAL_BUY_RECORD'
  | 'MANUAL_SELL_RECORD'
  | 'DIVIDEND_RECORD'
  | 'BONUS_RECORD'
  | 'SPLIT_ADJUSTMENT'
  | 'OTHER_ADJUSTMENT';

export type PortfolioAlertTypeDto =
  | 'HOLDING_PCT_MOVE'
  | 'HOLDING_PRICE_ABOVE'
  | 'HOLDING_PRICE_BELOW'
  | 'PORTFOLIO_VALUE_CHANGE_PCT'
  | 'CONCENTRATION_THRESHOLD'
  | 'DATA_STALE_OR_UNAVAILABLE';

export interface PortfolioTransactionDto {
  id: string;
  portfolioId: string;
  userId: string;
  entryType: PortfolioTransactionTypeDto;
  entryDate: string;
  exchange: ExchangeCode;
  symbol: string;
  quantity: number;
  recordedPriceInr: string;
  chargesInr: string;
  cashAmountInr: string | null;
  splitRatio: number | null;
  notes: string;
  referenceKey: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface PortfolioLedgerSummaryDto {
  costBasisMethod: 'WEIGHTED_AVERAGE';
  transactionCount: number;
  totalRealizedPnlInr: number;
  totalDividendIncomeInr: number;
  totalChargesInr: number;
  totalOtherAdjustmentsInr: number;
  totalBuyCostInr: number;
  totalSellProceedsInr: number;
  corporateActionCount: number;
  historyComplete: boolean;
  warnings: string[];
}

export interface PortfolioTransactionsListResponseDto {
  portfolioId: string;
  transactions: PortfolioTransactionDto[];
  totalCount: number;
  ledgerSummary: PortfolioLedgerSummaryDto;
  quota: {
    limit: number;
    remaining: number;
  };
  trackingPolicy: string;
  disclaimer: string;
}

export interface PortfolioHoldingPerformanceDetailDto {
  holdingId: string;
  instrumentId: string;
  exchange: ExchangeCode;
  symbol: string;
  sector: string;
  tags: string[];
  quantity: number;
  averagePurchasePriceInr: number;
  investedAmountInr: number;
  currentPriceInr: number | null;
  dayChangePct: number | null;
  currentEstimatedValueInr: number | null;
  unrealizedPnlInr: number | null;
  unrealizedPnlPct: number | null;
  realizedPnlInr: number;
  dividendIncomeInr: number;
  chargesInr: number;
  totalGainLossInr: number | null;
  totalReturnPct: number | null;
  allocationPct: number;
  allocationBasis: 'CURRENT_MARKET_VALUE' | 'COST_BASIS_FALLBACK';
  priceFreshness: FeedFreshness | 'MISSING';
  stalePriceFlag: boolean;
  missingPriceFlag: boolean;
  purchaseDate: string;
  notes: string;
  quoteTimestamp: string | null;
}

export interface PortfolioReturnMetricDto {
  valuePct: number | null;
  status: 'CALCULATED' | 'INSUFFICIENT_DATA' | 'UNAVAILABLE';
  method: string;
  reason: string | null;
  annualizedPct?: number | null;
  annualizationNote?: string | null;
}

export interface PortfolioDailyPointDto {
  date: string;
  estimatedValueInr: number;
  dailyReturnPct: number;
  cumulativeReturnPct: number;
  normalizedIndex: number;
  externalCashFlowInr: number;
}

export interface PortfolioMonthlyPointDto {
  month: string;
  returnPct: number;
  tradingDays: number;
  startValueInr: number;
  endValueInr: number;
}

export interface PortfolioPerformanceReportDto {
  portfolio: {
    id: string;
    userId: string;
    name: string;
    description?: string;
    currency: 'INR';
    trackingMode: 'MANUAL_HOLDINGS_ONLY';
    createdAt: string;
    updatedAt: string;
  };
  period: PortfolioAnalyticsPeriodDto;
  valuedAt: string;
  trackingPolicy: 'MANUAL_TRACKING_ONLY';
  summary: {
    holdingCount: number;
    pricedHoldingCount: number;
    unpricedHoldingCount: number;
    staleHoldingCount: number;
    transactionCount: number;
    investedCapitalInr: number;
    estimatedMarketValueInr: number | null;
    pricedMarketValueInr: number;
    unpricedInvestedExposureInr: number;
    unrealizedPnlInr: number | null;
    unrealizedPnlPct: number | null;
    realizedPnlInr: number;
    dividendIncomeInr: number;
    totalChargesInr: number;
    otherAdjustmentsInr: number;
    totalGainLossInr: number | null;
    simpleReturnPct: number | null;
    valuationComplete: boolean;
    dataCoveragePct: number;
  };
  returnMetrics: {
    simpleReturn: PortfolioReturnMetricDto;
    timeWeightedReturn: PortfolioReturnMetricDto;
    moneyWeightedReturnXirr: PortfolioReturnMetricDto;
  };
  holdings: PortfolioHoldingPerformanceDetailDto[];
  topPerformers: PortfolioHoldingPerformanceDetailDto[];
  worstPerformers: PortfolioHoldingPerformanceDetailDto[];
  ledgerSummary: PortfolioLedgerSummaryDto;
  dailySeries: PortfolioDailyPointDto[];
  monthlyReturns: PortfolioMonthlyPointDto[];
  historicalCoverage: {
    status: 'COMPLETE' | 'PARTIAL' | 'INSUFFICIENT_DATA' | 'UNAVAILABLE';
    alignedTradingDays: number;
    startDate: string | null;
    endDate: string | null;
    missingSymbols: string[];
    limitations: string[];
  };
  allocation: PortfolioExposureAnalysisDto;
  freshness: {
    overallStatus: 'FRESH' | 'DELAYED' | 'STALE' | 'PARTIAL' | 'UNAVAILABLE';
    providerNames: string[];
    latestMarketTimestamp: string | null;
    staleSymbols: string[];
    missingSymbols: string[];
  };
  assumptionsAndLimitations: string[];
  disclaimer: string;
}

export interface PortfolioBenchmarkComparisonDto {
  portfolioId: string;
  portfolioName: string;
  period: PortfolioAnalyticsPeriodDto;
  benchmarkCode: PortfolioBenchmarkCodeDto;
  benchmarkLabel: string;
  benchmarkExchange: ExchangeCode;
  benchmarkSymbol: string;
  status:
    | 'CALCULATED'
    | 'BENCHMARK_UNAVAILABLE'
    | 'PORTFOLIO_HISTORY_UNAVAILABLE'
    | 'INSUFFICIENT_OVERLAP';
  reason: string | null;
  alignedTradingDays: number;
  startDate: string | null;
  endDate: string | null;
  portfolioReturnPct: number | null;
  benchmarkReturnPct: number | null;
  relativeDifferencePctPoints: number | null;
  series: Array<{
    date: string;
    portfolioNormalized: number;
    benchmarkNormalized: number;
    portfolioCumulativePct: number;
    benchmarkCumulativePct: number;
    spreadPctPoints: number;
  }>;
  benchmarkProvenance: MarketDataProvenanceDto | null;
  assumptionsAndLimitations: string[];
  disclaimer: string;
  computedAt: string;
}

export interface PortfolioAlertRuleDto {
  id: string;
  portfolioId: string;
  userId: string;
  alertType: PortfolioAlertTypeDto;
  exchange: ExchangeCode | null;
  symbol: string | null;
  thresholdValue: number;
  cooldownMinutes: number;
  isActive: boolean;
  notes: string;
  lastTriggeredAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PortfolioAlertEventDto {
  id: string;
  ruleId: string;
  portfolioId: string;
  userId: string;
  alertType: PortfolioAlertTypeDto;
  dedupeKey: string;
  severity: 'INFO' | 'WARNING';
  title: string;
  message: string;
  observedValue: number | null;
  thresholdValue: number;
  dataFreshness: string;
  acknowledgedAt: string | null;
  triggeredAt: string;
}

export interface PortfolioAlertsResponseDto {
  portfolioId: string;
  rules: PortfolioAlertRuleDto[];
  events: PortfolioAlertEventDto[];
  quota: {
    limit: number;
    remaining: number;
  };
  evaluationArchitecture: string;
  disclaimer: string;
}

export interface PortfolioAlertEvaluationResponseDto {
  portfolioId: string;
  evaluatedAt: string;
  rulesEvaluated: number;
  newEventsCreated: number;
  suppressedByCooldownOrDedupe: number;
  skippedInsufficientData: number;
  rules: PortfolioAlertRuleDto[];
  recentEvents: PortfolioAlertEventDto[];
  newlyTriggeredEvents: PortfolioAlertEventDto[];
  disclaimer: string;
}

export interface PortfolioAiExplanationResponseDto {
  status: 'AVAILABLE' | 'UNCONFIGURED' | 'PROVIDER_UNAVAILABLE' | 'INSUFFICIENT_DATA';
  providerId: string;
  modelId: string;
  portfolioId: string;
  generatedAt: string;
  disclaimer: string;
  summary: string | null;
  performanceDrivers: string[];
  concentrationAndExposureNotes: string[];
  dataLimitationsAndCaveats: string[];
  educationalTakeaways: string[];
  citedMetrics: Array<{ label: string; value: string }>;
  reason: string | null;
  evidenceSummary: {
    holdingCount: number;
    pricedHoldingCount: number;
    valuationComplete: boolean;
    dataCoveragePct: number;
    hasTransactions: boolean;
  };
}

// Phase 11 — Daily Market Reports, IST Scheduling & WhatsApp Intelligence DTOs
export type MarketReportTypeDto = 'PRE_MARKET' | 'POST_MARKET' | 'WEEKLY_SUMMARY';
export type MarketReportStatusDto = 'AVAILABLE' | 'UNAVAILABLE' | 'STALE';
export type ReportGenerationModeDto = 'AI_ENHANCED' | 'DETERMINISTIC_FALLBACK' | 'UNAVAILABLE';

export interface BenchmarkSnapshotDto {
  indexId: string;
  name: string;
  exchange: ExchangeCode;
  lastPrice: number | null;
  previousClose: number | null;
  change: number | null;
  changePercent: number | null;
  dataTimestamp: string | null;
  freshness: string;
}

export interface SectorPerformanceItemDto {
  sector: string;
  averageChangePercent: number;
  stockCount: number;
  advancingCount: number;
  decliningCount: number;
}

export interface DailyMarketReportDto {
  id: string;
  reportType: MarketReportTypeDto;
  reportDateIst: string;
  scheduleKey: string;
  status: MarketReportStatusDto;
  generationMode: ReportGenerationModeDto;
  generatedAt: string;
  expiresAt: string;
  isStale: boolean;
  staleReason: string | null;
  tierView: SubscriptionTier;
  cached: boolean;
  headline: string;
  summaryText: string;
  marketOverview: {
    available: boolean;
    nifty50: BenchmarkSnapshotDto | null;
    sensex: BenchmarkSnapshotDto | null;
    bankNifty: BenchmarkSnapshotDto | null;
    allIndices: BenchmarkSnapshotDto[];
    marketSession: string;
    sessionLabel: string;
    exchangeCalendarNotice: string;
    dataSource: string;
    feedMode: string;
    dataFreshness: string;
    lastUpdatedAt: string | null;
  };
  marketBreadth: {
    available: boolean;
    advancing: number | null;
    declining: number | null;
    unchanged: number | null;
    advanceDeclineRatio: number | null;
    totalEvaluated: number;
    exchangeCoverage: string;
    unavailableReason: string | null;
  };
  sectorIntelligence: {
    available: boolean;
    strongestSectors: SectorPerformanceItemDto[];
    weakestSectors: SectorPerformanceItemDto[];
    benchmarkComparisonNote: string;
    unavailableReason: string | null;
  };
  technicalIntelligence: {
    available: boolean;
    trendObservations: string[];
    movingAverageContext: string[];
    rsiContext: string[];
    volumeObservations: string[];
    volatilityObservations: string[];
    drawdownContext: string[];
    keyLevels: Array<{
      instrumentId: string;
      lastPrice: number | null;
      sma20: number | null;
      sma50: number | null;
      rsi14: number | null;
      annualizedVolatilityPct: number | null;
    }>;
    unavailableReason: string | null;
  };
  importantObservations: {
    available: boolean;
    screenerHighlights: Array<{
      instrumentId: string;
      symbol: string;
      exchange: ExchangeCode;
      changePercent: number | null;
      note: string;
    }>;
    intelligenceFeedItems: Array<{
      category: string;
      instrumentId: string;
      headline: string;
      deterministicFact: string;
    }>;
    riskObservations: string[];
    newsHighlights: {
      configured: boolean;
      message: string;
      items: Array<{
        title: string;
        source: string;
        publishedAt: string;
        url: string;
      }>;
    };
  };
  riskAndLimitations: {
    dataSource: string;
    providerId: string;
    feedMode: string;
    dataFreshness: string;
    dataTimestamp: string | null;
    missingInformation: string[];
    providerLimitations: string[];
    calculationMethodology: string[];
    mandatoryDisclosure: string;
  };
  aiEnhancement: {
    requested: boolean;
    applied: boolean;
    mode: ReportGenerationModeDto;
    providerId: string;
    modelId: string;
    headline: string | null;
    executiveSummary: string | null;
    marketOverviewNarrative: string | null;
    technicalNarrative: string | null;
    riskNarrative: string | null;
    keyTakeaways: string[];
    evidenceIdsUsed: string[];
    fallbackReason: string | null;
  };
  evidenceSources: EvidenceReferenceDto[];
  restrictedSectionsForFreeTier: string[];
}

export interface MarketReportSummaryItemDto {
  id: string;
  reportType: MarketReportTypeDto;
  reportDateIst: string;
  status: MarketReportStatusDto;
  generationMode: ReportGenerationModeDto;
  headline: string;
  summaryText: string;
  dataFreshness: string;
  feedMode: string;
  generatedAt: string;
  expiresAt: string;
  isStale: boolean;
}

export interface ReportScheduleOverviewDto {
  timezone: 'Asia/Kolkata';
  currentIstDate: string;
  currentIstTime: string;
  isTradingDay: boolean;
  holidayName: string | null;
  sessionStatus: string;
  slots: Array<{
    reportType: MarketReportTypeDto;
    label: string;
    istTime: string;
    frequency: string;
    lastJobStatus: string;
    lastRunIstDate: string | null;
    lastReportId: string | null;
    nextScheduledIst: string;
  }>;
  recentJobs: Array<{
    id: string;
    jobKey: string;
    reportType: MarketReportTypeDto;
    scheduledForIst: string;
    istDate: string;
    status: string;
    attemptCount: number;
    maxAttempts: number;
    reportId: string | null;
    lastErrorCode: string | null;
    lastErrorMessage: string | null;
    completedAt: string | null;
  }>;
}

export type NotificationChannelDto = 'IN_APP' | 'WHATSAPP';
export type NotificationCategoryDto =
  | 'DAILY_MARKET_REPORT'
  | 'WATCHLIST_ALERT'
  | 'PORTFOLIO_ALERT'
  | 'RISK_NOTIFICATION'
  | 'SYSTEM_NOTIFICATION';

export type DeliveryStatusDto =
  | 'PENDING'
  | 'QUEUED'
  | 'SENT'
  | 'DELIVERED'
  | 'READ'
  | 'FAILED'
  | 'DEAD_LETTER'
  | 'CANCELLED';

export type TemplateApprovalStatusDto =
  | 'CONFIGURED'
  | 'SUBMITTED'
  | 'APPROVED'
  | 'REJECTED'
  | 'DISABLED';

export interface NotificationDeliveryDto {
  id: string;
  channel: NotificationChannelDto;
  category: NotificationCategoryDto;
  title: string;
  message: string;
  templateId: string | null;
  destinationMasked: string | null;
  deliveryStatus: DeliveryStatusDto;
  attemptCount: number;
  maxAttempts: number;
  nextRetryAt: string | null;
  expiresAt: string | null;
  readAt: string | null;
  sentAt: string | null;
  deliveredAt: string | null;
  failedAt: string | null;
  lastErrorCategory: string | null;
  lastErrorMessage: string | null;
  createdAt: string;
}

export interface NotificationPreferencesDto {
  userId: string;
  inAppEnabled: boolean;
  whatsappEnabled: boolean;
  whatsappEligible: boolean;
  whatsappBlockedReason: string | null;
  dailyMarketReports: boolean;
  preMarketReports: boolean;
  postMarketReports: boolean;
  weeklyReports: boolean;
  watchlistAlerts: boolean;
  portfolioAlerts: boolean;
  riskNotifications: boolean;
  systemNotifications: boolean;
  quietHoursIst: string | null;
  updatedAt: string;
}

export interface WhatsAppConsentDto {
  configured: boolean;
  phoneMasked: string | null;
  phoneVerified: boolean;
  phoneVerifiedAt: string | null;
  verificationPending: boolean;
  verificationExpiresAt: string | null;
  verificationAttemptsRemaining: number;
  consentStatus: 'PENDING_VERIFICATION' | 'OPTED_IN' | 'OPTED_OUT' | 'REVOKED' | 'NOT_ENROLLED';
  consentGiven: boolean;
  consentTimestamp: string | null;
  consentSource: string | null;
  consentVersion: string | null;
  selectedCategories: NotificationCategoryDto[];
  optOutStatus: boolean;
  revokedAt: string | null;
  auditHistory: Array<{
    action: string;
    timestamp: string;
    source: string;
    consentVersion: string;
    categories: NotificationCategoryDto[];
    note: string;
  }>;
}

export interface WhatsAppTemplateDto {
  id: string;
  templateId: string;
  templateName: string;
  language: string;
  category: string;
  approvalStatus: TemplateApprovalStatusDto;
  approvedForDispatch: boolean;
  templateVersion: string;
  variableSchema: Record<string, unknown>;
  bodyPreview: string;
  providerTemplateRef: string | null;
  updatedAt: string;
}

export interface WhatsAppStatusSummaryDto {
  providerId: string;
  providerName: string;
  providerConfigured: boolean;
  providerOperational: boolean;
  statusCode: 'READY' | 'WHATSAPP_NOT_CONFIGURED';
  statusMessage: string;
  boundaryNotice: string;
  consent: WhatsAppConsentDto;
  templateSummary: {
    total: number;
    approved: number;
    configuredNotSubmitted: number;
    submitted: number;
    rejectedOrDisabled: number;
  };
}

// Phase 12 — Subscription Payments, Redis Diagnostics, Compliance Gate, DPDP & Admin Monitoring DTOs
export type ComponentHealthStateDto = 'Operational' | 'Degraded' | 'Unconfigured' | 'Unavailable';

export interface SubscriptionCheckoutSessionDto {
  paymentRecordId: string;
  providerId: string;
  gatewayOrderId: string;
  amountInr: number;
  amountPaise: number;
  currency: 'INR';
  billingCycle: 'MONTHLY' | 'ANNUAL';
  purpose: 'PLATFORM_SUBSCRIPTION_FEE';
  checkoutMode: 'RAZORPAY_ORDER' | 'CASHFREE_SESSION' | 'REDIRECT_CHECKOUT';
  publicKey: string | null;
  checkoutUrl: string | null;
  paymentSessionId: string | null;
  idempotencyKey: string;
  metadata: Record<string, unknown>;
}

export interface SubscriptionPaymentRecordDto {
  id: string;
  userId: string;
  tier: SubscriptionTier;
  billingCycle: 'NONE' | 'MONTHLY' | 'ANNUAL';
  amountInr: string;
  amountPaise: number;
  currency: 'INR';
  purpose: 'PLATFORM_SUBSCRIPTION_FEE';
  status: 'CREATED' | 'AUTHORIZED' | 'CAPTURED' | 'FAILED' | 'REFUNDED';
  gatewayProvider: string;
  gatewayOrderId: string | null;
  gatewayPaymentId: string | null;
  failureReason: string | null;
  paidAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SubscriptionInvoiceRecordDto {
  id: string;
  userId: string;
  paymentId: string;
  invoiceNumber: string;
  billingCycle: 'NONE' | 'MONTHLY' | 'ANNUAL';
  amountInr: string;
  amountPaise: number;
  currency: 'INR';
  status: 'ISSUED' | 'PAID' | 'REFUNDED' | 'VOID';
  periodStart: string;
  periodEnd: string;
  issuedAt: string;
}

export interface PaymentRefundRecordDto {
  id: string;
  paymentId: string;
  userId: string;
  gatewayProvider: string;
  gatewayRefundId: string | null;
  amountInr: string;
  amountPaise: number;
  currency: 'INR';
  status: 'INITIATED' | 'PROCESSED' | 'FAILED';
  reason: string;
  initiatedByUserId: string;
  processedAt: string | null;
  createdAt: string;
}

export interface PaymentWebhookEventRecordDto {
  id: string;
  gatewayProvider: string;
  eventId: string;
  eventType: string;
  gatewayOrderId: string | null;
  gatewayPaymentId: string | null;
  signatureVerified: boolean;
  processingStatus: 'RECEIVED' | 'PROCESSED' | 'DUPLICATE_IGNORED' | 'FAILED';
  errorMessage: string | null;
  receivedAt: string;
  processedAt: string | null;
}

export type PrivacyConsentTypeDto =
  | 'TERMS_OF_SERVICE'
  | 'PRIVACY_POLICY'
  | 'SUBSCRIPTION_BILLING_TERMS'
  | 'MARKET_INTELLIGENCE_DISCLAIMER'
  | 'WHATSAPP_ALERTS';

export interface PrivacyConsentCatalogItemDto {
  consentType: PrivacyConsentTypeDto;
  title: string;
  description: string;
  requiredForPaidCheckout: boolean;
  policyVersion: string;
  granted: boolean;
  grantedAt: string | null;
  withdrawnAt: string | null;
}

export interface ComplianceReadinessReportDto {
  checkedAt: string;
  gateEnabled: boolean;
  status: ComponentHealthStateDto;
  launchReady: boolean;
  checks: {
    legalReviewCompleted: boolean;
    marketDataLicenseVerified: boolean;
    applicableRegistrationVerified: boolean;
    paymentGatewayConfigured: boolean;
    pricingConfigured: boolean;
    grievanceOfficerConfigured: boolean;
  };
  blockedFeatures: string[];
  missingVerifications: string[];
  dataRetentionDays: number;
  grievanceOfficer: {
    configured: boolean;
    name: string | null;
    email: string | null;
    phone: string | null;
    address: string | null;
  };
  regulatoryBoundaries: {
    nonCustodialModel: string;
    sebiStatusNote: string;
    marketDataLicensingNote: string;
    rbiPaymentsNote: string;
    dpdpPrivacyNote: string;
  };
}

export interface AdminMonitoringOverviewDto {
  redis: {
    health: {
      status: ComponentHealthStateDto;
      backend: 'redis' | 'in-memory-ttl';
      configured: boolean;
      connected: boolean;
      latencyMs: number | null;
      message: string;
    } | null;
    diagnostics: {
      backend: 'redis' | 'in-memory-ttl';
      status: ComponentHealthStateDto;
      distributed: boolean;
      redisConfigured: boolean;
      redisConnected: boolean;
      keyPrefix: string;
      defaultTtlSeconds: number;
      entriesCount: number;
      hits: number;
      misses: number;
      fallbackCount: number;
      invalidations: number;
      inFlightCoalesced: number;
      lastError: string | null;
      limitationNote: string;
    } | null;
  };
  rateLimiting: {
    totalAllowed: number;
    totalBlocked: number;
    blockedByPolicy: Record<string, number>;
    recentBlockedEvents: Array<{
      timestamp: string;
      policy: string;
      keyScope: string;
      clientKey: string;
      path: string;
      method: string;
      limit: number;
      distributed: boolean;
    }>;
  } | null;
  paymentProviders: Array<{
    providerId: string;
    configured: boolean;
    operational: boolean;
    status: ComponentHealthStateDto;
    checkedAt: string;
    message: string;
  }>;
  subscriptionSummary: {
    totalRecords: number;
    paidActive: number;
    paidCancelled: number;
    free: number;
    expired: number;
  };
  paymentSummary: {
    totalPayments: number;
    capturedCount: number;
    failedCount: number;
    refundedCount: number;
    capturedVolumeInr: number;
    webhookFailedCount: number;
    refundCount: number;
  };
  compliance: ComplianceReadinessReportDto | null;
}

export interface AuditLogRecordDto {
  id: string;
  actorUserId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  ipAddress: string | null;
  details: Record<string, unknown>;
  createdAt: string;
}



export interface AngelOneInstrumentDto {
  token: string;
  symbol: string;
  name?: string;
  expiry?: string;
  strike?: string;
  lotsize?: string;
  instrumenttype?: string;
  exch_seg: string;
  tick_size?: string;
}

