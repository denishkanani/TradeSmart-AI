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

---

## Documentation Index

### Architecture, Database & Security
- [`PROJECT_ARCHITECTURE.md`](./PROJECT_ARCHITECTURE.md) — System architecture, stack rationale, PostgreSQL Drizzle schema, NSE/BSE data layer, and security baseline.
- [`SECURITY.md`](./SECURITY.md) — Password hashing (`scrypt`), JWT + HttpOnly refresh rotation, reuse detection, CSRF rules, RBAC, IDOR checks, and non-custodial safeguards.
- [`DEVELOPMENT_ROADMAP.md`](./DEVELOPMENT_ROADMAP.md) — Controlled phase-by-phase build roadmap aligned to the subscription intelligence model.
- [`ENVIRONMENT_SETUP.md`](./ENVIRONMENT_SETUP.md) — Environment variables, PostgreSQL migration commands (`npm run db:migrate`), configurable subscription settings, and local scripts.

### Business Model, Data & Compliance
- [`BUSINESS_MODEL.md`](./BUSINESS_MODEL.md) — Core non-custodial SaaS model, Free vs Paid capabilities, and fund-separation guarantees.
- [`SUBSCRIPTION_MODEL.md`](./SUBSCRIPTION_MODEL.md) — Configurable entitlements, server-side quota enforcement, lifecycle states, and payment gateway boundaries.
- [`MARKET_DATA_POLICY.md`](./MARKET_DATA_POLICY.md) — NSE/BSE provenance rules (`LIVE`, `DELAYED`, `HISTORICAL`, `MOCK`) and licensing compliance.
- [`RISK_DISCLOSURE.md`](./RISK_DISCLOSURE.md) — Financial disclaimer, market risk notice, SEBI compliance review notice, and policy index.

### Design System (Phase 2)
- [`UI_DESIGN_SYSTEM.md`](./UI_DESIGN_SYSTEM.md) · [`COMPONENT_LIBRARY.md`](./COMPONENT_LIBRARY.md) · [`RESPONSIVE_DESIGN.md`](./RESPONSIVE_DESIGN.md) · [`ANIMATION_GUIDELINES.md`](./ANIMATION_GUIDELINES.md)

---

## Quick Start

```bash
npm install
npm run lint    # Type-check frontend, backend, and tests
npm test        # Run all unit & API integration tests
npm run build   # Build production frontend bundle
npm run dev     # Start Express + Vite on http://localhost:3000
```
