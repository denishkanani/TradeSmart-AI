/**
 * @fileoverview Read-only subscription tier catalog endpoint (/api/v1/subscription/plans).
 * Exposes configurable Free vs Paid entitlements without hardcoded pricing or fake payment execution.
 */

import { Router } from 'express';
import type { AuthService } from '../auth/auth.service';
import type { AppEnvConfig } from '../config/env';
import type { PersistenceRepository } from '../db/repository.types';
import { createAuthGuard, type AuthenticatedRequest } from '../middleware/authGuard';
import { createSuccessResponse } from '../schemas/common.schema';
import { EntitlementService } from '../services/subscription/entitlement.service';

export function createSubscriptionRouter(
  env: AppEnvConfig,
  authService?: AuthService,
  repository?: PersistenceRepository,
): Router {
  const router = Router();
  const entitlements = new EntitlementService(env);

  router.get('/subscription/plans', (_req, res) => {
    res.status(200).json(
      createSuccessResponse({
        currency: env.subscription.currency,
        paymentGatewayConfigured: env.subscription.paymentGatewayConfigured,
        paymentGatewayProvider: env.subscription.paymentGatewayProvider,
        custodyPolicy:
          'TradeSmart AI accepts subscription fees for software intelligence only. It never accepts investment deposits or holds customer funds.',
        plans: entitlements.getAllPlans(),
      }),
    );
  });

  if (authService && repository) {
    const authGuard = createAuthGuard(authService);

    router.get('/subscription/me', authGuard, async (req: AuthenticatedRequest, res, next) => {
      try {
        const userId = req.auth!.userId;
        const [subscription, watchlistsUsed, portfoliosUsed] = await Promise.all([
          repository.getSubscriptionByUserId(userId),
          repository.countUserWatchlists(userId),
          repository.countUserPortfolios(userId),
        ]);

        const effectiveTier = req.auth!.tier;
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
  }

  return router;
}
