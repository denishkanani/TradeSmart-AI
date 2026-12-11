/**
 * @fileoverview Shared API response envelope and strict primitive validation helpers.
 */

export interface ApiErrorDetail {
  code: string;
  message: string;
  requestId?: string;
  details?: Record<string, unknown>;
}

export interface ApiResponseEnvelope<T> {
  success: boolean;
  data: T | null;
  error: ApiErrorDetail | null;
  meta: {
    timestamp: string;
    apiVersion: 'v1';
    phase: 'PHASE_1_FOUNDATION';
  };
}

export function createSuccessResponse<T>(data: T): ApiResponseEnvelope<T> {
  return {
    success: true,
    data,
    error: null,
    meta: {
      timestamp: new Date().toISOString(),
      apiVersion: 'v1',
      phase: 'PHASE_1_FOUNDATION',
    },
  };
}

export function createErrorResponse(
  code: string,
  message: string,
  requestId?: string,
  details?: Record<string, unknown>,
): ApiResponseEnvelope<null> {
  return {
    success: false,
    data: null,
    error: {
      code,
      message,
      ...(requestId ? { requestId } : {}),
      ...(details ? { details } : {}),
    },
    meta: {
      timestamp: new Date().toISOString(),
      apiVersion: 'v1',
      phase: 'PHASE_1_FOUNDATION',
    },
  };
}

export function sanitizeSymbolInput(raw: string): string {
  const normalized = raw.trim().toUpperCase();
  if (!/^[A-Z0-9._&-]{1,24}$/.test(normalized)) {
    throw new Error('Invalid Indian equity/index symbol format.');
  }
  return normalized;
}
