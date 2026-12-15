/**
 * @fileoverview Centralized API error handler preventing internal stack traces from leaking in responses.
 */

import type { NextFunction, Response } from 'express';
import { ZodError } from 'zod';
import { sanitizeLogMessage, sanitizeUrlPathForLogs } from '../config/security';
import { RepositoryError } from '../db/repository.types';
import { createErrorResponse } from '../schemas/common.schema';
import type { MetricsCollector } from '../services/observability/metrics.service';
import { PaymentGatewayError } from '../services/payments/payment.interface';
import { SubscriptionGatewayError } from '../services/subscription/entitlement.service';
import type { RequestWithId } from './requestLogger';

export class HttpApiError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'HttpApiError';
  }
}

export function createErrorHandlerMiddleware(metricsCollector?: MetricsCollector) {
  return function errorHandlerMiddleware(
    err: unknown,
    req: RequestWithId,
    res: Response,
    _next: NextFunction,
  ): void {
    const path = sanitizeUrlPathForLogs(req.originalUrl || '');

    if (err instanceof HttpApiError) {
      if (err.statusCode === 401 && path.includes('/auth/')) {
        metricsCollector?.recordAuthFailure();
      }
      if (path.includes('/webhooks/payments')) {
        metricsCollector?.recordWebhookFailure();
      }
      if (path.includes('/market/') && err.statusCode >= 500) {
        metricsCollector?.recordMarketDataFailure();
      }
      res
        .status(err.statusCode)
        .json(createErrorResponse(err.code, err.message, req.requestId, err.details));
      return;
    }

    if (err instanceof ZodError) {
      const firstIssue = err.issues[0];
      res.status(400).json(
        createErrorResponse(
          'VALIDATION_ERROR',
          firstIssue?.message ?? 'Invalid request payload.',
          req.requestId,
          { issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) },
        ),
      );
      return;
    }

    if (err instanceof PaymentGatewayError) {
      if (path.includes('/webhooks/payments')) {
        metricsCollector?.recordWebhookFailure();
      }
      res
        .status(err.statusCode)
        .json(createErrorResponse(err.code, err.message, req.requestId, err.details));
      return;
    }

    if (err instanceof SubscriptionGatewayError) {
      const status = err.code === 'INVALID_PLAN_TRANSITION' ? 400 : 503;
      res.status(status).json(createErrorResponse(err.code, err.message, req.requestId));
      return;
    }

    if (err instanceof RepositoryError) {
      const statusMap: Record<RepositoryError['code'], number> = {
        CONFLICT: 409,
        NOT_FOUND: 404,
        FOREIGN_KEY_VIOLATION: 400,
        CONSTRAINT_VIOLATION: 400,
        DATABASE_NOT_CONFIGURED: 503,
      };
      res
        .status(statusMap[err.code])
        .json(createErrorResponse(err.code, err.message, req.requestId));
      return;
    }

    if (path.includes('/market/')) {
      metricsCollector?.recordMarketDataFailure();
    }

    if (process.env.NODE_ENV !== 'test') {
      const safeMsg = sanitizeLogMessage(err instanceof Error ? err.message : String(err));
      console.error(
        JSON.stringify({
          level: 'error',
          event: 'UNHANDLED_API_ERROR',
          requestId: req.requestId,
          method: req.method,
          path,
          message: safeMsg,
          timestamp: new Date().toISOString(),
        }),
      );
    }

    const isDev = process.env.NODE_ENV === 'development';
    const message =
      err instanceof Error && isDev
        ? sanitizeLogMessage(err.message)
        : 'An unexpected internal error occurred.';

    res.status(500).json(createErrorResponse('INTERNAL_SERVER_ERROR', message, req.requestId));
  };
}

export const errorHandlerMiddleware = createErrorHandlerMiddleware();
