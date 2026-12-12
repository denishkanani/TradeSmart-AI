/**
 * @fileoverview Provider-independent WhatsApp Business API contracts and error taxonomy.
 */

export type WhatsAppErrorCategory =
  | 'WHATSAPP_NOT_CONFIGURED'
  | 'INVALID_RECIPIENT'
  | 'TEMPLATE_NOT_APPROVED'
  | 'RATE_LIMITED'
  | 'NETWORK_TIMEOUT'
  | 'UPSTREAM_UNAVAILABLE'
  | 'INVALID_SIGNATURE'
  | 'INVALID_PAYLOAD';

export class WhatsAppProviderError extends Error {
  constructor(
    public readonly category: WhatsAppErrorCategory,
    message: string,
    public readonly retryable: boolean = false,
    public readonly statusCode: number = 502,
  ) {
    super(message);
    this.name = 'WhatsAppProviderError';
  }
}

export interface WhatsAppTemplateSendRequest {
  recipientE164: string;
  templateName: string;
  languageCode: string;
  bodyParameters: string[];
  idempotencyKey: string;
}

export interface WhatsAppSendResult {
  providerId: string;
  providerMessageId: string;
  acceptedAt: string;
}

export interface NormalizedWhatsAppWebhookEvent {
  eventId: string;
  providerMessageId: string | null;
  eventType: 'SENT' | 'DELIVERED' | 'READ' | 'FAILED' | 'INBOUND_OPTOUT' | 'UNKNOWN';
  eventTimestampIso: string;
  fromPhoneE164: string | null;
  inboundText: string | null;
  errorCode: string | null;
  errorMessage: string | null;
}

export interface WhatsAppProvider {
  readonly providerId: string;
  readonly displayName: string;
  readonly isConfigured: boolean;

  healthCheck(): Promise<{
    configured: boolean;
    operational: boolean;
    providerId: string;
    message: string;
  }>;

  sendTemplateMessage(request: WhatsAppTemplateSendRequest): Promise<WhatsAppSendResult>;

  verifyWebhookSignature(
    rawBody: Buffer | string,
    signatureHeader: string | undefined,
  ): { valid: boolean; reason?: string };

  parseWebhookEvents(payload: unknown): NormalizedWhatsAppWebhookEvent[];
}
