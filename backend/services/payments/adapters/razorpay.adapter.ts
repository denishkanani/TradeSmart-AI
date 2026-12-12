/**
 * @fileoverview Razorpay Subscription & Order Payment Adapter.
 * Implements official Razorpay Orders API, Standard Checkout HMAC-SHA256 signature verification,
 * raw-body X-Razorpay-Signature webhook verification, and Refunds API.
 * Strictly supports INR SaaS software subscription fees only.
 */

import crypto from 'node:crypto';
import type { AppEnvConfig } from '../../../config/env';
import { PaymentGatewayError, type PaymentGatewayAdapter } from '../payment.interface';
import type {
  CancelGatewaySubscriptionResult,
  CreateGatewayOrderInput,
  GatewayOrderResult,
  IssueGatewayRefundInput,
  IssueGatewayRefundResult,
  NormalizedWebhookEventType,
  PaymentProviderHealth,
  VerifiedGatewayCheckoutResult,
  VerifiedWebhookEvent,
  VerifyGatewayCheckoutInput,
} from '../payment.types';

export type PaymentFetchImpl = (input: string | URL, init?: RequestInit) => Promise<Response>;

function getHeaderCaseInsensitive(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string | null {
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target) {
      if (Array.isArray(value)) return value[0] ?? null;
      return typeof value === 'string' ? value : null;
    }
  }
  return null;
}

function timingSafeHexEquals(expectedHex: string, actualHex: string): boolean {
  const cleanExpected = expectedHex.trim().toLowerCase();
  const cleanActual = actualHex.trim().toLowerCase();
  if (!/^[0-9a-f]+$/.test(cleanExpected) || !/^[0-9a-f]+$/.test(cleanActual)) {
    return false;
  }
  if (cleanExpected.length !== cleanActual.length) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(cleanExpected, 'hex'), Buffer.from(cleanActual, 'hex'));
}

export class RazorpayPaymentAdapter implements PaymentGatewayAdapter {
  readonly providerId = 'razorpay' as const;
  readonly displayName = 'Razorpay (INR Subscription Gateway)';
  readonly isConfigured: boolean;

  private readonly keyId: string | null;
  private readonly keySecret: string | null;
  private readonly webhookSecret: string | null;
  private readonly baseUrl: string;
  private readonly fetchImpl: PaymentFetchImpl;
  private readonly timeoutMs: number;

  constructor(
    env: AppEnvConfig,
    options: {
      fetchImpl?: PaymentFetchImpl;
      timeoutMs?: number;
    } = {},
  ) {
    this.keyId = env.subscription.razorpay.keyId;
    this.keySecret = env.subscription.razorpay.keySecret;
    this.webhookSecret = env.subscription.razorpay.webhookSecret;
    this.baseUrl = env.subscription.razorpay.baseUrl.replace(/\/+$/, '');
    this.isConfigured = Boolean(this.keyId && this.keySecret && this.webhookSecret);
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 10_000;
  }

  private assertConfigured(): { keyId: string; keySecret: string; webhookSecret: string } {
    if (!this.keyId || !this.keySecret || !this.webhookSecret) {
      throw new PaymentGatewayError(
        'PAYMENT_GATEWAY_NOT_CONFIGURED',
        'Razorpay payment gateway credentials are not fully configured.',
        503,
      );
    }
    return {
      keyId: this.keyId,
      keySecret: this.keySecret,
      webhookSecret: this.webhookSecret,
    };
  }

  private async callRazorpayApi<T>(
    path: string,
    init: { method: 'GET' | 'POST'; body?: Record<string, unknown> },
  ): Promise<T> {
    const { keyId, keySecret } = this.assertConfigured();
    const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`, 'utf8').toString('base64')}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: init.method,
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/json',
        },
        body: init.body ? JSON.stringify(init.body) : undefined,
        signal: controller.signal,
      });

      const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      if (!response.ok) {
        const errDesc =
          typeof (payload.error as Record<string, unknown> | undefined)?.description === 'string'
            ? ((payload.error as Record<string, unknown>).description as string)
            : `Razorpay upstream returned HTTP ${response.status}.`;
        throw new PaymentGatewayError('GATEWAY_UPSTREAM_ERROR', errDesc, 502);
      }

      return payload as T;
    } catch (error) {
      if (error instanceof PaymentGatewayError) throw error;
      throw new PaymentGatewayError(
        'GATEWAY_UPSTREAM_ERROR',
        error instanceof Error ? error.message : 'Unable to reach Razorpay API.',
        502,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async createOrder(input: CreateGatewayOrderInput): Promise<GatewayOrderResult> {
    const { keyId } = this.assertConfigured();
    if (input.currency !== 'INR') {
      throw new PaymentGatewayError('INVALID_CURRENCY', 'Only INR currency is supported.', 400);
    }
    if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
      throw new PaymentGatewayError(
        'INVALID_PAYMENT_AMOUNT',
        'Subscription payment amount must be a positive integer in paise.',
        400,
      );
    }

    const order = await this.callRazorpayApi<{
      id: string;
      amount: number;
      currency: string;
      receipt?: string;
      status?: string;
    }>('/orders', {
      method: 'POST',
      body: {
        amount: input.amountPaise,
        currency: 'INR',
        receipt: input.receipt.slice(0, 40),
        notes: {
          purpose: 'PLATFORM_SUBSCRIPTION_FEE',
          billingCycle: input.billingCycle,
          userId: input.userId,
        },
      },
    });

    if (!order.id || order.currency !== 'INR' || Number(order.amount) !== input.amountPaise) {
      throw new PaymentGatewayError(
        'GATEWAY_UPSTREAM_ERROR',
        'Razorpay order response failed amount/currency integrity verification.',
        502,
      );
    }

    return {
      providerId: 'razorpay',
      gatewayOrderId: order.id,
      amountPaise: order.amount,
      currency: 'INR',
      checkoutMode: 'RAZORPAY_ORDER',
      publicKey: keyId,
      checkoutUrl: null,
      paymentSessionId: null,
      metadata: {
        receipt: order.receipt ?? input.receipt,
        status: order.status ?? 'created',
        name: 'TradeSmart AI',
        description: `TradeSmart AI ${input.billingCycle} Software Subscription`,
      },
    };
  }

  async verifyCheckoutSignature(
    input: VerifyGatewayCheckoutInput,
  ): Promise<VerifiedGatewayCheckoutResult> {
    const { keySecret } = this.assertConfigured();
    if (input.expectedCurrency !== 'INR') {
      throw new PaymentGatewayError('INVALID_CURRENCY', 'Only INR currency is supported.', 400);
    }

    const signedPayload = `${input.gatewayOrderId}|${input.gatewayPaymentId}`;
    const expectedSignature = crypto
      .createHmac('sha256', keySecret)
      .update(signedPayload)
      .digest('hex');

    const valid = timingSafeHexEquals(expectedSignature, input.gatewaySignature);
    if (!valid) {
      return {
        verified: false,
        gatewayOrderId: input.gatewayOrderId,
        gatewayPaymentId: input.gatewayPaymentId,
        amountPaise: null,
        currency: null,
        status: 'FAILED',
        failureReason: 'Invalid Razorpay checkout signature.',
      };
    }

    return {
      verified: true,
      gatewayOrderId: input.gatewayOrderId,
      gatewayPaymentId: input.gatewayPaymentId,
      amountPaise: input.expectedAmountPaise,
      currency: 'INR',
      status: 'CAPTURED',
      failureReason: null,
    };
  }

  async verifyAndParseWebhook(
    rawBody: Buffer,
    headers: Record<string, string | string[] | undefined>,
  ): Promise<VerifiedWebhookEvent> {
    const { webhookSecret } = this.assertConfigured();
    if (!rawBody || rawBody.length === 0) {
      throw new PaymentGatewayError(
        'INVALID_WEBHOOK_SIGNATURE',
        'Raw webhook payload is required for HMAC signature verification.',
        401,
      );
    }

    const signature = getHeaderCaseInsensitive(headers, 'x-razorpay-signature');
    if (!signature) {
      throw new PaymentGatewayError(
        'INVALID_WEBHOOK_SIGNATURE',
        'Missing X-Razorpay-Signature header.',
        401,
      );
    }

    const expectedHex = crypto.createHmac('sha256', webhookSecret).update(rawBody).digest('hex');
    if (!timingSafeHexEquals(expectedHex, signature)) {
      throw new PaymentGatewayError(
        'INVALID_WEBHOOK_SIGNATURE',
        'Razorpay webhook HMAC signature verification failed.',
        401,
      );
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawBody.toString('utf8')) as Record<string, unknown>;
    } catch {
      throw new PaymentGatewayError(
        'GATEWAY_UPSTREAM_ERROR',
        'Invalid JSON in verified Razorpay webhook body.',
        400,
      );
    }

    const eventType = typeof parsed.event === 'string' ? parsed.event : 'unknown';
    const headerEventId = getHeaderCaseInsensitive(headers, 'x-razorpay-event-id');
    const eventId =
      headerEventId?.trim() ||
      `rzp_evt_${crypto.createHash('sha256').update(rawBody).digest('hex').slice(0, 24)}`;

    const payloadObj = (parsed.payload ?? {}) as Record<string, unknown>;
    const paymentEntity = ((payloadObj.payment as Record<string, unknown> | undefined)?.entity ??
      {}) as Record<string, unknown>;
    const subscriptionEntity = ((payloadObj.subscription as Record<string, unknown> | undefined)
      ?.entity ?? {}) as Record<string, unknown>;
    const refundEntity = ((payloadObj.refund as Record<string, unknown> | undefined)?.entity ??
      {}) as Record<string, unknown>;

    let normalizedType: NormalizedWebhookEventType = 'IGNORED';
    if (eventType === 'payment.captured') normalizedType = 'PAYMENT_CAPTURED';
    else if (eventType === 'payment.failed') normalizedType = 'PAYMENT_FAILED';
    else if (eventType === 'subscription.charged') normalizedType = 'SUBSCRIPTION_CHARGED';
    else if (eventType === 'subscription.cancelled') normalizedType = 'SUBSCRIPTION_CANCELLED';
    else if (eventType === 'refund.processed' || eventType === 'refund.created')
      normalizedType = 'REFUND_PROCESSED';

    const gatewayOrderId =
      typeof paymentEntity.order_id === 'string'
        ? paymentEntity.order_id
        : typeof refundEntity.order_id === 'string'
          ? refundEntity.order_id
          : null;
    const gatewayPaymentId =
      typeof paymentEntity.id === 'string'
        ? paymentEntity.id
        : typeof refundEntity.payment_id === 'string'
          ? refundEntity.payment_id
          : null;
    const gatewaySubscriptionRef =
      typeof subscriptionEntity.id === 'string' ? subscriptionEntity.id : null;
    const gatewayRefundId = typeof refundEntity.id === 'string' ? refundEntity.id : null;

    const rawAmount = paymentEntity.amount ?? refundEntity.amount;
    const amountPaise =
      typeof rawAmount === 'number' && Number.isFinite(rawAmount) ? Math.round(rawAmount) : null;
    const rawCurrency = paymentEntity.currency ?? refundEntity.currency;
    const currency = typeof rawCurrency === 'string' ? rawCurrency.toUpperCase() : null;
    const failureReason =
      typeof paymentEntity.error_description === 'string'
        ? paymentEntity.error_description
        : typeof paymentEntity.error_reason === 'string'
          ? paymentEntity.error_reason
          : null;

    return {
      providerId: 'razorpay',
      eventId,
      eventType,
      normalizedType,
      gatewayOrderId,
      gatewayPaymentId,
      gatewaySubscriptionRef,
      gatewayRefundId,
      amountPaise,
      currency,
      failureReason,
      rawPayloadSummary: {
        event: eventType,
        gatewayOrderId,
        gatewayPaymentId,
        gatewaySubscriptionRef,
        gatewayRefundId,
        amountPaise,
        currency,
      },
    };
  }

  async cancelSubscription(
    gatewaySubscriptionRef: string,
  ): Promise<CancelGatewaySubscriptionResult> {
    if (!gatewaySubscriptionRef || gatewaySubscriptionRef.startsWith('local_')) {
      return {
        cancelled: true,
        effectiveAt: new Date().toISOString(),
      };
    }
    await this.callRazorpayApi(`/subscriptions/${encodeURIComponent(gatewaySubscriptionRef)}/cancel`, {
      method: 'POST',
      body: { cancel_at_cycle_end: 1 },
    });
    return {
      cancelled: true,
      effectiveAt: new Date().toISOString(),
    };
  }

  async issueRefund(input: IssueGatewayRefundInput): Promise<IssueGatewayRefundResult> {
    const res = await this.callRazorpayApi<{ id: string; amount: number; status?: string }>(
      `/payments/${encodeURIComponent(input.gatewayPaymentId)}/refund`,
      {
        method: 'POST',
        body: {
          amount: input.amountPaise,
          notes: {
            reason: input.reason,
            refundReference: input.refundReference,
          },
        },
      },
    );

    return {
      gatewayRefundId: res.id,
      status: res.status === 'processed' ? 'PROCESSED' : 'PENDING',
      amountPaise: res.amount ?? input.amountPaise,
    };
  }

  async checkHealth(): Promise<PaymentProviderHealth> {
    return {
      providerId: 'razorpay',
      configured: this.isConfigured,
      operational: this.isConfigured,
      status: this.isConfigured ? 'Operational' : 'Unconfigured',
      checkedAt: new Date().toISOString(),
      message: this.isConfigured
        ? 'Razorpay subscription billing gateway configured with HMAC checkout & webhook verification.'
        : 'Razorpay credentials incomplete.',
    };
  }
}
