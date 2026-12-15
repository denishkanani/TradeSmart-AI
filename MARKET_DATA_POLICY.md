# TradeSmart AI — Market Data Policy & Provenance Architecture

## 1. Zero-Deception Market Data Principle

TradeSmart AI enforces a strict **Zero-Deception Market Data Policy** for all **NSE** and **BSE** quotes, indices (`NIFTY 50`, `SENSEX`, `BANK NIFTY`), volumes, market status indicators, and OHLCV candles:

- **Never misrepresent feed mode**: Simulated (`MOCK`), historical (`HISTORICAL`), or delayed (`DELAYED`) data must **never** be labeled or implied as `LIVE`.
- **Mandatory provenance metadata**: Every quote, snapshot, candlestick bar, and suggestion input carries a `MarketDataProvenance` block validated by `assertProvenanceIntegrity()` (`backend/providers/market_data/base.provider.ts`).

---

## 2. Provenance Modes & Enforcement Rules

| Feed Mode | `isLive` | `isDelayed` | Allowed Purpose |
| --- | --- | --- | --- |
| `LIVE` | `true` | `false` | Licensed real-time NSE/BSE vendor feeds with verified credentials only |
| `DELAYED` | `false` | `true` (`delayMinutes > 0`) | Public/free delayed exchange feeds (typically 15+ minutes delayed) |
| `HISTORICAL` | `false` | `false` | End-of-day (EOD) or historical backtest/chart candles |
| `MOCK` | `false` | `false` | Deterministic local development and automated test fixtures |

`assertProvenanceIntegrity()` rejects any payload that:
1. Sets `isLive = true` when `feedMode !== 'LIVE'`
2. Sets `isDelayed = true` when `feedMode === 'LIVE'`
3. Declares `feedMode === 'DELAYED'` without `isDelayed = true` and `delayMinutes > 0`
4. Omits valid ISO-8601 `marketTimestamp` or `fetchedAt` timestamps, `sourceId`, `sourceName`, or `disclaimer`

---

## 3. Provider-Independent Adapter Layer (Phase 5)

Located under `backend/providers/market_data/`:
- **`types.ts` & `schemas/providerResponse.schema.ts`**: Defines `MarketDataProvenance`, `MarketIndexSnapshot`, `StockQuote`, `InstrumentSearchItem`, `HistoricalCandle`, and strict OHLCV invariant & IST timestamp validators.
- **`adapters/`**:
  - `twelvedata.adapter.ts` (`twelvedata-delayed`): Normalized quotes, batch quotes, indices, `/symbol_search`, and OHLCV time series, strictly locked to `DELAYED` / `HISTORICAL` provenance (never labeled `LIVE`).
  - `kite.adapter.ts` (`kite-connect`): Zerodha Kite Connect v3 adapter supporting `/quote`, NSE/BSE CSV instrument directory disambiguation, and historical candle APIs (requires user/partner Kite API key + daily `KITE_ACCESS_TOKEN`).
  - `upstox.adapter.ts` (`upstox-v2`): Upstox v2 adapter supporting `/v2/market-quote/quotes`, instrument lookup, and historical candles (requires `UPSTOX_ACCESS_TOKEN`).
  - `unconfigured.provider.ts` (`unconfigured`): Default fail-closed adapter when no commercial/broker feed is configured.
  - `mock.adapter.ts` (`mock-deterministic`): Isolated deterministic fixture adapter used exclusively in unit tests (`MARKET_DATA_ALLOW_MOCK_ENDPOINTS=false` keeps it blocked on runtime HTTP endpoints).
- **`marketCalendar.ts`**: Evaluates IST (`Asia/Kolkata`) exchange session status (`PRE_MARKET`, `MARKET_OPEN`, `POST_MARKET`, `WEEKEND`, `HOLIDAY`, `SPECIAL_SESSION`) independently for NSE and BSE, strictly decoupled from feed availability.
- **`cache.service.ts` & `resilience.ts`**: Bounded TTL caching (`providerId:dataType:exchange:symbol`) with in-flight request coalescing, outbound sliding-window rate limiting, AbortController timeouts, and controlled exponential backoff retries on transient upstream failures.
- **No Fabricated Prices**: Missing upstream fields (volume, open, high, low, P&L) stay strictly `null` (`"Price unavailable."` or `"Unavailable"` in UI). Live UI endpoints never fall back to mock numbers.

---

## 4. Provider Comparison & Commercial Licensing Compliance

| Provider / Adapter | Adapter Status | Feed Mode | Commercial Redistribution Allowed? | Credentials Needed | Notes |
| --- | --- | --- | --- | --- | --- |
| **Twelve Data** (`twelvedata-delayed`) | Implemented (REST) | `DELAYED` / `HISTORICAL` | Check Twelve Data commercial plan terms | `TWELVEDATA_API_KEY` | Free/basic tiers carry rate limits and 15+ min delay; never labeled `LIVE`. |
| **Zerodha Kite Connect** (`kite-connect`) | Implemented (REST) | `LIVE` / `HISTORICAL` | Personal / authorized app sessions; commercial multi-user SaaS redistribution requires separate exchange/vendor licensing | `KITE_API_KEY`, `KITE_API_SECRET`, `KITE_ACCESS_TOKEN` | Instrument master parsed from official NSE/BSE CSV dumps. |
| **Upstox v2** (`upstox-v2`) | Implemented (REST) | `LIVE` / `HISTORICAL` | Personal / authorized app sessions; commercial SaaS redistribution requires exchange compliance approval | `UPSTOX_API_KEY`, `UPSTOX_API_SECRET`, `UPSTOX_ACCESS_TOKEN` | Uses `NSE_EQ` / `BSE_EQ` instrument keys. |
| **TrueData / GlobalDataFeeds / NSE & BSE DotEx** | Not implemented | `LIVE` (Authorized) | Yes, under executed NSE/BSE vendor agreements | Commercial vendor contract + socket/REST creds | Recommended production path for multi-user real-time SaaS redistribution. |

- Server-side credentials remain strictly inside `process.env` and are never exposed in client bundles or `/api/v1/market/providers/status` responses.
- **Graceful Fallback**: If an upstream provider is unconfigured, throttled (`429`), or unreachable, Watchlist CRUD and Manual Portfolio Tracking remain operational while market-dependent valuations remain `null` and stale cached snapshots carry explicit `STALE` banners.

---

## 5. Charting Interval Capabilities, Volume Integrity & Provenance (Phase 6)

- **Honest Per-Provider Interval Support**: Every market data adapter declares `supportedIntervals` in `ProviderCapabilities` (exposed via `/api/v1/market/providers/status`). `MarketDataService.getHistoricalCandles()` rejects unsupported intervals with HTTP `501 CAPABILITY_NOT_SUPPORTED` rather than fabricating or resampling synthetic bars—even for Paid users:
  - **Twelve Data (`twelvedata-delayed`)**: `1m`, `5m`, `15m`, `30m`, `1h`, `4h`, `1D`, `1W`, `1M`
  - **Zerodha Kite Connect (`kite-connect`)**: `1m`, `5m`, `15m`, `30m`, `1h`, `1D`, `1W`, `1M` (`4h` rejected with `501`)
  - **Upstox v2 (`upstox-v2`)**: Native `1m`, `30m`, `1D`, `1W`, `1M` (`5m`, `15m`, `1h`, `4h` rejected with `501`)
  - **Unconfigured (`unconfigured`)**: `[]` (HTTP `503 PROVIDER_NOT_CONFIGURED`; chart UI displays `"Chart data unavailable — configure a verified market data provider."`)
- **Nullable Volume Preservation**: Historical candles store `volume: number | null`. When an upstream vendor omits volume for a bar or index, it remains `null` end-to-end; the Volume pane omits missing bars rather than fabricating `0`, and VWAP honestly reports `unavailable` when verified volume is missing or zero.
- **No Live Labeling for Delayed/Historical Charts**: Charts backed by `DELAYED` or `HISTORICAL` provenance never display a `LIVE` badge; stale candle series surface an explicit `STALE` alert banner with the last verified IST timestamp.
- **Non-Advisory Technical Indicators & Drawings**: All computed indicators (SMA, EMA, VWAP, RSI, MACD, Bollinger Bands) and session-local user drawings are descriptive visualizations of historical OHLCV data—never predictions or automatic buy/sell recommendations.

---

## 6. Stock Screener, Fundamental Feeds & Comparison Integrity (Phase 7)

- **Three Explicitly Separated Data Layers**:
  1. **Raw Market Data**: Verified exchange quotes (`lastPrice`, `changePercent`, `volume`, `turnover`, `marketCap`, `high52Week`, `low52Week`) supplied directly by the active NSE/BSE `MarketDataProvider` with `MarketDataProvenance` and `freshness`.
  2. **Calculated Technical Signals**: Deterministic server-side metrics derived exclusively from verified daily OHLCV history (`rsi14`, `sma20`/`50`/`200`, `ema12`/`20`/`26`/`50`, `smaCrossover`, `emaCrossover`, `macdStatus`, `bollingerPosition`, `volumeRatio`, `volatilityAnnualizedPct`, `maxDrawdownPct`). UI badges and table headers distinguish calculated signals from raw vendor quotes.
  3. **Verified Fundamental Data**: Strictly separated behind `FundamentalDataProvider` (`P/E`, `P/B`, `EPS`, `ROE`, `Debt/Equity`, `Dividend Yield`, `Revenue Growth`, `Profit Growth`). Until an authorized fundamental vendor is connected, `UnconfiguredFundamentalDataProvider` returns `configured: false`, fundamental fields remain `null`, and the UI explicitly states that fundamental screening is not connected.
- **Missing Data Is Never Zero**: In `ScreenerService.evaluateFilterRule()`, any `null` or `undefined` metric immediately fails numeric/boolean/enum filters (`false`) rather than being coerced to `0`. During sorting, missing (`null`) values are always placed after verified rows regardless of ascending/descending direction.
- **Honest Empty & Unconfigured States**: When the market data provider is unconfigured, returns zero verified instruments, or lacks sufficient daily candles for an indicator (e.g., fewer than 15 candles for RSI-14 or 50 for SMA crossover), the screener returns honest empty results and explicit warnings instead of synthesizing rows or metrics.
- **Comparison Date-Range Disclosure**: `POST /api/v1/stocks/compare` aligns multi-stock normalized `% Return` curves on verified overlapping trading dates and surfaces explicit `dateAlignmentWarning` notices whenever instruments have mismatched historical start/end dates or missing history.
- **CSV Export Provenance & Safety**: Client-side CSV exports (`src/utils/screenerCsv.ts`) export only verified rows currently returned by the backend, include provider/feed-mode/timestamp header metadata, format missing fields as `"Unavailable"`, and neutralize spreadsheet formula prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`).

---

## 9. AI Market Intelligence Evidence & News Policy (Phase 8)

- **Strict Evidence Grounding**: Every AI-synthesized market summary, trend report, stock research report, and news digest is generated strictly from a server-assembled `EvidenceBundle` derived from verified Phase 5–7 quotes, historical OHLCV candles, calculated technical indicators, connected fundamentals, and validated news records.
- **Provenance Preservation & No Fake Live Labels**: AI evidence drawers display source provider, feed mode (`LIVE` / `DELAYED` / `HISTORICAL` / `CALCULATED`), freshness, and observation timestamps. Delayed or historical data is never described as real-time.
- **Post-Generation Anti-Hallucination Validation**: `ai.evidence-validator.ts` verifies that all cited `evidenceIds` exist in the bundle, blocks unsupported numerical claims not present in the verified number pool, rejects fabricated fundamental metrics when no fundamental provider is connected, and rejects future timestamps or unknown exchange symbols.
- **Unconfigured AI & News Honesty**: When `GEMINI_API_KEY` (or another configured `AI_PROVIDER`) is absent, the platform fails closed with `AI_NOT_CONFIGURED` and never fabricates synthetic AI research prose. When `NEWS_PROVIDER` is unconfigured, `UnconfiguredNewsProvider` returns an empty verified list with an explicit `"News provider not connected"` notice—unauthorized web scraping and invented headlines are strictly prohibited.
- **Freshness-Based Caching**: AI summaries and stock research responses are cached by underlying evidence `dataFingerprint` + TTL (`AI_CACHE_TTL_SECONDS`) so stale cached narratives automatically invalidate whenever verified market data changes.

---

## 10. Risk Analysis Data Integrity & Alignment Policy (Phase 9)

- **Verified OHLCV & IST Date Alignment**: All Phase 9 deterministic risk calculations (`backend/services/risk/*`) consume verified Phase 5 daily OHLCV bars normalized to IST (`Asia/Kolkata`) trading dates (`risk.normalization.ts`). Duplicate bars on the same trading date are deduplicated deterministically and invalid/non-positive closes are discarded rather than repaired with synthetic prices.
- **Minimum Sample Enforcement & Null Integrity**: Volatility, downside volatility, drawdown, and pairwise Pearson correlations require minimum verified trading-day overlap (`RISK_CORRELATION_MIN_SAMPLES`, default `20`). Whenever history is missing, unconfigured, or below minimum sample thresholds, numeric outputs remain strictly `null` with `INSUFFICIENT_DATA` classification—never coerced to `0` or interpolated with synthetic candles.
- **Missing & Stale Portfolio Price Transparency**: In manual portfolio exposure and hypothetical scenario stress tests, holdings lacking a verified market quote remain unpriced (`null` valuation) and are explicitly itemized in `missingPriceHoldings` / `excludedHoldings` rather than silently valued at `0` or average buy price. Stale quotes (`STALE` freshness) are explicitly flagged in `stalePriceHoldings`.
- **Explicit Order-Book & Spread Unavailability**: Because connected Phase 5 providers supply quotes and OHLCV bars rather than Level-2 order books, stock liquidity risk reports explicitly return `bidAskSpreadAvailable: false` and `orderBookDepthAvailable: false` alongside verified volume/turnover metrics when present.

---

## 11. Manual Portfolio Performance, Benchmark Alignment & Alert Data Policy (Phase 10)

- **Analytical Estimates vs. Custodial Balances**: Portfolio market values, daily P&L, unrealized/realized P&L, TWR, and XIRR (`backend/services/portfolio/*`) are strictly analytical estimates computed from manually recorded quantities/cost basis and verified Phase 5 NSE/BSE market feeds. They are never presented as brokerage account or depository balances.
- **No Zero Coercion for Missing Quotes**: If one or more holdings in a manually tracked portfolio lack a verified quote, individual unpriced valuations and aggregate `estimatedMarketValueInr` / `unrealizedPnlInr` remain strictly `null` with `missingSymbols` disclosed explicitly. Historical curves never forward-fill missing exchange sessions or fabricate missing daily candles.
- **Exact IST Benchmark Overlap**: Benchmark comparison (`NIFTY 50`, `SENSEX`, `BANK NIFTY`) aligns portfolio daily returns with verified benchmark daily OHLCV bars strictly on overlapping IST trading dates (`portfolio.benchmark.ts`). When the active market data provider cannot supply verified benchmark candles or fewer than 2 overlapping trading dates exist, the API returns explicit `BENCHMARK_UNAVAILABLE` or `INSUFFICIENT_OVERLAP` status without synthesizing index levels.
- **Alert Freshness Honesty**: Informational alert rules (`portfolio.alerts.ts`) evaluate only verified latest quotes and computed exposure metrics; when quotes are stale or unavailable, price-based rules record `insufficientData` instead of firing false triggers, while `DATA_STALE_OR_UNAVAILABLE` explicitly alerts the user to feed degradation.

---

## 12. Daily Market Report Freshness & Non-Fabrication Policy (Phase 11)

- **Freshness & Completeness Gating**: Every generated `PRE_MARKET`, `POST_MARKET`, and `WEEKLY_SUMMARY` report (`backend/services/reports/`) checks the underlying market indices (`NIFTY 50`, `SENSEX`, `BANK NIFTY`) and observations via `evaluateReportFreshness()`. Reports generated from stale quotes beyond `REPORT_STALE_THRESHOLD_SECONDS` are explicitly stamped `STALE`, and when no verified indices or market quotes exist, the report returns `UNAVAILABLE` without inventing fallback prices.
- **No Fabricated Breadth or Sector Performance**: Market breadth (advancing, declining, unchanged counts and A/D ratio) and sector intelligence (`Strongest` / `Weakest` sectors) are computed strictly from verified exchange/symbol snapshots carrying verified sector classifications. When verified constituent coverage or sector tags are unavailable, those sections report `available: false` and explicit reason notices—never synthetic sector returns.
- **Evidence-Grounded AI Narrative & Fallback**: Optional AI narrative polish reuses Phase 8's `AiOrchestrator` and `validateAiOutputAgainstEvidence()`. If the AI provider is unconfigured, throttled, or fails evidence validation, reports fall back cleanly to `DETERMINISTIC_FALLBACK` using verified quantitative observations only.

---

## 13. Distributed Cache Provenance & Commercial Licensing Gate (Phase 12 — Checked `2026-12-12`)

- **Provenance Preservation in Redis**: `MarketDataCacheService.getAsync()` / `setAsync()` stores and retrieves serialized `StockQuote`, `MarketIndexSnapshot`, and `HistoricalCandle` envelopes in Redis (`REDIS_URL`) while preserving exact `MarketDataProvenance` (`providerId`, `feedMode`, `freshness`, `marketTimestamp`, `disclaimer`) and running `assertProvenanceIntegrity()` on read.
- **Honest Redis Degradation**: When Redis is unconfigured or temporarily unreachable, market data caching falls back cleanly to local TTL memory (`Degraded` / `Unconfigured`) without fabricating quotes or elevating feed modes.
- **Commercial Redistribution Gate**: Live multi-user redistribution via NSE Data & Analytics Ltd (DotEx) / BSE Domestic Data Services requires formal licensing verification (`MARKET_DATA_LICENSE_VERIFIED=true`), enforced alongside legal counsel review in [`REGULATORY_READINESS.md`](./REGULATORY_READINESS.md).

