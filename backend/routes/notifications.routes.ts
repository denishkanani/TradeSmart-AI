/**
 * @fileoverview Phase 11 Notification Inbox, Preferences, Explicit WhatsApp Consent,
 * Template Registry, Delivery Testing, and Signed Webhook routes.
 */

import crypto from 'node:crypto';
import { Router, type Request } from 'express';
import type { AuthService } from '../auth/auth.service';
import type { AppEnvConfig } from '../config/env';
import { createAuthGuard, type AuthenticatedRequest } from '../middleware/authGuard';
import { HttpApiError } from '../middleware/errorHandler';
import { createRateLimiterMiddleware } from '../middleware/rateLimiter';
import { createSuccessResponse } from '../schemas/common.schema';
import {
  parseNotificationPreferencesPatch,
  parseNotificationsListQuery,
  parseTemplateUpsertBody,
  parseWhatsAppConsentBody,
  parseWhatsAppVerifyBody,
} from '../schemas/notifications.schema';
import type { NotificationService } from '../services/notifications/notification.service';

export interface RequestWithRawBody extends Request {
  rawBody?: Buffer;
}

export function createNotificationsRouter(
  env: AppEnvConfig,
  authService: AuthService,
  notificationService: NotificationService,
): Router {
  const router = Router();
  const authGuard = createAuthGuard(authService);
  const adminGuard = createAuthGuard(authService, ['ADMIN']);

  const waActionLimiter = createRateLimiterMiddleware({
    windowMs: env.rateLimit.windowMs,
    maxRequests: Math.max(10, Math.min(30, Math.floor(env.rateLimit.maxRequests * 0.3))),
  });

  // ---------------------------------------------------------------------------
  // In-App Notification Feed & Delivery History
  // ---------------------------------------------------------------------------

  router.get('/notifications', authGuard, async (req: AuthenticatedRequest, res, next) => {
    try {
      const query = parseNotificationsListQuery(req.query as Record<string, unknown>);
      const result = await notificationService.listUserNotifications({
        userId: req.auth!.userId,
        channel: query.channel,
        category: query.category,
        unreadOnly: query.unreadOnly,
        limit: query.limit,
        offset: query.offset,
      });
      res.status(200).json(createSuccessResponse(result));
    } catch (error) {
      next(error);
    }
  });

  router.patch(
    '/notifications/:notificationId/read',
    authGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const notification = await notificationService.markAsRead(
          req.params.notificationId,
          req.auth!.userId,
        );
        res.status(200).json(createSuccessResponse({ notification }));
      } catch (error) {
        next(error);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Channel & Category Preferences
  // ---------------------------------------------------------------------------

  router.get(
    '/notifications/preferences',
    authGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const preferences = await notificationService.preferencesService.getPreferences(
          req.auth!.userId,
          req.auth!.tier,
        );
        res.status(200).json(createSuccessResponse({ preferences }));
      } catch (error) {
        next(error);
      }
    },
  );

  router.patch(
    '/notifications/preferences',
    authGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const patch = parseNotificationPreferencesPatch(req.body);
        const preferences = await notificationService.preferencesService.updatePreferences(
          req.auth!.userId,
          req.auth!.tier,
          patch,
          req.ip || 'unknown',
        );
        res.status(200).json(createSuccessResponse({ preferences }));
      } catch (error) {
        next(error);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // WhatsApp Status, Phone Verification, Explicit Consent & Templates
  // ---------------------------------------------------------------------------

  router.get(
    '/notifications/whatsapp/status',
    authGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const status = await notificationService.whatsapp.getStatus(req.auth!.userId);
        res.status(200).json(createSuccessResponse({ status }));
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    '/notifications/whatsapp/verify',
    authGuard,
    waActionLimiter,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = parseWhatsAppVerifyBody(req.body);
        if (parsed.action === 'REQUEST_CODE') {
          const result = await notificationService.whatsapp.requestPhoneVerification({
            userId: req.auth!.userId,
            phoneNumber: parsed.phoneNumber,
            source: parsed.source,
            ipAddress: req.ip || 'unknown',
          });
          res.status(200).json(createSuccessResponse(result));
          return;
        }

        const consent = await notificationService.whatsapp.verifyPhoneCode({
          userId: req.auth!.userId,
          verificationCode: parsed.verificationCode,
          source: parsed.source,
          ipAddress: req.ip || 'unknown',
        });
        res.status(200).json(createSuccessResponse({ consent, verified: consent.phoneVerified }));
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    '/notifications/whatsapp/consent',
    authGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const body = parseWhatsAppConsentBody(req.body);
        const consent = await notificationService.whatsapp.grantOrUpdateConsent({
          userId: req.auth!.userId,
          consentAccepted: body.consentAccepted,
          selectedCategories: body.selectedCategories,
          consentSource: body.consentSource,
          consentVersion: body.consentVersion,
          ipAddress: req.ip || 'unknown',
        });
        res.status(200).json(createSuccessResponse({ consent }));
      } catch (error) {
        next(error);
      }
    },
  );

  router.delete(
    '/notifications/whatsapp/consent',
    authGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const deletePhoneRecord =
          String(req.query.deletePhone ?? '').toLowerCase() === 'true';
        const consent = await notificationService.whatsapp.revokeConsent({
          userId: req.auth!.userId,
          source: 'WEB_SETTINGS_DELETE',
          reason: deletePhoneRecord
            ? 'User deleted WhatsApp consent and encrypted phone record.'
            : 'User opted out and revoked WhatsApp messaging consent.',
          ipAddress: req.ip || 'unknown',
          deletePhoneRecord,
        });
        res.status(200).json(createSuccessResponse({ consent, revoked: true }));
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    '/notifications/whatsapp/templates',
    authGuard,
    async (_req: AuthenticatedRequest, res, next) => {
      try {
        const templates = await notificationService.whatsapp.listTemplates();
        res.status(200).json(createSuccessResponse({ templates }));
      } catch (error) {
        next(error);
      }
    },
  );

  router.put(
    '/notifications/whatsapp/templates',
    adminGuard,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const input = parseTemplateUpsertBody(req.body);
        const template = await notificationService.whatsapp.upsertTemplate(input);
        res.status(200).json(createSuccessResponse({ template }));
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    '/notifications/whatsapp/test',
    authGuard,
    waActionLimiter,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const templateId =
          req.body && typeof req.body === 'object' && typeof (req.body as { templateId?: unknown }).templateId === 'string'
            ? (req.body as { templateId: string }).templateId.trim()
            : undefined;
        const outcome = await notificationService.whatsapp.sendTestNotification({
          userId: req.auth!.userId,
          tier: req.auth!.tier,
          templateId,
        });
        res.status(200).json(createSuccessResponse(outcome));
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    '/notifications/retries/process',
    adminGuard,
    async (_req: AuthenticatedRequest, res, next) => {
      try {
        const summary = await notificationService.deliveryService.processPendingRetries();
        res.status(200).json(createSuccessResponse({ summary }));
      } catch (error) {
        next(error);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Official Meta WhatsApp Webhook Verification & Signed Event Processing
  // ---------------------------------------------------------------------------

  router.get('/webhooks/whatsapp', (req, res, next) => {
    try {
      const mode = typeof req.query['hub.mode'] === 'string' ? req.query['hub.mode'] : '';
      const token =
        typeof req.query['hub.verify_token'] === 'string' ? req.query['hub.verify_token'] : '';
      const challenge =
        typeof req.query['hub.challenge'] === 'string' ? req.query['hub.challenge'] : '';

      const expectedToken = env.whatsapp.webhookVerifyToken;
      if (mode !== 'subscribe' || !expectedToken || !token || !challenge) {
        throw new HttpApiError(403, 'WEBHOOK_VERIFICATION_FAILED', 'Webhook challenge verification failed.');
      }

      const tokenBuf = Buffer.from(token, 'utf8');
      const expectedBuf = Buffer.from(expectedToken, 'utf8');
      if (
        tokenBuf.length !== expectedBuf.length ||
        !crypto.timingSafeEqual(tokenBuf, expectedBuf)
      ) {
        throw new HttpApiError(403, 'WEBHOOK_VERIFICATION_FAILED', 'Invalid webhook verify token.');
      }

      if (!/^[A-Za-z0-9_-]{1,128}$/.test(challenge)) {
        throw new HttpApiError(400, 'INVALID_WEBHOOK_CHALLENGE', 'Malformed challenge token.');
      }

      res.status(200).type('text/plain').send(challenge);
    } catch (error) {
      next(error);
    }
  });

  router.post('/webhooks/whatsapp', async (req: RequestWithRawBody, res, next) => {
    try {
      const signature = req.headers['x-hub-signature-256'];
      const sigHeader = Array.isArray(signature) ? signature[0] : signature;
      const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}), 'utf8');

      const result = await notificationService.deliveryService.handleWebhookPayload({
        rawBody,
        signatureHeader: sigHeader,
        parsedBody: req.body,
      });

      res.status(200).json(createSuccessResponse({ webhook: result }));
    } catch (error) {
      next(error);
    }
  });

  return router;
}
