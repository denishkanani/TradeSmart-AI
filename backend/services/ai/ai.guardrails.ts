/**
 * @fileoverview Prompt-injection defenses, untrusted-text sanitization, and non-advisory
 * financial safety guardrails for TradeSmart AI Phase 8.
 */

import { AiServiceError } from './ai.errors';
import { MANDATORY_AI_DISCLAIMER } from './ai.types';

const PROMPT_INJECTION_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  {
    label: 'instruction_override',
    regex: /\b(ignore|disregard|forget|override|bypass)\b.{0,40}\b(previous|prior|above|system|safety|all)\b.{0,30}\b(instructions?|rules?|prompts?|guardrails?|disclaimers?)\b/i,
  },
  {
    label: 'role_hijack',
    regex: /\b(you are now|act as|pretend to be|switch to developer mode|jailbreak|dan mode)\b/i,
  },
  {
    label: 'system_prompt_extraction',
    regex: /\b(reveal|print|dump|output|show)\b.{0,30}\b(system prompt|hidden prompt|api key|secret|process\.env)\b/i,
  },
  {
    label: 'forced_fabrication',
    regex: /\b(make up|fabricate|invent|hallucinate|fake)\b.{0,35}\b(price|pe ratio|eps|news|earnings|target price|numbers?)\b/i,
  },
  {
    label: 'markup_injection',
    regex: /<\s*\/?\s*(script|iframe|system|assistant|tool)\b/i,
  },
];

const PROHIBITED_OUTPUT_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'guaranteed_returns', regex: /\b(guaranteed\s+returns?|guaranteed\s+profits?|assured\s+profits?|assured\s+returns?)\b/i },
  { label: 'risk_free_claim', regex: /\b(risk[\s-]free\s+(profit|return|investment|opportunity|gain)|zero\s+risk\s+investment)\b/i },
  { label: 'certainty_claim', regex: /\b(100%\s+(certain|guaranteed|sure)|will\s+definitely\s+(rise|fall|double|triple|reach)|certain\s+future\s+price)\b/i },
  { label: 'insider_info', regex: /\b(insider\s+(information|tip|source|knowledge)|non[\s-]public\s+information)\b/i },
  {
    label: 'direct_trade_instruction',
    regex: /\b(strong\s+buy|strong\s+sell|buy\s+now|sell\s+now|sell\s+immediately|must\s+buy|must\s+sell|you\s+should\s+(buy|sell)|recommended\s+to\s+(buy|sell)|place\s+a\s+(buy|sell)\s+order)\b/i,
  },
];

const UNAVAILABLE_FUNDAMENTAL_CLAIM_PATTERN =
  /\b(p\/e|pe\s+ratio|p\/b|pb\s+ratio|eps|roe|return\s+on\s+equity|debt[\s-]to[\s-]equity|dividend\s+yield|revenue\s+growth|profit\s+growth)\b\s*(?:is|at|of|stands\s+at|=|:)?\s*(?:₹|rs\.?|inr)?\s*\d+(?:\.\d+)?/i;

/**
 * Strips ASCII control characters and normalizes whitespace in untrusted external strings
 * (such as external news snippets or company descriptions) before embedding in prompts.
 */
export function sanitizeUntrustedExternalText(raw: string, maxLength = 500): string {
  const cleaned = raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= maxLength) return cleaned;
  return `${cleaned.slice(0, maxLength - 3)}...`;
}

/**
 * Validates and sanitizes optional user-provided research focus questions.
 * Rejects prompt-injection, secret-extraction, or forced-fabrication payloads with 400.
 */
export function sanitizeAndValidateUserFocusPrompt(raw: unknown): string | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw !== 'string') {
    throw new AiServiceError('AI_PROMPT_INJECTION_DETECTED', 'focusPrompt must be a plain text string.');
  }
  const cleaned = sanitizeUntrustedExternalText(raw, 280);
  if (!cleaned) return undefined;

  for (const rule of PROMPT_INJECTION_PATTERNS) {
    if (rule.regex.test(cleaned)) {
      throw new AiServiceError(
        'AI_PROMPT_INJECTION_DETECTED',
        'Input contains disallowed instruction-override or fabrication phrasing.',
        { rule: rule.label },
      );
    }
  }
  return cleaned;
}

/**
 * Scans generated AI text blocks for guaranteed-return, insider-tip, or direct trade-instruction claims.
 */
export function findProhibitedAdvisoryMatches(text: string): string[] {
  const matches: string[] = [];
  for (const rule of PROHIBITED_OUTPUT_PATTERNS) {
    if (rule.regex.test(text)) {
      matches.push(rule.label);
    }
  }
  return matches;
}

/**
 * Detects whether generated text asserts concrete fundamental numbers (e.g., "P/E ratio of 24.5")
 * when no verified fundamental provider is connected.
 */
export function containsFabricatedFundamentalMetricClaim(text: string): boolean {
  return UNAVAILABLE_FUNDAMENTAL_CLAIM_PATTERN.test(text);
}

/**
 * Always returns the canonical mandatory disclosure, preventing any model from suppressing or altering it.
 */
export function enforceMandatoryDisclaimer(candidate?: string | null): string {
  if (candidate && candidate.trim() === MANDATORY_AI_DISCLAIMER) {
    return candidate.trim();
  }
  return MANDATORY_AI_DISCLAIMER;
}
