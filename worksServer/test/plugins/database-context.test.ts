import { test } from 'node:test'
import * as assert from 'node:assert/strict'
import { Client } from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import { databaseSchema, getDatabase, runWithDatabase } from '../../src/services/db/database.service'
import { AppError } from '../../src/services/http/app-error'

test('database context is request-scoped across async work', async () => {
  const firstDatabase = drizzle(new Client(), { schema: databaseSchema })
  const secondDatabase = drizzle(new Client(), { schema: databaseSchema })

  const [firstResult, secondResult] = await Promise.all([
    runWithDatabase(firstDatabase, async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
      return getDatabase()
    }),
    runWithDatabase(secondDatabase, async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
      return getDatabase()
    })
  ])

  assert.strictEqual(firstResult, firstDatabase)
  assert.strictEqual(secondResult, secondDatabase)
  assert.throws(
    () => getDatabase(),
    (error) => error instanceof AppError && error.code === 'DATABASE_NOT_CONFIGURED'
  )
})
