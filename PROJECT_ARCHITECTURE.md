# TradeSmart AI — System Architecture

## 1. Product Scope & Non-Custodial Boundary
TradeSmart AI is an **Indian Stock Market Intelligence, Research, Investment Insights, and Portfolio Tracking Platform** for **NSE** and **BSE**.

Architectural invariants:
- **Zero Fund Custody**: No customer deposit flows, withdrawal flows, internal investment wallets, or brokerage order-routing engines exist anywhere in the domain model or API.
- **Billing Separation**: Subscription billing handles software access fees (`PLATFORM_SUBSCRIPTION_FEE`) only and is strictly isolated from user brokerage capital.
- **Always-Free Disclosures**: Risk disclosures, data provenance labels, and financial disclaimers are never hidden behind a paid subscription.

---

## 2. Technology Stack & Rationale

| Layer | Active Foundation | Production Scale Path | Why Selected |
| --- | --- | --- | --- |
| **Frontend** | React 19, TypeScript, Vite 8, Tailwind CSS v4 | Same SPA + CDN caching | Strict numeric/API typing, dark institutional UI tokens, rapid builds |
| **Charting (Phase 5)** | Planned: TradingView `lightweight-charts` | Same (Apache 2.0) | Lightweight HTML5 Canvas OHLCV rendering without licensing fees |
| **Backend API / BFF** | Node.js 22, Express 4, TypeScript (`tsx`) | Express BFF + optional Python FastAPI analytics service | Single-port `3000` Vite integration, shared TS contracts, server-side AI/gateway secrets |
| **Database (Phase 4)** | PostgreSQL + Drizzle ORM (`pg`, `drizzle-orm`, SQL migrations) | Managed PostgreSQL + read replicas | ACID transactions, FK cascades, unique/check constraints, exact `numeric(18,2)` INR cost basis |
| **Authentication (Phase 4)** | `crypto.scrypt` + `jose` JWT + `HttpOnly` refresh cookies | Same + Redis token revocation cache | Memory-hard hashing, zero browser storage tokens, session family reuse revocation, RBAC |
| **Cache (Phase 7)** | Bounded in-memory TTL structures | Redis (`REDIS_URL`) | Quote caching, distributed rate limiting, WebSocket pub/sub |
| **AI Intelligence (Phase 5+)** | `@google/genai` server-side contract | Gemini structured research synthesis | Server-only API key isolation and deterministic JSON schemas |

---

## 3. Core Subsystems

1. **PostgreSQL & Drizzle Persistence Layer (`backend/db/`, `drizzle/`)**:
   - Normalized schema: `users`, `refresh_sessions`, `auth_action_tokens`, `user_watchlists`, `watchlist_items`, `portfolio_trackers`, `tracked_holdings`, `user_subscriptions`, `audit_logs`.
   - Deterministic SQL migrations (`drizzle/0000_initial_phase4.sql`, rollback `drizzle/0000_rollback.sql`, runner `backend/db/migrate.ts`).
   - Explicit `UnconfiguredRepository` returning `503 DATABASE_NOT_CONFIGURED` when `DATABASE_URL` is absent (zero simulated persistence in production).
2. **Authentication, Sessions & RBAC (`backend/auth/`, `backend/routes/auth.routes.ts`, `user.routes.ts`, `admin.routes.ts`)**:
   - Per-user `scrypt` password hashing, strong password policy, mandatory non-custodial terms consent.
   - Short-lived access JWTs held only in React memory (`AuthContext`) + rotating SHA-256 hashed `HttpOnly` refresh cookies (`ts_refresh_token`) with family-wide reuse detection and anti-CSRF verification.
   - Server-verified RBAC (`USER`, `ADMIN`, `SUPPORT`) resolving live DB roles and subscription tiers on every protected request.
   - Honest `UnconfiguredEmailService` returning `503 EMAIL_PROVIDER_NOT_CONFIGURED` when SMTP is unconfigured.
3. **Watchlists & Manual Portfolio APIs (`backend/routes/watchlist.routes.ts`, `portfolio.routes.ts`)**:
   - Strict IDOR ownership isolation (`resource.userId === req.auth.userId`).
   - Quota checks (`maxWatchlists`, `maxSymbolsPerWatchlist`, `maxTrackedPortfolios`, `maxHoldingsPerPortfolio`) enforced server-side.
   - Rejects prohibited custody/brokerage fields (`walletBalance`, `depositAmount`, `executeTrade`).
4. **Verified Market Data Layer (`backend/providers/market_data/`, `backend/services/market_data/`, `backend/routes/market.routes.ts`)**:
   - Provider-independent `MarketDataProvider` contracts and `MarketDataProviderRegistry` enforcing `MarketDataProvenance` and failing closed (`503 PROVIDER_NOT_CONFIGURED`) when unconfigured (`mock-deterministic` blocked at runtime unless explicitly enabled for tests).
   - Real REST adapters for `TwelveDataMarketDataProvider` (`DELAYED`/`HISTORICAL`), `KiteConnectMarketDataProvider`, and `UpstoxV2MarketDataProvider` with outbound timeouts, exponential backoff retries, and per-provider sliding-window rate limits (`resilience.ts`).
   - Strict OHLCV invariant validation (`high >= max(open,close)`, `low <= min(open,close)`), IST timestamp normalization (`+05:30`), independent NSE/BSE holiday & special-session calendar (`marketCalendar.ts`), and bounded TTL cache (`cache.service.ts`) with single-instance fallback notice when Redis is absent.
   - Public & tier-gated REST routes: `/api/v1/market/overview`, `/status`, `/indices`, `/quotes`, `/quotes/:exchange/:symbol`, `/history/:exchange/:symbol` (`1m` gated to `PAID` tier), `/providers/status`, and `/api/v1/instruments/search`.
5. **Subscription & Entitlement Engine (`backend/config/subscriptions.ts`, `backend/services/subscription/`)**:
   - Configurable **Free** and **Paid** tiers, server-verified `GET /api/v1/subscription/me`, and unconfigured payment gateway boundaries.
6. **Stock Suggestion & Manual Portfolio Calculator (`backend/services/suggestions/`, `backend/services/portfolio/`)**:
   - `assertSuggestionCompliance()` compliance guard and `calculatePortfolioTrackingSummary()` keeping unpriced valuation fields strictly `null`.
7. **Security & Audit (`backend/config/`, `backend/middleware/`, `backend/services/audit/`)**:
   - Env validation, HTTP security headers, scoped CORS with credentials, auth & API rate limiting, secret-redacting audit logs.
