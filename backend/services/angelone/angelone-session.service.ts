/**
 * Angel One private session manager.
 *
 * - JWT, refresh token and feed token remain memory-only.
 * - PIN and TOTP are never persisted.
 * - Sessions expire at midnight Asia/Kolkata.
 * - No order execution methods are implemented.
 */

import { EventEmitter } from 'node:events';
import type { AppEnvConfig } from '../../config/env';
import { HttpApiError } from '../../middleware/errorHandler';

export interface AngelOneLoginCredentials {
  apiKey: string;
  clientCode: string;
}

interface AngelOneLoginResponse {
  status?: boolean | string;
  message?: string;
  errorcode?: string;
  data?: {
    jwtToken?: string;
    refreshToken?: string;
    feedToken?: string;
  } | null;
}

export interface AngelOneSession {
  userId: string;
  clientCode: string;
  apiKey: string;
  jwtToken: string;
  refreshToken: string;
  feedToken: string;
  expiresAt: number;
  connectedAt: string;
}

export interface AngelOneSafeSession {
  connected: true;
  clientCode: string;
  connectedAt: string;
  expiresAt: string;
}

function nextIndiaMidnight(now: number): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(now));

  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));

  const year = Number(values.year);
  const month = Number(values.month);
  const day = Number(values.day);

  // India is UTC+05:30. Convert the next local midnight to UTC.
  let midnightUtc = Date.UTC(year, month - 1, day + 1) - (330 * 60 * 1000);

  if (midnightUtc <= now) {
    midnightUtc += 24 * 60 * 60 * 1000;
  }

  return midnightUtc;
}

export class AngelOneSessionService extends EventEmitter {
  private readonly sessions = new Map<string, AngelOneSession>();
  private readonly refreshInFlight = new Map<string, Promise<AngelOneSafeSession | null>>();
  private readonly refreshTimer: ReturnType<typeof setInterval>;

  constructor(private readonly env: AppEnvConfig) {
    super();
    this.refreshTimer = setInterval(() => {
      void this.refreshExpiringSessions();
    }, 30_000);
    this.refreshTimer.unref?.();
  }

  async login(
    userId: string,
    credentials: AngelOneLoginCredentials,
    pin: string,
    totp: string,
  ): Promise<AngelOneSafeSession> {
    if (!this.env.angelOne.personalLocalMode &&
        !this.env.angelOne.commercialApprovalConfirmed) {
      throw new HttpApiError(
        503,
        'ANGELONE_CONNECTIONS_UNAVAILABLE',
        'Angel One sessions are unavailable outside Personal Local Mode until hosted connectivity is approved.',
      );
    }

    if (
      !pin ||
      pin.length < 4 ||
      pin.length > 16 ||
      !/^\d+$/.test(pin) ||
      !/^\d{6}$/.test(totp)
    ) {
      throw new HttpApiError(
        400,
        'ANGELONE_LOGIN_INPUT_INVALID',
        'A valid PIN and six-digit authenticator code are required.',
      );
    }

    const config = this.env.angelOne;

    if (
      !config.clientLocalIp ||
      !config.clientPublicIp ||
      !config.macAddress
    ) {
      throw new HttpApiError(
        503,
        'ANGELONE_CLIENT_HEADERS_UNCONFIGURED',
        'Angel One client IP and MAC address configuration is incomplete.',
      );
    }

    let response: Response;

    try {
      response = await fetch(
        'https://apiconnect.angelone.in/rest/auth/angelbroking/user/v1/loginByPassword',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-UserType': 'USER',
            'X-SourceID': 'WEB',
            'X-ClientLocalIP': config.clientLocalIp,
            'X-ClientPublicIP': config.clientPublicIp,
            'X-MACAddress': config.macAddress,
            'X-PrivateKey': credentials.apiKey,
          },
          body: JSON.stringify({
            clientcode: credentials.clientCode,
            password: pin,
            totp,
          }),
          signal: AbortSignal.timeout(12_000),
        },
      );
    } catch {
      throw new HttpApiError(
        502,
        'ANGELONE_LOGIN_NETWORK_ERROR',
        'Could not reach Angel One authentication service.',
      );
    }

    let payload: AngelOneLoginResponse;

    try {
      payload = await response.json() as AngelOneLoginResponse;
    } catch {
      throw new HttpApiError(
        502,
        'ANGELONE_LOGIN_INVALID_RESPONSE',
        'Angel One returned an unreadable authentication response.',
      );
    }

    const data = payload?.data;

    if (
      !response.ok ||
      payload?.status !== true ||
      typeof data?.jwtToken !== 'string' ||
      typeof data?.refreshToken !== 'string' ||
      typeof data?.feedToken !== 'string'
    ) {
      throw new HttpApiError(
        401,
        'ANGELONE_LOGIN_FAILED',
        'Angel One rejected the login or returned an incomplete session.',
      );
    }

    const now = Date.now();

    const session: AngelOneSession = {
      userId,
      clientCode: credentials.clientCode,
      apiKey: credentials.apiKey,
      jwtToken: data.jwtToken,
      refreshToken: data.refreshToken,
      feedToken: data.feedToken,
      expiresAt: nextIndiaMidnight(now),
      connectedAt: new Date(now).toISOString(),
    };

    // Replace any previous session for this authenticated user.
    this.sessions.set(userId, session);

    return this.toSafeSession(session);
  }

  private expireSession(userId: string): void {
    const existed = this.sessions.delete(userId);

    if (existed) {
      this.emit('expired', { userId });
    }
  }
  async refresh(userId: string): Promise<AngelOneSafeSession | null> {
    const existing = this.refreshInFlight.get(userId);
    if (existing) return existing;

    const operation = this.refreshSession(userId);
    this.refreshInFlight.set(userId, operation);

    try {
      return await operation;
    } finally {
      if (this.refreshInFlight.get(userId) === operation) {
        this.refreshInFlight.delete(userId);
      }
    }
  }

  private async refreshSession(userId: string): Promise<AngelOneSafeSession | null> {
    const session = this.sessions.get(userId);
    if (!session) return null;

    if (Date.now() >= session.expiresAt) {
      this.expireSession(userId);
      return null;
    }

    const config = this.env.angelOne;

    if (!config.clientLocalIp || !config.clientPublicIp || !config.macAddress) {
      this.expireSession(userId);
      throw new HttpApiError(
        503,
        'ANGELONE_CLIENT_HEADERS_UNCONFIGURED',
        'Angel One client IP and MAC address configuration is incomplete.',
      );
    }

    let response: Response;

    try {
      response = await fetch(
        'https://apiconnect.angelone.in/rest/auth/angelbroking/jwt/v1/generateTokens',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${session.jwtToken}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-UserType': 'USER',
            'X-SourceID': 'WEB',
            'X-ClientLocalIP': config.clientLocalIp,
            'X-ClientPublicIP': config.clientPublicIp,
            'X-MACAddress': config.macAddress,
            'X-PrivateKey': session.apiKey,
          },
          body: JSON.stringify({
            refreshToken: session.refreshToken,
          }),
          signal: AbortSignal.timeout(12_000),
        },
      );
    } catch {
      throw new HttpApiError(
        502,
        'ANGELONE_REFRESH_NETWORK_ERROR',
        'Could not reach Angel One token refresh service.',
      );
    }

    let payload: AngelOneLoginResponse;

    try {
      payload = await response.json() as AngelOneLoginResponse;
    } catch {
      throw new HttpApiError(
        502,
        'ANGELONE_REFRESH_INVALID_RESPONSE',
        'Angel One returned an unreadable token refresh response.',
      );
    }

    const data = payload?.data;

    if (
      !response.ok ||
      payload?.status !== true ||
      typeof data?.jwtToken !== 'string' ||
      typeof data?.refreshToken !== 'string' ||
      typeof data?.feedToken !== 'string'
    ) {
      this.expireSession(userId);
      return null;
    }

    const now = Date.now();

    const updated: AngelOneSession = {
      ...session,
      jwtToken: data.jwtToken,
      refreshToken: data.refreshToken,
      feedToken: data.feedToken,
      expiresAt: nextIndiaMidnight(now),
    };

    this.sessions.set(userId, updated);

    const safe = this.toSafeSession(updated);

    this.emit('refreshed', {
      userId,
      session: updated,
      safeSession: safe,
    });

    return safe;
  }

  private async refreshExpiringSessions(): Promise<void> {
    const refreshBeforeMs = 5 * 60 * 1000;

    for (const [userId, session] of this.sessions) {
      if (session.expiresAt - Date.now() <= refreshBeforeMs) {
        try {
          await this.refresh(userId);
        } catch {
          this.emit('refreshError', {
            userId,
            code: 'ANGELONE_REFRESH_FAILED',
          });
        }
      }
    }
  }
  getInternalSession(userId: string): AngelOneSession | null {
    const session = this.sessions.get(userId);

    if (!session) return null;

    if (Date.now() >= session.expiresAt) {
      this.expireSession(userId);
      return null;
    }

    return session;
  }

  getSafeSession(userId: string): AngelOneSafeSession | null {
    const session = this.getInternalSession(userId);

    return session ? this.toSafeSession(session) : null;
  }

  logout(userId: string): boolean {
    const existed = this.sessions.has(userId);

    if (existed) {
      this.expireSession(userId);
    }

    return existed;
  }

  clearAll(): void {
    clearInterval(this.refreshTimer);
    this.sessions.clear();
    this.refreshInFlight.clear();
    this.removeAllListeners();
  }

  private toSafeSession(session: AngelOneSession): AngelOneSafeSession {
    return {
      connected: true,
      clientCode: session.clientCode,
      connectedAt: session.connectedAt,
      expiresAt: new Date(session.expiresAt).toISOString(),
    };
  }
}



