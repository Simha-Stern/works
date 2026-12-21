import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify'
import { timingSafeEqual } from 'node:crypto'
import { AppError } from '../services/http/app-error'
import * as jobsServer from '../servers/jobs.server'
import type { JobCreateInput, JobUpdateInput } from '../features/jobs/jobs.write'
import type { JobListQuery } from '../servers/jobs.server'
import type { Job } from '../features/jobs/jobs.schema'

type JobParams = { id: string }
type CreateJobRequest = FastifyRequest<{
  Body: JobCreateInput
  Headers: { 'idempotency-key': string }
}>
type UpdateJobRequest = FastifyRequest<{
  Params: JobParams
  Body: JobUpdateInput
}>
type JobRequest = FastifyRequest<{ Params: JobParams }>
type ListJobsRequest = FastifyRequest<{ Querystring: JobListQuery }>
type AdminJobRequest = FastifyRequest<{
  Params: JobParams
  Headers: { 'x-admin-secret': string }
}>
type AdminCreateJobRequest = FastifyRequest<{
  Body: JobCreateInput
  Headers: { 'x-admin-secret': string; 'idempotency-key': string }
}>
type AdminUpdateJobRequest = FastifyRequest<{
  Params: JobParams
  Body: JobUpdateInput
  Headers: { 'x-admin-secret': string }
}>
type AdminListJobsRequest = FastifyRequest<{
  Querystring: JobListQuery
  Headers: { 'x-admin-secret': string }
}>

type JobRole = 'viewer' | 'editor' | 'operator' | 'approver' | 'manager'

const rolePermissions: Record<JobRole, readonly string[]> = {
  viewer: ['jobs:read'],
  editor: ['jobs:read', 'jobs:edit'],
  operator: ['jobs:read', 'jobs:edit', 'jobs:review'],
  approver: ['jobs:read', 'jobs:edit', 'jobs:review', 'jobs:approve'],
  manager: ['jobs:read', 'jobs:edit', 'jobs:review', 'jobs:approve', 'jobs:delete', 'jobs:admin']
}

function getJobRole (request: FastifyRequest): JobRole {
  const role = request.headers['x-admin-role'] as string | undefined
  return role && role in rolePermissions ? role as JobRole : 'manager'
}

export function assertJobsPermission (request: FastifyRequest, permission: string): JobRole {
  assertJobsAdminSecret(request)
  const role = getJobRole(request)
  if (!rolePermissions[role].includes(permission)) {
    throw new AppError(403, 'FORBIDDEN', 'The administrator role lacks this permission')
  }
  return role
}

function getJobAuditContext (request: FastifyRequest): { actorId: string; requestId: string } {
  const actorId = request.headers['x-admin-actor-id']
  return {
    actorId: typeof actorId === 'string' && actorId.trim() ? actorId.slice(0, 240) : 'unknown',
    requestId: request.id
  }
}

function getTenantId (request: FastifyRequest): string | undefined {
  const tenantId = request.headers['x-tenant-id']
  return typeof tenantId === 'string' && tenantId.trim() ? tenantId.slice(0, 240) : undefined
}

function assertTenantAccess (request: FastifyRequest, job: Job): void {
  const tenantId = getTenantId(request)
  if (tenantId && job.tenantId !== tenantId) {
    throw new AppError(404, 'JOB_NOT_FOUND', 'Job not found')
  }
}

export function assertJobsAdminSecret (request: FastifyRequest): void {
  const configuredSecret = process.env.JOBS_ADMIN_SECRET
  if (!configuredSecret) {
    throw new AppError(503, 'JOBS_ADMIN_NOT_CONFIGURED', 'Jobs administration is not configured')
  }
  const supplied = request.headers['x-admin-secret'] as string | undefined
  if (!supplied || supplied.length !== configuredSecret.length ||
    !timingSafeEqual(Buffer.from(supplied), Buffer.from(configuredSecret))) {
    throw new AppError(401, 'UNAUTHORIZED', 'A valid administrator secret is required')
  }
}

function success (request: FastifyRequest, data: unknown, meta?: Record<string, unknown>) {
  return {
    data,
    ...(meta ? { meta } : {}),
    requestId: request.id
  }
}

function publicJobData (job: Job): Record<string, unknown> {
  const {
    notes: _notes,
    fieldSources: _fieldSources,
    audienceGroupIds: _audienceGroupIds,
    emailDistributionEnabled: _emailDistributionEnabled,
    hideCompanyName,
    ...publicJob
  } = job
  return {
    ...publicJob,
    companyName: hideCompanyName ? null : job.companyName
  }
}

export async function listJobsController (request: ListJobsRequest, reply: FastifyReply) {
  const result = await jobsServer.listJobs({
    ...request.query,
    status: 'published',
    visibility: 'public',
    tenantId: getTenantId(request)
  })
  return reply.send(success(request, result.data.map(publicJobData), {
    total: result.total,
    limit: request.query.limit ?? 20,
    offset: request.query.offset ?? 0
  }))
}

export async function getJobController (request: JobRequest, reply: FastifyReply) {
  const job = await jobsServer.getJob(request.params.id)
  if (!job || job.status !== 'published' || job.visibility !== 'public') {
    throw new AppError(404, 'JOB_NOT_FOUND', 'Job not found')
  }
  assertTenantAccess(request, job)
  return reply.send(success(request, publicJobData(job)))
}

export async function adminListJobsController (request: AdminListJobsRequest, reply: FastifyReply) {
  assertJobsPermission(request, 'jobs:read')
  const tenantId = getTenantId(request)
  const result = await jobsServer.listJobs({ ...request.query, tenantId })
  return reply.send(success(request, result.data, {
    total: result.total,
    limit: request.query.limit ?? 20,
    offset: request.query.offset ?? 0
  }))
}

export async function adminGetJobController (request: AdminJobRequest, reply: FastifyReply) {
  assertJobsPermission(request, 'jobs:read')
  const job = await jobsServer.getJob(request.params.id)
  if (!job) throw new AppError(404, 'JOB_NOT_FOUND', 'Job not found')
  assertTenantAccess(request, job)
  return reply.send(success(request, job))
}

export async function adminCreateJobController (request: AdminCreateJobRequest, reply: FastifyReply) {
  assertJobsPermission(request, 'jobs:edit')
  const tenantId = getTenantId(request)
  const job = await jobsServer.createJob(
    tenantId ? { ...request.body, tenantId } : request.body,
    request.headers['idempotency-key'],
    getJobAuditContext(request)
  )
  return reply.code(201).send(success(request, job))
}

export async function adminUpdateJobController (request: AdminUpdateJobRequest, reply: FastifyReply) {
  assertJobsPermission(request, 'jobs:edit')
  if (request.body.status) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Use the status transition endpoint to change job status')
  }
  const current = await jobsServer.getJob(request.params.id)
  if (!current) throw new AppError(404, 'JOB_NOT_FOUND', 'Job not found')
  assertTenantAccess(request, current)
  const job = await jobsServer.updateJob(request.params.id, request.body, getJobAuditContext(request))
  return reply.send(success(request, job))
}

export async function adminDeleteJobController (request: AdminJobRequest, reply: FastifyReply) {
  assertJobsPermission(request, 'jobs:delete')
  const current = await jobsServer.getJob(request.params.id)
  if (!current) throw new AppError(404, 'JOB_NOT_FOUND', 'Job not found')
  assertTenantAccess(request, current)
  const job = await jobsServer.deleteJob(request.params.id, getJobAuditContext(request))
  return reply.send(success(request, job))
}

export async function createJobController (request: CreateJobRequest, reply: FastifyReply) {
  const job = await jobsServer.createJob(
    request.body,
    request.headers['idempotency-key'],
    getJobAuditContext(request)
  )
  return reply.code(201).send(success(request, job))
}

export async function updateJobController (request: UpdateJobRequest, reply: FastifyReply) {
  const job = await jobsServer.updateJob(request.params.id, request.body, getJobAuditContext(request))
  return reply.send(success(request, job))
}

export async function deleteJobController (request: JobRequest, reply: FastifyReply) {
  const job = await jobsServer.deleteJob(request.params.id, getJobAuditContext(request))
  return reply.send(success(request, job))
}

export async function adminChangeJobStatusController (
  request: FastifyRequest<{
    Params: JobParams
    Body: { status: Job['status']; reason?: string }
    Headers: { 'x-admin-secret': string }
  }>,
  reply: FastifyReply
) {
  const status = request.body.status
  const permission = status === 'pending_review'
    ? 'jobs:review'
    : status === 'needs_correction' || status === 'approved' || status === 'rejected'
      ? 'jobs:approve'
      : 'jobs:approve'
  assertJobsPermission(request, permission)
  const current = await jobsServer.getJob(request.params.id)
  if (!current) throw new AppError(404, 'JOB_NOT_FOUND', 'Job not found')
  assertTenantAccess(request, current)
  const job = await jobsServer.changeJobStatus(
    request.params.id,
    status,
    getJobAuditContext(request),
    request.body.reason
  )
  return reply.send(success(request, job))
}

export async function adminGetJobHistoryController (request: AdminJobRequest, reply: FastifyReply) {
  assertJobsPermission(request, 'jobs:read')
  const current = await jobsServer.getJob(request.params.id)
  if (!current) throw new AppError(404, 'JOB_NOT_FOUND', 'Job not found')
  assertTenantAccess(request, current)
  const history = await jobsServer.listJobHistory(request.params.id)
  return reply.send(success(request, history))
}

export async function adminPublishJobController (
  request: FastifyRequest<{
    Params: JobParams
    Body: { visibility: Job['visibility']; hideCompanyName?: boolean }
    Headers: { 'x-admin-secret': string; 'idempotency-key': string }
  }>,
  reply: FastifyReply
) {
  assertJobsPermission(request, 'jobs:approve')
  const current = await jobsServer.getJob(request.params.id)
  if (!current) throw new AppError(404, 'JOB_NOT_FOUND', 'Job not found')
  assertTenantAccess(request, current)
  const job = await jobsServer.publishJob(
    request.params.id,
    request.body,
    request.headers['idempotency-key'],
    getJobAuditContext(request)
  )
  return reply.send(success(request, job))
}

export async function adminUnpublishJobController (
  request: FastifyRequest<{
    Params: JobParams
    Headers: { 'x-admin-secret': string; 'idempotency-key': string }
  }>,
  reply: FastifyReply
) {
  assertJobsPermission(request, 'jobs:approve')
  const current = await jobsServer.getJob(request.params.id)
  if (!current) throw new AppError(404, 'JOB_NOT_FOUND', 'Job not found')
  assertTenantAccess(request, current)
  const job = await jobsServer.unpublishJob(
    request.params.id,
    request.headers['idempotency-key'],
    getJobAuditContext(request)
  )
  return reply.send(success(request, job))
}

export function jobsErrorHandler (
  error: FastifyError,
  request: FastifyRequest,
  reply: FastifyReply
) {
  if (error.validation) {
    return reply.code(400).send({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        fieldErrors: error.validation.map((item) => ({
          field: item.instancePath || item.params?.missingProperty || 'request',
          message: item.message ?? 'Invalid value'
        }))
      },
      requestId: request.id
    })
  }

  if (error instanceof AppError) {
    return reply.code(error.statusCode).send({
      error: {
        code: error.code,
        message: error.message,
        ...(error.fieldErrors.length > 0 ? { fieldErrors: error.fieldErrors } : {})
      },
      requestId: request.id
    })
  }

  console.error('Job request failed', {
    requestId: request.id,
    name: error.name,
    code: error.code,
    message: error.message
  })
  return reply.code(500).send({
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected error occurred'
    },
    requestId: request.id
  })
}
