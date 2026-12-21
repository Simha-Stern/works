import { test } from 'node:test'
import * as assert from 'node:assert'
import { build } from '../helper'
import { assertJobStatusTransition } from '../../src/features/jobs/jobs.write'
import { AppError } from '../../src/services/http/app-error'
import { calculateJobExpiry, calculateExpiryNotification } from '../../src/features/reliability/reliability.service'

test('jobs routes validate paging and create payloads before database access', async (t) => {
  const app = await build(t)
  process.env.JOBS_ADMIN_SECRET = 'test-jobs-admin-secret'

  const invalidLimit = await app.inject({
    url: '/api/v1/jobs?limit=101'
  })
  assert.equal(invalidLimit.statusCode, 400)
  assert.equal(invalidLimit.json().error.code, 'VALIDATION_ERROR')

  const missingIdempotencyKey = await app.inject({
    method: 'POST',
    url: '/api/v1/admin/jobs',
    headers: { 'x-admin-secret': 'test-jobs-admin-secret' },
    payload: { title: 'Backend developer' }
  })
  assert.equal(missingIdempotencyKey.statusCode, 400)

  const missingTitle = await app.inject({
    method: 'POST',
    url: '/api/v1/admin/jobs',
    headers: {
      'x-admin-secret': 'test-jobs-admin-secret',
      'idempotency-key': 'job-create-test'
    },
    payload: { companyName: 'Example' }
  })
  assert.equal(missingTitle.statusCode, 400)

  const invalidSalaryRange = await app.inject({
    method: 'POST',
    url: '/api/v1/admin/jobs',
    headers: {
      'x-admin-secret': 'test-jobs-admin-secret',
      'idempotency-key': 'job-salary-test'
    },
    payload: { title: 'Backend developer', salaryMin: 20000, salaryMax: 10000 }
  })
  assert.equal(invalidSalaryRange.statusCode, 400)
  assert.equal(invalidSalaryRange.json().error.code, 'VALIDATION_ERROR')

  const invalidListSalaryRange = await app.inject({
    url: '/api/v1/jobs?salaryMin=20000&salaryMax=10000'
  })
  assert.equal(invalidListSalaryRange.statusCode, 400)
  assert.equal(invalidListSalaryRange.json().error.code, 'VALIDATION_ERROR')

  const missingSalaryDetails = await app.inject({
    method: 'POST',
    url: '/api/v1/admin/jobs',
    headers: {
      'x-admin-secret': 'test-jobs-admin-secret',
      'idempotency-key': 'job-salary-details-test'
    },
    payload: { title: 'Backend developer', salaryMin: 10000 }
  })
  assert.equal(missingSalaryDetails.statusCode, 400)
  assert.equal(missingSalaryDetails.json().error.fieldErrors[0].field, 'salaryCurrency')

  const publicMutation = await app.inject({
    method: 'POST',
    url: '/api/v1/jobs',
    payload: { title: 'Not allowed publicly' }
  })
  assert.equal(publicMutation.statusCode, 404)

  const adminWithoutSecret = await app.inject({
    method: 'GET',
    url: '/api/v1/admin/jobs'
  })
  assert.equal(adminWithoutSecret.statusCode, 400)
})

test('job statuses follow the documented transition table', () => {
  assert.doesNotThrow(() => assertJobStatusTransition('new', 'pending_review'))
  assert.throws(
    () => assertJobStatusTransition('new', 'published'),
    (error) => error instanceof AppError && error.code === 'INVALID_STATUS_TRANSITION'
  )
})

test('job administration enforces role permissions and separates status updates', async (t) => {
  const app = await build(t)
  process.env.JOBS_ADMIN_SECRET = 'test-jobs-admin-secret'

  const forbiddenDelete = await app.inject({
    method: 'DELETE',
    url: '/api/v1/admin/jobs/00000000-0000-4000-8000-000000000001',
    headers: {
      'x-admin-secret': 'test-jobs-admin-secret',
      'x-admin-role': 'viewer'
    }
  })
  assert.equal(forbiddenDelete.statusCode, 403)
  assert.equal(forbiddenDelete.json().error.code, 'FORBIDDEN')

  const statusThroughPatch = await app.inject({
    method: 'PATCH',
    url: '/api/v1/admin/jobs/00000000-0000-4000-8000-000000000001',
    headers: {
      'x-admin-secret': 'test-jobs-admin-secret',
      'x-admin-role': 'manager'
    },
    payload: { status: 'approved' }
  })
  assert.equal(statusThroughPatch.statusCode, 400)
  assert.equal(statusThroughPatch.json().error.code, 'VALIDATION_ERROR')
})

test('section 7 expiry policy and reliability routes are available', async (t) => {
  const app = await build(t)
  process.env.JOBS_ADMIN_SECRET = 'test-jobs-admin-secret'

  const deadline = new Date('2027-01-10T00:00:00.000Z')
  const expiresAt = calculateJobExpiry({
    applicationDeadline: '2027-01-10',
    publishedAt: null,
    createdAt: deadline
  })
  assert.equal(expiresAt.toISOString(), '2027-01-10T23:59:59.999Z')
  assert.equal(
    calculateExpiryNotification(expiresAt).toISOString(),
    '2027-01-03T23:59:59.999Z'
  )

  const missingSecret = await app.inject({
    url: '/api/v1/admin/reliability/tasks'
  })
  assert.equal(missingSecret.statusCode, 400)

  const retentionMissingPermission = await app.inject({
    method: 'GET',
    url: '/api/v1/admin/reliability/retention',
    headers: {
      'x-admin-secret': 'test-jobs-admin-secret',
      'x-admin-role': 'viewer'
    }
  })
  assert.equal(retentionMissingPermission.statusCode, 403)
})

test('publication routes require approver permission and idempotency keys', async (t) => {
  const app = await build(t)
  process.env.JOBS_ADMIN_SECRET = 'test-jobs-admin-secret'
  const id = '00000000-0000-4000-8000-000000000001'

  const missingPublicationKey = await app.inject({
    method: 'POST',
    url: `/api/v1/admin/jobs/${id}/publish`,
    headers: {
      'x-admin-secret': 'test-jobs-admin-secret',
      'x-admin-role': 'approver'
    },
    payload: { visibility: 'public' }
  })
  assert.equal(missingPublicationKey.statusCode, 400)

  const forbiddenPublication = await app.inject({
    method: 'POST',
    url: `/api/v1/admin/jobs/${id}/publish`,
    headers: {
      'x-admin-secret': 'test-jobs-admin-secret',
      'x-admin-role': 'viewer',
      'idempotency-key': 'publication-test'
    },
    payload: { visibility: 'public' }
  })
  assert.equal(forbiddenPublication.statusCode, 403)

  const restrictedJob = await app.inject({
    url: `/api/v1/jobs/${id}`
  })
  assert.notEqual(restrictedJob.statusCode, 200)
})
