/**
 * @fileoverview Phase 8 AI Research, History, Usage, Status, and News Intelligence REST routes.
 * Enforces JWT authentication, server-side tier/quota resolution (never trusting client preview headers),
 * IDOR ownership checks, dedicated AI rate limiting, audit logging, and normalized error handling.
 */

import { Router, type Request } from 'express';
import type { AuthService } from '../auth/auth.service';
import type { AppEnvConfig } from '../config/env';
import type { PersistenceRepository } from '../db/repository.types';
import { createAuthGuard, type AuthenticatedRequest } from '../middleware/authGuard';
import { HttpApiError } from '../middleware/errorHandler';
import { createRateLimiterMiddleware } from '../middleware/rateLimiter';
import type { RateLimitTelemetryRecorder } from '../middleware/rateLimiter';
import type { SubscriptionTier } from '../models/entities';
import {
  validateBoundedLimitQuery,
  validateNewsQuery,
  validateStockResearchRequest,
} from '../schemas/ai.schema';
import { createSuccessResponse } from '../schemas/common.schema';
import { mapAiErrorToHttp } from '../services/ai/ai.errors';
import type { AiIntelligenceService } from '../services/ai/ai.service';
import type { DistributedCacheService } from '../services/cache/cache.service';
import type { ComplianceService } from '../services/compliance/compliance.service';
import { EntitlementService } from '../services/subscription/entitlement.service';

export function createAiRouter(
  env: AppEnvConfig,
  authService: AuthService,
  repository: PersistenceRepository,
  aiService: AiIntelligenceService,
  options: {
    complianceService?: ComplianceService;
    distributedCache?: DistributedCacheService;
    rateLimitTelemetry?: RateLimitTelemetryRecorder;
  } = {},
): Router {
  const router = Router();
  const authGuard = createAuthGuard(authService);
  const entitlements = new EntitlementService(env);

  // Dedicated stricter rate limiter for AI generation endpoints
  const aiGenerationLimiter = createRateLimiterMiddleware({
    windowMs: env.rateLimit.windowMs,
    maxRequests: Math.max(4, Math.min(25, Math.floor(env.rateLimit.maxRequests * 0.25))),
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

  router.get('/ai/status', async (req, res, next) => {
    try {
      const { tier } = await resolveOptionalVerifiedAuth(req);
      const status = await aiService.getStatus(tier);
      res.status(200).json(createSuccessResponse(status));
    } catch (error) {
      next(mapAiErrorToHttp(error));
    }
  });

  router.post(
    '/ai/stock-research',
    aiGenerationLimiter,
    authGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        options.complianceService?.assertFeatureGateAllowed('AI_RESEARCH_FEATURES');
        const validated = validateStockResearchRequest(req.body);
        const report = await aiService.generateStockResearch({
          userId: req.auth!.userId,
          tier: req.auth!.tier,
          exchange: validated.exchange,
          symbol: validated.symbol,
          depth: validated.depth,
          focusPrompt: validated.focusPrompt,
          bypassCache: validated.bypassCache,
        });

        if (repository.isConfigured) {
          await repository.createAuditLog({
            actorUserId: req.auth!.userId,
            action: 'AI_STOCK_RESEARCH_GENERATED',
            resourceType: 'AI_RESEARCH_HISTORY',
            resourceId: report.historyId,
            ipAddress: req.ip || 'unknown',
            outcome: 'SUCCESS',
            metadata: {
              exchange: validated.exchange,
              symbol: validated.symbol,
              depth: validated.depth,
              providerId: report.providerMeta.providerId,
              modelId: report.providerMeta.modelId,
              cached: report.providerMeta.cached,
            },
          });
        }

        res.status(200).json(createSuccessResponse({ report }));
      } catch (error) {
        next(mapAiErrorToHttp(error));
      }
    },
  );

  router.get('/ai/research-history', authGuard, async (req: AuthenticatedRequest, res, next) => {
    try {
      const plan = entitlements.getPlan(req.auth!.tier);
      const requestedLimit = validateBoundedLimitQuery(
        req.query.limit,
        Math.min(25, plan.limits.maxAiResearchHistory),
        plan.limits.maxAiResearchHistory,
      );
      const items = await repository.listUserAiResearchHistory(req.auth!.userId, requestedLimit);

      res.status(200).json(
        createSuccessResponse({
          items,
          tier: req.auth!.tier,
          maxHistoryLimit: plan.limits.maxAiResearchHistory,
        }),
      );
    } catch (error) {
      next(mapAiErrorToHttp(error));
    }
  });

  router.get('/ai/research-history/:id', authGuard, async (req: AuthenticatedRequest, res, next) => {
    try {
      const existing = await repository.getAiResearchHistoryById(req.params.id);
      if (!existing) {
        throw new HttpApiError(404, 'AI_RESEARCH_NOT_FOUND', 'Research history entry not found.');
      }
      if (existing.userId !== req.auth!.userId) {
        throw new HttpApiError(
          403,
          'FORBIDDEN_RESOURCE_OWNERSHIP',
          'You do not have permission to access this research history entry.',
        );
      }

      res.status(200).json(createSuccessResponse({ item: existing }));
    } catch (error) {
      next(mapAiErrorToHttp(error));
    }
  });

  router.delete(
    '/ai/research-history/:id',
    authGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const existing = await repository.getAiResearchHistoryById(req.params.id);
        if (!existing) {
          throw new HttpApiError(404, 'AI_RESEARCH_NOT_FOUND', 'Research history entry not found.');
        }
        if (existing.userId !== req.auth!.userId) {
          throw new HttpApiError(
            403,
            'FORBIDDEN_RESOURCE_OWNERSHIP',
            'You do not have permission to delete this research history entry.',
          );
        }

        await repository.deleteAiResearchHistory(existing.id, req.auth!.userId);
        await repository.createAuditLog({
          actorUserId: req.auth!.userId,
          action: 'AI_STOCK_RESEARCH_DELETED',
          resourceType: 'AI_RESEARCH_HISTORY',
          resourceId: existing.id,
          ipAddress: req.ip || 'unknown',
          outcome: 'SUCCESS',
          metadata: { instrumentId: existing.instrumentId },
        });

        res.status(200).json(createSuccessResponse({ deleted: true, id: existing.id }));
      } catch (error) {
        next(mapAiErrorToHttp(error));
      }
    },
  );

  router.get('/ai/usage', authGuard, async (req: AuthenticatedRequest, res, next) => {
    try {
      const usage = await aiService.getUserUsage(req.auth!.userId, req.auth!.tier);
      res.status(200).json(createSuccessResponse(usage));
    } catch (error) {
      next(mapAiErrorToHttp(error));
    }
  });

  router.get('/ai/news-intelligence', aiGenerationLimiter, async (req, res, next) => {
    try {
      const { userId, tier } = await resolveOptionalVerifiedAuth(req);
      const parsed = validateNewsQuery(req.query as Record<string, unknown>);
      const payload = await aiService.getNewsIntelligence({
        exchange: parsed.exchange,
        symbol: parsed.symbol,
        limit: parsed.limit,
        tier,
        userId,
      });
      res.status(200).json(createSuccessResponse(payload));
    } catch (error) {
      next(mapAiErrorToHttp(error));
    }
  });

  return router;
}
