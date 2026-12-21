import { type FastifyPluginAsync } from 'fastify'
import {
  getSubscriberByManageToken,
  createAudience,
  addAudienceMember,
  removeAudienceMember,
  addSuppression,
  sendSubscriptionDigest,
  reportDeliveryEvent,
  registerSubscriber,
  unsubscribeSubscriber,
  updateSubscriberPreferences,
  verifySubscriber
} from '../../../../features/subscriptions/subscriptions.write'
import { AppError } from '../../../../services/http/app-error'

const tokenSchema = {
  type: 'string',
  minLength: 20,
  maxLength: 128
}

const preferencesProperties = {
  categories: { type: 'array', maxItems: 50, items: { type: 'string', maxLength: 160 } },
  regions: { type: 'array', maxItems: 50, items: { type: 'string', maxLength: 160 } },
  employmentScopes: { type: 'array', maxItems: 50, items: { type: 'string', maxLength: 120 } },
  salaryMin: { type: ['number', 'null'], minimum: 0 },
  salaryMax: { type: ['number', 'null'], minimum: 0 },
  frequency: { type: 'string', enum: ['immediate', 'daily', 'weekly'], default: 'weekly' },
  audienceGroupIds: {
    type: 'array',
    maxItems: 100,
    uniqueItems: true,
    items: { type: 'string', format: 'uuid' }
  }
}

const preferencesSchema = {
  type: 'object',
  additionalProperties: false,
  properties: preferencesProperties
}

const subscriptions: FastifyPluginAsync = async (fastify) => {
  function assertAdminSecret (request: { headers: Record<string, unknown> }) {
    const configured = process.env.SUBSCRIPTIONS_ADMIN_SECRET
    if (!configured) throw new AppError(503, 'SUBSCRIPTIONS_ADMIN_NOT_CONFIGURED', 'Subscriptions administration is not configured')
    const supplied = request.headers['x-admin-secret']
    if (typeof supplied !== 'string' || supplied !== configured) {
      throw new AppError(401, 'UNAUTHORIZED', 'A valid subscriptions administrator secret is required')
    }
  }

  function assertWebhookSecret (request: { headers: Record<string, unknown> }) {
    const configured = process.env.DELIVERY_WEBHOOK_SECRET
    if (!configured) throw new AppError(503, 'DELIVERY_WEBHOOK_NOT_CONFIGURED', 'Delivery webhooks are not configured')
    const supplied = request.headers['x-delivery-webhook-secret']
    if (typeof supplied !== 'string' || supplied !== configured) {
      throw new AppError(401, 'UNAUTHORIZED', 'A valid delivery webhook secret is required')
    }
  }

  fastify.setErrorHandler(async (error, request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({
        data: null,
        error: {
          code: error.code,
          message: error.message,
          fieldErrors: error.fieldErrors
        },
        requestId: request.id
      })
    }
    const validationError = error as { validation?: unknown }
    if (validationError.validation) {
      return reply.status(400).send({
        data: null,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid request', fieldErrors: [] },
        requestId: request.id
      })
    }
    return reply.status(500).send({
      data: null,
      error: { code: 'INTERNAL_ERROR', message: 'Unexpected server error', fieldErrors: [] },
      requestId: request.id
    })
  })

  fastify.post('/', {
    schema: {
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['email', 'consent', 'consentTextVersion'],
        properties: {
          email: { type: 'string', format: 'email', maxLength: 320 },
          consent: { type: 'boolean', const: true },
          consentTextVersion: { type: 'string', minLength: 1, maxLength: 80 },
          preferences: preferencesSchema
        }
      }
    }
  }, async (request, reply) => {
    const body = request.body as {
      email: string
      consentTextVersion: string
      preferences?: Record<string, unknown>
    }
    const result = await registerSubscriber({
      email: body.email,
      consentTextVersion: body.consentTextVersion,
      preferences: body.preferences as never,
      requestIp: request.ip,
      userAgent: request.headers['user-agent'],
      requestId: request.id
    })
    return reply.status(201).send({
      data: {
        id: result.id,
        status: result.status,
        verificationToken: result.verificationToken,
        manageToken: result.manageToken
      },
      requestId: request.id
    })
  })

  fastify.post('/verify', {
    schema: { body: { type: 'object', additionalProperties: false, required: ['token'], properties: { token: tokenSchema } } }
  }, async (request) => {
    const { token } = request.body as { token: string }
    const result = await verifySubscriber(token, request.id)
    return { data: result, requestId: request.id }
  })

  fastify.get('/manage/:token', async (request) => {
    const { token } = request.params as { token: string }
    const subscriber = await getSubscriberByManageToken(token)
    return {
      data: {
        id: subscriber.id,
        status: subscriber.status,
        preferences: subscriber.preferences,
        consentTextVersion: subscriber.consentTextVersion,
        consentGranted: subscriber.consentGranted
      },
      requestId: request.id
    }
  })

  fastify.patch('/manage/:token', {
    schema: { body: preferencesSchema }
  }, async (request) => {
    const { token } = request.params as { token: string }
    const preferences = request.body as {
      categories?: string[]
      regions?: string[]
      employmentScopes?: string[]
      salaryMin?: number | null
      salaryMax?: number | null
      frequency: 'immediate' | 'daily' | 'weekly'
      audienceGroupIds?: string[]
    }
    if (preferences.salaryMin != null && preferences.salaryMax != null && preferences.salaryMin > preferences.salaryMax) {
      throw new AppError(400, 'INVALID_SALARY_RANGE', 'salaryMin cannot be greater than salaryMax')
    }
    const result = await updateSubscriberPreferences(token, {
      categories: preferences.categories ?? [],
      regions: preferences.regions ?? [],
      employmentScopes: preferences.employmentScopes ?? [],
      salaryMin: preferences.salaryMin ?? null,
      salaryMax: preferences.salaryMax ?? null,
      frequency: preferences.frequency ?? 'weekly',
      audienceGroupIds: preferences.audienceGroupIds ?? []
    }, request.id)
    return { data: result, requestId: request.id }
  })

  fastify.post('/manage/:token/unsubscribe', async (request) => {
    const { token } = request.params as { token: string }
    const result = await unsubscribeSubscriber(token, request.id)
    return { data: result, requestId: request.id }
  })

  fastify.post('/audiences', {
    schema: {
      headers: { type: 'object', required: ['x-admin-secret'], properties: { 'x-admin-secret': { type: 'string', minLength: 1 } } },
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['name'],
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 160 },
          description: { type: ['string', 'null'], maxLength: 1000 }
        }
      }
    }
  }, async (request) => {
    assertAdminSecret(request)
    const body = request.body as { name: string; description?: string | null }
    const audience = await createAudience(body.name, body.description ?? undefined, request.id)
    return { data: audience, requestId: request.id }
  })

  fastify.post('/audiences/:audienceId/members', {
    schema: {
      headers: { type: 'object', required: ['x-admin-secret'], properties: { 'x-admin-secret': { type: 'string', minLength: 1 } } },
      params: { type: 'object', required: ['audienceId'], properties: { audienceId: { type: 'string', format: 'uuid' } } },
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['subscriberId'],
        properties: { subscriberId: { type: 'string', format: 'uuid' } }
      }
    }
  }, async (request) => {
    assertAdminSecret(request)
    const { audienceId } = request.params as { audienceId: string }
    const { subscriberId } = request.body as { subscriberId: string }
    const member = await addAudienceMember(audienceId, subscriberId)
    return { data: member, requestId: request.id }
  })

  fastify.delete('/audiences/:audienceId/members/:subscriberId', {
    schema: {
      headers: { type: 'object', required: ['x-admin-secret'], properties: { 'x-admin-secret': { type: 'string', minLength: 1 } } },
      params: {
        type: 'object',
        additionalProperties: false,
        required: ['audienceId', 'subscriberId'],
        properties: {
          audienceId: { type: 'string', format: 'uuid' },
          subscriberId: { type: 'string', format: 'uuid' }
        }
      }
    }
  }, async (request) => {
    assertAdminSecret(request)
    const { audienceId, subscriberId } = request.params as { audienceId: string; subscriberId: string }
    const result = await removeAudienceMember(audienceId, subscriberId)
    return { data: result, requestId: request.id }
  })

  fastify.post('/deliveries/send', {
    schema: {
      headers: { type: 'object', required: ['x-admin-secret'], properties: { 'x-admin-secret': { type: 'string', minLength: 1 } } },
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['frequency', 'jobIds'],
        properties: {
          frequency: { type: 'string', enum: ['immediate', 'daily', 'weekly'] },
          jobIds: { type: 'array', minItems: 1, maxItems: 100, uniqueItems: true, items: { type: 'string', format: 'uuid' } },
          idempotencyKey: { type: 'string', minLength: 1, maxLength: 128 }
        }
      }
    }
  }, async (request) => {
    assertAdminSecret(request)
    const body = request.body as { frequency: 'immediate' | 'daily' | 'weekly'; jobIds: string[]; idempotencyKey?: string }
    const prefix = body.idempotencyKey ?? `delivery:${request.id}`
    const result = await sendSubscriptionDigest(body.frequency, body.jobIds, prefix, request.id)
    return { data: result, requestId: request.id }
  })

  fastify.post('/suppressions', {
    schema: {
      headers: { type: 'object', required: ['x-admin-secret'], properties: { 'x-admin-secret': { type: 'string', minLength: 1 } } },
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['email', 'reason'],
        properties: {
          email: { type: 'string', format: 'email', maxLength: 320 },
          reason: { type: 'string', enum: ['unsubscribe', 'bounce', 'complaint', 'manual'] },
          details: { type: ['string', 'null'], maxLength: 2000 }
        }
      }
    }
  }, async (request) => {
    assertAdminSecret(request)
    const body = request.body as { email: string; reason: 'unsubscribe' | 'bounce' | 'complaint' | 'manual'; details?: string | null }
    const result = await addSuppression(body.email, body.reason, body.details ?? undefined, request.id)
    return { data: result, requestId: request.id }
  })

  fastify.post('/webhooks/bounce', {
    schema: {
      headers: { type: 'object', required: ['x-delivery-webhook-secret'], properties: { 'x-delivery-webhook-secret': { type: 'string', minLength: 1 } } },
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['email'],
        properties: { email: { type: 'string', format: 'email', maxLength: 320 }, details: { type: ['string', 'null'], maxLength: 2000 } }
      }
    }
  }, async (request) => {
    assertWebhookSecret(request)
    const body = request.body as { email: string; details?: string | null }
    const result = await reportDeliveryEvent(body.email, 'bounce', request.id, body.details ?? undefined)
    return { data: result, requestId: request.id }
  })

  fastify.post('/webhooks/complaint', {
    schema: {
      headers: { type: 'object', required: ['x-delivery-webhook-secret'], properties: { 'x-delivery-webhook-secret': { type: 'string', minLength: 1 } } },
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['email'],
        properties: { email: { type: 'string', format: 'email', maxLength: 320 }, details: { type: ['string', 'null'], maxLength: 2000 } }
      }
    }
  }, async (request) => {
    assertWebhookSecret(request)
    const body = request.body as { email: string; details?: string | null }
    const result = await reportDeliveryEvent(body.email, 'complaint', request.id, body.details ?? undefined)
    return { data: result, requestId: request.id }
  })
}

export default subscriptions
