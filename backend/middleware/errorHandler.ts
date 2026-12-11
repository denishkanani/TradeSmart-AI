/**
 * @fileoverview Centralized API error handler preventing internal stack traces from leaking in responses.
 */

import type { NextFunction, Request, Response } from 'express';
import { RepositoryError } from '../db/repository.types';
import { createErrorResponse } from '../schemas/common.schema';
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

export function errorHandlerMiddleware(
  err: unknown,
  req: RequestWithId,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof HttpApiError) {
    res.status(err.statusCode).json(createErrorResponse(err.code, err.message, req.requestId, err.details));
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

  const isDev = process.env.NODE_ENV === 'development';
  const message = err instanceof Error && isDev ? err.message : 'An unexpected internal error occurred.';

  res.status(500).json(createErrorResponse('INTERNAL_SERVER_ERROR', message, req.requestId));
}
