/**
 * @fileoverview Phase 9 Advanced Risk Analysis & Investment Intelligence REST router.
 * Enforces JWT authentication for portfolio/scenario/history endpoints, server-side tier resolution
 * (ignoring any client-supplied tier preview headers), strict ownership isolation (IDOR protection),
 * dedicated rate limiting, audit logging, and normalized API envelopes.
 */

import { Router, type Request } from 'express';
import type { AuthService } from '../auth/auth.service';
import type { AppEnvConfig } from '../config/env';
import type { PersistenceRepository } from '../db/repository.types';
import { createAuthGuard, type AuthenticatedRequest } from '../middleware/authGuard';
import { HttpApiError } from '../middleware/errorHandler';
import { createRateLimiterMiddleware } from '../middleware/rateLimiter';
import type { SubscriptionTier } from '../models/entities';
import { createSuccessResponse } from '../schemas/common.schema';
import {
  validateCorrelationRequest,
  validatePortfolioRiskRequest,
  validateRiskHistoryLimit,
  validateScenarioStressRequest,
  validateStockRiskRequest,
} from '../schemas/risk.schema';
import { mapAiErrorToHttp } from '../services/ai/ai.errors';
import type { RiskAnalysisService } from '../services/risk/risk.service';

export function createRiskRouter(
  env: AppEnvConfig,
  authService: AuthService,
  repository: PersistenceRepository,
  riskService: RiskAnalysisService,
): Router {
  const router = Router();
  const authGuard = createAuthGuard(authService);

  // Dedicated rate limiter for computationally intensive risk / stress endpoints
  const riskComputeLimiter = createRateLimiterMiddleware({
    windowMs: env.rateLimit.windowMs,
    maxRequests: Math.max(6, Math.min(40, Math.floor(env.rateLimit.maxRequests * 0.35))),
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

  async function safeAudit(input: {
    actorUserId: string | null;
    action: string;
    resourceType: string;
    resourceId: string | null;
    req: Request;
    outcome: 'SUCCESS' | 'DENIED' | 'ERROR';
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    if (!repository.isConfigured) return;
    try {
      await repository.createAuditLog({
        actorUserId: input.actorUserId,
        action: input.action,
        resourceType: input.resourceType,
        resourceId: input.resourceId,
        ipAddress: input.req.ip || 'unknown',
        outcome: input.outcome,
        metadata: input.metadata ?? {},
      });
    } catch {
      // Never break user response if audit logging fails
    }
  }

  // 1. Risk Engine Status & Thresholds
  router.get('/risk/status', async (req, res, next) => {
    try {
      const { tier } = await resolveOptionalVerifiedAuth(req);
      const status = await riskService.getStatus(tier);
      res.status(200).json(createSuccessResponse(status));
    } catch (error) {
      next(mapAiErrorToHttp(error));
    }
  });

  // 2. Individual Stock Risk Analysis
  router.post('/risk/stock-analysis', riskComputeLimiter, async (req, res, next) => {
    try {
      const { userId, tier } = await resolveOptionalVerifiedAuth(req);
      const validated = validateStockRiskRequest(req.body);
      const report = await riskService.analyzeStockRisk({
        userId,
        tier,
        ...validated,
      });

      if (validated.saveToHistory && userId) {
        await safeAudit({
          actorUserId: userId,
          action: 'RISK_REPORT_SAVED',
          resourceType: 'risk_report_history',
          resourceId: report.historyId ?? null,
          req,
          outcome: 'SUCCESS',
          metadata: { reportType: 'STOCK_RISK', subject: report.instrument.instrumentId },
        });
      }

      res.status(200).json(createSuccessResponse(report));
    } catch (error) {
      next(mapAiErrorToHttp(error));
    }
  });

  // 3. Portfolio Risk, Concentration, Drawdown & Correlation Analysis (Authenticated + Owner-Verified)
  router.post(
    '/risk/portfolio-analysis',
    riskComputeLimiter,
    authGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const userId = req.auth!.userId;
        const tier = req.auth!.tier;
        const validated = validatePortfolioRiskRequest(req.body);

        const report = await riskService.analyzePortfolioRisk({
          userId,
          tier,
          ...validated,
        });

        await safeAudit({
          actorUserId: userId,
          action: 'PORTFOLIO_RISK_ANALYZED',
          resourceType: 'portfolio_tracker',
          resourceId: validated.portfolioId,
          req,
          outcome: 'SUCCESS',
          metadata: {
            lookbackPeriod: validated.lookbackPeriod,
            savedHistoryId: report.historyId ?? null,
          },
        });

        res.status(200).json(createSuccessResponse(report));
      } catch (error) {
        if (error instanceof HttpApiError && error.code === 'FORBIDDEN_RESOURCE_OWNERSHIP') {
          await safeAudit({
            actorUserId: req.auth?.userId ?? null,
            action: 'PORTFOLIO_RISK_DENIED_OWNERSHIP',
            resourceType: 'portfolio_tracker',
            resourceId: typeof req.body?.portfolioId === 'string' ? req.body.portfolioId : null,
            req,
            outcome: 'DENIED',
          });
        }
        next(mapAiErrorToHttp(error));
      }
    },
  );

  // 4. Multi-Stock Correlation Matrix Analysis (Paid Tier Enforced Server-Side)
  router.post('/risk/correlation', riskComputeLimiter, async (req, res, next) => {
    try {
      const { userId, tier } = await resolveOptionalVerifiedAuth(req);
      const validated = validateCorrelationRequest(req.body);
      const report = await riskService.analyzeCorrelation({
        userId,
        tier,
        ...validated,
      });

      if (validated.saveToHistory && userId) {
        await safeAudit({
          actorUserId: userId,
          action: 'RISK_CORRELATION_SAVED',
          resourceType: 'risk_report_history',
          resourceId: report.historyId ?? null,
          req,
          outcome: 'SUCCESS',
          metadata: { instrumentCount: validated.instruments.length },
        });
      }

      res.status(200).json(createSuccessResponse(report));
    } catch (error) {
      next(mapAiErrorToHttp(error));
    }
  });

  // 5. Hypothetical Scenario Stress Testing (Authenticated + Owner-Verified + Bounded Shocks)
  router.post(
    '/risk/scenario',
    riskComputeLimiter,
    authGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const userId = req.auth!.userId;
        const tier = req.auth!.tier;
        const validated = validateScenarioStressRequest(req.body);

        const report = await riskService.runScenarioStressTest(userId, tier, validated);

        await safeAudit({
          actorUserId: userId,
          action: 'RISK_SCENARIO_EXECUTED',
          resourceType: 'portfolio_tracker',
          resourceId: validated.portfolioId,
          req,
          outcome: 'SUCCESS',
          metadata: {
            scenarioType: validated.scenarioType,
            shockCount: validated.shocks.length,
            savedHistoryId: report.historyId ?? null,
          },
        });

        res.status(200).json(createSuccessResponse(report));
      } catch (error) {
        if (error instanceof HttpApiError && error.code === 'FORBIDDEN_RESOURCE_OWNERSHIP') {
          await safeAudit({
            actorUserId: req.auth?.userId ?? null,
            action: 'RISK_SCENARIO_DENIED_OWNERSHIP',
            resourceType: 'portfolio_tracker',
            resourceId: typeof req.body?.portfolioId === 'string' ? req.body.portfolioId : null,
            req,
            outcome: 'DENIED',
          });
        }
        next(mapAiErrorToHttp(error));
      }
    },
  );

  // 6. List User's Saved Risk Report History
  router.get('/risk/history', authGuard, async (req: AuthenticatedRequest, res, next) => {
    try {
      const limit = validateRiskHistoryLimit(req.query.limit);
      const items = await riskService.listHistory(req.auth!.userId, req.auth!.tier, limit);
      res.status(200).json(
        createSuccessResponse({
          items: items.map((item) => ({
            id: item.id,
            reportType: item.reportType,
            title: item.title,
            subjectKey: item.subjectKey,
            portfolioId: item.portfolioId,
            summaryMetrics: item.summaryMetrics,
            calculationMetadata: item.calculationMetadata,
            createdAt: item.createdAt,
          })),
          total: items.length,
        }),
      );
    } catch (error) {
      next(mapAiErrorToHttp(error));
    }
  });

  // 7. Get Single Saved Risk Report (Strict Ownership Verification)
  router.get('/risk/history/:id', authGuard, async (req: AuthenticatedRequest, res, next) => {
    try {
      const record = await riskService.getHistoryItemOwned(req.auth!.userId, req.params.id);
      res.status(200).json(createSuccessResponse(record));
    } catch (error) {
      if (error instanceof HttpApiError && error.code === 'FORBIDDEN_RESOURCE_OWNERSHIP') {
        await safeAudit({
          actorUserId: req.auth!.userId,
          action: 'RISK_HISTORY_GET_DENIED_OWNERSHIP',
          resourceType: 'risk_report_history',
          resourceId: req.params.id,
          req,
          outcome: 'DENIED',
        });
      }
      next(mapAiErrorToHttp(error));
    }
  });

  // 8. Delete Saved Risk Report (Strict Ownership Verification)
  router.delete('/risk/history/:id', authGuard, async (req: AuthenticatedRequest, res, next) => {
    try {
      await riskService.deleteHistoryItemOwned(req.auth!.userId, req.params.id);
      await safeAudit({
        actorUserId: req.auth!.userId,
        action: 'RISK_HISTORY_DELETED',
        resourceType: 'risk_report_history',
        resourceId: req.params.id,
        req,
        outcome: 'SUCCESS',
      });
      res.status(200).json(createSuccessResponse({ deleted: true, id: req.params.id }));
    } catch (error) {
      if (error instanceof HttpApiError && error.code === 'FORBIDDEN_RESOURCE_OWNERSHIP') {
        await safeAudit({
          actorUserId: req.auth!.userId,
          action: 'RISK_HISTORY_DELETE_DENIED_OWNERSHIP',
          resourceType: 'risk_report_history',
          resourceId: req.params.id,
          req,
          outcome: 'DENIED',
        });
      }
      next(mapAiErrorToHttp(error));
    }
  });

  return router;
}
