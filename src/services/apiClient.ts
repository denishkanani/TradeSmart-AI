/**
 * @fileoverview Typed HTTP client for TradeSmart AI /api/v1 endpoints.
 * Uses in-memory Bearer access tokens + HttpOnly refresh cookies (`credentials: 'include'`)
 * and custom anti-CSRF headers (`X-Requested-With`) without ever storing tokens in localStorage.
 */

import { APP_CONFIG } from '../config/appConfig';
import type {
  ApiEnvelope,
  ArchitectureOverview,
  AuthBundleResponse,
  AuthMeResponse,
  ExchangeCode,
  HealthStatusResponse,
  HistoricalCandleSeriesDto,
  IndianMarketCalendarEvaluationDto,
  InstrumentDirectoryRecordDto,
  InstrumentSearchResponseDto,
  MarketOverviewResponseDto,
  NormalizedIndexQuoteDto,
  NormalizedMarketQuoteDto,
  PortfolioDetailResponse,
  PortfoliosListResponse,
  PortfolioSummaryDto,
  ProviderStatusReportDto,
  SafeUserProfileDto,
  SessionSummaryDto,
  SubscriptionCatalogResponse,
  SubscriptionMeResponse,
  TrackedHoldingDto,
  WatchlistItemDto,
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
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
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
    interval?: '1m' | '5m' | '15m' | '1h' | '1D' | '1W' | '1M';
    limit?: number;
    from?: string;
    to?: string;
  },
  accessToken?: string | null,
  signal?: AbortSignal,
): Promise<{ series: HistoricalCandleSeriesDto }> {
  const qs = new URLSearchParams();
  if (params.interval) qs.set('interval', params.interval);
  if (params.limit) qs.set('limit', String(params.limit));
  if (params.from) qs.set('from', params.from);
  if (params.to) qs.set('to', params.to);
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

export function fetchWatchlists(accessToken: string): Promise<WatchlistsListResponse> {
  return apiRequest('/watchlists', { accessToken });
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
  input: { exchange: ExchangeCode; symbol: string },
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

export function fetchPortfolios(accessToken: string): Promise<PortfoliosListResponse> {
  return apiRequest('/portfolios', { accessToken });
}

export function createPortfolio(
  accessToken: string,
  name: string,
): Promise<{
  portfolio: {
    id: string;
    userId: string;
    name: string;
    currency: 'INR';
    trackingMode: 'MANUAL_HOLDINGS_ONLY';
    createdAt: string;
    updatedAt: string;
  };
}> {
  return apiRequest('/portfolios', { method: 'POST', body: { name }, accessToken });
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
): Promise<{ portfolio: { id: string; name: string } }> {
  return apiRequest(`/portfolios/${encodeURIComponent(portfolioId)}`, {
    method: 'PATCH',
    body: { name },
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
