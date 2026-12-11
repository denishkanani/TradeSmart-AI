/**
 * @fileoverview Subscription lifecycle, entitlement checking, and payment gateway boundary contracts.
 * Strictly governs SaaS intelligence access fees — NEVER investment deposits or brokerage funds.
 */

import type { PlatformFeatureKey, SubscriptionPlanDefinition } from '../../config/subscriptions';
import type {
  SubscriptionInvoiceEntity,
  SubscriptionPaymentEntity,
  SubscriptionTier,
  UserSubscriptionEntity,
} from '../../models/entities';

export interface CreateSubscriptionCheckoutRequest {
  userId: string;
  targetTier: 'PAID';
  billingCycle: 'MONTHLY' | 'ANNUAL';
  successRedirectUrl: string;
  cancelRedirectUrl: string;
}

export interface CheckoutSessionResult {
  sessionId: string;
  gatewayProvider: string;
  checkoutUrl: string;
  purpose: 'PLATFORM_SUBSCRIPTION_FEE';
  amountInr: number;
  currency: 'INR';
}

export interface SubscriptionGatewayAdapter {
  readonly providerId: string;
  readonly isConfigured: boolean;
  createCheckoutSession(request: CreateSubscriptionCheckoutRequest): Promise<CheckoutSessionResult>;
  cancelSubscription(gatewaySubscriptionRef: string): Promise<{ cancelled: boolean; effectiveAt: string }>;
  issueRefund(gatewayPaymentId: string, amountInr: string, reason: string): Promise<{ refundId: string; status: string }>;
}

export interface SubscriptionServiceContract {
  getPlansCatalog(): Record<SubscriptionTier, SubscriptionPlanDefinition>;
  getUserSubscription(userId: string): Promise<UserSubscriptionEntity>;
  getInvoiceHistory(userId: string): Promise<SubscriptionInvoiceEntity[]>;
  getPaymentHistory(userId: string): Promise<SubscriptionPaymentEntity[]>;
  canAccessFeature(tier: SubscriptionTier, feature: PlatformFeatureKey): boolean;
}
