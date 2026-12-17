# TradeSmart-AI stabilization status

## Scope completed in this pass

- Inspected the supplied repository archive and confirmed the project uses React/Vite, Express/TypeScript, Drizzle, and an Angel One private market-data integration.
- Reviewed the Phase 10 portfolio quote loading path and the historical debug output supplied in the archive.
- Updated `backend/services/portfolio/portfolio.intelligence.service.ts` so authenticated portfolio quote loading checks the user's in-memory Angel One session before attempting instrument-master resolution or broker quote requests.
- If the user has no active Angel One session, production returns unavailable quote/instrument entries and does not fall back to a shared provider. The legacy provider bridge remains restricted to test mode.

## Important validation limitation

The repository archive contains a Windows-oriented/incomplete `node_modules` tree. The Linux validation environment cannot run the project's local TypeScript compiler: the installed TypeScript package requires `@typescript/typescript-linux-x64`, while the archive contains only its Windows platform package. `npm ci` was attempted but did not complete in this environment. Consequently lint, unit/integration tests, database verification, production build, and Playwright E2E have **not** been successfully completed here. No passing status is claimed.

The Phase 10 debug log reports that `NSE:RELIANCE` and `NSE:TCS` were treated as missing and only two of six alert rules triggered. The exact remaining fixture/provider quote-loss cause was not conclusively isolated in this environment, so the Phase 10 acceptance criterion remains open. The live chart/price path also remains unverified against a connected Angel One account and valid API credentials.

## Windows quick start

1. Extract this project folder.
2. Install Node.js 20+ and npm.
3. Copy `.env.example` to `.env` and fill only the required local configuration values. Do not commit `.env`.
4. From the project root run:

   ```powershell
   npm ci
   npm run dev
   ```

5. Open the local URL printed by Vite/Express in the terminal. Database-backed functionality additionally requires a reachable PostgreSQL database and the documented migration/configuration setup.

## Files changed

- `backend/services/portfolio/portfolio.intelligence.service.ts`


## Follow-up stabilization changes (2026-12-17)

- `backend/services/portfolio/portfolio.alerts.ts`: portfolio percentage-change alerts now prefer a weighted calculation from current, verified holding quote moves; historical candle-derived daily returns are used only when current quote moves are unavailable. This prevents the previous completed-candle return from masking a material intraday broker quote move. Stale/missing holding identifiers are normalized to canonical instrument IDs before counting.

## Follow-up validation result

- `npm ci`: attempted twice; did not complete because npm registry access failed with `EAI_AGAIN` (DNS/network unavailable in this execution environment).
- `npm run lint`: blocked; TypeScript reports missing `node` and `vite/client` type definitions because dependencies are not installed.
- `npm test`: blocked; `tsx` is not installed.
- `npm run db:verify`: blocked; `tsx` is not installed. No database verification was completed.
- `npm run build`: blocked; `vite` is not installed.
- `npm run test:e2e`: blocked; the Playwright CLI available in this environment does not recognize the `test` command, consistent with incomplete dependencies.
- `npm run validate:prod`: blocked; `tsx` is not installed.
- No live Angel One session, credentials, broker REST response, WebSocket connection, PostgreSQL database, or Redis service was available for end-to-end verification. No live prices or test success are claimed.


## Phase 10 daily-series regression follow-up (2026-12-17)

- Root cause of the remaining HTTP integration failure: authenticated portfolio performance requests correctly require the user's Angel One session in production, but the test-only legacy market-data bridge was implemented for quotes and not for historical candles. The deterministic Phase 10 test provider therefore supplied current quotes but no historical bars, yielding an empty `dailySeries`.
- `backend/services/portfolio/portfolio.intelligence.service.ts`: aligned historical-candle source selection with the existing quote-feed boundary. A connected user session continues to use only that user's Angel One REST history. A disconnected user returns unavailable history in production. Only when the explicit `allowLegacyProviderFallbackForTests` flag is enabled may the deterministic generic provider supply historical candles for test requests without an Angel One session.
- The existing HTTP test assertion `dailySeries.length >= 20` is the regression check. It has not been rerun in this environment because this extracted workspace does not contain `node_modules`; the user has dependencies installed on Windows and should rerun `npm test`.


## Angel One runtime and deterministic quote trace (2026-12-17)

- The active runtime resolver is `backend/services/angelone/angelone-market-data.service.ts` (`AngelOneMarketDataService`), not the unreferenced `instrument-master.service.ts` helper. The active resolver already downloads the Angel One instrument master from `https://margincalculator.angelone.in/OpenAPI_File/files/OpenAPIScripMaster.json`, normalizes NSE/BSE cash segments, accepts `EQ` rows (or blank instrument type with canonical `-EQ` suffix), and resolves tokens by exchange plus normalized symbol. It is not necessary to change the active master URL.
- Missing deterministic `/api/v1/market/*` fixtures are intentional by default: `MarketDataProviderRegistry.getVerifiedRuntimeProvider()` returns `null` for `mock-deterministic` unless `MARKET_DATA_ALLOW_MOCK_ENDPOINTS=true`. The provider does contain fixtures for `NSE:TCS` and `NSE:RELIANCE`. Explicitly enabling this flag in local development exposes `MOCK` fixture values only; it does not create live broker quotes. The fixture source timestamp is fixed at `2026-01-01T09:15:00.000Z`, so freshness is expected to be stale as of this report date and must remain disclosed as MOCK/stale.
- For a connected Angel One user, portfolio and chart market data use the authenticated user-specific REST/WebSocket path. If no valid per-user session exists, this path intentionally returns unavailable data rather than falling through to shared deterministic prices.


## Frontend live quote / chart stabilization (2026-12-17)

- `src/pages/StockChartsPage.tsx` + `src/utils/angelone-live-quote.ts`: accepted Angel One WebSocket ticks now update the normalized quote state as well as the chart candle series, preventing the headline price/change from remaining pinned to the initial REST quote. Quote provenance changes to `LIVE` only after a validated tick with matching token/exchange, positive finite price, valid exchange timestamp, and monotonic sequence is accepted. The pure quote updater preserves missing previous-close values instead of inventing a daily change.
- `src/utils/angelone-chart-buckets.ts`: new exported candle-bucket helper aligns supported Angel One intraday bars to the 09:15 IST NSE/BSE cash-session open and daily candles to Angel One's 00:00 IST date key. It rejects invalid timestamps, unsupported intervals and out-of-session ticks rather than inventing bars.
- `src/pages/StockChartsPage.tsx` and `src/pages/WatchlistsPage.tsx`: authenticated SSE clients use bounded exponential transport reconnect attempts, re-subscribe the same user-owned token groups after reconnection, re-check the user's Angel One session before retrying, and stop/relabel live data on session expiry or retry exhaustion. Existing backend SmartAPI reconnection and subscription persistence remain in place.
- `tests/unit/angelone_chart_buckets.test.ts` + `tests/unit/angelone_live_quote.test.ts`: added 11 focused regression tests for session-aligned candle buckets and matching/non-matching quote updates, change calculation, provenance, and invalid/missing data. The test sources were transpiled with the installed global TypeScript compiler and executed using Node's test runner in this environment: 11 passed, 0 failed. The new test files have not yet been executed by the repository's `npm test` script on the user's Windows machine.
- `ENVIRONMENT_SETUP.md`: documents the explicit local-only variables that enable deterministic MOCK fixtures.

## Verified runtime-trace clarifications

- The active runtime instrument resolver is `AngelOneMarketDataService` in `backend/services/angelone/angelone-market-data.service.ts`. It already uses Angel One's official instrument master URL, normalizes exchange segment aliases, and accepts `EQ` cash-equity rows or blank instrument type with canonical `-EQ` suffix. The similarly named `instrument-master.service.ts` is not referenced by the runtime and was not retained as a production-path fix.
- `NSE:TCS` and `NSE:RELIANCE` deterministic fixtures exist in `backend/providers/market_data/mock.provider.ts`. They are hidden from runtime `/api/v1/market/*` endpoints unless `MARKET_DATA_ALLOW_MOCK_ENDPOINTS=true`, intentionally fail-closed by `MarketDataProviderRegistry`. When explicitly enabled locally, these values remain `MOCK` and are stale because the deterministic source timestamp is fixed at `2026-01-01T09:15:00.000Z`. They are not Angel One broker prices and must never be described as live.
- When an Angel One user session is connected, the portfolio/chart path uses that user's session for REST quotes/history and the user-scoped WebSocket token subscriptions. A missing/expired session returns unavailable/disconnected status; production does not fall through to the generic mock provider.

## Current verification record

- User-reported Windows run after the Phase 10 historical-candle fix: `npm test` — 139 passed, 0 failed, 0 skipped.
- User-reported Windows `npm run db:verify` — migration SQL integrity valid; 8 forward migrations and 8 rollback scripts; no SQL integrity errors.
- User-reported Windows `npm run build` — passed.
- User-reported Windows `npm run test:e2e` — 9 passed, 2 skipped. The two skipped scenarios require a real account/login configuration; not counted as passes.
- User-reported Windows `npm run validate:prod` — correctly returned `valid: false` because JWT secrets, DATABASE_URL, verified commercial market-data licensing, and enabled compliance gating were not configured. Redis and grievance officer details were warnings.
- User has not supplied a Windows `npm run lint` result.
- The current workspace could not install npm packages (`npm ci` timed out; offline install failed `ENOTCACHED` for `zod`). Full repo lint/build/E2E and the full 150-test suite including all 11 new focused tests were therefore not rerun here. Global TypeScript transpile syntax checks passed for the two changed TSX files, both helper modules and both test files; strict standalone typechecking for the helper modules passed; all 11 helper tests passed under Node.
- No live broker quote, historical response, active WebSocket, client network interruption, or session-expiry event was available for real Angel One integration verification. Those behaviors still require a valid Angel One session and market-hours test.


## Final source audit and follow-up chart correction (2026-12-17)

- Corrected the daily-bar timestamp assumption: SmartAPI `ONE_DAY` history samples use `00:00:00+05:30`, so the live `1D` bucket now resolves to midnight IST (the same normalized UTC key as history). Intraday buckets remain anchored to the normal cash-session open at 09:15 IST. The 15:30 closing tick is assigned to the final tradable interval, and out-of-session ticks are rejected. This avoids appending a duplicate same-date daily candle and avoids synthetic post-close intraday bars.
- `src/pages/StockChartsPage.tsx` and `src/pages/WatchlistsPage.tsx`: reconnect backoff waits now settle immediately when their AbortController is already aborted, preventing unmount/navigation from leaving a retry timer pending.
- `src/utils/angelone-live-quote.ts`: quote updater validates both exchange and receive timestamps before stamping quote provenance `LIVE`; missing/invalid timestamps or missing baselines do not create fabricated values.
- Current local focused verification: global TypeScript `transpileModule` reported no syntax/transpile diagnostics for both changed page components, both new utility modules, and both new test files. A strict standalone `tsc --noEmit` check passed for both new utility modules. The 11 focused helper tests passed under Node's test runner after transpiling them to CommonJS with ESM interop (11 passed, 0 failed, 0 skipped).
- The 139/139 full Windows unit-test result reported by the user predates the 11 newly added focused tests and the latest frontend changes. The repository's `npm test` glob includes these new test files, so the expected full-suite count is 150; this remains unverified until the user runs it in the fully installed Windows repository.
- The two page files have only syntax/transpile validation in this environment; full-project TypeScript typechecking, Vite build, Playwright suite, and integrated browser tests have not been rerun after these page changes because dependencies are unavailable in this workspace.
- No real Angel One credentials/session, current market feed, connected SmartAPI WebSocket or network interruption / expiry event was available here. Thus a live price/chart from an actual Angel One account remains an external integration check, not a claimed pass.


## Complete changed-file inventory

Modified:
- `ENVIRONMENT_SETUP.md`
- `STABILIZATION_STATUS.md`
- `backend/services/portfolio/portfolio.alerts.ts`
- `backend/services/portfolio/portfolio.intelligence.service.ts`
- `src/pages/StockChartsPage.tsx`
- `src/pages/WatchlistsPage.tsx`

Added:
- `src/utils/angelone-chart-buckets.ts`
- `src/utils/angelone-live-quote.ts`
- `tests/unit/angelone_chart_buckets.test.ts`
- `tests/unit/angelone_live_quote.test.ts`

No files were deleted. The AES-256-GCM credential encryption implementation and broker credential persistence boundaries were not modified.

## Angel One live-feed root-cause repair (2026-12-17)

- Confirmed protocol mismatch in the active `AngelOneFeedService`: its SmartAPI WebSocket V2 handshake sent `Authorization: Bearer <JWT>`. Angel One's current WebSocket documentation and official Python SDK specify the raw JWT value in the `Authorization` header. The REST market-data client correctly retains its separate `Bearer` authorization header.
- `backend/services/angelone/angelone-feed.service.ts`: centralized WebSocket handshake header construction and corrected it to send the raw JWT. Broker text rejection frames are now classified and reduced to a safe error code; raw broker responses are never forwarded to the browser.
- `src/pages/StockChartsPage.tsx`: buffers the latest validated live tick while REST quote/history requests are in flight, replays that tick after the REST responses resolve, and prevents a late REST snapshot from overwriting a newer WebSocket update. If a real WebSocket tick arrives before REST quote data, a tick-only quote can now display the actual LTP while previous-close/change values remain null.
- `src/utils/angelone-live-chart.ts`: extracted matching OHLC update logic and a 60-second buffer freshness guard. No historical series or volume is fabricated.
- `src/utils/angelone-live-quote.ts`: creates a tick-only quote from a valid broker tick when REST has not returned; never infers previous close/change.
- `src/pages/StockChartsPage.tsx`: marks last-tick provenance stale after 60 seconds without a new exchange tick, rather than continuing to label an old value as live.
- `tests/unit/phase14_angelone_feed_protocol.test.ts`, `tests/unit/angelone_live_chart.test.ts`: added protocol, message rejection, quote/chart race and stale-tick regression coverage.
- `.env.example`, `ENVIRONMENT_SETUP.md`: documented missing Angel One connection flags and the distinction between REST Bearer authorization and raw WebSocket JWT authorization.

### Focused checks for this repair

- TypeScript strict check of the pure chart/quote utility modules: passed.
- Transpiled isolated regression run: 16/16 passed. The feed protocol tests used a harmless `ws` module stub to test pure header/message helpers; this is not a live broker or full application integration test.
- TypeScript syntax transpilation checks of all changed TypeScript/TSX files: passed.
- Full repository `npm run lint`, `npm test`, build, and Playwright have not yet been rerun after this latest repair. Previous user-provided full-suite result was 150/150 tests before these 11 additional unit tests.
- Live Angel One REST/WebSocket operation remains unverified until the updated code is run with the user's own valid API key, client code, PIN/TOTP and registered IP/MAC configuration.


## Critical Angel One WebSocket authentication correction (2026-12-17)

- The active `AngelOneFeedService` had previously constructed its SmartAPI WebSocket handshake `Authorization` header as `Bearer <jwt>`. Angel One's WebSocket Streaming 2.0 request contract explicitly requires the JWT auth token received from Login API as the raw header value; the official Angel One SmartAPI Python SDK likewise passes `auth_token` unchanged. The REST HTTP quote/history clients correctly continue to use `Bearer` authentication and were not changed.
- `backend/services/angelone/angelone-feed.service.ts`: centralized WebSocket headers in `buildSmartApiWebSocketHeaders()` and removed the incorrect `Bearer ` prefix only from the WebSocket handshake. Added safe detection of failed text subscription acknowledgements and a handshake rejection event path that exposes only status/code, never raw broker payloads or credential headers.
- Added `tests/unit/phase14_angelone_feed_protocol.test.ts` to cover raw JWT handshake auth, success/failure subscription acknowledgements, and heartbeat pong handling.
- Live quote/chart flow: `src/pages/StockChartsPage.tsx` buffers valid early ticks while REST quote/history loads, replays a matching recent tick after REST completes, and downgrades quote freshness after 60 seconds without a tick. `src/utils/angelone-live-chart.ts` updates or appends a real tick-derived candle without fabricating volume/history. `src/utils/angelone-live-quote.ts` can display a validated tick when the initial REST quote is unavailable, while preserving unknown previous-close/change as null.
- Added `tests/unit/angelone_live_chart.test.ts` and expanded `tests/unit/angelone_live_quote.test.ts` for tick/chart consistency, early-tick handling, identity matching, and stale tick expiry.
- Added `setup-angelone-live-windows.ps1` to configure Personal Local Mode, detect local/public IP and MAC, and retain or create a 32-byte AES-256-GCM key without printing it. Script syntax was kept compatible with Windows PowerShell 5.1. The script does not set database credentials or print API/session secrets.
- No Angel One credentials/session were available in this environment; full broker login, WebSocket 101 handshake, live ticks, and chart updates remain to be confirmed on the user's machine.
- Official protocol references: Angel One SmartAPI WebSocket Streaming 2.0 docs (`https://smartapi.angelone.in/docs`) specify raw JWT in `Authorization`; official Angel One Python SDK (`https://github.com/angel-one/smartapi-python/blob/main/SmartApi/smartWebSocketV2.py`) sends `self.auth_token` unchanged.


## Latest isolated validation after WebSocket authentication fix

- Focused SmartAPI protocol + live chart + live quote tests: **16 passed, 0 failed** using Node's test runner on TypeScript-transpiled source. The WebSocket dependency was stubbed solely because these tests exercise pure header/rejection classifiers and do not instantiate a broker socket.
- Strict TypeScript check passed for `src/types/foundation.ts`, `src/utils/angelone-chart-buckets.ts`, `src/utils/angelone-live-chart.ts`, and `src/utils/angelone-live-quote.ts`.
- TypeScript transpile/syntax checks passed for the changed backend feed service, StockCharts page, utility modules and three relevant unit test files.
- The Windows setup script was adjusted to use `BitConverter` for 32-byte key hex generation, compatible with Windows PowerShell 5.1 as well as PowerShell 7.
- Full repository `npm run lint`, `npm test`, `npm run build`, and E2E suite have **not** been rerun after this latest WebSocket-auth change. Previous user-reported results remain: 150/150 unit tests, lint passed, build passed, E2E 9 passed / 2 skipped. User must rerun on Windows to verify the integrated archive.
- No live broker session was available here. Real Angel One login, WebSocket handshake acceptance, subscription acknowledgement, RELIANCE/TCS ticks and frontend display remain unverified pending the user's valid API/account session and local IP/MAC allow-list.
