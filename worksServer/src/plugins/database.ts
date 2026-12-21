import fp from 'fastify-plugin'
import { Client } from 'pg'
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { databaseSchema, runWithDatabase } from '../services/db/database.service'

declare module 'fastify' {
  interface FastifyRequest {
    db: NodePgDatabase<typeof databaseSchema>
  }
}

export default fp<{ getUrl?: () => string }>(async (fastify, opts) => {
  const clients = new WeakMap<object, Client>()
  fastify.decorateRequest('db', null as unknown as NodePgDatabase<typeof databaseSchema>)

  fastify.addHook('onRequest', (request, _reply, done) => {
    const connectionString = opts.getUrl?.() ?? process.env.DATABASE_URL
    if (!connectionString) {
      done()
      return
    }
    const client = new Client({ connectionString })
    void client.connect().then(() => {
      const database = drizzle(client, { schema: databaseSchema })
      clients.set(request, client)
      request.db = database
      runWithDatabase(database, done)
    }, done)
  })

  fastify.addHook('onResponse', async (request) => {
    await clients.get(request)?.end()
  })
})
