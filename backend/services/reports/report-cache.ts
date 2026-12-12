/**
 * @fileoverview Bounded in-memory TTL cache for Phase 11 Daily Market Reports.
 */

import type { DailyMarketReport } from './report.types';

interface CachedReportEntry {
  report: DailyMarketReport;
  expiresAtMs: number;
}

export class ReportCacheService {
  private readonly entries = new Map<string, CachedReportEntry>();

  constructor(private readonly maxEntries = 60) {}

  get(key: string, nowMs: number = Date.now()): DailyMarketReport | null {
    const found = this.entries.get(key);
    if (!found) return null;
    if (found.expiresAtMs <= nowMs) {
      this.entries.delete(key);
      return null;
    }
    return structuredClone(found.report);
  }

  set(key: string, report: DailyMarketReport, ttlSeconds: number): void {
    if (this.entries.size >= this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey) this.entries.delete(oldestKey);
    }
    this.entries.set(key, {
      report: structuredClone(report),
      expiresAtMs: Date.now() + Math.max(10, ttlSeconds) * 1000,
    });
  }

  invalidate(key: string): void {
    this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
  }
}
