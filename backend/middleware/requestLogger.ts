/**
 * @fileoverview Request correlation ID and structured HTTP request logger.
 */

import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { sanitizeUrlPathForLogs } from '../config/security';
import type { MetricsCollector } from '../services/observability/metrics.service';

export interface RequestWithId extends Request {
  requestId?: string;
}

export function createRequestLoggerMiddleware(metricsCollector?: MetricsCollector) {
  return function requestLoggerMiddleware(
    req: RequestWithId,
    res: Response,
    next: NextFunction,
  ): void {
    const requestId = crypto.randomUUID();
    req.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);

    const startedAt = Date.now();
    res.on('finish', () => {
      const durationMs = Date.now() - startedAt;
      metricsCollector?.recordRequest(res.statusCode, durationMs);
      if (process.env.NODE_ENV === 'test') return;
      const logLine = {
        level: res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
        requestId,
        method: req.method,
        path: sanitizeUrlPathForLogs(req.originalUrl),
        statusCode: res.statusCode,
        durationMs,
        timestamp: new Date().toISOString(),
      };
      console.info(JSON.stringify(logLine));
    });

    next();
  };
}

export const requestLoggerMiddleware = createRequestLoggerMiddleware();
