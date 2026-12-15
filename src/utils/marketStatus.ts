/**
 * @fileoverview Deterministic NSE/BSE market session clock (IST / Asia/Kolkata) strictly decoupled
 * from verified data feed availability so schedule status and feed connectivity are never confused.
 */

export type ExchangeSessionStatus =
  | 'PRE_MARKET'
  | 'MARKET_OPEN'
  | 'POST_MARKET'
  | 'HOLIDAY'
  | 'WEEKEND'
  | 'SPECIAL_SESSION'
  | 'MARKET_CLOSED';

export type FeedAvailabilityStatus = 'UNAVAILABLE' | 'DELAYED' | 'HISTORICAL' | 'MOCK' | 'LIVE';

export interface MarketClockEvaluation {
  sessionStatus: ExchangeSessionStatus;
  sessionLabel: string;
  istTimeFormatted: string;
  feedAvailability: FeedAvailabilityStatus;
  feedLabel: string;
  lastUpdatedText: string;
  dataSourceLabel: string;
}

const IST_OFFSET_MINUTES = 330; // UTC+05:30

export function formatIstTimestamp(iso: string | null | undefined): string {
  if (!iso) return 'Not synced';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return 'Not synced';
  const formatted = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(parsed);
  return `${formatted} IST`;
}

/**
 * Evaluates standard NSE/BSE equity trading windows in IST without assuming a live feed exists.
 * Pre-market: Mon-Fri 09:00 - 09:14 IST
 * Market Open: Mon-Fri 09:15 - 15:29 IST
 * Market Closed: All other hours & weekends
 */
export function evaluateIndianMarketStatus(
  referenceDate: Date = new Date(),
  hasVerifiedProviderFeed = false,
  lastSyncedIso: string | null = null,
  sourceName = 'Market data provider is not configured.',
  feedModeOverride?: FeedAvailabilityStatus,
): MarketClockEvaluation {
  const utcMs = referenceDate.getTime() + referenceDate.getTimezoneOffset() * 60_000;
  const istDate = new Date(utcMs + IST_OFFSET_MINUTES * 60_000);

  const day = istDate.getDay(); // 0 = Sun, 6 = Sat
  const minutesOfDay = istDate.getHours() * 60 + istDate.getMinutes();

  const isWeekday = day >= 1 && day <= 5;
  let sessionStatus: ExchangeSessionStatus = 'MARKET_CLOSED';
  let sessionLabel = 'Market Closed';

  if (isWeekday) {
    if (minutesOfDay >= 9 * 60 && minutesOfDay < 9 * 60 + 15) {
      sessionStatus = 'PRE_MARKET';
      sessionLabel = 'Pre-Market (IST)';
    } else if (minutesOfDay >= 9 * 60 + 15 && minutesOfDay < 15 * 60 + 30) {
      sessionStatus = 'MARKET_OPEN';
      sessionLabel = 'Market Open (IST)';
    }
  }

  const hh = String(istDate.getHours()).padStart(2, '0');
  const mm = String(istDate.getMinutes()).padStart(2, '0');

  const resolvedFeedAvailability: FeedAvailabilityStatus = hasVerifiedProviderFeed
    ? feedModeOverride ?? 'DELAYED'
    : 'UNAVAILABLE';

  return {
    sessionStatus,
    sessionLabel,
    istTimeFormatted: `${hh}:${mm} IST`,
    feedAvailability: resolvedFeedAvailability,
    feedLabel:
      resolvedFeedAvailability === 'LIVE'
        ? 'Verified Live Feed'
        : resolvedFeedAvailability === 'DELAYED'
          ? 'Delayed / EOD Feed Connected'
          : resolvedFeedAvailability === 'HISTORICAL'
            ? 'Historical Reference Feed'
            : 'Data Unavailable',
    lastUpdatedText: lastSyncedIso ? formatIstTimestamp(lastSyncedIso) : 'Not synced',
    dataSourceLabel: sourceName,
  };
}
