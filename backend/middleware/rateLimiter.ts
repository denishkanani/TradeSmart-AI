/**
 * @fileoverview Distributed Redis-backed rate limiter with bounded in-memory fallback,
 * differentiated endpoint policies (auth, password reset, public market, historical market,
 * payment checkout, payment webhooks, admin), standard rate-limit headers, and admin telemetry.
 */

import type { NextFunction, Response } from 'express';
import { createErrorResponse } from '../schemas/common.schema';
import type { DistributedCacheService } from '../services/cache/cache.service';
import type { RequestWithId } from './requestLogger';

interface RateBucket {
  count: number;
  resetAt: number;
}

export type RateLimitPolicyName =
  | 'default'
  | 'auth'
  | 'passwordReset'
  | 'publicMarketData'
  | 'historicalMarketData'
  | 'paymentCheckout'
  | 'paymentWebhook'
  | 'angelOneLogin'
  | 'admin';

export interface RateLimiterOptions {
  windowMs: number;
  maxRequests: number;
  policyName?: RateLimitPolicyName;
  keyScope?: 'ip' | 'userOrIp';
  distributedCache?: DistributedCacheService;
  telemetry?: RateLimitTelemetryRecorder;
  minIntervalMs?: number;
}

export interface RateLimitEvent {
  timestamp: string;
  policy: RateLimitPolicyName;
  keyScope: 'ip' | 'userOrIp';
  clientKey: string;
  path: string;
  method: string;
  limit: number;
  distributed: boolean;
}

export class RateLimitTelemetryRecorder {
  private totalAllowed = 0;
  private totalBlocked = 0;
  private readonly blockedByPolicy: Record<string, number> = {};
  private readonly recentEvents: RateLimitEvent[] = [];

  constructor(private readonly maxEvents: number = 100) {}

  recordAllowed(): void {
    this.totalAllowed += 1;
  }

  recordBlocked(event: RateLimitEvent): void {
    this.totalBlocked += 1;
    this.blockedByPolicy[event.policy] = (this.blockedByPolicy[event.policy] ?? 0) + 1;
    this.recentEvents.unshift(event);
    if (this.recentEvents.length > this.maxEvents) {
      this.recentEvents.length = this.maxEvents;
    }
  }

  getSummary() {
    return {
      totalAllowed: this.totalAllowed,
      totalBlocked: this.totalBlocked,
      blockedByPolicy: { ...this.blockedByPolicy },
      recentBlockedEvents: [...this.recentEvents],
    };
  }
}

export class InMemoryRateLimiter {
  private readonly buckets = new Map<string, RateBucket>();

  constructor(private readonly options: { windowMs: number; maxRequests: number }) {}

  consume(key: string, now = Date.now()): { allowed: boolean; remaining: number; resetAt: number } {
    const existing = this.buckets.get(key);
    if (!existing || now >= existing.resetAt) {
      const fresh: RateBucket = { count: 1, resetAt: now + this.options.windowMs };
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

function maskClientKey(raw: string): string {
  if (raw.startsWith('user:')) return raw;
  const parts = raw.split('.');
  if (parts.length === 4) {
    return `${parts[0]}.${parts[1]}.x.x`;
  }
  return raw.slice(0, 20);
}

export function createRateLimiterMiddleware(options: RateLimiterOptions) {
  const localLimiter = new InMemoryRateLimiter(options);
  const policyName: RateLimitPolicyName = options.policyName ?? 'default';
  const keyScope = options.keyScope ?? 'ip';
  const lastAcceptedAt = new Map<string, number>();

  return async function rateLimiterMiddleware(
    req: RequestWithId,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    const authReq = req as RequestWithId & { auth?: { userId?: string } };
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const subjectKey =
      keyScope === 'userOrIp' && authReq.auth?.userId
        ? `user:${authReq.auth.userId}`
        : `ip:${clientIp}`;
    const compositeKey = `${policyName}:${subjectKey}`;

    const now = Date.now();
    const previousAcceptedAt = lastAcceptedAt.get(compositeKey);
    if (
      options.minIntervalMs &&
      previousAcceptedAt !== undefined &&
      now - previousAcceptedAt < options.minIntervalMs
    ) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((options.minIntervalMs - (now - previousAcceptedAt)) / 1000),
      );
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.setHeader('X-RateLimit-Policy', `${policyName};cooldown=true`);
      res.status(429).json(
        createErrorResponse(
          'RATE_LIMIT_EXCEEDED',
          'Please wait before trying this operation again.',
          req.requestId,
          { policy: policyName, retryAfterSeconds },
        ),
      );
      return;
    }

    let allowed: boolean;
    let remaining: number;
    let resetAtMs: number;
    let distributed = false;

    if (options.distributedCache) {
      const counter = await options.distributedCache.incrRateLimit(compositeKey, options.windowMs);
      allowed = counter.count <= options.maxRequests;
      remaining = Math.max(0, options.maxRequests - counter.count);
      resetAtMs = counter.resetAtMs;
      distributed = counter.distributed;
    } else {
      const localResult = localLimiter.consume(compositeKey);
      allowed = localResult.allowed;
      remaining = localResult.remaining;
      resetAtMs = localResult.resetAt;
    }

    const retryAfterSeconds = Math.max(1, Math.ceil((resetAtMs - Date.now()) / 1000));

    res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(resetAtMs / 1000)));
    res.setHeader('X-RateLimit-Policy', `${policyName};distributed=${distributed}`);

    if (!allowed) {
      res.setHeader('Retry-After', String(retryAfterSeconds));
      options.telemetry?.recordBlocked({
        timestamp: new Date().toISOString(),
        policy: policyName,
        keyScope,
        clientKey: maskClientKey(subjectKey),
        path: req.originalUrl || req.url,
        method: req.method,
        limit: options.maxRequests,
        distributed,
      });

      res.status(429).json(
        createErrorResponse(
          'RATE_LIMIT_EXCEEDED',
          'Too many requests. Please retry after the current rate-limit window resets.',
          req.requestId,
          {
            policy: policyName,
            retryAfterSeconds,
          },
        ),
      );
      return;
    }

    if (options.minIntervalMs) {
      if (lastAcceptedAt.size >= 10_000) {
        const oldestKey = lastAcceptedAt.keys().next().value;
        if (oldestKey !== undefined) lastAcceptedAt.delete(oldestKey);
      }
      lastAcceptedAt.set(compositeKey, Date.now());
    }

    options.telemetry?.recordAllowed();
    next();
  };
}

export function buildPolicyRateLimiters(
  baseOptions: { windowMs: number; maxRequests: number },
  distributedCache?: DistributedCacheService,
  telemetry?: RateLimitTelemetryRecorder,
) {
  return {
    default: createRateLimiterMiddleware({
      windowMs: baseOptions.windowMs,
      maxRequests: baseOptions.maxRequests,
      policyName: 'default',
      keyScope: 'ip',
      distributedCache,
      telemetry,
    }),
    auth: createRateLimiterMiddleware({
      windowMs: baseOptions.windowMs,
      maxRequests: Math.min(baseOptions.maxRequests, 25),
      policyName: 'auth',
      keyScope: 'ip',
      distributedCache,
      telemetry,
    }),
    passwordReset: createRateLimiterMiddleware({
      windowMs: Math.max(baseOptions.windowMs, 300_000),
      maxRequests: 8,
      policyName: 'passwordReset',
      keyScope: 'ip',
      distributedCache,
      telemetry,
    }),
    publicMarketData: createRateLimiterMiddleware({
      windowMs: baseOptions.windowMs,
      maxRequests: Math.max(baseOptions.maxRequests, 120),
      policyName: 'publicMarketData',
      keyScope: 'ip',
      distributedCache,
      telemetry,
    }),
    historicalMarketData: createRateLimiterMiddleware({
      windowMs: baseOptions.windowMs,
      maxRequests: Math.min(Math.max(40, Math.floor(baseOptions.maxRequests * 0.5)), baseOptions.maxRequests),
      policyName: 'historicalMarketData',
      keyScope: 'userOrIp',
      distributedCache,
      telemetry,
    }),
    paymentCheckout: createRateLimiterMiddleware({
      windowMs: baseOptions.windowMs,
      maxRequests: 15,
      policyName: 'paymentCheckout',
      keyScope: 'userOrIp',
      distributedCache,
      telemetry,
    }),
    paymentWebhook: createRateLimiterMiddleware({
      windowMs: baseOptions.windowMs,
      maxRequests: 500,
      policyName: 'paymentWebhook',
      keyScope: 'ip',
      distributedCache,
      telemetry,
    }),
    angelOneLogin: createRateLimiterMiddleware({
      windowMs: 300_000,
      maxRequests: 3,
      policyName: 'angelOneLogin',
      keyScope: 'userOrIp',
      minIntervalMs: 1_000,
      distributedCache,
      telemetry,
    }),
    admin: createRateLimiterMiddleware({
      windowMs: baseOptions.windowMs,
      maxRequests: 60,
      policyName: 'admin',
      keyScope: 'userOrIp',
      distributedCache,
      telemetry,
    }),
  };
}

