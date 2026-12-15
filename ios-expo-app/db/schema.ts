import { integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export type ApplicationStatus =
  | 'applied'
  | 'skipped'
  | 'manual_required'
  | 'failed'
  | 'dry_run';

/**
 * Drizzle ORM schema mirror used for type-safe queries.
 * Table creation is managed from a single source of truth in db/client.ts (initializeDatabase).
 */
export const applications = sqliteTable(
  'applications',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    jobExternalId: text('job_external_id').notNull(),
    title: text('title').notNull(),
    company: text('company').notNull(),
    companyNormalized: text('company_normalized').notNull(),
    city: text('city').notNull(),
    jobUrl: text('job_url').notNull(),
    status: text('status').$type<ApplicationStatus>().notNull(),
    reason: text('reason'),
    isDryRun: integer('is_dry_run', { mode: 'boolean' }).notNull().default(false),
    appliedDate: text('applied_date').notNull(), // YYYY-MM-DD
    createdAt: integer('created_at').notNull(), // Unix ms
  },
  (table) => [
    uniqueIndex('uniq_applications_job_dry_run').on(
      table.jobExternalId,
      table.isDryRun
    ),
  ]
);

export type ApplicationRow = typeof applications.$inferSelect;
export type NewApplicationRow = typeof applications.$inferInsert;
