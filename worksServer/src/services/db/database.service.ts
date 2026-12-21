import { AsyncLocalStorage } from 'node:async_hooks'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import * as jobsSchema from '../../features/jobs/jobs.schema'
import * as emailIngestionSchema from '../../features/email-ingestion/email-ingestion.schema'
import * as subscriptionsSchema from '../../features/subscriptions/subscriptions.schema'
import * as reliabilitySchema from '../../features/reliability/reliability.schema'
import { AppError } from '../http/app-error'

const schema = { ...jobsSchema, ...emailIngestionSchema, ...subscriptionsSchema, ...reliabilitySchema }
const databaseContext = new AsyncLocalStorage<NodePgDatabase<typeof schema>>()

export function getDatabase (): NodePgDatabase<typeof schema> {
  const database = databaseContext.getStore()
  if (!database) throw new AppError(503, 'DATABASE_NOT_CONFIGURED', 'Database is unavailable')
  return database
}

export function setDatabaseContext (database: NodePgDatabase<typeof schema>): void {
  databaseContext.enterWith(database)
}
