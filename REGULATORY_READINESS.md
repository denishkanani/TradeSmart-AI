# TradeSmart AI — Indian Regulatory Readiness & Compliance Gate (Phase 12)

Last verification check date: **`2026-12-12`**

> **CRITICAL DISCLAIMER**: TradeSmart AI is a software architecture & research intelligence platform. Nothing in this codebase or documentation constitutes legal advice or claims regulatory registration/approval. Commercial launch in India requires formal sign-off by qualified Indian securities, fintech, and privacy counsel.

---

## 1. Regulatory Landscape Verified (`2026-12-12`)

### A. SEBI (Investment Advisers / Research Analysts / Finfluencer Rules)
- **Applicable Regulations**: SEBI (Investment Advisers) Regulations, 2013 & SEBI (Research Analysts) Regulations, 2014 (amended 2024–2026, including RAASB supervision and Most Important Terms and Conditions / MITC disclosures), plus SEBI's circulars restricting association between regulated entities and unregistered persons providing investment advice/claims.
- **Platform Boundary**: TradeSmart AI is positioned strictly as an educational & quantitative market intelligence and manual portfolio tracking tool—NOT a SEBI-registered Investment Adviser (IA), Research Analyst (RA), Portfolio Manager (PMS), or Stock Broker.
- **Technical Controls Implemented**:
  - Zero custody, zero order execution, zero automated buy/sell signals, zero guaranteed-return claims.
  - AI guardrails (`backend/services/ai/ai.guardrails.ts`) strip/refuse personalized suitability advice and return-guarantee claims.
  - Permanent, non-paywalled legal disclosures (`LegalDisclosuresPage.tsx` & `/api/v1/compliance/readiness`).

### B. NSE & BSE Market Data Licensing
- **Exchange Authorities**: NSE Data & Analytics Ltd (DotEx) and BSE Domestic Data Services.
- **Requirement**: Live/real-time redistribution, delayed web display, historical EOD redistribution, and derivative feeds require explicit commercial vendor/exchange agreements and attribution.
- **Technical Controls Implemented**:
  - Every quote, chart bar, index reading, and report carries `MarketDataProvenance` (`provider`, `feedMode`, `freshness`, `disclaimer`) enforced by `assertProvenanceIntegrity()`.
  - `UnconfiguredMarketDataProvider` blocks fabricated prices when no licensed provider is configured.

### C. RBI Payment Aggregation, Tokenization & E-Mandate Framework
- **Applicable Framework**: RBI Master Directions on Payment Aggregators & Payment Gateways and RBI Digital Payments E-mandate Framework (including 2026 recurring mandate updates `RBI/DPSS/2026-27/396` and NPCI UPI AutoPay caps/AFA rules).
- **Platform Boundary**: TradeSmart AI does **not** store raw card PAN/CVV or act as a payment aggregator/wallet. All `INR` SaaS subscription collection runs strictly through licensed Indian payment gateways (Razorpay / Cashfree) for `PLATFORM_SUBSCRIPTION_FEE` only.

### D. Digital Personal Data Protection Act, 2023 (DPDP Act) & DPDP Rules, 2025
- **Applicable Law**: DPDP Act, 2023 and DPDP Rules, 2025 (MeitY `G.S.R. 846(E)`).
- **Technical Controls Implemented (`backend/services/compliance/` & `user.routes.ts`)**:
  - **Itemized Consent Ledger (`user_consents`)**: Records granular opt-in/withdrawal timestamps, version, IP hash, and user-agent for `TERMS_OF_SERVICE`, `PRIVACY_POLICY`, `RISK_DISCLOSURE`, `SUBSCRIPTION_BILLING`, `AI_PROCESSING`, `ANALYTICS`, and `WHATSAPP_ALERTS`.
  - **Right to Access / Portability (`GET /api/v1/users/me/export`)**: Authenticated JSON download of user profile, consents, watchlists, manual portfolios, subscriptions, payments, and invoices (never exposing password hashes or secrets).
  - **Right to Erasure (`DELETE /api/v1/users/me`)**: Two-step confirmation (`confirmationText: "DELETE MY ACCOUNT"` + current password verification) executes transactional account deletion, session revocation, and audit logging.
  - **Retention & Grievance Officer**: Configurable via `DATA_RETENTION_DAYS`, `GRIEVANCE_OFFICER_NAME`, `GRIEVANCE_OFFICER_EMAIL`, and `GRIEVANCE_OFFICER_DESIGNATION`.

---

## 2. Pre-Launch Compliance Gate Matrix

Implemented in `backend/services/compliance/compliance.service.ts` and exposed at `GET /api/v1/compliance/readiness` and `GET /api/v1/admin/compliance`:

| Check ID | Env Control | Default (`safe`) | Effect When Incomplete & `COMPLIANCE_GATE_ENABLED=true` |
| --- | --- | --- | --- |
| `LEGAL_COUNSEL_REVIEW` | `LEGAL_REVIEW_COMPLETED=true` | `false` | Blocks live paid checkout & commercial launch status |
| `MARKET_DATA_LICENSING` | `MARKET_DATA_LICENSE_VERIFIED=true` | `false` | Flags commercial redistribution readiness incomplete |
| `APPLICABLE_REGISTRATIONS` | `APPLICABLE_REGISTRATION_VERIFIED=true` | `false` | Blocks paid checkout & gated commercial intelligence |
| `PAYMENT_GATEWAY_CONFIGURED` | Razorpay/Cashfree keys + prices set | `false` | Checkout returns HTTP `503` |
| `GRIEVANCE_OFFICER_DESIGNATED` | `GRIEVANCE_OFFICER_NAME` + `EMAIL` | Set in `.env.example` placeholder | Exposed on Legal & Disclosures page |
| `NON_CUSTODIAL_BOUNDARY` | Enforced in Zod + DB schemas | Always `true` | Rejects deposits/wallets/orders at API boundary |

When `COMPLIANCE_GATE_ENABLED=true` and any required compliance check fails, `POST /api/v1/subscription/checkout`, `POST /api/v1/subscription/verify`, and gated commercial AI routes return HTTP `403 COMPLIANCE_GATE_BLOCKED`.

See [`PRODUCTION_CHECKLIST.md`](./PRODUCTION_CHECKLIST.md) for the complete pre-launch engineering, security, backup, and regulatory sign-off checklist.
