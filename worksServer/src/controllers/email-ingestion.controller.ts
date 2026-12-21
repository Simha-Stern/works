import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { AppError } from '../services/http/app-error'
import { getObjectStorage } from '../services/storage/object-storage.service'
import {
  getAttachment,
  getEmailWithAttachments,
  getRawMimeEmail,
  ingestEmailMessage,
  listEmails,
  purgeEmailsOlderThan
} from '../servers/email-ingestion.server'
import type { EmailIngestInput } from '../features/email-ingestion/email-ingestion.write'
import { getDatabase } from '../services/db/database.service'
import { emailSources } from '../features/email-ingestion/email-ingestion.schema'
import { extractEmail, listExtractionAttempts } from '../features/email-ingestion/extraction.write'

type EmailParams = { id: string }
type IngestRequest = FastifyRequest<{
  Body: EmailIngestInput
  Headers: { 'idempotency-key': string; 'x-email-signature'?: string; 'x-email-timestamp'?: string }
}>
type EmailRequest = FastifyRequest<{ Params: EmailParams }>
type SourceRequest = FastifyRequest<{
  Body: { name: string; aliases?: string[]; senderGroups?: string[] }
}>
type ListRequest = FastifyRequest<{ Querystring: { limit?: number; offset?: number } }>
type RetentionRequest = FastifyRequest<{ Body: { retentionDays: number } }>

export function assertEmailSourcePermission (request: FastifyRequest): void {
  const configuredSecret = process.env.EMAIL_ADMIN_SECRET || process.env.JOBS_ADMIN_SECRET
  if (!configuredSecret) {
    throw new AppError(503, 'EMAIL_ADMIN_NOT_CONFIGURED', 'Email administration is not configured')
  }
  const supplied = request.headers['x-admin-secret'] as string | undefined
  if (!supplied || supplied.length !== configuredSecret.length ||
    !timingSafeEqual(Buffer.from(supplied), Buffer.from(configuredSecret))) {
    throw new AppError(401, 'UNAUTHORIZED', 'A valid operator or manager secret is required')
  }
  const role = request.headers['x-admin-role'] as string | undefined
  if (role && !['operator', 'manager'].includes(role)) {
    throw new AppError(403, 'FORBIDDEN', 'Only operators and managers may access original email sources')
  }
  if (!role) {
    throw new AppError(403, 'FORBIDDEN', 'An operator or manager role is required')
  }
}

function success (request: FastifyRequest, data: unknown, meta?: Record<string, unknown>) {
  return {
    data,
    ...(meta ? { meta } : {}),
    requestId: request.id
  }
}

export async function createEmailSourceController (request: SourceRequest, reply: FastifyReply) {
  assertEmailSourcePermission(request)
  const [source] = await getDatabase().insert(emailSources).values({
    name: request.body.name,
    aliases: request.body.aliases ?? [],
    senderGroups: request.body.senderGroups ?? []
  }).returning()
  return reply.code(201).send(success(request, source))
}

export async function ingestEmailController (request: IngestRequest, reply: FastifyReply) {
  const webhookSecret = process.env.EMAIL_INGESTION_WEBHOOK_SECRET
  if (webhookSecret) {
    const signature = request.headers['x-email-signature']
    const timestamp = request.headers['x-email-timestamp']
    if (!signature || !timestamp) {
      throw new AppError(401, 'UNAUTHORIZED', 'A signed webhook timestamp and signature are required')
    }
    const ageSeconds = Math.abs(Date.now() - Number(timestamp) * 1000)
    if (!Number.isFinite(ageSeconds) || ageSeconds > 5 * 60 * 1000) {
      throw new AppError(401, 'UNAUTHORIZED', 'Webhook timestamp is outside the allowed window')
    }
    const signedPayload = `${timestamp}.${JSON.stringify(request.body)}`
    const expected = createHmac('sha256', webhookSecret).update(signedPayload).digest('hex')
    const supplied = signature.replace(/^sha256=/, '')
    const signatureValid = /^[a-fA-F0-9]{64}$/.test(supplied) &&
      timingSafeEqual(Buffer.from(supplied, 'hex'), Buffer.from(expected, 'hex'))
    if (!signatureValid) {
      throw new AppError(401, 'UNAUTHORIZED', 'Invalid webhook signature')
    }
  }
  const result = await ingestEmailMessage(request.body, request.headers['idempotency-key'])
  return reply.code(201).send(success(request, result))
}

export async function listEmailsController (request: ListRequest, reply: FastifyReply) {
  assertEmailSourcePermission(request)
  const limit = request.query.limit ?? 20
  const offset = request.query.offset ?? 0
  const result = await listEmails(limit, offset)
  return reply.send(success(request, result.data, { total: result.total, limit, offset }))
}

export async function purgeEmailsController (request: RetentionRequest, reply: FastifyReply) {
  const configuredSecret = process.env.EMAIL_RETENTION_ADMIN_SECRET
  if (!configuredSecret) {
    throw new AppError(503, 'RETENTION_NOT_CONFIGURED', 'Retention administration is not configured')
  }
  const supplied = request.headers['x-admin-secret'] as string | undefined
  if (!supplied || supplied.length !== configuredSecret.length ||
    !timingSafeEqual(Buffer.from(supplied), Buffer.from(configuredSecret))) {
    throw new AppError(401, 'UNAUTHORIZED', 'A valid administrator secret is required')
  }
  const result = await purgeEmailsOlderThan(request.body.retentionDays)
  return reply.send(success(request, result))
}

export async function getEmailController (request: EmailRequest, reply: FastifyReply) {
  assertEmailSourcePermission(request)
  const result = await getEmailWithAttachments(request.params.id)
  if (!result) throw new AppError(404, 'EMAIL_NOT_FOUND', 'Email not found')
  return reply.send(success(request, result))
}

export async function extractEmailController (request: EmailRequest, reply: FastifyReply) {
  assertEmailSourcePermission(request)
  const result = await extractEmail(request.params.id)
  return reply.code(201).send(success(request, result))
}

export async function listExtractionAttemptsController (request: EmailRequest, reply: FastifyReply) {
  assertEmailSourcePermission(request)
  const attempts = await listExtractionAttempts(request.params.id)
  return reply.send(success(request, attempts))
}

export async function downloadRawMimeController (request: EmailRequest, reply: FastifyReply) {
  assertEmailSourcePermission(request)
  const email = await getRawMimeEmail(request.params.id)
  if (!email) throw new AppError(404, 'EMAIL_NOT_FOUND', 'Email not found')
  const data = await getObjectStorage().read(email.rawMimeStorageKey)
  return reply
    .header('Content-Type', 'application/octet-stream')
    .header('Content-Disposition', `attachment; filename="${email.messageId.replace(/[^A-Za-z0-9._-]/g, '_')}.eml"`)
    .send(data)
}

export async function downloadAttachmentController (request: EmailRequest, reply: FastifyReply) {
  assertEmailSourcePermission(request)
  const attachment = await getAttachment(request.params.id)
  if (!attachment) throw new AppError(404, 'EMAIL_ATTACHMENT_NOT_FOUND', 'Email attachment not found')
  const data = await getObjectStorage().read(attachment.storageKey)
  const safeFileName = attachment.fileName.replace(/[\r\n"\\]/g, '_')
  return reply
    .header('Content-Type', attachment.detectedMimeType ?? attachment.mimeType ?? 'application/octet-stream')
    .header('Content-Disposition', `attachment; filename="${safeFileName}"`)
    .send(data)
}

export function emailErrorHandler (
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
  request.log.error({ err: error }, 'Email ingestion request failed')
  return reply.code(500).send({
    error: { code: 'INTERNAL_SERVER_ERROR', message: 'An unexpected error occurred' },
    requestId: request.id
  })
}
