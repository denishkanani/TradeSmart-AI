/**
 * @fileoverview Server-side Google GenAI (@google/genai) provider adapter.
 * Uses structured JSON output (responseMimeType + responseSchema), strict timeouts,
 * bounded exponential backoff retries, secret-safe error normalization, and telemetry headers.
 * Never imported in client/browser bundles.
 */

import { GoogleGenAI, ThinkingLevel, Type, type Schema } from '@google/genai';
import { resolveSafeGeminiModel } from '../../services/ai/ai.config';
import { AiServiceError } from '../../services/ai/ai.errors';
import type {
  AiJsonSchemaNode,
  AiProvider,
  AiProviderHealth,
  AiStructuredGenerationRequest,
  AiStructuredGenerationResult,
} from '../../services/ai/ai.types';

function mapSchemaNode(node: AiJsonSchemaNode): Schema {
  const typeMap: Record<AiJsonSchemaNode['type'], Type> = {
    OBJECT: Type.OBJECT,
    ARRAY: Type.ARRAY,
    STRING: Type.STRING,
    NUMBER: Type.NUMBER,
    INTEGER: Type.INTEGER,
    BOOLEAN: Type.BOOLEAN,
  };

  const out: Schema = {
    type: typeMap[node.type],
    ...(node.description ? { description: node.description } : {}),
    ...(node.enum ? { enum: node.enum } : {}),
    ...(node.nullable ? { nullable: true } : {}),
  };

  if (node.type === 'OBJECT' && node.properties) {
    const props: Record<string, Schema> = {};
    for (const [key, val] of Object.entries(node.properties)) {
      props[key] = mapSchemaNode(val);
    }
    out.properties = props;
    if (node.required && node.required.length > 0) {
      out.required = node.required;
    }
  }

  if (node.type === 'ARRAY' && node.items) {
    out.items = mapSchemaNode(node.items);
  }

  return out;
}

function isRetryableProviderError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message.toLowerCase() : '';
  const status =
    typeof error === 'object' && error !== null && 'status' in error
      ? Number((error as { status?: unknown }).status)
      : NaN;
  if (status === 429 || (status >= 500 && status <= 599)) return true;
  if (msg.includes('resource_exhausted') || msg.includes('unavailable') || msg.includes('deadline')) {
    return true;
  }
  return false;
}

function normalizeProviderError(error: unknown, timeoutMs: number): AiServiceError {
  if (error instanceof AiServiceError) return error;
  const msg = error instanceof Error ? error.message.toLowerCase() : '';
  const status =
    typeof error === 'object' && error !== null && 'status' in error
      ? Number((error as { status?: unknown }).status)
      : NaN;

  if (msg.includes('ai_request_timeout') || msg.includes('timed out') || msg.includes('aborted')) {
    return new AiServiceError(
      'AI_PROVIDER_TIMEOUT',
      `AI provider request exceeded timeout budget (${timeoutMs}ms).`,
    );
  }
  if (status === 429 || msg.includes('resource_exhausted') || msg.includes('quota')) {
    return new AiServiceError(
      'AI_PROVIDER_RATE_LIMITED',
      'AI provider rate limit reached. Please retry shortly.',
    );
  }
  if (status === 401 || status === 403 || msg.includes('api_key_invalid') || msg.includes('permission_denied')) {
    return new AiServiceError(
      'AI_PROVIDER_UNAVAILABLE',
      'AI provider authentication failed on the server.',
    );
  }
  return new AiServiceError(
    'AI_PROVIDER_UNAVAILABLE',
    'AI provider is temporarily unavailable. Deterministic market metrics remain accessible.',
  );
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('AI_REQUEST_TIMEOUT')), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface GoogleGenAiProviderOptions {
  apiKey: string;
  modelId?: string;
  timeoutMs?: number;
  maxRetries?: number;
}

export class GoogleGenAiProvider implements AiProvider {
  readonly providerId = 'google-genai';
  readonly displayName = 'Google Gemini (Server-Side)';
  readonly isConfigured = true;
  readonly modelId: string;

  private readonly client: GoogleGenAI;
  private readonly defaultTimeoutMs: number;
  private readonly maxRetries: number;

  constructor(options: GoogleGenAiProviderOptions) {
    if (!options.apiKey || options.apiKey.trim() === '') {
      throw new AiServiceError('AI_NOT_CONFIGURED', 'Gemini API key is required for GoogleGenAiProvider.');
    }
    this.modelId = resolveSafeGeminiModel(options.modelId);
    this.defaultTimeoutMs = options.timeoutMs ?? 20_000;
    this.maxRetries = Math.max(0, Math.min(5, options.maxRetries ?? 2));
    this.client = new GoogleGenAI({
      apiKey: options.apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }

  async generateStructuredJson(
    request: AiStructuredGenerationRequest,
  ): Promise<AiStructuredGenerationResult> {
    const timeoutMs = request.timeoutMs ?? this.defaultTimeoutMs;
    const responseSchema = mapSchemaNode(request.responseSchema);
    const startedAt = Date.now();
    let lastError: unknown = null;

    for (let attempt = 1; attempt <= this.maxRetries + 1; attempt++) {
      try {
        const response = await withTimeout(
          this.client.models.generateContent({
            model: this.modelId,
            contents: request.userPrompt,
            config: {
              systemInstruction: request.systemInstruction,
              responseMimeType: 'application/json',
              responseSchema,
              thinkingConfig: {
                thinkingLevel:
                  request.task === 'STOCK_RESEARCH_DETAILED'
                    ? ThinkingLevel.MEDIUM
                    : ThinkingLevel.LOW,
              },
            },
          }),
          timeoutMs,
        );

        const rawText = (response.text ?? '').trim();
        if (!rawText) {
          throw new AiServiceError(
            'AI_OUTPUT_INVALID_JSON',
            'AI provider returned an empty structured response.',
          );
        }

        let parsedJson: unknown;
        try {
          parsedJson = JSON.parse(rawText);
        } catch {
          throw new AiServiceError(
            'AI_OUTPUT_INVALID_JSON',
            'AI provider returned invalid JSON that failed strict parsing.',
          );
        }

        const usageMeta = response.usageMetadata;
        const promptTokens = Number(usageMeta?.promptTokenCount ?? 0);
        const completionTokens = Number(usageMeta?.candidatesTokenCount ?? 0);
        const totalTokens = Number(
          usageMeta?.totalTokenCount ?? promptTokens + completionTokens,
        );

        return {
          rawText,
          parsedJson,
          providerId: this.providerId,
          modelId: this.modelId,
          latencyMs: Date.now() - startedAt,
          usage: {
            promptTokens: Number.isFinite(promptTokens) ? promptTokens : 0,
            completionTokens: Number.isFinite(completionTokens) ? completionTokens : 0,
            totalTokens: Number.isFinite(totalTokens) ? totalTokens : 0,
          },
          attempts: attempt,
        };
      } catch (err) {
        lastError = err;
        if (err instanceof AiServiceError && err.code === 'AI_OUTPUT_INVALID_JSON') {
          throw err;
        }
        if (attempt <= this.maxRetries && isRetryableProviderError(err)) {
          const backoffMs = Math.min(2000, 250 * Math.pow(2, attempt - 1));
          await new Promise((resolve) => setTimeout(resolve, backoffMs));
          continue;
        }
        throw normalizeProviderError(err, timeoutMs);
      }
    }

    throw normalizeProviderError(lastError, timeoutMs);
  }

  async healthCheck(): Promise<AiProviderHealth> {
    return {
      providerId: this.providerId,
      displayName: this.displayName,
      configured: true,
      operational: true,
      modelId: this.modelId,
      checkedAt: new Date().toISOString(),
      message: `Server-side Google GenAI adapter ready (model: ${this.modelId}).`,
    };
  }
}
