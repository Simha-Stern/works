import { test } from 'node:test'
import * as assert from 'node:assert'
import { build } from '../helper'

test('subscription routes validate consent and preference ranges', async (t) => {
  const app = await build(t)

  const missingConsent = await app.inject({
    method: 'POST',
    url: '/api/v1/subscriptions',
    payload: {
      email: 'person@example.com',
      consentTextVersion: '2026-12-1'
    }
  })
  assert.equal(missingConsent.statusCode, 400)
  assert.equal(missingConsent.json().error.code, 'VALIDATION_ERROR')

  const invalidEmail = await app.inject({
    method: 'POST',
    url: '/api/v1/subscriptions',
    payload: {
      email: 'not-an-email',
      consent: true,
      consentTextVersion: '2026-12-1'
    }
  })
  assert.equal(invalidEmail.statusCode, 400)

  const invalidVerificationToken = await app.inject({
    method: 'POST',
    url: '/api/v1/subscriptions/verify',
    payload: { token: 'x' }
  })
  assert.equal(invalidVerificationToken.statusCode, 400)
})

test('audience and delivery routes require administration or webhook secrets', async (t) => {
  const app = await build(t)

  const missingAudienceSecret = await app.inject({
    method: 'POST',
    url: '/api/v1/subscriptions/audiences',
    payload: { name: 'Developers' }
  })
  assert.equal(missingAudienceSecret.statusCode, 400)

  const missingWebhookSecret = await app.inject({
    method: 'POST',
    url: '/api/v1/subscriptions/webhooks/bounce',
    payload: { email: 'bounce@example.com' }
  })
  assert.equal(missingWebhookSecret.statusCode, 400)

  process.env.SUBSCRIPTIONS_ADMIN_SECRET = 'test-subscriptions-secret'
  const invalidAudience = await app.inject({
    method: 'POST',
    url: '/api/v1/subscriptions/audiences',
    headers: { 'x-admin-secret': 'test-subscriptions-secret' },
    payload: {}
  })
  assert.equal(invalidAudience.statusCode, 400)

  const invalidDelivery = await app.inject({
    method: 'POST',
    url: '/api/v1/subscriptions/deliveries/send',
    headers: { 'x-admin-secret': 'test-subscriptions-secret' },
    payload: { frequency: 'monthly', jobIds: [] }
  })
  assert.equal(invalidDelivery.statusCode, 400)
})
