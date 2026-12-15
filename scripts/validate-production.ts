/**
 * @fileoverview CLI validator for TradeSmart AI production deployment readiness.
 * Usage:
 *   npm run validate:prod          -> Validates active environment strictly as production
 *   npm run validate:prod -- --ci  -> Validates migration SQL integrity, git secret hygiene, and prod validation rules
 */

import 'dotenv/config';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadEnvConfig, validateProductionConfig } from '../backend/config/env';
import { verifyMigrationSqlIntegrity } from '../backend/db/migrate';

function checkGitTrackedEnvFiles(): string[] {
  const errors: string[] = [];
  if (fs.existsSync(path.resolve(process.cwd(), '.git'))) {
    try {
      const tracked = execSync('git ls-files .env .env.production .env.staging', {
        encoding: 'utf8',
      }).trim();
      if (tracked) {
        errors.push(`Tracked secret file(s) found in git: ${tracked}`);
      }
    } catch {
      // git not present or not a git repo in container image; skip git check
    }
  }
  return errors;
}

function main() {
  const isCiBaseline = process.argv.includes('--ci');
  const migrationReport = verifyMigrationSqlIntegrity();
  const gitErrors = checkGitTrackedEnvFiles();

  const errors: string[] = [...migrationReport.errors, ...gitErrors];
  const warnings: string[] = [];

  if (isCiBaseline) {
    // Verify that production validation fails closed on empty/dev defaults and passes on valid production config
    const devEnv = loadEnvConfig({ NODE_ENV: 'production' });
    const failClosedResult = validateProductionConfig(devEnv);
    if (failClosedResult.valid) {
      errors.push('validateProductionConfig() unexpectedly passed on empty production environment!');
    }

    const validProdEnv = loadEnvConfig({
      NODE_ENV: 'production',
      APP_ORIGIN: 'https://tradesmart.example.in',
      CORS_ALLOWED_ORIGINS: 'https://tradesmart.example.in',
      DATABASE_URL: 'postgresql://app:strongpass@db.example.internal:5432/tradesmart',
      REDIS_URL: 'rediss://cache.example.internal:6379',
      JWT_ACCESS_SECRET: 'prod_access_secret_minimum_32_characters_alpha',
      JWT_REFRESH_SECRET: 'prod_refresh_secret_minimum_32_characters_beta',
      MARKET_DATA_PROVIDER: 'twelvedata',
      // Synthetic CI fixture only; not evidence of a real provider license.
      MARKET_DATA_LICENSE_VERIFIED: 'true',
      MARKET_DATA_ALLOW_MOCK_ENDPOINTS: 'false',
      PAYMENT_PROVIDER: 'unconfigured',
      COMPLIANCE_GATE_ENABLED: 'true',
      GRIEVANCE_OFFICER_NAME: 'Compliance Officer',
      GRIEVANCE_OFFICER_EMAIL: 'grievance@tradesmart.example.in',
    });
    const prodResult = validateProductionConfig(validProdEnv);
    if (!prodResult.valid) {
      errors.push(...prodResult.errors);
    }
    warnings.push(...prodResult.warnings);
  } else {
    const activeEnv = loadEnvConfig({
      ...process.env,
      NODE_ENV: 'production',
    });
    const prodResult = validateProductionConfig(activeEnv);
    errors.push(...prodResult.errors);
    warnings.push(...prodResult.warnings);
  }

  console.info(
    JSON.stringify(
      {
        mode: isCiBaseline ? 'ci-baseline' : 'strict-production',
        migrationsValid: migrationReport.valid,
        forwardMigrationsCount: migrationReport.forwardMigrations.length,
        rollbackScriptsCount: migrationReport.rollbackScripts.length,
        errors,
        warnings,
        valid: errors.length === 0,
      },
      null,
      2,
    ),
  );

  process.exit(errors.length === 0 ? 0 : 1);
}

main();
