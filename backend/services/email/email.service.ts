/**
 * @fileoverview Honest unconfigured email adapter for Phase 4.
 * Never fakes email delivery or leaks verification/reset tokens into logs or API responses.
 */

import type { AppEnvConfig } from '../../config/env';
import {
  EmailDeliveryError,
  type EmailSendResult,
  type EmailServiceContract,
} from './email.types';

export class UnconfiguredEmailService implements EmailServiceContract {
  readonly provider: string;
  readonly isConfigured: boolean;

  constructor(env: AppEnvConfig) {
    this.provider = env.email.provider;
    this.isConfigured = env.email.configured;
  }

  async sendVerificationEmail(): Promise<EmailSendResult> {
    throw new EmailDeliveryError(
      'EMAIL_PROVIDER_NOT_CONFIGURED',
      'Outbound email provider is not configured. Configure EMAIL_PROVIDER and SMTP credentials before sending verification emails.',
    );
  }

  async sendPasswordResetEmail(): Promise<EmailSendResult> {
    throw new EmailDeliveryError(
      'EMAIL_PROVIDER_NOT_CONFIGURED',
      'Outbound email provider is not configured. Configure EMAIL_PROVIDER and SMTP credentials before sending password reset emails.',
    );
  }
}

export function createEmailService(env: AppEnvConfig): EmailServiceContract {
  // Currently only honest UnconfiguredEmailService is active unless an approved SMTP SDK adapter is added.
  return new UnconfiguredEmailService(env);
}
