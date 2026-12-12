/**
 * @fileoverview WhatsApp Template Registry & Strict Approval Validation Service (Phase 11).
 *
 * Critical safeguards:
 * - Default informational templates start strictly in `CONFIGURED` status (never `APPROVED`).
 * - Never treats `CONFIGURED` or `SUBMITTED` as `APPROVED`.
 * - Rejects unapproved, rejected, or disabled templates before dispatch.
 * - Rejects templates or parameters containing prohibited Buy/Sell orders or profit guarantees.
 */

import type { PersistenceRepository } from '../../db/repository.types';
import { HttpApiError } from '../../middleware/errorHandler';
import type {
  TemplateApprovalStatus,
  WhatsAppTemplateRegistryEntity,
} from '../../models/entities';
import type { WhatsAppTemplateView } from './notification.types';

const PROHIBITED_TEMPLATE_CONTENT_PATTERNS: RegExp[] = [
  /\bguaranteed\s+(returns?|profits?|gains?)\b/i,
  /\bsure\s+shot\b/i,
  /\bbuy\s+now\b/i,
  /\bsell\s+now\b/i,
  /\bexecute\s+(trade|order)\b/i,
  /\b(otp|mpin|cvv|netbanking|brokerage\s+password)\b/i,
];

export interface DefaultWhatsAppTemplateSeed {
  templateId: string;
  templateName: string;
  language: string;
  category: string;
  approvalStatus: TemplateApprovalStatus;
  templateVersion: string;
  variableSchema: {
    parameters: Array<{ index: number; name: string; maxLength: number }>;
  };
  bodyPreview: string;
  providerTemplateRef: string | null;
}

export const DEFAULT_INFORMATIONAL_TEMPLATES: DefaultWhatsAppTemplateSeed[] = [
  {
    templateId: 'daily_market_brief',
    templateName: 'tradesmart_daily_market_brief',
    language: 'en',
    category: 'UTILITY',
    approvalStatus: 'CONFIGURED',
    templateVersion: '1.0.0',
    variableSchema: {
      parameters: [
        { index: 1, name: 'reportLabelAndDateIst', maxLength: 80 },
        { index: 2, name: 'benchmarkSummary', maxLength: 240 },
        { index: 3, name: 'breadthAndFreshnessNote', maxLength: 240 },
      ],
    },
    bodyPreview:
      'TradeSmart AI Research Brief ({{1}}): {{2}}. {{3}}. Informational summary only — not investment advice. Reply STOP to opt out.',
    providerTemplateRef: null,
  },
  {
    templateId: 'portfolio_alert_notice',
    templateName: 'tradesmart_portfolio_alert_notice',
    language: 'en',
    category: 'UTILITY',
    approvalStatus: 'CONFIGURED',
    templateVersion: '1.0.0',
    variableSchema: {
      parameters: [
        { index: 1, name: 'portfolioName', maxLength: 80 },
        { index: 2, name: 'instrumentOrMetric', maxLength: 100 },
        { index: 3, name: 'observedVsThreshold', maxLength: 220 },
      ],
    },
    bodyPreview:
      'TradeSmart AI Portfolio Notice ({{1}}): {{2}} triggered threshold check ({{3}}). Manual tracking alert only — no trades executed. Reply STOP to opt out.',
    providerTemplateRef: null,
  },
  {
    templateId: 'risk_threshold_notice',
    templateName: 'tradesmart_risk_threshold_notice',
    language: 'en',
    category: 'UTILITY',
    approvalStatus: 'CONFIGURED',
    templateVersion: '1.0.0',
    variableSchema: {
      parameters: [
        { index: 1, name: 'scopeSymbol', maxLength: 80 },
        { index: 2, name: 'riskMetricSummary', maxLength: 240 },
      ],
    },
    bodyPreview:
      'TradeSmart AI Risk Observation ({{1}}): {{2}}. Quantitative research notice only — not investment advice. Reply STOP to opt out.',
    providerTemplateRef: null,
  },
  {
    templateId: 'whatsapp_optin_welcome',
    templateName: 'tradesmart_whatsapp_optin_welcome',
    language: 'en',
    category: 'UTILITY',
    approvalStatus: 'CONFIGURED',
    templateVersion: '1.0.0',
    variableSchema: {
      parameters: [
        { index: 1, name: 'recipientLabel', maxLength: 60 },
        { index: 2, name: 'enabledCategories', maxLength: 180 },
      ],
    },
    bodyPreview:
      'Hello {{1}}, you have opted in to TradeSmart AI informational WhatsApp alerts for: {{2}}. No trade execution or advisory recommendations. Reply STOP anytime to opt out.',
    providerTemplateRef: null,
  },
];

export function assertSafeTemplateText(text: string, contextLabel: string): void {
  for (const pattern of PROHIBITED_TEMPLATE_CONTENT_PATTERNS) {
    if (pattern.test(text)) {
      throw new HttpApiError(
        400,
        'TEMPLATE_POLICY_VIOLATION',
        `${contextLabel} contains prohibited advisory, execution, or credential-collection phrasing.`,
      );
    }
  }
}

export class WhatsAppTemplateService {
  private seeded = false;

  constructor(private readonly repository: PersistenceRepository) {}

  toView(entity: WhatsAppTemplateRegistryEntity): WhatsAppTemplateView {
    return {
      id: entity.id,
      templateId: entity.templateId,
      templateName: entity.templateName,
      language: entity.language,
      category: entity.category,
      approvalStatus: entity.approvalStatus,
      approvedForDispatch: entity.approvalStatus === 'APPROVED',
      templateVersion: entity.templateVersion,
      variableSchema: entity.variableSchema,
      bodyPreview: entity.bodyPreview,
      providerTemplateRef: entity.providerTemplateRef,
      updatedAt: entity.updatedAt,
    };
  }

  async ensureDefaultTemplatesSeeded(): Promise<void> {
    if (!this.repository.isConfigured || this.seeded) return;
    const existing = await this.repository.listWhatsAppTemplates();
    const existingIds = new Set(existing.map((t) => `${t.templateId}:${t.language}`));
    for (const seed of DEFAULT_INFORMATIONAL_TEMPLATES) {
      if (!existingIds.has(`${seed.templateId}:${seed.language}`)) {
        await this.repository.upsertWhatsAppTemplate(seed);
      }
    }
    this.seeded = true;
  }

  async listTemplates(): Promise<WhatsAppTemplateView[]> {
    if (!this.repository.isConfigured) {
      const nowIso = new Date().toISOString();
      return DEFAULT_INFORMATIONAL_TEMPLATES.map((seed) => ({
        id: `unconfigured-${seed.templateId}`,
        templateId: seed.templateId,
        templateName: seed.templateName,
        language: seed.language,
        category: seed.category,
        approvalStatus: seed.approvalStatus,
        approvedForDispatch: false,
        templateVersion: seed.templateVersion,
        variableSchema: seed.variableSchema,
        bodyPreview: seed.bodyPreview,
        providerTemplateRef: seed.providerTemplateRef,
        updatedAt: nowIso,
      }));
    }

    await this.ensureDefaultTemplatesSeeded();
    const rows = await this.repository.listWhatsAppTemplates();
    return rows.map((row) => this.toView(row));
  }

  async upsertTemplate(input: {
    templateId: string;
    templateName: string;
    language: string;
    category: string;
    approvalStatus: TemplateApprovalStatus;
    templateVersion: string;
    variableSchema: Record<string, unknown>;
    bodyPreview: string;
    providerTemplateRef: string | null;
  }): Promise<WhatsAppTemplateView> {
    assertSafeTemplateText(input.bodyPreview, 'Template body');
    const saved = await this.repository.upsertWhatsAppTemplate(input);
    return this.toView(saved);
  }

  async validateTemplateForSend(input: {
    templateId: string;
    language?: string;
    variables: string[];
  }): Promise<WhatsAppTemplateRegistryEntity> {
    await this.ensureDefaultTemplatesSeeded();
    const lang = input.language ?? 'en';
    const template = await this.repository.getWhatsAppTemplate(input.templateId, lang);

    if (!template) {
      throw new HttpApiError(
        404,
        'WHATSAPP_TEMPLATE_NOT_FOUND',
        `WhatsApp template "${input.templateId}" (${lang}) is not registered.`,
      );
    }

    if (template.approvalStatus !== 'APPROVED') {
      throw new HttpApiError(
        400,
        'TEMPLATE_NOT_APPROVED',
        `WhatsApp template "${template.templateId}" cannot be dispatched because its status is ${template.approvalStatus} (Meta APPROVED status is strictly required).`,
        {
          templateId: template.templateId,
          approvalStatus: template.approvalStatus,
        },
      );
    }

    const paramsSchema = Array.isArray(template.variableSchema?.parameters)
      ? (template.variableSchema.parameters as Array<{ name?: string; maxLength?: number }>)
      : [];

    if (paramsSchema.length !== input.variables.length) {
      throw new HttpApiError(
        400,
        'TEMPLATE_VARIABLE_MISMATCH',
        `Template "${template.templateId}" requires ${paramsSchema.length} variable(s), received ${input.variables.length}.`,
      );
    }

    for (let i = 0; i < input.variables.length; i += 1) {
      const value = input.variables[i];
      if (typeof value !== 'string' || value.trim().length === 0) {
        throw new HttpApiError(
          400,
          'TEMPLATE_VARIABLE_INVALID',
          `Template parameter #${i + 1} must be a non-empty string.`,
        );
      }
      const maxLen = paramsSchema[i]?.maxLength ?? 512;
      if (value.length > maxLen) {
        throw new HttpApiError(
          400,
          'TEMPLATE_VARIABLE_TOO_LONG',
          `Template parameter #${i + 1} exceeds maximum length of ${maxLen} characters.`,
        );
      }
      assertSafeTemplateText(value, `Template parameter #${i + 1}`);
    }

    return template;
  }
}
