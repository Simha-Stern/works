import { type FastifyPluginAsync } from 'fastify'
import {
  getJobController,
  jobsErrorHandler,
  listJobsController
} from '../../../../controllers/jobs.controller'
import { jobStatuses, jobVisibilities } from '../../../../features/jobs/jobs.schema'

export const jobIdParamsSchema = {
  type: 'object',
  required: ['id'],
  additionalProperties: false,
  properties: { id: { type: 'string', format: 'uuid' } }
}

const jobs: FastifyPluginAsync = async (fastify) => {
  fastify.setErrorHandler(jobsErrorHandler)

  fastify.get('/', {
    schema: {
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
          salaryFrom: { type: 'number', minimum: 0 },
          salaryTo: { type: 'number', minimum: 0 },
          experience: { type: 'string', minLength: 1, maxLength: 1000 },
          education: { type: 'string', minLength: 1, maxLength: 1000 },
          dateFrom: { type: 'string', format: 'date' },
          dateTo: { type: 'string', format: 'date' },
          publishedFrom: { type: 'string', format: 'date' },
          publishedTo: { type: 'string', format: 'date' },
          sortBy: { type: 'string', enum: ['createdAt', 'updatedAt', 'title'], default: 'createdAt' },
          sortOrder: { type: 'string', enum: ['asc', 'desc'], default: 'desc' }
        }
      }
    }
  }, listJobsController)

  fastify.get('/:id', {
    schema: { params: jobIdParamsSchema }
  }, getJobController)
}

export default jobs
