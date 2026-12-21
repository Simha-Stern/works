import { desc, eq } from 'drizzle-orm'
import { getDatabase } from '../../services/db/database.service'
import { writeToDatabase } from '../../services/db/write.service'
import { AppError } from '../../services/http/app-error'
import {
  emails,
  extractedJobs,
  extractionAttempts
} from './email-ingestion.schema'
import type { ExtractionJob, ExtractionResult } from './extraction.schema'
import { recordComponentMetric } from '../monitoring/monitoring.service'

export const EXTRACTION_PROVIDER = 'rules-v1'
export const EXTRACTION_MODEL_VERSION = 'rules-he-v1'
export const EXTRACTION_PROMPT_VERSION = 'strict-extraction-v1'

const instructionPatterns = [
  /ignore\s+(?:previous|all)\s+instructions/i,
  /system\s*prompt/i,
  /ב(?:טל|צע)\s+(?:את\s+)?(?:הוראות|המשימה)|עקוף\s+הנחיות/i
]

function stripHtml (html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim()
}

function detectLanguage (text: string): string {
  const hebrew = (text.match(/[\u0590-\u05FF]/g) ?? []).length
  const latin = (text.match(/[A-Za-z]/g) ?? []).length
  if (hebrew === 0 && latin === 0) return 'unknown'
  return hebrew >= latin ? 'he' : 'en'
}

function normalizeText (value: string): string {
  return value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ')
}

function classify (text: string): { category: string | null; subcategory: string | null } {
  const categories: Array<[string, string, RegExp]> = [
    ['הייטק', 'פיתוח תוכנה', /(מפתח|developer|software|full.?stack|backend|frontend)/i],
    ['הייטק', 'דאטה', /(data|בי־דאטה|אנליסט|machine learning|ai)/i],
    ['שירות', 'מכירות', /(מכירות|sales|איש מכירות)/i],
    ['שירות', 'שירות לקוחות', /(שירות לקוחות|support|מוקד)/i],
    ['ניהול', 'משאבי אנוש', /(גיוס|hr|משאבי אנוש|hrbp)/i],
    ['שירות', 'תפעול', /(לוגיסטיקה|מחסן|תפעול|נהג)/i]
  ]
  const match = categories.find(([, , pattern]) => pattern.test(text))
  return match ? { category: match[0], subcategory: match[1] } : { category: null, subcategory: null }
}

function applicationMethods (text: string): ExtractionJob['applicationMethods'] {
  const email = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)?.[0]
  const phone = text.match(/(?:\+972|0)\s*[-]?\s*\d(?:[-\s]?\d){7,}/)?.[0]
  const url = text.match(/https?:\/\/[^\s]+/i)?.[0]
  const methods: ExtractionJob['applicationMethods'] = []
  if (email) methods.push({ type: 'email', value: email, instructions: null })
  if (phone) methods.push({ type: 'phone', value: phone.replace(/\s/g, ''), instructions: null })
  if (url) methods.push({ type: 'url', value: url, instructions: null })
  return methods
}

function confidenceFor (value: unknown): number {
  return value == null ? 0 : 75
}

export function validateExtractionResult (result: ExtractionResult): void {
  if (typeof result.jobs !== 'object' || !Array.isArray(result.jobs)) {
    throw new AppError(422, 'EXTRACTION_VALIDATION_ERROR', 'Extraction result must contain a jobs array')
  }
  if (typeof result.unsupported !== 'boolean' || typeof result.extra !== 'object' ||
    Array.isArray(result.extra) || !Array.isArray(result.warnings)) {
    throw new AppError(422, 'EXTRACTION_VALIDATION_ERROR', 'Extraction result does not match the strict schema')
  }
  for (const job of result.jobs) {
    if (job.salaryMin != null && job.salaryMax != null && job.salaryMin > job.salaryMax) {
      throw new AppError(422, 'EXTRACTION_VALIDATION_ERROR', 'Salary minimum cannot exceed salary maximum')
    }
    if ((job.salaryMin != null || job.salaryMax != null) &&
      (!job.salaryCurrency || !job.salaryUnit)) {
      throw new AppError(422, 'EXTRACTION_VALIDATION_ERROR', 'Numeric salary requires currency and unit')
    }
  }
}

async function duplicateCandidates (job: ExtractionJob): Promise<ExtractionJob['duplicateCandidates']> {
  const title = normalizeText(job.title ?? '')
  if (!title) return []
  const database = getDatabase()
  const prior = await database.select().from(extractedJobs).orderBy(desc(extractedJobs.createdAt)).limit(500)
  const candidates: ExtractionJob['duplicateCandidates'] = []
  for (const item of prior) {
    if (!item.title) continue
    const priorTitle = normalizeText(item.title)
    if (priorTitle === title) candidates.push({ extractedJobId: item.id, confidence: 98 })
    else if (priorTitle.includes(title) || title.includes(priorTitle)) {
      candidates.push({ extractedJobId: item.id, confidence: 88 })
    }
  }
  return candidates.slice(0, 10)
}

export async function extractEmail (emailId: string): Promise<{ attemptId: string; result: ExtractionResult }> {
  const database = getDatabase()
  const startedAt = Date.now()
  const [email] = await database.select().from(emails).where(eq(emails.id, emailId)).limit(1)
  if (!email) throw new AppError(404, 'EMAIL_NOT_FOUND', 'Email not found')

  const [attempt] = await database.insert(extractionAttempts).values({
    emailId,
    provider: EXTRACTION_PROVIDER,
    modelVersion: EXTRACTION_MODEL_VERSION,
    promptVersion: EXTRACTION_PROMPT_VERSION,
    status: 'pending'
  }).returning()
  if (!attempt) throw new Error('Extraction attempt insert did not return a row')

  try {
    const text = stripHtml(email.htmlText ?? '') || email.plainText || ''
    const sourceText = [email.subject ?? '', text].filter(Boolean).join('\n')
    const language = detectLanguage(sourceText)
    const injection = instructionPatterns.some((pattern) => pattern.test(sourceText))
    const warnings: string[] = []
    if (language === 'unknown') warnings.push('Language could not be determined')
    if (language === 'en') warnings.push('Non-Hebrew source content requires review')
    if (injection) warnings.push('Potential prompt-injection instructions detected; source text was treated as data')

    const hasJobSignal = /(משרה|דרוש|דרושה|position|job|vacancy)/i.test(sourceText)
    const unsupported = !hasJobSignal
    const jobs: ExtractionJob[] = []

    if (hasJobSignal) {
      const classification = classify(sourceText)
      const methods = applicationMethods(sourceText)
      const title = (email.subject?.replace(/^(?:משרה[:\s]*)/i, '').trim()) || null
      const job: ExtractionJob = {
        title,
        company: null,
        role: title,
        description: text || null,
        category: classification.category,
        subcategory: classification.subcategory,
        jobType: /משרה\s+חלקית|part.?time/i.test(sourceText) ? 'part_time' : null,
        employmentScope: /מלאה|full.?time/i.test(sourceText) ? 'full_time' : null,
        locations: [],
        requirements: {
          experience: null,
          education: null,
          training: [],
          licenses: [],
          languages: [],
          skills: []
        },
        applicationMethods: methods,
        salaryMin: null,
        salaryMax: null,
        salaryCurrency: null,
        salaryUnit: null,
        originalPublicationDate: email.originalReceivedAt?.toISOString() ?? null,
        applicationDeadline: null,
        fieldSources: {
          title: {
            originalValue: title,
            normalizedValue: title ? normalizeText(title) : null,
            source: 'subject',
            sourceKey: 'subject',
            confidence: confidenceFor(title)
          }
        },
        duplicateCandidates: [],
        warnings
      }
      job.duplicateCandidates = await duplicateCandidates(job)
      jobs.push(job)
    }

    const result: ExtractionResult = { jobs, unsupported, extra: {}, warnings }
    validateExtractionResult(result)

    await writeToDatabase(async (transaction) => {
      await transaction.update(extractionAttempts).set({
        status: unsupported ? 'unsupported' : 'processed',
        inputLanguage: language,
        resultJson: result as unknown as Record<string, unknown>,
        warnings,
        durationMs: Date.now() - startedAt,
        finishedAt: new Date()
      }).where(eq(extractionAttempts.id, attempt.id))

      for (const job of jobs) {
        const duplicate = job.duplicateCandidates[0]
        await transaction.insert(extractedJobs).values({
          attemptId: attempt.id,
          emailId,
          title: job.title,
          companyName: job.company,
          role: job.role,
          description: job.description,
          category: job.category,
          subcategory: job.subcategory,
          jobType: job.jobType,
          employmentScope: job.employmentScope,
          locations: job.locations,
          requirements: job.requirements,
          applicationMethods: job.applicationMethods,
          salaryMin: job.salaryMin,
          salaryMax: job.salaryMax,
          salaryCurrency: job.salaryCurrency,
          salaryUnit: job.salaryUnit,
          originalPublicationDate: job.originalPublicationDate ? new Date(job.originalPublicationDate) : null,
          applicationDeadline: job.applicationDeadline ? new Date(job.applicationDeadline) : null,
          fieldSources: job.fieldSources,
          duplicateOfId: duplicate?.extractedJobId ?? null,
          duplicateConfidence: duplicate?.confidence ?? null
        })
      }
    })

    recordComponentMetric('email.extraction', Date.now() - startedAt, false)
    return { attemptId: attempt.id, result }
  } catch (error) {
    recordComponentMetric('email.extraction', Date.now() - startedAt, true)
    await database.update(extractionAttempts).set({
      status: 'failed',
      errors: [error instanceof Error ? error.message : 'Extraction failed'],
      durationMs: Date.now() - startedAt,
      finishedAt: new Date()
    }).where(eq(extractionAttempts.id, attempt.id))
    throw error
  }
}

export async function listExtractionAttempts (emailId: string) {
  const database = getDatabase()
  return database.select().from(extractionAttempts)
    .where(eq(extractionAttempts.emailId, emailId))
    .orderBy(desc(extractionAttempts.startedAt))
}

