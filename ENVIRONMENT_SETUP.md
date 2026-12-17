# TradeSmart AI — Environment Setup Guide

## 1. Prerequisites
- **Node.js `>= 20`** (verified `v22.23.5`) and **npm `>= 10`** (verified `10.9.9`)
- **PostgreSQL `>= 15`** (Phase 3+ persistence)
- **Redis `>= 7`** (Phase 12 distributed caching & rate limiting; gracefully degrades to local memory when `REDIS_URL` is absent)

---

## 2. Environment Variables

Copy `.env.example` to `.env` for local development (never commit `.env` or real secrets):

```bash
cp .env.example .env
```

### Key Configuration Groups
- **Server & Security**: `NODE_ENV`, `PORT` (`3000`), `APP_URL`, `APP_ORIGIN`, `CORS_ALLOWED_ORIGINS`, `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX_REQUESTS`.
- **PostgreSQL Persistence (Phase 4–12)**: `DATABASE_URL`, `DB_POOL_MAX`, `DB_SSL_MODE` (`disable | prefer | require`).
- **Redis Distributed Cache & Rate Limiting (Phase 12)**: `REDIS_URL` (`redis://` or `rediss://`), `REDIS_ENABLED` (`true`/`false`), `REDIS_CONNECT_TIMEOUT_MS`, `REDIS_DEFAULT_TTL_SECONDS`, `REDIS_KEY_PREFIX`.
- **Angel One SmartAPI personal local connection (Phase 14)**:
  - `ANGELONE_USER_CONNECTIONS_ENABLED=true` enables encrypted per-user API key/client-code storage and requires `ANGELONE_CREDENTIAL_ENCRYPTION_KEY` (32 bytes as 64 hex characters or canonical base64).
  - `ANGELONE_PERSONAL_LOCAL_MODE=true` permits local-only SmartAPI login from loopback requests during development; do not enable in production or expose the local server through a tunnel/reverse proxy.
  - `ANGELONE_CLIENT_LOCAL_IP`, `ANGELONE_CLIENT_PUBLIC_IP`, and `ANGELONE_MAC_ADDRESS` must match the machine/network values registered with Angel One.
  - Save the API key and client code through the authenticated in-app connection form. Enter PIN/TOTP only in the login form; never put PIN/TOTP or broker tokens in `.env`.
  - WebSocket V2 handshake uses the raw JWT in `Authorization` (not `Bearer <JWT>`); REST market-data requests use their documented bearer authorization header.
- **Authentication & Sessions (Phase 4)**: `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `JWT_ACCESS_TTL_SECONDS`, `JWT_REFRESH_TTL_SECONDS`, `AUTH_COOKIE_DOMAIN`.
- **Outbound Email Boundary (Optional)**: `EMAIL_PROVIDER` (default `unconfigured`), `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`.
- **AI Intelligence (Server-Side)**: `GEMINI_API_KEY`, `GEMINI_MODEL_DEFAULT`.
- **Market Data Providers (`NSE` / `BSE` — Phase 5)**:
  - `MARKET_DATA_PROVIDER` / `MARKET_DATA_ACTIVE_PROVIDER` (`unconfigured | mock-deterministic | twelvedata-delayed | kite-connect | upstox-v2`; default is `mock-deterministic` in development but runtime HTTP routes block it unless `MARKET_DATA_ALLOW_MOCK_ENDPOINTS="true"`; production defaults to `unconfigured`).
  - `MARKET_DATA_ALLOWED_MODES` (development fallback is `MOCK,HISTORICAL`; explicitly set the modes appropriate to the configured provider; `LIVE` only with licensed credentials).
  - Resilience & Freshness: `MARKET_DATA_CACHE_TTL` (`60`), `MARKET_DATA_TIMEOUT_MS` (`8000`), `MARKET_DATA_RATE_LIMIT` (`55`), `MARKET_DATA_FRESH_THRESHOLD_SECONDS` (`60`), `MARKET_DATA_STALE_THRESHOLD_SECONDS` (`1800`).
  - Exchange Calendar: `MARKET_DATA_NSE_HOLIDAYS`, `MARKET_DATA_BSE_HOLIDAYS`, `MARKET_DATA_SPECIAL_SESSIONS`.
  - Adapter Credentials (server-side only): `TWELVEDATA_API_KEY`, `KITE_API_KEY`/`KITE_API_SECRET`/`KITE_ACCESS_TOKEN`, `UPSTOX_API_KEY`/`UPSTOX_API_SECRET`/`UPSTOX_ACCESS_TOKEN`.
### Explicit local deterministic fixtures (not live market data)

For local UI/contract testing only, the repository's deterministic provider contains fixed `NSE:TCS` and `NSE:RELIANCE` fixtures. Runtime HTTP routes fail closed for this provider unless it is explicitly enabled. In a development `.env`, set the existing keys to:

```dotenv
MARKET_DATA_ACTIVE_PROVIDER=mock-deterministic
MARKET_DATA_ALLOW_MOCK_ENDPOINTS=true
MARKET_DATA_ALLOWED_MODES=MOCK,HISTORICAL
```

Restart the server after editing `.env`. The values are always labelled `MOCK`, never `LIVE`; the fixture timestamps are fixed and may correctly display as stale. Do not enable this setting in production. Production configuration validation rejects mock market data.

- **Subscription Plans & Payment Gateway (Phase 12 — Software Fees Only)**:
  - `SUBSCRIPTION_CURRENCY` (`INR`)
  - `SUBSCRIPTION_PAID_MONTHLY_INR` / `SUBSCRIPTION_PAID_ANNUAL_INR` (leave blank until commercial pricing is finalized; never hardcoded)
  - Configurable quotas: `SUBSCRIPTION_FREE_MAX_WATCHLISTS`, `SUBSCRIPTION_FREE_MAX_SYMBOLS_PER_WATCHLIST`, `SUBSCRIPTION_FREE_MAX_ALERTS`, `SUBSCRIPTION_PAID_MAX_WATCHLISTS`, `SUBSCRIPTION_PAID_MAX_SYMBOLS_PER_WATCHLIST`, `SUBSCRIPTION_PAID_MAX_ALERTS`.
  - Payment gateway boundary: `PAYMENT_PROVIDER` / `PAYMENT_GATEWAY_PROVIDER` (`unconfigured | razorpay | cashfree`), `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `CASHFREE_CLIENT_ID`, `CASHFREE_CLIENT_SECRET`, `CASHFREE_WEBHOOK_SECRET`, `CASHFREE_ENV` (`sandbox | production`).
- **Regulatory Readiness & DPDP Privacy Controls (Phase 12)**:
  - `COMPLIANCE_GATE_ENABLED`, `LEGAL_REVIEW_COMPLETED`, `MARKET_DATA_LICENSE_VERIFIED`, `APPLICABLE_REGISTRATION_VERIFIED`, `DATA_RETENTION_DAYS`, `GRIEVANCE_OFFICER_NAME`, `GRIEVANCE_OFFICER_EMAIL`, `GRIEVANCE_OFFICER_DESIGNATION`.

---

## 3. Database Migrations & Commands

When `DATABASE_URL` points to an accessible PostgreSQL 15+ instance:

```bash
npm run db:verify             # Verify SQL migration naming, rollback pairing, and non-destructive DDL
npm run db:migrate            # Apply pending SQL migrations in drizzle/ inside atomic transactions
npm run validate:prod -- --ci # Validate production config invariants and git secret hygiene
```

To roll back the initial Phase 4 schema in a non-production database:

```bash
psql "$DATABASE_URL" -f drizzle/0000_rollback.sql
```

### Daily Development & Verification Commands

```bash
npm run dev      # Express API + Vite frontend on http://localhost:3000
npm run lint     # TypeScript type-check across src/, backend/, tests/, scripts/
npm test         # Run unit, API integration, security & concurrent load tests
npm run test:e2e # Run Playwright E2E suite (requires Playwright Chromium browser)
npm run build    # Build code-split production frontend bundle into dist/
```

See [`DEPLOYMENT_GUIDE.md`](./DEPLOYMENT_GUIDE.md) and [`PRODUCTION_CHECKLIST.md`](./PRODUCTION_CHECKLIST.md) for staging/production environment rules and backup procedures.
