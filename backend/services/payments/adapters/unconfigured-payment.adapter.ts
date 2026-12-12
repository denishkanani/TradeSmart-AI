/**
 * @fileoverview Fail-closed payment gateway adapter used whenever no Indian payment gateway
 * is configured. Never fabricates orders, payments, or webhook approvals.
 */

import type { PaymentGatewayAdapter } from '../payment.interface';
import type {
  CancelGatewaySubscriptionResult,
  CreateGatewayOrderInput,
  GatewayOrderResult,
  IssueGatewayRefundInput,
  IssueGatewayRefundResult,
  PaymentProviderHealth,
  VerifiedGatewayCheckoutResult,
  VerifiedWebhookEvent,
  VerifyGatewayCheckoutInput,
} from '../payment.types';
import { SubscriptionGatewayError } from '../../subscription/entitlement.service';

export class UnconfiguredSubscriptionPaymentAdapter implements PaymentGatewayAdapter {
  readonly providerId = 'unconfigured' as const;
  readonly displayName = 'Unconfigured Payment Gateway';
  readonly isConfigured = false;

  async createOrder(_input: CreateGatewayOrderInput): Promise<GatewayOrderResult> {
    throw new SubscriptionGatewayError(
      'PAYMENT_GATEWAY_NOT_CONFIGURED',
      'Subscription payment gateway is not configured. Set Razorpay or Cashfree credentials before enabling paid checkout.',
    );
  }

  async verifyCheckoutSignature(
    _input: VerifyGatewayCheckoutInput,
  ): Promise<VerifiedGatewayCheckoutResult> {
    throw new SubscriptionGatewayError(
      'PAYMENT_GATEWAY_NOT_CONFIGURED',
      'Subscription payment gateway is not configured.',
    );
  }

  async verifyAndParseWebhook(
    _rawBody: Buffer,
    _headers: Record<string, string | string[] | undefined>,
  ): Promise<VerifiedWebhookEvent> {
    throw new SubscriptionGatewayError(
      'PAYMENT_GATEWAY_NOT_CONFIGURED',
      'Subscription payment gateway webhook verification is not configured.',
    );
  }

  async cancelSubscription(
    _gatewaySubscriptionRef: string,
  ): Promise<CancelGatewaySubscriptionResult> {
    return {
      cancelled: true,
      effectiveAt: new Date().toISOString(),
    };
  }

  async issueRefund(_input: IssueGatewayRefundInput): Promise<IssueGatewayRefundResult> {
    throw new SubscriptionGatewayError(
      'PAYMENT_GATEWAY_NOT_CONFIGURED',
      'Subscription payment gateway is not configured for refunds.',
    );
  }

  async checkHealth(): Promise<PaymentProviderHealth> {
    return {
      providerId: 'unconfigured',
      configured: false,
      operational: false,
      status: 'Unconfigured',
      checkedAt: new Date().toISOString(),
      message:
        'No subscription payment gateway configured. Free tier remains operational; paid checkout is fail-closed.',
    };
  }
}
