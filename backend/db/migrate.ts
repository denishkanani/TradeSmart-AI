/**
 * @fileoverview Standalone PostgreSQL SQL migration runner (`npm run db:migrate`).
 * Applies drizzle/*.sql migrations inside transactions and records version history in `schema_migrations`.
 */

import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { loadEnvConfig } from '../config/env';
import { createDatabasePool } from './client';

export async function runMigrations(): Promise<{ applied: string[]; skipped: string[] }> {
  const env = loadEnvConfig();
  const connection = createDatabasePool(env);
  if (!connection) {
    throw new Error('DATABASE_URL is not configured. Set DATABASE_URL before running migrations.');
  }

  const migrationsDir = path.resolve(process.cwd(), 'drizzle');
  const sqlFiles = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql') && !f.includes('rollback'))
    .sort();

  const applied: string[] = [];
  const skipped: string[] = [];

  try {
    await connection.pool.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version VARCHAR(255) PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const existingResult = await connection.pool.query<{ version: string }>(
      'SELECT version FROM schema_migrations',
    );
    const existingSet = new Set(existingResult.rows.map((r) => r.version));

    for (const file of sqlFiles) {
      if (existingSet.has(file)) {
        skipped.push(file);
        continue;
      }

      const ddl = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      const client = await connection.pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(ddl);
        await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
        await client.query('COMMIT');
        applied.push(file);
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    }

    return { applied, skipped };
  } finally {
    await connection.pool.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runMigrations()
    .then((result) => {
      console.info('PostgreSQL migrations complete:', result);
      process.exit(0);
    })
    .catch((err) => {
      console.error('Migration failed:', err instanceof Error ? err.message : err);
      process.exit(1);
    });
}
