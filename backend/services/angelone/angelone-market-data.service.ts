/**
 * Private Angel One REST market-data integration.
 *
 * Uses only the authenticated user's in-memory session.
 * No broker tokens are returned to the frontend.
 * No order execution functionality is provided.
 */

import type { AppEnvConfig } from '../../config/env';
import { HttpApiError } from '../../middleware/errorHandler';
import type {
  AngelOneSession,
  AngelOneSessionService,
} from './angelone-session.service';

export type AngelOneQuoteMode = 'LTP' | 'OHLC' | 'FULL';

export interface AngelOneInstrument {
  token: string;
  symbol: string;
  name?: string;
  expiry?: string;
  strike?: string;
  lotsize?: string;
  instrumenttype?: string;
  exch_seg: string;
  tick_size?: string;
}

interface AngelOneApiResponse {
  status?: boolean;
  message?: string;
  errorcode?: string;
  data?: unknown;
}

const BASE_URL = 'https://apiconnect.angelone.in';
const INSTRUMENT_MASTER_URL =
  'https://margincalculator.angelone.in/OpenAPI_File/files/OpenAPIScripMaster.json';

const REQUEST_TIMEOUT_MS = 12_000;
const INSTRUMENT_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

// Normalize Angel One instrument-master segments to the API's canonical exchanges.
const ANGEL_ONE_EXCHANGE_ALIASES: Readonly<Record<string, string>> = {
  NSE_CM: 'NSE',
  BSE_CM: 'BSE',
  NSE_FO: 'NFO',
  BSE_FO: 'BFO',
  CDE_FO: 'CDS',
  CDS_FO: 'CDS',
  MCX_FO: 'MCX',
};

export class AngelOneMarketDataService {
  private instrumentCache: AngelOneInstrument[] | null = null;
  private instrumentCacheExpiresAt = 0;
  private instrumentLoadInFlight: Promise<AngelOneInstrument[]> | null = null;

  constructor(
    private readonly env: AppEnvConfig,
    private readonly sessions: AngelOneSessionService,
  ) {}

  private getSession(userId: string): AngelOneSession {
    const session = this.sessions.getInternalSession(userId);

    if (!session) {
      throw new HttpApiError(
        401,
        'ANGELONE_SESSION_REQUIRED',
        'Connect your Angel One account before requesting private market data.',
      );
    }

    return session;
  }

  private headers(session: AngelOneSession): Record<string, string> {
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

    return {
      Authorization: `Bearer ${session.jwtToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-UserType': 'USER',
      'X-SourceID': 'WEB',
      'X-ClientLocalIP': config.clientLocalIp,
      'X-ClientPublicIP': config.clientPublicIp,
      'X-MACAddress': config.macAddress,
      'X-PrivateKey': session.apiKey,
    };
  }

  private async post(
    session: AngelOneSession,
    path: string,
    body: Record<string, unknown>,
  ): Promise<unknown> {
    let response: Response;

    try {
      response = await fetch(`${BASE_URL}${path}`, {
        method: 'POST',
        headers: this.headers(session),
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      throw new HttpApiError(
        502,
        'ANGELONE_MARKET_NETWORK_ERROR',
        'Could not reach Angel One market-data service.',
      );
    }

    let payload: AngelOneApiResponse;

    try {
      payload = await response.json() as AngelOneApiResponse;
    } catch {
      throw new HttpApiError(
        502,
        'ANGELONE_MARKET_INVALID_RESPONSE',
        'Angel One returned an unreadable market-data response.',
      );
    }

    if (!response.ok || payload.status !== true) {
      const authFailure =
        response.status === 401 ||
        response.status === 403 ||
        payload.errorcode === 'AG8001';

      throw new HttpApiError(
        authFailure ? 401 : 502,
        authFailure
          ? 'ANGELONE_SESSION_REAUTH_REQUIRED'
          : 'ANGELONE_MARKET_REQUEST_FAILED',
        authFailure
          ? 'Angel One session is no longer authorized. Please reconnect your account.'
          : 'Angel One could not complete the market-data request.',
      );
    }

    return payload.data ?? null;
  }

  async getQuotes(
    userId: string,
    mode: AngelOneQuoteMode,
    exchangeTokens: Record<string, string[]>,
  ): Promise<unknown> {
    const session = this.getSession(userId);

    const allowedExchanges = new Set(['NSE', 'BSE', 'NFO', 'BFO', 'CDS', 'MCX']);

    const entries = Object.entries(exchangeTokens);

    if (
      entries.length === 0 ||
      entries.length > 6 ||
      entries.some(([exchange, tokens]) =>
        !allowedExchanges.has(exchange) ||
        !Array.isArray(tokens) ||
        tokens.length === 0 ||
        tokens.length > 50 ||
        tokens.some((token) => !/^\d{1,25}$/.test(token)),
      )
    ) {
      throw new HttpApiError(
        400,
        'ANGELONE_QUOTE_INPUT_INVALID',
        'Valid exchange names and instrument tokens are required.',
      );
    }

    return this.post(
      session,
      '/rest/secure/angelbroking/market/v1/quote/',
      {
        mode,
        exchangeTokens,
      },
    );
  }

  async getHistoricalCandles(
    userId: string,
    input: {
      exchange: string;
      symbolToken: string;
      interval: string;
      fromDate: string;
      toDate: string;
    },
  ): Promise<unknown> {
    const session = this.getSession(userId);

    const exchanges = new Set([
      'NSE',
      'BSE',
      'NFO',
      'BFO',
      'CDS',
      'MCX',
    ]);

    const maxDaysByInterval: Record<string, number> = {
      ONE_MINUTE: 30,
      THREE_MINUTE: 60,
      FIVE_MINUTE: 100,
      TEN_MINUTE: 100,
      FIFTEEN_MINUTE: 200,
      THIRTY_MINUTE: 200,
      ONE_HOUR: 400,
      ONE_DAY: 2000,
    };

    const parseIndiaDate = (value: string): Date | null => {
      const match = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(value);

      if (!match) return null;

      const [, yearText, monthText, dayText, hourText, minuteText] = match;

      const year = Number(yearText);
      const month = Number(monthText);
      const day = Number(dayText);
      const hour = Number(hourText);
      const minute = Number(minuteText);

      if (
        month < 1 || month > 12 ||
        day < 1 || day > 31 ||
        hour < 0 || hour > 23 ||
        minute < 0 || minute > 59
      ) {
        return null;
      }

      const calendarCheck = new Date(Date.UTC(year, month - 1, day));

      if (
        calendarCheck.getUTCFullYear() !== year ||
        calendarCheck.getUTCMonth() !== month - 1 ||
        calendarCheck.getUTCDate() !== day
      ) {
        return null;
      }

      const parsed = new Date(
        `${value.replace(' ', 'T')}:00+05:30`,
      );

      return Number.isNaN(parsed.getTime()) ? null : parsed;
    };

    const from = parseIndiaDate(input.fromDate);
    const to = parseIndiaDate(input.toDate);
    const maxDays = maxDaysByInterval[input.interval];

    if (
      !exchanges.has(input.exchange) ||
      !/^\d{1,25}$/.test(input.symbolToken) ||
      maxDays === undefined ||
      !from ||
      !to ||
      from.getTime() >= to.getTime()
    ) {
      throw new HttpApiError(
        400,
        'ANGELONE_HISTORY_INPUT_INVALID',
        'Invalid exchange, instrument token, interval or date range.',
      );
    }

    const requestedDays =
      (to.getTime() - from.getTime()) / (24 * 60 * 60 * 1000);

    if (requestedDays > maxDays) {
      throw new HttpApiError(
        400,
        'ANGELONE_HISTORY_RANGE_TOO_LARGE',
        `The ${input.interval} historical request cannot exceed ${maxDays} days.`,
      );
    }
    return this.post(
      session,
      '/rest/secure/angelbroking/historical/v1/getCandleData',
      {
        exchange: input.exchange,
        symboltoken: input.symbolToken,
        interval: input.interval,
        fromdate: input.fromDate,
        todate: input.toDate,
      },
    );
  }

  private async loadInstrumentMaster(): Promise<AngelOneInstrument[]> {
    if (
      this.instrumentCache &&
      Date.now() < this.instrumentCacheExpiresAt
    ) {
      return this.instrumentCache;
    }

    if (this.instrumentLoadInFlight) {
      return this.instrumentLoadInFlight;
    }

    const operation = (async () => {
      let response: Response;

      try {
        response = await fetch(INSTRUMENT_MASTER_URL, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(20_000),
        });
      } catch {
        throw new HttpApiError(
          502,
          'ANGELONE_INSTRUMENT_NETWORK_ERROR',
          'Could not download the Angel One instrument master.',
        );
      }

      if (!response.ok) {
        throw new HttpApiError(
          502,
          'ANGELONE_INSTRUMENT_DOWNLOAD_FAILED',
          'Angel One instrument master is temporarily unavailable.',
        );
      }

      let rows: unknown;

      try {
        rows = await response.json();
      } catch {
        throw new HttpApiError(
          502,
          'ANGELONE_INSTRUMENT_INVALID_RESPONSE',
          'Angel One returned an invalid instrument master.',
        );
      }

      if (!Array.isArray(rows)) {
        throw new HttpApiError(
          502,
          'ANGELONE_INSTRUMENT_INVALID_RESPONSE',
          'Angel One instrument master has an unexpected format.',
        );
      }

      const allowedExchanges = new Set([
        'NSE',
        'BSE',
        'NFO',
        'BFO',
        'CDS',
        'MCX',
      ]);

      const seen = new Set<string>();
      const instruments: AngelOneInstrument[] = [];

      const safeString = (
        value: unknown,
        maxLength: number,
      ): string | undefined => {
        if (typeof value !== 'string') return undefined;

        const normalized = value.trim();

        if (!normalized || normalized.length > maxLength) {
          return undefined;
        }

        return normalized;
      };

      for (const row of rows) {
        if (!row || typeof row !== 'object' || Array.isArray(row)) {
          continue;
        }

        const item = row as Record<string, unknown>;

        const token = safeString(item.token, 25);
        const symbol = safeString(item.symbol, 100);
        const rawExchange = safeString(item.exch_seg, 20)?.toUpperCase();

        const exchange = rawExchange
          ? ANGEL_ONE_EXCHANGE_ALIASES[rawExchange] ?? rawExchange
          : undefined;

        if (
          !token ||
          !/^\d{1,25}$/.test(token) ||
          !symbol ||
          !exchange ||
          !allowedExchanges.has(exchange)
        ) {
          continue;
        }

        const uniqueKey = `${exchange}:${token}`;

        if (seen.has(uniqueKey)) continue;

        seen.add(uniqueKey);

        instruments.push({
          token,
          symbol,
          name: safeString(item.name, 150),
          expiry: safeString(item.expiry, 30),
          strike: safeString(item.strike, 30),
          lotsize: safeString(item.lotsize, 20),
          instrumenttype: safeString(item.instrumenttype, 30),
          exch_seg: exchange,
          tick_size: safeString(item.tick_size, 30),
        });
      }
      this.instrumentCache = instruments;
      this.instrumentCacheExpiresAt =
        Date.now() + INSTRUMENT_CACHE_TTL_MS;

      return instruments;
    })();

    this.instrumentLoadInFlight = operation;

    try {
      return await operation;
    } finally {
      if (this.instrumentLoadInFlight === operation) {
        this.instrumentLoadInFlight = null;
      }
    }
  }

  async searchInstruments(input: {
    query: string;
    exchange?: string;
    limit?: number;
  }): Promise<{ instruments: AngelOneInstrument[]; count: number }> {
    const query =
      typeof input.query === 'string'
        ? input.query.trim().toUpperCase()
        : '';

    if (query.length < 1 || query.length > 80) {
      throw new HttpApiError(
        400,
        'ANGELONE_INSTRUMENT_QUERY_INVALID',
        'Instrument search query must contain between 1 and 80 characters.',
      );
    }

    const allowedExchanges = new Set([
      'NSE',
      'BSE',
      'NFO',
      'BFO',
      'CDS',
      'MCX',
    ]);

    const exchange = input.exchange?.trim().toUpperCase();

    if (exchange && !allowedExchanges.has(exchange)) {
      throw new HttpApiError(
        400,
        'ANGELONE_INSTRUMENT_EXCHANGE_INVALID',
        'Unsupported Angel One instrument exchange.',
      );
    }

    const requestedLimit = input.limit ?? 20;

    if (
      !Number.isInteger(requestedLimit) ||
      requestedLimit < 1 ||
      requestedLimit > 100
    ) {
      throw new HttpApiError(
        400,
        'ANGELONE_INSTRUMENT_LIMIT_INVALID',
        'Instrument search limit must be between 1 and 100.',
      );
    }

    const instruments = await this.loadInstrumentMaster();

    const matches = instruments.filter((instrument) => {
      if (exchange && instrument.exch_seg !== exchange) {
        return false;
      }

      const symbolMatches =
        instrument.symbol.toUpperCase().includes(query);

      const nameMatches =
        (instrument.name ?? '').toUpperCase().includes(query);

      return symbolMatches || nameMatches;
    });

    // Prioritize index instruments so derivative-heavy searches
    // do not hide NSE/BSE benchmark indices behind the result limit.
    const prioritized = [
      ...matches.filter(
        (instrument) =>
          (instrument.instrumenttype ?? '').toUpperCase() === 'AMXIDX',
      ),
      ...matches.filter(
        (instrument) =>
          (instrument.instrumenttype ?? '').toUpperCase() !== 'AMXIDX',
      ),
    ];

    const results = prioritized.slice(0, requestedLimit);

    return {
      instruments: results,
      count: results.length,
    };
  }
  async resolveCashEquityInstruments(
    items: Array<{ exchange: 'NSE' | 'BSE'; symbol: string }>,
  ): Promise<{
    instruments: AngelOneInstrument[];
    count: number;
    unresolved: string[];
  }> {
    if (!Array.isArray(items) || items.length < 1 || items.length > 100) {
      throw new HttpApiError(
        400,
        'ANGELONE_BULK_INSTRUMENT_INPUT_INVALID',
        'Between 1 and 100 cash-equity symbols are required.',
      );
    }

    const normalized = new Map<
      string,
      { exchange: 'NSE' | 'BSE'; symbol: string }
    >();

    for (const item of items) {
      const exchange = item?.exchange;
      const symbol = typeof item?.symbol === 'string'
        ? item.symbol.trim().toUpperCase().replace(/-EQ$/, '')
        : '';

      if (
        (exchange !== 'NSE' && exchange !== 'BSE') ||
        symbol.length < 1 ||
        symbol.length > 80
      ) {
        throw new HttpApiError(
          400,
          'ANGELONE_BULK_INSTRUMENT_ITEM_INVALID',
          'Each item must contain a valid NSE/BSE exchange and symbol.',
        );
      }

      normalized.set(`${exchange}:${symbol}`, { exchange, symbol });
    }

    const master = await this.loadInstrumentMaster();
    const index = new Map<string, AngelOneInstrument>();

    for (const instrument of master) {
      if (instrument.exch_seg !== 'NSE' && instrument.exch_seg !== 'BSE') {
        continue;
      }

      // Accept explicitly identified EQ instruments.
      // If instrumenttype is blank, require the canonical -EQ symbol suffix.
      // Reject derivatives, indices, and ambiguous non-equity records.
      const instrumentType = instrument.instrumenttype?.trim().toUpperCase() ?? '';
      const rawSymbol = instrument.symbol.trim().toUpperCase();

      if (
        (instrumentType !== '' && instrumentType !== 'EQ') ||
        (instrumentType === '' && !rawSymbol.endsWith('-EQ'))
      ) {
        continue;
      }

      const baseSymbol = rawSymbol.replace(/-EQ$/, '');
      const key = `${instrument.exch_seg}:${baseSymbol}`;
      const existing = index.get(key);

      // Prefer the canonical -EQ cash-equity record when duplicates exist.
      if (!existing || rawSymbol.endsWith('-EQ')) {
        index.set(key, instrument);
      }
    }

    const resolved: AngelOneInstrument[] = [];
    const unresolved: string[] = [];

    for (const item of normalized.values()) {
      const exact = index.get(`${item.exchange}:${item.symbol}`);

      if (!exact) {
        unresolved.push(`${item.exchange}:${item.symbol}`);
        continue;
      }

      resolved.push(exact);
    }

    return {
      instruments: resolved,
      count: resolved.length,
      unresolved,
    };
  }
  clearInstrumentCache(): void {
    this.instrumentCache = null;
    this.instrumentCacheExpiresAt = 0;
  }
}








