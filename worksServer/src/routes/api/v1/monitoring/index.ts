import type { FastifyPluginAsync, FastifyRequest } from 'fastify'
import { timingSafeEqual } from 'node:crypto'
import { AppError } from '../../../../services/http/app-error'
import { getMonitoringSnapshot } from '../../../../features/monitoring/monitoring.service'

const monitoring: FastifyPluginAsync = async (fastify) => {
  fastify.get('/metrics', {
    schema: {
      headers: {
        type: 'object',
        required: ['x-admin-secret'],
        properties: {
          'x-admin-secret': { type: 'string', minLength: 1, maxLength: 256 }
        }
      }
    }
  }, async (request: FastifyRequest<{ Headers: { 'x-admin-secret': string } }>, reply) => {
    const configured = process.env.JOBS_ADMIN_SECRET
    if (!configured) throw new AppError(503, 'MONITORING_NOT_CONFIGURED', 'Monitoring administration is not configured')
    const supplied = request.headers['x-admin-secret']
    if (!supplied || supplied.length !== configured.length ||
      !timingSafeEqual(Buffer.from(supplied), Buffer.from(configured))) {
      throw new AppError(401, 'UNAUTHORIZED', 'A valid administrator secret is required')
    }
    return reply.send({ data: getMonitoringSnapshot(), requestId: request.id })
  })

  fastify.get('/acceptance', {
    schema: {
      headers: {
        type: 'object',
        required: ['x-admin-secret'],
        properties: {
          'x-admin-secret': { type: 'string', minLength: 1, maxLength: 256 }
        }
      }
    }
  }, async (request: FastifyRequest<{ Headers: { 'x-admin-secret': string } }>, reply) => {
    const configured = process.env.JOBS_ADMIN_SECRET
    if (!configured) throw new AppError(503, 'MONITORING_NOT_CONFIGURED', 'Monitoring administration is not configured')
    const supplied = request.headers['x-admin-secret']
    if (!supplied || supplied.length !== configured.length ||
      !timingSafeEqual(Buffer.from(supplied), Buffer.from(configured))) {
      throw new AppError(401, 'UNAUTHORIZED', 'A valid administrator secret is required')
    }
    return reply.send({
      data: {
        titleAccuracyMinimum: 0.95,
        requiredFieldCompletenessMinimum: 0.90,
        hallucinationRateMaximum: 0.01,
        duplicateDetectionMinimum: 0.98,
        ordinaryMessageP95SecondsMaximum: 60,
        monthlyAvailabilityMinimum: 0.995
      },
      requestId: request.id
    })
  })
}

export default monitoring
