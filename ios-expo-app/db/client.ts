import * as Sentry from '@sentry/react-native';
import { and, desc, eq, gte, lt, ne, inArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/expo-sqlite';
import { openDatabaseSync } from 'expo-sqlite';
import * as schema from './schema';
import {
  applications,
  type ApplicationRow,
  type ApplicationStatus,
  type NewApplicationRow,
} from './schema';

const sqlite = openDatabaseSync('sai.db');

export const db = drizzle(sqlite, { schema });

export function normalizeCompanyName(company: string): string {
  return company
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function todayDateString(): string {
  const now = new Date();
  return [now.getFullYear(), now.getMonth()+1, now.getDate()].map(x => String(x).padStart(2, '0')).join('-');
}

/**
 * Single source of truth for SQLite schema creation.
 * - Composite uniqueness on (job_external_id, is_dry_run) allows dry-run tests
 *   without blocking later real submissions of the same vacancy.
 * - Company 30-day cooldown index targets live records only (is_dry_run = 0).
 */
export function initializeDatabase(): void {
  try {
    sqlite.execSync(`
      CREATE TABLE IF NOT EXISTS answer_bank (
        key TEXT PRIMARY KEY, question TEXT NOT NULL, kind TEXT NOT NULL, choices TEXT NOT NULL,
        answer TEXT NOT NULL, source TEXT NOT NULL, context TEXT NOT NULL, updated INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS daily_events (day TEXT, event TEXT, total INTEGER, PRIMARY KEY(day,event));
      CREATE TABLE IF NOT EXISTS application_guards (
        key TEXT PRIMARY KEY, expires INTEGER NOT NULL
      );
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
  if (!companyNormalized) return false;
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
        eq(applications.isDryRun, isDryRun),
        inArray(applications.status, ['applied', 'dry_run'])
      )
    )
    .limit(1);

  return rows.length > 0;
}

/**
 * Inserts or updates a job application record keyed by (job_external_id, is_dry_run).
 */
export async function upsertApplicationRecord(input: {
  jobExternalId: string;
  title: string;
  company: string;
  city: string;
  jobUrl: string;
  status: ApplicationStatus;
  reason?: string | null;
  isDryRun: boolean;
}): Promise<void> {
  const now = Date.now();
  const row: NewApplicationRow = {
    jobExternalId: input.jobExternalId,
    title: input.title,
    company: input.company,
    companyNormalized: normalizeCompanyName(input.company),
    city: input.city,
    jobUrl: input.jobUrl,
    status: input.status,
    reason: input.reason ?? null,
    isDryRun: input.isDryRun,
    appliedDate: todayDateString(),
    createdAt: now,
  };

  await db
    .insert(applications)
    .values(row)
    .onConflictDoUpdate({
      target: [applications.jobExternalId, applications.isDryRun],
      set: {
        jobUrl: row.jobUrl,
        title: row.title,
        company: row.company,
        companyNormalized: row.companyNormalized,
        city: row.city,
        status: row.status,
        reason: row.reason,
        appliedDate: row.appliedDate,
        createdAt: row.createdAt,
      },
      setWhere: ne(applications.status, 'applied'),
    });
}

export async function listApplications(limit = 200): Promise<ApplicationRow[]> {
  return db
    .select()
    .from(applications)
    .orderBy(desc(applications.createdAt))
    .limit(limit);
}

export interface DailySummaryStats {
  applied: number;
  dryRun: number;
  skipped: number;
  failed: number;
  manualRequired: number;
  totalProcessedToday: number;
}

export async function getTodaySummaryStats(): Promise<DailySummaryStats> {
  // Existing rows used UTC dates. Count by timestamps so old and new rows agree.
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  const rows = await db
    .select()
    .from(applications)
    .where(and(gte(applications.createdAt, start.getTime()), lt(applications.createdAt, end.getTime())));

  let applied = 0;
  let dryRun = 0;
  let skipped = 0;
  let failed = 0;
  let manualRequired = 0;

  for (const r of rows) {
    if (r.status === 'applied') applied += 1;
    else if (r.status === 'dry_run') dryRun += 1;
    else if (r.status === 'skipped') skipped += 1;
    else if (r.status === 'manual_required') manualRequired += 1;
    else if (r.status === 'failed') failed += 1;
  }

  return {
    applied,
    dryRun,
    skipped: skipped + manualRequired,
    failed,
    manualRequired,
    totalProcessedToday: rows.length,
  };
}

export interface BankRow {
  key:string;
  question:string;
  kind:string;
  choices:string;
  answer:string;
  source:'pending'|'user'|'groq';
  context:string;
}
export function bankRows():BankRow[] {
  return sqlite.getAllSync<BankRow>("SELECT * FROM answer_bank ORDER BY (source='pending') DESC, updated DESC");
}
export function bankLookup(key:string) {
  return sqlite.getFirstSync<BankRow>('SELECT * FROM answer_bank WHERE key=?',key);
}
export function writeBank(row:BankRow) {
  sqlite.runSync(`INSERT INTO answer_bank(key,question,kind,choices,answer,source,context,updated)
    VALUES (?,?,?,?,?,?,?,?)
    ON CONFLICT(key) DO UPDATE SET answer=excluded.answer, source=excluded.source, updated=excluded.updated
    WHERE excluded.source='user' OR (answer_bank.source!='user' AND excluded.source='groq')`,
    row.key,row.question,row.kind,row.choices,row.answer,row.source,row.context,Date.now());
}
export function forgetAnswer(key:string) { sqlite.runSync('DELETE FROM answer_bank WHERE key=?',key); }
export function clearLearnedAnswers() { sqlite.runSync("DELETE FROM answer_bank WHERE source='groq'"); }


// Persist only the vacancy ID or hostname. Never store OTPs, email addresses or redirect tokens.
export function blockRetry(key: string, minutes: number) {
  sqlite.runSync('INSERT INTO application_guards(key,expires) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET expires=max(expires,excluded.expires)',
    key,Date.now()+minutes*60000);
}

export function retryBlocked(key: string) {
  return !!sqlite.getFirstSync('SELECT 1 FROM application_guards WHERE key=? AND expires>?',key,Date.now());
}

export function recentAttempts(dry: boolean) {
  const now=Date.now(), day=86400000;
  sqlite.runSync('DELETE FROM application_guards WHERE expires<=?',now);
  const jobs=new Set<string>(), companies=new Set<string>();
  const rows=sqlite.getAllSync<{id:string;company:string;stamp:number;reason:string}>(
    `SELECT job_external_id AS id,company_normalized AS company,created_at AS stamp,coalesce(reason,'') AS reason
     FROM applications WHERE is_dry_run=? AND status IN ('failed','skipped','manual_required') AND created_at>=?`,
    dry?1:0,now-30*day);
  for (const row of rows) {
    if (/HOST_COOLDOWN|كلمة مستبعدة|نفس الشركة خلال|تم إيقاف الدفعة/.test(row.reason)) continue;
    if (row.stamp>=now-7*day || /SUBMIT_UNCONFIRMED|لم يظهر تأكيد الإرسال|لم يتم تأكيد الإرسال/.test(row.reason)) jobs.add(row.id);
    if (row.stamp>=now-day && row.company && !/فلتر|استبعاد|لا تناسب/.test(row.reason)) companies.add(row.company);
  }
  return {jobs,companies};
}

export function metric(event:string,count=1) {
  try {
    sqlite.runSync('INSERT INTO daily_events(day,event,total) VALUES(?,?,?) ON CONFLICT(day,event) DO UPDATE SET total=total+excluded.total',todayDateString(),event,count);
  } catch { /* Reporting must not interrupt an application. */ }
}
export function dailyReport() {
  return Object.fromEntries(sqlite.getAllSync<{event:string;total:number}>('SELECT event,total FROM daily_events WHERE day=?',todayDateString()).map(r=>[r.event,r.total])) as Record<string,number>;
}
export function recentRoles(dry:boolean) {
  return sqlite.getAllSync<{title:string;company:string;city:string}>(
    "SELECT title,company,city FROM applications WHERE is_dry_run=? AND created_at>=? AND (status IN ('applied','dry_run') OR reason LIKE '%تأكيد الإرسال%')",
    dry?1:0,Date.now()-30*86400000);
}
export function rejectLearned(key:string) {
  sqlite.runSync("UPDATE answer_bank SET answer='',source='pending',updated=? WHERE key=? AND source='groq'",Date.now(),key);
}
