# TradeSmart AI — Security Architecture & Controls (Phase 4)

## 1. Password Storage & Credential Policy
- **Memory-Hard Hashing**: Passwords are hashed exclusively server-side using Node.js `crypto.scrypt` (`N=16384, r=8, p=1, keylen=64`) with a fresh cryptographically random 16-byte salt per password and compared via `crypto.timingSafeEqual`.
- **Password Policy**: Minimum 10 characters, maximum 128 characters, requiring uppercase, lowercase, digit, special character, no leading/trailing spaces, rejection of common weak passphrases, and rejection of substrings matching the user's email local part.
- **Timing-Safe Login**: Unknown-email login attempts run a dummy `scrypt` verification before returning a generic `401 INVALID_CREDENTIALS` response to prevent user enumeration.

## 2. Session Architecture & CSRF Defense
- **Access Tokens**: Short-lived (`900s` default) HS256 JWTs signed via `jose` (`iss: tradesmart-ai`, `aud: tradesmart-ai-api`), held strictly in React memory (`AuthContext`)—never written to `localStorage` or `sessionStorage`.
- **Refresh Tokens**: High-entropy opaque tokens stored in PostgreSQL (`refresh_sessions`) strictly as SHA-256 hex digests, delivered to browsers via `HttpOnly` cookies scoped to `/api/v1/auth`.
- **Rotation & Reuse Detection**: Every `POST /api/v1/auth/refresh` atomically revokes the used refresh session (`replaced_by_session_id`) and issues a new cookie in the same `family_id`. Replaying any previously revoked refresh token immediately revokes all sessions in that `family_id`, clears the cookie, and records an audit event (`REFRESH_TOKEN_REUSE_DETECTED`).
- **CSRF Protection**: Cookie-authenticated mutations (`/auth/refresh`, `/auth/logout`, `/auth/logout-all`) verify either a trusted `Origin` header matching allowed origins/host OR an explicit custom anti-CSRF header (`X-Requested-With: TradeSmartWeb`).

## 3. Authorization, RBAC & IDOR Protection
- **Live DB Claims Resolution**: `authGuard` verifies the JWT signature and loads the active user record from PostgreSQL on every protected request, enforcing `accountStatus === 'ACTIVE'` and resolving live `role` and `tier`.
- **Role Isolation**: `USER`, `SUPPORT`, and `ADMIN` roles exist; admin endpoints (`/api/v1/admin/*`) strictly enforce `['ADMIN']`. User profile updates (`PATCH /users/me`) explicitly reject attempts to pass `role`, `tier`, or `accountStatus` (`403`).
- **IDOR Prevention**: Every watchlist, watchlist item, portfolio tracker, tracked holding, and session endpoint verifies ownership (`resource.userId === req.auth.userId` and parent-child relation) before reading or mutating records.

## 4. Database, Input & Non-Custodial Safeguards
- **Parameterized SQL**: All PostgreSQL queries use Drizzle ORM parameterized builders (`pg` driver) with FK cascades, unique constraints, and numeric check constraints (`quantity > 0`, `average_purchase_price_inr > 0`).
- **Non-Custodial Boundary**: Request validators explicitly reject prohibited fields (`walletBalance`, `cashBalance`, `depositAmount`, `withdrawalAmount`, `orderType`, `executeTrade`, `brokerAccountId`).
- **Honest Unconfigured Dependencies**: Missing `DATABASE_URL` returns `503 DATABASE_NOT_CONFIGURED`; unconfigured SMTP returns `503 EMAIL_PROVIDER_NOT_CONFIGURED`—never exposing reset/verification tokens or simulating email delivery.
