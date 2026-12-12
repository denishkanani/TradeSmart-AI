/**
 * @fileoverview Subscription tier catalog, checkout initiation, signature verification,
 * cancellation, payment/invoice history, and raw-body webhook endpoints.
 * Strictly handles SaaS intelligence software fees (INR) — NEVER investment custody.
 */

import { Router, type RequestHandler } from 'express';
import type { AuthService } from '../auth/auth.service';
import type { AppEnvConfig } from '../config/env';
import type { PersistenceRepository } from '../db/repository.types';
import { createAuthGuard, type AuthenticatedRequest } from '../middleware/authGuard';
import { HttpApiError } from '../middleware/errorHandler';
import { createSuccessResponse } from '../schemas/common.schema';
import {
  cancelSubscriptionSchema,
  checkoutCreateSchema,
  checkoutVerifySchema,
} from '../schemas/payment.schema';
import type { DistributedCacheService } from '../services/cache/cache.service';
import type { ComplianceService } from '../services/compliance/compliance.service';
import type { MetricsCollector } from '../services/observability/metrics.service';
import type { PaymentService } from '../services/payments/payment.service';
import type { PaymentProviderId } from '../services/payments/payment.types';
import type { PaymentWebhookService } from '../services/payments/payment.webhook.service';
import { EntitlementService } from '../services/subscription/entitlement.service';
import type { RequestWithRawBody } from './notifications.routes';

export function createSubscriptionRouter(
  env: AppEnvConfig,
  authService?: AuthService,
  repository?: PersistenceRepository,
  options: {
    paymentService?: PaymentService;
    webhookService?: PaymentWebhookService;
    complianceService?: ComplianceService;
    distributedCache?: DistributedCacheService;
    metricsCollector?: MetricsCollector;
    checkoutRateLimiter?: RequestHandler;
    webhookRateLimiter?: RequestHandler;
  } = {},
): Router {
  const router = Router();
  const entitlements = new EntitlementService(env);
  const noopMiddleware: RequestHandler = (_req, _res, next) => next();
  const checkoutLimiter = options.checkoutRateLimiter ?? noopMiddleware;
  const webhookLimiter = options.webhookRateLimiter ?? noopMiddleware;

  router.get('/subscription/plans', async (_req, res, next) => {
    try {
      const complianceReadiness = options.complianceService?.evaluateReadiness() ?? null;
      const pricingConfigured =
        env.subscription.paidMonthlyPriceInr !== null ||
        env.subscription.paidAnnualPriceInr !== null;

      const buildPayload = () => ({
        currency: env.subscription.currency,
        paymentGatewayConfigured: env.subscription.paymentGatewayConfigured,
        paymentGatewayProvider: env.subscription.paymentGatewayProvider,
        pricingConfigured,
        complianceGate: complianceReadiness
          ? {
              gateEnabled: complianceReadiness.gateEnabled,
              checkoutAllowed:
                !complianceReadiness.blockedFeatures.includes('PAID_SUBSCRIPTION_CHECKOUT'),
              missingVerifications: complianceReadiness.missingVerifications,
            }
          : null,
        custodyPolicy:
          'TradeSmart AI accepts subscription fees for software intelligence only. It never accepts investment deposits or holds customer funds.',
        plans: entitlements.getAllPlans(),
      });

      if (options.distributedCache) {
        const cached = await options.distributedCache.getOrLoad(
          'plans',
          'catalog_v1',
          async () => buildPayload(),
          { ttlSeconds: 30 },
        );
        res.status(200).json(createSuccessResponse(cached.value));
        return;
      }

      res.status(200).json(createSuccessResponse(buildPayload()));
    } catch (error) {
      next(error);
    }
  });

  if (options.webhookService) {
    router.post('/webhooks/payments/:provider', webhookLimiter, async (req, res, next) => {
      try {
        const providerRaw = req.params.provider?.trim().toLowerCase();
        if (
          providerRaw !== 'razorpay' &&
          providerRaw !== 'cashfree' &&
          providerRaw !== 'generic'
        ) {
          throw new HttpApiError(
            400,
            'UNSUPPORTED_PAYMENT_PROVIDER',
            `Unsupported webhook payment provider "${req.params.provider}".`,
          );
        }

        const rawBody = (req as RequestWithRawBody).rawBody;
        const result = await options.webhookService!.processWebhook({
          providerId: providerRaw as PaymentProviderId,
          rawBody,
          headers: req.headers,
        });
        if ((result as { status?: string; processingStatus?: string })?.processingStatus === 'FAILED') {
          options.metricsCollector?.recordWebhookFailure();
        }

        res.status(200).json(createSuccessResponse(result));
      } catch (error) {
        next(error);
      }
    });
  }

  if (authService && repository) {
    const authGuard = createAuthGuard(authService);

    router.get('/subscription/me', authGuard, async (req: AuthenticatedRequest, res, next) => {
      try {
        const userId = req.auth!.userId;
        if (options.paymentService) {
          await options.paymentService.checkAndExpireSubscriptionIfNeeded(userId);
        }

        const [subscription, watchlistsUsed, portfoliosUsed] = await Promise.all([
          repository.getSubscriptionByUserId(userId),
          repository.countUserWatchlists(userId),
          repository.countUserPortfolios(userId),
        ]);

        const effectiveTier =
          subscription &&
          subscription.tier === 'PAID' &&
          (subscription.status === 'ACTIVE' || subscription.status === 'CANCELLED') &&
          (!subscription.expiresAt || Date.parse(subscription.expiresAt) > Date.now())
            ? 'PAID'
            : req.auth!.tier === 'PAID' && !subscription
              ? 'PAID'
              : 'FREE';
        const plan = entitlements.getPlan(effectiveTier);

        res.status(200).json(
          createSuccessResponse({
            effectiveTier,
            subscription,
            plan,
            usage: {
              watchlistsUsed,
              portfoliosUsed,
            },
            paymentGatewayConfigured: env.subscription.paymentGatewayConfigured,
            paymentGatewayProvider: env.subscription.paymentGatewayProvider,
            billingPolicy:
              'Subscription payments apply solely to software access. TradeSmart AI never accepts investment deposits or manages brokerage cash.',
          }),
        );
      } catch (error) {
        next(error);
      }
    });

    if (options.paymentService) {
      router.post(
        '/subscription/checkout',
        checkoutLimiter,
        authGuard,
        async (req: AuthenticatedRequest, res, next) => {
          try {
            const parsed = checkoutCreateSchema.parse(req.body);
            const session = await options.paymentService!.createCheckoutSession({
              userId: req.auth!.userId,
              billingCycle: parsed.billingCycle,
              provider: parsed.provider,
              idempotencyKey: parsed.idempotencyKey,
              returnUrl: parsed.returnUrl,
              ipAddress: req.ip || 'unknown',
            });

            if (options.complianceService) {
              await options.complianceService.updateUserPrivacyConsents({
                userId: req.auth!.userId,
                consents: [{ consentType: 'SUBSCRIPTION_BILLING_TERMS', granted: true }],
                ipAddress: req.ip || 'unknown',
                userAgent:
                  typeof req.headers['user-agent'] === 'string'
                    ? req.headers['user-agent']
                    : null,
              });
            }

            res.status(201).json(createSuccessResponse({ checkoutSession: session }));
          } catch (error) {
            next(error);
          }
        },
      );

      router.post(
        '/subscription/verify',
        checkoutLimiter,
        authGuard,
        async (req: AuthenticatedRequest, res, next) => {
          try {
            const parsed = checkoutVerifySchema.parse(req.body);
            const outcome = await options.paymentService!.verifyAndConfirmPayment({
              userId: req.auth!.userId,
              paymentRecordId: parsed.paymentRecordId,
              gatewayOrderId: parsed.gatewayOrderId,
              gatewayPaymentId: parsed.gatewayPaymentId,
              gatewaySignature: parsed.gatewaySignature,
              ipAddress: req.ip || 'unknown',
            });
            if (options.distributedCache) {
              await options.distributedCache.invalidate('plans', 'catalog_v1');
            }
            res.status(200).json(createSuccessResponse(outcome));
          } catch (error) {
            next(error);
          }
        },
      );

      router.post(
        '/subscription/cancel',
        checkoutLimiter,
        authGuard,
        async (req: AuthenticatedRequest, res, next) => {
          try {
            const parsed = cancelSubscriptionSchema.parse(req.body ?? {});
            const subscription = await options.paymentService!.cancelUserSubscription({
              userId: req.auth!.userId,
              reason: parsed.reason,
              ipAddress: req.ip || 'unknown',
            });
            res.status(200).json(createSuccessResponse({ subscription }));
          } catch (error) {
            next(error);
          }
        },
      );

      router.get(
        '/subscription/payments',
        authGuard,
        async (req: AuthenticatedRequest, res, next) => {
          try {
            const payments = await options.paymentService!.listUserPayments(req.auth!.userId);
            res.status(200).json(createSuccessResponse({ payments }));
          } catch (error) {
            next(error);
          }
        },
      );

      router.get(
        '/subscription/invoices',
        authGuard,
        async (req: AuthenticatedRequest, res, next) => {
          try {
            const invoices = await options.paymentService!.listUserInvoices(req.auth!.userId);
            res.status(200).json(createSuccessResponse({ invoices }));
          } catch (error) {
            next(error);
          }
        },
      );
    }
  }

  return router;
}
