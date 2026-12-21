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

export const subscriberStatuses = ['pending', 'active', 'unsubscribed'] as const
export const deliveryFrequencies = ['immediate', 'daily', 'weekly'] as const
export const subscriptionEventTypes = [
  'consent_granted',
  'consent_revoked',
  'verification_sent',
  'verified',
  'preferences_updated',
  'unsubscribed',
  'delivery_sent',
  'delivery_failed',
  'bounce',
  'complaint',
  'suppression_added'
] as const
export const deliveryStatuses = ['queued', 'sent', 'failed', 'suppressed'] as const
export const suppressionReasons = ['unsubscribe', 'bounce', 'complaint', 'manual'] as const

export const subscriberStatusEnum = pgEnum('subscriber_status', subscriberStatuses)
export const deliveryFrequencyEnum = pgEnum('delivery_frequency', deliveryFrequencies)
export const subscriptionEventTypeEnum = pgEnum('subscription_event_type', subscriptionEventTypes)
export const deliveryStatusEnum = pgEnum('delivery_status', deliveryStatuses)
export const suppressionReasonEnum = pgEnum('suppression_reason', suppressionReasons)

export type SubscriberPreferences = {
  categories?: string[]
  regions?: string[]
  employmentScopes?: string[]
  salaryMin?: number | null
  salaryMax?: number | null
  frequency: (typeof deliveryFrequencies)[number]
  audienceGroupIds?: string[]
}

export const subscribers = pgTable('subscribers', {
  id: uuid('id').defaultRandom().primaryKey(),
  email: varchar('email', { length: 320 }).notNull().unique(),
  status: subscriberStatusEnum('status').notNull().default('pending'),
  consentGranted: boolean('consent_granted').notNull().default(false),
  consentTextVersion: varchar('consent_text_version', { length: 80 }),
  consentedAt: timestamp('consented_at', { withTimezone: true }),
  verificationTokenHash: varchar('verification_token_hash', { length: 64 }),
  verificationSentAt: timestamp('verification_sent_at', { withTimezone: true }),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  manageTokenHash: varchar('manage_token_hash', { length: 64 }).notNull(),
  preferences: jsonb('preferences').$type<SubscriberPreferences>().notNull(),
  unsubscribedAt: timestamp('unsubscribed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
})

export const subscriptionEvents = pgTable('subscription_events', {
  id: uuid('id').defaultRandom().primaryKey(),
  subscriberId: uuid('subscriber_id').notNull(),
  eventType: subscriptionEventTypeEnum('event_type').notNull(),
  consentTextVersion: varchar('consent_text_version', { length: 80 }),
  sourceIpHash: varchar('source_ip_hash', { length: 64 }),
  userAgent: varchar('user_agent', { length: 500 }),
  requestId: varchar('request_id', { length: 128 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
})

export const audiences = pgTable('audiences', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: varchar('name', { length: 160 }).notNull().unique(),
  description: text('description'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
})

export const audienceMembers = pgTable('audience_members', {
  id: uuid('id').defaultRandom().primaryKey(),
  audienceId: uuid('audience_id').notNull().references(() => audiences.id, { onDelete: 'cascade' }),
  subscriberId: uuid('subscriber_id').notNull().references(() => subscribers.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
})

export const suppressions = pgTable('suppressions', {
  emailHash: varchar('email_hash', { length: 64 }).primaryKey(),
  reason: suppressionReasonEnum('reason').notNull(),
  details: text('details'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
})

export const subscriptionDeliveries = pgTable('subscription_deliveries', {
  id: uuid('id').defaultRandom().primaryKey(),
  subscriberId: uuid('subscriber_id').notNull().references(() => subscribers.id, { onDelete: 'cascade' }),
  idempotencyKey: varchar('idempotency_key', { length: 128 }).notNull().unique(),
  frequency: deliveryFrequencyEnum('frequency').notNull(),
  jobIds: jsonb('job_ids').$type<string[]>().notNull().default([]),
  status: deliveryStatusEnum('status').notNull().default('queued'),
  providerMessageId: varchar('provider_message_id', { length: 240 }),
  attemptCount: integer('attempt_count').notNull().default(0),
  lastError: text('last_error'),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
})

