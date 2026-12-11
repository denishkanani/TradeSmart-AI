# TradeSmart AI — Environment Setup Guide

## 1. Prerequisites
- **Node.js `>= 20`** (verified `v22.23.5`) and **npm `>= 10`** (verified `10.9.9`)
- **PostgreSQL `>= 15`** (Phase 3+ persistence)
- **Redis `>= 7`** (Optional Phase 7 scaling)

---

## 2. Environment Variables

Copy `.env.example` to `.env` for local development (never commit `.env` or real secrets):

```bash
cp .env.example .env
```

### Key Configuration Groups
- **Server & Security**: `NODE_ENV`, `PORT` (`3000`), `APP_URL`, `APP_ORIGIN`, `CORS_ALLOWED_ORIGINS`, `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX_REQUESTS`.
- **PostgreSQL Persistence (Phase 4)**: `DATABASE_URL`, `DB_POOL_MAX`, `DB_SSL_MODE` (`disable | prefer | require`).
- **Authentication & Sessions (Phase 4)**: `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `JWT_ACCESS_TTL_SECONDS`, `JWT_REFRESH_TTL_SECONDS`, `AUTH_COOKIE_DOMAIN`.
- **Outbound Email Boundary (Optional)**: `EMAIL_PROVIDER` (default `unconfigured`), `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`.
- **AI Intelligence (Server-Side)**: `GEMINI_API_KEY`, `GEMINI_MODEL_DEFAULT`.
- **Market Data Providers (`NSE` / `BSE` — Phase 5)**:
  - `MARKET_DATA_PROVIDER` / `MARKET_DATA_ACTIVE_PROVIDER` (`unconfigured | twelvedata-delayed | kite-connect | upstox-v2`; default unconfigured/blocked mock on runtime HTTP routes unless `MARKET_DATA_ALLOW_MOCK_ENDPOINTS="true"`).
  - `MARKET_DATA_ALLOWED_MODES` (`DELAYED,HISTORICAL` default; `LIVE` only with licensed credentials).
  - Resilience & Freshness: `MARKET_DATA_CACHE_TTL` (`60`), `MARKET_DATA_TIMEOUT_MS` (`8000`), `MARKET_DATA_RATE_LIMIT` (`55`), `MARKET_DATA_FRESH_THRESHOLD_SECONDS` (`60`), `MARKET_DATA_STALE_THRESHOLD_SECONDS` (`1800`).
  - Exchange Calendar: `MARKET_DATA_NSE_HOLIDAYS`, `MARKET_DATA_BSE_HOLIDAYS`, `MARKET_DATA_SPECIAL_SESSIONS`.
  - Adapter Credentials (server-side only): `TWELVEDATA_API_KEY`, `KITE_API_KEY`/`KITE_API_SECRET`/`KITE_ACCESS_TOKEN`, `UPSTOX_API_KEY`/`UPSTOX_API_SECRET`/`UPSTOX_ACCESS_TOKEN`.
- **Advanced Stock Charts (Phase 6)**:
  - Uses official `lightweight-charts` (`^5.4.0`, Apache-2.0) rendered client-side strictly from verified `/api/v1/market/history/:exchange/:symbol` responses.
  - No additional chart API key is required; configuring any verified Phase 5 market data provider (`twelvedata-delayed`, `kite-connect`, or `upstox-v2`) automatically unlocks historical OHLCV rendering for that provider's supported intervals.
  - When `MARKET_DATA_PROVIDER=unconfigured`, `#/stock-charts` intentionally displays `"Chart data unavailable — configure a verified market data provider."` and renders zero synthetic bars.
- **Subscription Plans & Billing (Software Fees Only)**:
  - `SUBSCRIPTION_CURRENCY` (`INR`)
  - `SUBSCRIPTION_PAID_MONTHLY_INR` / `SUBSCRIPTION_PAID_ANNUAL_INR` (leave blank until commercial pricing is finalized; never hardcoded)
  - Configurable quotas: `SUBSCRIPTION_FREE_MAX_WATCHLISTS`, `SUBSCRIPTION_FREE_MAX_SYMBOLS_PER_WATCHLIST`, `SUBSCRIPTION_FREE_MAX_ALERTS`, `SUBSCRIPTION_PAID_MAX_WATCHLISTS`, `SUBSCRIPTION_PAID_MAX_SYMBOLS_PER_WATCHLIST`, `SUBSCRIPTION_PAID_MAX_ALERTS`.
  - Payment gateway boundary: `PAYMENT_GATEWAY_PROVIDER`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`.

---

## 3. Database Migrations & Commands

When `DATABASE_URL` points to an accessible PostgreSQL 15+ instance:

```bash
npm run db:migrate   # Apply pending SQL migrations in drizzle/ inside atomic transactions
```

To roll back the initial Phase 4 schema in a non-production database:

```bash
psql "$DATABASE_URL" -f drizzle/0000_rollback.sql
```

### Daily Development Commands

```bash
npm run dev      # Express API + Vite frontend on http://localhost:3000
npm run lint     # TypeScript type-check across src/, backend/, tests/
npm test         # Run unit & API integration tests via tsx --test
npm run build    # Build production frontend bundle into dist/
```
