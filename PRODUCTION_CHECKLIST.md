# TradeSmart AI — Production Readiness & Go-Live Checklist (Phase 13)

Last updated: `2026-12-12`

> **Mandatory Note**: Do **not** switch `COMPLIANCE_GATE_ENABLED=false` or announce commercial public availability until **every** applicable item below has verified sign-off.

---

## 1. Non-Custodial Compliance & Business Model Verification
- [x] Payment endpoints accept `PLATFORM_SUBSCRIPTION_FEE` (`INR`) only; investment deposits, wallets, withdrawals, and brokerage order fields fail validation (`400`).
- [x] Manual portfolio tracking tables remain strictly isolated from payment and billing schemas.
- [x] Risk disclosures, market data provenance labels, and non-advisory disclaimers remain non-paywalled (`#/legal-trust`).
- [ ] **External Sign-off Required**: Qualified Indian securities counsel sign-off confirming SEBI IA / RA / Finfluencer non-advisory compliance (`LEGAL_REVIEW_COMPLETED=true`).
- [ ] **External Sign-off Required**: Applicable corporate/tax/GST registration & fintech regulatory verification (`APPLICABLE_REGISTRATION_VERIFIED=true`).
- [ ] **External Sign-off Required**: Commercial NSE/BSE or authorized vendor redistribution license verified (`MARKET_DATA_LICENSE_VERIFIED=true`).

---

## 2. Secrets, Environment & Startup Validation
- [ ] `NODE_ENV=production` configured in host runtime.
- [ ] `JWT_ACCESS_SECRET` (>= 32 chars, cryptographically random) and distinct `JWT_REFRESH_SECRET` (>= 32 chars) stored in secret manager (never `.env` in git).
- [ ] `APP_ORIGIN` and `CORS_ALLOWED_ORIGINS` set exclusively to production HTTPS origins (zero `*` wildcards).
- [ ] `MARKET_DATA_ALLOW_MOCK_ENDPOINTS=false` and `MARKET_DATA_PROVIDER` set to a verified licensed provider.
- [ ] `GRIEVANCE_OFFICER_NAME` and `GRIEVANCE_OFFICER_EMAIL` populated for DPDP Act 2023 compliance.
- [ ] `npm run validate:prod` passes cleanly against production environment variables.

---

## 3. Database, Cache & Backups
- [ ] Managed PostgreSQL 15+ provisioned with TLS (`DB_SSL_MODE=require`) and `DATABASE_URL` configured.
- [ ] Automated daily PostgreSQL snapshots + point-in-time recovery (PITR) enabled; test `pg_dump` / `pg_restore` verified.
- [ ] `npm run db:verify` and `npm run db:migrate` completed cleanly.
- [ ] Managed Redis 7+ (`rediss://`) provisioned so distributed rate limits and market caches hold across all API replicas (`GET /api/v1/health` shows `redisCache: "Operational"`).

---

## 4. Security Hardening & Vulnerability Gates
- [x] Security headers active (`X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`, `Permissions-Policy`, `X-DNS-Prefetch-Control: off`, `Cross-Origin-Resource-Policy: same-site`, `Content-Security-Policy`, and `Strict-Transport-Security` on HTTPS).
- [x] `HttpOnly; Secure; SameSite=None; Partitioned` refresh cookies enforced on HTTPS/production hosts.
- [x] SSRF URL validation blocks private/loopback/IPv4-mapped IPv6/cloud-metadata hosts on external provider URLs and `returnUrl`.
- [x] Sensitive query tokens, database connection passwords, and Bearer headers redacted from HTTP access logs and unhandled error logs.
- [ ] Resolve or explicitly accept transitive advisory on `esbuild <=0.24.2` (`drizzle-kit` dev/CLI dependency; runtime server does not invoke `esbuild` dev server).
- [ ] Run Playwright E2E & responsive suite (`npx playwright install --with-deps chromium && npm run test:e2e`) in CI/CD or staging with real Chromium installed.

---

## 5. Observability, Alerting & Incident Readiness
- [x] `/api/v1/health` and `/api/v1/admin/monitoring/overview` expose latency (`avg`, `p95`, `max`), `4xx`/`5xx` error rates, auth/webhook/market-data failure counts, and memory RSS/heap metrics.
- [ ] Configure external uptime monitor (e.g., BetterStack / Pingdom / CloudWatch) polling `GET /api/v1/health` every 60s.
- [ ] Configure log shipping and alerts for `alerts.highErrorRate5xx`, `alerts.highLatencyP95`, `alerts.authFailureSpike`, `alerts.webhookFailureDetected`, and `alerts.marketDataFailureDetected`.
- [ ] Review [`INCIDENT_RESPONSE.md`](./INCIDENT_RESPONSE.md) with on-call owners.
