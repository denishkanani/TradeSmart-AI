/**
 * @fileoverview Strict Phase 4 request payload validators.
 * Rejects malformed inputs, out-of-range decimal quantities, future purchase dates,
 * and prohibited brokerage/wallet/custody fields.
 */

import { HttpApiError } from '../middleware/errorHandler';
import type { SubscriptionStatus, SubscriptionTier, UserRole } from '../models/entities';
import { sanitizeSymbolInput } from './common.schema';

const PROHIBITED_CUSTODY_KEYS = new Set([
  'walletBalance',
  'wallet_balance',
  'cashBalance',
  'cash_balance',
  'depositAmount',
  'withdrawalAmount',
  'orderType',
  'executeTrade',
  'brokerAccountId',
  'dematAccountNumber',
]);

function assertRecord(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpApiError(400, 'INVALID_REQUEST_BODY', 'Request body must be a JSON object.');
  }
  const obj = body as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (PROHIBITED_CUSTODY_KEYS.has(key)) {
      throw new HttpApiError(
        400,
        'NON_CUSTODIAL_POLICY_VIOLATION',
        `Field "${key}" is prohibited. TradeSmart AI is a non-custodial tracking platform and does not support wallets, cash deposits, or trade orders.`,
      );
    }
  }
  return obj;
}

export function parseLabelName(raw: unknown, fieldName: string): string {
  if (typeof raw !== 'string') {
    throw new HttpApiError(400, 'VALIDATION_ERROR', `${fieldName} must be a non-empty string.`);
  }
  const trimmed = raw.trim();
  if (trimmed.length < 2 || trimmed.length > 100) {
    throw new HttpApiError(400, 'VALIDATION_ERROR', `${fieldName} must be between 2 and 100 characters.`);
  }
  return trimmed;
}

export function parseExchangeCode(raw: unknown): 'NSE' | 'BSE' {
  if (typeof raw !== 'string') {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'Exchange must be NSE or BSE.');
  }
  const normalized = raw.trim().toUpperCase();
  if (normalized !== 'NSE' && normalized !== 'BSE') {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'Exchange must be NSE or BSE.');
  }
  return normalized;
}

export function parseStockSymbol(raw: unknown): {
  symbol: string;
  formatValidated: true;
  exchangeListingVerified: false;
} {
  if (typeof raw !== 'string') {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'Stock symbol must be a string.');
  }
  try {
    const symbol = sanitizeSymbolInput(raw);
    return {
      symbol,
      formatValidated: true,
      exchangeListingVerified: false,
    };
  } catch (error) {
    throw new HttpApiError(
      400,
      'INVALID_SYMBOL_FORMAT',
      error instanceof Error ? error.message : 'Invalid NSE/BSE stock symbol format.',
    );
  }
}

export function parseRegisterBody(body: unknown): {
  fullName: string;
  email: string;
  password: string;
  acceptedTerms: boolean;
} {
  const obj = assertRecord(body);
  if (typeof obj.email !== 'string' || typeof obj.password !== 'string') {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'Full name, email, password, and terms acceptance are required.');
  }
  return {
    fullName: typeof obj.fullName === 'string' ? obj.fullName : '',
    email: obj.email,
    password: obj.password,
    acceptedTerms: obj.acceptedTerms === true,
  };
}

export function parseLoginBody(body: unknown): { email: string; password: string } {
  const obj = assertRecord(body);
  if (typeof obj.email !== 'string' || typeof obj.password !== 'string') {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'Email and password are required.');
  }
  return { email: obj.email, password: obj.password };
}

export function parseProfilePatchBody(body: unknown): { fullName: string } {
  const obj = assertRecord(body);
  if ('role' in obj || 'tier' in obj || 'accountStatus' in obj || 'subscription' in obj) {
    throw new HttpApiError(
      403,
      'ROLE_OR_TIER_MODIFICATION_FORBIDDEN',
      'Users cannot self-assign roles, account statuses, or subscription tiers.',
    );
  }
  return {
    fullName: parseLabelName(obj.fullName, 'Full name'),
  };
}

function validatePurchaseDate(rawDate: unknown): string {
  if (typeof rawDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(rawDate.trim())) {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'purchaseDate must be in YYYY-MM-DD format.');
  }
  const normalized = rawDate.trim();
  const parsed = new Date(`${normalized}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== normalized) {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'purchaseDate is not a valid calendar date.');
  }
  const todayIso = new Date().toISOString().slice(0, 10);
  if (normalized > todayIso) {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'purchaseDate cannot be in the future.');
  }
  return normalized;
}

function parsePositiveQuantity(rawQty: unknown): number {
  const qty = typeof rawQty === 'string' ? Number(rawQty.trim()) : rawQty;
  if (typeof qty !== 'number' || !Number.isFinite(qty) || qty <= 0 || qty > 1_000_000_000) {
    throw new HttpApiError(
      400,
      'VALIDATION_ERROR',
      'quantity must be a positive finite number up to 1,000,000,000.',
    );
  }
  return Number(qty.toFixed(4));
}

function parsePositivePriceInr(rawPrice: unknown): string {
  const price = typeof rawPrice === 'string' ? Number(rawPrice.trim()) : rawPrice;
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0 || price > 10_000_000) {
    throw new HttpApiError(
      400,
      'VALIDATION_ERROR',
      'averagePurchasePriceInr must be a positive INR value up to 10,000,000.',
    );
  }
  return price.toFixed(2);
}

export function parseCreateHoldingBody(body: unknown): {
  exchange: 'NSE' | 'BSE';
  symbol: string;
  quantity: number;
  averagePurchasePriceInr: string;
  purchaseDate: string;
  sector: string;
  notes: string;
} {
  const obj = assertRecord(body);
  const exchange = parseExchangeCode(obj.exchange);
  const { symbol } = parseStockSymbol(obj.symbol);
  const quantity = parsePositiveQuantity(obj.quantity);
  const averagePurchasePriceInr = parsePositivePriceInr(obj.averagePurchasePriceInr);
  const purchaseDate = validatePurchaseDate(obj.purchaseDate);

  const sector =
    obj.sector === undefined
      ? 'Unclassified'
      : typeof obj.sector === 'string' && obj.sector.trim().length > 0 && obj.sector.trim().length <= 80
        ? obj.sector.trim()
        : (() => {
            throw new HttpApiError(400, 'VALIDATION_ERROR', 'sector must be between 1 and 80 characters.');
          })();

  const notes =
    obj.notes === undefined
      ? ''
      : typeof obj.notes === 'string' && obj.notes.trim().length <= 500
        ? obj.notes.trim()
        : (() => {
            throw new HttpApiError(400, 'VALIDATION_ERROR', 'notes must be 500 characters or fewer.');
          })();

  return {
    exchange,
    symbol,
    quantity,
    averagePurchasePriceInr,
    purchaseDate,
    sector,
    notes,
  };
}

export function parseUpdateHoldingBody(body: unknown): {
  quantity?: number;
  averagePurchasePriceInr?: string;
  purchaseDate?: string;
  sector?: string;
  notes?: string;
} {
  const obj = assertRecord(body);
  const patch: {
    quantity?: number;
    averagePurchasePriceInr?: string;
    purchaseDate?: string;
    sector?: string;
    notes?: string;
  } = {};

  if (obj.quantity !== undefined) patch.quantity = parsePositiveQuantity(obj.quantity);
  if (obj.averagePurchasePriceInr !== undefined) {
    patch.averagePurchasePriceInr = parsePositivePriceInr(obj.averagePurchasePriceInr);
  }
  if (obj.purchaseDate !== undefined) patch.purchaseDate = validatePurchaseDate(obj.purchaseDate);
  if (obj.sector !== undefined) {
    if (typeof obj.sector !== 'string' || obj.sector.trim().length === 0 || obj.sector.trim().length > 80) {
      throw new HttpApiError(400, 'VALIDATION_ERROR', 'sector must be between 1 and 80 characters.');
    }
    patch.sector = obj.sector.trim();
  }
  if (obj.notes !== undefined) {
    if (typeof obj.notes !== 'string' || obj.notes.trim().length > 500) {
      throw new HttpApiError(400, 'VALIDATION_ERROR', 'notes must be 500 characters or fewer.');
    }
    patch.notes = obj.notes.trim();
  }

  if (Object.keys(patch).length === 0) {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'Provide at least one holding field to update.');
  }
  return patch;
}

export function parseAdminRoleBody(body: unknown): { role: UserRole } {
  const obj = assertRecord(body);
  if (obj.role !== 'USER' && obj.role !== 'ADMIN' && obj.role !== 'SUPPORT') {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'role must be USER, ADMIN, or SUPPORT.');
  }
  return { role: obj.role };
}

export function parseAdminSubscriptionBody(body: unknown): {
  tier: SubscriptionTier;
  planCode: string;
  status: SubscriptionStatus;
  billingCycle: 'NONE' | 'MONTHLY' | 'ANNUAL';
  expiresAt: string | null;
} {
  const obj = assertRecord(body);
  if (obj.tier !== 'FREE' && obj.tier !== 'PAID') {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'tier must be FREE or PAID.');
  }
  const status = obj.status ?? 'ACTIVE';
  if (
    status !== 'ACTIVE' &&
    status !== 'TRIALING' &&
    status !== 'PAST_DUE' &&
    status !== 'CANCELLED' &&
    status !== 'EXPIRED'
  ) {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'Invalid subscription status.');
  }
  const billingCycle = obj.billingCycle ?? (obj.tier === 'FREE' ? 'NONE' : 'MONTHLY');
  if (billingCycle !== 'NONE' && billingCycle !== 'MONTHLY' && billingCycle !== 'ANNUAL') {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'billingCycle must be NONE, MONTHLY, or ANNUAL.');
  }

  const planCode =
    typeof obj.planCode === 'string' && obj.planCode.trim().length > 0
      ? obj.planCode.trim()
      : obj.tier === 'PAID'
        ? 'tradesmart-pro'
        : 'tradesmart-free';

  let expiresAt: string | null = null;
  if (obj.expiresAt !== undefined && obj.expiresAt !== null) {
    if (typeof obj.expiresAt !== 'string' || Number.isNaN(Date.parse(obj.expiresAt))) {
      throw new HttpApiError(400, 'VALIDATION_ERROR', 'expiresAt must be a valid ISO-8601 timestamp or null.');
    }
    expiresAt = new Date(obj.expiresAt).toISOString();
  }

  return {
    tier: obj.tier,
    planCode,
    status,
    billingCycle,
    expiresAt,
  };
}
