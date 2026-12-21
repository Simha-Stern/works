import { and, asc, count, desc, eq, gte, ilike, lte, or, sql, type SQL } from 'drizzle-orm'
import { getDatabase } from '../services/db/database.service'
import { AppError } from '../services/http/app-error'
import {
  createJob as writeJob,
  deleteJob as deleteJobRecord,
  hasJobUpdateFields,
  updateJob as updateJobRecord,
  changeJobStatus as changeJobStatusRecord,
  listJobHistory as listJobHistoryRecord,
  publishJob as publishJobRecord,
  unpublishJob as unpublishJobRecord,
  type JobCreateInput,
  type JobUpdateInput,
  type JobAuditContext,
  type JobPublicationInput
} from '../features/jobs/jobs.write'
import { jobs, type Job } from '../features/jobs/jobs.schema'

export interface JobListQuery {
  limit?: number
  offset?: number
  tenantId?: string
  status?: Job['status']
  visibility?: Job['visibility']
  search?: string
  sortBy?: 'createdAt' | 'updatedAt' | 'title'
  sortOrder?: 'asc' | 'desc'
  category?: string
  subcategory?: string
  region?: string
  employmentScope?: string
  salaryMin?: number
  salaryMax?: number
  salaryFrom?: number
  salaryTo?: number
  experience?: string
  education?: string
  dateFrom?: string
  dateTo?: string
  publishedFrom?: string
  publishedTo?: string
}

export async function listJobs (query: JobListQuery): Promise<{ data: Job[]; total: number }> {
  const salaryMinimum = query.salaryMin ?? query.salaryFrom
  const salaryMaximum = query.salaryMax ?? query.salaryTo
  const dateStart = query.dateFrom ?? query.publishedFrom
  const dateEnd = query.dateTo ?? query.publishedTo

  if (salaryMinimum != null && salaryMaximum != null && salaryMinimum > salaryMaximum) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Salary minimum cannot exceed salary maximum')
  }
  if (dateStart && dateEnd && dateStart > dateEnd) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Date from cannot be after date to')
  }

  const database = getDatabase()
  const filters: SQL[] = []

  if (query.tenantId) filters.push(eq(jobs.tenantId, query.tenantId))
  if (query.status) filters.push(eq(jobs.status, query.status))
  if (query.visibility) filters.push(eq(jobs.visibility, query.visibility))
  if (query.category) filters.push(ilike(jobs.category, `%${query.category}%`))
  if (query.subcategory) filters.push(ilike(jobs.subcategory, `%${query.subcategory}%`))
  if (query.region) {
    filters.push(sql`${jobs.locations}::text ILIKE ${`%${query.region}%`}`)
  }
  if (query.employmentScope) filters.push(ilike(jobs.employmentScope, `%${query.employmentScope}%`))
  if (salaryMinimum != null) filters.push(gte(jobs.salaryMax, salaryMinimum))
  if (salaryMaximum != null) filters.push(lte(jobs.salaryMin, salaryMaximum))
  if (query.experience) {
    filters.push(sql`${jobs.requirements}->>'experience' ILIKE ${`%${query.experience}%`}`)
  }
  if (query.education) {
    filters.push(sql`${jobs.requirements}->>'education' ILIKE ${`%${query.education}%`}`)
  }
  if (dateStart) filters.push(gte(jobs.originalPublicationDate, dateStart))
  if (dateEnd) filters.push(lte(jobs.originalPublicationDate, dateEnd))
  if (query.search) {
    const pattern = `%${query.search}%`
    const searchFilter = or(
      ilike(jobs.title, pattern),
      ilike(jobs.companyName, pattern),
      ilike(jobs.description, pattern)
    )
    if (searchFilter) filters.push(searchFilter)
  }

  const where = filters.length ? and(...filters) : undefined
  const sortColumn = {
    createdAt: jobs.createdAt,
    updatedAt: jobs.updatedAt,
    title: jobs.title
  }[query.sortBy ?? 'createdAt']
  const ordering = query.sortOrder === 'asc' ? asc(sortColumn) : desc(sortColumn)

  const [data, [countResult]] = await Promise.all([
    database.select().from(jobs).where(where).orderBy(ordering).limit(query.limit ?? 20).offset(query.offset ?? 0),
    database.select({ total: count() }).from(jobs).where(where)
  ])

  return { data, total: countResult?.total ?? 0 }
}

export async function getJob (id: string): Promise<Job | null> {
  const [job] = await getDatabase().select().from(jobs).where(eq(jobs.id, id)).limit(1)
  return job ?? null
}

export async function createJob (
  input: JobCreateInput,
  idempotencyKey: string,
  context: JobAuditContext
): Promise<Job> {
  return writeJob(input, idempotencyKey, context)
}

export async function updateJob (id: string, input: JobUpdateInput, context: JobAuditContext): Promise<Job> {
  if (!hasJobUpdateFields(input)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'At least one field must be provided')
  }

  if (input.status) {
    throw new AppError(400, 'STATUS_CHANGE_REQUIRED', 'Use the status transition endpoint to change job status')
  }

  const job = await updateJobRecord(id, input, context)
  if (!job) throw new AppError(404, 'JOB_NOT_FOUND', 'Job not found')
  return job
}

export async function deleteJob (id: string, context: JobAuditContext): Promise<Job> {
  const job = await deleteJobRecord(id, context)
  if (!job) throw new AppError(404, 'JOB_NOT_FOUND', 'Job not found')
  return job
}

export async function changeJobStatus (
  id: string,
  status: Job['status'],
  context: JobAuditContext,
  reason?: string
): Promise<Job> {
  const job = await changeJobStatusRecord(id, status, context, reason)
  if (!job) throw new AppError(404, 'JOB_NOT_FOUND', 'Job not found')
  return job
}

export async function listJobHistory (id: string) {
  const job = await getJob(id)
  if (!job) throw new AppError(404, 'JOB_NOT_FOUND', 'Job not found')
  return listJobHistoryRecord(id)
}

export async function publishJob (
  id: string,
  input: JobPublicationInput,
  idempotencyKey: string,
  context: JobAuditContext
): Promise<Job> {
  return publishJobRecord(id, input, idempotencyKey, context)
}

export async function unpublishJob (
  id: string,
  idempotencyKey: string,
  context: JobAuditContext
): Promise<Job> {
  return unpublishJobRecord(id, idempotencyKey, context)
}
