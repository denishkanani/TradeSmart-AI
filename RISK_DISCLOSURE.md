# TradeSmart AI — Risk Disclosure, Suggestion Policy & Legal Safeguards

## 1. Financial & Market Risk Disclaimer

Investing and trading in Indian equity markets (**NSE** and **BSE**) involve substantial risk of capital loss, price volatility, liquidity gaps, corporate-event shocks, and macroeconomic uncertainty.

- TradeSmart AI provides **market intelligence, technical/fundamental research summaries, and portfolio tracking tools** solely for informational and educational purposes.
- **Nothing on TradeSmart AI constitutes personalized investment advice, portfolio management services, a solicitation to buy or sell securities, or a guarantee of investment returns.**
- Users remain 100% responsible for their own investment decisions, asset allocation, tax obligations, and trade execution through their external registered brokers.

---

## 2. Regulatory Notice (India / SEBI Compliance — Reviewed `2026-12-12`)

- **TradeSmart AI is currently in pre-launch architecture and is NOT registered with the Securities and Exchange Board of India (SEBI)** as an Investment Adviser (IA), Research Analyst (RA), Stock Broker, or Depository Participant.
- Before launching live commercial subscriptions, paid research signals, or market data redistribution to the public in India, formal legal counsel review (`LEGAL_REVIEW_COMPLETED`), exchange licensing (`MARKET_DATA_LICENSE_VERIFIED`), and any applicable SEBI Research Analyst / Investment Adviser registrations (`APPLICABLE_REGISTRATION_VERIFIED`) must be verified via the Pre-Launch Compliance Gate (`COMPLIANCE_GATE_ENABLED=true`; see [`REGULATORY_READINESS.md`](./REGULATORY_READINESS.md)).
- Essential risk disclosures and regulatory disclaimers are classified as `essentialRiskDisclosures` in `backend/config/subscriptions.ts` and are **always accessible free of charge** (never gated behind a Paid subscription).

---

## 3. Stock Suggestion Engine Limitations & Transparency Rules

Every research insight produced by the planned Stock Suggestion Engine (`StockSuggestionRecord` in `backend/services/suggestions/suggestion.types.ts`) is validated by `assertSuggestionCompliance()` (`backend/services/suggestions/suggestion.policy.ts`):

1. **Mandatory Provenance & Timestamp**: Must carry a valid ISO `analysisTimestamp` and provenance-checked `MarketDataProvenance` object.
2. **Explicit Multi-Factor Reasoning**: Must document `reasoning`, `supportingIndicators`, `technicalAnalysis`, `fundamentalAnalysis`, `marketTrendAnalysis`, `riskAssessment`, `volatilityAnalysis`, `supportLevelsInr`, `resistanceLevelsInr`, and balanced `upsideScenario` + `downsideScenario`.
3. **Bounded Signal Strength**: `signalScorePercent` (`0–100`) represents technical/factor confluence strength only and is **never** presented as a probability of profit or certainty.
4. **Mandatory Limitations & Disclaimer**: Every suggestion must include `importantLimitations` (e.g., earnings surprises, macro policy changes, data latency, liquidity risk) and `STANDARD_SUGGESTION_DISCLAIMER`.
5. **Hard Prohibition on Return Guarantees**: `assertSuggestionCompliance()` rejects any output containing return-guarantee phrasing such as `"guaranteed return"`, `"risk-free profit"`, `"100% certain"`, or `"assured profit"`.

---

## 4. Stock Screener, Prebuilt Screens & Comparison Disclosures (Phase 7)

- **Descriptive Filtering Only**: Prebuilt screens (including *Top Gainers*, *Top Losers*, *High Volume*, *Near 52-Week High/Low*, *RSI Oversold/Overbought*, *Moving Average Crossovers*, *High Dividend Yield*, and *Low Debt-to-Equity*) and custom user screens apply purely mathematical or market-field criteria to verified data. Appearance in any screen result is **never** a buy, sell, or hold recommendation.
- **No Return or Risk Guarantees**: Historical normalized `% Return` curves, annualized volatility, and maximum drawdown displayed in Stock Comparison are backward-looking calculations over available verified trading dates and do **not** predict future performance, liquidity, or downside limits.
- **Incomplete or Disconnected Data**: Technical signals require sufficient verified historical candles, and fundamental ratios require a connected verified fundamental provider. Missing metrics are always shown as `"Unavailable"` and never treated as zero or inferred.
- **Non-Custodial Reminder**: TradeSmart AI provides discovery and research tools only and never accepts funds or executes trades.

---

## 5. AI Market Intelligence & Stock Research Limitations (Phase 8)

- **Educational & Informational Output Only**: AI-generated daily market summaries, multi-horizon trend commentaries, news digests, and 16-section stock research reports (`#/ai-intelligence`) are generated solely for educational research and market-data synthesis. They are **never** personalized investment advice, SEBI-registered research reports, or recommendations to buy, sell, or hold any security.
- **No Guaranteed Outcomes or Automated Decisions**: Backend guardrails (`ai.guardrails.ts` and `ai.evidence-validator.ts`) automatically block outputs containing return guarantees, risk-free profit claims, insider-information claims, or direct Buy/Sell trade directives.
- **AI Synthesis Limitations**: Even with strict evidence validation, automated language models may omit relevant qualitative context, corporate actions, regulatory filings, or macroeconomic risks outside the verified data snapshot. Delayed market feeds, incomplete historical bars, or disconnected fundamental/news feeds further restrict report completeness and are explicitly enumerated in Section 12 (*Missing or Unavailable Information*) of every report.
- **Mandatory Verification**: Users must independently verify all prices, technical levels, financial statements, and exchange announcements from official NSE, BSE, and company filings before making any financial decision through their own registered broker.

---

## 6. Risk Analysis Engine Methodology & Limitations (Phase 9)

- **Backward-Looking Quantitative Metrics**: Stock and portfolio risk analytics (`#/risk-analysis`, `/api/v1/risk/*`) compute deterministic historical metrics exclusively from verified NSE/BSE daily OHLCV bars and current quotes:
  - **Annualized Historical Volatility** (`sample std dev of daily percentage returns × √252`) and **Downside Volatility** (`negative-return dispersion × √252`) measure past price dispersion only; low historical volatility does **not** guarantee capital safety or prevent sudden gap risk.
  - **Maximum Drawdown** measures the worst historical peak-to-trough decline over the analyzed lookback window and does **not** cap future losses.
  - **Concentration & HHI** (`Herfindahl-Hirschman Index`) measure weight concentration across manually tracked holdings, sectors, and exchanges only; holdings with missing market prices are explicitly disclosed as unpriced exposure and never valued at zero.
  - **Historical Portfolio Risk Assumption**: Portfolio historical volatility and drawdown apply a **constant-quantity buy-and-hold approximation** using currently tracked share quantities over overlapping verified trading dates. Cash inflows/outflows, historical rebalancing, dividends, splits/bonuses not reflected in upstream OHLCV, brokerage fees, STT, and taxes are excluded.
  - **Correlation Limitations**: Pairwise Pearson correlations require at least `RISK_CORRELATION_MIN_SAMPLES` (default `20`) overlapping IST trading dates; pairs with insufficient overlap return `null` (`INSUFFICIENT_DATA`). Historical correlations can spike toward `+1.0` during market stress events, reducing expected diversification benefits.
  - **Liquidity & Order-Book Disclosure**: Liquidity indicators rely only on verified daily traded volume and turnover where supplied. Bid/ask spreads, market depth, and order-book impact cost are **not** available and are explicitly marked unavailable (`false`).
- **Hypothetical Scenario Stress Testing**: Every scenario run is strictly labeled **`HYPOTHETICAL SCENARIO — NOT A FORECAST.`** Shock magnitudes are user-selected or preset hypothetical assumptions bounded between `RISK_SCENARIO_MIN_PCT` and `RISK_SCENARIO_MAX_PCT`. Stress-test outputs are mathematical what-if illustrations only and never forecasts of market crashes, rallies, or portfolio returns.
- **Optional AI Risk Explanation**: When requested and configured, AI commentary strictly explains the pre-calculated deterministic metrics using Phase 8's evidence validator and cannot alter numbers, add unverified claims, or recommend buying, selling, or rebalancing securities.

---

## 7. Manual Portfolio Tracking, Ledger & Performance Disclosures (Phase 10)

- **Strictly Non-Custodial Manual Records**: All tracked portfolios, holdings, and historical transaction ledger entries (`MANUAL_BUY_RECORD`, `MANUAL_SELL_RECORD`, `DIVIDEND_RECORD`, `BONUS_RECORD`, `SPLIT_ADJUSTMENT`, `OTHER_ADJUSTMENT`) are manually entered, non-executable records stored for personal tracking and analysis only. TradeSmart AI never holds funds, accesses brokerage accounts for trade execution, or places/rebalances orders.
- **Estimated Valuation & Accounting Methodology**:
  - **Weighted-Average Cost Basis**: Realized P&L from partial or full `MANUAL_SELL_RECORD` entries is calculated deterministically using weighted-average cost basis over user-recorded historical lots. If a sell quantity exceeds recorded open lots, TradeSmart AI flags an explicit incomplete-history warning and never invents missing purchase lots.
  - **Time-Weighted Return (TWR) & XIRR**: Chain-linked TWR isolates market return from external cash-flow timing; annualized TWR is omitted whenever the verified observation window is shorter than 90 calendar days. XIRR requires at least 7 calendar days of dated cash flows with both outflows and inflows/terminal valuation, otherwise reporting `INSUFFICIENT_DATA`.
  - **Tax, Corporate-Action & Fee Exclusions**: Estimates do not constitute official capital-gains tax reports, SEBI portfolio statements, or depository valuations. Unrecorded brokerage fees, STT, stamp duty, demat charges, fractional corporate actions, or missing historical transactions will cause differences relative to official broker/CDSL/NSDL statements.
- **Benchmark Comparison Disclaimer**: Comparisons against `NIFTY 50`, `SENSEX`, or `BANK NIFTY` use verified overlapping IST trading dates normalized to base `100` for educational context only. Index levels are price-return series unless a total-return index feed is explicitly connected, and historical outperformance or underperformance never predicts future results.
- **Informational Alerts & Optional AI Explanations**: Portfolio alerts are non-advisory monitoring notifications only and never trigger automated orders. Optional AI portfolio explanations strictly summarize verified deterministic portfolio metrics through Phase 8's evidence validator and never recommend buying, selling, or rebalancing securities.

---

## 8. Daily Market Reports & WhatsApp Communication Boundaries (Phase 11)

- **Daily Market Reports (`PRE_MARKET`, `POST_MARKET`, `WEEKLY_SUMMARY`)**: Reports under `#/market-reports` summarize verified index values, market breadth, verified sector averages, deterministic technical indicators, and screener/risk observations purely for educational research. Reports explicitly disclose feed delays, unavailable fields, and calculation limitations, and never guarantee market direction or issue Buy/Sell instructions.
- **Strictly Informational WhatsApp Channel**: When enabled by an eligible user via OTP phone verification and explicit un-preselected consent, WhatsApp messages deliver informational market digests and user-configured portfolio alert notifications only. TradeSmart AI will **never** use WhatsApp to execute orders, hold or transfer money, request brokerage/banking passwords, ask for payment OTPs, send guaranteed-profit claims, or send automated trading directives.
- **Instant Revocation & Deletion**: Users can pause WhatsApp preferences, reply `STOP` / `UNSUBSCRIBE` on WhatsApp, or delete their encrypted phone registration and consent record anytime under `#/notifications`.

---

## 9. Subscription Billing Separation & DPDP Privacy Rights (Phase 12)

- **Strictly Software Subscription Fees**: Supported payment gateways (Razorpay / Cashfree) collect `INR` SaaS subscription fees (`PLATFORM_SUBSCRIPTION_FEE`) only—never investment capital, brokerage deposits, wallet balances, or trade settlement funds.
- **DPDP Act 2023 & DPDP Rules 2025 Rights**: Authenticated users can manage itemized consents (`GET`/`PUT /api/v1/users/me/consents`), export personal account data (`GET /api/v1/users/me/export`), or permanently erase their account (`DELETE /api/v1/users/me`) via `#/account-security` (`AccountSecurityPage.tsx`), or contact the configured Grievance Officer displayed on `#/legal-trust`.

---

## 10. Essential Platform Policies (Published in UI)

Accessible anytime from the sidebar (`Legal & Disclosures` -> `/#/legal-trust`) and footer:
1. **Financial & Investment Risk Disclaimer**
2. **Terms of Service & Non-Custodial Scope**
3. **Privacy Policy & Data Protection (DPDP Act 2023)**
4. **Market Data Source & Delay Disclosure**
5. **Subscription Cancellation Policy**
6. **Subscription Refund Policy**
7. **Indian Regulatory Readiness Notice (SEBI / NSE-BSE / RBI)**
