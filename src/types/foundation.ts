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

export interface MarketProviderCapability {
  providerId: string;
  displayName: string;
  supportedExchanges: ('NSE' | 'BSE')[];
  supportedModes: ('LIVE' | 'DELAYED' | 'HISTORICAL' | 'MOCK')[];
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
  };
}

export interface SubscriptionCatalogResponse {
  currency: 'INR';
  paymentGatewayConfigured: boolean;
  paymentGatewayProvider: string;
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
  volume: number;
}

export interface HistoricalCandleSeriesDto {
  instrumentId?: string;
  exchange: ExchangeCode;
  symbol: string;
  interval: '1m' | '5m' | '15m' | '1h' | '1D' | '1W' | '1M';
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
  createdAt: string;
  quote?: NormalizedMarketQuoteDto | null;
}

export interface WatchlistWithItemsDto {
  id: string;
  userId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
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
  feedStatus?: FeedStatusBannerDto;
  quota: {
    tier: SubscriptionTier;
    maxWatchlists: number;
    remainingWatchlists: number;
    maxSymbolsPerWatchlist: number;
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
