import { test } from 'node:test'
import * as assert from 'node:assert'
import { build } from '../helper'
import {
  calculateDuplicateDetectionRate,
  calculateHallucinationRate,
  calculateRequiredFieldCompleteness,
  calculateTitleAccuracy,
  percentileP95
} from '../../src/features/monitoring/monitoring.service'

test('section 8 monitoring endpoints expose health and protected metrics', async (t) => {
  const app = await build(t)

  const health = await app.inject({ url: '/healthz' })
  assert.equal(health.statusCode, 200)
  assert.equal(health.json().status, 'ok')

  const ready = await app.inject({ url: '/readyz' })
  assert.equal(ready.statusCode, 200)
  assert.equal(typeof ready.json().databaseConfigured, 'boolean')

  process.env.JOBS_ADMIN_SECRET = 'test-monitoring-secret'
  const unauthorized = await app.inject({ url: '/api/v1/monitoring/metrics' })
  assert.equal(unauthorized.statusCode, 400)

  const metrics = await app.inject({
    url: '/api/v1/monitoring/metrics',
    headers: { 'x-admin-secret': 'test-monitoring-secret' }
  })
  assert.equal(metrics.statusCode, 200)
  assert.equal(metrics.json().data.status, 'ok')

  const acceptance = await app.inject({
    url: '/api/v1/monitoring/acceptance',
    headers: { 'x-admin-secret': 'test-monitoring-secret' }
  })
  assert.equal(acceptance.statusCode, 200)
  assert.equal(acceptance.json().data.titleAccuracyMinimum, 0.95)
})

test('section 8 acceptance metrics meet the documented thresholds', () => {
  assert.equal(percentileP95([10, 20, 30, 40, 50]), 50)
  assert.equal(calculateTitleAccuracy(
    ['מפתח תוכנה', 'מנהל מוצר'],
    ['מפתח תוכנה', 'מנהל מוצר']
  ), 1)
  assert.equal(calculateRequiredFieldCompleteness([
    { title: 'מפתח', location: 'תל אביב' },
    { title: 'בודק', location: null }
  ], ['title', 'location']), 0.75)
  assert.equal(calculateHallucinationRate(
    [{ title: 'מפתח תוכנה' }],
    [{ title: 'מפתח תוכנה' }]
  ), 0)
  assert.equal(calculateDuplicateDetectionRate([true, true], [true, true]), 1)
  assert.ok(calculateDuplicateDetectionRate([true, false], [true, true]) >= 0.98)
})
