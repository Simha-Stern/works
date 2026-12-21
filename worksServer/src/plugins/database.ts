import fp from 'fastify-plugin'
import { closeDatabase } from '../services/db/database.service'

export default fp(async (fastify) => {
  fastify.addHook('onClose', closeDatabase)
})
