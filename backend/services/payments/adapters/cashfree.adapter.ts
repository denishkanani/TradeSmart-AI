/**
 * @fileoverview Cashfree Payment Gateway Adapter (v2023-08-01).
 * Implements Cashfree Orders API, x-webhook-signature Base64 HMAC-SHA256 verification
 * with replay timestamp checking, and Refunds API.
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
import type { PaymentFetchImpl } from './razorpay.adapter';

function getHeader(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string | null {
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) {
      if (Array.isArray(v)) return v[0] ?? null;
      return typeof v === 'string' ? v : null;
    }
  }
  return null;
}

export class CashfreePaymentAdapter implements PaymentGatewayAdapter {
  readonly providerId = 'cashfree' as const;
  readonly displayName = 'Cashfree Payments (INR Subscription Gateway)';
  readonly isConfigured: boolean;

  private readonly appId: string | null;
  private readonly secretKey: string | null;
  private readonly webhookSecret: string | null;
  private readonly baseUrl: string;
  private readonly fetchImpl: PaymentFetchImpl;
  private readonly timeoutMs: number;
  private readonly replayWindowSeconds: number;

  constructor(
    env: AppEnvConfig,
    options: {
      fetchImpl?: PaymentFetchImpl;
      timeoutMs?: number;
      replayWindowSeconds?: number;
    } = {},
  ) {
    this.appId = env.subscription.cashfree.appId;
    this.secretKey = env.subscription.cashfree.secretKey;
    this.webhookSecret = env.subscription.cashfree.webhookSecret;
    this.baseUrl = env.subscription.cashfree.baseUrl.replace(/\/+$/, '');
    this.isConfigured = Boolean(this.appId && this.secretKey && this.webhookSecret);
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.replayWindowSeconds = options.replayWindowSeconds ?? 300;
  }

  private assertConfigured(): { appId: string; secretKey: string; webhookSecret: string } {
    if (!this.appId || !this.secretKey || !this.webhookSecret) {
      throw new PaymentGatewayError(
        'PAYMENT_GATEWAY_NOT_CONFIGURED',
        'Cashfree payment gateway credentials are not fully configured.',
        503,
      );
    }
    return {
      appId: this.appId,
      secretKey: this.secretKey,
      webhookSecret: this.webhookSecret,
    };
  }

  private async callCashfreeApi<T>(
    path: string,
    init: { method: 'GET' | 'POST'; body?: Record<string, unknown> },
  ): Promise<T> {
    const { appId, secretKey } = this.assertConfigured();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: init.method,
        headers: {
          'x-client-id': appId,
          'x-client-secret': secretKey,
          'x-api-version': '2023-08-01',
          'Content-Type': 'application/json',
        },
        body: init.body ? JSON.stringify(init.body) : undefined,
        signal: controller.signal,
      });
      const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      if (!response.ok) {
        const msg =
          typeof payload.message === 'string'
            ? payload.message
            : `Cashfree upstream returned HTTP ${response.status}.`;
        throw new PaymentGatewayError('GATEWAY_UPSTREAM_ERROR', msg, 502);
      }
      return payload as T;
    } catch (err) {
      if (err instanceof PaymentGatewayError) throw err;
      throw new PaymentGatewayError(
        'GATEWAY_UPSTREAM_ERROR',
        err instanceof Error ? err.message : 'Unable to reach Cashfree API.',
        502,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async createOrder(input: CreateGatewayOrderInput): Promise<GatewayOrderResult> {
    if (input.currency !== 'INR') {
      throw new PaymentGatewayError('INVALID_CURRENCY', 'Only INR currency is supported.', 400);
    }
    if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
      throw new PaymentGatewayError('INVALID_PAYMENT_AMOUNT', 'Amount must be positive.', 400);
    }

    const amountInr = Number((input.amountPaise / 100).toFixed(2));
    const res = await this.callCashfreeApi<{
      cf_order_id?: string | number;
      order_id: string;
      payment_session_id?: string;
      order_amount?: number;
      order_currency?: string;
    }>('/orders', {
      method: 'POST',
      body: {
        order_id: input.receipt.slice(0, 45),
        order_amount: amountInr,
        order_currency: 'INR',
        customer_details: {
          customer_id: input.userId.slice(0, 45),
          customer_email: input.userEmail,
          customer_name: input.userName,
          customer_phone: '9999999999',
        },
        order_meta: input.returnUrl ? { return_url: input.returnUrl } : undefined,
        order_note: `TradeSmart AI ${input.billingCycle} Software Subscription`,
      },
    });

    if (!res.order_id) {
      throw new PaymentGatewayError('GATEWAY_UPSTREAM_ERROR', 'Cashfree did not return an order_id.', 502);
    }

    return {
      providerId: 'cashfree',
      gatewayOrderId: res.order_id,
      amountPaise: input.amountPaise,
      currency: 'INR',
      checkoutMode: 'CASHFREE_SESSION',
      publicKey: null,
      checkoutUrl: null,
      paymentSessionId: res.payment_session_id ?? null,
      metadata: {
        cfOrderId: res.cf_order_id ?? null,
        paymentSessionId: res.payment_session_id ?? null,
      },
    };
  }

  async verifyCheckoutSignature(
    input: VerifyGatewayCheckoutInput,
  ): Promise<VerifiedGatewayCheckoutResult> {
    const order = await this.callCashfreeApi<{
      order_status?: string;
      order_amount?: number;
      order_currency?: string;
    }>(`/orders/${encodeURIComponent(input.gatewayOrderId)}`, {
      method: 'GET',
    });

    const amountPaise =
      typeof order.order_amount === 'number' ? Math.round(order.order_amount * 100) : null;
    const paid =
      order.order_status === 'PAID' &&
      order.order_currency === 'INR' &&
      amountPaise === input.expectedAmountPaise;

    return {
      verified: paid,
      gatewayOrderId: input.gatewayOrderId,
      gatewayPaymentId: input.gatewayPaymentId,
      amountPaise,
      currency: order.order_currency ?? null,
      status: paid ? 'CAPTURED' : 'FAILED',
      failureReason: paid ? null : `Cashfree order status is ${order.order_status ?? 'UNKNOWN'}.`,
    };
  }

  async verifyAndParseWebhook(
    rawBody: Buffer,
    headers: Record<string, string | string[] | undefined>,
  ): Promise<VerifiedWebhookEvent> {
    const { webhookSecret } = this.assertConfigured();
    const signature = getHeader(headers, 'x-webhook-signature');
    const timestamp = getHeader(headers, 'x-webhook-timestamp');
    if (!rawBody || rawBody.length === 0 || !signature || !timestamp) {
      throw new PaymentGatewayError(
        'INVALID_WEBHOOK_SIGNATURE',
        'Missing Cashfree webhook signature or timestamp header.',
        401,
      );
    }

    const numericTs = Number(timestamp);
    if (Number.isFinite(numericTs)) {
      const tsMs = numericTs > 1e12 ? numericTs : numericTs * 1000;
      if (Math.abs(Date.now() - tsMs) > this.replayWindowSeconds * 1000) {
        throw new PaymentGatewayError(
          'INVALID_WEBHOOK_SIGNATURE',
          'Cashfree webhook timestamp outside replay tolerance window.',
          401,
        );
      }
    }

    const signedData = `${timestamp}${rawBody.toString('utf8')}`;
    const expectedBase64 = crypto
      .createHmac('sha256', webhookSecret)
      .update(signedData)
      .digest('base64');

    const a = Buffer.from(expectedBase64, 'utf8');
    const b = Buffer.from(signature.trim(), 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      throw new PaymentGatewayError(
        'INVALID_WEBHOOK_SIGNATURE',
        'Cashfree webhook Base64 HMAC signature verification failed.',
        401,
      );
    }

    const parsed = JSON.parse(rawBody.toString('utf8')) as Record<string, unknown>;
    const eventType = typeof parsed.type === 'string' ? parsed.type : 'UNKNOWN';
    const data = (parsed.data ?? {}) as Record<string, unknown>;
    const order = (data.order ?? {}) as Record<string, unknown>;
    const payment = (data.payment ?? {}) as Record<string, unknown>;
    const refund = (data.refund ?? {}) as Record<string, unknown>;

    let normalizedType: NormalizedWebhookEventType = 'IGNORED';
    if (eventType === 'PAYMENT_SUCCESS_WEBHOOK') normalizedType = 'PAYMENT_CAPTURED';
    else if (eventType === 'PAYMENT_FAILED_WEBHOOK') normalizedType = 'PAYMENT_FAILED';
    else if (eventType === 'REFUND_STATUS_WEBHOOK' && refund.refund_status === 'SUCCESS')
      normalizedType = 'REFUND_PROCESSED';

    const gatewayOrderId = typeof order.order_id === 'string' ? order.order_id : null;
    const gatewayPaymentId =
      payment.cf_payment_id !== undefined ? String(payment.cf_payment_id) : null;
    const gatewayRefundId = typeof refund.refund_id === 'string' ? refund.refund_id : null;
    const rawAmountInr = payment.payment_amount ?? order.order_amount ?? refund.refund_amount;
    const amountPaise =
      typeof rawAmountInr === 'number' && Number.isFinite(rawAmountInr)
        ? Math.round(rawAmountInr * 100)
        : null;
    const currency =
      typeof payment.payment_currency === 'string'
        ? payment.payment_currency.toUpperCase()
        : typeof order.order_currency === 'string'
          ? order.order_currency.toUpperCase()
          : null;

    return {
      providerId: 'cashfree',
      eventId: `cf_evt_${crypto.createHash('sha256').update(rawBody).digest('hex').slice(0, 24)}`,
      eventType,
      normalizedType,
      gatewayOrderId,
      gatewayPaymentId,
      gatewaySubscriptionRef: null,
      gatewayRefundId,
      amountPaise,
      currency,
      failureReason:
        typeof payment.payment_message === 'string' ? payment.payment_message : null,
      rawPayloadSummary: {
        type: eventType,
        gatewayOrderId,
        gatewayPaymentId,
        amountPaise,
        currency,
      },
    };
  }

  async cancelSubscription(
    _gatewaySubscriptionRef: string,
  ): Promise<CancelGatewaySubscriptionResult> {
    return {
      cancelled: true,
      effectiveAt: new Date().toISOString(),
    };
  }

  async issueRefund(input: IssueGatewayRefundInput): Promise<IssueGatewayRefundResult> {
    if (!input.gatewayOrderId) {
      throw new PaymentGatewayError(
        'REFUND_NOT_ALLOWED',
        'Cashfree refund requires a valid gatewayOrderId.',
        400,
      );
    }
    const res = await this.callCashfreeApi<{
      cf_refund_id?: string;
      refund_id?: string;
      refund_status?: string;
    }>(`/orders/${encodeURIComponent(input.gatewayOrderId)}/refunds`, {
      method: 'POST',
      body: {
        refund_amount: Number((input.amountPaise / 100).toFixed(2)),
        refund_id: input.refundReference,
        refund_note: input.reason,
      },
    });
    return {
      gatewayRefundId: res.refund_id ?? res.cf_refund_id ?? input.refundReference,
      status: res.refund_status === 'SUCCESS' ? 'PROCESSED' : 'PENDING',
      amountPaise: input.amountPaise,
    };
  }

  async checkHealth(): Promise<PaymentProviderHealth> {
    return {
      providerId: 'cashfree',
      configured: this.isConfigured,
      operational: this.isConfigured,
      status: this.isConfigured ? 'Operational' : 'Unconfigured',
      checkedAt: new Date().toISOString(),
      message: this.isConfigured
        ? 'Cashfree subscription billing gateway configured with HMAC webhook verification.'
        : 'Cashfree credentials incomplete.',
    };
  }
}
