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

  async createRefreshSession(): Promise<never> {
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
  async removeWatchlistItem(): Promise<never> {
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

  async createAuditLog(): Promise<never> {
    failUnconfigured();
  }
}
