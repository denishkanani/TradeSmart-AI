/**
 * @fileoverview Phase 11 Daily Market Reports REST API routes (/api/v1/reports/*).
 */

import { Router, type Request } from 'express';
import type { AuthService } from '../auth/auth.service';
import type { AppEnvConfig } from '../config/env';
import { createAuthGuard, type AuthenticatedRequest } from '../middleware/authGuard';
import { createRateLimiterMiddleware } from '../middleware/rateLimiter';
import type { SubscriptionTier } from '../models/entities';
import { createSuccessResponse } from '../schemas/common.schema';
import {
  parseExportFormat,
  parseGenerateReportBody,
  parseReportsListQuery,
  parseReportType,
} from '../schemas/reports.schema';
import type { ReportService } from '../services/reports/report.service';

export function createReportsRouter(
  env: AppEnvConfig,
  authService: AuthService,
  reportService: ReportService,
): Router {
  const router = Router();
  const authGuard = createAuthGuard(authService);
  const adminGuard = createAuthGuard(authService, ['ADMIN']);

  const reportComputeLimiter = createRateLimiterMiddleware({
    windowMs: env.rateLimit.windowMs,
    maxRequests: Math.max(10, Math.min(40, Math.floor(env.rateLimit.maxRequests * 0.4))),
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

  router.get('/reports', async (req, res, next) => {
    try {
      const { tier } = await resolveOptionalVerifiedAuth(req);
      const query = parseReportsListQuery(req.query as Record<string, unknown>);
      const result = await reportService.listReports({
        reportType: query.reportType,
        limit: query.limit,
        offset: query.offset,
        tier,
      });
      res.status(200).json(createSuccessResponse(result));
    } catch (error) {
      next(error);
    }
  });

  router.get('/reports/latest', async (req, res, next) => {
    try {
      const { tier } = await resolveOptionalVerifiedAuth(req);
      const reportType = parseReportType(req.query.reportType, 'POST_MARKET');
      const allowStaleFallback = String(req.query.allowStale ?? 'true').toLowerCase() !== 'false';
      const report = await reportService.getLatestReport({
        reportType,
        tier,
        allowStaleFallback,
      });
      res.status(200).json(createSuccessResponse({ report }));
    } catch (error) {
      next(error);
    }
  });

  router.get('/reports/schedule', async (_req, res, next) => {
    try {
      const schedule = await reportService.getScheduleOverview();
      res.status(200).json(createSuccessResponse({ schedule }));
    } catch (error) {
      next(error);
    }
  });

  router.get('/reports/:reportId', async (req, res, next) => {
    try {
      const { tier } = await resolveOptionalVerifiedAuth(req);
      const report = await reportService.getReportById({
        reportId: req.params.reportId,
        tier,
      });
      res.status(200).json(createSuccessResponse({ report }));
    } catch (error) {
      next(error);
    }
  });

  router.get('/reports/:reportId/export', async (req, res, next) => {
    try {
      const { tier } = await resolveOptionalVerifiedAuth(req);
      const format = parseExportFormat(req.query.format);
      const report = await reportService.getReportById({
        reportId: req.params.reportId,
        tier,
      });

      if (format === 'csv') {
        const csv = reportService.formatReportAsCsv(report);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="tradesmart-${report.reportType.toLowerCase()}-${report.reportDateIst}.csv"`,
        );
        res.status(200).send(csv);
        return;
      }

      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="tradesmart-${report.reportType.toLowerCase()}-${report.reportDateIst}.json"`,
      );
      res.status(200).json(createSuccessResponse({ report }));
    } catch (error) {
      next(error);
    }
  });

  router.post(
    '/reports/generate',
    authGuard,
    reportComputeLimiter,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const body = parseGenerateReportBody(req.body);
        const report = await reportService.generateReport({
          reportType: body.reportType,
          includeAiSummary: body.includeAiSummary,
          userId: req.auth!.userId,
          tier: req.auth!.tier,
          ipAddress: req.ip || 'unknown',
        });
        res.status(201).json(createSuccessResponse({ report }));
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    '/reports/schedule/run',
    adminGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const refRaw = req.body && typeof req.body === 'object' ? (req.body as { referenceIso?: unknown }).referenceIso : undefined;
        const referenceDate =
          typeof refRaw === 'string' && !Number.isNaN(Date.parse(refRaw))
            ? new Date(refRaw)
            : new Date();
        const evaluation = await reportService.runDueSchedules(referenceDate);
        res.status(200).json(createSuccessResponse({ evaluation }));
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}
