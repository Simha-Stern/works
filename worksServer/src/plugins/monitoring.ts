import type { FastifyPluginAsync } from 'fastify'
import fp from 'fastify-plugin'
import { recordHttpMetric } from '../features/monitoring/monitoring.service'

const monitoring: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('onRequest', async (request) => {
    request.headers['x-observed-at'] = Date.now().toString()
  })

  fastify.addHook('onResponse', async (request, reply) => {
    const started = Number(request.headers['x-observed-at'] ?? Date.now())
    const route = request.routeOptions.url || 'unknown'
    const durationMs = Date.now() - started
    recordHttpMetric(request.method, route, reply.statusCode, durationMs)
    if (durationMs >= 5000 || reply.statusCode >= 500) {
      fastify.log.warn({
        event: 'http.request',
        method: request.method,
        route,
        statusCode: reply.statusCode,
        durationMs
      }, reply.statusCode >= 500 ? 'Slow or failed API request' : 'Slow API request')
    }
  })

  fastify.addHook('onError', async (request, reply, error) => {
    fastify.log.error({
      event: 'http.error',
      method: request.method,
      route: request.routeOptions.url || 'unknown',
      statusCode: reply.statusCode,
      errorCode: error.code
    }, 'API request failed')
  })

  fastify.get('/healthz', async () => ({
    status: 'ok',
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString()
  }))

  fastify.get('/readyz', async () => ({
    status: 'ok',
    databaseConfigured: Boolean(process.env.DATABASE_URL),
    timestamp: new Date().toISOString()
  }))
}

export default fp(monitoring)
