# TradeSmart AI — Production Deployment Guide (Phase 13)

Last updated: `2026-12-12`

## 1. Architecture & Target Topology

TradeSmart AI runs as a **single-origin Node.js 22 + Express 4 full-stack application** (`server.ts`) serving both the `/api/v1/*` REST API and the pre-built React/Vite production bundle (`dist/`). Separating static assets onto a CDN in front of the Node origin is supported, provided CORS and `HttpOnly` refresh cookie rules remain properly aligned.

Recommended Managed Infrastructure Stack:
- **Compute / Container Platform**: Render Web Service (`render.yaml`), Railway, Fly.io, or AWS ECS/Fargate using the root multi-stage [`Dockerfile`](./Dockerfile).
- **Database**: Managed PostgreSQL 15+ (Render Managed PostgreSQL, Neon, AWS RDS, or Supabase Postgres) with TLS (`DB_SSL_MODE=require`).
- **Cache & Distributed Rate Limiting**: Managed Redis 7+ (Upstash TLS `rediss://` or Render Key-Value / Redis) with `maxmemory-policy allkeys-lru`.
- **CI/CD**: GitHub Actions ([`.github/workflows/ci-cd.yml`](./.github/workflows/ci-cd.yml)) enforcing typecheck, migration SQL verification, unit/integration/security/load tests, bundle secret scanning, dependency audit, Playwright E2E checks, and a manual approval gate on `production`.

---

## 2. External Service Tiers & Prerequisites

| Dependency | Free / Sandbox Tier Available? | Production Requirement | Degraded / Unconfigured Behavior |
| --- | --- | --- | --- |
| **PostgreSQL (`DATABASE_URL`)** | Free tier available on Neon / Render / Supabase (limited storage/sleep limits) | Paid managed PostgreSQL with automated backups & TLS | Returns `503 DATABASE_NOT_CONFIGURED`; startup fails closed in production |
| **Redis (`REDIS_URL`)** | Free tier available on Upstash / Render | Managed TLS Redis (`rediss://`) for multi-replica rate limits & shared cache | Gracefully degrades to bounded per-instance memory cache (`Degraded`) |
| **NSE/BSE Market Data Feed** | Limited developer tiers (e.g., TwelveData free tier with rate/symbol limits; broker APIs require funded developer/partner agreements) | Licensed exchange redistribution plan (NSE DotEx / BSE / authorized vendor) | Returns `503 PROVIDER_NOT_CONFIGURED`; mock feeds strictly blocked in production |
| **Gemini AI (`GEMINI_API_KEY`)** | Free tier available (strict RPM/TPM limits) | Paid Gemini API tier for reliable multi-user quotas | AI routes return `503 AI_PROVIDER_NOT_CONFIGURED`; deterministic engines continue |
| **Payment Gateway (`PAYMENT_PROVIDER`)** | Razorpay Test Mode / Cashfree Sandbox (free) | Live merchant KYC + approved Razorpay or Cashfree account (`INR` SaaS fees only) | Checkout fails closed with `503 PAYMENT_GATEWAY_NOT_CONFIGURED` |
| **Transactional Email (`SMTP_*`)** | Free sandbox tiers (Resend / Mailtrap / Brevo) | Verified production domain SPF/DKIM/DMARC SMTP provider | Reset/verify email requests return `503 EMAIL_PROVIDER_NOT_CONFIGURED` |
| **WhatsApp (`WHATSAPP_*`)** | Meta Developer Sandbox (limited test numbers) | Verified Meta Business Manager + approved notification templates | WhatsApp routes return `503 WHATSAPP_NOT_CONFIGURED` |

---

## 3. Environment Separation (`development` vs `staging` vs `production`)

1. **Development (`NODE_ENV=development`)**:
   - Local Vite middleware + Express on port `3000`.
   - Localhost external URLs permitted for local testing.
   - `MARKET_DATA_ALLOW_MOCK_ENDPOINTS=false` by default (opt-in only for offline UI testing).
2. **Staging (`NODE_ENV=production` on isolated staging domain)**:
   - Uses staging PostgreSQL, staging Redis, Razorpay Test Mode / Cashfree Sandbox, and non-production secrets.
   - `COMPLIANCE_GATE_ENABLED=true` recommended to test gate enforcement before toggling launch flags.
3. **Production (`NODE_ENV=production`)**:
   - `assertProductionStartupConfig()` in `server.ts` aborts startup immediately if any of the following fail:
     - `JWT_ACCESS_SECRET` or `JWT_REFRESH_SECRET` missing, `< 32` characters, or identical.
     - `DATABASE_URL` missing.
     - `CORS_ALLOWED_ORIGINS` contains `*`.
     - `MARKET_DATA_ALLOW_MOCK_ENDPOINTS=true` or `MARKET_DATA_PROVIDER=mock-deterministic`.
     - `PAYMENT_PROVIDER` selected without complete API keys + webhook secret.
     - Any external service base URL resolves to loopback, RFC1918 private IPs, or cloud metadata endpoints (`169.254.169.254`, etc.).

Run the pre-flight production validator locally or in CI:
```bash
npm run validate:prod -- --ci     # CI baseline validation
NODE_ENV=production npm run validate:prod   # Strict validation against active env vars
```

---

## 4. Database Migration, Backup & Rollback Procedures

### Verify Migration Integrity (Before Deploying)
```bash
npm run db:verify
```
Verifies sequential `0000_`–`0006_` SQL migrations, paired `*_rollback.sql` scripts, SHA-256 checksums, and absence of destructive `DROP TABLE` / `TRUNCATE` statements in forward migrations.

### Apply Forward Migrations
```bash
npm run db:migrate
```
Applies pending `drizzle/*.sql` migrations transactionally and records applied versions in `schema_migrations`.

### Backup Before Schema Upgrades (`pg_dump`)
```bash
pg_dump "$DATABASE_URL" --format=custom --no-owner --no-privileges \
  --file="backups/tradesmart_$(date -u +%Y%m%dT%H%M%SZ).dump"
```

### Restore Backup (`pg_restore`)
```bash
pg_restore --clean --if-exists --no-owner --no-privileges \
  --dbname="$DATABASE_URL" backups/tradesmart_<TIMESTAMP>.dump
```

### Targeted Phase Rollback (Emergency Only)
Apply rollback scripts strictly in reverse order (`0006` down to `0000`) **only after verifying backup snapshots**:
```bash
psql "$DATABASE_URL" -f drizzle/0006_phase12_rollback.sql
```

---

## 5. Docker & Render Deployment

### Build & Run Production Container Locally
```bash
docker build -t tradesmart-ai:prod .
docker run --rm -p 3000:3000 --env-file .env.production tradesmart-ai:prod
```

### Render Blueprint (`render.yaml`)
1. Connect repository to Render Blueprints (`render.yaml`).
2. Populate all `sync: false` secrets in the Render dashboard (`APP_ORIGIN`, `CORS_ALLOWED_ORIGINS`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `MARKET_DATA_PROVIDER`, vendor keys, `PAYMENT_PROVIDER`, payment secrets, and Grievance Officer variables).
3. Render runs `npm run db:migrate` as `preDeployCommand` and monitors `/api/v1/health`.

---

## 6. Graceful Shutdown & Process Timeouts

`server.ts` enforces:
- `keepAliveTimeout = 65_000 ms`, `headersTimeout = 66_000 ms`, `requestTimeout = 30_000 ms` (compatible with cloud reverse proxies/ALBs).
- `SIGINT` / `SIGTERM` traps stop new TCP connections via `httpServer.close()`, flush report schedulers, close `ioredis` connections, drain the `pg` pool (`statement_timeout = 15s`, `query_timeout = 15s`), and force-exit cleanly if connections hang beyond `10s`.
