/**
 * @fileoverview Relational domain entity definitions mirroring the PostgreSQL schema.
 * TradeSmart AI is a non-custodial research and portfolio tracking platform (NOT a broker, bank, or wallet).
 * Monetary fields for manual cost-basis tracking and subscription billing use fixed-precision INR strings.
 */

export type UserRole = 'USER' | 'ADMIN' | 'SUPPORT';
export type AccountStatus = 'ACTIVE' | 'SUSPENDED' | 'PENDING_VERIFICATION' | 'DEACTIVATED';
export type SubscriptionTier = 'FREE' | 'PAID';
export type AccountTier = SubscriptionTier;

export type SubscriptionStatus = 'ACTIVE' | 'TRIALING' | 'PAST_DUE' | 'CANCELLED' | 'EXPIRED';
export type PaymentStatus = 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'REFUNDED';

export interface UserEntity {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  tier: SubscriptionTier;
  accountStatus: AccountStatus;
  passwordHash: string;
  isActive: boolean;
  termsAcceptedAt: string;
  emailVerifiedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SafeUserProfile {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  tier: SubscriptionTier;
  accountStatus: AccountStatus;
  emailVerifiedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RefreshSessionEntity {
  id: string;
  userId: string;
  familyId: string;
  tokenHash: string;
  expiresAt: string;
  revokedAt: string | null;
  replacedBySessionId: string | null;
  deviceLabel: string | null;
  createdAt: string;
  lastUsedAt: string;
}

export interface AuthActionTokenEntity {
  id: string;
  userId: string;
  purpose: 'EMAIL_VERIFY' | 'PASSWORD_RESET';
  tokenHash: string;
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
}

/**
 * Subscription lifecycle record — strictly for platform software access, NEVER investment custody.
 */
export interface UserSubscriptionEntity {
  id: string;
  userId: string;
  tier: SubscriptionTier;
  planCode: string;
  status: SubscriptionStatus;
  billingCycle: 'NONE' | 'MONTHLY' | 'ANNUAL';
  startedAt: string;
  expiresAt: string | null;
  cancelledAt: string | null;
  autoRenew: boolean;
  gatewayProvider: string;
  gatewaySubscriptionRef: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface SubscriptionPaymentEntity {
  id: string;
  subscriptionId: string;
  userId: string;
  purpose: 'PLATFORM_SUBSCRIPTION_FEE';
  amountInr: string;
  currency: 'INR';
  status: PaymentStatus;
  gatewayProvider: string;
  gatewayPaymentId: string | null;
  createdAt: string;
  paidAt: string | null;
}

export interface SubscriptionInvoiceEntity {
  id: string;
  invoiceNumber: string;
  paymentId: string;
  userId: string;
  planCode: string;
  subtotalInr: string;
  taxInr: string;
  totalInr: string;
  currency: 'INR';
  issuedAt: string;
  status: 'ISSUED' | 'VOID' | 'REFUNDED';
}

/**
 * Manual portfolio tracking container (no wallet, no cash deposits, no order execution).
 */
export interface PortfolioTrackerEntity {
  id: string;
  userId: string;
  name: string;
  currency: 'INR';
  trackingMode: 'MANUAL_HOLDINGS_ONLY';
  createdAt: string;
  updatedAt: string;
}

export interface TrackedHoldingEntity {
  id: string;
  portfolioId: string;
  exchange: 'NSE' | 'BSE';
  symbol: string;
  quantity: number;
  averagePurchasePriceInr: string;
  purchaseDate: string; // ISO date YYYY-MM-DD
  sector: string;
  notes: string;
  createdAt?: string;
  updatedAt: string;
}

export interface WatchlistEntity {
  id: string;
  userId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface WatchlistItemEntity {
  id: string;
  watchlistId: string;
  symbol: string;
  exchange: 'NSE' | 'BSE';
  createdAt: string;
}

export interface AlertRuleEntity {
  id: string;
  userId: string;
  symbol: string;
  exchange: 'NSE' | 'BSE';
  condition: 'ABOVE_PRICE' | 'BELOW_PRICE' | 'PCT_CHANGE';
  thresholdValue: number;
  isActive: boolean;
  createdAt: string;
}

export interface AuditLogEntity {
  id: string;
  actorUserId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  ipAddress: string;
  outcome: 'SUCCESS' | 'DENIED' | 'ERROR';
  metadata: Record<string, unknown>;
  createdAt: string;
}
