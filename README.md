# TradeSmart AI

> **Invest Smarter. Grow Bigger.**  
> A non-custodial Indian Stock Market Intelligence, Research, Investment Insights, and Portfolio Tracking Platform for **NSE** and **BSE**.

---

## Product Identity & Non-Custodial Boundary

- TradeSmart AI is **NOT** a brokerage platform, **NOT** a bank, and **NOT** a wallet.
- TradeSmart AI **never** holds customer investment funds, accepts investment deposits, or executes stock trades.
- Users independently manage capital and execute orders through their own bank and SEBI-registered brokerage accounts.
- Platform revenue comes strictly from **software intelligence subscriptions** (**Free Tier** and configurable **Paid Tier**).

---

## Current Status

- **Phase 1 (Foundation)**: Complete — Modular TypeScript/Express backend (`server.ts`, `backend/`), environment validation, security headers, rate limiting, audit logging, and provenance-guarded NSE/BSE market data provider contracts.
- **Phase 2 (Design System) & Business Model Alignment**: Complete — Centralized design tokens, dark institutional terminal UI, 28 reusable components, 14-route navigation shell, configurable Free/Paid subscription architecture, Stock Suggestion Engine contracts, manual portfolio tracking calculator, and non-paywalled legal/risk disclosures.
- **Phase 3 (Premium Landing Page + Main Dashboard)**: Complete — Public marketing & research landing page (`#/`), non-custodial Main Intelligence Dashboard (`#/overview`) separating IST session schedule from data feed availability, stock search, watchlist preview, AI research framework preview, manual portfolio tracking calculator, and news preview without fabricated market data.
- **Phase 4 (Authentication, PostgreSQL Persistence & Entitlements)**: Complete — `scrypt` password hashing, short-lived JWT access tokens (in-memory only), rotating `HttpOnly` refresh cookies with family-wide reuse detection, RBAC (`USER`/`ADMIN`/`SUPPORT`), strict IDOR ownership protection, Drizzle ORM PostgreSQL schema + deterministic SQL migrations (`drizzle/0000_initial_phase4.sql`, rollback script), server-enforced Free/Paid subscription quotas, and authenticated Watchlist + Manual Portfolio Tracker UI views. (Applying SQL migrations requires configuring an external `DATABASE_URL`.)
- **Phase 5 (Verified NSE & BSE Market Data Integration)**: Complete — Provider-independent NSE/BSE market data architecture (`TwelveData` delayed/historical, `Zerodha Kite Connect`, `Upstox v2`, fail-closed `Unconfigured`), outbound rate limiting/timeouts/retries, OHLCV & IST timestamp normalization, NSE/BSE holiday calendar decoupled from feed availability, TTL caching with request coalescing, validated `/api/v1/market/*` & `/api/v1/instruments/*` APIs, and live UI integration across Landing, AppShell, Main Dashboard, Watchlists, and Manual Portfolio Tracker (never fabricating prices when credentials are absent).
- **Phase 6 (Advanced Stock Charts & Technical Analysis Workspace)**: Complete — Custom TradingView Lightweight Charts v5 (`lightweight-charts`, Apache-2.0) workspace (`#/stock-charts`) supporting Candlestick, Line, Area, and Bar views, verified NSE/BSE instrument search & recently viewed history, 9 intervals (`1m`–`1M`) honoring both server-enforced Free/Paid entitlements and active provider capabilities, mathematically tested technical indicators (SMA, EMA, VWAP, RSI, MACD, Bollinger Bands), synchronized volume histogram with honest missing-volume handling, pan/zoom-aligned session-local drawing tools (Trendline, Horizontal Line, Support/Resistance), persistent Watchlist integration, full `MarketDataProvenance` attribution, and always-free Risk Disclosures.
- **Phase 7 (Advanced Stock Screener + Watchlist Intelligence)**: Complete — Dedicated NSE/BSE Stock Screener (`#/stock-screener`) with safe allowlisted filter builder (`AND`/`OR` logic across Market, Phase 6 Technical, and connected Fundamental filters), 10 non-advisory prebuilt screens, strict missing-data-never-zero evaluation, persistent saved screeners (`drizzle/0001_phase7_screener_watchlists.sql`, rollback script), server-enforced Free/Paid quotas (`maxScreenerFilters`, `maxSavedScreeners`, `maxComparisonInstruments`), side-by-side Stock Comparison with TradingView Lightweight Charts normalized `% Return` curves and volatility/drawdown metrics, formula-safe verified CSV export, and Watchlist Intelligence (search, sorting, custom research notes, provenance/freshness tracking, and one-click watchlist comparison).
- **Phase 8 (AI Market Intelligence & Stock Research Engine)**: Complete — Evidence-grounded AI Market Intelligence workspace (`#/ai-intelligence`), provider-independent server-side AI architecture (`GoogleGenAiProvider` via `@google/genai` defaulting to `gemini-4-hydrogen` + fail-closed `UnconfiguredAiProvider`), verified News Provider boundary (`UnconfiguredNewsProvider` + URL/timestamp/dedupe validation), strict post-generation evidence & anti-hallucination validator (`ai.evidence-validator.ts`), prompt-injection & prohibited-advisory guardrails (`ai.guardrails.ts`), Daily Indian Market Summary, Multi-Horizon Trend Intelligence, Deterministic Intelligence Feed, 16-section Stock Research Engine, PostgreSQL persistence & rollback migrations (`drizzle/0002_phase8_ai_intelligence.sql`, `ai_research_history`, `ai_usage_logs`, `ai_market_summaries`), freshness-fingerprint caching, and server-enforced Free vs Paid AI depth & daily request quotas. (Live Gemini synthesis, PostgreSQL persistence, and external market/news feeds require server-side environment configuration; API keys are never exposed to the browser.)
- **Phase 9 (Advanced Risk Analysis & Investment Intelligence Engine)**: Complete — Deterministic NSE/BSE Stock Risk Analysis, Manual Portfolio Exposure & Concentration Analysis (HHI), Historical Portfolio Risk, Multi-Stock Correlation Matrix & Cluster Detection, Hypothetical Scenario Stress Testing (`"HYPOTHETICAL SCENARIO — NOT A FORECAST."`), and optional Evidence-Grounded AI Risk Explanations (`/api/v1/risk/*`, `#/risk-analysis`). Includes PostgreSQL persistence & rollback migrations (`drizzle/0003_phase9_risk_analysis.sql`, `risk_report_history`), configurable `RISK_*` thresholds/quotas, server-enforced Free vs Paid entitlements, strict `null`/`INSUFFICIENT_DATA` integrity (never coercing missing data to `0`), and accessible color-independent risk labels & interactive charts.
- **Phase 10 (Advanced Portfolio Intelligence & Performance Tracking)**: Complete — Strictly non-custodial Manual Portfolio Intelligence workspace (`#/portfolio`), PostgreSQL persistence & rollback migrations (`drizzle/0004_phase10_portfolio_intelligence.sql` for `portfolio_transactions`, `portfolio_alert_rules`, `portfolio_alert_events`, `portfolio_performance_snapshots`, plus portfolio descriptions & holding tags), non-executable historical transaction ledger (`MANUAL_BUY_RECORD`, `MANUAL_SELL_RECORD`, `DIVIDEND_RECORD`, `BONUS_RECORD`, `SPLIT_ADJUSTMENT`, `OTHER_ADJUSTMENT`) with weighted-average cost basis accounting, deterministic performance analytics (invested capital, estimated market value, realized/unrealized P&L, dividends, charges, simple return, chain-linked Time-Weighted Return with 90-day annualization discipline, Newton-Raphson/bisection XIRR), IST-aligned benchmark comparison (`NIFTY 50`, `SENSEX`, `BANK NIFTY`), Phase 9 exposure/HHI reuse, configurable informational alert rules with cooldown & deduplication, optional Evidence-Grounded AI Portfolio Explanations, and server-enforced Free vs Paid quotas & tier gates.
- **Phase 11 (Daily Market Reports & WhatsApp Intelligence)**: Complete — Deterministic NSE/BSE Daily Market Reporting engine (`PRE_MARKET`, `POST_MARKET`, `WEEKLY_SUMMARY`) covering Indian Market Overview, Breadth, Verified Sector Performance, Technical Context, Screener/AI/Risk/News observations, and Risk & Data Limitations with freshness enforcement (`#/market-reports`), optional Phase 8 evidence-grounded AI narrative synthesis (`DETERMINISTIC_FALLBACK` when AI is unavailable), IST (`Asia/Kolkata`) holiday-aware scheduler with duplicate prevention & dead-letter retries, PostgreSQL persistence & rollback migrations (`drizzle/0005_phase11_reports_whatsapp.sql`), provider-independent WhatsApp Business Cloud API integration (`UnconfiguredWhatsAppProvider` / `MetaWhatsAppProvider`), AES-256-GCM phone encryption, 6-digit OTP verification, explicit revocable consent decoupled from Paid subscriptions, Meta template approval enforcement, idempotent/rate-limited/retried `notification_deliveries`, signed `X-Hub-Signature-256` webhooks with replay protection & inbound `STOP` auto-revocation, and the `#/notifications` Notification & WhatsApp Center.
- **Phase 12 (Subscription Payment Gateway, Redis Scaling & Regulatory Readiness)**: Complete — Provider-independent non-custodial INR SaaS subscription gateway (`RazorpaySubscriptionAdapter`, `CashfreeSubscriptionAdapter`, fail-closed `UnconfiguredSubscriptionPaymentAdapter`) collecting `PLATFORM_SUBSCRIPTION_FEE` only from server-configured pricing (`SUBSCRIPTION_PAID_MONTHLY_INR`, `SUBSCRIPTION_PAID_ANNUAL_INR`), idempotent checkout orders, HMAC-SHA256 verification, raw-body webhook signature verification & deduplication (`payment_webhook_events`), atomic activation/renewal/cancellation/expiry, GST-ready `TS-INV-...` invoices, and `ADMIN` refunds; `ioredis` distributed cache & per-policy distributed rate limiting (`DistributedCacheService`, `RateLimitTelemetryRecorder`) with honest `Degraded` local fallback; Indian regulatory readiness & pre-launch compliance gate (`COMPLIANCE_GATE_ENABLED`, SEBI/NSE/BSE/RBI/DPDP checks), DPDP itemized consents, JSON personal data export (`GET /api/v1/users/me/export`), two-step account deletion (`DELETE /api/v1/users/me`), `ADMIN` monitoring (`#/admin-monitoring`), and Drizzle migration `drizzle/0006_phase12_payments_compliance.sql`.
- **Phase 13 (Production Deployment, Security Hardening & End-to-End Verification)**: Complete — Fail-closed production startup config validation (`assertProductionStartupConfig`), SSRF & IPv4-mapped IPv6 guards (`assertSafeExternalUrl`), strict CSP/HSTS/CORP headers, query/error log secret redaction, PostgreSQL statement/query timeouts & migration SQL integrity verifier (`npm run db:verify`), in-process latency/error/failure observability (`MetricsCollector` on `/api/v1/health` & `/api/v1/admin/monitoring/overview`), `ErrorBoundary` + `React.lazy` route code splitting, multi-stage `Dockerfile`, `render.yaml`, GitHub Actions CI/CD workflow (`.github/workflows/ci-cd.yml`), Playwright responsive E2E suite (`tests/e2e/tradesmart.spec.ts`), and production/incident documentation (`DEPLOYMENT_GUIDE.md`, `PRODUCTION_CHECKLIST.md`).

---

## Documentation Index

### Architecture, Database & Security
- [`PROJECT_ARCHITECTURE.md`](./PROJECT_ARCHITECTURE.md) — System architecture, stack rationale, PostgreSQL Drizzle schema, NSE/BSE data layer, and security baseline.
- [`PAYMENT_ARCHITECTURE.md`](./PAYMENT_ARCHITECTURE.md) — Non-custodial Razorpay/Cashfree subscription checkout, HMAC webhook verification, invoices, and refunds.
- [`REDIS_ARCHITECTURE.md`](./REDIS_ARCHITECTURE.md) — Distributed `ioredis` caching, per-policy rate limiting, telemetry, and graceful local fallback.
- [`SECURITY.md`](./SECURITY.md) — Password hashing (`scrypt`), JWT + HttpOnly refresh rotation, reuse detection, CSRF rules, RBAC, IDOR checks, and non-custodial safeguards.
- [`INCIDENT_RESPONSE.md`](./INCIDENT_RESPONSE.md) — Incident playbooks for credential exposure, webhook outages, Redis failover, and DPDP breach triage.
- [`DEPLOYMENT_GUIDE.md`](./DEPLOYMENT_GUIDE.md) — Production topologies, external service tiers, PostgreSQL `pg_dump`/`pg_restore` backups, Docker, and Render Blueprint deployment.
- [`PRODUCTION_CHECKLIST.md`](./PRODUCTION_CHECKLIST.md) — Pre-launch engineering, security, backup, and regulatory sign-off checklist.
- [`DEVELOPMENT_ROADMAP.md`](./DEVELOPMENT_ROADMAP.md) — Controlled phase-by-phase build roadmap aligned to the subscription intelligence model.
- [`ENVIRONMENT_SETUP.md`](./ENVIRONMENT_SETUP.md) — Environment variables, PostgreSQL migration commands (`npm run db:migrate`, `npm run db:verify`), configurable subscription settings, and local scripts.

### Business Model, Data & Compliance
- [`BUSINESS_MODEL.md`](./BUSINESS_MODEL.md) — Core non-custodial SaaS model, Free vs Paid capabilities, and fund-separation guarantees.
- [`SUBSCRIPTION_MODEL.md`](./SUBSCRIPTION_MODEL.md) — Configurable entitlements, server-side quota enforcement, lifecycle states, and payment gateway boundaries.
- [`REGULATORY_READINESS.md`](./REGULATORY_READINESS.md) — Indian SEBI/NSE/BSE/RBI/DPDP readiness verification (`2026-12-12`) and Pre-Launch Compliance Gate matrix.
- [`MARKET_DATA_POLICY.md`](./MARKET_DATA_POLICY.md) — NSE/BSE provenance rules (`LIVE`, `DELAYED`, `HISTORICAL`, `MOCK`) and licensing compliance.
- [`RISK_DISCLOSURE.md`](./RISK_DISCLOSURE.md) — Financial disclaimer, market risk notice, SEBI compliance review notice, and policy index.

### Design System (Phase 2)
- [`UI_DESIGN_SYSTEM.md`](./UI_DESIGN_SYSTEM.md) · [`COMPONENT_LIBRARY.md`](./COMPONENT_LIBRARY.md) · [`RESPONSIVE_DESIGN.md`](./RESPONSIVE_DESIGN.md) · [`ANIMATION_GUIDELINES.md`](./ANIMATION_GUIDELINES.md)

---

## Quick Start

```bash
npm install
npm run lint              # Type-check frontend, backend, and tests
npm test                  # Run unit, API integration, security & concurrent load tests
npm run db:verify         # Verify PostgreSQL forward + rollback SQL integrity
npm run validate:prod -- --ci  # Run production environment validation checks
npm run build             # Build code-split production frontend bundle into dist/
npm run dev               # Start Express + Vite on http://localhost:3000
```
