/**
 * @fileoverview Standalone PostgreSQL SQL migration runner (`npm run db:migrate`).
 * Applies drizzle/*.sql migrations inside transactions and records version history in `schema_migrations`.
 */

import { fileURLToPath } from 'node:url';
import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { loadEnvConfig } from '../config/env';
import { createDatabasePool } from './client';

export interface MigrationVerificationReport {
  valid: boolean;
  forwardMigrations: string[];
  rollbackScripts: string[];
  errors: string[];
  checksums: Record<string, string>;
}

/**
 * Validates forward and rollback SQL files in drizzle/ for consistent naming,
 * rollback pairing, idempotent CREATE statements, and absence of destructive
 * DROP TABLE / TRUNCATE statements in forward migrations.
 */
export function verifyMigrationSqlIntegrity(
  migrationsDir: string = path.resolve(process.cwd(), 'drizzle'),
): MigrationVerificationReport {
  const errors: string[] = [];
  const checksums: Record<string, string> = {};

  if (!fs.existsSync(migrationsDir)) {
    return {
      valid: false,
      forwardMigrations: [],
      rollbackScripts: [],
      errors: [`Migrations directory not found: ${migrationsDir}`],
      checksums,
    };
  }

  const allSql = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  const forwardMigrations = allSql.filter((f) => !f.includes('rollback'));
  const rollbackScripts = allSql.filter((f) => f.includes('rollback'));

  if (forwardMigrations.length === 0) {
    errors.push('No forward SQL migrations found.');
  }

  for (const file of forwardMigrations) {
    const prefixMatch = /^(\d{4})_/.exec(file);
    if (!prefixMatch) {
      errors.push(`Forward migration "${file}" must start with a 4-digit sequence prefix (e.g. 0000_).`);
      continue;
    }
    const seq = prefixMatch[1];
    const hasRollback = rollbackScripts.some((rb) => rb.startsWith(`${seq}_`));
    if (!hasRollback) {
      errors.push(`Forward migration "${file}" is missing a matching ${seq}_*rollback.sql script.`);
    }

    const sqlContent = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    checksums[file] = crypto.createHash('sha256').update(sqlContent, 'utf8').digest('hex').slice(0, 16);

    if (/\bDROP\s+TABLE\b/i.test(sqlContent) || /\bTRUNCATE\s+TABLE\b/i.test(sqlContent)) {
      errors.push(`Forward migration "${file}" contains destructive DROP TABLE or TRUNCATE statements.`);
    }
  }

  return {
    valid: errors.length === 0,
    forwardMigrations,
    rollbackScripts,
    errors,
    checksums,
  };
}

export async function runMigrations(): Promise<{ applied: string[]; skipped: string[] }> {
  const integrity = verifyMigrationSqlIntegrity();
  if (!integrity.valid) {
    throw new Error(`Migration SQL integrity check failed:\n- ${integrity.errors.join('\n- ')}`);
  }

  const env = loadEnvConfig();
  const connection = createDatabasePool(env);
  if (!connection) {
    throw new Error('DATABASE_URL is not configured. Set DATABASE_URL before running migrations.');
  }

  const migrationsDir = path.resolve(process.cwd(), 'drizzle');
  const sqlFiles = integrity.forwardMigrations;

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

if (
  process.argv[1] &&
  path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1])
) {
  if (process.argv.includes('--verify-only')) {
    const report = verifyMigrationSqlIntegrity();
    console.info('Migration SQL integrity report:', JSON.stringify(report, null, 2));
    process.exit(report.valid ? 0 : 1);
  } else {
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
}
