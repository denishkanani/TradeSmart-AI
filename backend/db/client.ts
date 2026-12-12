/**
 * @fileoverview PostgreSQL pg.Pool and Drizzle client management with health probe.
 */

import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import type { AppEnvConfig } from '../config/env';
import { sanitizeLogMessage } from '../config/security';
import * as schema from './schema';

export type DrizzlePgDb = NodePgDatabase<typeof schema>;

export interface DatabaseConnection {
  pool: pg.Pool;
  db: DrizzlePgDb;
}

export interface DatabaseHealthSnapshot {
  configured: boolean;
  connected: boolean;
  driver: 'pg-drizzle';
  status: 'CONNECTED' | 'NOT_CONFIGURED' | 'CONNECTION_ERROR';
  message: string;
  pool?: {
    totalCount: number;
    idleCount: number;
    waitingCount: number;
    maxConnections: number;
  };
}

export function createDatabasePool(env: AppEnvConfig): DatabaseConnection | null {
  if (!env.database.configured || !env.database.url) {
    return null;
  }

  const ssl =
    env.database.sslMode === 'disable'
      ? false
      : env.database.sslMode === 'require'
        ? { rejectUnauthorized: false }
        : undefined;

  try {
    const pool = new pg.Pool({
      connectionString: env.database.url,
      max: env.database.poolMax,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      statement_timeout: 15_000,
      query_timeout: 15_000,
      allowExitOnIdle: true,
      ssl,
    });

    pool.on('error', (err) => {
      console.error('[PostgreSQL Pool Error]', sanitizeLogMessage(err.message));
    });

    const db = drizzle(pool, { schema });
    return { pool, db };
  } catch (error) {
    console.warn(
      '[TradeSmart DB] Database not connected — using unconfigured fallback:',
      error instanceof Error ? sanitizeLogMessage(error.message) : 'Unknown error',
    );
    return null;
  }
}

export async function probeDatabaseHealth(
  env: AppEnvConfig,
  connection: DatabaseConnection | null,
): Promise<DatabaseHealthSnapshot> {
  if (!env.database.configured || !connection) {
    return {
      configured: false,
      connected: false,
      driver: 'pg-drizzle',
      status: 'NOT_CONFIGURED',
      message: 'DATABASE_URL is not configured. PostgreSQL persistence requires configuration.',
    };
  }

  try {
    await connection.pool.query('SELECT 1');
    return {
      configured: true,
      connected: true,
      driver: 'pg-drizzle',
      status: 'CONNECTED',
      message: 'PostgreSQL connection healthy.',
      pool: {
        totalCount: connection.pool.totalCount,
        idleCount: connection.pool.idleCount,
        waitingCount: connection.pool.waitingCount,
        maxConnections: env.database.poolMax,
      },
    };
  } catch (error) {
    return {
      configured: true,
      connected: false,
      driver: 'pg-drizzle',
      status: 'CONNECTION_ERROR',
      message:
        error instanceof Error
          ? sanitizeLogMessage(error.message)
          : 'Unable to reach PostgreSQL server.',
      pool: {
        totalCount: connection.pool.totalCount,
        idleCount: connection.pool.idleCount,
        waitingCount: connection.pool.waitingCount,
        maxConnections: env.database.poolMax,
      },
    };
  }
}
