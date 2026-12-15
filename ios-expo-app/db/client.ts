import * as Sentry from '@sentry/react-native';
import { and, eq, gte } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/expo-sqlite';
import { openDatabaseSync } from 'expo-sqlite';
import * as schema from './schema';
import { applications } from './schema';

const sqlite = openDatabaseSync('masar.db');

export const db = drizzle(sqlite, { schema });

/**
 * Single source of truth for SQLite schema creation.
 * - Composite uniqueness on (job_external_id, is_dry_run) allows dry-run tests
 *   without blocking later real submissions of the same vacancy.
 * - Company 30-day cooldown index targets live records only (is_dry_run = 0).
 */
export function initializeDatabase(): void {
  try {
    sqlite.execSync(`
      CREATE TABLE IF NOT EXISTS applications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_external_id TEXT NOT NULL,
        title TEXT NOT NULL,
        company TEXT NOT NULL,
        company_normalized TEXT NOT NULL,
        city TEXT NOT NULL,
        job_url TEXT NOT NULL,
        status TEXT NOT NULL,
        reason TEXT,
        is_dry_run INTEGER NOT NULL DEFAULT 0,
        applied_date TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        UNIQUE(job_external_id, is_dry_run)
      );
      CREATE INDEX IF NOT EXISTS idx_applications_company_live_created
        ON applications (company_normalized, created_at)
        WHERE is_dry_run = 0;
      CREATE INDEX IF NOT EXISTS idx_applications_date
        ON applications (applied_date);
    `);
  } catch (error) {
    Sentry.captureException(error);
    throw error;
  }
}

/**
 * Checks whether a real (non-dry-run) application was already sent to this company
 * within the last `days` days (default 30). Dry-run rows are strictly excluded.
 */
export async function hasAppliedToCompanyWithinDays(
  companyNormalized: string,
  days = 30
): Promise<boolean> {
  const cutoffMs = Date.now() - days * 24 * 60 * 60 * 1000;
  const rows = await db
    .select({ id: applications.id })
    .from(applications)
    .where(
      and(
        eq(applications.companyNormalized, companyNormalized),
        eq(applications.isDryRun, false),
        eq(applications.status, 'applied'),
        gte(applications.createdAt, cutoffMs)
      )
    )
    .limit(1);

  return rows.length > 0;
}

/**
 * Checks whether the same job was already recorded for the current mode (live or dry-run).
 */
export async function hasRecordedJobForMode(
  jobExternalId: string,
  isDryRun: boolean
): Promise<boolean> {
  const rows = await db
    .select({ id: applications.id })
    .from(applications)
    .where(
      and(
        eq(applications.jobExternalId, jobExternalId),
        eq(applications.isDryRun, isDryRun)
      )
    )
    .limit(1);

  return rows.length > 0;
}
