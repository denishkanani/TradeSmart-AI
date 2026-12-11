/**
 * @fileoverview Normalized AI service error types and safe HTTP status mapping.
 * Ensures internal provider SDK errors or secrets are never exposed to clients.
 */

import { HttpApiError } from '../../middleware/errorHandler';

export type AiErrorCode =
  | 'AI_NOT_CONFIGURED'
  | 'AI_PROVIDER_TIMEOUT'
  | 'AI_PROVIDER_RATE_LIMITED'
  | 'AI_PROVIDER_UNAVAILABLE'
  | 'AI_OUTPUT_INVALID_JSON'
  | 'AI_SCHEMA_VIOLATION'
  | 'AI_EVIDENCE_VIOLATION'
  | 'AI_SAFETY_VIOLATION'
  | 'AI_PROMPT_INJECTION_DETECTED'
  | 'AI_DAILY_QUOTA_EXCEEDED'
  | 'AI_TIER_REQUIRED'
  | 'INSUFFICIENT_MARKET_DATA';

export class AiServiceError extends Error {
  constructor(
    public readonly code: AiErrorCode,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'AiServiceError';
  }
}

export function mapAiErrorToHttp(error: unknown): HttpApiError {
  if (error instanceof HttpApiError) return error;
  if (error instanceof AiServiceError) {
    switch (error.code) {
      case 'AI_NOT_CONFIGURED':
        return new HttpApiError(503, 'AI_NOT_CONFIGURED', error.message, error.details);
      case 'AI_PROVIDER_TIMEOUT':
        return new HttpApiError(504, 'AI_PROVIDER_TIMEOUT', error.message, error.details);
      case 'AI_PROVIDER_RATE_LIMITED':
        return new HttpApiError(429, 'AI_PROVIDER_RATE_LIMITED', error.message, error.details);
      case 'AI_PROVIDER_UNAVAILABLE':
        return new HttpApiError(503, 'AI_PROVIDER_UNAVAILABLE', error.message, error.details);
      case 'AI_OUTPUT_INVALID_JSON':
      case 'AI_SCHEMA_VIOLATION':
      case 'AI_EVIDENCE_VIOLATION':
      case 'AI_SAFETY_VIOLATION':
        return new HttpApiError(502, error.code, error.message, error.details);
      case 'AI_PROMPT_INJECTION_DETECTED':
        return new HttpApiError(400, 'AI_PROMPT_INJECTION_DETECTED', error.message, error.details);
      case 'AI_DAILY_QUOTA_EXCEEDED':
        return new HttpApiError(429, 'AI_DAILY_QUOTA_EXCEEDED', error.message, error.details);
      case 'AI_TIER_REQUIRED':
        return new HttpApiError(403, 'SUBSCRIPTION_TIER_REQUIRED', error.message, error.details);
      case 'INSUFFICIENT_MARKET_DATA':
        return new HttpApiError(422, 'INSUFFICIENT_MARKET_DATA', error.message, error.details);
    }
  }
  return new HttpApiError(
    500,
    'AI_INTERNAL_ERROR',
    'AI research service encountered an unexpected error.',
  );
}
