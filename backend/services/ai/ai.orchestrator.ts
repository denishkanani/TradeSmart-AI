/**
 * @fileoverview AI Orchestrator with freshness-aware TTL caching, in-flight request deduplication,
 * strict evidence validation, and usage logging.
 */

import type { AppEnvConfig } from '../../config/env';
import type { PersistenceRepository } from '../../db/repository.types';
import type { AiResearchType, SubscriptionTier } from '../../models/entities';
import { resolveAiRuntimeConfig } from './ai.config';
import { AiServiceError } from './ai.errors';
import { validateAiOutputAgainstEvidence } from './ai.evidence-validator';
import type {
  AiProvider,
  AiStructuredGenerationRequest,
  AiTokenUsage,
  EvidenceBundle,
} from './ai.types';

interface MemoryCacheEntry<T> {
  value: T;
  dataFingerprint: string;
  providerId: string;
  modelId: string;
  expiresAtMs: number;
  createdAt: string;
}

export interface OrchestratedAiCallResult<T> {
  data: T;
  providerId: string;
  modelId: string;
  latencyMs: number;
  usage: AiTokenUsage;
  cached: boolean;
  cacheExpiresAt: string | null;
}

export class AiOrchestrator {
  private readonly memoryCache = new Map<string, MemoryCacheEntry<unknown>>();
  private readonly inFlight = new Map<string, Promise<OrchestratedAiCallResult<unknown>>>();
  private readonly defaultTtlMs: number;
  private readonly maxCacheEntries = 200;

  constructor(
    env: AppEnvConfig,
    private readonly provider: AiProvider,
    private readonly repository: PersistenceRepository,
  ) {
    const resolved = resolveAiRuntimeConfig(env);
    this.defaultTtlMs = resolved.cacheTtlSeconds * 1000;
  }

  getProvider(): AiProvider {
    return this.provider;
  }

  clearCache(): void {
    this.memoryCache.clear();
  }

  private evictIfFull(): void {
    if (this.memoryCache.size < this.maxCacheEntries) return;
    const oldestKey = this.memoryCache.keys().next().value;
    if (oldestKey) this.memoryCache.delete(oldestKey);
  }

  private async safeLogUsage(input: {
    userId: string | null;
    subscriptionTier: SubscriptionTier;
    requestType: AiResearchType;
    providerId: string;
    modelId: string;
    usage: AiTokenUsage;
    executionTimeMs: number;
    status: 'SUCCESS' | 'CACHED' | 'UNCONFIGURED' | 'VALIDATION_FAILED' | 'TIMEOUT' | 'ERROR';
  }): Promise<void> {
    if (!this.repository.isConfigured) return;
    try {
      await this.repository.createAiUsageLog({
        userId: input.userId,
        subscriptionTier: input.subscriptionTier,
        requestType: input.requestType,
        providerId: input.providerId,
        modelId: input.modelId,
        promptTokens: input.usage.promptTokens,
        completionTokens: input.usage.completionTokens,
        totalTokens: input.usage.totalTokens,
        executionTimeMs: input.executionTimeMs,
        status: input.status,
      });
    } catch {
      // Usage logging must never break validated user responses
    }
  }

  async executeStructured<T>(params: {
    cacheKey?: string;
    bypassCache?: boolean;
    ttlMs?: number;
    request: AiStructuredGenerationRequest;
    bundle: EvidenceBundle;
    schemaValidator: (parsed: unknown) => T;
    userId: string | null;
    subscriptionTier: SubscriptionTier;
    researchType: AiResearchType;
    requireAtLeastOneEvidenceId?: boolean;
  }): Promise<OrchestratedAiCallResult<T>> {
    const nowMs = Date.now();
    const ttlMs = params.ttlMs ?? this.defaultTtlMs;

    // 1. Freshness-aware cache check (auto-invalidates if dataFingerprint changed or expired)
    if (params.cacheKey && !params.bypassCache) {
      const cached = this.memoryCache.get(params.cacheKey);
      if (
        cached &&
        cached.expiresAtMs > nowMs &&
        cached.dataFingerprint === params.bundle.dataFingerprint
      ) {
        await this.safeLogUsage({
          userId: params.userId,
          subscriptionTier: params.subscriptionTier,
          requestType: params.researchType,
          providerId: cached.providerId,
          modelId: cached.modelId,
          usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
          executionTimeMs: 0,
          status: 'CACHED',
        });
        return {
          data: cached.value as T,
          providerId: cached.providerId,
          modelId: cached.modelId,
          latencyMs: 0,
          usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
          cached: true,
          cacheExpiresAt: new Date(cached.expiresAtMs).toISOString(),
        };
      }
    }

    // 2. Fail fast when AI provider is unconfigured
    if (!this.provider.isConfigured) {
      await this.safeLogUsage({
        userId: params.userId,
        subscriptionTier: params.subscriptionTier,
        requestType: params.researchType,
        providerId: this.provider.providerId,
        modelId: this.provider.modelId,
        usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
        executionTimeMs: 0,
        status: 'UNCONFIGURED',
      });
      throw new AiServiceError(
        'AI_NOT_CONFIGURED',
        'AI intelligence provider is not configured on the server.',
      );
    }

    // 3. Duplicate in-flight request coalescing
    const flightKey = params.cacheKey
      ? `${params.cacheKey}::${params.bundle.dataFingerprint}`
      : null;
    if (flightKey && !params.bypassCache && this.inFlight.has(flightKey)) {
      const shared = (await this.inFlight.get(flightKey)!) as OrchestratedAiCallResult<T>;
      return { ...shared, cached: true };
    }

    const workPromise = (async (): Promise<OrchestratedAiCallResult<T>> => {
      const startedAt = Date.now();
      try {
        const result = await this.provider.generateStructuredJson(params.request);

        // 4a. Strict runtime JSON shape validation
        let validatedData: T;
        try {
          validatedData = params.schemaValidator(result.parsedJson);
        } catch (err) {
          await this.safeLogUsage({
            userId: params.userId,
            subscriptionTier: params.subscriptionTier,
            requestType: params.researchType,
            providerId: result.providerId,
            modelId: result.modelId,
            usage: result.usage,
            executionTimeMs: result.latencyMs,
            status: 'VALIDATION_FAILED',
          });
          throw new AiServiceError(
            'AI_SCHEMA_VIOLATION',
            err instanceof Error ? err.message : 'AI response failed strict schema validation.',
          );
        }

        // 4b. Evidence & hallucination validation
        const evidenceCheck = validateAiOutputAgainstEvidence(validatedData, params.bundle, {
          requireAtLeastOneEvidenceId: params.requireAtLeastOneEvidenceId,
        });
        if (!evidenceCheck.valid) {
          await this.safeLogUsage({
            userId: params.userId,
            subscriptionTier: params.subscriptionTier,
            requestType: params.researchType,
            providerId: result.providerId,
            modelId: result.modelId,
            usage: result.usage,
            executionTimeMs: result.latencyMs,
            status: 'VALIDATION_FAILED',
          });
          const hasSafety = evidenceCheck.violations.some(
            (v) => v.code === 'PROHIBITED_ADVISORY_LANGUAGE',
          );
          throw new AiServiceError(
            hasSafety ? 'AI_SAFETY_VIOLATION' : 'AI_EVIDENCE_VIOLATION',
            'AI response failed evidence-grounding or safety validation and was rejected.',
            { violations: evidenceCheck.violations },
          );
        }

        const expiresAtMs = Date.now() + ttlMs;
        if (params.cacheKey) {
          this.evictIfFull();
          this.memoryCache.set(params.cacheKey, {
            value: validatedData,
            dataFingerprint: params.bundle.dataFingerprint,
            providerId: result.providerId,
            modelId: result.modelId,
            expiresAtMs,
            createdAt: new Date().toISOString(),
          });
        }

        await this.safeLogUsage({
          userId: params.userId,
          subscriptionTier: params.subscriptionTier,
          requestType: params.researchType,
          providerId: result.providerId,
          modelId: result.modelId,
          usage: result.usage,
          executionTimeMs: result.latencyMs,
          status: 'SUCCESS',
        });

        return {
          data: validatedData,
          providerId: result.providerId,
          modelId: result.modelId,
          latencyMs: result.latencyMs,
          usage: result.usage,
          cached: false,
          cacheExpiresAt: params.cacheKey ? new Date(expiresAtMs).toISOString() : null,
        };
      } catch (err) {
        if (err instanceof AiServiceError) {
          if (err.code === 'AI_PROVIDER_TIMEOUT') {
            await this.safeLogUsage({
              userId: params.userId,
              subscriptionTier: params.subscriptionTier,
              requestType: params.researchType,
              providerId: this.provider.providerId,
              modelId: this.provider.modelId,
              usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
              executionTimeMs: Date.now() - startedAt,
              status: 'TIMEOUT',
            });
          } else if (
            err.code !== 'AI_SCHEMA_VIOLATION' &&
            err.code !== 'AI_EVIDENCE_VIOLATION' &&
            err.code !== 'AI_SAFETY_VIOLATION'
          ) {
            await this.safeLogUsage({
              userId: params.userId,
              subscriptionTier: params.subscriptionTier,
              requestType: params.researchType,
              providerId: this.provider.providerId,
              modelId: this.provider.modelId,
              usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
              executionTimeMs: Date.now() - startedAt,
              status: 'ERROR',
            });
          }
          throw err;
        }
        throw err;
      } finally {
        if (flightKey) {
          this.inFlight.delete(flightKey);
        }
      }
    })();

    if (flightKey) {
      this.inFlight.set(flightKey, workPromise as Promise<OrchestratedAiCallResult<unknown>>);
    }

    return workPromise;
  }
}
