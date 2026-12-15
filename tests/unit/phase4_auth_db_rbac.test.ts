import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { createBackendApp } from '../../backend/app';
import { loadEnvConfig } from '../../backend/config/env';
import { hashPassword, verifyPassword } from '../../backend/auth/password';
import { EntitlementService } from '../../backend/services/subscription/entitlement.service';
import { InMemoryRelationalStore } from '../helpers/inMemoryRelationalStore';

async function withServer(
  run: (baseUrl: string) => Promise<void>,
  deps?: { repository?: InMemoryRelationalStore; envOverrides?: Record<string, string> },
) {
  const env = loadEnvConfig({
    NODE_ENV: 'test',
    JWT_ACCESS_SECRET: 'test-access-secret-minimum-32-chars-ok',
    JWT_REFRESH_SECRET: 'test-refresh-secret-minimum-32-chars-ok',
    ...(deps?.envOverrides ?? {}),
  });
  const { app } = createBackendApp(env, deps?.repository ? { repository: deps.repository } : {});
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Expected TCP port address.');
  }
  const baseUrl = `http://127.0.0.1:${address.port}/api/v1`;
  try {
    await run(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function extractRefreshCookie(headers: Headers): string | null {
  const setCookie = headers.get('set-cookie');
  if (!setCookie) return null;
  const match = setCookie.match(/ts_refresh_token=([^;]+)/);
  return match ? `ts_refresh_token=${match[1]}` : null;
}

test('Password hashing uses scrypt with timing-safe verification', async () => {
  const hash = await hashPassword('StrongPass!2026');
  assert.ok(hash.startsWith('scrypt$'));
  assert.equal(await verifyPassword('StrongPass!2026', hash), true);
  assert.equal(await verifyPassword('WrongPass!2026', hash), false);
});

test('Unconfigured PostgreSQL fails honestly with 503 DATABASE_NOT_CONFIGURED instead of faking persistence', async () => {
  await withServer(async (baseUrl) => {
    const healthRes = await fetch(`${baseUrl}/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.data.status, 'ok');
    assert.equal(healthJson.data.database.status, 'NOT_CONFIGURED');

    const regRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Test Investor',
        email: 'investor@example.com',
        password: 'StrongPassword!99',
        acceptedTerms: true,
      }),
    });
    assert.equal(regRes.status, 503);
    const regJson = await regRes.json();
    assert.equal(regJson.error.code, 'DATABASE_NOT_CONFIGURED');
  });
});

test('Full Auth lifecycle: register, duplicate check, login, cookie CSRF check, refresh rotation, and reuse family revocation', async () => {
  const store = new InMemoryRelationalStore();
  await withServer(async (baseUrl) => {
    // Reject missing terms or weak password
    const weakRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Aarav Sharma',
        email: 'aarav@example.com',
        password: 'weak',
        acceptedTerms: true,
      }),
    });
    assert.equal(weakRes.status, 400);

    // Register valid user
    const regRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Aarav Sharma',
        email: 'Aarav@Example.com',
        password: 'StrongPassword!2026',
        acceptedTerms: true,
      }),
    });
    assert.equal(regRes.status, 201);
    const regBody = await regRes.json();
    assert.equal(regBody.data.user.email, 'aarav@example.com');
    assert.equal(regBody.data.user.role, 'USER');
    assert.equal(regBody.data.user.tier, 'FREE');
    assert.equal(regBody.data.user.passwordHash, undefined);
    assert.equal(regBody.data.refreshToken, undefined);
    assert.ok(typeof regBody.data.accessToken === 'string');

    const cookie1 = extractRefreshCookie(regRes.headers);
    assert.ok(cookie1, 'Expected HttpOnly refresh cookie to be set');

    // Duplicate registration blocked
    const dupRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Aarav Sharma',
        email: 'aarav@example.com',
        password: 'StrongPassword!2026',
        acceptedTerms: true,
      }),
    });
    assert.equal(dupRes.status, 409);

    // Invalid login returns generic 401
    const badLogin = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'aarav@example.com', password: 'WrongPassword!2026' }),
    });
    assert.equal(badLogin.status, 401);

    // Refresh without CSRF Origin/header rejected with 403
    const csrfFail = await fetch(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: cookie1 },
    });
    assert.equal(csrfFail.status, 403);

    // Refresh with anti-CSRF header succeeds & rotates cookie
    const refreshRes = await fetch(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: {
        Cookie: cookie1,
        'X-Requested-With': 'TradeSmartWeb',
      },
    });
    assert.equal(refreshRes.status, 200);
    const cookie2 = extractRefreshCookie(refreshRes.headers);
    assert.ok(cookie2 && cookie2 !== cookie1);

    // Replay old cookie1 -> triggers family-wide reuse revocation!
    const replayRes = await fetch(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: {
        Cookie: cookie1,
        'X-Requested-With': 'TradeSmartWeb',
      },
    });
    assert.equal(replayRes.status, 401);
    const replayJson = await replayRes.json();
    assert.equal(replayJson.error.code, 'REFRESH_TOKEN_REUSE_DETECTED');

    // Subsequent use of rotated cookie2 must ALSO fail because entire family was revoked
    const postRevokeRes = await fetch(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: {
        Cookie: cookie2,
        'X-Requested-With': 'TradeSmartWeb',
      },
    });
    assert.equal(postRevokeRes.status, 401);

    // Forgot password fails honestly when SMTP is unconfigured
    const forgotRes = await fetch(`${baseUrl}/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'aarav@example.com' }),
    });
    assert.equal(forgotRes.status, 503);
    const forgotJson = await forgotRes.json();
    assert.equal(forgotJson.error.code, 'EMAIL_PROVIDER_NOT_CONFIGURED');
  }, { repository: store });
});

test('Transaction rollback prevents partial user creation on DB failure', async () => {
  const store = new InMemoryRelationalStore();
  await assert.rejects(
    store.withTransaction(async (tx) => {
      await tx.createUser({
        fullName: 'Rollback User',
        email: 'rollback@example.com',
        passwordHash: 'scrypt$hash',
        role: 'USER',
        accountStatus: 'ACTIVE',
        termsAcceptedAt: new Date().toISOString(),
      });
      throw new Error('Simulated crash mid-transaction');
    }),
  );
  assert.equal(await store.findUserByEmail('rollback@example.com'), null);
});

test('RBAC, self-escalation blocking, Admin subscription assignment, and Quota enforcement', async () => {
  const store = new InMemoryRelationalStore();
  await withServer(async (baseUrl) => {
    const u1Res = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Standard User',
        email: 'user1@example.com',
        password: 'StrongPassword!2026',
        acceptedTerms: true,
      }),
    });
    const u1 = await u1Res.json();
    const user1Token = u1.data.accessToken as string;
    const user1Id = u1.data.user.id as string;

    // Self-escalation via PATCH /users/me blocked
    const escalateRes = await fetch(`${baseUrl}/users/me`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${user1Token}`,
      },
      body: JSON.stringify({ fullName: 'Hacker', role: 'ADMIN', tier: 'PAID' }),
    });
    assert.equal(escalateRes.status, 403);

    // Non-admin calling /admin/* blocked with 403
    const adminFail = await fetch(`${baseUrl}/admin/users/${user1Id}/subscription`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${user1Token}`,
      },
      body: JSON.stringify({ tier: 'PAID' }),
    });
    assert.equal(adminFail.status, 403);

    // Free tier allows 2 watchlists, rejects 3rd with 403 SUBSCRIPTION_QUOTA_EXCEEDED
    for (let i = 1; i <= 2; i += 1) {
      const wl = await fetch(`${baseUrl}/watchlists`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${user1Token}`,
        },
        body: JSON.stringify({ name: `Watchlist ${i}` }),
      });
      assert.equal(wl.status, 201);
    }
    const wl3 = await fetch(`${baseUrl}/watchlists`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${user1Token}`,
      },
      body: JSON.stringify({ name: 'Watchlist 3 Exceeds Free Quota' }),
    });
    assert.equal(wl3.status, 403);
    assert.equal((await wl3.json()).error.code, 'SUBSCRIPTION_QUOTA_EXCEEDED');

    // Register admin account and promote role in DB directly for admin bootstrap test
    const admRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Platform Admin',
        email: 'admin@example.com',
        password: 'VaultOps#2026!Secure',
        acceptedTerms: true,
      }),
    });
    assert.equal(admRes.status, 201);
    const adm = await admRes.json();
    await store.updateUserRole(adm.data.user.id, 'ADMIN');

    // Admin upgrades user1 to PAID tier
    const upgradeRes = await fetch(`${baseUrl}/admin/users/${user1Id}/subscription`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adm.data.accessToken}`,
      },
      body: JSON.stringify({ tier: 'PAID', billingCycle: 'MONTHLY', status: 'ACTIVE' }),
    });
    assert.equal(upgradeRes.status, 200);

    // User1 immediately receives PAID tier from live DB on /subscription/me & can create 3rd watchlist
    const subMeRes = await fetch(`${baseUrl}/subscription/me`, {
      headers: { Authorization: `Bearer ${user1Token}` },
    });
    const subMe = await subMeRes.json();
    assert.equal(subMe.data.effectiveTier, 'PAID');

    const wl3AfterUpgrade = await fetch(`${baseUrl}/watchlists`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${user1Token}`,
      },
      body: JSON.stringify({ name: 'Watchlist 3 Paid' }),
    });
    assert.equal(wl3AfterUpgrade.status, 201);

    // Essential disclosures always remain unlocked on FREE tier
    const ent = new EntitlementService(loadEnvConfig({ NODE_ENV: 'test' }));
    assert.equal(ent.hasFeatureAccess('FREE', 'essentialRiskDisclosures'), true);
  }, { repository: store });
});

test('IDOR ownership isolation, portfolio custody field blocking, null valuation, and restart persistence', async () => {
  const store = new InMemoryRelationalStore();
  let portfolioId = '';
  let holdingId = '';
  let watchlistId = '';

  await withServer(async (baseUrl) => {
    const aRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'User Alpha',
        email: 'alpha@example.com',
        password: 'NimbusEquity#2026!Ok',
        acceptedTerms: true,
      }),
    });
    assert.equal(aRes.status, 201);
    const tokenA = (await aRes.json()).data.accessToken as string;

    const bRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'User Beta',
        email: 'beta@example.com',
        password: 'VertexCapital#2026!Ok',
        acceptedTerms: true,
      }),
    });
    assert.equal(bRes.status, 201);
    const tokenB = (await bRes.json()).data.accessToken as string;

    // Alpha creates watchlist & symbol
    const wlRes = await fetch(`${baseUrl}/watchlists`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ name: 'Alpha NSE' }),
    });
    watchlistId = (await wlRes.json()).data.watchlist.id;

    const itemRes = await fetch(`${baseUrl}/watchlists/${watchlistId}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ exchange: 'NSE', symbol: 'TCS' }),
    });
    assert.equal(itemRes.status, 201);
    const itemJson = await itemRes.json();
    assert.equal(itemJson.data.validation.exchangeListingVerified, false);

    // Duplicate symbol prevented
    const dupItem = await fetch(`${baseUrl}/watchlists/${watchlistId}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ exchange: 'NSE', symbol: 'tcs' }),
    });
    assert.equal(dupItem.status, 409);

    // Alpha creates portfolio & holding
    const pfRes = await fetch(`${baseUrl}/portfolios`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ name: 'Long Term Core' }),
    });
    portfolioId = (await pfRes.json()).data.portfolio.id;

    // Custody field rejection
    const custodyReject = await fetch(`${baseUrl}/portfolios/${portfolioId}/holdings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        exchange: 'NSE',
        symbol: 'INFY',
        quantity: 5,
        averagePurchasePriceInr: 1500,
        purchaseDate: '2026-01-15',
        walletBalance: 50000,
      }),
    });
    assert.equal(custodyReject.status, 400);
    assert.equal((await custodyReject.json()).error.code, 'NON_CUSTODIAL_POLICY_VIOLATION');

    const holdRes = await fetch(`${baseUrl}/portfolios/${portfolioId}/holdings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        exchange: 'NSE',
        symbol: 'TCS',
        quantity: 10,
        averagePurchasePriceInr: 3500.5,
        purchaseDate: '2026-01-15',
        sector: 'IT',
        notes: 'Core holding',
      }),
    });
    assert.equal(holdRes.status, 201);
    const holdJson = await holdRes.json();
    holdingId = holdJson.data.holding.id;
    assert.equal(holdJson.data.summary.totalInvestedAmountInr, 35005);
    assert.equal(holdJson.data.summary.totalCurrentEstimatedValueInr, null);
    assert.equal(holdJson.data.summary.totalUnrealizedPnlInr, null);

    // User Beta IDOR attempts MUST all be blocked with 403
    const idorWatchlist = await fetch(`${baseUrl}/watchlists/${watchlistId}`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(idorWatchlist.status, 403);

    const idorPortfolio = await fetch(`${baseUrl}/portfolios/${portfolioId}`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(idorPortfolio.status, 403);

    const idorDeleteHolding = await fetch(`${baseUrl}/portfolios/${portfolioId}/holdings/${holdingId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(idorDeleteHolding.status, 403);
  }, { repository: store });

  // Simulate server restart against same persistent store
  await withServer(async (baseUrl) => {
    const loginAfterRestart = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alpha@example.com', password: 'NimbusEquity#2026!Ok' }),
    });
    assert.equal(loginAfterRestart.status, 200);
    const tokenA = (await loginAfterRestart.json()).data.accessToken as string;

    const pfAfterRestart = await fetch(`${baseUrl}/portfolios/${portfolioId}`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(pfAfterRestart.status, 200);
    const pfJson = await pfAfterRestart.json();
    assert.equal(pfJson.data.holdings.length, 1);
    assert.equal(pfJson.data.holdings[0].symbol, 'TCS');
  }, { repository: store });
});
