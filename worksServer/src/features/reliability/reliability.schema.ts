import { integer, jsonb, pgEnum, pgTable, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core'

export const asyncTaskTypes = ['email_ingestion', 'email_extraction', 'job_publication', 'job_expiry', 'email_delivery', 'retention_purge'] as const
export const asyncTaskStatuses = ['pending', 'running', 'completed', 'failed', 'dead_letter'] as const

export const asyncTaskTypeEnum = pgEnum('async_task_type', asyncTaskTypes)
export const asyncTaskStatusEnum = pgEnum('async_task_status', asyncTaskStatuses)

export const asyncTasks = pgTable('async_tasks', {
  id: uuid('id').defaultRandom().primaryKey(),
  type: asyncTaskTypeEnum('type').notNull(),
  idempotencyKey: varchar('idempotency_key', { length: 128 }).notNull().unique(),
  priority: integer('priority').notNull().default(100),
  status: asyncTaskStatusEnum('status').notNull().default('pending'),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
  attempts: integer('attempts').notNull().default(0),
  maxAttempts: integer('max_attempts').notNull().default(5),
  availableAt: timestamp('available_at', { withTimezone: true }).notNull().defaultNow(),
  startedAt: timestamp('started_at', { withTimezone: true }),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
  lockedAt: timestamp('locked_at', { withTimezone: true }),
  lastError: text('last_error'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
})

export const jobExpiryDecisions = pgTable('job_expiry_decisions', {
  id: uuid('id').defaultRandom().primaryKey(),
  jobId: uuid('job_id').notNull(),
  decision: varchar('decision', { length: 40 }).notNull(),
  reason: text('reason').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  actorId: varchar('actor_id', { length: 240 }).notNull(),
  requestId: varchar('request_id', { length: 128 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
})

export const retentionPolicies = pgTable('retention_policies', {
  id: varchar('id', { length: 80 }).primaryKey(),
  retentionDays: integer('retention_days').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
})
