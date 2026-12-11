# TradeSmart AI — Risk Disclosure, Suggestion Policy & Legal Safeguards

## 1. Financial & Market Risk Disclaimer

Investing and trading in Indian equity markets (**NSE** and **BSE**) involve substantial risk of capital loss, price volatility, liquidity gaps, corporate-event shocks, and macroeconomic uncertainty.

- TradeSmart AI provides **market intelligence, technical/fundamental research summaries, and portfolio tracking tools** solely for informational and educational purposes.
- **Nothing on TradeSmart AI constitutes personalized investment advice, portfolio management services, a solicitation to buy or sell securities, or a guarantee of investment returns.**
- Users remain 100% responsible for their own investment decisions, asset allocation, tax obligations, and trade execution through their external registered brokers.

---

## 2. Regulatory Notice (India / SEBI Compliance)

- **TradeSmart AI is currently in pre-launch architecture and is NOT registered with the Securities and Exchange Board of India (SEBI)** as an Investment Adviser (IA), Research Analyst (RA), Stock Broker, or Depository Participant.
- Before launching live personalized stock recommendations, paid research signals, or actionable Buy/Hold/Avoid insights to the public in India, formal legal counsel review and any applicable SEBI Research Analyst / Investment Adviser registrations and disclosures must be completed.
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

## 4. Essential Platform Policies (Published in UI)

Accessible anytime from the sidebar (`Legal & Disclosures` -> `/#/legal-trust`) and footer:
1. **Financial & Investment Risk Disclaimer**
2. **Terms of Service & Non-Custodial Scope**
3. **Privacy Policy & Data Protection**
4. **Market Data Source & Delay Disclosure**
5. **Subscription Cancellation Policy**
6. **Subscription Refund Policy**
7. **SEBI Regulatory Readiness Notice**
