import fp from 'fastify-plugin'
import { Client } from 'pg'
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import * as jobsSchema from '../features/jobs/jobs.schema'
import * as emailIngestionSchema from '../features/email-ingestion/email-ingestion.schema'
import * as subscriptionsSchema from '../features/subscriptions/subscriptions.schema'
import * as reliabilitySchema from '../features/reliability/reliability.schema'
import { setDatabaseContext } from '../services/db/database.service'

const schema = { ...jobsSchema, ...emailIngestionSchema, ...subscriptionsSchema, ...reliabilitySchema }

declare module 'fastify' {
  interface FastifyRequest {
    db: NodePgDatabase<typeof schema>
  }
}

export default fp<{ getUrl?: () => string }>(async (fastify, opts) => {
  const clients = new WeakMap<object, Client>()
  fastify.decorateRequest('db', null as unknown as NodePgDatabase<typeof schema>)

  fastify.addHook('onRequest', async (request) => {
    const connectionString = opts.getUrl?.() ?? process.env.DATABASE_URL
    if (!connectionString) {
      return
    }
    const client = new Client({ connectionString })
    await client.connect()
    const database = drizzle(client, { schema })
    clients.set(request, client)
    request.db = database
    setDatabaseContext(database)
  })

  fastify.addHook('onResponse', async (request) => {
    await clients.get(request)?.end()
  })
})
