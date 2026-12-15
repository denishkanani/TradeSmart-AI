/**
 * @fileoverview Authoritative IST (Asia/Kolkata) market session & independently configurable
 * NSE/BSE exchange holiday calendar evaluator.
 * Strictly separates exchange trading schedule from live/delayed provider feed connectivity.
 */

import type { AppEnvConfig, DataFeedMode } from '../../config/env';
import type { Exchange } from '../../schemas/market.schema';

export type ExchangeSessionStatus =
  | 'PRE_MARKET'
  | 'MARKET_OPEN'
  | 'POST_MARKET'
  | 'HOLIDAY'
  | 'WEEKEND'
  | 'SPECIAL_SESSION'
  | 'MARKET_CLOSED';

export interface ExchangeHolidayEntry {
  date: string; // YYYY-MM-DD in IST
  name: string;
}

export interface SpecialTradingSession {
  exchange: Exchange;
  date: string; // YYYY-MM-DD in IST
  startMinutesIst: number;
  endMinutesIst: number;
  label: string;
}

export interface ExchangeSessionEvaluation {
  exchange: Exchange;
  sessionStatus: ExchangeSessionStatus;
  sessionLabel: string;
  isTradingDay: boolean;
  isWeekend: boolean;
  isHoliday: boolean;
  holidayName: string | null;
  isSpecialSession: boolean;
  specialSessionName: string | null;
  holidayCalendarConfigured: boolean;
  istDate: string;
  istTimeFormatted: string;
  regularHoursIst: string;
}

export interface IndianMarketCalendarEvaluation {
  timezone: 'Asia/Kolkata';
  istDate: string;
  istTimeFormatted: string;
  nse: ExchangeSessionEvaluation;
  bse: ExchangeSessionEvaluation;
  feedAvailability: 'UNAVAILABLE' | 'DELAYED' | 'HISTORICAL' | 'MOCK' | 'LIVE';
  providerConfigured: boolean;
  providerId: string;
  holidayCalendarNotice: string;
}

const IST_OFFSET_MINUTES = 330; // UTC +05:30

export function parseConfiguredHolidays(raw: string | null | undefined): ExchangeHolidayEntry[] {
  if (!raw || !raw.trim()) return [];
  const trimmed = raw.trim();
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) {
        return parsed
          .filter(
            (item): item is { date: string; name?: string } =>
              Boolean(item && typeof item === 'object' && typeof (item as { date?: unknown }).date === 'string'),
          )
          .map((item) => ({
            date: item.date.trim(),
            name: (item.name ?? 'Exchange Holiday').trim(),
          }))
          .filter((item) => /^\d{4}-\d{2}-\d{2}$/.test(item.date));
      }
    } catch {
      return [];
    }
  }

  return trimmed
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [datePart, ...labelParts] = entry.split(':');
      return {
        date: (datePart ?? '').trim(),
        name: labelParts.join(':').trim() || 'Exchange Holiday',
      };
    })
    .filter((item) => /^\d{4}-\d{2}-\d{2}$/.test(item.date));
}

function parseHhMmToMinutes(hhmm: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return null;
  const hh = Number.parseInt(match[1], 10);
  const mm = Number.parseInt(match[2], 10);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

export function parseConfiguredSpecialSessions(raw: string | null | undefined): SpecialTradingSession[] {
  if (!raw || !raw.trim()) return [];
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item): SpecialTradingSession | null => {
      const parts = item.split('|').map((s) => s.trim());
      if (parts.length < 3) return null;
      const exchange = parts[0].toUpperCase();
      const date = parts[1];
      const windowParts = parts[2].split('-');
      const label = parts[3] || 'Special Trading Session';
      if ((exchange !== 'NSE' && exchange !== 'BSE') || !/^\d{4}-\d{2}-\d{2}$/.test(date) || windowParts.length !== 2) {
        return null;
      }
      const start = parseHhMmToMinutes(windowParts[0]);
      const end = parseHhMmToMinutes(windowParts[1]);
      if (start === null || end === null || end <= start) return null;
      return { exchange, date, startMinutesIst: start, endMinutesIst: end, label };
    })
    .filter((item): item is SpecialTradingSession => item !== null);
}

export function toIstDateParts(referenceDate: Date = new Date()): {
  istDate: string;
  istTimeFormatted: string;
  dayOfWeek: number;
  minutesOfDay: number;
} {
  const utcMs = referenceDate.getTime() + referenceDate.getTimezoneOffset() * 60_000;
  const ist = new Date(utcMs + IST_OFFSET_MINUTES * 60_000);
  const year = ist.getFullYear();
  const month = String(ist.getMonth() + 1).padStart(2, '0');
  const day = String(ist.getDate()).padStart(2, '0');
  const hh = String(ist.getHours()).padStart(2, '0');
  const mm = String(ist.getMinutes()).padStart(2, '0');

  return {
    istDate: `${year}-${month}-${day}`,
    istTimeFormatted: `${hh}:${mm} IST`,
    dayOfWeek: ist.getDay(),
    minutesOfDay: ist.getHours() * 60 + ist.getMinutes(),
  };
}

export function evaluateExchangeSession(
  exchange: Exchange,
  referenceDate: Date,
  calendar: {
    holidays: ExchangeHolidayEntry[];
    specialSessions?: SpecialTradingSession[];
  },
): ExchangeSessionEvaluation {
  const { istDate, istTimeFormatted, dayOfWeek, minutesOfDay } = toIstDateParts(referenceDate);
  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;

  // Check verified special trading sessions first (e.g., Muhurat trading or Saturday live mock drill)
  const special = (calendar.specialSessions ?? []).find(
    (s) => s.exchange === exchange && s.date === istDate,
  );
  if (special) {
    const insideSpecialWindow =
      minutesOfDay >= special.startMinutesIst && minutesOfDay < special.endMinutesIst;
    const startH = String(Math.floor(special.startMinutesIst / 60)).padStart(2, '0');
    const startM = String(special.startMinutesIst % 60).padStart(2, '0');
    const endH = String(Math.floor(special.endMinutesIst / 60)).padStart(2, '0');
    const endM = String(special.endMinutesIst % 60).padStart(2, '0');

    return {
      exchange,
      sessionStatus: insideSpecialWindow ? 'SPECIAL_SESSION' : 'MARKET_CLOSED',
      sessionLabel: insideSpecialWindow ? `${special.label} (Active)` : `${special.label} (Outside Window)`,
      isTradingDay: true,
      isWeekend,
      isHoliday: false,
      holidayName: null,
      isSpecialSession: true,
      specialSessionName: special.label,
      holidayCalendarConfigured: calendar.holidays.length > 0,
      istDate,
      istTimeFormatted,
      regularHoursIst: `${startH}:${startM}–${endH}:${endM} IST`,
    };
  }

  const holidayMatch = calendar.holidays.find((h) => h.date === istDate);
  if (holidayMatch) {
    return {
      exchange,
      sessionStatus: 'HOLIDAY',
      sessionLabel: `Exchange Holiday: ${holidayMatch.name}`,
      isTradingDay: false,
      isWeekend,
      isHoliday: true,
      holidayName: holidayMatch.name,
      isSpecialSession: false,
      specialSessionName: null,
      holidayCalendarConfigured: true,
      istDate,
      istTimeFormatted,
      regularHoursIst: '09:15–15:30 IST',
    };
  }

  if (isWeekend) {
    return {
      exchange,
      sessionStatus: 'WEEKEND',
      sessionLabel: 'Weekend Closed',
      isTradingDay: false,
      isWeekend: true,
      isHoliday: false,
      holidayName: null,
      isSpecialSession: false,
      specialSessionName: null,
      holidayCalendarConfigured: calendar.holidays.length > 0,
      istDate,
      istTimeFormatted,
      regularHoursIst: '09:15–15:30 IST',
    };
  }

  let sessionStatus: ExchangeSessionStatus = 'MARKET_CLOSED';
  let sessionLabel = 'Market Closed';

  if (minutesOfDay >= 9 * 60 && minutesOfDay < 9 * 60 + 15) {
    sessionStatus = 'PRE_MARKET';
    sessionLabel = 'Pre-Market (IST)';
  } else if (minutesOfDay >= 9 * 60 + 15 && minutesOfDay < 15 * 60 + 30) {
    sessionStatus = 'MARKET_OPEN';
    sessionLabel = 'Market Open (IST)';
  } else if (minutesOfDay >= 15 * 60 + 30 && minutesOfDay < 16 * 60) {
    sessionStatus = 'POST_MARKET';
    sessionLabel = 'Post-Market Closing Session (IST)';
  }

  return {
    exchange,
    sessionStatus,
    sessionLabel,
    isTradingDay: true,
    isWeekend: false,
    isHoliday: false,
    holidayName: null,
    isSpecialSession: false,
    specialSessionName: null,
    holidayCalendarConfigured: calendar.holidays.length > 0,
    istDate,
    istTimeFormatted,
    regularHoursIst: '09:15–15:30 IST',
  };
}

export function evaluateIndianMarketCalendar(
  env: AppEnvConfig,
  options: {
    referenceDate?: Date;
    providerConfigured: boolean;
    providerId: string;
    feedMode: DataFeedMode | 'UNCONFIGURED';
    nseHolidays?: ExchangeHolidayEntry[];
    bseHolidays?: ExchangeHolidayEntry[];
    specialSessions?: SpecialTradingSession[];
  },
): IndianMarketCalendarEvaluation {
  const referenceDate = options.referenceDate ?? new Date();
  const nseHolidays = options.nseHolidays ?? parseConfiguredHolidays(env.marketData.nseHolidaysRaw);
  const bseHolidays = options.bseHolidays ?? parseConfiguredHolidays(env.marketData.bseHolidaysRaw);
  const specialSessions =
    options.specialSessions ?? parseConfiguredSpecialSessions(env.marketData.specialSessionsRaw);

  const nse = evaluateExchangeSession('NSE', referenceDate, {
    holidays: nseHolidays,
    specialSessions,
  });
  const bse = evaluateExchangeSession('BSE', referenceDate, {
    holidays: bseHolidays,
    specialSessions,
  });

  const calendarMissing = nseHolidays.length === 0 && bseHolidays.length === 0;

  return {
    timezone: 'Asia/Kolkata',
    istDate: nse.istDate,
    istTimeFormatted: nse.istTimeFormatted,
    nse,
    bse,
    feedAvailability:
      options.providerConfigured && options.feedMode !== 'UNCONFIGURED'
        ? options.feedMode
        : 'UNAVAILABLE',
    providerConfigured: options.providerConfigured,
    providerId: options.providerId,
    holidayCalendarNotice: calendarMissing
      ? 'Weekday/weekend and IST session windows are evaluated automatically; exchange-specific holiday circulars are not loaded (configure MARKET_DATA_NSE_HOLIDAYS / MARKET_DATA_BSE_HOLIDAYS).'
      : 'Configured NSE and BSE exchange holiday calendars and special sessions are active.',
  };
}
