/**
 * @fileoverview Centralized AI runtime configuration, deprecated-model guard, and token/retry bounds.
 */

import type { AppEnvConfig } from '../../config/env';

const DEPRECATED_MODELS = new Set([
  'gemini-1.5-flash',
  'gemini-1.5-pro',
  'gemini-pro',
  'gemini-2.0-flash',
  'gemini-2.0-pro',
  'gemini-2.0-flash-thinking',
]);

export const DEFAULT_ACTIVE_GEMINI_MODEL = 'gemini-4-hydrogen';

export interface ResolvedAiConfig {
  provider: string;
  configured: boolean;
  modelId: string;
  timeoutMs: number;
  maxRetries: number;
  cacheTtlSeconds: number;
  maxInputTokens: number;
  maxOutputTokens: number;
}

export function resolveSafeGeminiModel(requestedModel: string | null | undefined): string {
  const clean = requestedModel?.trim();
  if (!clean || DEPRECATED_MODELS.has(clean.toLowerCase())) {
    return DEFAULT_ACTIVE_GEMINI_MODEL;
  }
  return clean;
}

export function resolveAiRuntimeConfig(env: AppEnvConfig): ResolvedAiConfig {
  const modelId = resolveSafeGeminiModel(env.ai.defaultModel || env.gemini.defaultModel);
  const configured = env.ai.provider === 'google-genai' && Boolean(env.gemini.apiKey);

  return {
    provider: configured ? 'google-genai' : 'unconfigured',
    configured,
    modelId,
    timeoutMs: env.ai.timeoutMs,
    maxRetries: env.ai.maxRetries,
    cacheTtlSeconds: env.ai.cacheTtlSeconds,
    maxInputTokens: env.ai.maxInputTokens,
    maxOutputTokens: env.ai.maxOutputTokens,
  };
}
