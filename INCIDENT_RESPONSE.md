# TradeSmart AI — Security, Payment & Infrastructure Incident Response Runbook (Phase 12)

Last reviewed: `2026-12-12`

## 1. Severity Classification

| Severity | Examples | Initial Response SLA |
| --- | --- | --- |
| **SEV-1 (Critical)** | Credential/JWT secret exposure, suspected DB breach/DPDP data leak, unauthorized subscription privilege escalation, unverified webhook bypass | Immediate (< 15 min) |
| **SEV-2 (High)** | Payment gateway outage (`503`), webhook signature failures breaking activations, PostgreSQL unavailable, widespread rate-limiter lockouts | < 30 min |
| **SEV-3 (Medium)** | Redis disconnected (platform auto-degraded to local memory fallback), elevated 4xx/5xx from market data vendor | < 2 hours |

---

## 2. Playbook A — Credential / JWT / Webhook Secret Exposure

1. **Rotate compromised secrets immediately**:
   - Rotate `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` (invalidates existing refresh/access sessions).
   - Rotate `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, or `CASHFREE_CLIENT_SECRET` / `CASHFREE_WEBHOOK_SECRET` in the provider dashboard and deployment secret manager.
   - Rotate `REDIS_URL` password and `DATABASE_URL` credentials if infrastructure access was exposed.
2. **Revoke active sessions**: Clear/revoke `user_sessions` rows and require user re-authentication.
3. **Audit forensic logs**: Query `audit_logs` (`ADMIN /api/v1/admin/audit-logs`) and `payment_webhook_events` for anomalous `ADMIN` mutations, refunds, or unverified requests.
4. **DPDP Breach Assessment**: Evaluate affected user records per DPDP Rules 2025 timeline (72-hour initial intimation requirements to Data Protection Board of India & affected Data Principals where personal data breach is confirmed) and notify `GRIEVANCE_OFFICER_EMAIL`.

---

## 3. Playbook B — Payment Webhook Outage or Signature Mismatch

1. **Inspect Admin Monitoring (`/api/v1/admin/webhooks/payments` & `/api/v1/admin/payments`)**:
   - Verify whether webhooks are arriving with `REJECTED_SIGNATURE` (check recent secret rotation or proxy altering raw body bytes) vs `FAILED` processing errors.
2. **Verify Raw-Body Preservation**:
   - Ensure reverse proxy / Express middleware does not re-serialize JSON prior to `express.raw()` / `req.rawBody` capture on `/api/v1/webhooks/payments/:provider`.
3. **Manual Reconciliation / Refund**:
   - Users whose browser verification succeeded can already activate via `POST /api/v1/subscription/verify` (HMAC-protected).
   - For duplicate charges or disputed captures verified in provider dashboard, an authenticated `ADMIN` issues a full/partial refund via `POST /api/v1/admin/payments/:paymentId/refund`, which logs an immutable audit event and downgrades entitlement on full refund.

---

## 4. Playbook C — Redis Failover / Degraded Cache Mode

1. **Confirm current state**: Inspect `GET /api/v1/health` (`components.redis`) or `Admin Monitoring` -> `Redis & Rate Limiting Telemetry`.
2. **Expected behavior during outage**:
   - `DistributedCacheService` switches to `Degraded` using local bounded `MemoryCacheAdapter` rather than taking down API endpoints.
   - Rate limiters continue operating per-instance; note that multi-instance limits become node-local until Redis returns.
3. **Recovery**:
   - Restore Redis connectivity / TLS certificates / ACL credentials.
   - `DistributedCacheService.ping()` automatically restores `Operational` state without requiring an API restart.

---

## 5. Playbook D — Regulatory / Compliance Freeze

If counsel identifies a licensing or disclosure blocker prior to or during production:
1. Set `COMPLIANCE_GATE_ENABLED=true` and flip the blocking env flag (`LEGAL_REVIEW_COMPLETED=false`, `MARKET_DATA_LICENSE_VERIFIED=false`, or `APPLICABLE_REGISTRATION_VERIFIED=false`).
2. Commercial paid checkout and gated AI commercial intelligence immediately fail closed with HTTP `403 COMPLIANCE_GATE_BLOCKED` while Free legal disclosures, data export (`GET /api/v1/users/me/export`), and account deletion (`DELETE /api/v1/users/me`) remain fully functional.

---

## 6. Playbook E — Observability Alerts & Database Rollback

1. **Automated Threshold Alerts (`GET /api/v1/health` & `/api/v1/admin/monitoring/overview`)**:
   - `observability.alerts.highErrorRate5xx` (`> 5%` on >= 20 requests)
   - `observability.alerts.highLatencyP95` (`p95 > 1000ms` on >= 20 samples)
   - `observability.alerts.authFailureSpike` (`>= 25` auth failures)
   - `observability.alerts.webhookFailureDetected` / `marketDataFailureDetected`
2. **PostgreSQL Corruption or Bad Schema Migration**:
   - Verify backups and run `npm run db:verify`.
   - Restore latest `pg_dump` snapshot via `pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$DATABASE_URL" backups/<dump>` or execute paired `drizzle/*_rollback.sql` scripts in strict reverse order.
