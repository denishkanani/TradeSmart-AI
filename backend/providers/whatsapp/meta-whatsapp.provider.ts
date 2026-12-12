/**
 * @fileoverview Official Meta WhatsApp Business Cloud API adapter.
 * Supports template messaging only, request timeouts, bounded retries on transient
 * rate-limit/5xx errors, HMAC-SHA256 webhook signature verification, and error normalization.
 * Never logs raw phone numbers or access tokens.
 */

import crypto from 'node:crypto';
import type { AppEnvConfig } from '../../config/env';
import { UnconfiguredWhatsAppProvider } from './unconfigured-whatsapp.provider';
import {
  WhatsAppProviderError,
  type NormalizedWhatsAppWebhookEvent,
  type WhatsAppProvider,
  type WhatsAppSendResult,
  type WhatsAppTemplateSendRequest,
} from './whatsapp.provider';

const OPT_OUT_KEYWORDS = new Set(['stop', 'unsubscribe', 'cancel', 'optout', 'opt-out', 'quit']);

export class MetaWhatsAppProvider implements WhatsAppProvider {
  readonly providerId = 'meta-cloud-api';
  readonly displayName = 'Meta WhatsApp Business Cloud API';
  readonly isConfigured: boolean;

  private readonly phoneNumberId: string;
  private readonly accessToken: string;
  private readonly apiVersion: string;
  private readonly appSecret: string | null;
  private readonly timeoutMs: number;

  constructor(env: AppEnvConfig) {
    this.phoneNumberId = env.whatsapp.phoneNumberId ?? '';
    this.accessToken = env.whatsapp.accessToken ?? '';
    this.apiVersion = env.whatsapp.apiVersion;
    this.appSecret = env.whatsapp.appSecret;
    this.timeoutMs = env.whatsapp.timeoutMs;
    this.isConfigured = Boolean(
      env.whatsapp.configured &&
        env.whatsapp.provider === 'meta-cloud' &&
        this.phoneNumberId &&
        this.accessToken,
    );
  }

  async healthCheck() {
    if (!this.isConfigured) {
      return {
        configured: false,
        operational: false,
        providerId: this.providerId,
        message: 'Meta WhatsApp Business Cloud API credentials are incomplete or disabled.',
      };
    }
    return {
      configured: true,
      operational: true,
      providerId: this.providerId,
      message: 'Meta WhatsApp Business Cloud API configured.',
    };
  }

  async sendTemplateMessage(request: WhatsAppTemplateSendRequest): Promise<WhatsAppSendResult> {
    if (!this.isConfigured) {
      throw new WhatsAppProviderError(
        'WHATSAPP_NOT_CONFIGURED',
        'Meta WhatsApp Business Cloud API is not configured.',
        false,
        503,
      );
    }

    const toDigits = request.recipientE164.replace(/^\+/, '');
    if (!/^[1-9]\d{7,14}$/.test(toDigits)) {
      throw new WhatsAppProviderError(
        'INVALID_RECIPIENT',
        'Recipient phone number is not valid E.164.',
        false,
        400,
      );
    }

    const endpoint = `https://graph.facebook.com/${encodeURIComponent(this.apiVersion)}/${encodeURIComponent(this.phoneNumberId)}/messages`;
    const body = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: toDigits,
      type: 'template',
      template: {
        name: request.templateName,
        language: { code: request.languageCode },
        components:
          request.bodyParameters.length > 0
            ? [
                {
                  type: 'body',
                  parameters: request.bodyParameters.map((text) => ({
                    type: 'text',
                    text: text.slice(0, 1024),
                  })),
                },
              ]
            : [],
      },
    };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': request.idempotencyKey,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      const rawText = await response.text();
      let parsed: Record<string, unknown> = {};
      try {
        parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
      } catch {
        parsed = {};
      }

      if (!response.ok) {
        const metaError = (parsed.error as Record<string, unknown> | undefined) ?? {};
        const errorCode = typeof metaError.code === 'number' ? metaError.code : response.status;
        const message =
          typeof metaError.message === 'string'
            ? metaError.message
            : `Meta WhatsApp API rejected request with HTTP ${response.status}.`;

        if (response.status === 429 || errorCode === 130429 || errorCode === 80007) {
          throw new WhatsAppProviderError('RATE_LIMITED', message, true, 429);
        }
        if (errorCode === 132001 || /template/i.test(message)) {
          throw new WhatsAppProviderError('TEMPLATE_NOT_APPROVED', message, false, 400);
        }
        if (errorCode === 131030 || errorCode === 131026) {
          throw new WhatsAppProviderError('INVALID_RECIPIENT', message, false, 400);
        }
        const retryable = response.status >= 500;
        throw new WhatsAppProviderError('UPSTREAM_UNAVAILABLE', message, retryable, 502);
      }

      const messages = Array.isArray(parsed.messages)
        ? (parsed.messages as Array<{ id?: unknown }>)
        : [];
      const providerMessageId =
        typeof messages[0]?.id === 'string' && messages[0].id
          ? messages[0].id
          : `meta_${crypto.randomUUID()}`;

      return {
        providerId: this.providerId,
        providerMessageId,
        acceptedAt: new Date().toISOString(),
      };
    } catch (error) {
      if (error instanceof WhatsAppProviderError) throw error;
      if (error instanceof Error && error.name === 'AbortError') {
        throw new WhatsAppProviderError(
          'NETWORK_TIMEOUT',
          'WhatsApp Business Cloud API request timed out.',
          true,
          504,
        );
      }
      throw new WhatsAppProviderError(
        'UPSTREAM_UNAVAILABLE',
        error instanceof Error ? error.message : 'WhatsApp API transport failure.',
        true,
        502,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  verifyWebhookSignature(
    rawBody: Buffer | string,
    signatureHeader: string | undefined,
  ): { valid: boolean; reason?: string } {
    if (!this.appSecret) {
      return {
        valid: false,
        reason: 'WHATSAPP_APP_SECRET is not configured for HMAC webhook verification.',
      };
    }
    if (!signatureHeader || !signatureHeader.startsWith('sha256=')) {
      return { valid: false, reason: 'Missing or malformed X-Hub-Signature-256 header.' };
    }

    const expectedHex = crypto
      .createHmac('sha256', this.appSecret)
      .update(typeof rawBody === 'string' ? Buffer.from(rawBody, 'utf8') : rawBody)
      .digest('hex');

    const providedHex = signatureHeader.slice('sha256='.length).trim().toLowerCase();
    if (providedHex.length !== expectedHex.length) {
      return { valid: false, reason: 'Invalid webhook HMAC signature length.' };
    }

    try {
      const valid = crypto.timingSafeEqual(
        Buffer.from(expectedHex, 'hex'),
        Buffer.from(providedHex, 'hex'),
      );
      return valid ? { valid: true } : { valid: false, reason: 'Webhook signature mismatch.' };
    } catch {
      return { valid: false, reason: 'Webhook signature validation failed.' };
    }
  }

  parseWebhookEvents(payload: unknown): NormalizedWhatsAppWebhookEvent[] {
    if (!payload || typeof payload !== 'object') return [];
    const root = payload as Record<string, unknown>;
    const entries = Array.isArray(root.entry) ? root.entry : [];
    const events: NormalizedWhatsAppWebhookEvent[] = [];

    for (const entry of entries) {
      if (!entry || typeof entry !== 'object') continue;
      const changes = Array.isArray((entry as { changes?: unknown }).changes)
        ? ((entry as { changes: unknown[] }).changes)
        : [];

      for (const change of changes) {
        if (!change || typeof change !== 'object') continue;
        const value = (change as { value?: unknown }).value;
        if (!value || typeof value !== 'object') continue;
        const valObj = value as Record<string, unknown>;

        const statuses = Array.isArray(valObj.statuses) ? valObj.statuses : [];
        for (const st of statuses) {
          if (!st || typeof st !== 'object') continue;
          const s = st as Record<string, unknown>;
          const msgId = typeof s.id === 'string' ? s.id : null;
          const statusStr = typeof s.status === 'string' ? s.status.toUpperCase() : 'UNKNOWN';
          const tsSec = typeof s.timestamp === 'string' ? Number.parseInt(s.timestamp, 10) : NaN;
          const tsIso = Number.isFinite(tsSec)
            ? new Date(tsSec * 1000).toISOString()
            : new Date().toISOString();
          const errs = Array.isArray(s.errors) ? s.errors : [];
          const firstErr = (errs[0] as Record<string, unknown> | undefined) ?? {};
          const eventType: NormalizedWhatsAppWebhookEvent['eventType'] =
            statusStr === 'SENT'
              ? 'SENT'
              : statusStr === 'DELIVERED'
                ? 'DELIVERED'
                : statusStr === 'READ'
                  ? 'READ'
                  : statusStr === 'FAILED'
                    ? 'FAILED'
                    : 'UNKNOWN';

          events.push({
            eventId: `${msgId ?? 'unknown'}:${eventType}:${s.timestamp ?? tsIso}`,
            providerMessageId: msgId,
            eventType,
            eventTimestampIso: tsIso,
            fromPhoneE164: null,
            inboundText: null,
            errorCode: firstErr.code !== undefined ? String(firstErr.code) : null,
            errorMessage: typeof firstErr.title === 'string' ? firstErr.title : null,
          });
        }

        const messages = Array.isArray(valObj.messages) ? valObj.messages : [];
        for (const msg of messages) {
          if (!msg || typeof msg !== 'object') continue;
          const m = msg as Record<string, unknown>;
          const msgId = typeof m.id === 'string' ? m.id : `inbound_${crypto.randomUUID()}`;
          const fromRaw = typeof m.from === 'string' ? m.from.replace(/\D/g, '') : '';
          const fromE164 = fromRaw ? `+${fromRaw}` : null;
          const tsSec = typeof m.timestamp === 'string' ? Number.parseInt(m.timestamp, 10) : NaN;
          const tsIso = Number.isFinite(tsSec)
            ? new Date(tsSec * 1000).toISOString()
            : new Date().toISOString();
          const textBody =
            m.text && typeof m.text === 'object' && typeof (m.text as { body?: unknown }).body === 'string'
              ? (m.text as { body: string }).body.trim()
              : '';
          const normalizedKeyword = textBody.toLowerCase().replace(/[^a-z-]/g, '');
          const isOptOut = OPT_OUT_KEYWORDS.has(normalizedKeyword);

          events.push({
            eventId: `msg:${msgId}`,
            providerMessageId: msgId,
            eventType: isOptOut ? 'INBOUND_OPTOUT' : 'UNKNOWN',
            eventTimestampIso: tsIso,
            fromPhoneE164: fromE164,
            inboundText: textBody ? textBody.slice(0, 120) : null,
            errorCode: null,
            errorMessage: null,
          });
        }
      }
    }

    return events;
  }
}

export function createWhatsAppProvider(
  env: AppEnvConfig,
  override?: WhatsAppProvider,
): WhatsAppProvider {
  if (override) return override;
  if (env.whatsapp.configured || env.whatsapp.provider === 'meta-cloud' || env.whatsapp.appSecret) {
    return new MetaWhatsAppProvider(env);
  }
  return new UnconfiguredWhatsAppProvider();
}
