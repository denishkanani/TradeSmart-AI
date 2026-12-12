# TradeSmart AI — Subscription Payment Architecture (Phase 12)

Last reviewed: `2026-12-12`

## 1. Strict Non-Custodial Business Boundary

TradeSmart AI is exclusively an **NSE & BSE Market Intelligence, Research, and Manual Portfolio Tracking Platform**.
The payment system **only collects software subscription fees** (`feeType: "PLATFORM_SUBSCRIPTION_FEE"`, currency: `"INR"`).

Explicitly prohibited and rejected by Zod schema validation (`backend/schemas/payment.schema.ts`):
- Investment deposits (`depositAmount`, `fundTransfer`)
- Investment withdrawals (`withdrawAmount`)
- Wallet balances or virtual trading cash (`walletBalance`, `virtualCash`, `tradingBalance`)
- Brokerage commissions or order execution (`orderId`, `tradeOrder`, `brokerageCommission`)
- Automated buying or selling

Payment records are never linked to `portfolios`, `portfolio_holdings`, or user investment balances.

---

## 2. Provider-Independent Adapter Architecture

Location: `backend/services/payments/`

- `payment.types.ts`: Domain contracts for checkout sessions, verified payments, webhooks, refunds, invoices, and provider capability reporting.
- `payment.interface.ts`: `SubscriptionPaymentGateway` contract implemented by every gateway adapter.
- `adapters/unconfigured-payment.adapter.ts`: Fail-closed default adapter throwing `SubscriptionGatewayError('PAYMENT_GATEWAY_NOT_CONFIGURED')` (HTTP `503`) whenever credentials are absent.
- `adapters/razorpay.adapter.ts`: Razorpay Orders (`POST https://api.razorpay.com/v1/orders`), Refunds (`POST https://api.razorpay.com/v1/payments/:id/refund`), `HMAC-SHA256` checkout verification (`order_id|payment_id`), and `HMAC-SHA256` raw-body webhook signature verification (`X-Razorpay-Signature`, timing-safe compare).
- `adapters/cashfree.adapter.ts`: Cashfree PG Orders (`POST /pg/orders`, API version `2023-08-01`), Refunds (`POST /pg/orders/:order_id/refunds`), order verification lookup (`GET /pg/orders/:order_id`), and Cashfree raw-body webhook signature verification (`x-webhook-timestamp` + raw payload `HMAC-SHA256` Base64).
- `payment.registry.ts`: Selects the configured active adapter (`razorpay`, `cashfree`, or `unconfigured`) using `AppEnvConfig.subscription` without requiring hardcoded keys.

---

## 3. Server-Side Pricing & Fail-Closed Checkout

- Monthly and annual `INR` subscription prices are read solely from environment configuration (`SUBSCRIPTION_PAID_MONTHLY_INR`, `SUBSCRIPTION_PAID_ANNUAL_INR`).
- Client payloads never supply authoritative prices or currency; client requests only choose `planCode: "PAID_MONTHLY" | "PAID_ANNUAL"` (or optional `billingCycle`) and optional `idempotencyKey`.
- If either `pricingConfigured` or gateway credentials are missing, checkout fails closed with HTTP `503` and the UI displays an honest `Unavailable / Unconfigured` state.
- If `COMPLIANCE_GATE_ENABLED=true` and any required compliance gate flag is `false`, checkout is blocked with HTTP `403 COMPLIANCE_GATE_BLOCKED`.

---

## 4. Payment, Subscription & Webhook Lifecycle

### Checkout & Verification Flow
1. Authenticated user calls `POST /api/v1/subscription/checkout` (rate-limited via `paymentCheckout` policy).
2. `PaymentService.createCheckoutSession()` validates idempotency (`(userId, idempotencyKey)`), resolves server-side price, creates provider order, persists `subscription_payments` (`PENDING`), and logs `PAYMENT_CHECKOUT_CREATED`.
3. User completes payment on the provider checkout UI (outside TradeSmart AI custody) and submits provider confirmation to `POST /api/v1/subscription/verify`.
4. `PaymentService.verifyCheckoutPayment()` verifies `HMAC-SHA256` signature / order status from provider, atomically updates `subscription_payments` (`CAPTURED`), activates/extends `subscriptions` (`PAID`, `ACTIVE`, updates `expiresAt`), generates a GST-ready invoice (`TS-INV-YYYYMMDD-XXXXXX`), and records audit logs.

### Webhook Verification & Deduplication
1. Provider posts to `POST /api/v1/webhooks/payments/:provider` (`express.raw()` / `req.rawBody` captured before JSON parsing; high-throughput `paymentWebhook` rate limiter).
2. `PaymentWebhookService` verifies raw-body HMAC signature using timing-safe comparison. Invalid signatures return HTTP `401` and log `PAYMENT_WEBHOOK_REJECTED`.
3. Provider `eventId` is deduplicated in `payment_webhook_events` (`provider, eventId` unique). Duplicate deliveries return HTTP `200` (`DUPLICATE_IGNORED`) without double-extending `expiresAt`.
4. Supported events:
   - `payment.captured` / `PAYMENT_SUCCESS_WEBHOOK`: Marks payment `CAPTURED`, activates/extends `PAID` tier, issues invoice if not already issued.
   - `payment.failed` / `PAYMENT_FAILED_WEBHOOK`: Marks payment `FAILED`, preserves existing active cycle or sets `PAST_DUE` when renewing, records failure reason.
   - `refund.processed` / `REFUND_STATUS_WEBHOOK`: Records/updates `payment_refunds` (`PROCESSED`), revokes Paid tier if full refund.

### Cancellation, Expiry & Admin Refunds
- `POST /api/v1/subscription/cancel`: Sets `autoRenew: false` and status `CANCELLED` while preserving Paid access until `expiresAt`.
- Lazy/periodic expiry check downgrades expired `subscriptions` (`expiresAt <= now`) back to `FREE` (`EXPIRED`).
- `POST /api/v1/admin/payments/:paymentId/refund` (`ADMIN` only): Executes full or partial refund through the payment adapter, records `payment_refunds`, downgrades subscription on full refund, and writes an immutable `audit_logs` entry.
- **Phase 13 Hardening**: Checkout `returnUrl` and provider base URLs (`RAZORPAY_BASE_URL`, `CASHFREE_BASE_URL`, `PAYMENT_BASE_URL`) enforce `validateExternalHttpUrl()` SSRF protection, and invalid/failed webhooks increment `MetricsCollector.webhookFailuresCount`.
