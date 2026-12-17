# Angel One live price/chart repair

## Verified repository root cause

The active SmartAPI WebSocket V2 client was sending `Authorization: Bearer <JWT>`. Angel One's WebSocket V2 contract and its official Python SDK require the raw JWT in the WebSocket `Authorization` header. REST calls retain their separate `Authorization: Bearer <JWT>` header.

This mismatch can reject the SmartAPI WebSocket handshake, leaving the chart on a REST quote or historical close without live ticks.

## Additional chart fixes

- Buffer and replay a validated live tick if it arrives before the REST quote/historical-candle requests finish.
- Ensure a late REST quote does not overwrite a newer WebSocket tick.
- Allow a tick-only quote when the REST snapshot is unavailable; previous-close/change values remain null.
- Update the existing daily candle key and the selected intraday interval with actual ticks only.
- Do not invent candles or volume.
- Downgrade live provenance if the most recent tick is older than 60 seconds.
- Reduce broker subscription rejection messages to safe error codes; never relay raw broker payloads or credentials to the browser.

## Local setup

1. Run `setup-angelone-live-windows.ps1` once from the extracted project root. It preserves an existing valid AES-256 key and writes the required local mode/IP/MAC settings into `.env`.
2. Restart `npm run dev`.
3. Sign in to TradeSmart-AI and open **Account & Security**.
4. Save your own Angel One API key and client code, accept the credential consent, then enter your current broker PIN and six-digit TOTP through the login form.
5. Open Stock Charts, select NSE:TCS or NSE:RELIANCE, and select a supported interval (1m, 5m, 15m, 30m, 1h, 1D subject to entitlements).
6. Verify the `LIVE FEED` badge and `Last tick` time. If the feed says `WAITING FOR TICK`, `UNAVAILABLE`, or `SESSION EXPIRED`, check the account status and server terminal; do not treat a REST/historical value as live.

Do not share `.env`, API keys, PIN, TOTP, JWT, refresh tokens, or feed tokens. Personal Local Mode is for loopback-only local development, not hosted deployment.
