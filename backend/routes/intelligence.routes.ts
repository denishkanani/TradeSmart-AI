/**
 * @fileoverview Phase 8 Market Intelligence REST routes (/api/v1/intelligence/*).
 * Serves Daily Market Summary, Market Trend Analysis, and Deterministic Market Intelligence Feed.
 */

import { Router, type Request } from 'express';
import type { AuthService } from '../auth/auth.service';
import type { AppEnvConfig } from '../config/env';
import { createRateLimiterMiddleware, type RateLimitTelemetryRecorder } from '../middleware/rateLimiter';
import type { SubscriptionTier } from '../models/entities';
import { validateBoundedLimitQuery, validateExchangeScopeQuery } from '../schemas/ai.schema';
import { createSuccessResponse } from '../schemas/common.schema';
import { mapAiErrorToHttp } from '../services/ai/ai.errors';
import type { AiIntelligenceService } from '../services/ai/ai.service';
import type { DistributedCacheService } from '../services/cache/cache.service';
import type { ComplianceService } from '../services/compliance/compliance.service';

export function createIntelligenceRouter(
  env: AppEnvConfig,
  authService: AuthService,
  aiService: AiIntelligenceService,
  options: {
    complianceService?: ComplianceService;
    distributedCache?: DistributedCacheService;
    rateLimitTelemetry?: RateLimitTelemetryRecorder;
  } = {},
): Router {
  const router = Router();

  const intelligenceLimiter = createRateLimiterMiddleware({
    windowMs: env.rateLimit.windowMs,
    maxRequests: Math.max(6, Math.min(35, Math.floor(env.rateLimit.maxRequests * 0.35))),
    policyName: 'default',
    keyScope: 'userOrIp',
    distributedCache: options.distributedCache,
    telemetry: options.rateLimitTelemetry,
  });

  async function resolveOptionalVerifiedAuth(
    req: Request,
  ): Promise<{ userId: string | null; tier: SubscriptionTier }> {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return { userId: null, tier: 'FREE' };
    }
    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) return { userId: null, tier: 'FREE' };
    try {
      const claims = await authService.verifyAccessToken(token);
      return { userId: claims.userId, tier: claims.tier };
    } catch {
      return { userId: null, tier: 'FREE' };
    }
  }

  router.get('/intelligence/market-summary', intelligenceLimiter, async (req, res, next) => {
    try {
      options.complianceService?.assertFeatureGateAllowed('AI_RESEARCH_FEATURES');
      const { userId, tier } = await resolveOptionalVerifiedAuth(req);
      const bypassCache = String(req.query.refresh ?? '').toLowerCase() === 'true';
      const summary = await aiService.getDailyMarketSummary({ tier, userId, bypassCache });
      res.status(200).json(createSuccessResponse(summary));
    } catch (error) {
      next(mapAiErrorToHttp(error));
    }
  });

  router.get('/intelligence/market-trends', intelligenceLimiter, async (req, res, next) => {
    try {
      options.complianceService?.assertFeatureGateAllowed('AI_RESEARCH_FEATURES');
      const { userId, tier } = await resolveOptionalVerifiedAuth(req);
      const exchangeScope = validateExchangeScopeQuery(req.query.exchange);
      const bypassCache = String(req.query.refresh ?? '').toLowerCase() === 'true';
      const trends = await aiService.getMarketTrends({
        exchangeScope,
        tier,
        userId,
        bypassCache,
      });
      res.status(200).json(createSuccessResponse(trends));
    } catch (error) {
      next(mapAiErrorToHttp(error));
    }
  });

  router.get('/intelligence/feed', intelligenceLimiter, async (req, res, next) => {
    try {
      const { tier } = await resolveOptionalVerifiedAuth(req);
      const exchangeScope = validateExchangeScopeQuery(req.query.exchange);
      const limit = validateBoundedLimitQuery(req.query.limit, 15, 30);
      const feed = await aiService.getIntelligenceFeed({ exchangeScope, tier, limit });
      res.status(200).json(createSuccessResponse(feed));
    } catch (error) {
      next(mapAiErrorToHttp(error));
    }
  });

  return router;
}
