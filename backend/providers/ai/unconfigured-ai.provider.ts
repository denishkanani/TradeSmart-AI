/**
 * @fileoverview Fail-closed unconfigured AI provider used when no AI vendor credentials are set.
 * Never fabricates AI analysis or simulates model outputs.
 */

import { AiServiceError } from '../../services/ai/ai.errors';
import type {
  AiProvider,
  AiProviderHealth,
  AiStructuredGenerationRequest,
  AiStructuredGenerationResult,
} from '../../services/ai/ai.types';

export class UnconfiguredAiProvider implements AiProvider {
  readonly providerId = 'unconfigured';
  readonly displayName = 'AI Provider Not Configured';
  readonly isConfigured = false;
  readonly modelId = 'none';

  async generateStructuredJson(
    _request: AiStructuredGenerationRequest,
  ): Promise<AiStructuredGenerationResult> {
    throw new AiServiceError(
      'AI_NOT_CONFIGURED',
      'AI intelligence provider is not configured on the server. Deterministic market data remains available where configured.',
    );
  }

  async healthCheck(): Promise<AiProviderHealth> {
    return {
      providerId: this.providerId,
      displayName: this.displayName,
      configured: false,
      operational: false,
      modelId: this.modelId,
      checkedAt: new Date().toISOString(),
      message: 'AI provider is not configured on the server.',
    };
  }
}
