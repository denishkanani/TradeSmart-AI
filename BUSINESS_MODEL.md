# TradeSmart AI — Business Model & Non-Custodial Product Architecture

## 1. Core Product Identity

**TradeSmart AI** is an Indian **Stock Market Intelligence, Research, Investment Insights, and Portfolio Tracking Platform** focused on **NSE** and **BSE**.

TradeSmart AI is explicitly **NOT**:
- A stock brokerage or trading member
- A bank or deposit-taking institution
- A digital wallet or payment escrow
- A fund custodian or wealth-management execution intermediary
- A paper-trading broker or automated order-routing engine

Users independently hold and manage their investment capital in their own bank accounts and external brokerage / demat accounts.

---

## 2. Strict Non-Custodial Rules

The platform enforces a hard architectural boundary separating **software research tools** from **customer investment capital**:

- **Zero Investment Deposits**: Users can never deposit, top up, store, or withdraw investment cash inside TradeSmart AI (`virtualCashBalance`, `wallet`, `addFunds`, and order execution models were permanently removed from `backend/models/entities.ts`).
- **No Order Execution**: TradeSmart AI never places, routes, modifies, or automates stock buy/sell orders on NSE or BSE.
- **No Investment Balance**: The platform only stores manually logged portfolio cost-basis records (`PortfolioTrackerEntity` + `TrackedHoldingEntity`) for personal analytics and tracking.
- **Software-Only Payments**: The only monetary flow planned for TradeSmart AI is **platform SaaS subscription billing** (Free vs Paid tier access) processed via approved subscription payment gateways (`SubscriptionGatewayAdapter`).

---

## 3. Two-Tier Subscription Product Model

| Capability Area | Free Intelligence Tier (`FREE`) | Paid Intelligence Tier (`PAID`) |
| --- | --- | --- |
| Market Overview (NSE/BSE) | Basic live/delayed overview (`NIFTY 50`, `SENSEX`, `BANK NIFTY`) | Full market overview & premium dashboard cards |
| Stock Search & Discovery | Core NSE/BSE symbol search | Full search + Advanced multi-factor Stock Screener |
| Stock Charts & Technicals | Basic stock charts (`maxIndicatorsPerChart = 2`) | Advanced charts & multi-indicator overlays (`maxIndicatorsPerChart = 12`) |
| Stock Analysis & Suggestions | Basic stock analysis & insights | Detailed technical/fundamental/volatility analysis & scenario commentary |
| AI Market Intelligence | Unavailable (upgrade-gated) | Full AI market synthesis & sentiment/risk commentary |
| Watchlists | Configurable Free limit (`SUBSCRIPTION_FREE_MAX_WATCHLISTS`, default `2` x `10` symbols) | Expanded Paid limit (`SUBSCRIPTION_PAID_MAX_WATCHLISTS`, default `25` x `100` symbols) |
| Price Alerts & Notifications | Basic in-app alerts (`SUBSCRIPTION_FREE_MAX_ALERTS`, default `3`) | Advanced price alerts (`100` default) + WhatsApp notifications (where supported) |
| Manual Portfolio Tracking | 1 tracked portfolio, up to 20 holdings | Up to 10 tracked portfolios, up to 500 holdings each + Detailed Risk Analysis |
| Daily Market Reports | Unavailable (upgrade-gated) | Automated daily NSE/BSE market wraps & tracking exports |
| Risk & Data Disclosures | **Always accessible (never paywalled)** | **Always accessible (never paywalled)** |

---

## 4. Portfolio Tracking vs Brokerage

| Dimension | Brokerage Platform | TradeSmart AI Portfolio Tracker |
| --- | --- | --- |
| Custody of Funds / Shares | Holds demat/trading balances & executes settlement | Zero custody; read-only manual user log (`MANUAL_HOLDINGS_ONLY`) |
| Trade Execution | Places real NSE/BSE buy & sell orders | Never places or automates orders |
| Data Entered by User | Cash deposits, bank mandates, order tickets | `symbol`, `exchange`, `quantity`, `averagePurchasePriceInr`, `purchaseDate`, `notes` |
| Analytics Output | Contract notes & settlement ledgers | Invested cost basis, estimated market value (when market quote exists), unrealized P&L, sector/stock allocation |

---

## 5. Planned Subsystem Architecture (Updated)

- `backend/config/subscriptions.ts` & `backend/services/subscription/entitlement.service.ts` — Configurable tiers, quotas, and payment adapter boundary
- `backend/providers/market_data/` — Provenance-enforced NSE/BSE feed abstraction (`LIVE`, `DELAYED`, `HISTORICAL`, `MOCK`)
- `backend/services/suggestions/` — Stock Suggestion Engine contracts & compliance policy validator (`assertSuggestionCompliance`)
- `backend/services/portfolio/` — Deterministic manual portfolio tracking calculator (`calculatePortfolioTrackingSummary`)
- `backend/services/reporting/` — Daily market reports, portfolio tracking summaries, and unrealized P&L exports
- `src/pages/PlansUpgradePage.tsx` & `src/pages/LegalDisclosuresPage.tsx` — Plan comparison, non-custodial disclosure banner, and always-free legal center
