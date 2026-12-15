# TradeSmart AI — Subscription & Entitlement Model

## 1. Design Principles

1. **Zero Hardcoded Pricing**: Subscription prices are never hardcoded in TypeScript source files or React components. Monthly and annual INR prices are injected via environment variables (`SUBSCRIPTION_PAID_MONTHLY_INR`, `SUBSCRIPTION_PAID_ANNUAL_INR`). When unconfigured, the API returns `null` and `pricingConfigured: false`, and the UI renders `"Configured prior to launch"`.
2. **Strict Separation from Investment Capital**: Subscription fees pay strictly for TradeSmart AI software intelligence features (`purpose: 'PLATFORM_SUBSCRIPTION_FEE'`, `billingCategory: 'SAAS_INTELLIGENCE_SUBSCRIPTION'`).
3. **Never Paywall Safety & Legal Disclosures**: `EntitlementService.hasFeatureAccess(tier, 'essentialRiskDisclosures')` unconditionally returns `true` across all tiers.
4. **Honest Gateway Boundary**: `UnconfiguredSubscriptionPaymentAdapter` and `UnconfiguredPaymentGatewayAdapter` throw `SubscriptionGatewayError('PAYMENT_GATEWAY_NOT_CONFIGURED')` (HTTP `503`) until Razorpay or Cashfree server-side credentials and `SUBSCRIPTION_PAID_MONTHLY_INR` / `SUBSCRIPTION_PAID_ANNUAL_INR` are configured.

---

## 2. Environment & Quota Configuration

All tier limits and billing configuration are parsed in `backend/config/env.ts` and exposed cleanly via `buildSubscriptionCatalog(env)` in `backend/config/subscriptions.ts`:

| Variable | Default / Fallback | Purpose |
| --- | --- | --- |
| `SUBSCRIPTION_CURRENCY` | `INR` | Billing display currency |
| `SUBSCRIPTION_PAID_MONTHLY_INR` | `null` (unconfigured) | Optional Paid tier monthly INR price |
| `SUBSCRIPTION_PAID_ANNUAL_INR` | `null` (unconfigured) | Optional Paid tier annual INR price |
| `SUBSCRIPTION_FREE_MAX_WATCHLISTS` | `2` | Free tier max watchlists |
| `SUBSCRIPTION_FREE_MAX_SYMBOLS_PER_WATCHLIST` | `10` | Free tier max symbols per watchlist |
| `SUBSCRIPTION_FREE_MAX_ALERTS` | `3` | Free tier max active alerts |
| `SUBSCRIPTION_PAID_MAX_WATCHLISTS` | `25` | Paid tier max watchlists |
| `SUBSCRIPTION_PAID_MAX_SYMBOLS_PER_WATCHLIST` | `100` | Paid tier max symbols per watchlist |
| `SUBSCRIPTION_PAID_MAX_ALERTS` | `100` | Paid tier max active alerts |
| `PAYMENT_GATEWAY_PROVIDER` | `unconfigured` | Active payment adapter identifier |

---

## 3. Subscription Lifecycle & Billing Entities

Defined in `backend/models/entities.ts`:

- **`UserSubscriptionEntity`**: Tracks `tier` (`FREE | PAID`), `planCode`, `status` (`ACTIVE | TRIALING | PAST_DUE | CANCELLED | EXPIRED`), `billingCycle` (`NONE | MONTHLY | ANNUAL`), `startedAt`, `expiresAt`, `cancelledAt`, `autoRenew`, `gatewayProvider`, and `gatewaySubscriptionRef`.
- **`SubscriptionPaymentEntity`**: Records SaaS billing events with `purpose: 'PLATFORM_SUBSCRIPTION_FEE'`, fixed-precision string `amountInr`, `status` (`PENDING | SUCCEEDED | FAILED | REFUNDED`), and `gatewayPaymentId`.
- **`SubscriptionInvoiceEntity`**: Tracks GST/tax-ready invoice records (`invoiceNumber`, `subtotalInr`, `taxInr`, `totalInr`, `status: 'ISSUED' | 'VOID' | 'REFUNDED'`).

---

## 4. Feature Gating & Entitlement Enforcement

Backend checks use `EntitlementService` (`backend/services/subscription/entitlement.service.ts`):
- `hasFeatureAccess(tier, feature)` validates access to all 18 `PlatformFeatureKey` capabilities (`basicMarketOverview`, `advancedStockCharts`, `aiMarketIntelligence`, `advancedStockScreener`, `detailedRiskAnalysis`, `dailyMarketReports`, `whatsappNotifications`, etc.).
- `checkQuota(tier, resource, currentUsage)` returns `{ allowed, limit, remaining }` for `watchlists`, `symbolsPerWatchlist`, `alerts`, `trackedPortfolios`, `holdingsPerPortfolio`, `indicatorsPerChart`, `savedScreeners`, `screenerFilters`, and `comparisonInstruments`.

Frontend components in `src/components/subscription/SubscriptionUi.tsx` mirror this boundary:
- **`TierBadge`**: Clear `Free` / `Pro` / `Free + Pro` tier indicator (never masquerading as a status log).
- **`FeatureAccessGate`**: Renders locked upgrade previews cleanly when a Free user views Paid intelligence modules, without ever obscuring `Legal & Disclosures`.

---

## 5. API Endpoints & Server-Side Enforcement

- **`GET /api/v1/subscription/plans`** (`backend/routes/subscription.routes.ts`): Public read-only Free and Paid catalog, usage quotas, `paymentGatewayConfigured` flag, and explicit `custodyPolicy` statement.
- **`GET /api/v1/subscription/me`** (Authenticated): Reads the user's persisted `user_subscriptions` record, live usage counts (`watchlistsUsed`, `portfoliosUsed`), and effective server-enforced entitlements.
- **`PATCH /api/v1/admin/users/:userId/subscription`** (Strict `ADMIN` RBAC): Allows administrators to adjust tier, plan code, status, and expiry with full audit logging.
- Watchlist creation, watchlist symbol additions, portfolio creation, manual holding logs, saved screener creation, screener rule counts, and stock comparison counts enforce `EntitlementService.checkQuota()` directly on the backend (HTTP `403 SUBSCRIPTION_QUOTA_EXCEEDED` / `SUBSCRIPTION_TIER_REQUIRED`); frontend UI preview toggles and client headers (such as `X-Preview-Tier`) never unlock backend quotas or Paid API access.

### Phase 6 — Stock Charts & Technical Analysis Entitlements
| Capability | Free Tier | Paid Tier | Enforcement |
| --- | --- | --- | --- |
| **Chart Types** | Candlestick, Line | Candlestick, Line, Area, Bar | UI + `advancedStockCharts` entitlement |
| **Timeframes** | `15m`, `30m`, `1h`, `1D`, `1W`, `1M` (subject to active provider support) | Adds `1m`, `5m`, `4h` (subject to active provider support) | `1m` strictly server-enforced via JWT (`403 SUBSCRIPTION_TIER_REQUIRED`); guest preview switcher & spoofed headers never bypass backend checks |
| **Provider Interval Caps** | Intersected with active provider `supportedIntervals` | Intersected with active provider `supportedIntervals` | Unsupported intervals return `501 CAPABILITY_NOT_SUPPORTED` even for Paid users |
| **Technical Indicators** | SMA, EMA, RSI (max `2` active indicators per chart) | SMA, EMA, VWAP, RSI, MACD, Bollinger Bands (max `12` active indicators + custom parameter tuning) | `advancedTechnicalIndicators` & `maxIndicatorsPerChart` |
| **Drawing Tools** | Horizontal Line (session-local) | Trendline, Horizontal Line, Support/Resistance (session-local) | Client workspace tool controls |
| **Risk Disclosures & Provenance** | Always Free | Always Free | Never paywalled (`essentialRiskDisclosures = true`) |

### Phase 7 — Stock Screener, Comparison & Watchlist Intelligence Entitlements
| Capability | Free Tier | Paid Tier | Enforcement |
| --- | --- | --- | --- |
| **Market Filters** | Up to `2` active filters (`maxScreenerFilters`) | Up to `12` active filters (`maxScreenerFilters`) | Server-enforced on `POST /api/v1/screener/run` & `/saved` (`403`) |
| **Technical & Fundamental Filters** | Locked (Paid preview & upgrade explanation) | Full access (Fundamental filters require connected fundamental feed) | Server-enforced per rule (`requiredTier: 'PAID'`) via JWT + DB tier |
| **Saved Custom Screens** | Up to `2` (`maxSavedScreeners`) | Up to `25` (`maxSavedScreeners`) | Server-enforced on `POST /api/v1/screener/saved` (`403 SUBSCRIPTION_QUOTA_EXCEEDED`) |
| **Stock Comparison** | Up to `2` stocks side-by-side (`maxComparisonInstruments`) | Up to `5` stocks side-by-side (`maxComparisonInstruments`) | Server-enforced on `POST /api/v1/stocks/compare` & `/watchlists/:id/compare` |
| **Watchlist Search, Sorting & Notes** | Full access within Free watchlist limits (`2` lists, `10` symbols each) | Full access within Paid watchlist limits (`25` lists, `100` symbols each) | Server-enforced IDOR ownership & quota checks |
| **Risk Disclosures & Provenance** | Always Free | Always Free | Never paywalled (`essentialRiskDisclosures = true`) |


---

## 6. Cancellation & Refund Model

- **Cancellation**: Users may cancel auto-renewal at any time; Paid tier access remains active until `expiresAt`, after which the account transitions gracefully to `FREE` without deleting manually tracked portfolio records or watchlists (excess items above Free limits enter read-only preservation until trimmed or re-subscribed).
- **Refunds**: Governed by `SubscriptionGatewayAdapter.issueRefund(gatewayPaymentId, amountInr, reason)` and published pre-checkout on `Legal & Disclosures`.

---

## 7. AI Market Intelligence Quotas & Cost Controls (Phase 8)

All AI capabilities are enforced strictly server-side from verified user subscriptions (`backend/config/subscriptions.ts`, `backend/services/subscription/entitlement.service.ts`)—client-sent tier headers or preview toggles are ignored:

| AI Capability | Free Tier | Paid Tier | Configuration Variable |
| --- | --- | --- | --- |
| **Daily Market Summary & Market Trends** | Included (cached) | Included (cached) | `AI_CACHE_TTL_SECONDS` |
| **Deterministic Intelligence Feed** | Included | Included | — |
| **Stock Research Depth** | `BASIC` only (`DETAILED` returns `403`) | `BASIC` & `DETAILED` | Server entitlement gate (`detailedStockAnalysis`) |
| **Daily AI Stock Research Requests** | Default `5 / day` | Default `100 / day` | `AI_FREE_DAILY_REQUESTS`, `AI_PAID_DAILY_REQUESTS` |
| **Saved AI Research History Retention** | Default `10` reports | Default `200` reports | `AI_FREE_HISTORY_LIMIT`, `AI_PAID_HISTORY_LIMIT` |
| **Token & Timeout Safeguards** | Server-bounded | Server-bounded | `AI_TIMEOUT_MS`, `AI_MAX_RETRIES`, `AI_MAX_INPUT_TOKENS`, `AI_MAX_OUTPUT_TOKENS` |
| **Non-Advisory Disclosures & Evidence Sources** | Always Free | Always Free | Non-paywalled invariant |

---

## 8. Advanced Risk Analysis Entitlements & Quotas (Phase 9)

Risk Analysis capabilities (`/api/v1/risk/*`, `#/risk-analysis`) follow strict server-side subscription enforcement (`backend/config/subscriptions.ts`, `backend/services/subscription/entitlement.service.ts`)—client tier headers or query overrides are ignored:

| Risk Capability | Free Tier | Paid Tier | Configuration Variable / Gate |
| --- | --- | --- | --- |
| **Individual Stock Risk Analysis** | Included (up to `90`-day lookback) | Included (up to `365`-day lookback) | `maxRiskLookbackDays` |
| **Portfolio Exposure & Concentration Analysis** | Basic exposure & HHI (`BASIC`) | Full exposure, historical risk & deep metrics (`DETAILED`) | `detailedRiskAnalysis` |
| **Multi-Stock Correlation Matrix & Clusters** | Locked (`403 ENTITLEMENT_REQUIRED`) | Included (up to `maxComparisonInstruments` stocks) | `detailedRiskAnalysis` |
| **Hypothetical Scenario Stress Testing** | Up to `3` shocks per scenario | Up to `25` shocks per scenario | `maxScenarioShocks` |
| **Saved Risk Report History** | Default `10` reports | Default `200` reports | `RISK_FREE_HISTORY_LIMIT`, `RISK_PAID_HISTORY_LIMIT` |
| **Optional AI Risk Explanation** | Shares user AI daily quota (`BASIC`) | Shares user AI daily quota (`DETAILED`) | `AI_FREE_DAILY_REQUESTS`, `AI_PAID_DAILY_REQUESTS` |
| **Methodology, Thresholds & Hypothetical Banners** | Always Free | Always Free | Non-paywalled invariant |

---

## 9. Portfolio Intelligence Entitlements & Quotas (Phase 10)

Portfolio Intelligence endpoints (`/api/v1/portfolios/*`, `#/portfolio`) enforce tier limits strictly server-side from verified database subscriptions (`backend/config/subscriptions.ts`, `backend/services/subscription/entitlement.service.ts`):

| Portfolio Intelligence Capability | Free Tier | Paid Tier | Configuration Variable / Gate |
| --- | --- | --- | --- |
| **Tracked Portfolios** | Up to `1` (`maxTrackedPortfolios`) | Up to `20` (`maxTrackedPortfolios`) | `PORTFOLIO_FREE_MAX_PORTFOLIOS`, `PORTFOLIO_PAID_MAX_PORTFOLIOS` |
| **Manual Holdings per Portfolio** | Up to `25` (`maxHoldingsPerPortfolio`) | Up to `500` (`maxHoldingsPerPortfolio`) | `PORTFOLIO_FREE_MAX_HOLDINGS`, `PORTFOLIO_PAID_MAX_HOLDINGS` |
| **Non-Executable Transaction Ledger Records** | Up to `50` per portfolio | Up to `5000` per portfolio | `PORTFOLIO_FREE_MAX_TRANSACTIONS`, `PORTFOLIO_PAID_MAX_TRANSACTIONS` |
| **Performance Lookback Windows** | `1M`, `3M` | `1M`, `3M`, `6M`, `1Y`, `ALL` | `advancedPortfolioAnalytics` (`403 FEATURE_TIER_RESTRICTED`) |
| **Benchmark Comparison (`NIFTY 50` / `SENSEX` / `BANK NIFTY`)** | Locked (`403 FEATURE_TIER_RESTRICTED`) | Included | `benchmarkComparison` |
| **Informational Alert Rules per Portfolio** | Up to `3` | Up to `50` | `PORTFOLIO_FREE_MAX_ALERTS`, `PORTFOLIO_PAID_MAX_ALERTS` |
| **Optional AI Portfolio Explanation** | Shares user AI daily quota | Shares user AI daily quota | `AI_FREE_DAILY_REQUESTS`, `AI_PAID_DAILY_REQUESTS` |
| **Non-Custodial Disclosures & Valuation Warnings** | Always Free | Always Free | Non-paywalled invariant |

---

## 10. Daily Market Reports & WhatsApp Notification Boundaries (Phase 11)

A **Paid subscription** unlocks higher historical report retention, deep report sections, and eligibility to opt into WhatsApp delivery, **never** automatic WhatsApp messaging consent.

| Report / Notification Capability | Free Tier | Paid Tier | Server Enforcement & Consent Rule |
| --- | --- | --- | --- |
| **Latest Daily Market Report** | Summary & mandatory disclosures | Full Sections A–F & AI narrative summary | Free users receive concise overview without paywalling disclosures (`basicReportProjection`) |
| **Report Archive History** | Default `5` reports | Default `90` reports | `REPORT_FREE_HISTORY_LIMIT`, `REPORT_PAID_HISTORY_LIMIT` |
| **JSON / CSV Report Export** | Allowed (projected view) | Allowed (full verified dataset) | Formula-safe CSV headers + provenance metadata |
| **In-App Informational Notifications** | Included | Included | User-controlled preferences (`inAppEnabled`) |
| **WhatsApp Intelligence Alerts & Digests** | Locked (`403 SUBSCRIPTION_TIER_REQUIRED`) | Eligible **only after explicit OTP + opt-in consent** | Paid status NEVER sets `whatsappEnabled = true`; requires verified phone + explicit consent + `APPROVED` template |
| **Risk Disclosures & Opt-Out (`STOP`)** | Always Free | Always Free | Unconditional opt-out & phone deletion supported via API & inbound WhatsApp `STOP` |

---

## 11. Subscription Checkout, Webhooks, Invoices & Compliance Gate (Phase 12)

- **Gateway Selection**: Configured via `PAYMENT_PROVIDER` / `PAYMENT_GATEWAY_PROVIDER` (`unconfigured | razorpay | cashfree`). Never accepts client-supplied prices or custody/wallet fields (`400 NON_CUSTODIAL_POLICY_VIOLATION`).
- **Checkout & Verification**:
  - `POST /api/v1/subscription/checkout`: Creates idempotent server-priced order for `PAID_MONTHLY` or `PAID_ANNUAL` (requires `billingConsentAccepted: true` when compliance gate applies; blocked with `403 COMPLIANCE_GATE_BLOCKED` when `COMPLIANCE_GATE_ENABLED=true` and pre-launch compliance flags are incomplete).
  - `POST /api/v1/subscription/verify`: Verifies HMAC-SHA256 provider signature/order settlement, activates/extends `PAID` tier, and generates a `TS-INV-...` invoice (`GET /api/v1/subscription/payments`, `GET /api/v1/subscription/invoices`).
  - `POST /api/v1/subscription/cancel`: Disables `autoRenew` (`CANCELLED`) while preserving Paid access until `expiresAt`.
- **Webhooks & Admin Refunds**:
  - `POST /api/v1/webhooks/payments/:provider`: Validates timing-safe HMAC signatures over raw request bytes, deduplicates `payment_webhook_events`, and reconciles captures, failures, and refunds.
  - `POST /api/v1/admin/payments/:paymentId/refund` (`ADMIN` only): Processes full/partial refunds via the active gateway adapter, writes `payment_refunds` + `audit_logs`, and downgrades full refunds to `FREE`.

