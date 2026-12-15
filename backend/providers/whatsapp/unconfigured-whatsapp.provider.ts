/**
 * @fileoverview Honest unconfigured WhatsApp adapter.
 * Never simulates message delivery or fakes success when credentials are absent.
 */

import {
  WhatsAppProviderError,
  type NormalizedWhatsAppWebhookEvent,
  type WhatsAppProvider,
  type WhatsAppSendResult,
  type WhatsAppTemplateSendRequest,
} from './whatsapp.provider';

export class UnconfiguredWhatsAppProvider implements WhatsAppProvider {
  readonly providerId = 'unconfigured-whatsapp';
  readonly displayName = 'WhatsApp Business API (Not Configured)';
  readonly isConfigured = false;

  async healthCheck() {
    return {
      configured: false,
      operational: false,
      providerId: this.providerId,
      message:
        'WhatsApp Business Cloud API credentials are not configured. Notification preferences and consent workflows remain stored; outbound WhatsApp dispatch is disabled.',
    };
  }

  async sendTemplateMessage(_request: WhatsAppTemplateSendRequest): Promise<WhatsAppSendResult> {
    throw new WhatsAppProviderError(
      'WHATSAPP_NOT_CONFIGURED',
      'WhatsApp Business Cloud API is not configured on the server (WHATSAPP_NOT_CONFIGURED).',
      false,
      503,
    );
  }

  verifyWebhookSignature(
    _rawBody: Buffer | string,
    _signatureHeader: string | undefined,
  ): { valid: boolean; reason?: string } {
    return {
      valid: false,
      reason: 'WhatsApp webhook secret is not configured.',
    };
  }

  parseWebhookEvents(_payload: unknown): NormalizedWhatsAppWebhookEvent[] {
    return [];
  }
}
