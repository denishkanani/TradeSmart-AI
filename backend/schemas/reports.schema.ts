/**
 * @fileoverview Strict request validation schemas for Phase 11 Daily Market Reports API.
 */

import { HttpApiError } from '../middleware/errorHandler';
import type { MarketReportType } from '../models/entities';

const VALID_REPORT_TYPES = new Set<MarketReportType>([
  'PRE_MARKET',
  'POST_MARKET',
  'WEEKLY_SUMMARY',
]);

export function parseReportType(raw: unknown, defaultType?: MarketReportType): MarketReportType | undefined {
  if (raw === undefined || raw === null || raw === '') return defaultType;
  if (typeof raw !== 'string') {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'reportType must be a string.');
  }
  const normalized = raw.trim().toUpperCase() as MarketReportType;
  if (!VALID_REPORT_TYPES.has(normalized)) {
    throw new HttpApiError(
      400,
      'VALIDATION_ERROR',
      'reportType must be one of PRE_MARKET, POST_MARKET, or WEEKLY_SUMMARY.',
    );
  }
  return normalized;
}

export function parseReportsListQuery(query: Record<string, unknown>): {
  reportType?: MarketReportType;
  limit: number;
  offset: number;
} {
  const reportType = parseReportType(query.reportType);
  const limitRaw = query.limit !== undefined ? Number(query.limit) : 15;
  const offsetRaw = query.offset !== undefined ? Number(query.offset) : 0;

  if (!Number.isInteger(limitRaw) || limitRaw < 1 || limitRaw > 60) {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'limit must be an integer between 1 and 60.');
  }
  if (!Number.isInteger(offsetRaw) || offsetRaw < 0 || offsetRaw > 1000) {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'offset must be an integer between 0 and 1000.');
  }

  return { reportType, limit: limitRaw, offset: offsetRaw };
}

export function parseGenerateReportBody(body: unknown): {
  reportType: MarketReportType;
  includeAiSummary?: boolean;
} {
  if (body !== undefined && body !== null && typeof body !== 'object') {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'Request body must be a JSON object.');
  }
  const obj = (body ?? {}) as Record<string, unknown>;
  const reportType = parseReportType(obj.reportType, 'POST_MARKET') ?? 'POST_MARKET';

  let includeAiSummary: boolean | undefined;
  if (obj.includeAiSummary !== undefined) {
    if (typeof obj.includeAiSummary !== 'boolean') {
      throw new HttpApiError(400, 'VALIDATION_ERROR', 'includeAiSummary must be a boolean.');
    }
    includeAiSummary = obj.includeAiSummary;
  }

  return { reportType, includeAiSummary };
}

export function parseExportFormat(raw: unknown): 'json' | 'csv' {
  if (raw === undefined || raw === null || raw === '') return 'json';
  if (typeof raw !== 'string') {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'format must be json or csv.');
  }
  const lower = raw.trim().toLowerCase();
  if (lower !== 'json' && lower !== 'csv') {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'format must be json or csv.');
  }
  return lower;
}
