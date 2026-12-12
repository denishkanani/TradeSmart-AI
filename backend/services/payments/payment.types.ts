/**
 * @fileoverview Shared provider-independent payment contracts for TradeSmart AI SaaS subscriptions.
 * Strictly supports INR software subscription fee collection only (non-custodial).
 */

import type { ComponentHealthState } from '../cache/cache.interface';
import type { BillingCycle, PaymentStatus, RefundStatus } from '../../models/entities';

export type PaymentProviderId = 'unconfigured' | 'razorpay' | 'cashfree' | 'generic';

export type NormalizedWebhookEventType =
  | 'PAYMENT_CAPTURED'
  | 'PAYMENT_FAILED'
  | 'SUBSCRIPTION_CHARGED'
  | 'SUBSCRIPTION_CANCELLED'
  | 'REFUND_PROCESSED'
  | 'IGNORED';

export interface CreateGatewayOrderInput {
  receipt: string;
  amountPaise: number;
  currency: 'INR';
  userId: string;
  userEmail: string;
  userName: string;
  billingCycle: BillingCycle;
  idempotencyKey: string;
  returnUrl?: string;
}

export interface GatewayOrderResult {
  providerId: PaymentProviderId;
  gatewayOrderId: string;
  amountPaise: number;
  currency: 'INR';
  checkoutMode: 'RAZORPAY_ORDER' | 'CASHFREE_SESSION' | 'REDIRECT_CHECKOUT';
  publicKey: string | null;
  checkoutUrl: string | null;
  paymentSessionId: string | null;
  metadata: Record<string, unknown>;
}

export interface VerifyGatewayCheckoutInput {
  gatewayOrderId: string;
  gatewayPaymentId: string;
  gatewaySignature: string;
  expectedAmountPaise: number;
  expectedCurrency: 'INR';
}

export interface VerifiedGatewayCheckoutResult {
  verified: boolean;
  gatewayOrderId: string;
  gatewayPaymentId: string;
  amountPaise: number | null;
  currency: string | null;
  status: PaymentStatus;
  failureReason: string | null;
}

export interface VerifiedWebhookEvent {
  providerId: PaymentProviderId;
  eventId: string;
  eventType: string;
  normalizedType: NormalizedWebhookEventType;
  gatewayOrderId: string | null;
  gatewayPaymentId: string | null;
  gatewaySubscriptionRef: string | null;
  gatewayRefundId: string | null;
  amountPaise: number | null;
  currency: string | null;
  failureReason: string | null;
  rawPayloadSummary: Record<string, unknown>;
}

export interface IssueGatewayRefundInput {
  gatewayPaymentId: string;
  gatewayOrderId: string | null;
  amountPaise: number;
  reason: string;
  refundReference: string;
}

export interface IssueGatewayRefundResult {
  gatewayRefundId: string;
  status: RefundStatus;
  amountPaise: number;
}

export interface CancelGatewaySubscriptionResult {
  cancelled: boolean;
  effectiveAt: string;
}

export interface PaymentProviderHealth {
  providerId: PaymentProviderId;
  configured: boolean;
  operational: boolean;
  status: ComponentHealthState;
  checkedAt: string;
  message: string;
}
