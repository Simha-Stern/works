import { AsyncLocalStorage } from 'node:async_hooks'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import * as jobsSchema from '../../features/jobs/jobs.schema'
import * as emailIngestionSchema from '../../features/email-ingestion/email-ingestion.schema'
import * as subscriptionsSchema from '../../features/subscriptions/subscriptions.schema'
import * as reliabilitySchema from '../../features/reliability/reliability.schema'
import { AppError } from '../http/app-error'

export const databaseSchema = { ...jobsSchema, ...emailIngestionSchema, ...subscriptionsSchema, ...reliabilitySchema }
type Database = NodePgDatabase<typeof databaseSchema>
const databaseContext = new AsyncLocalStorage<Database>()

export function getDatabase (): Database {
  const database = databaseContext.getStore()
  if (!database) throw new AppError(503, 'DATABASE_NOT_CONFIGURED', 'Database is unavailable')
  return database
}

export function runWithDatabase<T> (
  database: Database,
  callback: () => T
): T {
  return databaseContext.run(database, callback)
}
