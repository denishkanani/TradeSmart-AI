/**
 * @fileoverview Honest unconfigured repository used when DATABASE_URL is absent.
 * Never fakes PostgreSQL persistence; throws DATABASE_NOT_CONFIGURED on any DB read/write attempt.
 */

import { RepositoryError, type PersistenceRepository } from './repository.types';

function failUnconfigured(): never {
  throw new RepositoryError(
    'DATABASE_NOT_CONFIGURED',
    'PostgreSQL persistence is not configured. Set DATABASE_URL and apply migrations before using account or database features.',
  );
}

export class UnconfiguredRepository implements PersistenceRepository {
  readonly isConfigured = false;

  async withTransaction<T>(_fn: (txRepo: PersistenceRepository) => Promise<T>): Promise<T> {
    failUnconfigured();
  }

  async createUser(): Promise<never> {
    failUnconfigured();
  }
  async findUserByEmail(): Promise<never> {
    failUnconfigured();
  }
  async findUserById(): Promise<never> {
    failUnconfigured();
  }
  async updateUserProfile(): Promise<never> {
    failUnconfigured();
  }
  async updateUserLoginTimestamp(): Promise<never> {
    failUnconfigured();
  }
  async updateUserPassword(): Promise<never> {
    failUnconfigured();
  }
  async markUserEmailVerified(): Promise<never> {
    failUnconfigured();
  }
  async updateUserRole(): Promise<never> {
    failUnconfigured();
  }
  async listUsers(): Promise<never> {
    failUnconfigured();
  }

  async createRefreshSession(): Promise<never> {
    failUnconfigured();
  }
  async findRefreshSessionById(): Promise<never> {
    failUnconfigured();
  }
  async findRefreshSessionByTokenHash(): Promise<never> {
    failUnconfigured();
  }
  async listUserRefreshSessions(): Promise<never> {
    failUnconfigured();
  }
  async rotateRefreshSession(): Promise<never> {
    failUnconfigured();
  }
  async revokeRefreshSessionById(): Promise<never> {
    failUnconfigured();
  }
  async revokeRefreshFamily(): Promise<never> {
    failUnconfigured();
  }
  async revokeAllUserRefreshSessions(): Promise<never> {
    failUnconfigured();
  }

  async createAuthActionToken(): Promise<never> {
    failUnconfigured();
  }
  async findAuthActionTokenByHash(): Promise<never> {
    failUnconfigured();
  }
  async consumeAuthActionToken(): Promise<never> {
    failUnconfigured();
  }

  async createDefaultSubscription(): Promise<never> {
    failUnconfigured();
  }
  async getSubscriptionByUserId(): Promise<never> {
    failUnconfigured();
  }
  async upsertUserSubscription(): Promise<never> {
    failUnconfigured();
  }

  async countUserWatchlists(): Promise<never> {
    failUnconfigured();
  }
  async listUserWatchlists(): Promise<never> {
    failUnconfigured();
  }
  async createWatchlist(): Promise<never> {
    failUnconfigured();
  }
  async getWatchlistById(): Promise<never> {
    failUnconfigured();
  }
  async renameWatchlist(): Promise<never> {
    failUnconfigured();
  }
  async deleteWatchlist(): Promise<never> {
    failUnconfigured();
  }
  async countWatchlistItems(): Promise<never> {
    failUnconfigured();
  }
  async addWatchlistItem(): Promise<never> {
    failUnconfigured();
  }
  async updateWatchlistItemNotes(): Promise<never> {
    failUnconfigured();
  }
  async removeWatchlistItem(): Promise<never> {
    failUnconfigured();
  }

  async countUserSavedScreeners(): Promise<never> {
    failUnconfigured();
  }
  async listUserSavedScreeners(): Promise<never> {
    failUnconfigured();
  }
  async getSavedScreenerById(): Promise<never> {
    failUnconfigured();
  }
  async createSavedScreener(): Promise<never> {
    failUnconfigured();
  }
  async updateSavedScreener(): Promise<never> {
    failUnconfigured();
  }
  async deleteSavedScreener(): Promise<never> {
    failUnconfigured();
  }

  async countUserPortfolios(): Promise<never> {
    failUnconfigured();
  }
  async listUserPortfolios(): Promise<never> {
    failUnconfigured();
  }
  async createPortfolio(): Promise<never> {
    failUnconfigured();
  }
  async getPortfolioById(): Promise<never> {
    failUnconfigured();
  }
  async renamePortfolio(): Promise<never> {
    failUnconfigured();
  }
  async deletePortfolio(): Promise<never> {
    failUnconfigured();
  }
  async countPortfolioHoldings(): Promise<never> {
    failUnconfigured();
  }
  async listPortfolioHoldings(): Promise<never> {
    failUnconfigured();
  }
  async getHoldingById(): Promise<never> {
    failUnconfigured();
  }
  async addTrackedHolding(): Promise<never> {
    failUnconfigured();
  }
  async updateTrackedHolding(): Promise<never> {
    failUnconfigured();
  }
  async deleteTrackedHolding(): Promise<never> {
    failUnconfigured();
  }

  async countPortfolioTransactions(): Promise<never> {
    failUnconfigured();
  }
  async listPortfolioTransactions(): Promise<never> {
    failUnconfigured();
  }
  async getPortfolioTransactionById(): Promise<never> {
    failUnconfigured();
  }
  async createPortfolioTransaction(): Promise<never> {
    failUnconfigured();
  }
  async updatePortfolioTransaction(): Promise<never> {
    failUnconfigured();
  }
  async deletePortfolioTransaction(): Promise<never> {
    failUnconfigured();
  }

  async countPortfolioAlertRules(): Promise<never> {
    failUnconfigured();
  }
  async listPortfolioAlertRules(): Promise<never> {
    failUnconfigured();
  }
  async getPortfolioAlertRuleById(): Promise<never> {
    failUnconfigured();
  }
  async createPortfolioAlertRule(): Promise<never> {
    failUnconfigured();
  }
  async updatePortfolioAlertRule(): Promise<never> {
    failUnconfigured();
  }
  async deletePortfolioAlertRule(): Promise<never> {
    failUnconfigured();
  }
  async listPortfolioAlertEvents(): Promise<never> {
    failUnconfigured();
  }
  async createPortfolioAlertEventIfNew(): Promise<never> {
    failUnconfigured();
  }

  async upsertPortfolioPerformanceSnapshot(): Promise<never> {
    failUnconfigured();
  }
  async listPortfolioPerformanceSnapshots(): Promise<never> {
    failUnconfigured();
  }

  async createAuditLog(): Promise<never> {
    failUnconfigured();
  }

  async createAiResearchHistory(): Promise<never> {
    failUnconfigured();
  }
  async listUserAiResearchHistory(): Promise<never> {
    failUnconfigured();
  }
  async getAiResearchHistoryById(): Promise<never> {
    failUnconfigured();
  }
  async deleteAiResearchHistory(): Promise<never> {
    failUnconfigured();
  }

  async createAiUsageLog(): Promise<never> {
    failUnconfigured();
  }
  async countUserDailyAiRequests(): Promise<never> {
    failUnconfigured();
  }
  async getUserAiUsageSummary(): Promise<never> {
    failUnconfigured();
  }

  async getCachedAiMarketSummary(): Promise<never> {
    failUnconfigured();
  }
  async upsertCachedAiMarketSummary(): Promise<never> {
    failUnconfigured();
  }

  async createRiskReportHistory(): Promise<never> {
    failUnconfigured();
  }
  async listUserRiskReportHistory(): Promise<never> {
    failUnconfigured();
  }
  async getRiskReportHistoryById(): Promise<never> {
    failUnconfigured();
  }
  async deleteRiskReportHistory(): Promise<never> {
    failUnconfigured();
  }

  async createOrGetMarketReportByScheduleKey(): Promise<never> {
    failUnconfigured();
  }
  async upsertMarketReport(): Promise<never> {
    failUnconfigured();
  }
  async listMarketReports(): Promise<never> {
    failUnconfigured();
  }
  async getMarketReportById(): Promise<never> {
    failUnconfigured();
  }
  async getLatestMarketReport(): Promise<never> {
    failUnconfigured();
  }

  async createOrAcquireScheduledReportJob(): Promise<never> {
    failUnconfigured();
  }
  async updateScheduledReportJob(): Promise<never> {
    failUnconfigured();
  }
  async listScheduledReportJobs(): Promise<never> {
    failUnconfigured();
  }
  async getScheduledReportJobByKey(): Promise<never> {
    failUnconfigured();
  }

  async getNotificationPreferences(): Promise<never> {
    failUnconfigured();
  }
  async upsertNotificationPreferences(): Promise<never> {
    failUnconfigured();
  }

  async getWhatsAppConsentByUserId(): Promise<never> {
    failUnconfigured();
  }
  async findWhatsAppConsentsByPhoneHash(): Promise<never> {
    failUnconfigured();
  }
  async upsertWhatsAppConsent(): Promise<never> {
    failUnconfigured();
  }
  async deleteWhatsAppConsent(): Promise<never> {
    failUnconfigured();
  }

  async listWhatsAppTemplates(): Promise<never> {
    failUnconfigured();
  }
  async getWhatsAppTemplate(): Promise<never> {
    failUnconfigured();
  }
  async upsertWhatsAppTemplate(): Promise<never> {
    failUnconfigured();
  }

  async createNotificationDeliveryIdempotent(): Promise<never> {
    failUnconfigured();
  }
  async updateNotificationDelivery(): Promise<never> {
    failUnconfigured();
  }
  async getNotificationDeliveryById(): Promise<never> {
    failUnconfigured();
  }
  async getNotificationDeliveryByProviderMessageId(): Promise<never> {
    failUnconfigured();
  }
  async listUserNotificationDeliveries(): Promise<never> {
    failUnconfigured();
  }
  async markNotificationRead(): Promise<never> {
    failUnconfigured();
  }
  async listPendingRetryDeliveries(): Promise<never> {
    failUnconfigured();
  }

  async recordWebhookEventIfNew(): Promise<never> {
    failUnconfigured();
  }

  async createSubscriptionPayment(): Promise<never> {
    failUnconfigured();
  }
  async updateSubscriptionPayment(): Promise<never> {
    failUnconfigured();
  }
  async getSubscriptionPaymentById(): Promise<never> {
    failUnconfigured();
  }
  async findSubscriptionPaymentByGatewayOrderId(): Promise<never> {
    failUnconfigured();
  }
  async findSubscriptionPaymentByGatewayPaymentId(): Promise<never> {
    failUnconfigured();
  }
  async findSubscriptionPaymentByIdempotencyKey(): Promise<never> {
    failUnconfigured();
  }
  async listUserSubscriptionPayments(): Promise<never> {
    failUnconfigured();
  }
  async listAllSubscriptionPayments(): Promise<never> {
    failUnconfigured();
  }
  async createSubscriptionInvoiceIfNew(): Promise<never> {
    failUnconfigured();
  }
  async listUserSubscriptionInvoices(): Promise<never> {
    failUnconfigured();
  }
  async updateSubscriptionInvoiceStatus(): Promise<never> {
    failUnconfigured();
  }
  async recordPaymentWebhookEventIfNew(): Promise<never> {
    failUnconfigured();
  }
  async updatePaymentWebhookEventStatus(): Promise<never> {
    failUnconfigured();
  }
  async listPaymentWebhookEvents(): Promise<never> {
    failUnconfigured();
  }
  async createPaymentRefund(): Promise<never> {
    failUnconfigured();
  }
  async updatePaymentRefund(): Promise<never> {
    failUnconfigured();
  }
  async listPaymentRefunds(): Promise<never> {
    failUnconfigured();
  }
  async listUserPrivacyConsents(): Promise<never> {
    failUnconfigured();
  }
  async upsertPrivacyConsent(): Promise<never> {
    failUnconfigured();
  }
  async listAuditLogs(): Promise<never> {
    failUnconfigured();
  }
  async listAllUserSubscriptions(): Promise<never> {
    failUnconfigured();
  }

    // Phase 14: Per-user private Angel One SmartAPI connections.

  async getAngelOneConnectionByUserId(): Promise<never> {
    failUnconfigured();
  }

  async upsertAngelOneConnection(): Promise<never> {
    failUnconfigured();
  }

  async updateAngelOneConnection(): Promise<never> {
    failUnconfigured();
  }

  async deleteAngelOneConnectionByUserId(): Promise<never> {
    failUnconfigured();
  }
  async deleteUserAccountData(): Promise<never> {
    failUnconfigured();
  }
}
