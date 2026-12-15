/**
 * @fileoverview Strict request schema validation for Phase 8 AI Market Intelligence & Stock Research APIs.
 * Blocks invalid symbols, unsupported exchanges, oversized payloads, prototype-pollution keys,
 * and prohibited brokerage/custody fields.
 */

import { HttpApiError } from '../middleware/errorHandler';
import type { ScreenerExchangeScope } from '../models/entities';
import { sanitizeAndValidateUserFocusPrompt } from '../services/ai/ai.guardrails';
import type { StockResearchDepth } from '../services/ai/ai.types';
import type { Exchange } from './market.schema';

const SYMBOL_REGEX = /^[A-Z0-9._&-]{1,24}$/;
const PROHIBITED_KEYS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  'executeTrade',
  'executeOrder',
  'placeOrder',
  'walletBalance',
  'depositAmount',
  'withdrawAmount',
  'brokerApiKey',
]);

function assertSafeObject(body: unknown, label: string): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpApiError(400, 'VALIDATION_ERROR', `${label} must be a JSON object.`);
  }
  const obj = body as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (PROHIBITED_KEYS.has(key)) {
      throw new HttpApiError(
        400,
        'VALIDATION_ERROR',
        `Field "${key}" is not allowed on non-custodial research endpoints.`,
      );
    }
  }
  return obj;
}

export interface ValidatedStockResearchRequest {
  exchange: Exchange;
  symbol: string;
  depth: StockResearchDepth;
  focusPrompt?: string;
  bypassCache: boolean;
}

export function validateStockResearchRequest(body: unknown): ValidatedStockResearchRequest {
  const obj = assertSafeObject(body, 'Stock research request');

  const rawExchange = typeof obj.exchange === 'string' ? obj.exchange.trim().toUpperCase() : '';
  if (rawExchange !== 'NSE' && rawExchange !== 'BSE') {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'exchange must be "NSE" or "BSE".');
  }

  const rawSymbol = typeof obj.symbol === 'string' ? obj.symbol.trim().toUpperCase() : '';
  if (!SYMBOL_REGEX.test(rawSymbol)) {
    throw new HttpApiError(
      400,
      'VALIDATION_ERROR',
      'symbol must be a valid 1-24 character NSE/BSE ticker symbol.',
    );
  }

  const rawDepth =
    obj.depth === undefined || obj.depth === null
      ? 'BASIC'
      : typeof obj.depth === 'string'
        ? obj.depth.trim().toUpperCase()
        : '';
  if (rawDepth !== 'BASIC' && rawDepth !== 'DETAILED') {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'depth must be "BASIC" or "DETAILED".');
  }

  const focusPrompt = sanitizeAndValidateUserFocusPrompt(obj.focusPrompt ?? obj.focusQuery);
  const bypassCache = obj.bypassCache === true || obj.refresh === true;

  return {
    exchange: rawExchange,
    symbol: rawSymbol,
    depth: rawDepth,
    focusPrompt,
    bypassCache,
  };
}

export function validateExchangeScopeQuery(raw: unknown): ScreenerExchangeScope {
  if (raw === undefined || raw === null || raw === '') return 'ALL';
  if (typeof raw !== 'string') {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'exchange must be ALL, NSE, or BSE.');
  }
  const upper = raw.trim().toUpperCase();
  if (upper !== 'ALL' && upper !== 'NSE' && upper !== 'BSE') {
    throw new HttpApiError(400, 'VALIDATION_ERROR', 'exchange must be ALL, NSE, or BSE.');
  }
  return upper;
}

export function validateBoundedLimitQuery(
  raw: unknown,
  fallback: number,
  max: number,
): number {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const parsed = Number.parseInt(String(raw), 10);
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > max) {
    throw new HttpApiError(
      400,
      'VALIDATION_ERROR',
      `limit must be an integer between 1 and ${max}.`,
    );
  }
  return parsed;
}

export function validateNewsQuery(query: Record<string, unknown>): {
  exchange: Exchange | 'ALL';
  symbol?: string;
  limit: number;
} {
  const exchange = validateExchangeScopeQuery(query.exchange);
  const limit = validateBoundedLimitQuery(query.limit, 10, 20);
  let symbol: string | undefined;

  if (query.symbol !== undefined && query.symbol !== null && String(query.symbol).trim() !== '') {
    const clean = String(query.symbol).trim().toUpperCase();
    if (!SYMBOL_REGEX.test(clean)) {
      throw new HttpApiError(
        400,
        'VALIDATION_ERROR',
        'symbol must be a valid 1-24 character NSE/BSE ticker symbol.',
      );
    }
    symbol = clean;
  }

  return { exchange, symbol, limit };
}
