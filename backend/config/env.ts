/**
 * @fileoverview Validated environment configuration and secret redaction utilities.
 * All credentials remain server-side; missing optional Phase 2+ secrets are reported
 * honestly as unconfigured rather than mocked as active.
 */

import crypto from 'node:crypto';
import { assertSafeExternalUrl } from './security';

export type RuntimeEnvironment = 'development' | 'test' | 'production';
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export type DataFeedMode = 'LIVE' | 'DELAYED' | 'HISTORICAL' | 'MOCK';

export interface AppEnvConfig {
  nodeEnv: RuntimeEnvironment;
  port: number;
  appUrl: string;
  appOrigin: string;
  corsAllowedOrigins: string[];
  logLevel: LogLevel;
  gemini: {
    configured: boolean;
    apiKey: string | null;
    defaultModel: string;
  };
  ai: {
    provider: string;
    configured: boolean;
    defaultModel: string;
    timeoutMs: number;
    maxRetries: number;
    cacheTtlSeconds: number;
    maxInputTokens: number;
    maxOutputTokens: number;
    freeDailyRequests: number;
    paidDailyRequests: number;
    freeHistoryLimit: number;
    paidHistoryLimit: number;
  };
  news: {
    provider: string;
    configured: boolean;
  };
  database: {
    configured: boolean;
    url: string | null;
    poolMax: number;
    sslMode: string;
  };
  redis: {
    configured: boolean;
    enabled: boolean;
    url: string | null;
    connectTimeoutMs: number;
    defaultTtlSeconds: number;
    keyPrefix: string;
  };
  auth: {
    configured: boolean;
    jwtAccessSecret: string | null;
    jwtRefreshSecret: string | null;
    effectiveAccessSecret: string;
    effectiveRefreshSecret: string;
    accessTtlSeconds: number;
    refreshTtlSeconds: number;
    cookieDomain: string | null;
  };
  email: {
    provider: string;
    configured: boolean;
    from: string | null;
    smtpHost: string | null;
    smtpPort: number;
    smtpUser: string | null;
    smtpPass: string | null;
  };
  marketData: {
    activeProviderId: string;
    allowedModes: DataFeedMode[];
    explicitFeedMode: DataFeedMode | null;
    cacheTtlSeconds: number;
    timeoutMs: number;
    rateLimitPerMinute: number;
    freshThresholdSeconds: number;
    staleThresholdSeconds: number;
    allowMockEndpoints: boolean;
    baseUrlOverride: string | null;
    apiKey: string | null;
    apiSecret: string | null;
    nseHolidaysRaw: string | null;
    bseHolidaysRaw: string | null;
    specialSessionsRaw: string | null;
    credentialsConfigured: {
      kite: boolean;
      kiteAccessToken: boolean;
      upstox: boolean;
      upstoxAccessToken: boolean;
      twelveData: boolean;
      genericVendor: boolean;
    };
    providerCredentials: {
      kiteApiKey: string | null;
      kiteApiSecret: string | null;
      kiteAccessToken: string | null;
      upstoxApiKey: string | null;
      upstoxApiSecret: string | null;
      upstoxAccessToken: string | null;
      twelveDataApiKey: string | null;
    };
  };
  angelOne: {
    credentialEncryptionKey: string | null;
    userConnectionsEnabled: boolean;
    personalLocalMode: boolean;
    commercialApprovalConfirmed: boolean;
    clientLocalIp: string | null;
    clientPublicIp: string | null;
    macAddress: string | null;
  };
  rateLimit: {
    windowMs: number;
    maxRequests: number;
  };
  subscription: {
    currency: 'INR';
    paidMonthlyPriceInr: number | null;
    paidAnnualPriceInr: number | null;
    limits: {
      freeMaxWatchlists: number;
      freeMaxSymbolsPerWatchlist: number;
      freeMaxAlerts: number;
      paidMaxWatchlists: number;
      paidMaxSymbolsPerWatchlist: number;
      paidMaxAlerts: number;
    };
    paymentGatewayProvider: string;
    paymentGatewayConfigured: boolean;
    razorpay: {
      keyId: string | null;
      keySecret: string | null;
      webhookSecret: string | null;
      baseUrl: string;
    };
    cashfree: {
      appId: string | null;
      secretKey: string | null;
      webhookSecret: string | null;
      baseUrl: string;
      env: 'sandbox' | 'production';
    };
    generic: {
      publicKey: string | null;
      secretKey: string | null;
      webhookSecret: string | null;
      baseUrl: string | null;
    };
  };
  compliance: {
    gateEnabled: boolean;
    legalReviewCompleted: boolean;
    marketDataLicenseVerified: boolean;
    applicableRegistrationVerified: boolean;
    dataRetentionDays: number;
    grievanceOfficer: {
      name: string | null;
      email: string | null;
      phone: string | null;
      address: string | null;
    };
  };
  risk: {
    volLowMaxPct: number;
    volModerateMaxPct: number;
    volHighMaxPct: number;
    correlationMinSamples: number;
    scenarioMinPct: number;
    scenarioMaxPct: number;
    freeHistoryLimit: number;
    paidHistoryLimit: number;
    cacheTtlSeconds: number;
  };
  portfolio: {
    freeMaxPortfolios: number;
    paidMaxPortfolios: number;
    freeMaxTransactions: number;
    paidMaxTransactions: number;
    freeMaxAlerts: number;
    paidMaxAlerts: number;
    cacheTtlSeconds: number;
  };
  reports: {
    cacheTtlSeconds: number;
    freeHistoryLimit: number;
    paidHistoryLimit: number;
    staleThresholdSeconds: number;
    schedulerEnabled: boolean;
    schedulerPollIntervalMs: number;
    preMarketTimeIst: string;
    postMarketTimeIst: string;
    weeklyDayIst: number;
    weeklyTimeIst: string;
    maxJobRetries: number;
  };
  whatsapp: {
    provider: 'meta-cloud' | 'unconfigured';
    configured: boolean;
    accessToken: string | null;
    phoneNumberId: string | null;
    businessAccountId: string | null;
    apiVersion: string;
    appSecret: string | null;
    webhookVerifyToken: string | null;
    timeoutMs: number;
    maxRetries: number;
    rateLimitPerMinute: number;
    messageExpirySeconds: number;
    phoneHashPepper: string;
    phoneEncryptionKey: string;
  };
  notifications: {
    retentionDays: number;
    webhookReplayWindowSeconds: number;
  };
}

const VALID_MODES = new Set<DataFeedMode>([
  'LIVE',
  'DELAYED',
  'HISTORICAL',
  'MOCK',
]);

function parsePositiveInt(
  raw: string | undefined,
  fallback: number,
  min = 1,
  max = 1_000_000,
): number {
  if (!raw || raw.trim() === '') return fallback;

  const parsed = Number.parseInt(raw, 10);

  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    throw new Error(
      `Invalid numeric environment value "${raw}" (expected integer between ${min} and ${max}).`,
    );
  }

  return parsed;
}

function parseOptionalPositiveNumber(raw: string | undefined): number | null {
  if (!raw || raw.trim() === '') return null;

  const parsed = Number(raw.trim());

  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`Invalid optional numeric environment value "${raw}".`);
  }

  return parsed;
}

function parseBoundedNumber(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (!raw || raw.trim() === '') return fallback;

  const parsed = Number(raw.trim());

  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    throw new Error(
      `Invalid numeric environment value "${raw}" (expected number between ${min} and ${max}).`,
    );
  }

  return parsed;
}

function normalizeOptionalSecret(raw: string | undefined): string | null {
  if (!raw) return null;

  const trimmed = raw.trim();

  if (
    trimmed === '' ||
    trimmed === 'MY_GEMINI_API_KEY' ||
    trimmed === 'MY_APP_URL' ||
    trimmed.startsWith('REPLACE_WITH_')
  ) {
    return null;
  }

  return trimmed;
}

function parseRuntimeEnv(raw: string | undefined): RuntimeEnvironment {
  if (
    raw === 'production' ||
    raw === 'test' ||
    raw === 'development'
  ) {
    return raw;
  }

  return 'development';
}

function parseLogLevel(raw: string | undefined): LogLevel {
  if (
    raw === 'debug' ||
    raw === 'info' ||
    raw === 'warn' ||
    raw === 'error'
  ) {
    return raw;
  }

  return 'info';
}

function parseAllowedModes(raw: string | undefined): DataFeedMode[] {
  if (!raw || raw.trim() === '') {
    return ['MOCK', 'HISTORICAL'];
  }

  const items = raw
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);

  if (items.length === 0) {
    return ['MOCK', 'HISTORICAL'];
  }

  const modes: DataFeedMode[] = [];

  for (const item of items) {
    if (!VALID_MODES.has(item as DataFeedMode)) {
      throw new Error(
        `Unsupported MARKET_DATA_ALLOWED_MODES entry: "${item}".`,
      );
    }

    modes.push(item as DataFeedMode);
  }

  return modes;
}

export function loadEnvConfig(
  source: Record<string, string | undefined> = process.env,
): AppEnvConfig {
  const nodeEnv = parseRuntimeEnv(source.NODE_ENV);

  const angelOneCredentialEncryptionKey =
    normalizeOptionalSecret(source.ANGELONE_CREDENTIAL_ENCRYPTION_KEY);

  const angelOneUserConnectionsRequested =
    source.ANGELONE_USER_CONNECTIONS_ENABLED?.trim().toLowerCase() === 'true';

  const angelOnePersonalLocalModeRequested =
    source.ANGELONE_PERSONAL_LOCAL_MODE?.trim().toLowerCase() === 'true';

  const angelOneCommercialApprovalConfirmed =
    source.ANGELONE_COMMERCIAL_APPROVAL_CONFIRMED?.trim().toLowerCase() === 'true';

  const angelOneClientLocalIp =
    normalizeOptionalSecret(source.ANGELONE_CLIENT_LOCAL_IP);

  const angelOneClientPublicIp =
    normalizeOptionalSecret(source.ANGELONE_CLIENT_PUBLIC_IP);

  const angelOneMacAddress =
    normalizeOptionalSecret(source.ANGELONE_MAC_ADDRESS);

  if (
    angelOneUserConnectionsRequested &&
    angelOneCredentialEncryptionKey
  ) {
    const key = angelOneCredentialEncryptionKey;

    const isHexKey = /^[0-9a-fA-F]{64}$/.test(key);

    let isBase64Key = false;

    try {
      const decoded = Buffer.from(key, 'base64');

      isBase64Key =
        decoded.length === 32 &&
        decoded.toString('base64') === key;
    } catch {
      isBase64Key = false;
    }

    if (!isHexKey && !isBase64Key) {
      throw new Error(
        'ANGELONE_CREDENTIAL_ENCRYPTION_KEY must encode exactly 32 bytes as 64 hex characters or canonical base64.',
      );
    }
  }

  const angelOneUserConnectionsEnabled = Boolean(
    angelOneUserConnectionsRequested &&
    angelOneCredentialEncryptionKey,
  );

  if (nodeEnv === 'production' && angelOnePersonalLocalModeRequested) {
    throw new Error(
      'ANGELONE_PERSONAL_LOCAL_MODE is only permitted outside production.',
    );
  }

  const angelOnePersonalLocalMode = Boolean(
    angelOnePersonalLocalModeRequested && nodeEnv !== 'production',
  );

  const port = parsePositiveInt(source.PORT, 3000, 1, 65535);

  const appUrl =
    normalizeOptionalSecret(source.APP_URL) ?? `http://localhost:${port}`;

  const appOrigin = normalizeOptionalSecret(source.APP_ORIGIN) ?? appUrl;

  const corsRaw = source.CORS_ALLOWED_ORIGINS ?? appOrigin;

  const corsAllowedOrigins = corsRaw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  const geminiApiKey = normalizeOptionalSecret(source.GEMINI_API_KEY);
  const databaseUrl = normalizeOptionalSecret(source.DATABASE_URL);
  const redisUrl = normalizeOptionalSecret(source.REDIS_URL);

  const jwtAccessSecret = normalizeOptionalSecret(source.JWT_ACCESS_SECRET);
  const jwtRefreshSecret = normalizeOptionalSecret(source.JWT_REFRESH_SECRET);

  const effectiveAccessSecret =
    jwtAccessSecret ?? crypto.randomBytes(32).toString('hex');

  const effectiveRefreshSecret =
    jwtRefreshSecret ?? crypto.randomBytes(32).toString('hex');

  const emailProvider =
    source.EMAIL_PROVIDER?.trim().toLowerCase() || 'unconfigured';

  const smtpHost = normalizeOptionalSecret(source.SMTP_HOST);
  const smtpUser = normalizeOptionalSecret(source.SMTP_USER);
  const smtpPass = normalizeOptionalSecret(source.SMTP_PASS);
  const emailFrom = normalizeOptionalSecret(source.EMAIL_FROM);

  const emailConfigured = Boolean(
    emailProvider !== 'unconfigured' &&
    smtpHost &&
    smtpUser &&
    smtpPass &&
    emailFrom,
  );

  const kiteApiKey = normalizeOptionalSecret(source.KITE_API_KEY);
  const kiteApiSecret = normalizeOptionalSecret(source.KITE_API_SECRET);
  const kiteAccessToken = normalizeOptionalSecret(source.KITE_ACCESS_TOKEN);

  const kiteConfigured = Boolean(kiteApiKey && kiteApiSecret);

  const upstoxApiKey = normalizeOptionalSecret(source.UPSTOX_API_KEY);
  const upstoxApiSecret = normalizeOptionalSecret(source.UPSTOX_API_SECRET);
  const upstoxAccessToken = normalizeOptionalSecret(source.UPSTOX_ACCESS_TOKEN);

  const upstoxConfigured = Boolean(upstoxApiKey && upstoxApiSecret);

  const twelveDataApiKey = normalizeOptionalSecret(source.TWELVEDATA_API_KEY);
  const twelveDataConfigured = Boolean(twelveDataApiKey);

  const genericVendorApiKey = normalizeOptionalSecret(source.MARKET_DATA_API_KEY);
  const genericVendorApiSecret = normalizeOptionalSecret(source.MARKET_DATA_API_SECRET);
  const marketDataBaseUrl = normalizeOptionalSecret(source.MARKET_DATA_BASE_URL);

  if (marketDataBaseUrl) {
    assertSafeExternalUrl(marketDataBaseUrl, 'MARKET_DATA_BASE_URL', {
      allowLocalhost: nodeEnv !== 'production',
    });
  }

  const explicitFeedModeRaw =
    normalizeOptionalSecret(source.MARKET_DATA_FEED_MODE)?.toUpperCase() ?? null;

  if (
    explicitFeedModeRaw &&
    !VALID_MODES.has(explicitFeedModeRaw as DataFeedMode)
  ) {
    throw new Error(
      `Unsupported MARKET_DATA_FEED_MODE: "${explicitFeedModeRaw}".`,
    );
  }

  const paymentGatewayProviderRaw = (
    source.PAYMENT_PROVIDER?.trim() ||
    source.PAYMENT_GATEWAY_PROVIDER?.trim() ||
    'unconfigured'
  ).toLowerCase();

  const paymentGatewayProvider =
    paymentGatewayProviderRaw === 'razorpay' ||
    paymentGatewayProviderRaw === 'cashfree' ||
    paymentGatewayProviderRaw === 'generic'
      ? paymentGatewayProviderRaw
      : 'unconfigured';

  const razorpayKeyId = normalizeOptionalSecret(source.RAZORPAY_KEY_ID);
  const razorpayKeySecret = normalizeOptionalSecret(source.RAZORPAY_KEY_SECRET);
  const razorpayWebhookSecret = normalizeOptionalSecret(source.RAZORPAY_WEBHOOK_SECRET);

  const razorpayBaseUrl = assertSafeExternalUrl(
    normalizeOptionalSecret(source.RAZORPAY_BASE_URL) ??
      'https://api.razorpay.com/v1',
    'RAZORPAY_BASE_URL',
    { allowLocalhost: nodeEnv !== 'production' },
  );

  const razorpayConfigured = Boolean(
    razorpayKeyId &&
    razorpayKeySecret &&
    razorpayWebhookSecret,
  );

  const cashfreeAppId = normalizeOptionalSecret(source.CASHFREE_APP_ID);
  const cashfreeSecretKey = normalizeOptionalSecret(source.CASHFREE_SECRET_KEY);

  const cashfreeWebhookSecret =
    normalizeOptionalSecret(source.CASHFREE_WEBHOOK_SECRET) ??
    cashfreeSecretKey;

  const cashfreeEnv: 'sandbox' | 'production' =
    source.CASHFREE_ENV?.trim().toLowerCase() === 'production'
      ? 'production'
      : 'sandbox';

  const cashfreeBaseUrl = assertSafeExternalUrl(
    normalizeOptionalSecret(source.CASHFREE_BASE_URL) ??
      (cashfreeEnv === 'production'
        ? 'https://api.cashfree.com/pg'
        : 'https://sandbox.cashfree.com/pg'),
    'CASHFREE_BASE_URL',
    { allowLocalhost: nodeEnv !== 'production' },
  );

  const cashfreeConfigured = Boolean(
    cashfreeAppId &&
    cashfreeSecretKey &&
    cashfreeWebhookSecret,
  );

  const genericPaymentPublicKey = normalizeOptionalSecret(source.PAYMENT_PUBLIC_KEY);
  const genericPaymentSecretKey = normalizeOptionalSecret(source.PAYMENT_SECRET_KEY);
  const genericPaymentWebhookSecret = normalizeOptionalSecret(source.PAYMENT_WEBHOOK_SECRET);
  const genericPaymentBaseUrl = normalizeOptionalSecret(source.PAYMENT_BASE_URL);

  if (genericPaymentBaseUrl) {
    assertSafeExternalUrl(genericPaymentBaseUrl, 'PAYMENT_BASE_URL', {
      allowLocalhost: nodeEnv !== 'production',
    });
  }

  const genericPaymentConfigured = Boolean(
    genericPaymentPublicKey &&
    genericPaymentSecretKey &&
    genericPaymentWebhookSecret,
  );

  const paymentGatewayConfigured =
    (paymentGatewayProvider === 'razorpay' && razorpayConfigured) ||
    (paymentGatewayProvider === 'cashfree' && cashfreeConfigured) ||
    (paymentGatewayProvider === 'generic' && genericPaymentConfigured);

  const redisEnabledFlag = source.REDIS_ENABLED !== 'false';
  const redisConfigured = Boolean(redisUrl && redisEnabledFlag);

  const whatsappProviderRaw =
    source.WHATSAPP_PROVIDER?.trim().toLowerCase() || 'unconfigured';

  const whatsappProvider: 'meta-cloud' | 'unconfigured' =
    whatsappProviderRaw === 'meta-cloud' ? 'meta-cloud' : 'unconfigured';

  const whatsappAccessToken = normalizeOptionalSecret(source.WHATSAPP_ACCESS_TOKEN);
  const whatsappPhoneNumberId = normalizeOptionalSecret(source.WHATSAPP_PHONE_NUMBER_ID);
  const whatsappBusinessAccountId = normalizeOptionalSecret(source.WHATSAPP_BUSINESS_ACCOUNT_ID);
  const whatsappAppSecret = normalizeOptionalSecret(source.WHATSAPP_APP_SECRET);
  const whatsappWebhookVerifyToken = normalizeOptionalSecret(source.WHATSAPP_WEBHOOK_VERIFY_TOKEN);

  const whatsappConfigured = Boolean(
    whatsappProvider === 'meta-cloud' &&
    whatsappAccessToken &&
    whatsappPhoneNumberId,
  );

  const phoneHashPepper =
    normalizeOptionalSecret(source.WHATSAPP_PHONE_HASH_PEPPER) ??
    crypto
      .createHash('sha256')
      .update(`phone-pepper:${effectiveRefreshSecret}`)
      .digest('hex');

  const phoneEncryptionKey =
    normalizeOptionalSecret(source.WHATSAPP_PHONE_ENCRYPTION_KEY) ??
    crypto
      .createHash('sha256')
      .update(`phone-enc:${effectiveRefreshSecret}`)
      .digest('hex');

  const parseIstHhMm = (
    raw: string | undefined,
    fallback: string,
  ): string => {
    const clean = raw?.trim();

    if (!clean) return fallback;

    if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(clean)) {
      throw new Error(`Invalid IST HH:MM schedule time "${clean}".`);
    }

    return clean;
  };

  return {
    nodeEnv,
    port,
    appUrl,
    appOrigin,
    corsAllowedOrigins,
    logLevel: parseLogLevel(source.LOG_LEVEL),

    gemini: {
      configured: Boolean(geminiApiKey),
      apiKey: geminiApiKey,
      defaultModel: source.GEMINI_MODEL_DEFAULT?.trim() || 'gemini-4-hydrogen',
    },

    ai: {
      provider:
        source.AI_PROVIDER?.trim().toLowerCase() ||
        (geminiApiKey ? 'google-genai' : 'unconfigured'),

      configured: Boolean(
        (source.AI_PROVIDER?.trim().toLowerCase() || 'google-genai') ===
          'google-genai' &&
        geminiApiKey,
      ),

      defaultModel: source.GEMINI_MODEL_DEFAULT?.trim() || 'gemini-4-hydrogen',
      timeoutMs: parsePositiveInt(source.AI_TIMEOUT_MS, 20_000, 1000, 120_000),
      maxRetries: parsePositiveInt(source.AI_MAX_RETRIES, 2, 0, 5),
      cacheTtlSeconds: parsePositiveInt(source.AI_CACHE_TTL_SECONDS, 300, 15, 86_400),
      maxInputTokens: parsePositiveInt(source.AI_MAX_INPUT_TOKENS, 12_000, 1000, 128_000),
      maxOutputTokens: parsePositiveInt(source.AI_MAX_OUTPUT_TOKENS, 4096, 256, 32_768),
      freeDailyRequests: parsePositiveInt(source.AI_FREE_DAILY_REQUESTS, 5, 1, 500),
      paidDailyRequests: parsePositiveInt(source.AI_PAID_DAILY_REQUESTS, 100, 1, 5000),
      freeHistoryLimit: parsePositiveInt(source.AI_FREE_HISTORY_LIMIT, 10, 1, 200),
      paidHistoryLimit: parsePositiveInt(source.AI_PAID_HISTORY_LIMIT, 200, 1, 5000),
    },

    news: {
      provider: source.NEWS_PROVIDER?.trim().toLowerCase() || 'unconfigured',
      configured: false,
    },

    database: {
      configured: Boolean(databaseUrl),
      url: databaseUrl,
      poolMax: parsePositiveInt(source.DB_POOL_MAX, 10, 1, 100),
      sslMode: source.DB_SSL_MODE?.trim() || 'prefer',
    },

    redis: {
      configured: redisConfigured,
      enabled: redisEnabledFlag,
      url: redisUrl,
      connectTimeoutMs: parsePositiveInt(source.REDIS_CONNECT_TIMEOUT_MS, 2500, 200, 30_000),
      defaultTtlSeconds: parsePositiveInt(source.REDIS_DEFAULT_TTL_SECONDS, 60, 5, 86_400),
      keyPrefix: source.REDIS_KEY_PREFIX?.trim() || 'tradesmart:',
    },

    auth: {
      configured: Boolean(jwtAccessSecret && jwtRefreshSecret),
      jwtAccessSecret,
      jwtRefreshSecret,
      effectiveAccessSecret,
      effectiveRefreshSecret,
      accessTtlSeconds: parsePositiveInt(source.JWT_ACCESS_TTL_SECONDS, 900, 60, 86400),
      refreshTtlSeconds: parsePositiveInt(source.JWT_REFRESH_TTL_SECONDS, 604800, 300, 2_592_000),
      cookieDomain: normalizeOptionalSecret(source.AUTH_COOKIE_DOMAIN),
    },

    email: {
      provider: emailProvider,
      configured: emailConfigured,
      from: emailFrom,
      smtpHost,
      smtpPort: parsePositiveInt(source.SMTP_PORT, 587, 1, 65535),
      smtpUser,
      smtpPass,
    },

    marketData: {
      activeProviderId:
        source.MARKET_DATA_PROVIDER?.trim() ||
        source.MARKET_DATA_ACTIVE_PROVIDER?.trim() ||
        (nodeEnv === 'production' ? 'unconfigured' : 'mock-deterministic'),

      allowedModes: parseAllowedModes(source.MARKET_DATA_ALLOWED_MODES),
      explicitFeedMode: (explicitFeedModeRaw as DataFeedMode | null) ?? null,

      cacheTtlSeconds: parsePositiveInt(
        source.MARKET_DATA_CACHE_TTL ?? source.MARKET_DATA_CACHE_TTL_SECONDS,
        60,
        1,
        86400,
      ),

      timeoutMs: parsePositiveInt(source.MARKET_DATA_TIMEOUT_MS, 8000, 500, 60_000),
      rateLimitPerMinute: parsePositiveInt(source.MARKET_DATA_RATE_LIMIT, 55, 1, 10_000),
      freshThresholdSeconds: parsePositiveInt(source.MARKET_DATA_FRESH_THRESHOLD_SECONDS, 60, 5, 86400),
      staleThresholdSeconds: parsePositiveInt(source.MARKET_DATA_STALE_THRESHOLD_SECONDS, 1800, 30, 604_800),
      allowMockEndpoints: source.MARKET_DATA_ALLOW_MOCK_ENDPOINTS === 'true',
      baseUrlOverride: marketDataBaseUrl,
      apiKey: genericVendorApiKey,
      apiSecret: genericVendorApiSecret,
      nseHolidaysRaw: normalizeOptionalSecret(source.MARKET_DATA_NSE_HOLIDAYS),
      bseHolidaysRaw: normalizeOptionalSecret(source.MARKET_DATA_BSE_HOLIDAYS),
      specialSessionsRaw: normalizeOptionalSecret(source.MARKET_DATA_SPECIAL_SESSIONS),

      credentialsConfigured: {
        kite: kiteConfigured,
        kiteAccessToken: Boolean(kiteApiKey && kiteAccessToken),
        upstox: upstoxConfigured,
        upstoxAccessToken: Boolean(upstoxAccessToken),

        twelveData:
          twelveDataConfigured ||
          Boolean(
            genericVendorApiKey &&
            (
              source.MARKET_DATA_PROVIDER?.trim() === 'twelvedata-delayed' ||
              source.MARKET_DATA_ACTIVE_PROVIDER?.trim() === 'twelvedata-delayed'
            ),
          ),

        genericVendor: Boolean(genericVendorApiKey),
      },

      providerCredentials: {
        kiteApiKey,
        kiteApiSecret,
        kiteAccessToken,
        upstoxApiKey,
        upstoxApiSecret,
        upstoxAccessToken,
        twelveDataApiKey,
      },
    },

    angelOne: {
      credentialEncryptionKey: angelOneCredentialEncryptionKey,
      userConnectionsEnabled: angelOneUserConnectionsEnabled,
      personalLocalMode: angelOnePersonalLocalMode,
      commercialApprovalConfirmed: angelOneCommercialApprovalConfirmed,
      clientLocalIp: angelOneClientLocalIp,
      clientPublicIp: angelOneClientPublicIp,
      macAddress: angelOneMacAddress,
    },

    rateLimit: {
      windowMs: parsePositiveInt(source.RATE_LIMIT_WINDOW_MS, 60_000, 1000, 3_600_000),
      maxRequests: parsePositiveInt(source.RATE_LIMIT_MAX_REQUESTS, 120, 1, 100_000),
    },

    subscription: {
      currency: 'INR',
      paidMonthlyPriceInr: parseOptionalPositiveNumber(source.SUBSCRIPTION_PAID_MONTHLY_INR),
      paidAnnualPriceInr: parseOptionalPositiveNumber(source.SUBSCRIPTION_PAID_ANNUAL_INR),

      limits: {
        freeMaxWatchlists: parsePositiveInt(source.SUBSCRIPTION_FREE_MAX_WATCHLISTS, 2, 1, 100),

        freeMaxSymbolsPerWatchlist: parsePositiveInt(
          source.SUBSCRIPTION_FREE_MAX_SYMBOLS_PER_WATCHLIST,
          10,
          1,
          500,
        ),

        freeMaxAlerts: parsePositiveInt(source.SUBSCRIPTION_FREE_MAX_ALERTS, 3, 1, 100),
        paidMaxWatchlists: parsePositiveInt(source.SUBSCRIPTION_PAID_MAX_WATCHLISTS, 25, 1, 500),

        paidMaxSymbolsPerWatchlist: parsePositiveInt(
          source.SUBSCRIPTION_PAID_MAX_SYMBOLS_PER_WATCHLIST,
          100,
          1,
          2000,
        ),

        paidMaxAlerts: parsePositiveInt(source.SUBSCRIPTION_PAID_MAX_ALERTS, 100, 1, 2000),
      },

      paymentGatewayProvider,
      paymentGatewayConfigured,

      razorpay: {
        keyId: razorpayKeyId,
        keySecret: razorpayKeySecret,
        webhookSecret: razorpayWebhookSecret,
        baseUrl: razorpayBaseUrl,
      },

      cashfree: {
        appId: cashfreeAppId,
        secretKey: cashfreeSecretKey,
        webhookSecret: cashfreeWebhookSecret,
        baseUrl: cashfreeBaseUrl,
        env: cashfreeEnv,
      },

      generic: {
        publicKey: genericPaymentPublicKey,
        secretKey: genericPaymentSecretKey,
        webhookSecret: genericPaymentWebhookSecret,
        baseUrl: genericPaymentBaseUrl,
      },
    },

    compliance: {
      // Reflect the actual configured flag. Production validation below fails closed
      // when this is false or unset; do not mask an unsafe production setting here.
      gateEnabled:
        source.COMPLIANCE_GATE_ENABLED?.trim().toLowerCase() === 'true',

      legalReviewCompleted: source.LEGAL_REVIEW_COMPLETED === 'true',
      marketDataLicenseVerified: source.MARKET_DATA_LICENSE_VERIFIED === 'true',
      applicableRegistrationVerified: source.APPLICABLE_REGISTRATION_VERIFIED === 'true',
      dataRetentionDays: parsePositiveInt(source.DATA_RETENTION_DAYS, 365, 30, 3650),

      grievanceOfficer: {
        name: normalizeOptionalSecret(source.GRIEVANCE_OFFICER_NAME),
        email: normalizeOptionalSecret(source.GRIEVANCE_OFFICER_EMAIL),
        phone: normalizeOptionalSecret(source.GRIEVANCE_OFFICER_PHONE),
        address: normalizeOptionalSecret(source.GRIEVANCE_OFFICER_ADDRESS),
      },
    },

    risk: {
      volLowMaxPct: parseBoundedNumber(source.RISK_VOL_LOW_MAX, 15, 1, 100),
      volModerateMaxPct: parseBoundedNumber(source.RISK_VOL_MODERATE_MAX, 30, 2, 150),
      volHighMaxPct: parseBoundedNumber(source.RISK_VOL_HIGH_MAX, 50, 5, 300),
      correlationMinSamples: parsePositiveInt(source.RISK_CORRELATION_MIN_SAMPLES, 20, 5, 252),
      scenarioMinPct: parseBoundedNumber(source.RISK_SCENARIO_MIN_PCT, -60, -90, -1),
      scenarioMaxPct: parseBoundedNumber(source.RISK_SCENARIO_MAX_PCT, 60, 1, 200),
      freeHistoryLimit: parsePositiveInt(source.RISK_FREE_HISTORY_LIMIT, 10, 1, 100),
      paidHistoryLimit: parsePositiveInt(source.RISK_PAID_HISTORY_LIMIT, 200, 1, 2000),
      cacheTtlSeconds: parsePositiveInt(source.RISK_CACHE_TTL_SECONDS, 300, 15, 86_400),
    },

    portfolio: {
      freeMaxPortfolios: parsePositiveInt(source.PORTFOLIO_FREE_MAX_PORTFOLIOS, 1, 1, 50),
      paidMaxPortfolios: parsePositiveInt(source.PORTFOLIO_PAID_MAX_PORTFOLIOS, 10, 1, 200),
      freeMaxTransactions: parsePositiveInt(source.PORTFOLIO_FREE_MAX_TRANSACTIONS, 50, 5, 5000),
      paidMaxTransactions: parsePositiveInt(source.PORTFOLIO_PAID_MAX_TRANSACTIONS, 5000, 50, 100_000),
      freeMaxAlerts: parsePositiveInt(source.PORTFOLIO_FREE_MAX_ALERTS, 3, 1, 50),
      paidMaxAlerts: parsePositiveInt(source.PORTFOLIO_PAID_MAX_ALERTS, 50, 1, 500),
      cacheTtlSeconds: parsePositiveInt(source.PORTFOLIO_CACHE_TTL_SECONDS, 60, 5, 3600),
    },

    reports: {
      cacheTtlSeconds: parsePositiveInt(source.REPORT_CACHE_TTL_SECONDS, 300, 15, 86_400),
      freeHistoryLimit: parsePositiveInt(source.REPORT_FREE_HISTORY_LIMIT, 5, 1, 100),
      paidHistoryLimit: parsePositiveInt(source.REPORT_PAID_HISTORY_LIMIT, 90, 5, 1000),
      staleThresholdSeconds: parsePositiveInt(source.REPORT_STALE_THRESHOLD_SECONDS, 86_400, 300, 604_800),
      schedulerEnabled: source.REPORT_SCHEDULER_ENABLED === 'true',
      schedulerPollIntervalMs: parsePositiveInt(source.REPORT_SCHEDULER_POLL_MS, 60_000, 5_000, 3_600_000),
      preMarketTimeIst: parseIstHhMm(source.REPORT_PRE_MARKET_IST, '08:50'),
      postMarketTimeIst: parseIstHhMm(source.REPORT_POST_MARKET_IST, '15:45'),
      weeklyDayIst: parsePositiveInt(source.REPORT_WEEKLY_DAY_IST, 5, 0, 6),
      weeklyTimeIst: parseIstHhMm(source.REPORT_WEEKLY_TIME_IST, '16:15'),
      maxJobRetries: parsePositiveInt(source.REPORT_SCHEDULER_MAX_RETRIES, 3, 1, 10),
    },

    whatsapp: {
      provider: whatsappProvider,
      configured: whatsappConfigured,
      accessToken: whatsappAccessToken,
      phoneNumberId: whatsappPhoneNumberId,
      businessAccountId: whatsappBusinessAccountId,
      apiVersion: source.WHATSAPP_API_VERSION?.trim() || 'v21.0',
      appSecret: whatsappAppSecret,
      webhookVerifyToken: whatsappWebhookVerifyToken,
      timeoutMs: parsePositiveInt(source.WHATSAPP_TIMEOUT_MS, 10_000, 1_000, 60_000),
      maxRetries: parsePositiveInt(source.WHATSAPP_MAX_RETRIES, 3, 0, 6),
      rateLimitPerMinute: parsePositiveInt(source.WHATSAPP_RATE_LIMIT_PER_MIN, 20, 1, 1000),
      messageExpirySeconds: parsePositiveInt(source.WHATSAPP_MESSAGE_EXPIRY_SECONDS, 86_400, 60, 604_800),
      phoneHashPepper,
      phoneEncryptionKey,
    },

    notifications: {
      retentionDays: parsePositiveInt(source.NOTIFICATION_RETENTION_DAYS, 90, 7, 3650),

      webhookReplayWindowSeconds: parsePositiveInt(
        source.WHATSAPP_WEBHOOK_REPLAY_WINDOW_SECONDS,
        300,
        30,
        3600,
      ),
    },
  };
}

/**
 * Returns a safe, public-ready diagnostic summary with all secret material stripped.
 */
export function getSafeConfigSummary(config: AppEnvConfig) {
  return {
    nodeEnv: config.nodeEnv,
    port: config.port,

    services: {
      geminiAi: {
        configured: config.gemini.configured,
        defaultModel: config.gemini.defaultModel,
      },

      aiIntelligence: {
        provider: config.ai.provider,
        configured: config.ai.configured,
        defaultModel: config.ai.defaultModel,
        timeoutMs: config.ai.timeoutMs,
      },

      newsIntelligence: {
        provider: config.news.provider,
        configured: config.news.configured,
      },

      postgresql: {
        configured: config.database.configured,
      },

      redisCache: {
        configured: config.redis.configured,
        enabled: config.redis.enabled,
        keyPrefix: config.redis.keyPrefix,
        defaultTtlSeconds: config.redis.defaultTtlSeconds,
        fallback: 'in-memory-ttl',
      },

      authentication: {
        configured: config.auth.configured,
      },

      emailDelivery: {
        provider: config.email.provider,
        configured: config.email.configured,
      },

      subscriptionBilling: {
        provider: config.subscription.paymentGatewayProvider,
        configured: config.subscription.paymentGatewayConfigured,

        pricingConfigured:
          config.subscription.paidMonthlyPriceInr !== null ||
          config.subscription.paidAnnualPriceInr !== null,
      },

      complianceGate: {
        enabled: config.compliance.gateEnabled,
        legalReviewCompleted: config.compliance.legalReviewCompleted,
        marketDataLicenseVerified: config.compliance.marketDataLicenseVerified,
        applicableRegistrationVerified: config.compliance.applicableRegistrationVerified,
        dataRetentionDays: config.compliance.dataRetentionDays,
      },
    },

    marketData: {
      activeProviderId: config.marketData.activeProviderId,
      allowedModes: config.marketData.allowedModes,
      cacheTtlSeconds: config.marketData.cacheTtlSeconds,
      timeoutMs: config.marketData.timeoutMs,
      rateLimitPerMinute: config.marketData.rateLimitPerMinute,
      brokerAdaptersConfigured: config.marketData.credentialsConfigured,
    },

    angelOne: {
      configured: Boolean(config.angelOne.credentialEncryptionKey),
      userConnectionsEnabled: config.angelOne.userConnectionsEnabled,
      personalLocalMode: config.angelOne.personalLocalMode,
      commercialApprovalConfirmed:
        config.angelOne.commercialApprovalConfirmed,

      networkIdentityConfigured: Boolean(
        config.angelOne.clientLocalIp &&
        config.angelOne.clientPublicIp &&
        config.angelOne.macAddress,
      ),

      privatePerUserConnections: true,
    },

    riskEngine: {
      volLowMaxPct: config.risk.volLowMaxPct,
      volModerateMaxPct: config.risk.volModerateMaxPct,
      volHighMaxPct: config.risk.volHighMaxPct,
      correlationMinSamples: config.risk.correlationMinSamples,
      scenarioMinPct: config.risk.scenarioMinPct,
      scenarioMaxPct: config.risk.scenarioMaxPct,
    },

    portfolioEngine: {
      freeMaxPortfolios: config.portfolio.freeMaxPortfolios,
      paidMaxPortfolios: config.portfolio.paidMaxPortfolios,
      freeMaxTransactions: config.portfolio.freeMaxTransactions,
      paidMaxTransactions: config.portfolio.paidMaxTransactions,
      freeMaxAlerts: config.portfolio.freeMaxAlerts,
      paidMaxAlerts: config.portfolio.paidMaxAlerts,
    },

    reportsAndNotifications: {
      schedulerEnabled: config.reports.schedulerEnabled,
      preMarketTimeIst: config.reports.preMarketTimeIst,
      postMarketTimeIst: config.reports.postMarketTimeIst,
      weeklyDayIst: config.reports.weeklyDayIst,
      weeklyTimeIst: config.reports.weeklyTimeIst,
      whatsappProvider: config.whatsapp.provider,
      whatsappConfigured: config.whatsapp.configured,
      whatsappWebhookSecretConfigured: Boolean(config.whatsapp.appSecret),
      notificationRetentionDays: config.notifications.retentionDays,
    },
  };
}

export interface ProductionConfigValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

/**
 * Validates mandatory security and infrastructure configuration required for production startup.
 * Fails safely when critical production secrets or constraints are missing or insecure.
 */
export function validateProductionConfig(
  config: AppEnvConfig,
): ProductionConfigValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!config.auth.jwtAccessSecret || config.auth.jwtAccessSecret.length < 32) {
    errors.push(
      'JWT_ACCESS_SECRET must be explicitly configured with at least 32 characters in production.',
    );
  }

  if (!config.auth.jwtRefreshSecret || config.auth.jwtRefreshSecret.length < 32) {
    errors.push(
      'JWT_REFRESH_SECRET must be explicitly configured with at least 32 characters in production.',
    );
  }

  if (
    config.auth.jwtAccessSecret &&
    config.auth.jwtRefreshSecret &&
    config.auth.jwtAccessSecret === config.auth.jwtRefreshSecret
  ) {
    errors.push(
      'JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be distinct values.',
    );
  }

  if (!config.database.configured || !config.database.url) {
    errors.push(
      'DATABASE_URL is mandatory in production so user data and sessions persist durably.',
    );
  }

  if (config.corsAllowedOrigins.some((o) => o === '*' || o.includes('*'))) {
    errors.push(
      'CORS_ALLOWED_ORIGINS must not contain wildcard (*) entries in production.',
    );
  }

  if (
    config.marketData.allowMockEndpoints ||
    config.marketData.activeProviderId === 'mock-deterministic'
  ) {
    errors.push(
      'Mock market data provider cannot be enabled on production endpoints (MARKET_DATA_ALLOW_MOCK_ENDPOINTS must be false).',
    );
  }

  if (
    config.marketData.activeProviderId === 'unconfigured' ||
    !config.compliance.marketDataLicenseVerified
  ) {
    errors.push(
      'A configured market data provider with verified commercial redistribution licensing is required for production.',
    );
  }

  if (
    config.subscription.paymentGatewayProvider !== 'unconfigured' &&
    !config.subscription.paymentGatewayConfigured
  ) {
    errors.push(
      `PAYMENT_PROVIDER="${config.subscription.paymentGatewayProvider}" is selected, but its API keys/webhook secret are incomplete.`,
    );
  }

  if (!config.redis.configured) {
    warnings.push(
      'REDIS_URL is not configured; distributed cache and rate limiting fall back to single-instance memory.',
    );
  }

  if (!config.compliance.gateEnabled) {
    errors.push(
      'COMPLIANCE_GATE_ENABLED must be true in production; regulatory verification gating cannot be disabled.',
    );
  }

  if (
    config.appOrigin.startsWith('http://') &&
    !config.appOrigin.includes('localhost') &&
    !config.appOrigin.includes('127.0.0.1')
  ) {
    warnings.push(
      'APP_ORIGIN uses http:// in production; HTTPS TLS termination is strongly recommended.',
    );
  }

  if (
    !config.compliance.grievanceOfficer.name ||
    !config.compliance.grievanceOfficer.email
  ) {
    warnings.push(
      'GRIEVANCE_OFFICER_NAME and GRIEVANCE_OFFICER_EMAIL should be configured before public launch.',
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

export function assertProductionStartupConfig(config: AppEnvConfig): void {
  const result = validateProductionConfig(config);

  for (const warning of result.warnings) {
    console.warn(`[Production Config Warning] ${warning}`);
  }

  if (!result.valid) {
    throw new Error(
      `Invalid production configuration:\n- ${result.errors.join('\n- ')}`,
    );
  }
}