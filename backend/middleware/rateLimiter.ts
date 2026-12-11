/**
 * @fileoverview Bounded in-memory fixed-window rate limiter for Phase 1.
 * Production scaling can swap this interface for a Redis-backed limiter.
 */

import type { NextFunction, Request, Response } from 'express';
import { createErrorResponse } from '../schemas/common.schema';
import type { RequestWithId } from './requestLogger';

interface RateBucket {
  count: number;
  resetAt: number;
}

export interface RateLimiterOptions {
  windowMs: number;
  maxRequests: number;
}

export class InMemoryRateLimiter {
  private readonly buckets = new Map<string, RateBucket>();

  constructor(private readonly options: RateLimiterOptions) {}

  consume(key: string, now = Date.now()): { allowed: boolean; remaining: number; resetAt: number } {
    const existing = this.buckets.get(key);
    if (!existing || now >= existing.resetAt) {
      const fresh: RateBucket = { count: 1, resetAt: now + this.options.windowMs };
      // Prevent unbounded memory growth under DDoS by capping map size
      if (this.buckets.size >= 10_000) {
        const firstKey = this.buckets.keys().next().value;
        if (firstKey !== undefined) this.buckets.delete(firstKey);
      }
      this.buckets.set(key, fresh);
      return {
        allowed: true,
        remaining: Math.max(0, this.options.maxRequests - 1),
        resetAt: fresh.resetAt,
      };
    }

    existing.count += 1;
    const allowed = existing.count <= this.options.maxRequests;
    return {
      allowed,
      remaining: Math.max(0, this.options.maxRequests - existing.count),
      resetAt: existing.resetAt,
    };
  }
}

export function createRateLimiterMiddleware(options: RateLimiterOptions) {
  const limiter = new InMemoryRateLimiter(options);

  return function rateLimiterMiddleware(req: RequestWithId, res: Response, next: NextFunction): void {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const result = limiter.consume(clientIp);

    res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(result.remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(result.resetAt / 1000)));

    if (!result.allowed) {
      res.status(429).json(
        createErrorResponse(
          'RATE_LIMIT_EXCEEDED',
          'Too many requests. Please retry after the current rate-limit window resets.',
          req.requestId,
        ),
      );
      return;
    }

    next();
  };
}
