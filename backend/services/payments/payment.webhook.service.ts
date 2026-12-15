/**
 * @fileoverview Verified subscription payment webhook processor.
 * Verifies raw-body HMAC signatures BEFORE JSON mutation, persists events idempotently
 * by (gatewayProvider, eventId) to prevent replay/double-activation, and reconciles
 * payment/subscription state transactionally.
 */

import type { PersistenceRepository } from '../../db/repository.types';
import { HttpApiError } from '../../middleware/errorHandler';
import type { PaymentWebhookEventEntity } from '../../models/entities';
import { PaymentGatewayError } from './payment.interface';
import { PaymentGatewayRegistry } from './payment.registry';
import type { PaymentService } from './payment.service';
import type { PaymentProviderId } from './payment.types';

export interface WebhookProcessResult {
  received: boolean;
  duplicate: boolean;
  eventRecordId: string;
  providerId: PaymentProviderId;
  eventId: string;
  eventType: string;
  status: 'PROCESSED' | 'DUPLICATE_IGNORED' | 'FAILED';
  actionTaken: string;
}

export class PaymentWebhookService {
  constructor(
    private readonly repository: PersistenceRepository,
    private readonly registry: PaymentGatewayRegistry,
    private readonly paymentService: PaymentService,
  ) {}

  async processWebhook(params: {
    providerId: PaymentProviderId;
    rawBody: Buffer | undefined;
    headers: Record<string, string | string[] | undefined>;
  }): Promise<WebhookProcessResult> {
    if (!this.repository.isConfigured) {
      throw new HttpApiError(
        503,
        'DATABASE_NOT_CONFIGURED',
        'PostgreSQL persistence is required for idempotent webhook processing.',
      );
    }

    const adapter = this.registry.getAdapter(params.providerId);
    if (!adapter || !adapter.isConfigured) {
      throw new HttpApiError(
        503,
        'PAYMENT_GATEWAY_NOT_CONFIGURED',
        `Webhook verification is not configured for provider "${params.providerId}".`,
      );
    }

    if (!params.rawBody || params.rawBody.length === 0) {
      throw new HttpApiError(
        400,
        'MISSING_RAW_WEBHOOK_BODY',
        'Unparsed raw request body is required for cryptographic webhook verification.',
      );
    }

    let verifiedEvent;
    try {
      verifiedEvent = await adapter.verifyAndParseWebhook(params.rawBody, params.headers);
    } catch (err) {
      if (err instanceof PaymentGatewayError) {
        throw new HttpApiError(err.statusCode, err.code, err.message);
      }
      throw new HttpApiError(401, 'INVALID_WEBHOOK_SIGNATURE', 'Webhook verification failed.');
    }

    const inserted = await this.repository.recordPaymentWebhookEventIfNew({
      providerId: verifiedEvent.providerId,
      eventId: verifiedEvent.eventId,
      eventType: verifiedEvent.eventType,
      gatewayOrderId: verifiedEvent.gatewayOrderId,
      gatewayPaymentId: verifiedEvent.gatewayPaymentId,
      signatureValid: true,
      processingStatus: 'PROCESSED',
      payloadSanitized: verifiedEvent.rawPayloadSummary,
    });

    if (!inserted.created) {
      return {
        received: true,
        duplicate: true,
        eventRecordId: inserted.event.id,
        providerId: verifiedEvent.providerId,
        eventId: verifiedEvent.eventId,
        eventType: verifiedEvent.eventType,
        status: 'DUPLICATE_IGNORED',
        actionTaken: 'IDEMPOTENT_DUPLICATE_SKIPPED',
      };
    }

    try {
      const reconciliation = await this.repository.withTransaction(async (tx) => {
        return this.paymentService.reconcileWebhookEvent(tx, verifiedEvent);
      });

      await this.repository.updatePaymentWebhookEventStatus(inserted.event.id, {
        processingStatus: 'PROCESSED',
        errorMessage: null,
        processedAt: new Date().toISOString(),
      });

      return {
        received: true,
        duplicate: false,
        eventRecordId: inserted.event.id,
        providerId: verifiedEvent.providerId,
        eventId: verifiedEvent.eventId,
        eventType: verifiedEvent.eventType,
        status: 'PROCESSED',
        actionTaken: reconciliation.actionTaken,
      };
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : 'Unexpected webhook reconciliation error.';
      await this.repository.updatePaymentWebhookEventStatus(inserted.event.id, {
        processingStatus: 'FAILED',
        errorMessage,
        processedAt: new Date().toISOString(),
      });
      throw new HttpApiError(500, 'WEBHOOK_RECONCILIATION_FAILED', errorMessage);
    }
  }

  async listWebhookEventsForAdmin(limit = 50): Promise<PaymentWebhookEventEntity[]> {
    if (!this.repository.isConfigured) {
      throw new HttpApiError(503, 'DATABASE_NOT_CONFIGURED', 'Database not configured.');
    }
    return this.repository.listPaymentWebhookEvents({ limit });
  }
}
