import { env } from 'cloudflare:workers'
import { httpServerHandler } from 'cloudflare:node'
import Fastify from 'fastify'
import database from './plugins/database'
import monitoring from './plugins/monitoring'
import sensible from './plugins/sensible'
import support from './plugins/support'
import root from './routes/root'
import example from './routes/example'
import jobs from './routes/api/v1/jobs'
import adminJobs from './routes/api/v1/admin/jobs'
import adminReliability from './routes/api/v1/admin/reliability'
import emails from './routes/api/v1/emails'
import monitoringRoute from './routes/api/v1/monitoring'
import productPolicy from './routes/api/v1/product-policy'
import subscriptions from './routes/api/v1/subscriptions'

const app = Fastify({
  pluginTimeout: 0,
  logger: false
})

app.register(sensible)
app.register(support)
app.register(monitoring)
app.register(database, { getUrl: () => (env as unknown as { HYPERDRIVE: { connectionString: string } }).HYPERDRIVE.connectionString })
app.register(root, { prefix: '/api' })
app.register(example, { prefix: '/api/example' })
app.register(jobs, { prefix: '/api/v1/jobs' })
app.register(adminJobs, { prefix: '/api/v1/admin/jobs' })
app.register(adminReliability, { prefix: '/api/v1/admin/reliability' })
app.register(emails, { prefix: '/api/v1/emails' })
app.register(monitoringRoute, { prefix: '/api/v1/monitoring' })
app.register(productPolicy, { prefix: '/api/v1/product-policy' })
app.register(subscriptions, { prefix: '/api/v1/subscriptions' })

void app.listen({ port: 3000 }).catch((error) => {
  console.error('Fastify worker startup failed', error)
})

export default httpServerHandler({ port: 3000 })