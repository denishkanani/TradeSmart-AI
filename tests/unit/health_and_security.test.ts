import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { loadEnvConfig } from '../../backend/config/env';
import { isLoopbackAddress, isLoopbackHost, isStrictSameOriginMutation } from '../../backend/config/security';
import { createBackendApp } from '../../backend/app';
import { InMemoryRateLimiter } from '../../backend/middleware/rateLimiter';
import { sanitizeSymbolInput } from '../../backend/schemas/common.schema';
import { validateHistoricalQuery, validateQuoteQuery } from '../../backend/schemas/market.schema';
import { redactSensitiveText, sanitizeAuditMetadata } from '../../backend/services/audit/audit.logger';

test('isLoopbackAddress accepts IPv4 loopback addresses only', () => {
  assert.equal(isLoopbackAddress('127.0.0.1'), true);
  assert.equal(isLoopbackAddress('127.0.0.2'), true);
  assert.equal(isLoopbackAddress('127.255.255.254'), true);
  assert.equal(isLoopbackAddress('192.168.1.10'), false);
  assert.equal(isLoopbackAddress('10.0.0.1'), false);
  assert.equal(isLoopbackAddress('203.0.113.10'), false);
});

test('isLoopbackAddress accepts IPv6 loopback and IPv4-mapped loopback', () => {
  assert.equal(isLoopbackAddress('::1'), true);
  assert.equal(isLoopbackAddress('0:0:0:0:0:0:0:1'), true);
  assert.equal(isLoopbackAddress('::ffff:127.0.0.1'), true);
  assert.equal(isLoopbackAddress('::ffff:7f00:1'), true);
  assert.equal(isLoopbackAddress('::ffff:192.168.1.10'), false);
  assert.equal(isLoopbackAddress('2001:db8::1'), false);
});

test('isLoopbackAddress rejects missing, malformed and scoped addresses', () => {
  assert.equal(isLoopbackAddress(undefined), false);
  assert.equal(isLoopbackAddress(''), false);
  assert.equal(isLoopbackAddress('localhost'), false);
  assert.equal(isLoopbackAddress('127.0.0.999'), false);
  assert.equal(isLoopbackAddress('::1%lo0'), false);
});
test('isLoopbackHost accepts explicit loopback hosts and optional ports', () => {
  assert.equal(isLoopbackHost('localhost'), true);
  assert.equal(isLoopbackHost('localhost:3000'), true);
  assert.equal(isLoopbackHost('127.0.0.1:3000'), true);
  assert.equal(isLoopbackHost('[::1]:3000'), true);
});

test('isLoopbackHost rejects forwarded, remote and malformed hosts', () => {
  assert.equal(isLoopbackHost(undefined), false);
  assert.equal(isLoopbackHost('example.com'), false);
  assert.equal(isLoopbackHost('192.168.1.10:3000'), false);
  assert.equal(isLoopbackHost('localhost.attacker.com'), false);
  assert.equal(isLoopbackHost('localhost,example.com'), false);
  assert.equal(isLoopbackHost('user@localhost'), false);
  assert.equal(isLoopbackHost('localhost/path'), false);
});
test('isStrictSameOriginMutation accepts exact same-origin browser requests', () => {
  assert.equal(isStrictSameOriginMutation('http://localhost:3000', 'localhost:3000', 'same-origin', 'http'), true);
  assert.equal(isStrictSameOriginMutation('http://127.0.0.1:3000', '127.0.0.1:3000', 'same-origin', 'http'), true);
});

test('isStrictSameOriginMutation rejects cross-origin browser mutations', () => {
  assert.equal(isStrictSameOriginMutation('https://attacker.example', 'localhost:3000', 'cross-site', 'http'), false);
  assert.equal(isStrictSameOriginMutation('null', 'localhost:3000', 'same-origin', 'http'), false);
  assert.equal(isStrictSameOriginMutation('http://localhost:3000', '127.0.0.1:3000', 'same-origin', 'http'), false);
});

test('isStrictSameOriginMutation rejects protocol mismatch and malformed Origin', () => {
  assert.equal(isStrictSameOriginMutation('https://localhost:3000', 'localhost:3000', 'same-origin', 'http'), false);
  assert.equal(isStrictSameOriginMutation('http://localhost:3000/path', 'localhost:3000', 'same-origin', 'http'), false);
  assert.equal(isStrictSameOriginMutation('http://localhost:3000', 'localhost:3000', 'same-origin', undefined), false);
});
test('isStrictSameOriginMutation permits authenticated non-browser requests without Origin', () => {
  assert.equal(isStrictSameOriginMutation(undefined, 'localhost:3000', undefined, 'http'), true);
  assert.equal(isStrictSameOriginMutation(undefined, 'localhost:3000', 'cross-site', 'http'), false);
  assert.equal(isStrictSameOriginMutation(undefined, 'localhost:3000', 'same-site', 'http'), false);
  assert.equal(isStrictSameOriginMutation(undefined, 'localhost:3000', 'same-origin', 'http'), true);
});
test('symbol and market query validators enforce NSE/BSE rules and sanitize inputs', () => {
  assert.equal(sanitizeSymbolInput(' tcs '), 'TCS');
  assert.throws(() => sanitizeSymbolInput('TCS; DROP TABLE'), /Invalid Indian equity/);

  const validQuote = validateQuoteQuery({ exchange: 'bse', symbol: '500325' });
  assert.deepEqual(validQuote, { exchange: 'BSE', symbol: '500325' });

  assert.throws(() => validateQuoteQuery({ exchange: 'NASDAQ', symbol: 'AAPL' }), /NSE or BSE/);
  assert.throws(
    () => validateHistoricalQuery({ exchange: 'NSE', symbol: 'TCS', interval: '1D', limit: 5000 }),
    /Candle limit/,
  );
});

test('InMemoryRateLimiter enforces request ceilings and resets after window', () => {
  const limiter = new InMemoryRateLimiter({ windowMs: 10_000, maxRequests: 2 });
  assert.equal(limiter.consume('127.0.0.1', 1000).allowed, true);
  assert.equal(limiter.consume('127.0.0.1', 2000).allowed, true);
  assert.equal(limiter.consume('127.0.0.1', 3000).allowed, false);
  assert.equal(limiter.consume('127.0.0.1', 11_500).allowed, true);
});

test('sanitizeAuditMetadata redacts sensitive keys', () => {
  const result = sanitizeAuditMetadata({ symbol: 'TCS', apiKey: 'secret-123', token: 'jwt-abc' });
  assert.equal(result.symbol, 'TCS');
  assert.equal(result.apiKey, '[REDACTED]');
  assert.equal(result.token, '[REDACTED]');
});

test('Express foundation endpoints serve /api/v1/health, /api/v1/architecture, security headers, and 404 envelope', async () => {
  const env = loadEnvConfig({ NODE_ENV: 'test', PORT: '3000' });
  const { app } = createBackendApp(env);

  const server = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Expected ephemeral TCP port');
    }
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const healthRes = await fetch(`${baseUrl}/api/v1/health`);
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthRes.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.ok(healthRes.headers.get('x-request-id'));

    const healthJson = (await healthRes.json()) as {
      success: boolean;
      data: { status: string; phase: string };
    };
    assert.equal(healthJson.success, true);
    assert.equal(healthJson.data.status, 'ok');
    assert.equal(healthJson.data.phase, 'PHASE_1_FOUNDATION');

    const archRes = await fetch(`${baseUrl}/api/v1/architecture`);
    assert.equal(archRes.status, 200);
    const archJson = (await archRes.json()) as {
      success: boolean;
      data: { marketsSupported: string[]; registeredMarketProviders: unknown[] };
    };
    assert.equal(archJson.success, true);
    assert.deepEqual(archJson.data.marketsSupported, ['NSE', 'BSE']);
    assert.ok(archJson.data.registeredMarketProviders.length >= 4);

    const missingRes = await fetch(`${baseUrl}/api/v1/does-not-exist`);
    assert.equal(missingRes.status, 404);
    const missingJson = (await missingRes.json()) as {
      success: boolean;
      error: { code: string };
    };
    assert.equal(missingJson.success, false);
    assert.equal(missingJson.error.code, 'API_ENDPOINT_NOT_FOUND');
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
});


// Angel One Personal Local Mode HTTP integration tests.
test('Angel One Personal Local Mode rejects remote Host and ignores forwarded headers', async () => {
  const baseEnv = loadEnvConfig({ NODE_ENV: 'test', PORT: '3000' });

  const env = {
    ...baseEnv,
    angelOne: {
      ...baseEnv.angelOne,
      personalLocalMode: true,
    },
  };

  const context = createBackendApp(env);

  const server = await new Promise<http.Server>((resolve) => {
    const s = context.app.listen(0, '127.0.0.1', () => resolve(s));
  });

  const request = (
    port: number,
    headers: Record<string, string>,
  ): Promise<{ statusCode: number; body: string }> =>
    new Promise((resolve, reject) => {
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port,
          path: '/api/v1/users/me/angelone',
          method: 'GET',
          headers,
        },
        (res) => {
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (chunk: string) => {
            body += chunk;
          });
          res.on('end', () => {
            resolve({
              statusCode: res.statusCode ?? 0,
              body,
            });
          });
        },
      );

      req.on('error', reject);
      req.end();
    });

  try {
    const address = server.address();

    if (!address || typeof address === 'string') {
      throw new Error('Expected ephemeral TCP port');
    }

    // A non-loopback Host must be rejected before authentication.
    const remoteHostResponse = await request(address.port, {
      host: 'example.com',
    });

    assert.equal(remoteHostResponse.statusCode, 403);

    const remoteHostJson = JSON.parse(remoteHostResponse.body) as {
      success: boolean;
      error: { code: string };
    };

    assert.equal(remoteHostJson.success, false);
    assert.equal(remoteHostJson.error.code, 'ANGELONE_LOCAL_ACCESS_REQUIRED');

    // Forwarded headers must not override the actual Host or TCP peer.
    const forwardedHeadersResponse = await request(address.port, {
      host: 'localhost',
      'x-forwarded-for': '203.0.113.50',
      'x-forwarded-host': 'attacker.example',
    });

    // The request passes Local Mode and reaches authentication.
    assert.equal(forwardedHeadersResponse.statusCode, 401);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });

    await context.shutdown();
  }
});
// Angel One strict Origin HTTP integration test.
test('Angel One mutation routes reject cross-origin HTTP requests', async () => {
  const baseEnv = loadEnvConfig({ NODE_ENV: 'test', PORT: '3000' });

  const env = {
    ...baseEnv,
    corsAllowedOrigins: [
      ...baseEnv.corsAllowedOrigins,
      'http://attacker.example',
    ],
    angelOne: {
      ...baseEnv.angelOne,
      personalLocalMode: true,
    },
  };

  const context = createBackendApp(env);

  const server = await new Promise<http.Server>((resolve) => {
    const s = context.app.listen(0, '127.0.0.1', () => resolve(s));
  });

  const request = (
    port: number,
    method: 'PUT' | 'DELETE',
    options: {
      origin?: string;
      fetchSite?: string;
    } = {},
  ): Promise<{ statusCode: number; body: string }> =>
    new Promise((resolve, reject) => {
      const headers: Record<string, string> = {
        host: `localhost:${port}`,
      };

      if (options.origin !== undefined) {
        headers.origin = options.origin;
      }

      if (options.fetchSite !== undefined) {
        headers['sec-fetch-site'] = options.fetchSite;
      }

      const req = http.request(
        {
          hostname: '127.0.0.1',
          port,
          path: '/api/v1/users/me/angelone',
          method,
          headers,
        },
        (res) => {
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (chunk: string) => {
            body += chunk;
          });
          res.on('end', () => {
            resolve({
              statusCode: res.statusCode ?? 0,
              body,
            });
          });
        },
      );

      req.on('error', reject);
      req.end();
    });

  try {
    const address = server.address();

    if (!address || typeof address === 'string') {
      throw new Error('Expected ephemeral TCP port');
    }

    for (const method of ['PUT', 'DELETE'] as const) {
      const response = await request(address.port, method, {
        origin: 'http://attacker.example',
        fetchSite: 'cross-site',
      });

      assert.equal(response.statusCode, 403, `${method} should reject cross-origin request`);

      const json = JSON.parse(response.body) as {
        success: boolean;
        error: { code: string };
      };

      assert.equal(json.success, false);
      assert.equal(json.error.code, 'ANGELONE_ORIGIN_CHECK_FAILED');
    }

    const sameOriginResponse = await request(address.port, 'PUT', {
      origin: `http://localhost:${address.port}`,
      fetchSite: 'same-origin',
    });

    assert.equal(
      sameOriginResponse.statusCode,
      401,
      'Same-origin request should pass Origin protection and reach authentication.',
    );

    const cliResponse = await request(address.port, 'PUT');

    assert.equal(
      cliResponse.statusCode,
      401,
      'No-Origin CLI request should pass Origin protection and reach authentication.',
    );
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });

    await context.shutdown();
  }
});
// Audit logger security regression tests.
test('sanitizeAuditMetadata redacts Angel One secrets across aliases and nested structures', () => {
  const result = sanitizeAuditMetadata({
    symbol: 'TCS',
    clientCode: 'CLIENT-SECRET',
    client_code: 'CLIENT-SECRET-2',
    feedToken: 'FEED-SECRET',
    jwtToken: 'JWT-SECRET',
    pin: '1234',
    totp: '654321',
    nested: {
      api_key: 'API-SECRET',
      details: [
        { client_code: 'NESTED-CLIENT-SECRET' },
        { feed_token: 'NESTED-FEED-SECRET' },
      ],
    },
  });

  assert.equal(result.symbol, 'TCS');
  assert.equal(result.clientCode, '[REDACTED]');
  assert.equal(result.client_code, '[REDACTED]');
  assert.equal(result.feedToken, '[REDACTED]');
  assert.equal(result.jwtToken, '[REDACTED]');
  assert.equal(result.pin, '[REDACTED]');
  assert.equal(result.totp, '[REDACTED]');

  const nested = result.nested as Record<string, unknown>;
  assert.equal(nested.api_key, '[REDACTED]');

  const nestedDetails = nested.details as Array<Record<string, unknown>>;
  assert.deepEqual(nestedDetails, [
    { client_code: '[REDACTED]' },
    { feed_token: '[REDACTED]' },
  ]);
});

test('redactSensitiveText removes secrets from free text and preserves ordinary text', () => {
  const input =
    'symbol=TCS apiKey=API-SECRET Bearer eyJhbGciOiJIUzI1NiJ9.signature';

  const result = redactSensitiveText(input);

  assert.equal(result.includes('API-SECRET'), false);
  assert.equal(result.includes('eyJhbGciOiJIUzI1NiJ9.signature'), false);
  assert.match(result, /TCS/);
  assert.match(result, /\[REDACTED\]/);
});











