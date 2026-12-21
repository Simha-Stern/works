import { test } from 'node:test'
import * as assert from 'node:assert'
import { build } from '../helper'
import { detectMimeType, parseMime } from '../../src/features/email-ingestion/email-ingestion.write'
import { validateExtractionResult } from '../../src/features/email-ingestion/extraction.write'

test('email ingestion validates provider-independent payloads before database access', async (t) => {
  const app = await build(t)

  const missingKey = await app.inject({
    method: 'POST',
    url: '/api/v1/emails',
    payload: {
      messageId: 'message-1',
      receivedAt: '2026-12-10T10:00:00Z',
      rawMimeBase64: Buffer.from('MIME').toString('base64')
    }
  })
  assert.equal(missingKey.statusCode, 400)
  assert.equal(missingKey.json().error.code, 'VALIDATION_ERROR')

  const missingMime = await app.inject({
    method: 'POST',
    url: '/api/v1/emails',
    headers: { 'idempotency-key': 'email-test-1' },
    payload: {
      messageId: 'message-1',
      receivedAt: '2026-12-10T10:00:00Z'
    }
  })
  assert.equal(missingMime.statusCode, 400)
  assert.equal(missingMime.json().error.code, 'VALIDATION_ERROR')

  const invalidBase64 = await app.inject({
    method: 'POST',
    url: '/api/v1/emails',
    headers: { 'idempotency-key': 'email-test-2' },
    payload: {
      messageId: 'message-2',
      receivedAt: '2026-12-10T10:00:00Z',
      rawMimeBase64: '%%%invalid%%%'
    }
  })
  assert.equal(invalidBase64.statusCode, 400)
})

test('attachment MIME detection recognizes PDF and image signatures', () => {
  assert.equal(detectMimeType(Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2D])), 'application/pdf')
  assert.equal(detectMimeType(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])), 'image/png')
})

test('MIME parsing extracts plain text and HTML', async () => {
  const raw = Buffer.from([
    'From: sender@example.com',
    'To: jobs@example.com',
    'Subject: New job',
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=utf-8',
    '',
    '<html><body><p>משרה חדשה</p></body></html>'
  ].join('\r\n'))

  const parsed = await parseMime(raw)
  assert.match(parsed.htmlText ?? '', /משרה חדשה/)
  assert.equal(parsed.parsingError, null)
})

test('strict extraction validation rejects inconsistent salaries', () => {
  assert.throws(() => validateExtractionResult({
    jobs: [{
      title: 'מפתח תוכנה',
      company: null,
      role: 'מפתח',
      description: null,
      category: 'הייטק',
      subcategory: 'פיתוח תוכנה',
      jobType: null,
      employmentScope: null,
      locations: [],
      requirements: { experience: null, education: null, training: [], licenses: [], languages: [], skills: [] },
      applicationMethods: [],
      salaryMin: 20000,
      salaryMax: 10000,
      salaryCurrency: 'ILS',
      salaryUnit: 'month',
      originalPublicationDate: null,
      applicationDeadline: null,
      fieldSources: {},
      duplicateCandidates: [],
      warnings: []
    }],
    unsupported: false,
    extra: {},
    warnings: []
  }), /salary minimum/i)
})

test('MIME parsing extracts attached files', async () => {
  const raw = Buffer.from([
    'From: sender@example.com',
    'Subject: Attachment',
    'MIME-Version: 1.0',
    'Content-Type: multipart/mixed; boundary="part-boundary"',
    '',
    '--part-boundary',
    'Content-Type: text/plain',
    'Content-Transfer-Encoding: 7bit',
    '',
    'Job details',
    '--part-boundary',
    'Content-Type: application/pdf',
    'Content-Disposition: attachment; filename="job.pdf"',
    'Content-Transfer-Encoding: base64',
    '',
    'JVBERi0xLjQ=', 
    '--part-boundary--'
  ].join('\r\n'))

  const parsed = await parseMime(raw)
  assert.equal(parsed.attachments.length, 1)
  assert.equal(parsed.attachments[0].fileName, 'job.pdf')
  assert.equal(parsed.attachments[0].mimeType, 'application/pdf')
})
