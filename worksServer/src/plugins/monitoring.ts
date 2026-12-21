import type { FastifyPluginAsync } from 'fastify'
import fp from 'fastify-plugin'
import { recordHttpMetric } from '../features/monitoring/monitoring.service'

function redactLogText (value: string): string {
  return value
    .replace(/postgres(?:ql)?:\/\/[^\s"'<>]+/gi, 'postgresql://[REDACTED]')
    .replace(/\b(password|secret|token|authorization)\b(\s*[:=]\s*)[^\s,;]+/gi, '$1$2[REDACTED]')
}

function getErrorLogDetails (error: unknown): Record<string, unknown> {
  const causes: Array<Record<string, string>> = []
  let current = error

  while (current instanceof Error && causes.length < 5) {
    const code = 'code' in current && typeof current.code === 'string'
      ? current.code
      : undefined
    causes.push({
      name: current.name,
      ...(code ? { code } : {}),
      message: redactLogText(current.message),
      ...(current.stack ? { stack: redactLogText(current.stack) } : {})
    })
    current = current.cause
  }

  if (causes.length === 0) {
    return { error: redactLogText(String(error)) }
  }

  return { causes }
}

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
    console.error('Fastify request failed', {
      event: 'http.error',
      requestId: request.id,
      method: request.method,
      route: request.routeOptions.url || 'unknown',
      statusCode: reply.statusCode,
      ...getErrorLogDetails(error)
    })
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
