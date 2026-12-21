import { and, asc, eq, lt, lte } from 'drizzle-orm'
import { getDatabase } from '../../services/db/database.service'
import { AppError } from '../../services/http/app-error'
import { auditLogs, jobs, jobHistory, type Job } from '../jobs/jobs.schema'
import { asyncTasks, jobExpiryDecisions, retentionPolicies, type asyncTaskTypes } from './reliability.schema'
import { emailAttachments, extractionAttempts } from '../email-ingestion/email-ingestion.schema'
import { subscribers, subscriptionEvents } from '../subscriptions/subscriptions.schema'
import { purgeEmailsOlderThan } from '../../servers/email-ingestion.server'

type AsyncTaskType = (typeof asyncTaskTypes)[number]

export function defaultExpiryDays (): number {
  const value = Number(process.env.JOB_DEFAULT_EXPIRY_DAYS ?? 30)
  return Number.isFinite(value) && value > 0 ? value : 30
}

export function calculateJobExpiry (job: Pick<Job, 'applicationDeadline' | 'publishedAt' | 'createdAt'>): Date {
  if (job.applicationDeadline) {
    const deadline = new Date(`${job.applicationDeadline}T23:59:59.999Z`)
    if (!Number.isNaN(deadline.getTime())) return deadline
  }
  const base = job.publishedAt ?? job.createdAt
  return new Date(base.getTime() + defaultExpiryDays() * 24 * 60 * 60 * 1000)
}

export function calculateExpiryNotification (expiresAt: Date): Date {
  const days = Number(process.env.JOB_EXPIRY_NOTIFY_DAYS ?? 7)
  const safeDays = Number.isFinite(days) && days >= 0 ? days : 7
  return new Date(expiresAt.getTime() - safeDays * 24 * 60 * 60 * 1000)
}

export async function enqueueTask (
  type: AsyncTaskType,
  idempotencyKey: string,
  payload: Record<string, unknown>,
  options: { priority?: number; maxAttempts?: number; availableAt?: Date } = {}
): Promise<typeof asyncTasks.$inferSelect> {
  const database = getDatabase()
  const [existing] = await database.select().from(asyncTasks)
    .where(eq(asyncTasks.idempotencyKey, idempotencyKey)).limit(1)
  if (existing) return existing
  const [created] = await database.insert(asyncTasks).values({
    type,
    idempotencyKey,
    payload,
    priority: options.priority ?? 100,
    maxAttempts: options.maxAttempts ?? 5,
    availableAt: options.availableAt ?? new Date()
  }).onConflictDoNothing().returning()
  if (created) return created
  const [conflict] = await database.select().from(asyncTasks)
    .where(eq(asyncTasks.idempotencyKey, idempotencyKey)).limit(1)
  if (!conflict) throw new Error('Task enqueue did not return a row')
  return conflict
}

export async function listTasks (limit = 50): Promise<typeof asyncTasks.$inferSelect[]> {
  return getDatabase().select().from(asyncTasks)
    .orderBy(asc(asyncTasks.priority), asc(asyncTasks.createdAt)).limit(limit)
}

export async function retryTask (id: string): Promise<typeof asyncTasks.$inferSelect> {
  const database = getDatabase()
  const [task] = await database.select().from(asyncTasks).where(eq(asyncTasks.id, id)).limit(1)
  if (!task) throw new AppError(404, 'TASK_NOT_FOUND', 'Task not found')
  if (task.status !== 'failed' && task.status !== 'dead_letter') {
    throw new AppError(409, 'TASK_NOT_RETRYABLE', 'Only failed or dead-letter tasks can be retried')
  }
  const [retried] = await database.update(asyncTasks).set({
    status: 'pending',
    attempts: 0,
    availableAt: new Date(),
    startedAt: null,
    finishedAt: null,
    lockedAt: null,
    lastError: null,
    updatedAt: new Date()
  }).where(eq(asyncTasks.id, id)).returning()
  return retried
}

export async function scanExpiredJobs (): Promise<{ expired: number; notifications: number }> {
  const database = getDatabase()
  const now = new Date()
  const due = await database.select().from(jobs).where(and(
    lte(jobs.expiresAt, now),
    eq(jobs.status, 'published')
  ))
  for (const job of due) {
    await enqueueTask('job_expiry', `job-expiry:${job.id}:${job.expiresAt?.toISOString() ?? now.toISOString()}`, {
      jobId: job.id,
      expiresAt: job.expiresAt?.toISOString(),
      reason: 'system_expiry'
    }, { priority: 10, maxAttempts: 5 })
  }
  const notificationWindow = await database.select().from(jobs).where(and(
    lte(jobs.expiryNotificationAt, now),
    eq(jobs.status, 'published')
  ))
  return { expired: due.length, notifications: notificationWindow.length }
}

export async function setRetentionPolicy (entity: string, retentionDays: number): Promise<{ id: string; retentionDays: number }> {
  const allowed = new Set(['emails', 'extraction_results', 'subscribers', 'audit_logs', 'attachments'])
  if (!allowed.has(entity)) throw new AppError(400, 'VALIDATION_ERROR', 'Unknown retention entity')
  const [policy] = await getDatabase().insert(retentionPolicies).values({
    id: entity,
    retentionDays,
    updatedAt: new Date()
  }).onConflictDoUpdate({
    target: retentionPolicies.id,
    set: { retentionDays, updatedAt: new Date() }
  }).returning()
  return { id: policy.id, retentionDays: policy.retentionDays }
}

export async function listRetentionPolicies (): Promise<typeof retentionPolicies.$inferSelect[]> {
  return getDatabase().select().from(retentionPolicies).orderBy(asc(retentionPolicies.id))
}

export async function processReadyTasks (): Promise<{ processed: number; failed: number }> {
  const database = getDatabase()
  const now = new Date()
  const [task] = await database.select().from(asyncTasks).where(and(
    eq(asyncTasks.status, 'pending'),
    lte(asyncTasks.availableAt, now)
  )).orderBy(asc(asyncTasks.priority), asc(asyncTasks.availableAt)).limit(1)
  if (!task) return { processed: 0, failed: 0 }

  const [running] = await database.update(asyncTasks).set({
    status: 'running',
    startedAt: new Date(),
    lockedAt: new Date(),
    attempts: task.attempts + 1,
    updatedAt: new Date()
  }).where(eq(asyncTasks.id, task.id)).returning()
  if (!running) return { processed: 0, failed: 0 }

  try {
    if (task.type === 'job_expiry') {
      const jobId = typeof task.payload.jobId === 'string' ? task.payload.jobId : null
      if (!jobId) throw new Error('job_expiry task has no jobId')
      const [job] = await database.select().from(jobs).where(eq(jobs.id, jobId)).limit(1)
      if (job && job.status === 'published') {
        const expiresAt = job.expiresAt ?? new Date()
        await database.transaction(async (transaction) => {
          await transaction.update(jobs).set({ status: 'expired', updatedAt: new Date() }).where(eq(jobs.id, jobId))
          await transaction.insert(jobExpiryDecisions).values({
            jobId,
            decision: 'closed',
            reason: typeof task.payload.reason === 'string' ? task.payload.reason : 'system_expiry',
            expiresAt,
            actorId: 'system',
            requestId: `worker:${running.id}`
          })
          await transaction.insert(jobHistory).values({
            jobId,
            action: 'status_changed',
            actorId: 'system',
            requestId: `worker:${running.id}`,
            oldStatus: 'published',
            newStatus: 'expired',
            changes: null
          })
          await transaction.insert(auditLogs).values({
            actorId: 'system',
            action: 'expired',
            entityType: 'job',
            entityId: jobId,
            requestId: `worker:${running.id}`
          })
        })
      }
    } else if (task.type === 'retention_purge') {
      const entity = typeof task.payload.entity === 'string' ? task.payload.entity : null
      const retentionDays = typeof task.payload.retentionDays === 'number' ? task.payload.retentionDays : null
      if (!entity || !retentionDays || retentionDays < 1) throw new Error('Invalid retention purge payload')
      const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000)
      if (entity === 'emails') {
        await purgeEmailsOlderThan(retentionDays)
      } else if (entity === 'extraction_results') {
        await database.delete(extractionAttempts).where(lt(extractionAttempts.startedAt, cutoff))
      } else if (entity === 'subscribers') {
        await database.delete(subscriptionEvents).where(lt(subscriptionEvents.createdAt, cutoff))
        await database.delete(subscribers).where(lt(subscribers.createdAt, cutoff))
      } else if (entity === 'audit_logs') {
        await database.delete(auditLogs).where(lt(auditLogs.createdAt, cutoff))
      } else if (entity === 'attachments') {
        await database.delete(emailAttachments).where(lt(emailAttachments.createdAt, cutoff))
      } else {
        throw new Error(`Unknown retention entity ${entity}`)
      }
    } else if (task.type === 'email_delivery') {
      throw new Error('Email delivery provider is not configured')
    } else {
      throw new Error(`Async handler not configured for ${task.type}`)
    }
    await database.update(asyncTasks).set({
      status: 'completed',
      finishedAt: new Date(),
      lockedAt: null,
      lastError: null,
      updatedAt: new Date()
    }).where(eq(asyncTasks.id, task.id))
    return { processed: 1, failed: 0 }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Task processing failed'
    if (running.attempts >= task.maxAttempts) {
      await database.update(asyncTasks).set({
        status: 'dead_letter',
        finishedAt: new Date(),
        lockedAt: null,
        lastError: message,
        updatedAt: new Date()
      }).where(eq(asyncTasks.id, task.id))
    } else {
      const seconds = Math.min(300, 5 * 2 ** Math.max(0, running.attempts - 1))
      await database.update(asyncTasks).set({
        status: 'pending',
        availableAt: new Date(Date.now() + seconds * 1000),
        lockedAt: null,
        lastError: message,
        updatedAt: new Date()
      }).where(eq(asyncTasks.id, task.id))
    }
    return { processed: 0, failed: 1 }
  }
}
