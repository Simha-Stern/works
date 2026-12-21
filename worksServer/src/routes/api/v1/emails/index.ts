import type { FastifyPluginAsync } from 'fastify'
import {
  createEmailSourceController,
  downloadAttachmentController,
  downloadRawMimeController,
  emailErrorHandler,
  extractEmailController,
  getEmailController,
  ingestEmailController,
  listEmailsController,
  purgeEmailsController,
  listExtractionAttemptsController
} from '../../../../controllers/email-ingestion.controller'

const emailIdSchema = {
  type: 'object',
  required: ['id'],
  additionalProperties: false,
  properties: { id: { type: 'string', format: 'uuid' } }
}

const emailAdminHeaders = {
  type: 'object',
  required: ['x-admin-secret', 'x-admin-role'],
  properties: {
    'x-admin-secret': { type: 'string', minLength: 1, maxLength: 256 },
    'x-admin-role': { type: 'string', enum: ['operator', 'manager'] },
    'x-admin-actor-id': { type: 'string', minLength: 1, maxLength: 240 }
  }
}

const attachmentSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['fileName', 'base64'],
  properties: {
    fileName: { type: 'string', minLength: 1, maxLength: 255 },
    mimeType: { type: ['string', 'null'], maxLength: 255 },
    base64: { type: 'string', minLength: 1 }
  }
}

const ingestSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['messageId', 'receivedAt', 'rawMimeBase64'],
  properties: {
    sourceId: { type: 'string', format: 'uuid' },
    sourceName: { type: 'string', minLength: 1, maxLength: 160 },
    messageId: { type: 'string', minLength: 1, maxLength: 998 },
    fromAddress: { type: ['string', 'null'], maxLength: 320 },
    forwardedAddress: { type: ['string', 'null'], maxLength: 320 },
    subject: { type: ['string', 'null'], maxLength: 998 },
    receivedAt: { type: 'string', format: 'date-time' },
    originalReceivedAt: { type: ['string', 'null'], format: 'date-time' },
    threadIds: {
      type: 'array',
      maxItems: 100,
      items: { type: 'string', maxLength: 998 }
    },
    headers: {
      type: 'object',
      additionalProperties: {
        anyOf: [
          { type: 'string', maxLength: 10000 },
          { type: 'array', maxItems: 100, items: { type: 'string', maxLength: 10000 } }
        ]
      }
    },
    rawMimeBase64: { type: 'string', minLength: 1 },
    attachments: {
      type: 'array',
      maxItems: 100,
      items: attachmentSchema
    }
  }
}

const emails: FastifyPluginAsync = async (fastify) => {
  fastify.setErrorHandler(emailErrorHandler)

  fastify.post('/sources', {
    schema: {
      headers: emailAdminHeaders,
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['name'],
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 160 },
          aliases: { type: 'array', maxItems: 100, items: { type: 'string', maxLength: 320 } },
          senderGroups: { type: 'array', maxItems: 100, items: { type: 'string', maxLength: 160 } }
        }
      }
    }
  }, createEmailSourceController)

  fastify.post('/', {
    schema: {
      headers: {
        type: 'object',
        required: ['idempotency-key'],
        properties: { 'idempotency-key': { type: 'string', minLength: 1, maxLength: 128 } }
      },
      body: ingestSchema
    }
  }, ingestEmailController)

  fastify.post('/retention/purge', {
    schema: {
      headers: {
        type: 'object',
        required: ['x-admin-secret'],
        properties: { 'x-admin-secret': { type: 'string', minLength: 1, maxLength: 256 } }
      },
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['retentionDays'],
        properties: { retentionDays: { type: 'integer', minimum: 1, maximum: 3650 } }
      }
    }
  }, purgeEmailsController)

  fastify.get('/', {
    schema: {
      headers: emailAdminHeaders,
      querystring: {
        type: 'object',
        additionalProperties: false,
        properties: {
          limit: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
          offset: { type: 'integer', minimum: 0, maximum: 100000, default: 0 }
        }
      }
    }
  }, listEmailsController)

  fastify.get('/attachments/:id/download', {
    schema: { headers: emailAdminHeaders, params: emailIdSchema }
  }, downloadAttachmentController)

  fastify.post('/:id/extract', {
    schema: { headers: emailAdminHeaders, params: emailIdSchema }
  }, extractEmailController)

  fastify.get('/:id/extractions', {
    schema: { headers: emailAdminHeaders, params: emailIdSchema }
  }, listExtractionAttemptsController)

  fastify.get('/:id/raw-mime', {
    schema: { headers: emailAdminHeaders, params: emailIdSchema }
  }, downloadRawMimeController)

  fastify.get('/:id', {
    schema: { headers: emailAdminHeaders, params: emailIdSchema }
  }, getEmailController)
}

export default emails
