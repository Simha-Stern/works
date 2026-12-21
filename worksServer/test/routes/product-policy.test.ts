import { test } from 'node:test'
import * as assert from 'node:assert'
import { build } from '../helper'
import { getProductPolicy } from '../../src/features/product/product-policy.service'

test('section 9 product policy exposes closed MVP decisions', async (t) => {
  const app = await build(t)
  process.env.JOBS_ADMIN_SECRET = 'test-product-policy-secret'
  process.env.JOB_DEFAULT_EXPIRY_DAYS = '30'
  process.env.JOB_EXPIRY_NOTIFY_DAYS = '7'

  const unauthorized = await app.inject({ url: '/api/v1/product-policy/' })
  assert.equal(unauthorized.statusCode, 400)

  const policy = await app.inject({
    url: '/api/v1/product-policy/',
    headers: { 'x-admin-secret': 'test-product-policy-secret' }
  })
  assert.equal(policy.statusCode, 200)
  assert.equal(policy.json().data.membersAccess.audience, 'approved-subscriber-only')
  assert.equal(policy.json().data.audiences.stageOneAssignment, 'manual')
  assert.equal(policy.json().data.translation.includedInMvp, false)
  assert.equal(policy.json().data.delivery.provider, 'smtp-via-nodemailer')
})

test('section 9 policy runtime expiry defaults are numeric and usable', () => {
  process.env.JOB_DEFAULT_EXPIRY_DAYS = '30'
  process.env.JOB_EXPIRY_NOTIFY_DAYS = '7'
  const policy = getProductPolicy()
  assert.equal(policy.expiry.defaultDays, 30)
  assert.equal(policy.expiry.notificationDays, 7)
  assert.equal(policy.retention.emailsDays, 365)
})
