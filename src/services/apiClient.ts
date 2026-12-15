/**
 * @fileoverview Typed HTTP client for TradeSmart AI /api/v1 endpoints.
 * Uses in-memory Bearer access tokens + HttpOnly refresh cookies (`credentials: 'include'`)
 * and custom anti-CSRF headers (`X-Requested-With`) without ever storing tokens in localStorage.
 */

import { APP_CONFIG } from '../config/appConfig';
import type {
  AngelOneInstrumentDto,
  AiResearchHistoryItemDto,
  AiResearchHistoryListDto,
  AiServiceStatusDto,
  AiUsageSummaryDto,
  ApiEnvelope,
  ArchitectureOverview,
  AuthBundleResponse,
  AuthMeResponse,
  ChartIntervalDto,
  ComparisonPeriodDto,
  DailyMarketSummaryDto,
  ExchangeCode,
  HealthStatusResponse,
  HistoricalCandleSeriesDto,
  IndianMarketCalendarEvaluationDto,
  InstrumentDirectoryRecordDto,
  InstrumentSearchResponseDto,
  MarketIntelligenceFeedResponseDto,
  MarketOverviewResponseDto,
  MarketTrendAnalysisDto,
  NewsIntelligenceResponseDto,
  NormalizedIndexQuoteDto,
  NormalizedMarketQuoteDto,
  PortfolioAiExplanationResponseDto,
  PortfolioAlertEvaluationResponseDto,
  PortfolioAlertRuleDto,
  PortfolioAlertsResponseDto,
  PortfolioAlertTypeDto,
  PortfolioAnalyticsPeriodDto,
  PortfolioBenchmarkCodeDto,
  PortfolioBenchmarkComparisonDto,
  PortfolioDetailResponse,
  PortfolioPerformanceReportDto,
  PortfolioRiskAnalysisReportDto,
  PortfolioSummaryDto,
  PortfolioTransactionDto,
  PortfolioTransactionsListResponseDto,
  PortfolioTransactionTypeDto,
  PortfoliosListResponse,
  ProviderStatusReportDto,
  RiskAnalysisDepthDto,
  RiskEngineStatusDto,
  RiskHistoryDetailDto,
  RiskHistoryListItemDto,
  RiskLookbackPeriodDto,
  SafeUserProfileDto,
  SavedScreenerDto,
  SavedScreenersListResponseDto,
  ScenarioShockInputDto,
  ScenarioStressReportDto,
  ScenarioTypeDto,
  ScreenerExchangeScopeDto,
  ScreenerFilterCatalogResponseDto,
  ScreenerFilterRuleDto,
  ScreenerLogicDto,
  ScreenerRunResponseDto,
  ScreenerSortFieldDto,
  ScreenerTemplatesResponseDto,
  SessionSummaryDto,
  StandaloneCorrelationReportDto,
  StockComparisonResponseDto,
  StockResearchDepthDto,
  StockResearchReportDto,
  StockRiskAnalysisReportDto,
  SubscriptionCatalogResponse,
  SubscriptionMeResponse,
  TrackedHoldingDto,
  WatchlistItemDto,
  WatchlistSortFieldDto,
  WatchlistsListResponse,
  WatchlistWithItemsDto,
} from '../types/foundation';

export class ApiHttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiHttpError';
  }
}

async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: unknown;
    accessToken?: string | null;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-Requested-With': 'TradeSmartWeb',
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.accessToken) {
    headers.Authorization = `Bearer ${options.accessToken}`;
  }

  const response = await fetch(`${APP_CONFIG.apiBaseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers,
    credentials: 'include',
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
  });

  const payload = (await response.json()) as ApiEnvelope<T>;
  if (!response.ok || !payload.success || payload.data === null) {
    throw new ApiHttpError(
      response.status,
      payload.error?.code ?? 'API_ERROR',
      payload.error?.message || `Request failed with status ${response.status}`,
    );
  }
  return payload.data;
}

export function fetchArchitectureOverview(signal?: AbortSignal): Promise<ArchitectureOverview> {
  return apiRequest<ArchitectureOverview>('/architecture', { signal });
}

export function fetchSubscriptionPlans(signal?: AbortSignal): Promise<SubscriptionCatalogResponse> {
  return apiRequest<SubscriptionCatalogResponse>('/subscription/plans', { signal });
}

export function fetchHealthStatus(signal?: AbortSignal): Promise<HealthStatusResponse> {
  return apiRequest<HealthStatusResponse>('/health', { signal });
}

// Phase 5 Market Data APIs
export function fetchMarketOverview(
  refresh = false,
  signal?: AbortSignal,
): Promise<MarketOverviewResponseDto> {
  return apiRequest<MarketOverviewResponseDto>(
    `/market/overview${refresh ? '?refresh=true' : ''}`,
    { signal },
  );
}

export function fetchMarketStatus(signal?: AbortSignal): Promise<IndianMarketCalendarEvaluationDto> {
  return apiRequest<IndianMarketCalendarEvaluationDto>('/market/status', { signal });
}

export function fetchMarketIndices(
  refresh = false,
  signal?: AbortSignal,
): Promise<{ indices: NormalizedIndexQuoteDto[]; count: number }> {
  return apiRequest(`/market/indices${refresh ? '?refresh=true' : ''}`, { signal });
}

export function fetchMarketQuote(
  exchange: ExchangeCode,
  symbol: string,
  refresh = false,
  signal?: AbortSignal,
): Promise<{ quote: NormalizedMarketQuoteDto }> {
  return apiRequest(
    `/market/quotes/${encodeURIComponent(exchange)}/${encodeURIComponent(symbol.trim().toUpperCase())}${refresh ? '?refresh=true' : ''}`,
    { signal },
  );
}

export function fetchBatchMarketQuotes(
  symbols: Array<{ exchange: ExchangeCode; symbol: string }>,
  signal?: AbortSignal,
): Promise<{
  items: NormalizedMarketQuoteDto[];
  unavailable: Array<{ exchange: ExchangeCode; symbol: string; reason: string }>;
  feedConfigured: boolean;
  message: string | null;
}> {
  const param = symbols
    .map((s) => `${s.exchange}:${s.symbol.trim().toUpperCase()}`)
    .join(',');
  return apiRequest(`/market/quotes?symbols=${encodeURIComponent(param)}`, { signal });
}

export function searchMarketInstruments(
  params: {
    q?: string;
    exchange?: 'ALL' | ExchangeCode;
    page?: number;
    limit?: number;
  },
  signal?: AbortSignal,
): Promise<InstrumentSearchResponseDto> {
  const qs = new URLSearchParams();
  if (params.q !== undefined) qs.set('q', params.q);
  if (params.exchange) qs.set('exchange', params.exchange);
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  return apiRequest<InstrumentSearchResponseDto>(`/instruments/search?${qs.toString()}`, { signal });
}

export function fetchInstrumentDetail(
  exchange: ExchangeCode,
  symbol: string,
  signal?: AbortSignal,
): Promise<{ instrument: InstrumentDirectoryRecordDto }> {
  return apiRequest(
    `/instruments/${encodeURIComponent(exchange)}/${encodeURIComponent(symbol.trim().toUpperCase())}`,
    { signal },
  );
}

export function fetchHistoricalCandles(
  params: {
    exchange: ExchangeCode;
    symbol: string;
    interval?: ChartIntervalDto;
    limit?: number;
    from?: string;
    to?: string;
    refresh?: boolean;
  },
  accessToken?: string | null,
  signal?: AbortSignal,
): Promise<{ series: HistoricalCandleSeriesDto }> {
  const qs = new URLSearchParams();
  if (params.interval) qs.set('interval', params.interval);
  if (params.limit) qs.set('limit', String(params.limit));
  if (params.from) qs.set('from', params.from);
  if (params.to) qs.set('to', params.to);
  if (params.refresh) qs.set('refresh', 'true');
  return apiRequest(
    `/market/history/${encodeURIComponent(params.exchange)}/${encodeURIComponent(params.symbol.trim().toUpperCase())}?${qs.toString()}`,
    { accessToken, signal },
  );
}

export function fetchProviderStatusReport(signal?: AbortSignal): Promise<ProviderStatusReportDto> {
  return apiRequest<ProviderStatusReportDto>('/market/providers/status', { signal });
}

export function registerAccount(input: {
  fullName: string;
  email: string;
  password: string;
  acceptedTerms: boolean;
}): Promise<AuthBundleResponse> {
  return apiRequest<AuthBundleResponse>('/auth/register', { method: 'POST', body: input });
}

export function loginAccount(input: { email: string; password: string }): Promise<AuthBundleResponse> {
  return apiRequest<AuthBundleResponse>('/auth/login', { method: 'POST', body: input });
}

export function refreshAuthSession(): Promise<AuthBundleResponse> {
  return apiRequest<AuthBundleResponse>('/auth/refresh', { method: 'POST' });
}

export function logoutAccount(): Promise<{ loggedOut: boolean }> {
  return apiRequest<{ loggedOut: boolean }>('/auth/logout', { method: 'POST' });
}

export function logoutAllSessions(accessToken: string): Promise<{ loggedOutAll: boolean; revokedSessions: number }> {
  return apiRequest<{ loggedOutAll: boolean; revokedSessions: number }>('/auth/logout-all', {
    method: 'POST',
    accessToken,
  });
}

export function fetchAuthMe(accessToken: string): Promise<AuthMeResponse> {
  return apiRequest<AuthMeResponse>('/auth/me', { accessToken });
}

export function requestPasswordReset(email: string): Promise<{ accepted: boolean; emailConfigured: boolean; message: string }> {
  return apiRequest('/auth/forgot-password', { method: 'POST', body: { email } });
}

export function resetPasswordWithToken(token: string, newPassword: string): Promise<{ passwordReset: boolean; message: string }> {
  return apiRequest('/auth/reset-password', { method: 'POST', body: { token, newPassword } });
}

export function verifyEmailWithToken(token: string): Promise<{ emailVerified: boolean }> {
  return apiRequest('/auth/verify-email', { method: 'POST', body: { token } });
}

export function updateUserProfile(accessToken: string, fullName: string): Promise<{ user: SafeUserProfileDto }> {
  return apiRequest('/users/me', { method: 'PATCH', body: { fullName }, accessToken });
}

export function fetchUserSessions(accessToken: string): Promise<{ sessions: SessionSummaryDto[] }> {
  return apiRequest('/users/me/sessions', { accessToken });
}

export function revokeUserSession(accessToken: string, sessionId: string): Promise<{ revoked: boolean; sessionId: string }> {
  return apiRequest(`/users/me/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
    accessToken,
  });
}

export function fetchMySubscription(accessToken: string): Promise<SubscriptionMeResponse> {
  return apiRequest('/subscription/me', { accessToken });
}

export function fetchWatchlists(
  accessToken: string,
  params?: { sortBy?: WatchlistSortFieldDto; sortDir?: 'asc' | 'desc'; q?: string },
): Promise<WatchlistsListResponse> {
  const qs = new URLSearchParams();
  if (params?.sortBy) qs.set('sortBy', params.sortBy);
  if (params?.sortDir) qs.set('sortDir', params.sortDir);
  if (params?.q) qs.set('q', params.q);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest(`/watchlists${suffix}`, { accessToken });
}

export function createWatchlist(accessToken: string, name: string): Promise<{ watchlist: WatchlistWithItemsDto }> {
  return apiRequest('/watchlists', { method: 'POST', body: { name }, accessToken });
}

export function renameWatchlist(
  accessToken: string,
  watchlistId: string,
  name: string,
): Promise<{ watchlist: WatchlistWithItemsDto }> {
  return apiRequest(`/watchlists/${encodeURIComponent(watchlistId)}`, {
    method: 'PATCH',
    body: { name },
    accessToken,
  });
}

export function deleteWatchlist(accessToken: string, watchlistId: string): Promise<{ deleted: boolean }> {
  return apiRequest(`/watchlists/${encodeURIComponent(watchlistId)}`, {
    method: 'DELETE',
    accessToken,
  });
}

export function addWatchlistSymbol(
  accessToken: string,
  watchlistId: string,
  input: { exchange: ExchangeCode; symbol: string; notes?: string },
): Promise<{
  item: WatchlistItemDto;
  validation: {
    symbolValidationMode: string;
    exchangeListingVerified: boolean;
    notice: string;
  };
}> {
  return apiRequest(`/watchlists/${encodeURIComponent(watchlistId)}/items`, {
    method: 'POST',
    body: input,
    accessToken,
  });
}

export function updateWatchlistItemNotesApi(
  accessToken: string,
  watchlistId: string,
  itemId: string,
  notes: string,
): Promise<{ item: WatchlistItemDto }> {
  return apiRequest(
    `/watchlists/${encodeURIComponent(watchlistId)}/items/${encodeURIComponent(itemId)}`,
    { method: 'PATCH', body: { notes }, accessToken },
  );
}

export function removeWatchlistSymbol(
  accessToken: string,
  watchlistId: string,
  itemId: string,
): Promise<{ deleted: boolean }> {
  return apiRequest(
    `/watchlists/${encodeURIComponent(watchlistId)}/items/${encodeURIComponent(itemId)}`,
    { method: 'DELETE', accessToken },
  );
}

export function compareWatchlistApi(
  accessToken: string,
  watchlistId: string,
  input: { period?: ComparisonPeriodDto; itemIds?: string[] } = {},
): Promise<{
  watchlistId: string;
  watchlistName: string;
  comparison: StockComparisonResponseDto;
}> {
  return apiRequest(`/watchlists/${encodeURIComponent(watchlistId)}/compare`, {
    method: 'POST',
    body: input,
    accessToken,
  });
}

export function fetchPortfolios(accessToken: string): Promise<PortfoliosListResponse> {
  return apiRequest('/portfolios', { accessToken });
}

export function createPortfolio(
  accessToken: string,
  name: string,
  description = '',
): Promise<{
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
}> {
  return apiRequest('/portfolios', { method: 'POST', body: { name, description }, accessToken });
}

export function fetchPortfolioDetail(
  accessToken: string,
  portfolioId: string,
): Promise<PortfolioDetailResponse> {
  return apiRequest(`/portfolios/${encodeURIComponent(portfolioId)}`, { accessToken });
}

export function renamePortfolio(
  accessToken: string,
  portfolioId: string,
  name: string,
  description?: string,
): Promise<{ portfolio: { id: string; name: string; description?: string } }> {
  return apiRequest(`/portfolios/${encodeURIComponent(portfolioId)}`, {
    method: 'PATCH',
    body: description !== undefined ? { name, description } : { name },
    accessToken,
  });
}

export function deletePortfolio(accessToken: string, portfolioId: string): Promise<{ deleted: boolean }> {
  return apiRequest(`/portfolios/${encodeURIComponent(portfolioId)}`, {
    method: 'DELETE',
    accessToken,
  });
}

export function addPortfolioHolding(
  accessToken: string,
  portfolioId: string,
  input: {
    exchange: ExchangeCode;
    symbol: string;
    quantity: number;
    averagePurchasePriceInr: number;
    purchaseDate: string;
    sector?: string;
    notes?: string;
    tags?: string[];
  },
): Promise<{ holding: TrackedHoldingDto; summary: PortfolioSummaryDto }> {
  return apiRequest(`/portfolios/${encodeURIComponent(portfolioId)}/holdings`, {
    method: 'POST',
    body: input,
    accessToken,
  });
}

export function updatePortfolioHolding(
  accessToken: string,
  portfolioId: string,
  holdingId: string,
  patch: {
    quantity?: number;
    averagePurchasePriceInr?: number;
    purchaseDate?: string;
    sector?: string;
    notes?: string;
    tags?: string[];
  },
): Promise<{ holding: TrackedHoldingDto; summary: PortfolioSummaryDto }> {
  return apiRequest(
    `/portfolios/${encodeURIComponent(portfolioId)}/holdings/${encodeURIComponent(holdingId)}`,
    { method: 'PATCH', body: patch, accessToken },
  );
}

export function deletePortfolioHolding(
  accessToken: string,
  portfolioId: string,
  holdingId: string,
): Promise<{ deleted: boolean; summary: PortfolioSummaryDto }> {
  return apiRequest(
    `/portfolios/${encodeURIComponent(portfolioId)}/holdings/${encodeURIComponent(holdingId)}`,
    { method: 'DELETE', accessToken },
  );
}

// Phase 7 — Stock Screener, Saved Screeners & Stock Comparison APIs
export function fetchScreenerFilters(
  accessToken?: string | null,
  signal?: AbortSignal,
): Promise<ScreenerFilterCatalogResponseDto> {
  return apiRequest('/screener/filters', { accessToken, signal });
}

export function fetchScreenerTemplates(
  accessToken?: string | null,
  signal?: AbortSignal,
): Promise<ScreenerTemplatesResponseDto> {
  return apiRequest('/screener/templates', { accessToken, signal });
}

export function runStockScreener(
  input: {
    exchangeScope?: ScreenerExchangeScopeDto;
    logic?: ScreenerLogicDto;
    filters?: ScreenerFilterRuleDto[];
    templateId?: string | null;
    searchQuery?: string;
    sortBy?: ScreenerSortFieldDto;
    sortDir?: 'asc' | 'desc';
    page?: number;
    limit?: number;
    symbols?: Array<{ exchange: ExchangeCode; symbol: string }>;
  },
  accessToken?: string | null,
  signal?: AbortSignal,
): Promise<ScreenerRunResponseDto> {
  return apiRequest('/screener/run', {
    method: 'POST',
    body: input,
    accessToken,
    signal,
  });
}

export function fetchSavedScreeners(
  accessToken: string,
  signal?: AbortSignal,
): Promise<SavedScreenersListResponseDto> {
  return apiRequest('/screener/saved', { accessToken, signal });
}

export function createSavedScreener(
  accessToken: string,
  input: {
    name: string;
    description?: string;
    exchangeScope: ScreenerExchangeScopeDto;
    logic: ScreenerLogicDto;
    filters: ScreenerFilterRuleDto[];
  },
): Promise<{ savedScreener: SavedScreenerDto }> {
  return apiRequest('/screener/saved', {
    method: 'POST',
    body: input,
    accessToken,
  });
}

export function updateSavedScreener(
  accessToken: string,
  id: string,
  patch: {
    name?: string;
    description?: string;
    exchangeScope?: ScreenerExchangeScopeDto;
    logic?: ScreenerLogicDto;
    filters?: ScreenerFilterRuleDto[];
  },
): Promise<{ savedScreener: SavedScreenerDto }> {
  return apiRequest(`/screener/saved/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: patch,
    accessToken,
  });
}

export function deleteSavedScreener(
  accessToken: string,
  id: string,
): Promise<{ deleted: boolean; id: string }> {
  return apiRequest(`/screener/saved/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    accessToken,
  });
}

export function compareStocksApi(
  input: {
    instruments: Array<{ exchange: ExchangeCode; symbol: string }>;
    period?: ComparisonPeriodDto;
  },
  accessToken?: string | null,
  signal?: AbortSignal,
): Promise<StockComparisonResponseDto> {
  return apiRequest('/stocks/compare', {
    method: 'POST',
    body: input,
    accessToken,
    signal,
  });
}

// Phase 8 — AI Market Intelligence, Stock Research & News Intelligence APIs
export function fetchAiStatus(
  accessToken?: string | null,
  signal?: AbortSignal,
): Promise<AiServiceStatusDto> {
  return apiRequest<AiServiceStatusDto>('/ai/status', { accessToken, signal });
}

export function fetchDailyMarketSummary(
  params?: { refresh?: boolean },
  accessToken?: string | null,
  signal?: AbortSignal,
): Promise<DailyMarketSummaryDto> {
  const qs = params?.refresh ? '?refresh=true' : '';
  return apiRequest<DailyMarketSummaryDto>(`/intelligence/market-summary${qs}`, {
    accessToken,
    signal,
  });
}

export function fetchMarketTrends(
  params?: { exchangeScope?: ScreenerExchangeScopeDto; refresh?: boolean },
  accessToken?: string | null,
  signal?: AbortSignal,
): Promise<MarketTrendAnalysisDto> {
  const qs = new URLSearchParams();
  if (params?.exchangeScope) qs.set('exchangeScope', params.exchangeScope);
  if (params?.refresh) qs.set('refresh', 'true');
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest<MarketTrendAnalysisDto>(`/intelligence/market-trends${suffix}`, {
    accessToken,
    signal,
  });
}

export function fetchIntelligenceFeed(
  params?: { exchangeScope?: ScreenerExchangeScopeDto; limit?: number },
  accessToken?: string | null,
  signal?: AbortSignal,
): Promise<MarketIntelligenceFeedResponseDto> {
  const qs = new URLSearchParams();
  if (params?.exchangeScope) qs.set('exchangeScope', params.exchangeScope);
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest<MarketIntelligenceFeedResponseDto>(`/intelligence/feed${suffix}`, {
    accessToken,
    signal,
  });
}

export function generateStockResearchApi(
  accessToken: string,
  input: {
    exchange: ExchangeCode;
    symbol: string;
    depth?: StockResearchDepthDto;
    focusQuery?: string;
    refresh?: boolean;
  },
  signal?: AbortSignal,
): Promise<{ report: StockResearchReportDto }> {
  return apiRequest<{ report: StockResearchReportDto }>('/ai/stock-research', {
    method: 'POST',
    body: input,
    accessToken,
    signal,
  });
}

export function fetchAiResearchHistory(
  accessToken: string,
  params?: { exchange?: ExchangeCode; symbol?: string; limit?: number },
  signal?: AbortSignal,
): Promise<AiResearchHistoryListDto> {
  const qs = new URLSearchParams();
  if (params?.exchange) qs.set('exchange', params.exchange);
  if (params?.symbol) qs.set('symbol', params.symbol);
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest<AiResearchHistoryListDto>(`/ai/research-history${suffix}`, {
    accessToken,
    signal,
  });
}

export function fetchAiResearchHistoryById(
  accessToken: string,
  id: string,
  signal?: AbortSignal,
): Promise<{ item: AiResearchHistoryItemDto }> {
  return apiRequest<{ item: AiResearchHistoryItemDto }>(
    `/ai/research-history/${encodeURIComponent(id)}`,
    { accessToken, signal },
  );
}

export function deleteAiResearchHistory(
  accessToken: string,
  id: string,
): Promise<{ deleted: boolean; id: string }> {
  return apiRequest<{ deleted: boolean; id: string }>(
    `/ai/research-history/${encodeURIComponent(id)}`,
    { method: 'DELETE', accessToken },
  );
}

export function fetchAiUsage(
  accessToken: string,
  signal?: AbortSignal,
): Promise<AiUsageSummaryDto> {
  return apiRequest<AiUsageSummaryDto>('/ai/usage', { accessToken, signal });
}

export function fetchNewsIntelligence(
  params?: { exchange?: ExchangeCode; symbol?: string; limit?: number },
  accessToken?: string | null,
  signal?: AbortSignal,
): Promise<NewsIntelligenceResponseDto> {
  const qs = new URLSearchParams();
  if (params?.exchange) qs.set('exchange', params.exchange);
  if (params?.symbol) qs.set('symbol', params.symbol);
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest<NewsIntelligenceResponseDto>(`/ai/news-intelligence${suffix}`, {
    accessToken,
    signal,
  });
}

// Phase 9 — Advanced Risk Analysis & Investment Intelligence APIs
export function fetchRiskEngineStatus(
  accessToken?: string | null,
  signal?: AbortSignal,
): Promise<RiskEngineStatusDto> {
  return apiRequest<RiskEngineStatusDto>('/risk/status', { accessToken, signal });
}

export function runStockRiskAnalysisApi(
  input: {
    exchange: ExchangeCode;
    symbol: string;
    lookbackPeriod?: RiskLookbackPeriodDto;
    depth?: RiskAnalysisDepthDto;
    includeAiExplanation?: boolean;
    focusPrompt?: string;
    saveToHistory?: boolean;
    bypassCache?: boolean;
  },
  accessToken?: string | null,
  signal?: AbortSignal,
): Promise<StockRiskAnalysisReportDto> {
  return apiRequest<StockRiskAnalysisReportDto>('/risk/stock-analysis', {
    method: 'POST',
    body: input,
    accessToken,
    signal,
  });
}

export function runPortfolioRiskAnalysisApi(
  accessToken: string,
  input: {
    portfolioId: string;
    lookbackPeriod?: RiskLookbackPeriodDto;
    depth?: RiskAnalysisDepthDto;
    includeAiExplanation?: boolean;
    focusPrompt?: string;
    saveToHistory?: boolean;
  },
  signal?: AbortSignal,
): Promise<PortfolioRiskAnalysisReportDto> {
  return apiRequest<PortfolioRiskAnalysisReportDto>('/risk/portfolio-analysis', {
    method: 'POST',
    body: input,
    accessToken,
    signal,
  });
}

export function runCorrelationAnalysisApi(
  input: {
    instruments: Array<{ exchange: ExchangeCode; symbol: string }>;
    lookbackPeriod?: RiskLookbackPeriodDto;
    includeAiExplanation?: boolean;
    focusPrompt?: string;
    saveToHistory?: boolean;
  },
  accessToken?: string | null,
  signal?: AbortSignal,
): Promise<StandaloneCorrelationReportDto> {
  return apiRequest<StandaloneCorrelationReportDto>('/risk/correlation', {
    method: 'POST',
    body: input,
    accessToken,
    signal,
  });
}

export function runScenarioStressApi(
  accessToken: string,
  input: {
    portfolioId: string;
    scenarioType: ScenarioTypeDto;
    scenarioName?: string;
    shocks: ScenarioShockInputDto[];
    volatilityMultiplier?: number;
    includeAiExplanation?: boolean;
    focusPrompt?: string;
    saveToHistory?: boolean;
  },
  signal?: AbortSignal,
): Promise<ScenarioStressReportDto> {
  return apiRequest<ScenarioStressReportDto>('/risk/scenario', {
    method: 'POST',
    body: input,
    accessToken,
    signal,
  });
}

export function fetchRiskHistoryApi(
  accessToken: string,
  limit = 25,
  signal?: AbortSignal,
): Promise<{ items: RiskHistoryListItemDto[]; total: number }> {
  return apiRequest<{ items: RiskHistoryListItemDto[]; total: number }>(
    `/risk/history?limit=${encodeURIComponent(String(limit))}`,
    { accessToken, signal },
  );
}

export function fetchRiskHistoryDetailApi(
  accessToken: string,
  id: string,
  signal?: AbortSignal,
): Promise<RiskHistoryDetailDto> {
  return apiRequest<RiskHistoryDetailDto>(`/risk/history/${encodeURIComponent(id)}`, {
    accessToken,
    signal,
  });
}

export function deleteRiskHistoryApi(
  accessToken: string,
  id: string,
): Promise<{ deleted: boolean; id: string }> {
  return apiRequest<{ deleted: boolean; id: string }>(`/risk/history/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    accessToken,
  });
}

// Phase 10 — Portfolio Intelligence, Transaction Ledger, Benchmarks, Alerts & AI Explainer APIs
export function fetchPortfolioPerformanceApi(
  accessToken: string,
  portfolioId: string,
  period: PortfolioAnalyticsPeriodDto = '3M',
  signal?: AbortSignal,
): Promise<PortfolioPerformanceReportDto> {
  return apiRequest<PortfolioPerformanceReportDto>(
    `/portfolios/${encodeURIComponent(portfolioId)}/performance?period=${encodeURIComponent(period)}`,
    { accessToken, signal },
  );
}

export function fetchPortfolioBenchmarkApi(
  accessToken: string,
  portfolioId: string,
  benchmark: PortfolioBenchmarkCodeDto = 'NIFTY50',
  period: PortfolioAnalyticsPeriodDto = '3M',
  signal?: AbortSignal,
): Promise<PortfolioBenchmarkComparisonDto> {
  const qs = new URLSearchParams({ benchmark, period });
  return apiRequest<PortfolioBenchmarkComparisonDto>(
    `/portfolios/${encodeURIComponent(portfolioId)}/benchmark?${qs.toString()}`,
    { accessToken, signal },
  );
}

export function fetchPortfolioTransactionsApi(
  accessToken: string,
  portfolioId: string,
  params?: { symbol?: string; entryType?: PortfolioTransactionTypeDto; limit?: number },
  signal?: AbortSignal,
): Promise<PortfolioTransactionsListResponseDto> {
  const qs = new URLSearchParams();
  if (params?.symbol) qs.set('symbol', params.symbol);
  if (params?.entryType) qs.set('entryType', params.entryType);
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest<PortfolioTransactionsListResponseDto>(
    `/portfolios/${encodeURIComponent(portfolioId)}/transactions${suffix}`,
    { accessToken, signal },
  );
}

export function createPortfolioTransactionApi(
  accessToken: string,
  portfolioId: string,
  input: {
    entryType: PortfolioTransactionTypeDto;
    entryDate: string;
    exchange: ExchangeCode;
    symbol: string;
    quantity?: number;
    recordedPriceInr?: number;
    chargesInr?: number;
    cashAmountInr?: number | null;
    splitRatio?: number | null;
    notes?: string;
    referenceKey?: string | null;
  },
): Promise<{ transaction: PortfolioTransactionDto }> {
  return apiRequest(`/portfolios/${encodeURIComponent(portfolioId)}/transactions`, {
    method: 'POST',
    body: input,
    accessToken,
  });
}

export function updatePortfolioTransactionApi(
  accessToken: string,
  portfolioId: string,
  transactionId: string,
  patch: {
    entryDate?: string;
    quantity?: number;
    recordedPriceInr?: number;
    chargesInr?: number;
    cashAmountInr?: number | null;
    splitRatio?: number | null;
    notes?: string;
  },
): Promise<{ transaction: PortfolioTransactionDto }> {
  return apiRequest(
    `/portfolios/${encodeURIComponent(portfolioId)}/transactions/${encodeURIComponent(transactionId)}`,
    { method: 'PATCH', body: patch, accessToken },
  );
}

export function deletePortfolioTransactionApi(
  accessToken: string,
  portfolioId: string,
  transactionId: string,
): Promise<{ deleted: boolean }> {
  return apiRequest(
    `/portfolios/${encodeURIComponent(portfolioId)}/transactions/${encodeURIComponent(transactionId)}`,
    { method: 'DELETE', accessToken },
  );
}

export function fetchPortfolioAlertsApi(
  accessToken: string,
  portfolioId: string,
  signal?: AbortSignal,
): Promise<PortfolioAlertsResponseDto> {
  return apiRequest<PortfolioAlertsResponseDto>(
    `/portfolios/${encodeURIComponent(portfolioId)}/alerts`,
    { accessToken, signal },
  );
}

export function createPortfolioAlertRuleApi(
  accessToken: string,
  portfolioId: string,
  input: {
    alertType: PortfolioAlertTypeDto;
    exchange?: ExchangeCode | null;
    symbol?: string | null;
    thresholdValue: number;
    cooldownMinutes?: number;
    isActive?: boolean;
    notes?: string;
  },
): Promise<{ rule: PortfolioAlertRuleDto }> {
  return apiRequest(`/portfolios/${encodeURIComponent(portfolioId)}/alerts`, {
    method: 'POST',
    body: input,
    accessToken,
  });
}

export function updatePortfolioAlertRuleApi(
  accessToken: string,
  portfolioId: string,
  ruleId: string,
  patch: {
    thresholdValue?: number;
    cooldownMinutes?: number;
    isActive?: boolean;
    notes?: string;
  },
): Promise<{ rule: PortfolioAlertRuleDto }> {
  return apiRequest(
    `/portfolios/${encodeURIComponent(portfolioId)}/alerts/${encodeURIComponent(ruleId)}`,
    { method: 'PATCH', body: patch, accessToken },
  );
}

export function deletePortfolioAlertRuleApi(
  accessToken: string,
  portfolioId: string,
  ruleId: string,
): Promise<{ deleted: boolean }> {
  return apiRequest(
    `/portfolios/${encodeURIComponent(portfolioId)}/alerts/${encodeURIComponent(ruleId)}`,
    { method: 'DELETE', accessToken },
  );
}

export function evaluatePortfolioAlertsApi(
  accessToken: string,
  portfolioId: string,
): Promise<PortfolioAlertEvaluationResponseDto> {
  return apiRequest<PortfolioAlertEvaluationResponseDto>(
    `/portfolios/${encodeURIComponent(portfolioId)}/alerts/evaluate`,
    { method: 'POST', accessToken },
  );
}

export function generatePortfolioAiExplanationApi(
  accessToken: string,
  portfolioId: string,
  input: {
    period?: PortfolioAnalyticsPeriodDto;
    benchmarkCode?: PortfolioBenchmarkCodeDto;
    focusPrompt?: string;
  },
): Promise<PortfolioAiExplanationResponseDto> {
  return apiRequest<PortfolioAiExplanationResponseDto>(
    `/portfolios/${encodeURIComponent(portfolioId)}/ai-explanation`,
    { method: 'POST', body: input, accessToken },
  );
}

// Phase 11 — Daily Market Reports, IST Scheduling, Notifications & WhatsApp Consent APIs
export function fetchLatestMarketReportApi(
  reportType: import('../types/foundation').MarketReportTypeDto = 'POST_MARKET',
  accessToken?: string | null,
  signal?: AbortSignal,
): Promise<{ report: import('../types/foundation').DailyMarketReportDto }> {
  return apiRequest(`/reports/latest?reportType=${encodeURIComponent(reportType)}`, {
    accessToken,
    signal,
  });
}

export function fetchMarketReportsListApi(
  params?: {
    reportType?: import('../types/foundation').MarketReportTypeDto;
    limit?: number;
  },
  accessToken?: string | null,
  signal?: AbortSignal,
): Promise<{
  items: import('../types/foundation').MarketReportSummaryItemDto[];
  tierLimitApplied: number;
  tier: import('../types/foundation').SubscriptionTier;
}> {
  const qs = new URLSearchParams();
  if (params?.reportType) qs.set('reportType', params.reportType);
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest(`/reports${suffix}`, { accessToken, signal });
}

export function fetchMarketReportByIdApi(
  reportId: string,
  accessToken?: string | null,
  signal?: AbortSignal,
): Promise<{ report: import('../types/foundation').DailyMarketReportDto }> {
  return apiRequest(`/reports/${encodeURIComponent(reportId)}`, { accessToken, signal });
}

export function fetchReportScheduleApi(
  signal?: AbortSignal,
): Promise<{ schedule: import('../types/foundation').ReportScheduleOverviewDto }> {
  return apiRequest('/reports/schedule', { signal });
}

export function generateMarketReportApi(
  accessToken: string,
  input: {
    reportType: import('../types/foundation').MarketReportTypeDto;
    includeAiSummary?: boolean;
  },
): Promise<{ report: import('../types/foundation').DailyMarketReportDto }> {
  return apiRequest('/reports/generate', {
    method: 'POST',
    body: input,
    accessToken,
  });
}

export function fetchNotificationsInboxApi(
  accessToken: string,
  params?: {
    channel?: import('../types/foundation').NotificationChannelDto;
    category?: import('../types/foundation').NotificationCategoryDto;
    unreadOnly?: boolean;
    limit?: number;
  },
  signal?: AbortSignal,
): Promise<{
  items: import('../types/foundation').NotificationDeliveryDto[];
  unreadCount: number;
}> {
  const qs = new URLSearchParams();
  if (params?.channel) qs.set('channel', params.channel);
  if (params?.category) qs.set('category', params.category);
  if (params?.unreadOnly) qs.set('unreadOnly', 'true');
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest(`/notifications${suffix}`, { accessToken, signal });
}

export function markNotificationReadApi(
  accessToken: string,
  notificationId: string,
): Promise<{ notification: import('../types/foundation').NotificationDeliveryDto }> {
  return apiRequest(`/notifications/${encodeURIComponent(notificationId)}/read`, {
    method: 'PATCH',
    accessToken,
  });
}

export function fetchNotificationPreferencesApi(
  accessToken: string,
  signal?: AbortSignal,
): Promise<{ preferences: import('../types/foundation').NotificationPreferencesDto }> {
  return apiRequest('/notifications/preferences', { accessToken, signal });
}

export function updateNotificationPreferencesApi(
  accessToken: string,
  patch: Partial<
    Omit<
      import('../types/foundation').NotificationPreferencesDto,
      'userId' | 'whatsappEligible' | 'whatsappBlockedReason' | 'updatedAt'
    >
  >,
): Promise<{ preferences: import('../types/foundation').NotificationPreferencesDto }> {
  return apiRequest('/notifications/preferences', {
    method: 'PATCH',
    body: patch,
    accessToken,
  });
}

export function fetchWhatsAppStatusApi(
  accessToken: string,
  signal?: AbortSignal,
): Promise<{ status: import('../types/foundation').WhatsAppStatusSummaryDto }> {
  return apiRequest('/notifications/whatsapp/status', { accessToken, signal });
}

export function fetchWhatsAppTemplatesApi(
  accessToken: string,
  signal?: AbortSignal,
): Promise<{ templates: import('../types/foundation').WhatsAppTemplateDto[] }> {
  return apiRequest('/notifications/whatsapp/templates', { accessToken, signal });
}

export function requestWhatsAppVerificationApi(
  accessToken: string,
  phoneNumber: string,
): Promise<{
  consent: import('../types/foundation').WhatsAppConsentDto;
  challengeIssued: boolean;
  expiresAt: string;
  message: string;
}> {
  return apiRequest('/notifications/whatsapp/verify', {
    method: 'POST',
    body: { phoneNumber, source: 'WEB_SETTINGS' },
    accessToken,
  });
}

export function confirmWhatsAppVerificationApi(
  accessToken: string,
  verificationCode: string,
): Promise<{
  consent: import('../types/foundation').WhatsAppConsentDto;
  verified: boolean;
}> {
  return apiRequest('/notifications/whatsapp/verify', {
    method: 'POST',
    body: { verificationCode, source: 'WEB_SETTINGS' },
    accessToken,
  });
}

export function submitWhatsAppConsentApi(
  accessToken: string,
  input: {
    consentAccepted: boolean;
    selectedCategories: import('../types/foundation').NotificationCategoryDto[];
    consentSource?: string;
  },
): Promise<{ consent: import('../types/foundation').WhatsAppConsentDto }> {
  return apiRequest('/notifications/whatsapp/consent', {
    method: 'POST',
    body: input,
    accessToken,
  });
}

export function revokeWhatsAppConsentApi(
  accessToken: string,
  deletePhone = false,
): Promise<{
  consent: import('../types/foundation').WhatsAppConsentDto;
  revoked: boolean;
}> {
  return apiRequest(`/notifications/whatsapp/consent?deletePhone=${deletePhone ? 'true' : 'false'}`, {
    method: 'DELETE',
    accessToken,
  });
}

export function sendTestWhatsAppApi(
  accessToken: string,
  templateId?: string,
): Promise<{
  delivery: import('../types/foundation').NotificationDeliveryDto;
  deduplicated: boolean;
  blockedReason: string | null;
}> {
  return apiRequest('/notifications/whatsapp/test', {
    method: 'POST',
    body: templateId ? { templateId } : {},
    accessToken,
  });
}

// Phase 12 — Subscription Checkout, Cancellation, Invoices, DPDP Privacy & Admin Monitoring APIs
export function createSubscriptionCheckoutApi(
  accessToken: string,
  input: {
    billingCycle: 'MONTHLY' | 'ANNUAL';
    billingConsentAccepted: true;
    idempotencyKey?: string;
    returnUrl?: string;
  },
): Promise<{ checkoutSession: import('../types/foundation').SubscriptionCheckoutSessionDto }> {
  return apiRequest('/subscription/checkout', {
    method: 'POST',
    body: input,
    accessToken,
  });
}

export function verifySubscriptionCheckoutApi(
  accessToken: string,
  input: {
    paymentRecordId?: string;
    gatewayOrderId: string;
    gatewayPaymentId: string;
    gatewaySignature: string;
  },
): Promise<{
  verified: boolean;
  payment: import('../types/foundation').SubscriptionPaymentRecordDto;
  subscription: import('../types/foundation').UserSubscriptionDto;
  invoice: import('../types/foundation').SubscriptionInvoiceRecordDto;
}> {
  return apiRequest('/subscription/verify', {
    method: 'POST',
    body: input,
    accessToken,
  });
}

export function cancelSubscriptionApi(
  accessToken: string,
  reason?: string,
): Promise<{ subscription: import('../types/foundation').UserSubscriptionDto }> {
  return apiRequest('/subscription/cancel', {
    method: 'POST',
    body: reason ? { reason } : {},
    accessToken,
  });
}

export function fetchMySubscriptionPaymentsApi(
  accessToken: string,
): Promise<{ payments: import('../types/foundation').SubscriptionPaymentRecordDto[] }> {
  return apiRequest('/subscription/payments', { accessToken });
}

export function fetchMySubscriptionInvoicesApi(
  accessToken: string,
): Promise<{ invoices: import('../types/foundation').SubscriptionInvoiceRecordDto[] }> {
  return apiRequest('/subscription/invoices', { accessToken });
}

export function fetchPrivacyConsentsApi(
  accessToken: string,
): Promise<{ consents: import('../types/foundation').PrivacyConsentCatalogItemDto[] }> {
  return apiRequest('/users/me/consents', { accessToken });
}

export function updatePrivacyConsentsApi(
  accessToken: string,
  consents: Array<{
    consentType: import('../types/foundation').PrivacyConsentTypeDto;
    granted: boolean;
  }>,
): Promise<{ consents: import('../types/foundation').PrivacyConsentCatalogItemDto[] }> {
  return apiRequest('/users/me/consents', {
    method: 'PUT',
    body: { consents },
    accessToken,
  });
}

export function exportPersonalDataApi(
  accessToken: string,
): Promise<{ exportBundle: Record<string, unknown> }> {
  return apiRequest('/users/me/export', { accessToken });
}

export function deleteMyAccountApi(
  accessToken: string,
  reason?: string,
): Promise<{ deleted: boolean; deletedAt: string }> {
  return apiRequest('/users/me', {
    method: 'DELETE',
    body: { confirmPhrase: 'DELETE MY ACCOUNT', reason: reason || undefined },
    accessToken,
  });
}

export function fetchComplianceReadinessPublicApi(signal?: AbortSignal): Promise<{
  readiness: import('../types/foundation').ComplianceReadinessReportDto | null;
  dataRetentionDays: number;
  grievanceOfficer: {
    name: string | null;
    email: string | null;
    phone: string | null;
    address: string | null;
  };
}> {
  return apiRequest('/compliance/readiness', { signal });
}

export function fetchAdminMonitoringOverviewApi(
  accessToken: string,
  signal?: AbortSignal,
): Promise<import('../types/foundation').AdminMonitoringOverviewDto> {
  return apiRequest('/admin/monitoring/overview', { accessToken, signal });
}

export function fetchAdminPaymentsApi(
  accessToken: string,
  limit = 50,
): Promise<{
  payments: import('../types/foundation').SubscriptionPaymentRecordDto[];
  refunds: import('../types/foundation').PaymentRefundRecordDto[];
}> {
  return apiRequest(`/admin/payments?limit=${limit}`, { accessToken });
}

export function issueAdminRefundApi(
  accessToken: string,
  paymentId: string,
  input: { reason: string; amountPaise?: number },
): Promise<{
  refund: import('../types/foundation').PaymentRefundRecordDto;
  payment: import('../types/foundation').SubscriptionPaymentRecordDto;
}> {
  return apiRequest(`/admin/payments/${encodeURIComponent(paymentId)}/refund`, {
    method: 'POST',
    body: input,
    accessToken,
  });
}

export function fetchAdminWebhookEventsApi(
  accessToken: string,
  limit = 50,
): Promise<{ events: import('../types/foundation').PaymentWebhookEventRecordDto[] }> {
  return apiRequest(`/admin/webhooks/payments?limit=${limit}`, { accessToken });
}

export function fetchAdminAuditLogsApi(
  accessToken: string,
  limit = 50,
): Promise<{ logs: import('../types/foundation').AuditLogRecordDto[] }> {
  return apiRequest(`/admin/audit-logs?limit=${limit}`, { accessToken });
}


// Phase 15 — Angel One user credential management

export interface AngelOneConnectionStatusDto {
  configured: boolean;
  status:
    | 'DISCONNECTED'
    | 'PENDING'
    | 'CONNECTED'
    | 'REAUTH_REQUIRED'
    | 'ERROR';
  consentVersion: string | null;
  consentGrantedAt: string | null;
  connectedAt: string | null;
  lastConnectedAt: string | null;
  lastErrorCode: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface AngelOneConnectionResponseDto {
  connection: AngelOneConnectionStatusDto;
  connectionAvailable: boolean;
  message: string;
}

export function fetchAngelOneConnectionStatus(
  accessToken: string,
): Promise<AngelOneConnectionResponseDto> {
  return apiRequest('/users/me/angelone', {
    accessToken,
  });
}

export function saveAngelOneCredentials(
  accessToken: string,
  input: {
    apiKey: string;
    clientCode: string;
    consentAccepted: true;
  },
): Promise<{
  connection: AngelOneConnectionStatusDto;
  message: string;
}> {
  return apiRequest('/users/me/angelone', {
    method: 'PUT',
    body: input,
    accessToken,
  });
}

export function deleteAngelOneCredentials(
  accessToken: string,
): Promise<{
  deleted: boolean;
  message: string;
}> {
  return apiRequest('/users/me/angelone', {
    method: 'DELETE',
    accessToken,
  });
}
// =========================================================
// Angel One — private personal broker connection + market data
// Broker JWT / refresh / feed tokens must never enter this client.
// =========================================================

export interface AngelOneSafeSessionDto {
  connected: true;
  clientCode: string;
  connectedAt: string;
  expiresAt: string;
}

export interface AngelOneSessionResponseDto {
  session: AngelOneSafeSessionDto | null;
  connected: boolean;
}

export interface AngelOneLoginResponseDto {
  session: AngelOneSafeSessionDto;
  message: string;
}

export interface AngelOneFeedStatusDto {
  status: 'CONNECTED' | 'CONNECTING' | 'DISCONNECTED';
}

export interface AngelOneMarketStatusDto {
  connected: boolean;
  session: AngelOneSafeSessionDto | null;
  feed: 'CONNECTED' | 'CONNECTING' | 'DISCONNECTED';
  provider: 'ANGEL_ONE';
  marketDataAvailable: boolean;
  message: string;
}

export type AngelOneFeedModeDto = 1 | 2 | 3;

export interface AngelOneTokenGroupDto {
  exchangeType: 1 | 2 | 3 | 4 | 5;
  tokens: string[];
}

export interface AngelOneInstrumentDto {
  token: string;
  symbol: string;
  name: string;
  expiry?: string;
  strike?: string;
  lotsize?: string;
  instrumenttype?: string;
  exch_seg: string;
  tick_size?: string;
}

export function loginAngelOne(
  accessToken: string,
  input: { pin: string; totp: string },
): Promise<AngelOneLoginResponseDto> {
  return apiRequest('/users/me/angelone/login', {
    method: 'POST',
    body: input,
    accessToken,
  });
}

export function fetchAngelOneSession(
  accessToken: string,
  signal?: AbortSignal,
): Promise<AngelOneSessionResponseDto> {
  return apiRequest('/users/me/angelone/session', {
    accessToken,
    signal,
  });
}

export function logoutAngelOne(
  accessToken: string,
): Promise<{ loggedOut: boolean; message: string }> {
  return apiRequest('/users/me/angelone/logout', {
    method: 'POST',
    body: {},
    accessToken,
  });
}

export function fetchAngelOneMarketStatus(
  accessToken: string,
  signal?: AbortSignal,
): Promise<AngelOneMarketStatusDto> {
  return apiRequest('/users/me/angelone/market/status', {
    accessToken,
    signal,
  });
}

export function fetchAngelOneQuotes(
  accessToken: string,
  input: {
    mode: 'LTP' | 'OHLC' | 'FULL';
    exchangeTokens: Record<string, string[]>;
  },
  signal?: AbortSignal,
): Promise<{
  provider: 'ANGEL_ONE';
  mode: 'LTP' | 'OHLC' | 'FULL';
  data: unknown;
}> {
  return apiRequest('/users/me/angelone/market/quotes', {
    method: 'POST',
    body: input,
    accessToken,
    signal,
  });
}

export function fetchAngelOneHistoricalCandles(
  accessToken: string,
  input: {
    exchange: 'NSE' | 'BSE' | 'NFO' | 'BFO' | 'CDS' | 'MCX';
    symbolToken: string;
    interval:
      | 'ONE_MINUTE'
      | 'THREE_MINUTE'
      | 'FIVE_MINUTE'
      | 'TEN_MINUTE'
      | 'FIFTEEN_MINUTE'
      | 'THIRTY_MINUTE'
      | 'ONE_HOUR'
      | 'ONE_DAY';
    fromDate: string;
    toDate: string;
  },
  signal?: AbortSignal,
): Promise<{
  provider: 'ANGEL_ONE';
  exchange: string;
  symbolToken: string;
  interval: string;
  data: unknown;
}> {
  return apiRequest('/users/me/angelone/market/history', {
    method: 'POST',
    body: input,
    accessToken,
    signal,
  });
}

export function searchAngelOneInstruments(
  accessToken: string,
  input: { query: string; exchange?: string; limit?: number },
  signal?: AbortSignal,
): Promise<{ instruments: AngelOneInstrumentDto[]; count: number }> {
  const params = new URLSearchParams();
  params.set('q', input.query);
  if (input.exchange) params.set('exchange', input.exchange);
  params.set('limit', String(input.limit ?? 20));

  return apiRequest(
    `/users/me/angelone/market/instruments?${params.toString()}`,
    { accessToken, signal },
  );
}

export function resolveAngelOneCashEquityInstruments(
  accessToken: string,
  items: Array<{ exchange: 'NSE' | 'BSE'; symbol: string }>,
  signal?: AbortSignal,
): Promise<{
  instruments: AngelOneInstrumentDto[];
  count: number;
  unresolved: string[];
}> {
  return apiRequest(
    '/users/me/angelone/market/instruments/resolve',
    {
      method: 'POST',
      body: { items },
      accessToken,
      signal,
    },
  );
}
export function subscribeAngelOneFeed(
  accessToken: string,
  input: {
    mode: AngelOneFeedModeDto;
    tokenList: AngelOneTokenGroupDto[];
  },
): Promise<{ subscribed: boolean }> {
  return apiRequest('/users/me/angelone/feed/subscribe', {
    method: 'POST',
    body: input,
    accessToken,
  });
}

export function unsubscribeAngelOneFeed(
  accessToken: string,
  input: {
    mode: AngelOneFeedModeDto;
    tokenList: AngelOneTokenGroupDto[];
  },
): Promise<{ unsubscribed: boolean }> {
  return apiRequest('/users/me/angelone/feed/unsubscribe', {
    method: 'POST',
    body: input,
    accessToken,
  });
}

/**
 * Authenticated SSE stream.
 * EventSource is intentionally not used because it cannot attach
 * the application's Bearer access token.
 */
export async function openAngelOneFeedStream(
  accessToken: string,
  signal?: AbortSignal,
): Promise<Response> {
  const response = await fetch(
    `${APP_CONFIG.apiBaseUrl}/users/me/angelone/feed/stream`,
    {
      method: 'GET',
      headers: {
        Accept: 'text/event-stream',
        'X-Requested-With': 'TradeSmartWeb',
        Authorization: `Bearer ${accessToken}`,
      },
      credentials: 'include',
      cache: 'no-store',
      signal,
    },
  );

  if (!response.ok || !response.body) {
    throw new Error(`Angel One live feed connection failed (${response.status}).`);
  }

  return response;
}

