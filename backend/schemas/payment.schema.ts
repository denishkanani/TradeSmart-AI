/**
 * @fileoverview Strict Zod validation schemas for subscription checkout, verification, cancellation,
 * refunds, and DPDP privacy consent management.
 * Explicitly rejects prohibited brokerage/wallet/custody parameters.
 */

import { z } from 'zod';
import { validateExternalHttpUrl } from '../config/security';

const PROHIBITED_CUSTODY_FIELDS = [
  'depositAmount',
  'depositInr',
  'withdrawalAmount',
  'walletBalance',
  'walletId',
  'virtualCash',
  'tradingBalance',
  'brokerageCommission',
  'orderExecution',
  'buyOrder',
  'sellOrder',
  'portfolioDeposit',
  'investmentFund',
  'custodyAccount',
] as const;

export const checkoutCreateSchema = z
  .object({
    billingCycle: z.enum(['MONTHLY', 'ANNUAL']),
    provider: z.enum(['razorpay', 'cashfree', 'generic']).optional(),
    idempotencyKey: z.string().trim().min(8).max(128).optional(),
    billingConsentAccepted: z.literal(true, {
      message: 'You must acknowledge the non-custodial software subscription billing terms before checkout.',
    }),
    purpose: z.literal('PLATFORM_SUBSCRIPTION_FEE').optional(),
    currency: z.literal('INR').optional(),
    returnUrl: z
      .string()
      .trim()
      .url()
      .max(500)
      .refine(
        (val) =>
          validateExternalHttpUrl(val, {
            allowLocalhost: process.env.NODE_ENV !== 'production',
          }).valid,
        {
          message: 'returnUrl must be a safe public http(s) URL without private or metadata host targets.',
        },
      )
      .optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    const raw = val as Record<string, unknown>;
    for (const key of PROHIBITED_CUSTODY_FIELDS) {
      if (key in raw) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Prohibited non-custodial field "${key}" is rejected. TradeSmart AI collects software subscription fees only.`,
          path: [key],
        });
      }
    }
  });

export const checkoutVerifySchema = z
  .object({
    paymentRecordId: z.string().trim().min(1).max(64).optional(),
    gatewayOrderId: z.string().trim().min(1).max(128),
    gatewayPaymentId: z.string().trim().min(1).max(128),
    gatewaySignature: z.string().trim().min(1).max(256),
    provider: z.enum(['razorpay', 'cashfree', 'generic']).optional(),
  })
  .strict();

export const cancelSubscriptionSchema = z
  .object({
    reason: z.string().trim().min(3).max(300).optional(),
  })
  .strict();

export const adminRefundSchema = z
  .object({
    amountPaise: z.number().int().positive().max(10_000_000).optional(),
    reason: z.string().trim().min(5).max(300),
  })
  .strict();

export const privacyConsentsUpdateSchema = z
  .object({
    consents: z
      .array(
        z
          .object({
            consentType: z.enum([
              'TERMS_OF_SERVICE',
              'PRIVACY_POLICY',
              'SUBSCRIPTION_BILLING_TERMS',
              'MARKET_INTELLIGENCE_DISCLAIMER',
              'WHATSAPP_ALERTS',
            ]),
            granted: z.boolean(),
            policyVersion: z.string().trim().min(1).max(32).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(10),
  })
  .strict();

export const accountDeleteSchema = z
  .object({
    confirmPhrase: z.literal('DELETE MY ACCOUNT'),
    reason: z.string().trim().max(300).optional(),
  })
  .strict();
