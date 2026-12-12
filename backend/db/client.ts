/**
 * @fileoverview PostgreSQL pg.Pool and Drizzle client management with health probe.
 */

import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import type { AppEnvConfig } from '../config/env';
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
      ssl,
    });

    const db = drizzle(pool, { schema });
    return { pool, db };
  } catch (error) {
    console.warn('[AI Studio] Database not connected — using unconfigured fallback:', error);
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
    };
  } catch (error) {
    return {
      configured: true,
      connected: false,
      driver: 'pg-drizzle',
      status: 'CONNECTION_ERROR',
      message: error instanceof Error ? error.message : 'Unable to reach PostgreSQL server.',
    };
  }
}
