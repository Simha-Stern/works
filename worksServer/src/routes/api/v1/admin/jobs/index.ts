import { type FastifyPluginAsync } from 'fastify'
import {
  adminCreateJobController,
  adminDeleteJobController,
  adminGetJobController,
  adminGetJobHistoryController,
  adminListJobsController,
  adminChangeJobStatusController,
  adminPublishJobController,
  adminUnpublishJobController,
  adminUpdateJobController,
  jobsErrorHandler
} from '../../../../../controllers/jobs.controller'
import { jobStatuses, jobVisibilities } from '../../../../../features/jobs/jobs.schema'
import { jobIdParamsSchema } from '../../jobs'

const jobProperties = {
  tenantId: { type: 'string', minLength: 1, maxLength: 240 },
  title: { type: 'string', minLength: 1, maxLength: 240, pattern: '.*\\S.*' },
  companyName: { type: ['string', 'null'], maxLength: 240 },
  description: { type: ['string', 'null'] },
  role: { type: ['string', 'null'], maxLength: 240 },
  originalPublicationDate: { type: ['string', 'null'], format: 'date' },
  applicationDeadline: { type: ['string', 'null'], format: 'date' },
  category: { type: ['string', 'null'], maxLength: 160 },
  subcategory: { type: ['string', 'null'], maxLength: 160 },
  jobType: { type: ['string', 'null'], maxLength: 120 },
  seniority: { type: ['string', 'null'], maxLength: 120 },
  locations: {
    type: 'array',
    maxItems: 50,
    items: {
      type: 'object',
      additionalProperties: false,
      properties: {
        city: { type: ['string', 'null'], maxLength: 160 },
        region: { type: ['string', 'null'], maxLength: 160 },
        address: { type: ['string', 'null'], maxLength: 300 },
        workMode: { type: ['string', 'null'], enum: ['remote', 'hybrid', 'on_site', null] }
      }
    }
  },
  employmentScope: { type: ['string', 'null'], maxLength: 120 },
  workingHours: { type: ['string', 'null'], maxLength: 240 },
  workingDays: { type: 'array', maxItems: 14, items: { type: 'string', maxLength: 40 } },
  employmentType: { type: ['string', 'null'], maxLength: 120 },
  conditions: { type: ['string', 'null'] },
  salaryMin: { type: ['number', 'null'], minimum: 0 },
  salaryMax: { type: ['number', 'null'], minimum: 0 },
  salaryCurrency: { type: ['string', 'null'], pattern: '^[A-Z]{3}$' },
  salaryUnit: { type: ['string', 'null'], maxLength: 80 },
  salaryOriginalText: { type: ['string', 'null'], maxLength: 1000 },
  requirements: {
    type: 'object',
    additionalProperties: false,
    properties: {
      experience: { type: ['string', 'null'], maxLength: 1000 },
      education: { type: ['string', 'null'], maxLength: 1000 },
      training: { type: 'array', maxItems: 50, items: { type: 'string', maxLength: 300 } },
      licenses: { type: 'array', maxItems: 50, items: { type: 'string', maxLength: 300 } },
      languages: { type: 'array', maxItems: 50, items: { type: 'string', maxLength: 100 } },
      skills: { type: 'array', maxItems: 100, items: { type: 'string', maxLength: 160 } }
    }
  },
  applicationMethods: {
    type: 'array',
    maxItems: 20,
    items: {
      type: 'object',
      additionalProperties: false,
      required: ['type', 'value'],
      properties: {
        type: { type: 'string', enum: ['email', 'phone', 'whatsapp', 'url', 'other'] },
        value: { type: 'string', minLength: 1, maxLength: 1000 },
        instructions: { type: ['string', 'null'], maxLength: 1000 }
      }
    }
  },
  responsibilities: { type: ['string', 'null'] },
  employeesNeeded: { type: ['integer', 'null'], minimum: 1 },
  startDate: { type: ['string', 'null'], format: 'date' },
  notes: { type: ['string', 'null'] },
  fieldSources: {
    type: 'object',
    maxProperties: 100,
    additionalProperties: {
      type: 'object',
      additionalProperties: false,
      properties: {
        originalValue: { type: ['string', 'null'], maxLength: 2000 },
        normalizedValue: {},
        source: { type: 'string', maxLength: 300 },
        confidence: { type: 'number', minimum: 0, maximum: 1 }
      }
    }
  },
  audienceGroupIds: { type: 'array', maxItems: 100, uniqueItems: true, items: { type: 'string', format: 'uuid' } },
  emailDistributionEnabled: { type: 'boolean' },
  hideCompanyName: { type: 'boolean' },
  visibility: { type: 'string', enum: jobVisibilities }
}

const createBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['title'],
  properties: jobProperties
}

const updateBodySchema = {
  type: 'object',
  additionalProperties: false,
  minProperties: 1,
  properties: {
    ...jobProperties,
    status: { type: 'string', enum: jobStatuses }
  }
}

const adminJobs: FastifyPluginAsync = async (fastify) => {
  fastify.setErrorHandler(jobsErrorHandler)

  const adminHeaders = {
    type: 'object',
    required: ['x-admin-secret'],
    properties: {
      'x-admin-secret': { type: 'string', minLength: 1, maxLength: 256 },
      'x-admin-role': {
        type: 'string',
        enum: ['viewer', 'editor', 'operator', 'approver', 'manager']
      },
      'x-admin-actor-id': { type: 'string', minLength: 1, maxLength: 240 },
      'x-tenant-id': { type: 'string', minLength: 1, maxLength: 240 }
    }
  }

  fastify.get('/', {
    schema: {
      headers: adminHeaders,
      querystring: {
        type: 'object',
        additionalProperties: false,
        properties: {
          limit: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
          offset: { type: 'integer', minimum: 0, maximum: 100000, default: 0 },
          status: { type: 'string', enum: jobStatuses },
          visibility: { type: 'string', enum: jobVisibilities },
          search: { type: 'string', minLength: 1, maxLength: 120 },
          category: { type: 'string', minLength: 1, maxLength: 160 },
          subcategory: { type: 'string', minLength: 1, maxLength: 160 },
          region: { type: 'string', minLength: 1, maxLength: 160 },
          employmentScope: { type: 'string', minLength: 1, maxLength: 120 },
          salaryMin: { type: 'number', minimum: 0 },
          salaryMax: { type: 'number', minimum: 0 },
          experience: { type: 'string', minLength: 1, maxLength: 1000 },
          education: { type: 'string', minLength: 1, maxLength: 1000 },
          dateFrom: { type: 'string', format: 'date' },
          dateTo: { type: 'string', format: 'date' },
          sortBy: { type: 'string', enum: ['createdAt', 'updatedAt', 'title'], default: 'createdAt' },
          sortOrder: { type: 'string', enum: ['asc', 'desc'], default: 'desc' }
        }
      }
    }
  }, adminListJobsController)

  fastify.get('/:id', {
    schema: { headers: adminHeaders, params: jobIdParamsSchema }
  }, adminGetJobController)

  fastify.post('/', {
    schema: {
      headers: {
        type: 'object',
        required: ['x-admin-secret', 'idempotency-key'],
        properties: {
          'x-admin-secret': { type: 'string', minLength: 1, maxLength: 256 },
          'idempotency-key': { type: 'string', minLength: 1, maxLength: 128 },
          'x-admin-role': {
            type: 'string',
            enum: ['viewer', 'editor', 'operator', 'approver', 'manager']
          },
          'x-admin-actor-id': { type: 'string', minLength: 1, maxLength: 240 }
        }
      },
      body: createBodySchema
    }
  }, adminCreateJobController)

  fastify.patch('/:id', {
    schema: { headers: adminHeaders, params: jobIdParamsSchema, body: updateBodySchema }
  }, adminUpdateJobController)

  fastify.delete('/:id', {
    schema: { headers: adminHeaders, params: jobIdParamsSchema }
  }, adminDeleteJobController)

  fastify.post('/:id/status', {
    schema: {
      headers: adminHeaders,
      params: jobIdParamsSchema,
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['status'],
        properties: {
          status: { type: 'string', enum: jobStatuses },
          reason: { type: 'string', minLength: 1, maxLength: 2000 }
        }
      }
    }
  }, adminChangeJobStatusController)

  fastify.get('/:id/history', {
    schema: { headers: adminHeaders, params: jobIdParamsSchema }
  }, adminGetJobHistoryController)

  fastify.post('/:id/publish', {
    schema: {
      headers: {
        type: 'object',
        required: ['x-admin-secret', 'idempotency-key'],
        properties: {
          'x-admin-secret': { type: 'string', minLength: 1, maxLength: 256 },
          'idempotency-key': { type: 'string', minLength: 1, maxLength: 128 },
          'x-admin-role': {
            type: 'string',
            enum: ['viewer', 'editor', 'operator', 'approver', 'manager']
          },
          'x-admin-actor-id': { type: 'string', minLength: 1, maxLength: 240 }
        }
      },
      params: jobIdParamsSchema,
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['visibility'],
        properties: {
          visibility: { type: 'string', enum: jobVisibilities },
          hideCompanyName: { type: 'boolean' }
        }
      }
    }
  }, adminPublishJobController)

  fastify.post('/:id/unpublish', {
    schema: {
      headers: {
        type: 'object',
        required: ['x-admin-secret', 'idempotency-key'],
        properties: {
          'x-admin-secret': { type: 'string', minLength: 1, maxLength: 256 },
          'idempotency-key': { type: 'string', minLength: 1, maxLength: 128 },
          'x-admin-role': {
            type: 'string',
            enum: ['viewer', 'editor', 'operator', 'approver', 'manager']
          },
          'x-admin-actor-id': { type: 'string', minLength: 1, maxLength: 240 }
        }
      },
      params: jobIdParamsSchema
    }
  }, adminUnpublishJobController)
}

export default adminJobs
