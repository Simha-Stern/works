import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import * as jobsSchema from '../../features/jobs/jobs.schema'
import * as emailIngestionSchema from '../../features/email-ingestion/email-ingestion.schema'
import * as subscriptionsSchema from '../../features/subscriptions/subscriptions.schema'
import * as reliabilitySchema from '../../features/reliability/reliability.schema'
import { AppError } from '../http/app-error'

const schema = { ...jobsSchema, ...emailIngestionSchema, ...subscriptionsSchema, ...reliabilitySchema }

let pool: Pool | undefined
let database: NodePgDatabase<typeof schema> | undefined

export function getDatabase (): NodePgDatabase<typeof schema> {
  if (database) return database

  const connectionString = process.env.DATABASE_URL
  if (!connectionString) {
    throw new AppError(503, 'DATABASE_NOT_CONFIGURED', 'Database is unavailable')
  }

  pool = new Pool({ connectionString })
  database = drizzle(pool, { schema })
  return database
}

export async function closeDatabase (): Promise<void> {
  if (!pool) return

  const currentPool = pool
  pool = undefined
  database = undefined
  await currentPool.end()
}
