import {
  boolean,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar
} from 'drizzle-orm/pg-core'

export const emailProcessingStatuses = ['received', 'processing', 'processed', 'unsupported', 'failed'] as const
export const emailAttachmentStatuses = ['received', 'processing', 'processed', 'rejected', 'failed'] as const

export const emailProcessingStatusEnum = pgEnum('email_processing_status', emailProcessingStatuses)
export const emailAttachmentStatusEnum = pgEnum('email_attachment_status', emailAttachmentStatuses)
export const extractionStatuses = ['pending', 'processed', 'unsupported', 'failed'] as const
export const extractionStatusEnum = pgEnum('extraction_status', extractionStatuses)

export type EmailHeaders = Record<string, string | string[]>

export const emailSources = pgTable('email_sources', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: varchar('name', { length: 160 }).notNull(),
  aliases: jsonb('aliases').$type<string[]>().notNull().default([]),
  senderGroups: jsonb('sender_groups').$type<string[]>().notNull().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
})

export const emails = pgTable('emails', {
  id: uuid('id').defaultRandom().primaryKey(),
  sourceId: uuid('source_id').references(() => emailSources.id),
  idempotencyKey: varchar('idempotency_key', { length: 128 }).notNull().unique(),
  messageId: varchar('message_id', { length: 998 }).notNull().unique(),
  fromAddress: varchar('from_address', { length: 320 }),
  forwardedAddress: varchar('forwarded_address', { length: 320 }),
  subject: varchar('subject', { length: 998 }),
  receivedAt: timestamp('received_at', { withTimezone: true }).notNull(),
  originalReceivedAt: timestamp('original_received_at', { withTimezone: true }),
  threadIds: jsonb('thread_ids').$type<string[]>().notNull().default([]),
  headers: jsonb('headers').$type<EmailHeaders>().notNull().default({}),
  plainText: text('plain_text'),
  htmlText: text('html_text'),
  parsingError: text('parsing_error'),
  senderDetectionMethod: varchar('sender_detection_method', { length: 160 }),
  senderConfidence: varchar('sender_confidence', { length: 32 }),
  rawMimeSha256: varchar('raw_mime_sha256', { length: 64 }).notNull(),
  rawMimeSize: integer('raw_mime_size').notNull(),
  rawMimeStorageKey: text('raw_mime_storage_key').notNull(),
  processingStatus: emailProcessingStatusEnum('processing_status').notNull().default('received'),
  processingError: text('processing_error'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
})

export const emailAttachments = pgTable('email_attachments', {
  id: uuid('id').defaultRandom().primaryKey(),
  emailId: uuid('email_id').notNull().references(() => emails.id, { onDelete: 'cascade' }),
  fileName: varchar('file_name', { length: 255 }).notNull(),
  mimeType: varchar('mime_type', { length: 255 }),
  detectedMimeType: varchar('detected_mime_type', { length: 255 }),
  isInline: boolean('is_inline').notNull().default(false),
  contentId: varchar('content_id', { length: 998 }),
  sizeBytes: integer('size_bytes').notNull(),
  sha256: varchar('sha256', { length: 64 }).notNull(),
  storageKey: text('storage_key').notNull(),
  status: emailAttachmentStatusEnum('status').notNull().default('received'),
  processingError: text('processing_error'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
})

export type ExtractedJobFieldSource = {
  originalValue: string | null
  normalizedValue: unknown
  source: 'text' | 'html' | 'subject' | 'attachment' | 'system'
  sourceKey: string | null
  confidence: number
}

export const extractionAttempts = pgTable('extraction_attempts', {
  id: uuid('id').defaultRandom().primaryKey(),
  emailId: uuid('email_id').notNull().references(() => emails.id, { onDelete: 'cascade' }),
  provider: varchar('provider', { length: 160 }).notNull(),
  modelVersion: varchar('model_version', { length: 160 }).notNull(),
  promptVersion: varchar('prompt_version', { length: 80 }).notNull(),
  status: extractionStatusEnum('status').notNull().default('pending'),
  inputLanguage: varchar('input_language', { length: 16 }),
  resultJson: jsonb('result_json').$type<Record<string, unknown> | null>(),
  errors: jsonb('errors').$type<string[]>().notNull().default([]),
  warnings: jsonb('warnings').$type<string[]>().notNull().default([]),
  durationMs: integer('duration_ms').notNull().default(0),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp('finished_at', { withTimezone: true })
})

export const extractedJobs = pgTable('extracted_jobs', {
  id: uuid('id').defaultRandom().primaryKey(),
  attemptId: uuid('attempt_id').notNull().references(() => extractionAttempts.id, { onDelete: 'cascade' }),
  emailId: uuid('email_id').notNull().references(() => emails.id, { onDelete: 'cascade' }),
  title: varchar('title', { length: 240 }),
  companyName: varchar('company_name', { length: 240 }),
  role: varchar('role', { length: 240 }),
  description: text('description'),
  category: varchar('category', { length: 160 }),
  subcategory: varchar('subcategory', { length: 160 }),
  jobType: varchar('job_type', { length: 120 }),
  employmentScope: varchar('employment_scope', { length: 120 }),
  locations: jsonb('locations').$type<Record<string, unknown>[]>().notNull().default([]),
  requirements: jsonb('requirements').$type<Record<string, unknown>>().notNull().default({}),
  applicationMethods: jsonb('application_methods').$type<Record<string, unknown>[]>().notNull().default([]),
  salaryMin: integer('salary_min'),
  salaryMax: integer('salary_max'),
  salaryCurrency: varchar('salary_currency', { length: 3 }),
  salaryUnit: varchar('salary_unit', { length: 80 }),
  originalPublicationDate: timestamp('original_publication_date', { withTimezone: true }),
  applicationDeadline: timestamp('application_deadline', { withTimezone: true }),
  fieldSources: jsonb('field_sources').$type<Record<string, ExtractedJobFieldSource>>().notNull().default({}),
  duplicateOfId: uuid('duplicate_of_id'),
  duplicateConfidence: integer('duplicate_confidence'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
})

export type EmailSource = typeof emailSources.$inferSelect
export type Email = typeof emails.$inferSelect
export type EmailAttachment = typeof emailAttachments.$inferSelect
