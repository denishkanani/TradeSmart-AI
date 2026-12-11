/**
 * @fileoverview Strict Evidence & Hallucination Validator for Phase 8 AI outputs.
 * Rejects unknown evidenceIds, unsupported numerical claims, unknown ticker symbols,
 * future timestamps, fabricated fundamental metrics, and prohibited advisory/guarantee language.
 */

import {
  containsFabricatedFundamentalMetricClaim,
  findProhibitedAdvisoryMatches,
} from './ai.guardrails';
import type {
  EvidenceBundle,
  EvidenceValidationResult,
  EvidenceValidationViolation,
} from './ai.types';

/**
 * Fixed methodological indicator/period constants that are universally valid in technical narration
 * (e.g., "RSI 14", "SMA 20/50/200", "52-week", "30/70 oversold/overbought", "20-day", "2 sigma").
 */
const STANDARD_METHODOLOGY_NUMBERS = new Set<number>([
  0, 1, 2, 3, 5, 7, 9, 10, 12, 14, 15, 20, 22, 26, 30, 50, 52, 60, 70, 80, 90, 100, 130, 200, 252,
]);

function extractClaimedNumbers(text: string): number[] {
  // Strip ISO dates (YYYY-MM-DD) and timestamps (HH:MM:SS) and EV-... IDs before checking financial numbers
  const scrubbed = text
    .replace(/\b20\d{2}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?)?\b/g, ' ')
    .replace(/\bEV-[A-Z0-9_-]+\b/g, ' ')
    .replace(/\b(?:SMA|EMA|RSI|MACD|BB|NIFTY|SENSEX)\s*[-]?\s*\d+\b/gi, ' ');

  const found: number[] = [];
  // Match currency-prefixed, percentage-suffixed, or standalone financial decimals/large figures
  const pattern = /(?:₹|INR\s*|Rs\.?\s*)?(-?\d{1,3}(?:,\d{2,3})*(?:\.\d+)?|-?\d+(?:\.\d+)?)(%?)/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(scrubbed)) !== null) {
    const rawNum = match[1].replace(/,/g, '');
    const value = Number(rawNum);
    if (!Number.isFinite(value)) continue;
    const abs = Math.abs(value);
    const hasCurrencyOrPct = match[0].includes('₹') || /INR|Rs/i.test(match[0]) || match[2] === '%';
    const hasDecimal = rawNum.includes('.');
    if (hasCurrencyOrPct || hasDecimal || abs >= 25) {
      found.push(value);
    }
  }
  return found;
}

function isNumberSupportedByPool(candidate: number, verifiedPool: number[]): boolean {
  const absCandidate = Math.abs(candidate);
  if (STANDARD_METHODOLOGY_NUMBERS.has(absCandidate)) return true;

  for (const verified of verifiedPool) {
    const absVerified = Math.abs(verified);
    const tolerance = Math.max(0.06, absVerified * 0.015);
    if (Math.abs(candidate - verified) <= tolerance || Math.abs(absCandidate - absVerified) <= tolerance) {
      return true;
    }
  }
  return false;
}

function extractExplicitExchangeInstrumentMentions(text: string): string[] {
  const found: string[] = [];
  const regex = /\b(NSE|BSE):([A-Z0-9._&-]{2,24})\b/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    found.push(`${m[1]}:${m[2]}`);
  }
  return found;
}

function extractIsoTimestamps(text: string): string[] {
  const regex = /\b20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})\b/g;
  return text.match(regex) ?? [];
}

function walkOutputStringsAndEvidenceIds(
  value: unknown,
  path: string,
  textEntries: Array<{ field: string; text: string }>,
  evidenceEntries: Array<{ field: string; id: string }>,
): void {
  if (typeof value === 'string') {
    textEntries.push({ field: path, text: value });
    return;
  }
  if (Array.isArray(value)) {
    const isEvidenceList = path.endsWith('evidenceIds') || path.endsWith('evidence_ids');
    value.forEach((item, idx) => {
      if (isEvidenceList && typeof item === 'string') {
        evidenceEntries.push({ field: `${path}[${idx}]`, id: item });
      } else {
        walkOutputStringsAndEvidenceIds(item, `${path}[${idx}]`, textEntries, evidenceEntries);
      }
    });
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      const nextPath = path ? `${path}.${key}` : key;
      walkOutputStringsAndEvidenceIds(child, nextPath, textEntries, evidenceEntries);
    }
  }
}

export function validateAiOutputAgainstEvidence(
  output: unknown,
  bundle: EvidenceBundle,
  options: { nowMs?: number; requireAtLeastOneEvidenceId?: boolean } = {},
): EvidenceValidationResult {
  const violations: EvidenceValidationViolation[] = [];
  const nowMs = options.nowMs ?? Date.now();

  if (!output || typeof output !== 'object' || Array.isArray(output)) {
    return {
      valid: false,
      violations: [
        {
          code: 'SCHEMA_MISMATCH',
          field: '$',
          message: 'AI output must be a structured JSON object.',
        },
      ],
      referencedEvidenceIds: [],
    };
  }

  const validEvidenceIdSet = new Set(bundle.items.map((item) => item.evidenceId));
  const allowedInstrumentSet = new Set(bundle.allowedInstrumentIds.map((id) => id.toUpperCase()));
  const textEntries: Array<{ field: string; text: string }> = [];
  const evidenceEntries: Array<{ field: string; id: string }> = [];

  walkOutputStringsAndEvidenceIds(output, '', textEntries, evidenceEntries);

  // 1. Validate every evidenceId exists in the verified bundle
  const referencedSet = new Set<string>();
  for (const entry of evidenceEntries) {
    if (!validEvidenceIdSet.has(entry.id)) {
      violations.push({
        code: 'UNKNOWN_EVIDENCE_ID',
        field: entry.field,
        message: `Referenced evidence ID "${entry.id}" does not exist in the verified evidence bundle.`,
      });
    } else {
      referencedSet.add(entry.id);
    }
  }

  if (options.requireAtLeastOneEvidenceId !== false && bundle.items.length > 0 && referencedSet.size === 0) {
    violations.push({
      code: 'UNKNOWN_EVIDENCE_ID',
      field: 'evidenceIds',
      message: 'AI output failed to cite any verified evidence reference from the evidence bundle.',
    });
  }

  // 2. Scan all narrative text fields
  for (const { field, text } of textEntries) {
    if (field.endsWith('disclaimer')) continue;

    // 2a. Prohibited advisory / guarantee language
    const banned = findProhibitedAdvisoryMatches(text);
    for (const label of banned) {
      violations.push({
        code: 'PROHIBITED_ADVISORY_LANGUAGE',
        field,
        message: `AI output contained prohibited advisory/guarantee phrasing (${label}).`,
      });
    }

    // 2b. Fabricated fundamental numbers when fundamental provider is disconnected
    if (!bundle.fundamentalProviderConnected && containsFabricatedFundamentalMetricClaim(text)) {
      violations.push({
        code: 'UNAVAILABLE_DATA_CLAIM',
        field,
        message: 'AI output asserted numerical fundamental ratios while no verified fundamental provider is connected.',
      });
    }

    // 2c. Explicit NSE:SYMBOL / BSE:SYMBOL mentions not present in the verified bundle
    const mentions = extractExplicitExchangeInstrumentMentions(text);
    for (const mention of mentions) {
      if (!allowedInstrumentSet.has(mention.toUpperCase())) {
        violations.push({
          code: 'UNKNOWN_INSTRUMENT',
          field,
          message: `AI output referenced unverified instrument identifier "${mention}".`,
        });
      }
    }

    // 2d. Future timestamps (> 5 minutes ahead of server clock)
    const timestamps = extractIsoTimestamps(text);
    for (const ts of timestamps) {
      const parsedMs = Date.parse(ts);
      if (Number.isFinite(parsedMs) && parsedMs > nowMs + 5 * 60_000) {
        violations.push({
          code: 'FUTURE_TIMESTAMP',
          field,
          message: `AI output contained a future timestamp "${ts}".`,
        });
      }
    }

    // 2e. Numerical claims must map to verified numbers in the EvidenceBundle
    const claimedNums = extractClaimedNumbers(text);
    for (const num of claimedNums) {
      if (!isNumberSupportedByPool(num, bundle.verifiedNumberPool)) {
        violations.push({
          code: 'UNSUPPORTED_NUMERIC_CLAIM',
          field,
          message: `AI output contained unsupported numerical claim "${num}" not grounded in verified market evidence.`,
        });
      }
    }
  }

  return {
    valid: violations.length === 0,
    violations,
    referencedEvidenceIds: Array.from(referencedSet),
  };
}
