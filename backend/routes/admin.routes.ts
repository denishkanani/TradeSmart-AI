/**
 * @fileoverview Strictly ADMIN-only RBAC routes for assigning user roles, managing subscriptions,
 * issuing refunds, and monitoring Redis, rate limits, payment webhooks, compliance readiness, and audit logs.
 * Every mutation is audit logged.
 */

import { Router, type RequestHandler } from 'express';
import { toSafeUserProfile, type AuthService } from '../auth/auth.service';
import type { PersistenceRepository } from '../db/repository.types';
import { createAuthGuard, type AuthenticatedRequest } from '../middleware/authGuard';
import { HttpApiError } from '../middleware/errorHandler';
import type { RateLimitTelemetryRecorder } from '../middleware/rateLimiter';
import { createSuccessResponse } from '../schemas/common.schema';
import { adminRefundSchema } from '../schemas/payment.schema';
import { parseAdminRoleBody, parseAdminSubscriptionBody } from '../schemas/phase4.schema';
import type { DistributedCacheService } from '../services/cache/cache.service';
import type { ComplianceService } from '../services/compliance/compliance.service';
import type { MetricsCollector } from '../services/observability/metrics.service';
import type { PaymentGatewayRegistry } from '../services/payments/payment.registry';
import type { PaymentService } from '../services/payments/payment.service';
import type { PaymentWebhookService } from '../services/payments/payment.webhook.service';

export function createAdminRouter(
  authService: AuthService,
  repository: PersistenceRepository,
  options: {
    distributedCache?: DistributedCacheService;
    rateLimitTelemetry?: RateLimitTelemetryRecorder;
    metricsCollector?: MetricsCollector;
    paymentRegistry?: PaymentGatewayRegistry;
    paymentService?: PaymentService;
    webhookService?: PaymentWebhookService;
    complianceService?: ComplianceService;
    adminRateLimiter?: RequestHandler;
  } = {},
): Router {
  const router = Router();
  const adminGuard = createAuthGuard(authService, ['ADMIN']);
  const adminLimiter: RequestHandler = options.adminRateLimiter ?? ((_req, _res, next) => next());

  router.patch(
    '/admin/users/:userId/role',
    adminLimiter,
    adminGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const { role } = parseAdminRoleBody(req.body);
        const updated = await repository.updateUserRole(req.params.userId, role);
        if (!updated) {
          throw new HttpApiError(404, 'USER_NOT_FOUND', 'Target user account does not exist.');
        }

        await repository.createAuditLog({
          actorUserId: req.auth!.userId,
          action: 'ADMIN_ROLE_ASSIGNED',
          resourceType: 'USER',
          resourceId: updated.id,
          ipAddress: req.ip || 'unknown',
          outcome: 'SUCCESS',
          metadata: { assignedRole: role },
        });

        res.status(200).json(createSuccessResponse({ user: toSafeUserProfile(updated) }));
      } catch (error) {
        next(error);
      }
    },
  );

  router.patch(
    '/admin/users/:userId/subscription',
    adminLimiter,
    adminGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const target = await repository.findUserById(req.params.userId);
        if (!target) {
          throw new HttpApiError(404, 'USER_NOT_FOUND', 'Target user account does not exist.');
        }

        const subInput = parseAdminSubscriptionBody(req.body);
        const subscription = await repository.upsertUserSubscription(target.id, subInput);

        await repository.createAuditLog({
          actorUserId: req.auth!.userId,
          action: 'ADMIN_SUBSCRIPTION_UPDATED',
          resourceType: 'USER_SUBSCRIPTION',
          resourceId: subscription.id,
          ipAddress: req.ip || 'unknown',
          outcome: 'SUCCESS',
          metadata: {
            targetUserId: target.id,
            tier: subInput.tier,
            status: subInput.status,
            planCode: subInput.planCode,
          },
        });

        res.status(200).json(createSuccessResponse({ subscription }));
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    '/admin/monitoring/overview',
    adminLimiter,
    adminGuard,
    async (_req: AuthenticatedRequest, res, next) => {
      try {
        const [
          redisHealth,
          paymentProviders,
          allSubs,
          recentPayments,
          recentWebhooks,
          recentRefunds,
        ] = await Promise.all([
          options.distributedCache?.checkHealth() ?? Promise.resolve(null),
          options.paymentRegistry?.getAllHealthStatuses() ?? Promise.resolve([]),
          repository.isConfigured ? repository.listAllUserSubscriptions(200) : Promise.resolve([]),
          repository.isConfigured
            ? repository.listAllSubscriptionPayments({ limit: 100 })
            : Promise.resolve([]),
          repository.isConfigured
            ? repository.listPaymentWebhookEvents({ limit: 100 })
            : Promise.resolve([]),
          repository.isConfigured ? repository.listPaymentRefunds({ limit: 50 }) : Promise.resolve([]),
        ]);

        const subscriptionSummary = {
          totalRecords: allSubs.length,
          paidActive: allSubs.filter((s) => s.tier === 'PAID' && s.status === 'ACTIVE').length,
          paidCancelled: allSubs.filter((s) => s.tier === 'PAID' && s.status === 'CANCELLED').length,
          free: allSubs.filter((s) => s.tier === 'FREE').length,
          expired: allSubs.filter((s) => s.status === 'EXPIRED').length,
        };

        const paymentSummary = {
          totalPayments: recentPayments.length,
          capturedCount: recentPayments.filter((p) => p.status === 'CAPTURED').length,
          failedCount: recentPayments.filter((p) => p.status === 'FAILED').length,
          refundedCount: recentPayments.filter((p) => p.status === 'REFUNDED').length,
          capturedVolumeInr: recentPayments
            .filter((p) => p.status === 'CAPTURED')
            .reduce((acc, p) => acc + Number(p.amountInr), 0),
          webhookFailedCount: recentWebhooks.filter((w) => w.processingStatus === 'FAILED').length,
          refundCount: recentRefunds.length,
        };

        res.status(200).json(
          createSuccessResponse({
            redis: {
              health: redisHealth,
              diagnostics: options.distributedCache?.getDiagnostics() ?? null,
            },
            rateLimiting: options.rateLimitTelemetry?.getSummary() ?? null,
            paymentProviders,
            subscriptionSummary,
            paymentSummary,
            compliance: options.complianceService?.evaluateReadiness() ?? null,
            observability: options.metricsCollector?.getSnapshot() ?? null,
          }),
        );
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    '/admin/payments',
    adminLimiter,
    adminGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const limitRaw = Number.parseInt(String(req.query.limit ?? '50'), 10);
        const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 200) : 50;
        const [payments, refunds] = await Promise.all([
          options.paymentService
            ? options.paymentService.listAllPaymentsForAdmin(limit)
            : repository.listAllSubscriptionPayments({ limit }),
          options.paymentService
            ? options.paymentService.listAllRefundsForAdmin(limit)
            : repository.listPaymentRefunds({ limit }),
        ]);
        res.status(200).json(createSuccessResponse({ payments, refunds }));
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    '/admin/payments/:paymentId/refund',
    adminLimiter,
    adminGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        if (!options.paymentService) {
          throw new HttpApiError(503, 'PAYMENT_SERVICE_UNAVAILABLE', 'Payment service unavailable.');
        }
        const parsed = adminRefundSchema.parse(req.body);
        const result = await options.paymentService.issueAdminRefund({
          adminUserId: req.auth!.userId,
          paymentId: req.params.paymentId,
          amountPaise: parsed.amountPaise,
          reason: parsed.reason,
          ipAddress: req.ip || 'unknown',
        });
        res.status(200).json(createSuccessResponse(result));
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    '/admin/webhooks/payments',
    adminLimiter,
    adminGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const limitRaw = Number.parseInt(String(req.query.limit ?? '50'), 10);
        const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 200) : 50;
        const events = options.webhookService
          ? await options.webhookService.listWebhookEventsForAdmin(limit)
          : await repository.listPaymentWebhookEvents({ limit });
        res.status(200).json(createSuccessResponse({ events }));
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    '/admin/compliance',
    adminLimiter,
    adminGuard,
    async (_req: AuthenticatedRequest, res, next) => {
      try {
        if (!options.complianceService) {
          throw new HttpApiError(503, 'COMPLIANCE_SERVICE_UNAVAILABLE', 'Compliance service unavailable.');
        }
        res.status(200).json(
          createSuccessResponse({
            readiness: options.complianceService.evaluateReadiness(),
          }),
        );
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    '/admin/audit-logs',
    adminLimiter,
    adminGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        if (!repository.isConfigured) {
          throw new HttpApiError(503, 'DATABASE_NOT_CONFIGURED', 'Database not configured.');
        }
        const limitRaw = Number.parseInt(String(req.query.limit ?? '50'), 10);
        const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 200) : 50;
        const logs = await repository.listAuditLogs(limit);
        res.status(200).json(createSuccessResponse({ logs }));
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}
