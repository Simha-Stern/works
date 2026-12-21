import type { FastifyPluginAsync, FastifyRequest } from 'fastify'
import { timingSafeEqual } from 'node:crypto'
import { AppError } from '../../../../services/http/app-error'
import { getProductPolicy } from '../../../../features/product/product-policy.service'

const productPolicy: FastifyPluginAsync = async (fastify) => {
  fastify.get('/', {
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
    if (!configured) throw new AppError(503, 'POLICY_NOT_CONFIGURED', 'Product policy administration is not configured')
    const supplied = request.headers['x-admin-secret']
    if (!supplied || supplied.length !== configured.length ||
      !timingSafeEqual(Buffer.from(supplied), Buffer.from(configured))) {
      throw new AppError(401, 'UNAUTHORIZED', 'A valid administrator secret is required')
    }
    return reply.send({ data: getProductPolicy(), requestId: request.id })
  })
}

export default productPolicy
