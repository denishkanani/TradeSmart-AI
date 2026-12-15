/**
 * @fileoverview Per-user Angel One credential management.
 *
 * This service only stores and manages encrypted credentials.
 * It does not authenticate with Angel One or start a broker feed.
 */

import type { AppEnvConfig } from '../../config/env';
import type {
  AngelOneConnectionRecord,
  PersistenceRepository,
} from '../../db/repository.types';
import { HttpApiError } from '../../middleware/errorHandler';
import {
  decryptAngelOneCredentials,
  encryptAngelOneCredentials,
} from './credential-vault.service';

export const ANGELONE_CONSENT_VERSION = 'angelone-private-connection-v1';

export interface AngelOneConnectionStatus {
  configured: boolean;
  status:
    | 'DISCONNECTED'
    | 'PENDING'
    | 'CONNECTED'
    | 'REAUTH_REQUIRED'
    | 'ERROR';
  consentVersion: string | null;
  consentGrantedAt: string | null;
  connectedAt: string | null;
  lastConnectedAt: string | null;
  lastErrorCode: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export class AngelOneConnectionService {
  constructor(
    private readonly env: AppEnvConfig,
    private readonly repository: PersistenceRepository,
  ) {}

  private assertCredentialStorageAvailable(): string {
    const config = this.env.angelOne;

    if (!config.userConnectionsEnabled || !config.credentialEncryptionKey) {
      throw new HttpApiError(
        503,
        'ANGELONE_CREDENTIAL_STORAGE_UNAVAILABLE',
        'Angel One credential storage is unavailable until server-side encryption is configured.',
      );
    }

    return config.credentialEncryptionKey;
  }

  private assertBrokerConnectionAvailable(): string {
    const encryptionKey = this.assertCredentialStorageAvailable();

    const personalLocalMode = this.env.angelOne.personalLocalMode;

    // Private, loopback-only personal use is separate from hosted
    // multi-user/commercial broker connectivity.
    if (
      !personalLocalMode &&
      !this.env.angelOne.commercialApprovalConfirmed
    ) {
      throw new HttpApiError(
        503,
        'ANGELONE_CONNECTIONS_UNAVAILABLE',
        'Angel One broker sessions require Personal Local Mode or written approval for hosted connectivity.',
      );
    }

    return encryptionKey;
  }
  async getStatus(userId: string): Promise<AngelOneConnectionStatus> {
    const connection =
      await this.repository.getAngelOneConnectionByUserId(userId);

    if (!connection) {
      return {
        configured: false,
        status: 'DISCONNECTED',
        consentVersion: null,
        consentGrantedAt: null,
        connectedAt: null,
        lastConnectedAt: null,
        lastErrorCode: null,
        createdAt: null,
        updatedAt: null,
      };
    }

    return this.toSafeStatus(connection);
  }

  async saveCredentials(
    userId: string,
    input: {
      apiKey: string;
      clientCode: string;
    },
  ): Promise<AngelOneConnectionStatus> {
    const encryptionKey = this.assertCredentialStorageAvailable();

    let encrypted: ReturnType<typeof encryptAngelOneCredentials>;

    try {
      encrypted = encryptAngelOneCredentials(input, encryptionKey);
    } catch {
      throw new HttpApiError(
        400,
        'ANGELONE_CREDENTIALS_INVALID',
        'The supplied Angel One credentials are invalid.',
      );
    }

    const now = new Date().toISOString();

    const saved = await this.repository.upsertAngelOneConnection({
      userId,
      apiKeyCiphertext: encrypted.apiKeyCiphertext,
      clientCodeCiphertext: encrypted.clientCodeCiphertext,
      encryptionVersion: encrypted.encryptionVersion,
      connectionStatus: 'PENDING',
      consentVersion: ANGELONE_CONSENT_VERSION,
      consentGrantedAt: now,
    });

    return this.toSafeStatus(saved);
  }

    async deleteCredentials(userId: string): Promise<boolean> {
    // Deletion must remain available even if the feature is disabled.
    return this.repository.deleteAngelOneConnectionByUserId(userId);
  }

  /**
   * Reserved for a future approved broker-session workflow.
   * Never expose this method through an HTTP route.
   */
  async decryptCredentialsForInternalUse(
    connection: AngelOneConnectionRecord,
  ): Promise<{ apiKey: string; clientCode: string }> {
    const encryptionKey = this.assertBrokerConnectionAvailable();

    try {
      return decryptAngelOneCredentials(
        {
          apiKeyCiphertext: connection.apiKeyCiphertext,
          clientCodeCiphertext: connection.clientCodeCiphertext,
          encryptionVersion: connection.encryptionVersion as 'v1',
        },
        encryptionKey,
      );
    } catch {
      throw new HttpApiError(
        500,
        'ANGELONE_CREDENTIAL_DECRYPTION_FAILED',
        'Stored Angel One credentials could not be decrypted.',
      );
    }
  }

  private toSafeStatus(
    connection: AngelOneConnectionRecord,
  ): AngelOneConnectionStatus {
    return {
      configured: true,
      status: connection.connectionStatus,
      consentVersion: connection.consentVersion,
      consentGrantedAt: connection.consentGrantedAt,
      connectedAt: connection.connectedAt,
      lastConnectedAt: connection.lastConnectedAt,
      lastErrorCode: connection.lastErrorCode,
      createdAt: connection.createdAt,
      updatedAt: connection.updatedAt,
    };
  }
}
