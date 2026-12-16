/**
 * @fileoverview Notification Delivery, Retry, Rate Limiting, Expiration,
 * Pre-Send Opt-Out Check, and Signed Webhook Reconciliation Service (Phase 11).
 */

import crypto from 'node:crypto';
import type { AppEnvConfig } from '../../config/env';
import type { PersistenceRepository } from '../../db/repository.types';
import { HttpApiError } from '../../middleware/errorHandler';
import type {
  DeliveryStatus,
  NotificationCategory,
  NotificationDeliveryEntity,
  SubscriptionTier,
} from '../../models/entities';
import {
  WhatsAppProviderError,
  type WhatsAppProvider,
} from '../../providers/whatsapp/whatsapp.provider';
import { AuditLogger } from '../audit/audit.logger';
import { EntitlementService } from '../subscription/entitlement.service';
import type { WhatsAppConsentService } from './consent.service';
import type {
  NotificationDeliveryView,
  NotificationMessage,
} from './notification.types';
import type { WhatsAppTemplateService } from './template.service';

export interface SendWhatsAppNotificationInput {
  userId: string;
  tier: SubscriptionTier;
  category: NotificationCategory;
  title: string;
  message: string;
  templateId: string;
  language?: string;
  templateVariables: string[];
  idempotencyKey: string;
  payloadMetadata?: Record<string, unknown>;
  now?: Date;
}

export interface WhatsAppDispatchOutcome {
  delivery: NotificationDeliveryView;
  deduplicated: boolean;
  blockedReason: string | null;
}

export class NotificationDeliveryService {
  private readonly entitlements: EntitlementService;
  private readonly audit: AuditLogger;
  private readonly userMinuteWindow = new Map<string, number[]>();

  constructor(
    private readonly env: AppEnvConfig,
    private readonly repository: PersistenceRepository,
    private readonly whatsAppProvider: WhatsAppProvider,
    private readonly consentService: WhatsAppConsentService,
    private readonly templateService: WhatsAppTemplateService,
  ) {
    this.entitlements = new EntitlementService(env);
    this.audit = new AuditLogger(repository);
  }

  toDeliveryView(entity: NotificationDeliveryEntity): NotificationDeliveryView {
    return {
      id: entity.id,
      channel: entity.channel,
      category: entity.category,
      title: entity.title,
      message: entity.message,
      templateId: entity.templateId,
      destinationMasked: entity.destinationRef,
      deliveryStatus: entity.deliveryStatus,
      attemptCount: entity.attemptCount,
      maxAttempts: entity.maxAttempts,
      nextRetryAt: entity.nextRetryAt,
      expiresAt: entity.expiresAt,
      readAt: entity.readAt,
      sentAt: entity.sentAt,
      deliveredAt: entity.deliveredAt,
      failedAt: entity.failedAt,
      lastErrorCategory: entity.lastErrorCategory,
      lastErrorMessage: entity.lastErrorMessage,
      createdAt: entity.createdAt,
    };
  }

  private checkPerUserRateLimit(userId: string, nowMs: number): void {
    const limit = this.env.whatsapp.rateLimitPerMinute;
    const cutoff = nowMs - 60_000;
    const prev = (this.userMinuteWindow.get(userId) ?? []).filter((ts) => ts > cutoff);
    if (prev.length >= limit) {
      this.userMinuteWindow.set(userId, prev);
      throw new HttpApiError(
        429,
        'WHATSAPP_RATE_LIMITED',
        `Per-user WhatsApp rate limit exceeded (max ${limit} message(s) per minute).`,
      );
    }
    prev.push(nowMs);
    this.userMinuteWindow.set(userId, prev);
  }

  async dispatchInAppNotification(input: {
    userId: string;
    category: NotificationCategory;
    title: string;
    message: string;
    idempotencyKey?: string;
    severity?: NotificationMessage['severity'];
    payloadMetadata?: Record<string, unknown>;
  }): Promise<{ created: boolean; delivery: NotificationDeliveryView }> {
    const key =
      input.idempotencyKey ??
      `inapp:${input.userId}:${input.category}:${crypto.randomUUID()}`;
    const res = await this.repository.createNotificationDeliveryIdempotent({
      userId: input.userId,
      channel: 'IN_APP',
      category: input.category,
      title: input.title.slice(0, 190),
      message: input.message,
      templateId: null,
      destinationRef: 'in-app-inbox',
      idempotencyKey: key,
      payloadMetadata: {
        severity: input.severity ?? 'INFO',
        ...(input.payloadMetadata ?? {}),
      },
      deliveryStatus: 'DELIVERED',
      maxAttempts: 1,
      expiresAt: null,
    });

    if (res.created) {
      const updated = await this.repository.updateNotificationDelivery(res.delivery.id, {
        deliveryStatus: 'DELIVERED',
        attemptCount: 1,
        deliveredAt: new Date().toISOString(),
      });
      if (updated) {
        return { created: true, delivery: this.toDeliveryView(updated) };
      }
    }

    return { created: res.created, delivery: this.toDeliveryView(res.delivery) };
  }

  async dispatchWhatsAppTemplate(
    input: SendWhatsAppNotificationInput,
  ): Promise<WhatsAppDispatchOutcome> {
    const now = input.now ?? new Date();

    if (!this.entitlements.hasFeatureAccess(input.tier, 'whatsappNotifications')) {
      throw new HttpApiError(
        403,
        'SUBSCRIPTION_TIER_RESTRICTED',
        'WhatsApp notifications require a PAID subscription tier.',
      );
    }

    const prefs = await this.repository.getNotificationPreferences(input.userId);
    if (!prefs || !prefs.whatsappEnabled) {
      throw new HttpApiError(
        403,
        'WHATSAPP_CHANNEL_DISABLED',
        'WhatsApp notification delivery is disabled in user notification preferences.',
      );
    }

    const template = await this.templateService.validateTemplateForSend({
      templateId: input.templateId,
      language: input.language ?? 'en',
      variables: input.templateVariables,
    });

    const initialConsentCheck = await this.consentService.assertCanSendWhatsApp(
      input.userId,
      input.category,
    );
    if (initialConsentCheck.allowed === false) {
      throw new HttpApiError(403, initialConsentCheck.code, initialConsentCheck.reason);
    }

    this.checkPerUserRateLimit(input.userId, now.getTime());

    const expiresAt = new Date(
      now.getTime() + this.env.whatsapp.messageExpirySeconds * 1000,
    ).toISOString();

    const createdRes = await this.repository.createNotificationDeliveryIdempotent({
      userId: input.userId,
      channel: 'WHATSAPP',
      category: input.category,
      title: input.title.slice(0, 190),
      message: input.message,
      templateId: template.templateId,
      destinationRef: initialConsentCheck.phoneMasked,
      idempotencyKey: input.idempotencyKey,
      payloadMetadata: {
        templateName: template.templateName,
        languageCode: template.language,
        bodyParameters: input.templateVariables,
        ...(input.payloadMetadata ?? {}),
      },
      deliveryStatus: 'PENDING',
      maxAttempts: this.env.whatsapp.maxRetries,
      expiresAt,
    });

    if (!createdRes.created) {
      return {
        delivery: this.toDeliveryView(createdRes.delivery),
        deduplicated: true,
        blockedReason: null,
      };
    }

    const attempted = await this.attemptProviderSend(createdRes.delivery, now);
    return {
      delivery: this.toDeliveryView(attempted.delivery),
      deduplicated: false,
      blockedReason: attempted.blockedReason,
    };
  }

  private async attemptProviderSend(
    delivery: NotificationDeliveryEntity,
    now: Date,
  ): Promise<{ delivery: NotificationDeliveryEntity; blockedReason: string | null }> {
    // Expiry guard
    if (delivery.expiresAt && Date.parse(delivery.expiresAt) < now.getTime()) {
      const cancelled =
        (await this.repository.updateNotificationDelivery(delivery.id, {
          deliveryStatus: 'CANCELLED',
          lastErrorCategory: 'EXPIRED',
          lastErrorMessage: 'Notification expired before dispatch.',
        })) ?? delivery;
      return { delivery: cancelled, blockedReason: 'Notification expired before dispatch.' };
    }

    // Immediate pre-send opt-out & preference re-check
    const preSendConsent = await this.consentService.assertCanSendWhatsApp(
      delivery.userId,
      delivery.category,
    );
    const prefs = await this.repository.getNotificationPreferences(delivery.userId);
    if (!preSendConsent.allowed || !prefs?.whatsappEnabled) {
      const reason = preSendConsent.allowed === false
        ? preSendConsent.reason
        : 'WhatsApp notifications disabled prior to send.';
      const cancelled =
        (await this.repository.updateNotificationDelivery(delivery.id, {
          deliveryStatus: 'CANCELLED',
          lastErrorCategory: 'OPTED_OUT_PRE_SEND',
          lastErrorMessage: reason,
        })) ?? delivery;
      return { delivery: cancelled, blockedReason: reason };
    }

    const nextAttempt = delivery.attemptCount + 1;
    const meta = delivery.payloadMetadata as {
      templateName?: string;
      languageCode?: string;
      bodyParameters?: string[];
    };

    try {
      const sendRes = await this.whatsAppProvider.sendTemplateMessage({
        recipientE164: preSendConsent.recipientE164,
        templateName: meta.templateName ?? delivery.templateId ?? 'daily_market_brief',
        languageCode: meta.languageCode ?? 'en',
        bodyParameters: Array.isArray(meta.bodyParameters) ? meta.bodyParameters : [],
        idempotencyKey: delivery.idempotencyKey,
      });

      const updated =
        (await this.repository.updateNotificationDelivery(delivery.id, {
          deliveryStatus: 'SENT',
          providerMessageId: sendRes.providerMessageId,
          attemptCount: nextAttempt,
          nextRetryAt: null,
          sentAt: sendRes.acceptedAt,
          lastErrorCategory: null,
          lastErrorMessage: null,
        })) ?? delivery;

      await this.audit.log({
        actorUserId: delivery.userId,
        action: 'WHATSAPP_MESSAGE_SENT',
        resourceType: 'notification_delivery',
        resourceId: delivery.id,
        ipAddress: '127.0.0.1',
        outcome: 'SUCCESS',
        metadata: {
          channel: 'WHATSAPP',
          category: delivery.category,
          templateId: delivery.templateId,
          destinationMasked: preSendConsent.phoneMasked,
          providerId: sendRes.providerId,
        },
      });

      return { delivery: updated, blockedReason: null };
    } catch (error) {
      const providerErr =
        error instanceof WhatsAppProviderError
          ? error
          : new WhatsAppProviderError(
              'UPSTREAM_UNAVAILABLE',
              error instanceof Error ? error.message : 'WhatsApp delivery error.',
              true,
              502,
            );

      const canRetry =
        providerErr.retryable &&
        providerErr.category !== 'WHATSAPP_NOT_CONFIGURED' &&
        nextAttempt < delivery.maxAttempts;

      const backoffSeconds = Math.min(300, 10 * 2 ** Math.max(0, nextAttempt - 1));
      const nextRetryAt = canRetry
        ? new Date(now.getTime() + backoffSeconds * 1000).toISOString()
        : null;
      const terminalStatus: DeliveryStatus =
        providerErr.category === 'WHATSAPP_NOT_CONFIGURED'
          ? 'FAILED'
          : canRetry
            ? 'FAILED'
            : 'DEAD_LETTER';

      const updated =
        (await this.repository.updateNotificationDelivery(delivery.id, {
          deliveryStatus: terminalStatus,
          attemptCount: nextAttempt,
          nextRetryAt,
          failedAt: terminalStatus === 'DEAD_LETTER' || !canRetry ? now.toISOString() : null,
          lastErrorCategory: providerErr.category,
          lastErrorMessage: providerErr.message.slice(0, 450),
        })) ?? delivery;

      await this.audit.log({
        actorUserId: delivery.userId,
        action: 'WHATSAPP_MESSAGE_FAILED',
        resourceType: 'notification_delivery',
        resourceId: delivery.id,
        ipAddress: '127.0.0.1',
        outcome: 'ERROR',
        metadata: {
          category: delivery.category,
          errorCategory: providerErr.category,
          terminalStatus,
          attemptCount: nextAttempt,
        },
      });

      return { delivery: updated, blockedReason: providerErr.message };
    }
  }

  async processPendingRetries(now: Date = new Date()): Promise<{
    processed: number;
    sent: number;
    retried: number;
    deadLettered: number;
    cancelled: number;
  }> {
    if (!this.repository.isConfigured) {
      return { processed: 0, sent: 0, retried: 0, deadLettered: 0, cancelled: 0 };
    }

    const due = await this.repository.listPendingRetryDeliveries(now.toISOString(), 25);
    let sent = 0;
    let retried = 0;
    let deadLettered = 0;
    let cancelled = 0;

    for (const item of due) {
      // Re-validate template approval status before retry
      if (item.templateId) {
        const tmpl = await this.repository.getWhatsAppTemplate(item.templateId, 'en');
        if (!tmpl || tmpl.approvalStatus !== 'APPROVED') {
          await this.repository.updateNotificationDelivery(item.id, {
            deliveryStatus: 'DEAD_LETTER',
            nextRetryAt: null,
            failedAt: now.toISOString(),
            lastErrorCategory: 'TEMPLATE_NOT_APPROVED',
            lastErrorMessage: 'Template is no longer APPROVED; retry cancelled.',
          });
          deadLettered += 1;
          continue;
        }
      }

      const res = await this.attemptProviderSend(item, now);
      if (res.delivery.deliveryStatus === 'SENT') sent += 1;
      else if (res.delivery.deliveryStatus === 'CANCELLED') cancelled += 1;
      else if (res.delivery.deliveryStatus === 'DEAD_LETTER') deadLettered += 1;
      else retried += 1;
    }

    return {
      processed: due.length,
      sent,
      retried,
      deadLettered,
      cancelled,
    };
  }

  async handleWebhookPayload(input: {
    rawBody: Buffer | string;
    signatureHeader: string | undefined;
    parsedBody: unknown;
    now?: Date;
  }): Promise<{
    processed: number;
    duplicateIgnored: number;
    optOutsProcessed: number;
    rejected: number;
  }> {
    const now = input.now ?? new Date();
    const sigCheck = this.whatsAppProvider.verifyWebhookSignature(
      input.rawBody,
      input.signatureHeader,
    );

    if (!sigCheck.valid) {
      if (this.repository.isConfigured) {
        await this.repository.recordWebhookEventIfNew({
          providerId: this.whatsAppProvider.providerId,
          eventId: `invalid-sig:${crypto.randomUUID()}`,
          providerMessageId: null,
          eventType: 'SIGNATURE_FAILED',
          signatureValid: false,
          eventTimestamp: now.toISOString(),
          processingStatus: 'REJECTED',
          payloadSanitized: { reason: sigCheck.reason ?? 'Invalid signature' },
        });
      }
      throw new HttpApiError(
        401,
        'INVALID_WEBHOOK_SIGNATURE',
        sigCheck.reason ?? 'Webhook HMAC signature verification failed.',
      );
    }

    const events = this.whatsAppProvider.parseWebhookEvents(input.parsedBody);
    let processed = 0;
    let duplicateIgnored = 0;
    let optOutsProcessed = 0;
    let rejected = 0;

    for (const evt of events) {
      const evtTimeMs = Date.parse(evt.eventTimestampIso);
      const replayDiffSec = Number.isFinite(evtTimeMs)
        ? Math.abs(now.getTime() - evtTimeMs) / 1000
        : 0;

      if (replayDiffSec > this.env.notifications.webhookReplayWindowSeconds) {
        await this.repository.recordWebhookEventIfNew({
          providerId: this.whatsAppProvider.providerId,
          eventId: evt.eventId,
          providerMessageId: evt.providerMessageId,
          eventType: evt.eventType,
          signatureValid: true,
          eventTimestamp: evt.eventTimestampIso,
          processingStatus: 'REJECTED',
          payloadSanitized: { reason: 'REPLAY_WINDOW_EXCEEDED' },
        });
        rejected += 1;
        continue;
      }

      const sanitizedPayload: Record<string, unknown> = {
        eventType: evt.eventType,
        providerMessageId: evt.providerMessageId,
        errorCode: evt.errorCode,
      };

      const recorded = await this.repository.recordWebhookEventIfNew({
        providerId: this.whatsAppProvider.providerId,
        eventId: evt.eventId,
        providerMessageId: evt.providerMessageId,
        eventType: evt.eventType,
        signatureValid: true,
        eventTimestamp: evt.eventTimestampIso,
        processingStatus: 'PROCESSED',
        payloadSanitized: sanitizedPayload,
      });

      if (!recorded.created) {
        duplicateIgnored += 1;
        continue;
      }

      if (evt.eventType === 'INBOUND_OPTOUT' && evt.fromPhoneE164) {
        const revoked = await this.consentService.revokeConsentByPhoneNumber(
          evt.fromPhoneE164,
          'WHATSAPP_INBOUND_STOP',
          `Inbound STOP opt-out received via ${this.whatsAppProvider.providerId}`,
        );
        optOutsProcessed += revoked;
        processed += 1;
        continue;
      }

      if (evt.providerMessageId) {
        const delivery = await this.repository.getNotificationDeliveryByProviderMessageId(
          evt.providerMessageId,
        );
        if (delivery) {
          if (evt.eventType === 'SENT' && delivery.deliveryStatus === 'PENDING') {
            await this.repository.updateNotificationDelivery(delivery.id, {
              deliveryStatus: 'SENT',
              sentAt: evt.eventTimestampIso,
            });
          } else if (
            evt.eventType === 'DELIVERED' &&
            delivery.deliveryStatus !== 'READ'
          ) {
            await this.repository.updateNotificationDelivery(delivery.id, {
              deliveryStatus: 'DELIVERED',
              deliveredAt: evt.eventTimestampIso,
            });
          } else if (evt.eventType === 'READ') {
            await this.repository.updateNotificationDelivery(delivery.id, {
              deliveryStatus: 'READ',
              readAt: evt.eventTimestampIso,
              deliveredAt: delivery.deliveredAt ?? evt.eventTimestampIso,
            });
          } else if (evt.eventType === 'FAILED') {
            await this.repository.updateNotificationDelivery(delivery.id, {
              deliveryStatus: 'FAILED',
              failedAt: evt.eventTimestampIso,
              lastErrorCategory: evt.errorCode ?? 'PROVIDER_DELIVERY_FAILED',
              lastErrorMessage: evt.errorMessage ?? 'Delivery failed downstream.',
            });
          }
        }
      }

      processed += 1;
    }

    return { processed, duplicateIgnored, optOutsProcessed, rejected };
  }
}
