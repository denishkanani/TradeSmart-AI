/**
 * @fileoverview Provider-independent subscription payment gateway interface and structured error class.
 */

import type {
  CancelGatewaySubscriptionResult,
  CreateGatewayOrderInput,
  GatewayOrderResult,
  IssueGatewayRefundInput,
  IssueGatewayRefundResult,
  PaymentProviderHealth,
  PaymentProviderId,
  VerifiedGatewayCheckoutResult,
  VerifiedWebhookEvent,
  VerifyGatewayCheckoutInput,
} from './payment.types';

export type PaymentGatewayErrorCode =
  | 'PAYMENT_GATEWAY_NOT_CONFIGURED'
  | 'PRICING_NOT_CONFIGURED'
  | 'INVALID_PAYMENT_AMOUNT'
  | 'INVALID_CURRENCY'
  | 'INVALID_CHECKOUT_SIGNATURE'
  | 'INVALID_WEBHOOK_SIGNATURE'
  | 'NON_CUSTODIAL_VIOLATION'
  | 'PAYMENT_NOT_FOUND'
  | 'PAYMENT_STATE_INVALID'
  | 'GATEWAY_UPSTREAM_ERROR'
  | 'REFUND_NOT_ALLOWED';

export class PaymentGatewayError extends Error {
  constructor(
    public readonly code: PaymentGatewayErrorCode,
    message: string,
    public readonly statusCode: number = 400,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'PaymentGatewayError';
  }
}

export interface PaymentGatewayAdapter {
  readonly providerId: PaymentProviderId;
  readonly displayName: string;
  readonly isConfigured: boolean;

  createOrder(input: CreateGatewayOrderInput): Promise<GatewayOrderResult>;
  verifyCheckoutSignature(
    input: VerifyGatewayCheckoutInput,
  ): Promise<VerifiedGatewayCheckoutResult>;
  verifyAndParseWebhook(
    rawBody: Buffer,
    headers: Record<string, string | string[] | undefined>,
  ): Promise<VerifiedWebhookEvent>;
  cancelSubscription(gatewaySubscriptionRef: string): Promise<CancelGatewaySubscriptionResult>;
  issueRefund(input: IssueGatewayRefundInput): Promise<IssueGatewayRefundResult>;
  checkHealth(): Promise<PaymentProviderHealth>;
}
