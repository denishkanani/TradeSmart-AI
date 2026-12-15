# TradeSmart AI — Redis Cache & Distributed Rate Limiting Architecture (Phase 12)

Last reviewed: `2026-12-12`

## 1. Design Principles

TradeSmart AI uses Redis (`ioredis`) for horizontal scalability across multiple API instances while preserving strict honesty and graceful degradation:
- **Never fake Redis availability**: When `REDIS_URL` is absent or `REDIS_ENABLED=false`, Redis health reports `Unconfigured` and the platform uses a bounded local in-memory TTL store (`MemoryCacheAdapter`).
- **Graceful fallback on transient outage**: If `REDIS_URL` is configured but Redis errors or disconnects, `DistributedCacheService` transitions cleanly to `Degraded` using local in-memory caching for hot paths without crashing API routes, and logs sanitized connectivity warnings (never leaking credentials or URLs with passwords).
- **Automatic recovery**: Periodic/on-demand `ping()` checks restore `Operational` state as soon as Redis recovers.
- **Provenance preservation**: Cached NSE/BSE market quotes, historical OHLCV bars, and index snapshots always serialize and return full `MarketDataProvenance` metadata.

---

## 2. Cache Layer Implementation

Location: `backend/services/cache/`

- `cache.interface.ts`: `DistributedCacheAdapter` interface (`get`, `set`, `del`, `delByPrefix`, `incrWithWindow`, `ping`, `getHealth`, `close`) plus `CacheHealthSnapshot`.
- `memory-cache.adapter.ts`: Bounded (`maxEntries`) LRU-evicting in-memory TTL cache and fixed-window counter fallback.
- `redis-cache.adapter.ts`: `ioredis`-backed distributed cache supporting `redis://` and `rediss://` (TLS), `keyPrefix`, bounded connect timeouts, non-blocking cursor-based `SCAN` prefix invalidation (avoiding `KEYS *`), and atomic Lua-free/pipeline `INCR` + `EXPIRE` window counting.
- `cache.service.ts`: `DistributedCacheService` orchestrating primary Redis adapter + fallback memory adapter, JSON serialization (`getJson`/`setJson`), single-flight/distributed helpers, and honest health state (`Operational`, `Degraded`, `Unconfigured`, `Unavailable`).

### Namespaces & Default TTLs
- `market:quote:{exchange}:{symbol}` — `30s–60s` (`MarketDataCacheService.getAsync` / `setAsync`)
- `market:indices:{exchange}` — `30s–60s`
- `market:ohlcv:{exchange}:{symbol}:{interval}` — `300s` (5 minutes)
- `market:instruments:{exchange}` — `3600s` (1 hour)
- `rl:{policy}:{key}` — per-policy sliding/fixed rate-limit window TTL

---

## 3. Distributed Rate Limiting Policies

Location: `backend/middleware/rateLimiter.ts`

Every API route group receives an explicit rate-limit policy backed by `DistributedCacheService.incrWithWindow()` so limits hold consistently across horizontal replicas:

| Policy | Scope | Default Window & Limit | Notes |
| --- | --- | --- | --- |
| `auth` | `/api/v1/auth/login`, `/register`, `/refresh` | 15m / 30 req | Stricter brute-force defense |
| `passwordReset` | `/api/v1/auth/forgot-password`, `/reset-password` | 15m / 10 req | Protects reset token flow |
| `publicMarketData` | `/api/v1/market/*` quotes & overview | 1m / 120 req | Supports active dashboard polling |
| `historicalMarketData` | `/api/v1/market/history` & screener heavy reads | 1m / 60 req | Protects upstream data quotas |
| `aiResearch` | `/api/v1/ai/*` & `/api/v1/intelligence/*` | 1m / 20 req | Controls LLM token costs |
| `paymentCheckout` | `/api/v1/subscription/checkout`, `/verify`, `/cancel` | 5m / 15 req | Prevents checkout order spam |
| `paymentWebhook` | `/api/v1/webhooks/payments/*` | 1m / 300 req | High ceiling for provider retries |
| `admin` | `/api/v1/admin/*` | 1m / 120 req | Protected behind `ADMIN` RBAC |
| `default` | All other `/api/v1/*` routes | 1m / 120 req | Excludes `/webhooks/` |

Responses include standard `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`, `X-RateLimit-Policy`, and `Retry-After` (on HTTP `429`), while `RateLimitTelemetryRecorder` feeds `ADMIN` monitoring counters.

---

## 4. Lifecycle & Graceful Shutdown

- `backend/app.ts` exposes `appCtx.shutdown()`, calling `distributedCache.shutdown()` (closing `ioredis` connections cleanly) and database pool shutdown hooks.
- `server.ts` traps `SIGINT` and `SIGTERM` to drain active HTTP connections (`10s` force-exit safeguard) and close Redis and PostgreSQL pools cleanly, while `sanitizeLogMessage()` ensures `REDIS_URL` passwords are never printed in error logs.
