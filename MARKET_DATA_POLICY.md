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
