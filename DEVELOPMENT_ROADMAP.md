# TradeSmart AI — Development Roadmap

Controlled, phase-gated delivery for the non-custodial NSE/BSE Market Intelligence, Research, and Portfolio Tracking platform.

---

## Phase 1: Project Foundation (Complete)
- Workspace audit, environment validation, security middleware, modular folder structure, and provenance-guarded NSE/BSE market data contracts.

## Phase 2: Premium UI/UX Design System & Business Model Update (Complete)
- Centralized CSS & TypeScript design tokens, tabular typography, 28 reusable accessible components, 14-route responsive shell, and Cinematic Bull visual.
- Updated product model: Free vs Paid configurable subscription architecture, Stock Suggestion Engine contracts, manual Portfolio Tracking calculator, and always-free Legal & Risk Disclosures UI.

## Phase 3: Premium Landing Page + Main Dashboard (Complete)
- Public non-brokerage Landing Page (`src/pages/LandingPage.tsx`) featuring hero CTA & Cinematic Bull visual, pending NIFTY 50 / SENSEX / BANK NIFTY overview, 9-module showcase, 3-step workflow, API-backed subscription preview, and always-free legal disclosures.
- Main Intelligence Dashboard (`src/pages/MainDashboardPage.tsx` at `#/overview`) featuring IST session vs feed-availability separation, Market Intelligence empty states, AI framework preview (`Coming Soon`), honest Stock Search, Watchlist preview, Manual Portfolio Tracking calculator, and News preview without fabricated quotes.

## Phase 4: Secure Authentication, PostgreSQL Persistence & Subscription Entitlements (Complete — Current)
- Secure user registration & login (`scrypt` hashing, short-lived JWT access tokens in React memory, rotating `HttpOnly` refresh cookies with family reuse revocation, anti-CSRF checks, single-use reset/verify token interface with honest unconfigured SMTP handling).
- PostgreSQL + Drizzle ORM schema, SQL migrations + rollback (`drizzle/0000_initial_phase4.sql`), connection pool + `/api/v1/health` probe, and parameterized repository layer (`PostgresRepository` / explicit `UnconfiguredRepository`).
- Server-side RBAC (`USER`, `ADMIN`, `SUPPORT`), strict IDOR ownership isolation, Watchlist & Manual Portfolio CRUD APIs, decimal-safe `numeric(18,2)` cost basis, and server-enforced `EntitlementService` quotas.
- Connected Login, Sign Up, Password Reset, Account & Sessions, Watchlists, and Manual Portfolio Tracker UI pages.

## Phase 5: Verified NSE & BSE Market Data Integration (Complete — Current)
- Provider-independent NSE/BSE adapters (`TwelveData` delayed/historical, `Zerodha Kite Connect` REST + CSV directory, `Upstox v2` REST, fail-closed `Unconfigured` fallback) with outbound rate limiting, timeouts, and exponential backoff retries.
- OHLCV invariant & IST timestamp normalization, independent NSE/BSE holiday & special-session market calendar decoupled from feed availability, bounded TTL cache with request coalescing, and non-deceptive provenance enforcement.
- Validated `/api/v1/market/*` and `/api/v1/instruments/*` APIs (including Free vs Paid historical timeframe gating), plus live wiring into Landing benchmarks, AppShell status ticker, Dashboard search & quote inspection, Watchlists, and Manual Portfolio valuation.

## Phase 6: Technical Charting & Gemini AI Research Intelligence (Pending Approval)
- TradingView Lightweight Charts integration rendering verified Phase 5 OHLCV candles (Free basic charts vs Paid multi-indicator charts).
- Server-side `@google/genai` analysis endpoints + structured `StockSuggestionRecord` generation and SEBI regulatory readiness review.

## Phase 7: Advanced Screener, Subscription Billing, Daily Reports & Alerts
- Paid-tier multi-factor NSE/BSE Stock Screener and detailed portfolio risk analytics.
- Approved payment gateway integration (checkout, webhook signature verification, invoices, upgrades/downgrades, cancellation/refund flows) strictly for software subscription fees.
- Daily NSE/BSE market reports & exportable portfolio tracking statements; tier-aware price/movement alerts (In-app + WhatsApp adapter where approved).

## Phase 8: Hardening, Redis Scaling & Observability
- Optional Redis quote caching & distributed rate limiting, optional Python/FastAPI quantitative analytics service, and automated deployment hardening.
