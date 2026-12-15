/**
 * @fileoverview Authoritative subscription payment lifecycle orchestrator.
 * Strictly handles SaaS subscription fees (PLATFORM_SUBSCRIPTION_FEE, INR only).
 * Server calculates pricing from environment catalog, enforces idempotency, verifies signatures,
 * activates/renews/cancels/expires subscriptions transactionally, generates invoices, and issues refunds.
 */

import crypto from 'node:crypto';
import type { AppEnvConfig } from '../../config/env';
import { buildSubscriptionCatalog } from '../../config/subscriptions';
import type { PersistenceRepository } from '../../db/repository.types';
import { HttpApiError } from '../../middleware/errorHandler';
import type {
  BillingCycle,
  PaymentRefundEntity,
  SubscriptionInvoiceEntity,
  SubscriptionPaymentEntity,
  UserSubscriptionEntity,
} from '../../models/entities';
import { PaymentGatewayError } from './payment.interface';
import { PaymentGatewayRegistry } from './payment.registry';
import type { PaymentProviderId, VerifiedWebhookEvent } from './payment.types';

export interface CheckoutSessionPayload {
  paymentRecordId: string;
  providerId: PaymentProviderId;
  gatewayOrderId: string;
  amountInr: number;
  amountPaise: number;
  currency: 'INR';
  billingCycle: BillingCycle;
  purpose: 'PLATFORM_SUBSCRIPTION_FEE';
  checkoutMode: 'RAZORPAY_ORDER' | 'CASHFREE_SESSION' | 'REDIRECT_CHECKOUT';
  publicKey: string | null;
  checkoutUrl: string | null;
  paymentSessionId: string | null;
  idempotencyKey: string;
  metadata: Record<string, unknown>;
}

export interface ComplianceCheckoutGuard {
  assertFeatureGateAllowed(feature: 'PAID_SUBSCRIPTION_CHECKOUT'): void;
}

function addBillingPeriod(baseDate: Date, billingCycle: BillingCycle): Date {
  const next = new Date(baseDate.getTime());
  const days = billingCycle === 'ANNUAL' ? 365 : 30;
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function formatInr(paise: number): string {
  return (paise / 100).toFixed(2);
}

function resolvePlanCode(billingCycle: BillingCycle): string {
  return billingCycle === 'ANNUAL' ? 'PRO_ANNUAL' : 'PRO_MONTHLY';
}

function buildInvoiceNumber(paymentId: string): string {
  const now = new Date();
  const ym = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const suffix = crypto.createHash('sha256').update(paymentId).digest('hex').slice(0, 6).toUpperCase();
  return `TS-INV-${ym}-${suffix}`;
}

export class PaymentService {
  constructor(
    private readonly env: AppEnvConfig,
    private readonly repository: PersistenceRepository,
    private readonly registry: PaymentGatewayRegistry,
    private readonly complianceGuard?: ComplianceCheckoutGuard,
  ) {}

  private assertDbReady(): void {
    if (!this.repository.isConfigured) {
      throw new HttpApiError(
        503,
        'DATABASE_NOT_CONFIGURED',
        'PostgreSQL persistence is required for subscription billing and payment records.',
      );
    }
  }

  private resolveConfiguredPricePaise(billingCycle: BillingCycle): {
    amountInr: number;
    amountPaise: number;
  } {
    const catalog = buildSubscriptionCatalog(this.env);
    const paidPlan = catalog.PAID;
    const priceInr =
      billingCycle === 'ANNUAL'
        ? paidPlan.billing.annualPriceInr
        : paidPlan.billing.monthlyPriceInr;

    if (priceInr === null || !Number.isFinite(priceInr) || priceInr <= 0) {
      throw new HttpApiError(
        503,
        'PRICING_NOT_CONFIGURED',
        `Paid ${billingCycle.toLowerCase()} subscription pricing is not configured. Configure SUBSCRIPTION_PAID_${billingCycle}_INR first.`,
      );
    }

    const amountPaise = Math.round(priceInr * 100);
    if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
      throw new HttpApiError(400, 'INVALID_PAYMENT_AMOUNT', 'Configured subscription price is invalid.');
    }
    return { amountInr: priceInr, amountPaise };
  }

  async createCheckoutSession(params: {
    userId: string;
    billingCycle: BillingCycle;
    provider?: PaymentProviderId;
    idempotencyKey?: string;
    returnUrl?: string;
    ipAddress?: string | null;
  }): Promise<CheckoutSessionPayload> {
    this.assertDbReady();
    this.complianceGuard?.assertFeatureGateAllowed('PAID_SUBSCRIPTION_CHECKOUT');

    if (params.provider && params.provider !== this.registry.getActiveProviderId()) {
      const requested = this.registry.getAdapter(params.provider);
      if (!requested || !requested.isConfigured) {
        throw new HttpApiError(
          503,
          'PAYMENT_GATEWAY_NOT_CONFIGURED',
          `Requested payment provider "${params.provider}" is not configured.`,
        );
      }
    }

    const adapter =
      params.provider && this.registry.getAdapter(params.provider)?.isConfigured
        ? this.registry.getAdapter(params.provider)!
        : this.registry.getActiveAdapter();

    if (!adapter.isConfigured) {
      throw new HttpApiError(
        503,
        'PAYMENT_GATEWAY_NOT_CONFIGURED',
        'Subscription payment gateway is not configured. Paid checkout is disabled until approved Indian payment gateway credentials are set.',
      );
    }

    const { amountInr, amountPaise } = this.resolveConfiguredPricePaise(params.billingCycle);
    const user = await this.repository.findUserById(params.userId);
    if (!user) {
      throw new HttpApiError(404, 'USER_NOT_FOUND', 'User account not found.');
    }

    const idempotencyKey =
      params.idempotencyKey?.trim() ||
      `chk_${params.userId.slice(0, 8)}_${params.billingCycle}_${crypto.randomUUID()}`;

    const existing = await this.repository.findSubscriptionPaymentByIdempotencyKey(
      params.userId,
      idempotencyKey,
    );
    if (existing) {
      if (existing.status === 'CAPTURED' || existing.status === 'SUCCEEDED') {
        throw new HttpApiError(
          409,
          'DUPLICATE_PAYMENT_ATTEMPT',
          'This checkout idempotency key has already been captured.',
        );
      }
      if (existing.status === 'PENDING' && existing.gatewayOrderId) {
        return {
          paymentRecordId: existing.id,
          providerId: existing.gatewayProvider as PaymentProviderId,
          gatewayOrderId: existing.gatewayOrderId,
          amountInr: Number(existing.amountInr),
          amountPaise: existing.amountPaise,
          currency: 'INR',
          billingCycle: existing.billingCycle,
          purpose: 'PLATFORM_SUBSCRIPTION_FEE',
          checkoutMode:
            existing.gatewayProvider === 'cashfree' ? 'CASHFREE_SESSION' : 'RAZORPAY_ORDER',
          publicKey:
            existing.gatewayProvider === 'razorpay' ? this.env.subscription.razorpay.keyId : null,
          checkoutUrl: null,
          paymentSessionId:
            typeof existing.metadata?.paymentSessionId === 'string'
              ? existing.metadata.paymentSessionId
              : null,
          idempotencyKey,
          metadata: existing.metadata ?? {},
        };
      }
    }

    const receipt = `ts_${params.billingCycle.toLowerCase()}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const order = await adapter.createOrder({
      receipt,
      amountPaise,
      currency: 'INR',
      userId: user.id,
      userEmail: user.email,
      userName: user.fullName,
      billingCycle: params.billingCycle,
      idempotencyKey,
      returnUrl: params.returnUrl,
    });

    const existingSub = await this.repository.getSubscriptionByUserId(user.id);
    const payment = await this.repository.createSubscriptionPayment({
      subscriptionId: existingSub?.id ?? null,
      userId: user.id,
      planCode: resolvePlanCode(params.billingCycle),
      billingCycle: params.billingCycle,
      amountInr: formatInr(order.amountPaise),
      amountPaise: order.amountPaise,
      status: 'PENDING',
      gatewayProvider: adapter.providerId,
      gatewayOrderId: order.gatewayOrderId,
      idempotencyKey,
      metadata: {
        receipt,
        checkoutMode: order.checkoutMode,
        paymentSessionId: order.paymentSessionId,
        ...order.metadata,
      },
    });

    await this.repository.createAuditLog({
      actorUserId: user.id,
      action: 'SUBSCRIPTION_CHECKOUT_CREATED',
      resourceType: 'subscription_payment',
      resourceId: payment.id,
      ipAddress: params.ipAddress ?? 'unknown',
      outcome: 'SUCCESS',
      metadata: {
        provider: adapter.providerId,
        billingCycle: params.billingCycle,
        amountPaise: order.amountPaise,
        currency: 'INR',
        purpose: 'PLATFORM_SUBSCRIPTION_FEE',
        gatewayOrderId: order.gatewayOrderId,
      },
    });

    return {
      paymentRecordId: payment.id,
      providerId: adapter.providerId,
      gatewayOrderId: order.gatewayOrderId,
      amountInr,
      amountPaise: order.amountPaise,
      currency: 'INR',
      billingCycle: params.billingCycle,
      purpose: 'PLATFORM_SUBSCRIPTION_FEE',
      checkoutMode: order.checkoutMode,
      publicKey: order.publicKey,
      checkoutUrl: order.checkoutUrl,
      paymentSessionId: order.paymentSessionId,
      idempotencyKey,
      metadata: order.metadata,
    };
  }

  private async findPaymentByOrderAcrossProviders(
    repo: PersistenceRepository,
    gatewayOrderId: string,
    preferredProvider?: PaymentProviderId,
  ): Promise<SubscriptionPaymentEntity | null> {
    const candidates: PaymentProviderId[] = preferredProvider
      ? [preferredProvider, 'razorpay', 'cashfree', 'generic']
      : [this.registry.getActiveProviderId(), 'razorpay', 'cashfree', 'generic'];
    const visited = new Set<string>();
    for (const provider of candidates) {
      if (visited.has(provider)) continue;
      visited.add(provider);
      const hit = await repo.findSubscriptionPaymentByGatewayOrderId(provider, gatewayOrderId);
      if (hit) return hit;
    }
    return null;
  }

  async verifyAndConfirmPayment(params: {
    userId: string;
    paymentRecordId?: string;
    gatewayOrderId: string;
    gatewayPaymentId: string;
    gatewaySignature: string;
    provider?: PaymentProviderId;
    ipAddress?: string | null;
  }): Promise<{
    verified: boolean;
    payment: SubscriptionPaymentEntity;
    subscription: UserSubscriptionEntity;
    invoice: SubscriptionInvoiceEntity;
  }> {
    this.assertDbReady();

    const payment = params.paymentRecordId
      ? await this.repository.getSubscriptionPaymentById(params.paymentRecordId)
      : await this.findPaymentByOrderAcrossProviders(
          this.repository,
          params.gatewayOrderId,
          params.provider,
        );

    if (!payment || payment.userId !== params.userId) {
      throw new HttpApiError(404, 'PAYMENT_NOT_FOUND', 'Subscription payment order not found.');
    }

    if (payment.gatewayOrderId !== params.gatewayOrderId) {
      throw new HttpApiError(
        400,
        'PAYMENT_ORDER_MISMATCH',
        'Gateway order ID does not match the created checkout session.',
      );
    }

    if (payment.currency !== 'INR') {
      throw new HttpApiError(400, 'INVALID_CURRENCY', 'Only INR payments are valid.');
    }

    if (payment.status === 'CAPTURED' || payment.status === 'SUCCEEDED') {
      const [subscription, invoices] = await Promise.all([
        this.repository.getSubscriptionByUserId(payment.userId),
        this.repository.listUserSubscriptionInvoices(payment.userId, 100),
      ]);
      const existingInvoice = invoices.find((inv) => inv.paymentId === payment.id);
      if (subscription && existingInvoice) {
        return {
          verified: true,
          payment,
          subscription,
          invoice: existingInvoice,
        };
      }
    }

    const adapter = this.registry.getAdapter(payment.gatewayProvider as PaymentProviderId);
    if (!adapter || !adapter.isConfigured) {
      throw new HttpApiError(
        503,
        'PAYMENT_GATEWAY_NOT_CONFIGURED',
        `Payment gateway "${payment.gatewayProvider}" is not configured.`,
      );
    }

    const verification = await adapter.verifyCheckoutSignature({
      gatewayOrderId: params.gatewayOrderId,
      gatewayPaymentId: params.gatewayPaymentId,
      gatewaySignature: params.gatewaySignature,
      expectedAmountPaise: payment.amountPaise,
      expectedCurrency: 'INR',
    });

    if (!verification.verified) {
      await this.repository.updateSubscriptionPayment(payment.id, {
        status: 'FAILED',
        gatewayPaymentId: params.gatewayPaymentId,
        failureReason: verification.failureReason ?? 'Checkout signature verification failed.',
      });
      await this.repository.createAuditLog({
        actorUserId: payment.userId,
        action: 'SUBSCRIPTION_PAYMENT_VERIFICATION_FAILED',
        resourceType: 'subscription_payment',
        resourceId: payment.id,
        ipAddress: params.ipAddress ?? 'unknown',
        outcome: 'DENIED',
        metadata: {
          gatewayOrderId: params.gatewayOrderId,
          reason: verification.failureReason,
        },
      });
      throw new HttpApiError(
        400,
        'INVALID_CHECKOUT_SIGNATURE',
        verification.failureReason ?? 'Payment signature verification failed.',
      );
    }

    if (verification.amountPaise !== null && verification.amountPaise !== payment.amountPaise) {
      throw new HttpApiError(
        400,
        'PAYMENT_AMOUNT_MISMATCH',
        'Verified payment amount does not match server subscription pricing.',
      );
    }

    return this.repository.withTransaction(async (tx) => {
      const outcome = await this.activateSubscriptionTransactional(tx, {
        payment,
        gatewayPaymentId: params.gatewayPaymentId,
        gatewaySignature: params.gatewaySignature,
      });

      await tx.createAuditLog({
        actorUserId: payment.userId,
        action: 'SUBSCRIPTION_ACTIVATED_BY_PAYMENT',
        resourceType: 'user_subscription',
        resourceId: outcome.subscription.id,
        ipAddress: params.ipAddress ?? 'unknown',
        outcome: 'SUCCESS',
        metadata: {
          paymentId: outcome.payment.id,
          invoiceNumber: outcome.invoice.invoiceNumber,
          billingCycle: payment.billingCycle,
          amountPaise: payment.amountPaise,
          expiresAt: outcome.subscription.expiresAt,
        },
      });

      return {
        verified: true,
        payment: outcome.payment,
        subscription: outcome.subscription,
        invoice: outcome.invoice,
      };
    });
  }

  async activateSubscriptionTransactional(
    tx: PersistenceRepository,
    params: {
      payment: SubscriptionPaymentEntity;
      gatewayPaymentId: string;
      gatewaySignature?: string | null;
      gatewaySubscriptionRef?: string | null;
    },
  ): Promise<{
    payment: SubscriptionPaymentEntity;
    subscription: UserSubscriptionEntity;
    invoice: SubscriptionInvoiceEntity;
  }> {
    const now = new Date();
    const existingSub = await tx.getSubscriptionByUserId(params.payment.userId);
    const existingExpiryMs = existingSub?.expiresAt ? Date.parse(existingSub.expiresAt) : NaN;
    const renewalBase =
      existingSub &&
      existingSub.tier === 'PAID' &&
      (existingSub.status === 'ACTIVE' || existingSub.status === 'CANCELLED') &&
      Number.isFinite(existingExpiryMs) &&
      existingExpiryMs > now.getTime()
        ? new Date(existingExpiryMs)
        : now;

    const newExpiresAt = addBillingPeriod(renewalBase, params.payment.billingCycle);

    const subscription = await tx.upsertUserSubscription(params.payment.userId, {
      tier: 'PAID',
      planCode: params.payment.planCode || resolvePlanCode(params.payment.billingCycle),
      status: 'ACTIVE',
      billingCycle: params.payment.billingCycle,
      expiresAt: newExpiresAt.toISOString(),
      autoRenew: true,
      gatewayProvider: params.payment.gatewayProvider,
      gatewaySubscriptionRef:
        params.gatewaySubscriptionRef ?? existingSub?.gatewaySubscriptionRef ?? null,
      cancelledAt: null,
    });

    const updatedPayment = await tx.updateSubscriptionPayment(params.payment.id, {
      subscriptionId: subscription.id,
      status: 'CAPTURED',
      gatewayPaymentId: params.gatewayPaymentId,
      gatewaySubscriptionRef:
        params.gatewaySubscriptionRef ?? params.payment.gatewaySubscriptionRef,
      failureReason: null,
      metadata: {
        ...params.payment.metadata,
        ...(params.gatewaySignature ? { signatureVerified: true } : {}),
      },
      paidAt: params.payment.paidAt ?? now.toISOString(),
    });

    const invoice = await tx.createSubscriptionInvoiceIfNew({
      invoiceNumber: buildInvoiceNumber(params.payment.id),
      paymentId: params.payment.id,
      userId: params.payment.userId,
      planCode: params.payment.planCode || resolvePlanCode(params.payment.billingCycle),
      billingCycle: params.payment.billingCycle,
      subtotalInr: params.payment.amountInr,
      taxInr: '0.00',
      totalInr: params.payment.amountInr,
      status: 'ISSUED',
    });

    return {
      payment: updatedPayment ?? params.payment,
      subscription,
      invoice,
    };
  }

  async reconcileWebhookEvent(
    tx: PersistenceRepository,
    event: VerifiedWebhookEvent,
  ): Promise<{ actionTaken: string; affectedUserId: string | null }> {
    const payment =
      (event.gatewayOrderId
        ? await tx.findSubscriptionPaymentByGatewayOrderId(event.providerId, event.gatewayOrderId)
        : null) ??
      (event.gatewayPaymentId
        ? await tx.findSubscriptionPaymentByGatewayPaymentId(
            event.providerId,
            event.gatewayPaymentId,
          )
        : null);

    if (
      event.normalizedType === 'PAYMENT_CAPTURED' ||
      event.normalizedType === 'SUBSCRIPTION_CHARGED'
    ) {
      if (!payment) {
        return { actionTaken: 'UNMATCHED_PAYMENT_RECORD', affectedUserId: null };
      }

      if (event.currency && event.currency !== 'INR') {
        throw new PaymentGatewayError('INVALID_CURRENCY', 'Webhook currency mismatch; expected INR.');
      }
      if (event.amountPaise !== null && event.amountPaise !== payment.amountPaise) {
        throw new PaymentGatewayError(
          'INVALID_PAYMENT_AMOUNT',
          'Webhook amount does not match server checkout order amount.',
        );
      }

      if (payment.status === 'CAPTURED' || payment.status === 'SUCCEEDED') {
        return { actionTaken: 'ALREADY_CAPTURED', affectedUserId: payment.userId };
      }

      await this.activateSubscriptionTransactional(tx, {
        payment,
        gatewayPaymentId:
          event.gatewayPaymentId ?? payment.gatewayPaymentId ?? `wh_${event.eventId}`,
        gatewaySubscriptionRef: event.gatewaySubscriptionRef,
      });

      await tx.createAuditLog({
        actorUserId: payment.userId,
        action: 'SUBSCRIPTION_ACTIVATED_BY_WEBHOOK',
        resourceType: 'subscription_payment',
        resourceId: payment.id,
        ipAddress: 'webhook',
        outcome: 'SUCCESS',
        metadata: { eventId: event.eventId, eventType: event.eventType },
      });

      return { actionTaken: 'SUBSCRIPTION_ACTIVATED', affectedUserId: payment.userId };
    }

    if (event.normalizedType === 'PAYMENT_FAILED') {
      if (!payment) {
        return { actionTaken: 'UNMATCHED_PAYMENT_FAILURE', affectedUserId: null };
      }
      if (payment.status !== 'CAPTURED' && payment.status !== 'SUCCEEDED') {
        await tx.updateSubscriptionPayment(payment.id, {
          status: 'FAILED',
          gatewayPaymentId: event.gatewayPaymentId ?? payment.gatewayPaymentId,
          failureReason: event.failureReason ?? 'Gateway payment failed.',
        });
      }
      return { actionTaken: 'PAYMENT_FAILED_RECORDED', affectedUserId: payment.userId };
    }

    if (event.normalizedType === 'SUBSCRIPTION_CANCELLED') {
      if (!payment) {
        return { actionTaken: 'UNMATCHED_SUBSCRIPTION_CANCEL', affectedUserId: null };
      }
      const existingSub = await tx.getSubscriptionByUserId(payment.userId);
      if (existingSub && existingSub.tier === 'PAID') {
        await tx.upsertUserSubscription(payment.userId, {
          tier: existingSub.tier,
          planCode: existingSub.planCode,
          status: 'CANCELLED',
          billingCycle: existingSub.billingCycle,
          expiresAt: existingSub.expiresAt,
          autoRenew: false,
          gatewayProvider: existingSub.gatewayProvider,
          gatewaySubscriptionRef: existingSub.gatewaySubscriptionRef,
          cancelledAt: new Date().toISOString(),
        });
      }
      return { actionTaken: 'SUBSCRIPTION_CANCELLED', affectedUserId: payment.userId };
    }

    if (event.normalizedType === 'REFUND_PROCESSED') {
      if (!payment) {
        return { actionTaken: 'UNMATCHED_REFUND_EVENT', affectedUserId: null };
      }
      await tx.updateSubscriptionPayment(payment.id, {
        status: 'REFUNDED',
      });
      await tx.updateSubscriptionInvoiceStatus(payment.id, 'REFUNDED');
      return { actionTaken: 'PAYMENT_MARKED_REFUNDED', affectedUserId: payment.userId };
    }

    return { actionTaken: 'IGNORED_EVENT_TYPE', affectedUserId: null };
  }

  async cancelUserSubscription(params: {
    userId: string;
    reason?: string;
    ipAddress?: string | null;
  }): Promise<UserSubscriptionEntity> {
    this.assertDbReady();
    const existing = await this.repository.getSubscriptionByUserId(params.userId);
    if (!existing || existing.tier !== 'PAID' || existing.status === 'EXPIRED') {
      throw new HttpApiError(
        400,
        'NO_ACTIVE_PAID_SUBSCRIPTION',
        'No active Paid subscription is currently available to cancel.',
      );
    }

    if (existing.gatewaySubscriptionRef && existing.gatewayProvider) {
      const adapter = this.registry.getAdapter(existing.gatewayProvider as PaymentProviderId);
      if (adapter?.isConfigured) {
        await adapter.cancelSubscription(existing.gatewaySubscriptionRef);
      }
    }

    return this.repository.withTransaction(async (tx) => {
      const sub = await tx.upsertUserSubscription(params.userId, {
        tier: 'PAID',
        planCode: existing.planCode,
        status: 'CANCELLED',
        billingCycle: existing.billingCycle,
        expiresAt: existing.expiresAt,
        autoRenew: false,
        gatewayProvider: existing.gatewayProvider,
        gatewaySubscriptionRef: existing.gatewaySubscriptionRef,
        cancelledAt: new Date().toISOString(),
      });

      await tx.createAuditLog({
        actorUserId: params.userId,
        action: 'SUBSCRIPTION_CANCELLED_BY_USER',
        resourceType: 'user_subscription',
        resourceId: sub.id,
        ipAddress: params.ipAddress ?? 'unknown',
        outcome: 'SUCCESS',
        metadata: {
          reason: params.reason ?? 'User requested cancellation at end of billing cycle.',
          accessValidUntil: sub.expiresAt,
        },
      });
      return sub;
    });
  }

  async checkAndExpireSubscriptionIfNeeded(userId: string): Promise<UserSubscriptionEntity | null> {
    if (!this.repository.isConfigured) return null;
    const sub = await this.repository.getSubscriptionByUserId(userId);
    if (!sub) return null;
    if (
      sub.tier === 'PAID' &&
      sub.expiresAt &&
      Date.parse(sub.expiresAt) <= Date.now() &&
      sub.status !== 'EXPIRED'
    ) {
      return this.repository.upsertUserSubscription(userId, {
        tier: 'FREE',
        planCode: 'FREE',
        status: 'EXPIRED',
        billingCycle: 'NONE',
        expiresAt: sub.expiresAt,
        autoRenew: false,
        gatewayProvider: sub.gatewayProvider,
        gatewaySubscriptionRef: sub.gatewaySubscriptionRef,
        cancelledAt: sub.cancelledAt,
      });
    }
    return sub;
  }

  async issueAdminRefund(params: {
    adminUserId: string;
    paymentId: string;
    amountPaise?: number;
    reason: string;
    ipAddress?: string | null;
  }): Promise<{ refund: PaymentRefundEntity; payment: SubscriptionPaymentEntity }> {
    this.assertDbReady();
    const payment = await this.repository.getSubscriptionPaymentById(params.paymentId);
    if (!payment) {
      throw new HttpApiError(404, 'PAYMENT_NOT_FOUND', 'Subscription payment record not found.');
    }
    if ((payment.status !== 'CAPTURED' && payment.status !== 'SUCCEEDED') || !payment.gatewayPaymentId) {
      throw new HttpApiError(
        400,
        'REFUND_NOT_ALLOWED',
        'Only captured payments with a valid gateway payment ID can be refunded.',
      );
    }

    const refundAmountPaise = params.amountPaise ?? payment.amountPaise;
    if (refundAmountPaise <= 0 || refundAmountPaise > payment.amountPaise) {
      throw new HttpApiError(
        400,
        'INVALID_PAYMENT_AMOUNT',
        'Refund amount must be positive and cannot exceed the captured subscription payment.',
      );
    }

    const adapter = this.registry.getAdapter(payment.gatewayProvider as PaymentProviderId);
    if (!adapter || !adapter.isConfigured) {
      throw new HttpApiError(
        503,
        'PAYMENT_GATEWAY_NOT_CONFIGURED',
        `Gateway "${payment.gatewayProvider}" is not configured for refund processing.`,
      );
    }

    const refundReference = `ts_ref_${payment.id.slice(0, 8)}_${Date.now()}`;
    const gatewayResult = await adapter.issueRefund({
      gatewayPaymentId: payment.gatewayPaymentId,
      gatewayOrderId: payment.gatewayOrderId,
      amountPaise: refundAmountPaise,
      reason: params.reason,
      refundReference,
    });

    return this.repository.withTransaction(async (tx) => {
      const refund = await tx.createPaymentRefund({
        paymentId: payment.id,
        userId: payment.userId,
        gatewayProvider: payment.gatewayProvider,
        gatewayRefundId: gatewayResult.gatewayRefundId,
        amountInr: formatInr(gatewayResult.amountPaise),
        amountPaise: gatewayResult.amountPaise,
        reason: params.reason,
        status: gatewayResult.status,
        initiatedByUserId: params.adminUserId,
        processedAt: gatewayResult.status === 'PROCESSED' ? new Date().toISOString() : null,
      });

      const isFullRefund = gatewayResult.amountPaise >= payment.amountPaise;
      const updatedPayment = await tx.updateSubscriptionPayment(payment.id, {
        status: isFullRefund ? 'REFUNDED' : 'PARTIALLY_REFUNDED',
      });

      if (isFullRefund) {
        await tx.updateSubscriptionInvoiceStatus(payment.id, 'REFUNDED');
        const sub = await tx.getSubscriptionByUserId(payment.userId);
        if (sub && sub.tier === 'PAID') {
          await tx.upsertUserSubscription(payment.userId, {
            tier: 'FREE',
            planCode: 'FREE',
            status: 'CANCELLED',
            billingCycle: 'NONE',
            expiresAt: new Date().toISOString(),
            autoRenew: false,
            gatewayProvider: sub.gatewayProvider,
            gatewaySubscriptionRef: sub.gatewaySubscriptionRef,
            cancelledAt: new Date().toISOString(),
          });
        }
      }

      await tx.createAuditLog({
        actorUserId: params.adminUserId,
        action: 'ADMIN_PAYMENT_REFUND_ISSUED',
        resourceType: 'payment_refund',
        resourceId: refund.id,
        ipAddress: params.ipAddress ?? 'unknown',
        outcome: 'SUCCESS',
        metadata: {
          paymentId: payment.id,
          targetUserId: payment.userId,
          amountPaise: gatewayResult.amountPaise,
          reason: params.reason,
          gatewayRefundId: gatewayResult.gatewayRefundId,
        },
      });

      return { refund, payment: updatedPayment ?? payment };
    });
  }

  async listUserPayments(userId: string): Promise<SubscriptionPaymentEntity[]> {
    this.assertDbReady();
    return this.repository.listUserSubscriptionPayments(userId, 100);
  }

  async listUserInvoices(userId: string): Promise<SubscriptionInvoiceEntity[]> {
    this.assertDbReady();
    return this.repository.listUserSubscriptionInvoices(userId, 100);
  }

  async listAllPaymentsForAdmin(limit = 50): Promise<SubscriptionPaymentEntity[]> {
    this.assertDbReady();
    return this.repository.listAllSubscriptionPayments({ limit });
  }

  async listAllRefundsForAdmin(limit = 50): Promise<PaymentRefundEntity[]> {
    this.assertDbReady();
    return this.repository.listPaymentRefunds({ limit });
  }
}
