/**
 * @fileoverview Strictly ADMIN-only RBAC routes for assigning user roles and subscription entitlements.
 * Every mutation is audit logged.
 */

import { Router } from 'express';
import { toSafeUserProfile, type AuthService } from '../auth/auth.service';
import type { PersistenceRepository } from '../db/repository.types';
import { createAuthGuard, type AuthenticatedRequest } from '../middleware/authGuard';
import { HttpApiError } from '../middleware/errorHandler';
import { createSuccessResponse } from '../schemas/common.schema';
import { parseAdminRoleBody, parseAdminSubscriptionBody } from '../schemas/phase4.schema';

export function createAdminRouter(
  authService: AuthService,
  repository: PersistenceRepository,
): Router {
  const router = Router();
  const adminGuard = createAuthGuard(authService, ['ADMIN']);

  router.patch('/admin/users/:userId/role', adminGuard, async (req: AuthenticatedRequest, res, next) => {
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
  });

  router.patch(
    '/admin/users/:userId/subscription',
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

  return router;
}
