/**
 * @fileoverview Provider-independent News Intelligence interface and fail-closed UnconfiguredNewsProvider.
 * Includes strict URL safety validation (http/https only), duplicate detection, and freshness evaluation.
 * Never scrapes restricted websites or fabricates news headlines.
 */

import type { NewsArticleItem, NewsProvider } from '../../services/ai/ai.types';
import type { Exchange } from '../../schemas/market.schema';

export function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function evaluateNewsFreshness(
  publishedAtIso: string,
  nowMs: number = Date.now(),
): 'FRESH' | 'RECENT' | 'STALE' {
  const publishedMs = Date.parse(publishedAtIso);
  if (!Number.isFinite(publishedMs)) return 'STALE';
  const ageHours = (nowMs - publishedMs) / 3_600_000;
  if (ageHours <= 6) return 'FRESH';
  if (ageHours <= 48) return 'RECENT';
  return 'STALE';
}

/**
 * Deduplicates articles by normalized headline + URL, rejects future timestamps (>5m skew)
 * and unsafe URLs (javascript:, data:, etc.), and evaluates freshness.
 */
export function normalizeAndValidateNewsArticles(
  articles: NewsArticleItem[],
  nowMs: number = Date.now(),
): NewsArticleItem[] {
  const seenKeys = new Set<string>();
  const valid: NewsArticleItem[] = [];

  for (const item of articles) {
    const headline = item.headline.trim();
    const summary = item.summary.trim();
    const sourceName = item.sourceName.trim();
    if (!headline || !sourceName) continue;
    if (!isSafeHttpUrl(item.sourceUrl)) continue;

    const publishedMs = Date.parse(item.publishedAt);
    if (!Number.isFinite(publishedMs) || publishedMs > nowMs + 5 * 60_000) continue;

    const dedupeKey = `${headline.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}::${item.sourceUrl.toLowerCase()}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    valid.push({
      ...item,
      headline,
      summary,
      sourceName,
      freshness: evaluateNewsFreshness(item.publishedAt, nowMs),
    });
  }

  return valid.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
}

export class UnconfiguredNewsProvider implements NewsProvider {
  readonly providerId = 'unconfigured';
  readonly displayName = 'News Provider Not Connected';
  readonly isConfigured = false;

  async fetchArticles(_params: {
    exchange?: Exchange | 'ALL';
    symbol?: string;
    limit?: number;
  }): Promise<NewsArticleItem[]> {
    return [];
  }
}
