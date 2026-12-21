import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify'
import { AppError } from '../../../../../services/http/app-error'
import { assertJobsPermission, jobsErrorHandler } from '../../../../../controllers/jobs.controller'
import {
  asyncTaskTypes
} from '../../../../../features/reliability/reliability.schema'
import {
  enqueueTask,
  listRetentionPolicies,
  listTasks,
  retryTask,
  scanExpiredJobs,
  setRetentionPolicy
} from '../../../../../features/reliability/reliability.service'

type AdminHeaders = { 'x-admin-secret': string; 'x-admin-role': string }

const reliability: FastifyPluginAsync = async (fastify) => {
  fastify.setErrorHandler(jobsErrorHandler)

  const headers = {
    type: 'object',
    required: ['x-admin-secret'],
    properties: {
      'x-admin-secret': { type: 'string', minLength: 1, maxLength: 256 },
      'x-admin-role': { type: 'string', enum: ['viewer', 'editor', 'operator', 'approver', 'manager'] },
      'x-admin-actor-id': { type: 'string', minLength: 1, maxLength: 240 }
    }
  }

  fastify.get('/tasks', {
    schema: { headers, querystring: { type: 'object', additionalProperties: false, properties: { limit: { type: 'integer', minimum: 1, maximum: 500, default: 50 } } } }
  }, async (request: FastifyRequest<{ Querystring: { limit?: number }; Headers: AdminHeaders }>, reply) => {
    assertJobsPermission(request, 'jobs:admin')
    const tasks = await listTasks(request.query.limit ?? 50)
    return reply.send({ data: tasks, requestId: request.id })
  })

  fastify.post('/tasks', {
    schema: {
      headers: { ...headers, required: ['x-admin-secret', 'idempotency-key'], properties: { ...headers.properties, 'idempotency-key': { type: 'string', minLength: 1, maxLength: 128 } } },
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['type', 'idempotencyKey', 'payload'],
        properties: {
          type: { type: 'string', enum: asyncTaskTypes },
          idempotencyKey: { type: 'string', minLength: 1, maxLength: 128 },
          payload: { type: 'object', additionalProperties: true },
          priority: { type: 'integer', minimum: 1, maximum: 1000 },
          maxAttempts: { type: 'integer', minimum: 1, maximum: 100 }
        }
      }
    }
  }, async (request: FastifyRequest<{
    Headers: AdminHeaders & { 'idempotency-key': string }
    Body: { type: (typeof asyncTaskTypes)[number]; idempotencyKey: string; payload: Record<string, unknown>; priority?: number; maxAttempts?: number }
  }>, reply) => {
    assertJobsPermission(request, 'jobs:admin')
    if (request.headers['idempotency-key'] !== request.body.idempotencyKey) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Header and body Idempotency-Key values must match')
    }
    const task = await enqueueTask(request.body.type, request.body.idempotencyKey, request.body.payload, {
      priority: request.body.priority,
      maxAttempts: request.body.maxAttempts
    })
    return reply.code(201).send({ data: task, requestId: request.id })
  })

  fastify.post('/tasks/:id/retry', {
    schema: { headers, params: { type: 'object', required: ['id'], properties: { id: { type: 'string', format: 'uuid' } } } }
  }, async (request: FastifyRequest<{ Params: { id: string }; Headers: AdminHeaders }>, reply) => {
    assertJobsPermission(request, 'jobs:admin')
    const task = await retryTask(request.params.id)
    return reply.send({ data: task, requestId: request.id })
  })

  fastify.post('/expiry/scan', {
    schema: { headers }
  }, async (request: FastifyRequest<{ Headers: AdminHeaders }>, reply: FastifyReply) => {
    assertJobsPermission(request, 'jobs:admin')
    const result = await scanExpiredJobs()
    return reply.send({ data: result, requestId: request.id })
  })

  fastify.get('/retention', {
    schema: { headers }
  }, async (request: FastifyRequest<{ Headers: AdminHeaders }>, reply) => {
    assertJobsPermission(request, 'jobs:admin')
    const policies = await listRetentionPolicies()
    return reply.send({ data: policies, requestId: request.id })
  })

  fastify.put('/retention/:entity', {
    schema: {
      headers,
      params: { type: 'object', required: ['entity'], properties: { entity: { type: 'string', minLength: 1, maxLength: 80 } } },
      body: { type: 'object', additionalProperties: false, required: ['retentionDays'], properties: { retentionDays: { type: 'integer', minimum: 1, maximum: 3650 } } }
    }
  }, async (request: FastifyRequest<{ Params: { entity: string }; Body: { retentionDays: number }; Headers: AdminHeaders }>, reply) => {
    assertJobsPermission(request, 'jobs:admin')
    const policy = await setRetentionPolicy(request.params.entity, request.body.retentionDays)
    await enqueueTask('retention_purge', `retention-purge:${request.params.entity}:${request.body.retentionDays}`, {
      entity: request.params.entity,
      retentionDays: request.body.retentionDays
    }, { priority: 50, maxAttempts: 5 })
    return reply.send({ data: policy, requestId: request.id })
  })
}

export default reliability
