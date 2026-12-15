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

## Phase 4: Secure Authentication, PostgreSQL Persistence & Subscription Entitlements (Complete)
- Secure user registration & login (`scrypt` hashing, short-lived JWT access tokens in React memory, rotating `HttpOnly` refresh cookies with family reuse revocation, anti-CSRF checks, single-use reset/verify token interface with honest unconfigured SMTP handling).
- PostgreSQL + Drizzle ORM schema, SQL migrations + rollback (`drizzle/0000_initial_phase4.sql`), connection pool + `/api/v1/health` probe, and parameterized repository layer (`PostgresRepository` / explicit `UnconfiguredRepository`).
- Server-side RBAC (`USER`, `ADMIN`, `SUPPORT`), strict IDOR ownership isolation, Watchlist & Manual Portfolio CRUD APIs, decimal-safe `numeric(18,2)` cost basis, and server-enforced `EntitlementService` quotas.
- Connected Login, Sign Up, Password Reset, Account & Sessions, Watchlists, and Manual Portfolio Tracker UI pages.

## Phase 5: Verified NSE & BSE Market Data Integration (Complete)
- Provider-independent NSE/BSE adapters (`TwelveData` delayed/historical, `Zerodha Kite Connect` REST + CSV directory, `Upstox v2` REST, fail-closed `Unconfigured` fallback) with outbound rate limiting, timeouts, and exponential backoff retries.
- OHLCV invariant & IST timestamp normalization, independent NSE/BSE holiday & special-session market calendar decoupled from feed availability, bounded TTL cache with request coalescing, and non-deceptive provenance enforcement.
- Validated `/api/v1/market/*` and `/api/v1/instruments/*` APIs (including Free vs Paid historical timeframe gating), plus live wiring into Landing benchmarks, AppShell status ticker, Dashboard search & quote inspection, Watchlists, and Manual Portfolio valuation.

## Phase 6: Advanced Stock Charts & Technical Analysis Workspace (Complete)
- Custom TradingView Lightweight Charts v5 (`lightweight-charts`, Apache-2.0) workspace (`#/stock-charts`) supporting Candlestick, Line, Area, and Bar chart types, responsive `ResizeObserver` layout, and full lifecycle cleanup.
- Verified NSE/BSE instrument search, NSE/BSE exchange filter, recently viewed verified instruments, and deep-link navigation from Dashboard & Watchlists (`#/stock-charts?exchange=...&symbol=...`).
- 9 explicit timeframes (`1m`–`1M`) with unambiguous labels, backend provider interval capability enforcement (`501 CAPABILITY_NOT_SUPPORTED` for unsupported intervals), and server-enforced `1m` Paid tier gating.
- Pure mathematically unit-tested technical indicators (SMA, EMA, VWAP with IST session reset, Wilder RSI, MACD, Bollinger Bands), synchronized Volume histogram with honest missing-volume (`null`) handling, and session-local pan/zoom-aligned drawing tools (Trendline, Horizontal Line, Support/Resistance).
- Persistent Watchlist integration, full `MarketDataProvenance` & stale banners, exact unconfigured provider state (`"Chart data unavailable — configure a verified market data provider."`), and always-free Risk Disclosures.

## Phase 7: Advanced Stock Screener + Watchlist Intelligence (Complete)
- Dedicated NSE/BSE Stock Screener workspace (`#/stock-screener`) with allowlisted filter builder (`AND`/`OR`), Exchange filters (`ALL`, `NSE`, `BSE`), Market filters, Phase 6 Technical indicator filters, and explicit Fundamental filter boundaries (honestly reporting when no verified fundamental provider is connected).
- 10 non-advisory prebuilt screens (`Top Gainers`, `Top Losers`, `High Volume`, `Near 52-Week High`, `Near 52-Week Low`, `RSI Oversold`, `RSI Overbought`, `Moving Average Crossovers`, `High Dividend Yield`, `Low Debt-to-Equity`) evaluated with strict missing-data-never-zero semantics.
- Persistent PostgreSQL `saved_screeners` table & `watchlist_items.notes` migration (`drizzle/0001_phase7_screener_watchlists.sql`, rollback script) with full IDOR ownership isolation and server-enforced Free vs Paid quotas (`maxScreenerFilters`, `maxSavedScreeners`, `maxComparisonInstruments`).
- Side-by-side Stock Comparison (`POST /api/v1/stocks/compare`) featuring TradingView Lightweight Charts normalized `% Return` curves (`1M`/`3M`/`6M`/`1Y`), date-mismatch warnings, volatility, and max drawdown comparisons.
- Formula-injection-safe CSV export with provenance metadata and enhanced Watchlist Intelligence (`#/watchlist`) with search, multi-column sorting, custom research notes, provenance/freshness display, and one-click watchlist comparison.

## Phase 8: AI Market Intelligence & Stock Research Engine (Complete)
- Provider-independent server-side AI architecture (`GoogleGenAiProvider` via `@google/genai` using `gemini-4-hydrogen` + fail-closed `UnconfiguredAiProvider`) and verified `NewsProvider` boundary (`UnconfiguredNewsProvider` + URL safety, deduplication, and future-timestamp rejection).
- Evidence-first context assembly (`ai.context-builder.ts`) with SHA-256 data fingerprinting, strict post-generation evidence & anti-hallucination validation (`ai.evidence-validator.ts`), prompt-injection & prohibited-advisory guardrails (`ai.guardrails.ts`), and immutable non-advisory disclosures.
- Daily Indian Market Summary, Multi-Horizon Trend Intelligence, Deterministic Intelligence Feed, News Intelligence, and 16-section Stock Research Engine backed by `/api/v1/ai/*` and `/api/v1/intelligence/*` endpoints.
- PostgreSQL persistence & rollback migrations (`drizzle/0002_phase8_ai_intelligence.sql` for `ai_research_history`, `ai_usage_logs`, `ai_market_summaries`), strict IDOR ownership isolation, freshness-fingerprint TTL caching with request coalescing, and server-enforced Free (`BASIC`, configurable daily cap) vs Paid (`DETAILED`, higher daily cap) entitlements.
- Responsive `#/ai-intelligence` frontend workspace (`AiIntelligencePage.tsx`, `MarketIntelligencePanels.tsx`, `StockResearchReportView.tsx`, `EvidenceDrawer.tsx`) with honest unconfigured states and always-visible disclosures.

## Phase 9: Advanced Risk Analysis & Investment Intelligence Engine (Complete)
- Deterministic, AI-independent quantitative risk engines (`backend/services/risk/*`) reusing Phase 5–7 verified quotes, OHLCV alignment, technical indicators, and manual portfolio tracking summaries.
- Individual NSE/BSE Stock Risk Analysis (`POST /api/v1/risk/stock-analysis`): annualized historical volatility (`sqrt(252)`), downside volatility, 20-day rolling volatility series, maximum drawdown with peak/trough dates & full drawdown series, return distribution (mean, min, max, percentiles), overnight gap metrics, liquidity/volume checks (explicitly reporting bid/ask & order-book depth unavailable), and transparent configurable volatility bands (`LOW` / `MODERATE` / `HIGH` / `EXTREME` / `INSUFFICIENT_DATA`).
- Manual Portfolio Risk & Concentration Analysis (`POST /api/v1/risk/portfolio-analysis`): holding/sector/exchange exposure weights, HHI concentration scoring & tiers, top-holding concentration alerts, missing-price & stale-price exposure tracking, and constant-quantity buy-and-hold historical portfolio volatility/drawdown with explicit limitations.
- Multi-Stock Correlation Matrix (`POST /api/v1/risk/correlation`): IST-aligned overlapping daily-return Pearson correlation matrix with minimum sample enforcement (`RISK_CORRELATION_MIN_SAMPLES`), high-correlation cluster detection (`>= 0.70`), and Paid-tier server gating.
- Hypothetical Scenario Stress Testing (`POST /api/v1/risk/scenario`): 6 bounded scenario types (`MARKET_WIDE_DROP`, `MARKET_WIDE_RALLY`, `SECTOR_SHOCK`, `STOCK_SHOCK`, `VOLATILITY_EXPANSION`, `COMBINED_MULTI_SHOCK`) with multiplicative shock composition, unpriced-holding exclusion, and immutable `"HYPOTHETICAL SCENARIO — NOT A FORECAST."` labeling.
- Optional Evidence-Grounded AI Risk Explanation (`explainValidatedRiskMetrics`) validated strictly against deterministic numbers, PostgreSQL `risk_report_history` persistence (`drizzle/0003_phase9_risk_analysis.sql` + rollback), bounded TTL caching, server-enforced Free/Paid quotas, and the accessible 6-tab `#/risk-analysis` frontend workspace.

## Phase 10: Advanced Portfolio Intelligence & Performance Tracking (Complete)
- Strictly non-custodial manual portfolio intelligence extending Phase 4 trackers (`description`, `tags`), PostgreSQL persistence & rollback migrations (`drizzle/0004_phase10_portfolio_intelligence.sql` for `portfolio_transactions`, `portfolio_alert_rules`, `portfolio_alert_events`, `portfolio_performance_snapshots`), and hard non-custodial payload validation (`400 NON_CUSTODIAL_POLICY_VIOLATION`).
- Non-executable historical transaction ledger (`MANUAL_BUY_RECORD`, `MANUAL_SELL_RECORD`, `DIVIDEND_RECORD`, `BONUS_RECORD`, `SPLIT_ADJUSTMENT`, `OTHER_ADJUSTMENT`) with weighted-average cost basis accounting, partial/full sale realized P&L, dividend & charge tracking, bonus/split dilution, duplicate `referenceKey` protection (`409`), and incomplete-history warnings without inventing missing buy lots.
- Deterministic portfolio performance analytics (`GET /api/v1/portfolios/:id/performance`): invested capital, estimated market value (`null` when quotes are missing), unrealized/realized P&L, simple return, chain-linked Time-Weighted Return (90-day annualization threshold), Newton-Raphson/bisection XIRR (7-day span & opposing cash-flow enforcement), daily/monthly return series, daily snapshot persistence, and Phase 9 exposure/HHI reuse.
- Verified IST-aligned benchmark comparison (`GET /api/v1/portfolios/:id/benchmark`) against `NIFTY 50`, `SENSEX`, and `BANK NIFTY` (base-100 normalized curves, percentage-point spread, Paid-tier server gating, and honest `BENCHMARK_UNAVAILABLE` when benchmark candles are absent).
- Configurable informational portfolio alerts (6 rule types) with cooldown & deterministic deduplication (`POST /alerts/evaluate`), optional Evidence-Grounded AI Portfolio Explanations (`POST /ai-explanation`), and the responsive `#/portfolio` Portfolio Intelligence Workspace.

## Phase 11: Daily Market Reports & WhatsApp Intelligence (Complete)
- Deterministic Daily Market Report engine (`PRE_MARKET`, `POST_MARKET`, `WEEKLY_SUMMARY`) assembling Sections A–F (Indian Market Overview, Market Breadth, Verified Sector Intelligence, Technical Market Context, Screener/AI/Risk/News Observations, and Risk & Data Limitations with mandatory non-advisory disclosures) using Phase 5–10 verified data without fabricating missing metrics or sector returns.
- Freshness & completeness enforcement (`VERIFIED` / `PARTIAL` / `STALE` / `UNAVAILABLE`), optional Phase 8 evidence-grounded AI narrative synthesis with automatic `DETERMINISTIC_FALLBACK`, JSON/CSV report exports, and bounded TTL caching (`REPORT_CACHE_TTL_SECONDS`).
- IST (`Asia/Kolkata`) holiday-aware report scheduler (`ReportScheduler`) with `scheduled_job_runs` duplicate-run prevention, exponential backoff retries, dead-letter transitions, and PostgreSQL persistence (`drizzle/0005_phase11_reports_whatsapp.sql` + rollback).
- Provider-independent WhatsApp Business Cloud API integration (`UnconfiguredWhatsAppProvider` failing closed with `WHATSAPP_NOT_CONFIGURED` vs `MetaWhatsAppProvider`), AES-256-GCM at-rest phone encryption, keyed HMAC lookup hashes, masked UI refs, 6-digit bounded OTP verification, and explicit revocable opt-in consent strictly isolated from Free/Paid billing tiers.
- Meta template governance (`CONFIGURED` vs `APPROVED` enforcement), idempotent/rate-limited/retried `notification_deliveries` with immediate pre-send opt-out checks, signed `X-Hub-Signature-256` webhooks with replay protection & inbound `STOP` auto-revocation, portfolio alert WhatsApp dispatch bridge, and `#/market-reports` + `#/notifications` UI workspaces.

## Phase 12: Payment Gateway Billing, Redis Scaling & Regulatory Readiness (Complete)
- Provider-independent non-custodial `INR` subscription payment architecture (`RazorpaySubscriptionAdapter`, `CashfreeSubscriptionAdapter`, fail-closed `UnconfiguredSubscriptionPaymentAdapter`) collecting `PLATFORM_SUBSCRIPTION_FEE` only from server-configured pricing (`SUBSCRIPTION_PAID_MONTHLY_INR`, `SUBSCRIPTION_PAID_ANNUAL_INR`).
- Idempotent checkout session creation, HMAC-SHA256 payment verification, raw-body webhook signature verification & event deduplication (`payment_webhook_events`), atomic subscription activation/renewal/cancellation/expiry, GST-ready `TS-INV-...` invoices (`subscription_invoices`), `ADMIN` refund processing (`payment_refunds`), and Drizzle schema/rollback migration `drizzle/0006_phase12_payments_compliance.sql`.
- `ioredis` distributed cache (`DistributedCacheService`) + per-policy distributed rate limiters (`auth`, `passwordReset`, `publicMarketData`, `historicalMarketData`, `aiResearch`, `paymentCheckout`, `paymentWebhook`, `admin`, `default`) with `SCAN`-based prefix invalidation, `Retry-After` telemetry, graceful local fallback (`Degraded`), and graceful shutdown hooks.
- Indian regulatory readiness & pre-launch compliance gate (`COMPLIANCE_GATE_ENABLED`, `LEGAL_REVIEW_COMPLETED`, `MARKET_DATA_LICENSE_VERIFIED`, `APPLICABLE_REGISTRATION_VERIFIED` checked `2026-12-12`), DPDP Act 2023 / DPDP Rules 2025 itemized consent ledger, portable JSON export (`GET /api/v1/users/me/export`), password-verified two-step account deletion (`DELETE /api/v1/users/me`), and `ADMIN` monitoring (`#/admin-monitoring`).

## Phase 13: Production Deployment, Security Hardening & End-to-End Verification (Complete — Current)
- Fail-closed production environment validation (`assertProductionStartupConfig`), graceful HTTP connection draining (`SIGINT`/`SIGTERM`), `pg` pool statement/query timeouts, and migration SQL/rollback integrity verification (`npm run db:verify`).
- SSRF defense (`validateExternalHttpUrl` blocking private IPs, metadata endpoints, and IPv4-mapped IPv6), strict CSP/HSTS/CORP security headers, production `Secure` refresh cookies, query/error log secret redaction, and `MetricsCollector` observability telemetry (`/api/v1/health`, `/api/v1/admin/monitoring/overview`).
- Frontend `ErrorBoundary` + `React.lazy`/`Suspense` route splitting + Vite vendor chunking reducing entry bundle from `1,655 kB` to `144 kB`.
- Multi-stage non-root `Dockerfile`, `render.yaml`, `.github/workflows/ci-cd.yml`, `scripts/validate-production.ts`, Playwright responsive E2E test suite (`tests/e2e/tradesmart.spec.ts`), concurrent load tests, `DEPLOYMENT_GUIDE.md`, and `PRODUCTION_CHECKLIST.md`.
