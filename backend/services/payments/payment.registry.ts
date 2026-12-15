/**
 * @fileoverview Provider-independent registry resolving the configured subscription payment gateway.
 * Fails closed to UnconfiguredSubscriptionPaymentAdapter when credentials are absent.
 */

import type { AppEnvConfig } from '../../config/env';
import { CashfreePaymentAdapter } from './adapters/cashfree.adapter';
import { RazorpayPaymentAdapter, type PaymentFetchImpl } from './adapters/razorpay.adapter';
import { UnconfiguredSubscriptionPaymentAdapter } from './adapters/unconfigured-payment.adapter';
import type { PaymentGatewayAdapter } from './payment.interface';
import type { PaymentProviderHealth, PaymentProviderId } from './payment.types';

export class PaymentGatewayRegistry {
  private readonly adapters = new Map<PaymentProviderId, PaymentGatewayAdapter>();
  private readonly activeProviderId: PaymentProviderId;

  constructor(
    env: AppEnvConfig,
    options: {
      fetchImpl?: PaymentFetchImpl;
      extraAdapters?: PaymentGatewayAdapter[];
    } = {},
  ) {
    const unconfigured = new UnconfiguredSubscriptionPaymentAdapter();
    const razorpay = new RazorpayPaymentAdapter(env, { fetchImpl: options.fetchImpl });
    const cashfree = new CashfreePaymentAdapter(env, { fetchImpl: options.fetchImpl });

    this.adapters.set('unconfigured', unconfigured);
    this.adapters.set('razorpay', razorpay);
    this.adapters.set('cashfree', cashfree);

    if (options.extraAdapters) {
      for (const adapter of options.extraAdapters) {
        this.adapters.set(adapter.providerId, adapter);
      }
    }

    const desired = env.subscription.paymentGatewayProvider as PaymentProviderId;
    const candidate = this.adapters.get(desired);
    this.activeProviderId = candidate && candidate.isConfigured ? desired : 'unconfigured';
  }

  getActiveAdapter(): PaymentGatewayAdapter {
    return this.adapters.get(this.activeProviderId) ?? this.adapters.get('unconfigured')!;
  }

  getAdapter(providerId: PaymentProviderId): PaymentGatewayAdapter | null {
    return this.adapters.get(providerId) ?? null;
  }

  isConfigured(): boolean {
    return this.getActiveAdapter().isConfigured;
  }

  getActiveProviderId(): PaymentProviderId {
    return this.activeProviderId;
  }

  async getAllHealthStatuses(): Promise<PaymentProviderHealth[]> {
    const results = await Promise.all(
      Array.from(this.adapters.values()).map((adapter) => adapter.checkHealth()),
    );
    return results;
  }
}
