import {
  boolean,
  date,
  doublePrecision,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar
} from 'drizzle-orm/pg-core'

export const jobStatuses = [
  'new',
  'pending_review',
  'needs_correction',
  'approved',
  'published',
  'rejected',
  'closed',
  'expired'
] as const

export const jobVisibilities = ['public', 'members', 'targeted'] as const

export const jobStatusEnum = pgEnum('job_status', jobStatuses)
export const jobVisibilityEnum = pgEnum('job_visibility', jobVisibilities)
export const jobHistoryActions = [
  'created',
  'updated',
  'status_changed',
  'deleted'
] as const
export const jobHistoryActionEnum = pgEnum('job_history_action', jobHistoryActions)

export type JobLocation = {
  city?: string | null
  region?: string | null
  address?: string | null
  workMode?: 'remote' | 'hybrid' | 'on_site' | null
}

export type JobRequirements = {
  experience?: string | null
  education?: string | null
  training?: string[]
  licenses?: string[]
  languages?: string[]
  skills?: string[]
}

export type JobApplicationMethod = {
  type: 'email' | 'phone' | 'whatsapp' | 'url' | 'other'
  value: string
  instructions?: string | null
}

export type JobFieldSource = {
  originalValue?: string | null
  normalizedValue?: unknown
  source?: string
  confidence?: number
}

export const jobs = pgTable('jobs', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: varchar('tenant_id', { length: 240 }).notNull().default('default'),
  title: varchar('title', { length: 240 }).notNull(),
  companyName: varchar('company_name', { length: 240 }),
  description: text('description'),
  role: varchar('role', { length: 240 }),
  originalPublicationDate: date('original_publication_date'),
  applicationDeadline: date('application_deadline'),
  category: varchar('category', { length: 160 }),
  subcategory: varchar('subcategory', { length: 160 }),
  jobType: varchar('job_type', { length: 120 }),
  seniority: varchar('seniority', { length: 120 }),
  locations: jsonb('locations').$type<JobLocation[]>().notNull().default([]),
  employmentScope: varchar('employment_scope', { length: 120 }),
  workingHours: varchar('working_hours', { length: 240 }),
  workingDays: jsonb('working_days').$type<string[]>().notNull().default([]),
  employmentType: varchar('employment_type', { length: 120 }),
  conditions: text('conditions'),
  salaryMin: doublePrecision('salary_min'),
  salaryMax: doublePrecision('salary_max'),
  salaryCurrency: varchar('salary_currency', { length: 3 }),
  salaryUnit: varchar('salary_unit', { length: 80 }),
  salaryOriginalText: varchar('salary_original_text', { length: 1000 }),
  requirements: jsonb('requirements').$type<JobRequirements>().notNull().default({}),
  applicationMethods: jsonb('application_methods').$type<JobApplicationMethod[]>().notNull().default([]),
  responsibilities: text('responsibilities'),
  employeesNeeded: integer('employees_needed'),
  startDate: date('start_date'),
  notes: text('notes'),
  fieldSources: jsonb('field_sources').$type<Record<string, JobFieldSource>>().notNull().default({}),
  reviewNote: text('review_note'),
  reviewRequestedAt: timestamp('review_requested_at', { withTimezone: true }),
  audienceGroupIds: jsonb('audience_group_ids').$type<string[]>().notNull().default([]),
  emailDistributionEnabled: boolean('email_distribution_enabled').notNull().default(false),
  hideCompanyName: boolean('hide_company_name').notNull().default(false),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  expiryPolicy: varchar('expiry_policy', { length: 80 }).notNull().default('application_deadline'),
  expiryNotificationAt: timestamp('expiry_notification_at', { withTimezone: true }),
  status: jobStatusEnum('status').notNull().default('new'),
  visibility: jobVisibilityEnum('visibility').notNull().default('members'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
})

export type Job = typeof jobs.$inferSelect
export type IdempotentJobResponse = Omit<Job, 'createdAt' | 'updatedAt' | 'publishedAt'> & {
  createdAt: string
  updatedAt: string
  publishedAt?: string | null
}

export const idempotencyKeys = pgTable('idempotency_keys', {
  key: varchar('key', { length: 128 }).primaryKey(),
  requestHash: varchar('request_hash', { length: 64 }).notNull(),
  response: jsonb('response').$type<IdempotentJobResponse | null>(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
})

export const jobHistory = pgTable('job_history', {
  id: uuid('id').defaultRandom().primaryKey(),
  jobId: uuid('job_id').notNull(),
  action: jobHistoryActionEnum('action').notNull(),
  actorId: varchar('actor_id', { length: 240 }).notNull(),
  requestId: varchar('request_id', { length: 128 }).notNull(),
  oldStatus: jobStatusEnum('old_status'),
  newStatus: jobStatusEnum('new_status'),
  changes: jsonb('changes').$type<Record<string, { from: unknown; to: unknown }> | null>(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
})

export const auditLogs = pgTable('audit_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  actorId: varchar('actor_id', { length: 240 }).notNull(),
  action: varchar('action', { length: 120 }).notNull(),
  entityType: varchar('entity_type', { length: 120 }).notNull(),
  entityId: varchar('entity_id', { length: 240 }).notNull(),
  requestId: varchar('request_id', { length: 128 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
})

export const jobPublicationIdempotency = pgTable('job_publication_idempotency', {
  key: varchar('key', { length: 128 }).primaryKey(),
  requestHash: varchar('request_hash', { length: 64 }).notNull(),
  jobId: uuid('job_id').notNull(),
  response: jsonb('response').$type<IdempotentJobResponse | null>(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
})
