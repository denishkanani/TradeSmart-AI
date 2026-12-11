/**
 * @fileoverview Email delivery abstraction contract for password resets and email verification.
 */

export interface EmailSendResult {
  delivered: boolean;
  provider: string;
  messageId: string | null;
}

export interface EmailServiceContract {
  readonly provider: string;
  readonly isConfigured: boolean;

  sendVerificationEmail(input: {
    toEmail: string;
    fullName: string;
    verificationUrl: string;
  }): Promise<EmailSendResult>;

  sendPasswordResetEmail(input: {
    toEmail: string;
    fullName: string;
    resetUrl: string;
    expiresInMinutes: number;
  }): Promise<EmailSendResult>;
}

export class EmailDeliveryError extends Error {
  constructor(
    public readonly code: 'EMAIL_PROVIDER_NOT_CONFIGURED' | 'EMAIL_DELIVERY_FAILED',
    message: string,
  ) {
    super(message);
    this.name = 'EmailDeliveryError';
  }
}
