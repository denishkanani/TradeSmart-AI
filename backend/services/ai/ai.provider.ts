/**
 * @fileoverview AI Provider factory selecting the active configured server-side adapter
 * or fail-closed UnconfiguredAiProvider.
 */

import type { AppEnvConfig } from '../../config/env';
import { GoogleGenAiProvider } from '../../providers/ai/google-genai.provider';
import { UnconfiguredAiProvider } from '../../providers/ai/unconfigured-ai.provider';
import { resolveAiRuntimeConfig } from './ai.config';
import type { AiProvider } from './ai.types';

export function createAiProvider(env: AppEnvConfig, override?: AiProvider): AiProvider {
  if (override) return override;

  const resolved = resolveAiRuntimeConfig(env);
  if (resolved.configured && resolved.provider === 'google-genai' && env.gemini.apiKey) {
    return new GoogleGenAiProvider({
      apiKey: env.gemini.apiKey,
      modelId: resolved.modelId,
      timeoutMs: resolved.timeoutMs,
      maxRetries: resolved.maxRetries,
    });
  }

  return new UnconfiguredAiProvider();
}
