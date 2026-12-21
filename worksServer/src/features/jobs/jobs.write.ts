import { createHash } from 'node:crypto'
import { desc, eq } from 'drizzle-orm'
import { AppError } from '../../services/http/app-error'
import { writeToDatabase } from '../../services/db/write.service'
import type { DatabaseTransaction } from '../../services/db/write.service'
import {
  auditLogs,
  idempotencyKeys,
  jobHistory,
  jobPublicationIdempotency,
  jobs,
  type Job
} from './jobs.schema'
import { calculateJobExpiry, calculateExpiryNotification } from '../reliability/reliability.service'

export type JobCreateInput = Pick<Job, 'title'> & Partial<Omit<Job, 'id' | 'title' | 'createdAt' | 'updatedAt' | 'status'>>
export type JobUpdateInput = Partial<Omit<Job, 'id' | 'createdAt' | 'updatedAt'>>

export type JobAuditContext = {
  actorId: string
  requestId: string
}

type JobChanges = Record<string, { from: unknown; to: unknown }>

const allowedStatusTransitions: Record<Job['status'], readonly Job['status'][]> = {
  new: ['pending_review', 'rejected'],
  pending_review: ['needs_correction', 'approved', 'rejected'],
  needs_correction: ['pending_review', 'rejected'],
  approved: ['published', 'rejected', 'closed'],
  published: ['closed', 'expired'],
  rejected: ['new'],
  closed: ['published'],
  expired: ['published']
}

function stableStringify (value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value).sort(([left], [right]) => left.localeCompare(right))
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

function assertSalaryDetails (
  min: number | null | undefined,
  max: number | null | undefined,
  currency: string | null | undefined,
  unit: string | null | undefined
): void {
  if (min != null && max != null && min > max) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Salary minimum cannot exceed salary maximum', [
      { field: 'salaryMax', message: 'Must be greater than or equal to salaryMin' }
    ])
  }

  if ((min != null || max != null) && !currency) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Salary currency is required when a numeric salary is provided', [
      { field: 'salaryCurrency', message: 'Required with salaryMin or salaryMax' }
    ])
  }
  if ((min != null || max != null) && !unit) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Salary unit is required when a numeric salary is provided', [
      { field: 'salaryUnit', message: 'Required with salaryMin or salaryMax' }
    ])
  }
}

function getJobChanges (before: Job, after: Job): JobChanges {
  const changes: JobChanges = {}
  for (const key of Object.keys(after) as (keyof Job)[]) {
    if (key === 'createdAt' || key === 'updatedAt') continue
    if (stableStringify(before[key]) !== stableStringify(after[key])) {
      changes[key] = { from: before[key], to: after[key] }
    }
  }
  return changes
}

async function writeJobAudit (
  transaction: DatabaseTransaction,
  jobId: string,
  action: 'created' | 'updated' | 'status_changed' | 'deleted',
  context: JobAuditContext,
  oldStatus?: Job['status'] | null,
  newStatus?: Job['status'] | null,
  changes?: JobChanges
): Promise<void> {
  await transaction.insert(jobHistory).values({
    jobId,
    action,
    actorId: context.actorId,
    requestId: context.requestId,
    oldStatus: oldStatus ?? null,
    newStatus: newStatus ?? null,
    changes: changes && Object.keys(changes).length > 0 ? changes : null
  })
  await transaction.insert(auditLogs).values({
    actorId: context.actorId,
    action,
    entityType: 'job',
    entityId: jobId,
    requestId: context.requestId
  })
}

export function assertJobStatusTransition (current: Job['status'], next: Job['status']): void {
  if (current !== next && !allowedStatusTransitions[current].includes(next)) {
    throw new AppError(409, 'INVALID_STATUS_TRANSITION', `Cannot change job status from ${current} to ${next}`)
  }
}

export async function createJob (
  input: JobCreateInput,
  idempotencyKey: string,
  context: JobAuditContext = { actorId: 'unknown', requestId: 'unknown' }
): Promise<Job> {
  assertSalaryDetails(input.salaryMin, input.salaryMax, input.salaryCurrency, input.salaryUnit)
  const requestHash = createHash('sha256').update(stableStringify(input)).digest('hex')

  return writeToDatabase(async (transaction) => {
    const [reserved] = await transaction
      .insert(idempotencyKeys)
      .values({ key: idempotencyKey, requestHash })
      .onConflictDoNothing()
      .returning()

    if (!reserved) {
      const [existing] = await transaction
        .select()
        .from(idempotencyKeys)
        .where(eq(idempotencyKeys.key, idempotencyKey))
        .limit(1)

      if (!existing || !existing.response) {
        throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'An operation with this Idempotency-Key is already in progress')
      }
      if (existing.requestHash !== requestHash) {
        throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'Idempotency-Key was already used with a different request')
      }

      return {
        ...existing.response,
        createdAt: new Date(existing.response.createdAt),
        updatedAt: new Date(existing.response.updatedAt),
        publishedAt: existing.response.publishedAt ? new Date(existing.response.publishedAt) : null
      }
    }

    const now = new Date()
    const expiresAt = input.applicationDeadline
      ? calculateJobExpiry({ applicationDeadline: input.applicationDeadline, publishedAt: null, createdAt: now })
      : calculateJobExpiry({ applicationDeadline: null, publishedAt: null, createdAt: now })
    const [job] = await transaction.insert(jobs).values({
      ...input,
      expiresAt,
      expiryNotificationAt: calculateExpiryNotification(expiresAt),
      expiryPolicy: input.applicationDeadline ? 'application_deadline' : 'system_default'
    }).returning()
    if (!job) throw new Error('Job insert did not return a row')
    await writeJobAudit(
      transaction,
      job.id,
      'created',
      context,
      null,
      job.status
    )

    await transaction
      .update(idempotencyKeys)
      .set({
        response: {
          ...job,
          createdAt: job.createdAt.toISOString(),
          updatedAt: job.updatedAt.toISOString(),
          publishedAt: job.publishedAt?.toISOString() ?? null
        }
      })
      .where(eq(idempotencyKeys.key, idempotencyKey))

    return job
  })
}

export async function updateJob (
  id: string,
  input: JobUpdateInput,
  context: JobAuditContext = { actorId: 'unknown', requestId: 'unknown' }
): Promise<Job | null> {
  return writeToDatabase(async (transaction) => {
    const [current] = await transaction
      .select()
      .from(jobs)
      .where(eq(jobs.id, id))
      .for('update')
      .limit(1)

    if (!current) return null

    if (input.status) assertJobStatusTransition(current.status, input.status)

    const salaryMin = input.salaryMin === undefined ? current.salaryMin : input.salaryMin
    const salaryMax = input.salaryMax === undefined ? current.salaryMax : input.salaryMax
    const salaryCurrency = input.salaryCurrency === undefined ? current.salaryCurrency : input.salaryCurrency
    const salaryUnit = input.salaryUnit === undefined ? current.salaryUnit : input.salaryUnit
    assertSalaryDetails(salaryMin, salaryMax, salaryCurrency, salaryUnit)

    const [updated] = await transaction
      .update(jobs)
      .set({
        ...input,
        expiresAt: input.applicationDeadline === undefined
          ? current.expiresAt
          : calculateJobExpiry({
              applicationDeadline: input.applicationDeadline,
              publishedAt: current.publishedAt,
              createdAt: current.createdAt
            }),
        expiryNotificationAt: input.applicationDeadline === undefined
          ? current.expiryNotificationAt
          : calculateExpiryNotification(calculateJobExpiry({
              applicationDeadline: input.applicationDeadline,
              publishedAt: current.publishedAt,
              createdAt: current.createdAt
            })),
        expiryPolicy: input.applicationDeadline === undefined
          ? current.expiryPolicy
          : input.applicationDeadline ? 'application_deadline' : 'system_default',
        updatedAt: new Date()
      })
      .where(eq(jobs.id, id))
      .returning()

    if (!updated) return null
    await writeJobAudit(
      transaction,
      id,
      'updated',
      context,
      current.status,
      updated.status,
      getJobChanges(current, updated)
    )
    return updated
  })
}

export async function deleteJob (
  id: string,
  context: JobAuditContext = { actorId: 'unknown', requestId: 'unknown' }
): Promise<Job | null> {
  return writeToDatabase(async (transaction) => {
    const [deleted] = await transaction.delete(jobs).where(eq(jobs.id, id)).returning()
    if (!deleted) return null
    await writeJobAudit(
      transaction,
      id,
      'deleted',
      context,
      deleted.status,
      null
    )
    return deleted
  })
}

export async function changeJobStatus (
  id: string,
  nextStatus: Job['status'],
  context: JobAuditContext,
  reason?: string
): Promise<Job | null> {
  return writeToDatabase(async (transaction) => {
    const [current] = await transaction
      .select()
      .from(jobs)
      .where(eq(jobs.id, id))
      .for('update')
      .limit(1)

    if (!current) return null
    assertJobStatusTransition(current.status, nextStatus)

    const [updated] = await transaction
      .update(jobs)
      .set({
        status: nextStatus,
        reviewNote: reason?.trim() || current.reviewNote,
        reviewRequestedAt: nextStatus === 'needs_correction' ? new Date() : current.reviewRequestedAt,
        updatedAt: new Date()
      })
      .where(eq(jobs.id, id))
      .returning()
    if (!updated) return null

    await writeJobAudit(
      transaction,
      id,
      'status_changed',
      context,
      current.status,
      updated.status
    )
    return updated
  })
}

export type JobPublicationInput = {
  visibility: Job['visibility']
  hideCompanyName?: boolean
}

export async function publishJob (
  id: string,
  input: JobPublicationInput,
  idempotencyKey: string,
  context: JobAuditContext
): Promise<Job> {
  if (input.visibility !== 'public' && input.visibility !== 'members' && input.visibility !== 'targeted') {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid publication visibility')
  }

  const requestHash = createHash('sha256')
    .update(stableStringify({ jobId: id, action: 'publish', ...input }))
    .digest('hex')

  return writeToDatabase(async (transaction) => {
    const [reserved] = await transaction
      .insert(jobPublicationIdempotency)
      .values({ key: idempotencyKey, requestHash, jobId: id })
      .onConflictDoNothing()
      .returning()

    if (!reserved) {
      const [existing] = await transaction
        .select()
        .from(jobPublicationIdempotency)
        .where(eq(jobPublicationIdempotency.key, idempotencyKey))
        .limit(1)
      if (!existing || !existing.response) {
        throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'This publication operation is already in progress')
      }
      if (existing.requestHash !== requestHash || existing.jobId !== id) {
        throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'Idempotency-Key was already used for another publication')
      }
      return {
        ...existing.response,
        createdAt: new Date(existing.response.createdAt),
        updatedAt: new Date(existing.response.updatedAt),
        publishedAt: existing.response.publishedAt ? new Date(existing.response.publishedAt) : null
      }
    }

    const [current] = await transaction
      .select()
      .from(jobs)
      .where(eq(jobs.id, id))
      .for('update')
      .limit(1)
    if (!current) throw new AppError(404, 'JOB_NOT_FOUND', 'Job not found')
    if (current.status !== 'approved' && current.status !== 'published') {
      throw new AppError(409, 'JOB_NOT_APPROVED', 'Only approved or already published jobs can be published')
    }

    const nextStatus = current.status === 'published' ? current.status : 'published'
    const [published] = await transaction
      .update(jobs)
      .set({
        status: nextStatus,
        visibility: input.visibility,
        hideCompanyName: input.hideCompanyName ?? current.hideCompanyName,
        publishedAt: current.publishedAt ?? new Date(),
        expiresAt: current.applicationDeadline
          ? calculateJobExpiry({ applicationDeadline: current.applicationDeadline, publishedAt: current.publishedAt ?? new Date(), createdAt: current.createdAt })
          : calculateJobExpiry({ applicationDeadline: null, publishedAt: current.publishedAt ?? new Date(), createdAt: current.createdAt }),
        expiryNotificationAt: calculateExpiryNotification(
          current.applicationDeadline
            ? calculateJobExpiry({ applicationDeadline: current.applicationDeadline, publishedAt: current.publishedAt ?? new Date(), createdAt: current.createdAt })
            : calculateJobExpiry({ applicationDeadline: null, publishedAt: current.publishedAt ?? new Date(), createdAt: current.createdAt })
        ),
        expiryPolicy: current.applicationDeadline ? 'application_deadline' : 'system_default',
        updatedAt: new Date()
      })
      .where(eq(jobs.id, id))
      .returning()
    if (!published) throw new Error('Job publication did not return a row')

    await writeJobAudit(
      transaction,
      id,
      'status_changed',
      context,
      current.status,
      published.status
    )
    await transaction
      .update(jobPublicationIdempotency)
      .set({
        response: {
          ...published,
          createdAt: published.createdAt.toISOString(),
          updatedAt: published.updatedAt.toISOString(),
          publishedAt: published.publishedAt?.toISOString() ?? null
        }
      })
      .where(eq(jobPublicationIdempotency.key, idempotencyKey))
    return published
  })
}

export async function unpublishJob (
  id: string,
  idempotencyKey: string,
  context: JobAuditContext
): Promise<Job> {
  const requestHash = createHash('sha256')
    .update(stableStringify({ jobId: id, action: 'unpublish' }))
    .digest('hex')

  return writeToDatabase(async (transaction) => {
    const [reserved] = await transaction
      .insert(jobPublicationIdempotency)
      .values({ key: idempotencyKey, requestHash, jobId: id })
      .onConflictDoNothing()
      .returning()

    if (!reserved) {
      const [existing] = await transaction
        .select()
        .from(jobPublicationIdempotency)
        .where(eq(jobPublicationIdempotency.key, idempotencyKey))
        .limit(1)
      if (!existing || !existing.response) {
        throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'This publication operation is already in progress')
      }
      if (existing.requestHash !== requestHash || existing.jobId !== id) {
        throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'Idempotency-Key was already used for another publication')
      }
      return {
        ...existing.response,
        createdAt: new Date(existing.response.createdAt),
        updatedAt: new Date(existing.response.updatedAt),
        publishedAt: existing.response.publishedAt ? new Date(existing.response.publishedAt) : null
      }
    }

    const [current] = await transaction
      .select()
      .from(jobs)
      .where(eq(jobs.id, id))
      .for('update')
      .limit(1)
    if (!current) throw new AppError(404, 'JOB_NOT_FOUND', 'Job not found')
    if (current.status !== 'published') {
      throw new AppError(409, 'JOB_NOT_PUBLISHED', 'Only published jobs can be unpublished')
    }

    const [closed] = await transaction
      .update(jobs)
      .set({ status: 'closed', publishedAt: null, updatedAt: new Date() })
      .where(eq(jobs.id, id))
      .returning()
    if (!closed) throw new Error('Job unpublication did not return a row')

    await writeJobAudit(
      transaction,
      id,
      'status_changed',
      context,
      current.status,
      closed.status
    )
    await transaction
      .update(jobPublicationIdempotency)
      .set({
        response: {
          ...closed,
          createdAt: closed.createdAt.toISOString(),
          updatedAt: closed.updatedAt.toISOString(),
          publishedAt: null
        }
      })
      .where(eq(jobPublicationIdempotency.key, idempotencyKey))
    return closed
  })
}

export async function listJobHistory (jobId: string): Promise<typeof jobHistory.$inferSelect[]> {
  return writeToDatabase(async (transaction) => transaction
    .select()
    .from(jobHistory)
    .where(eq(jobHistory.jobId, jobId))
    .orderBy(desc(jobHistory.createdAt)))
}

export function hasJobUpdateFields (input: JobUpdateInput): boolean {
  return Object.keys(input).length > 0
}
