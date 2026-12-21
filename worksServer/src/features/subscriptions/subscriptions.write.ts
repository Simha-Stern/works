import { createHash, randomBytes } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { and, inArray } from 'drizzle-orm'
import nodemailer from 'nodemailer'
import { getDatabase } from '../../services/db/database.service'
import { AppError } from '../../services/http/app-error'
import {
  subscribers,
  subscriptionEvents,
  audiences,
  audienceMembers,
  suppressions,
  subscriptionDeliveries,
  type SubscriberPreferences
} from './subscriptions.schema'
import { jobs } from '../jobs/jobs.schema'

export type RegisterSubscriberInput = {
  email: string
  consentTextVersion: string
  preferences?: Partial<Omit<SubscriberPreferences, 'frequency'>> & {
    frequency?: SubscriberPreferences['frequency']
  }
  requestIp?: string
  userAgent?: string
  requestId: string
}

function tokenHash (token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

function newToken (): string {
  return randomBytes(32).toString('base64url')
}

function normalizeEmail (email: string): string {
  return email.trim().toLowerCase()
}

function defaultPreferences (preferences?: RegisterSubscriberInput['preferences']): SubscriberPreferences {
  return {
    categories: preferences?.categories ?? [],
    regions: preferences?.regions ?? [],
    employmentScopes: preferences?.employmentScopes ?? [],
    salaryMin: preferences?.salaryMin ?? null,
    salaryMax: preferences?.salaryMax ?? null,
    frequency: preferences?.frequency ?? 'weekly',
    audienceGroupIds: preferences?.audienceGroupIds ?? []
  }
}

function ipHash (ip?: string): string | undefined {
  if (!ip) return undefined
  return createHash('sha256').update(ip).digest('hex')
}

export async function registerSubscriber (input: RegisterSubscriberInput): Promise<{
  id: string
  status: 'pending'
  verificationToken: string
  manageToken: string
}> {
  const db = getDatabase()
  const email = normalizeEmail(input.email)
  const existingRows = await db.select().from(subscribers).where(eq(subscribers.email, email)).limit(1)
  const existing = existingRows[0]

  if (existing) {
    if (existing.status === 'unsubscribed') {
      throw new AppError(409, 'SUBSCRIBER_REMOVED', 'This address was removed; use the subscription restoration flow')
    }
    throw new AppError(409, 'SUBSCRIBER_EXISTS', 'This address is already registered')
  }

  const verificationToken = newToken()
  const manageToken = newToken()
  const now = new Date()

  const inserted = await db.insert(subscribers).values({
    email,
    status: 'pending',
    consentGranted: true,
    consentTextVersion: input.consentTextVersion,
    consentedAt: now,
    verificationTokenHash: tokenHash(verificationToken),
    verificationSentAt: now,
    manageTokenHash: tokenHash(manageToken),
    preferences: defaultPreferences(input.preferences)
  }).returning({ id: subscribers.id })

  await db.insert(subscriptionEvents).values({
    subscriberId: inserted[0].id,
    eventType: 'consent_granted',
    consentTextVersion: input.consentTextVersion,
    sourceIpHash: ipHash(input.requestIp),
    userAgent: input.userAgent?.slice(0, 500),
    requestId: input.requestId
  })
  await db.insert(subscriptionEvents).values({
    subscriberId: inserted[0].id,
    eventType: 'verification_sent',
    consentTextVersion: input.consentTextVersion,
    sourceIpHash: ipHash(input.requestIp),
    userAgent: input.userAgent?.slice(0, 500),
    requestId: input.requestId
  })

  return { id: inserted[0].id, status: 'pending', verificationToken, manageToken }
}

export async function verifySubscriber (verificationToken: string, requestId: string): Promise<{ status: 'active' }> {
  const db = getDatabase()
  const hash = tokenHash(verificationToken)
  const subscriberRows = await db.select().from(subscribers)
    .where(eq(subscribers.verificationTokenHash, hash))
    .limit(1)
  const subscriber = subscriberRows[0]
  if (!subscriber) throw new AppError(404, 'VERIFICATION_TOKEN_INVALID', 'Invalid or expired verification token')

  await db.update(subscribers).set({
    status: 'active',
    verifiedAt: new Date(),
    verificationTokenHash: null,
    updatedAt: new Date()
  }).where(eq(subscribers.id, subscriber.id))
  await db.insert(subscriptionEvents).values({
    subscriberId: subscriber.id,
    eventType: 'verified',
    consentTextVersion: subscriber.consentTextVersion,
    requestId
  })
  return { status: 'active' }
}

export async function getSubscriberByManageToken (manageToken: string) {
  const db = getDatabase()
  let subscriberRows = await db.select().from(subscribers)
    .where(eq(subscribers.manageTokenHash, tokenHash(manageToken)))
    .limit(1)
  if (!subscriberRows[0]) {
    subscriberRows = await db.select().from(subscribers)
      .where(eq(subscribers.manageTokenHash, manageToken))
      .limit(1)
  }
  const subscriber = subscriberRows[0]
  if (!subscriber) throw new AppError(404, 'MANAGE_TOKEN_INVALID', 'Invalid subscription management token')
  return subscriber
}

export async function updateSubscriberPreferences (
  manageToken: string,
  preferences: SubscriberPreferences,
  requestId: string
) {
  const db = getDatabase()
  const subscriber = await getSubscriberByManageToken(manageToken)
  await db.update(subscribers).set({
    preferences,
    updatedAt: new Date()
  }).where(eq(subscribers.id, subscriber.id))
  await db.insert(subscriptionEvents).values({
    subscriberId: subscriber.id,
    eventType: 'preferences_updated',
    consentTextVersion: subscriber.consentTextVersion,
    requestId
  })
  return { id: subscriber.id, status: subscriber.status, preferences }
}

export async function unsubscribeSubscriber (manageToken: string, requestId: string) {
  const db = getDatabase()
  const subscriber = await getSubscriberByManageToken(manageToken)
  const now = new Date()
  await db.update(subscribers).set({
    status: 'unsubscribed',
    consentGranted: false,
    unsubscribedAt: now,
    updatedAt: now
  }).where(eq(subscribers.id, subscriber.id))
  await db.insert(subscriptionEvents).values([
    {
      subscriberId: subscriber.id,
      eventType: 'consent_revoked',
      consentTextVersion: subscriber.consentTextVersion,
      requestId
    },
    {
      subscriberId: subscriber.id,
      eventType: 'unsubscribed',
      consentTextVersion: subscriber.consentTextVersion,
      requestId
    }
  ])
  return { status: 'unsubscribed' as const }
}

export async function createAudience (name: string, description: string | undefined, requestId: string) {
  const db = getDatabase()
  const inserted = await db.insert(audiences).values({ name: name.trim(), description }).returning()
  return inserted[0]
}

export async function addAudienceMember (audienceId: string, subscriberId: string) {
  const db = getDatabase()
  const [audience] = await db.select().from(audiences).where(eq(audiences.id, audienceId)).limit(1)
  if (!audience) throw new AppError(404, 'AUDIENCE_NOT_FOUND', 'Audience not found')
  const [subscriber] = await db.select().from(subscribers).where(eq(subscribers.id, subscriberId)).limit(1)
  if (!subscriber) throw new AppError(404, 'SUBSCRIBER_NOT_FOUND', 'Subscriber not found')
  const [existing] = await db.select().from(audienceMembers)
    .where(and(eq(audienceMembers.audienceId, audienceId), eq(audienceMembers.subscriberId, subscriberId)))
    .limit(1)
  if (existing) return existing
  const inserted = await db.insert(audienceMembers).values({ audienceId, subscriberId }).returning()
  return inserted[0]
}

export async function removeAudienceMember (audienceId: string, subscriberId: string) {
  const db = getDatabase()
  await db.delete(audienceMembers)
    .where(and(eq(audienceMembers.audienceId, audienceId), eq(audienceMembers.subscriberId, subscriberId)))
  return { audienceId, subscriberId }
}

export function emailHash (email: string): string {
  return createHash('sha256').update(email.trim().toLowerCase()).digest('hex')
}

export async function addSuppression (
  email: string,
  reason: 'unsubscribe' | 'bounce' | 'complaint' | 'manual',
  details: string | undefined,
  requestId: string
) {
  const db = getDatabase()
  const normalizedEmail = email.trim().toLowerCase()
  const hash = emailHash(normalizedEmail)
  await db.insert(suppressions).values({ emailHash: hash, reason, details }).onConflictDoUpdate({
    target: suppressions.emailHash,
    set: { reason, details }
  })
  const subscriberRows = await db.select().from(subscribers).where(eq(subscribers.email, normalizedEmail)).limit(1)
  const subscriber = subscriberRows[0]
  if (subscriber) {
    const now = new Date()
    await db.update(subscribers).set({
      status: reason === 'complaint' ? 'unsubscribed' : subscriber.status,
      consentGranted: reason === 'unsubscribe' || reason === 'complaint' ? false : subscriber.consentGranted,
      unsubscribedAt: reason === 'unsubscribe' || reason === 'complaint' ? now : subscriber.unsubscribedAt,
      updatedAt: now
    }).where(eq(subscribers.id, subscriber.id))
    await db.insert(subscriptionEvents).values({
      subscriberId: subscriber.id,
      eventType: 'suppression_added',
      requestId,
      consentTextVersion: subscriber.consentTextVersion
    })
  }
  return { suppressed: true }
}

export async function isSuppressed (email: string): Promise<boolean> {
  const db = getDatabase()
  const [row] = await db.select({ emailHash: suppressions.emailHash })
    .from(suppressions)
    .where(eq(suppressions.emailHash, emailHash(email)))
    .limit(1)
  return Boolean(row)
}

function matchesJobPreference (job: typeof jobs.$inferSelect, subscriber: typeof subscribers.$inferSelect): boolean {
  const preferences = subscriber.preferences
  if (preferences.categories?.length && job.category && !preferences.categories.includes(job.category)) return false
  if (preferences.regions?.length) {
    const regions = job.locations.map(location => location.region).filter((region): region is string => Boolean(region))
    if (!regions.some(region => preferences.regions?.includes(region))) return false
  }
  if (preferences.employmentScopes?.length && job.employmentScope &&
    !preferences.employmentScopes.includes(job.employmentScope)) return false
  if (preferences.salaryMin != null && job.salaryMax != null && job.salaryMax < preferences.salaryMin) return false
  if (preferences.salaryMax != null && job.salaryMin != null && job.salaryMin > preferences.salaryMax) return false
  if (preferences.audienceGroupIds?.length) {
    if (!job.audienceGroupIds.some(id => preferences.audienceGroupIds?.includes(id))) return false
  }
  return true
}

export async function sendSubscriptionDigest (
  frequency: 'immediate' | 'daily' | 'weekly',
  jobIds: string[],
  idempotencyPrefix: string,
  requestId: string
): Promise<{ queued: number; sent: number; suppressed: number; failed: number }> {
  const db = getDatabase()
  const uniqueJobIds = [...new Set(jobIds)]
  if (!uniqueJobIds.length) return { queued: 0, sent: 0, suppressed: 0, failed: 0 }

  const selectedJobs = await db.select().from(jobs)
    .where(and(inArray(jobs.id, uniqueJobIds), eq(jobs.status, 'published')))
  const subscriberRows = await db.select().from(subscribers)
    .where(and(eq(subscribers.status, 'active'), eq(subscribers.consentGranted, true)))

  let sent = 0
  let suppressed = 0
  let failed = 0
  for (const subscriber of subscriberRows) {
    if (subscriber.preferences.frequency !== frequency) continue
    if (await isSuppressed(subscriber.email)) {
      suppressed++
      continue
    }

    const audienceIds = (await db.select({ audienceId: audienceMembers.audienceId })
      .from(audienceMembers)
      .where(eq(audienceMembers.subscriberId, subscriber.id))).map(row => row.audienceId)
    const matchingJobs = selectedJobs.filter(job =>
      (!job.audienceGroupIds.length || job.audienceGroupIds.some(id => audienceIds.includes(id)))
      && matchesJobPreference(job, subscriber)
    )
    if (!matchingJobs.length) continue

    const key = `${idempotencyPrefix}:${subscriber.id}:${frequency}`
    const [existing] = await db.select().from(subscriptionDeliveries)
      .where(eq(subscriptionDeliveries.idempotencyKey, key)).limit(1)
    if (existing) {
      if (existing.status === 'sent') sent++
      else if (existing.status === 'suppressed') suppressed++
      else if (existing.status === 'failed') failed++
      continue
    }

    const deliveryId = await db.insert(subscriptionDeliveries).values({
      subscriberId: subscriber.id,
      idempotencyKey: key,
      frequency,
      jobIds: matchingJobs.map(job => job.id),
      status: 'queued',
      attemptCount: 0
    }).returning({ id: subscriptionDeliveries.id })

    try {
      let transporter: ReturnType<typeof nodemailer.createTransport>
      if (process.env.MAIL_TRANSPORT === 'json') {
        transporter = nodemailer.createTransport({ jsonTransport: true })
      } else {
        if (!process.env.SMTP_HOST || !process.env.SMTP_FROM) {
          throw new Error('SMTP provider is not configured')
        }
        transporter = nodemailer.createTransport({
          host: process.env.SMTP_HOST,
          port: Number(process.env.SMTP_PORT ?? 587),
          secure: process.env.SMTP_SECURE === 'true',
          auth: process.env.SMTP_USER ? {
            user: process.env.SMTP_USER,
            pass: process.env.SMTP_PASSWORD
          } : undefined
        })
      }

      const baseUrl = (process.env.PUBLIC_BASE_URL ?? 'http://localhost:5173').replace(/\/$/, '')
      const unsubscribeUrl = `${baseUrl}/#/subscriptions/unsubscribe/${encodeURIComponent(subscriber.manageTokenHash)}`
      const preferencesUrl = `${baseUrl}/#/subscriptions/manage/${encodeURIComponent(subscriber.manageTokenHash)}`
      const lines = matchingJobs.map(job => `${job.title}${job.locations[0]?.city ? ` - ${job.locations[0].city}` : ''}`)
      const text = [
        'משרות חדשות עבורך:',
        ...lines.map(line => `- ${line}`),
        '',
        `עדכון העדפות: ${preferencesUrl}`,
        `הסרה: ${unsubscribeUrl}`
      ].join('\n')
      const result = await transporter.sendMail({
        from: process.env.SMTP_FROM ?? 'jobs@example.com',
        to: subscriber.email,
        subject: `משרות חדשות - ${matchingJobs.length}`,
        text,
        html: `<p>משרות חדשות עבורך:</p><ul>${matchingJobs.map(job => `<li>${job.title}</li>`).join('')}</ul><p><a href="${preferencesUrl}">עדכון העדפות</a></p><p><a href="${unsubscribeUrl}">הסרה מדיוור</a></p>`
      })

      await db.update(subscriptionDeliveries).set({
        status: 'sent',
        providerMessageId: String(result.messageId ?? ''),
        attemptCount: 1,
        sentAt: new Date(),
        updatedAt: new Date()
      }).where(eq(subscriptionDeliveries.id, deliveryId[0].id))
      await db.insert(subscriptionEvents).values({
        subscriberId: subscriber.id,
        eventType: 'delivery_sent',
        requestId,
        consentTextVersion: subscriber.consentTextVersion
      })
      sent++
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Delivery failed'
      await db.update(subscriptionDeliveries).set({
        status: 'failed',
        attemptCount: 1,
        lastError: message.slice(0, 4000),
        updatedAt: new Date()
      }).where(eq(subscriptionDeliveries.id, deliveryId[0].id))
      await db.insert(subscriptionEvents).values({
        subscriberId: subscriber.id,
        eventType: 'delivery_failed',
        requestId,
        consentTextVersion: subscriber.consentTextVersion
      })
      failed++
    }
  }
  return { queued: 0, sent, suppressed, failed }
}

export async function reportDeliveryEvent (
  email: string,
  eventType: 'bounce' | 'complaint',
  requestId: string,
  details?: string
) {
  await addSuppression(email, eventType, details, requestId)
  const db = getDatabase()
  const [subscriber] = await db.select().from(subscribers)
    .where(eq(subscribers.email, email.trim().toLowerCase()))
    .limit(1)
  if (subscriber) {
    await db.insert(subscriptionEvents).values({
      subscriberId: subscriber.id,
      eventType,
      requestId,
      consentTextVersion: subscriber.consentTextVersion
    })
  }
  return { eventType, suppressed: true }
}
