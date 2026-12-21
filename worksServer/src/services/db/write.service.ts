import type { NodePgTransaction } from 'drizzle-orm/node-postgres'
import type { ExtractTablesWithRelations } from 'drizzle-orm'
import * as jobsSchema from '../../features/jobs/jobs.schema'
import * as emailIngestionSchema from '../../features/email-ingestion/email-ingestion.schema'
import * as reliabilitySchema from '../../features/reliability/reliability.schema'
import { getDatabase } from './database.service'

const schema = { ...jobsSchema, ...emailIngestionSchema, ...reliabilitySchema }

export type DatabaseTransaction = NodePgTransaction<
  typeof schema,
  ExtractTablesWithRelations<typeof schema>
>

export function writeToDatabase<T> (
  operation: (transaction: DatabaseTransaction) => Promise<T>
): Promise<T> {
  return getDatabase().transaction(operation)
}
