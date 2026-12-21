import { httpServerHandler } from 'cloudflare:node'
import Fastify from 'fastify'

// התאם לקבצים שיש אצלך ב-plugins וב-routes
import sensible from './plugins/sensible'
import support from './plugins/support'
import root from './routes/root'
import example from './routes/example'

const app = Fastify({ pluginTimeout: 0 })

app.register(sensible)
app.register(support)
app.register(root, { prefix: '/api' })
app.register(example, { prefix: '/api/example' })

await app.listen({ port: 3000 })

export default httpServerHandler({ port: 3000 })