import { count, desc, eq, lt } from 'drizzle-orm'
import { getObjectStorage } from '../services/storage/object-storage.service'
import { getDatabase } from '../services/db/database.service'
import {
  ingestEmail,
  type EmailIngestInput
} from '../features/email-ingestion/email-ingestion.write'
import {
  emailAttachments,
  emails,
  type EmailAttachment,
  type Email
} from '../features/email-ingestion/email-ingestion.schema'

export type IngestedEmail = { email: Email; attachments: EmailAttachment[] }

export async function ingestEmailMessage (
  input: EmailIngestInput,
  idempotencyKey: string
): Promise<IngestedEmail> {
  return ingestEmail(input, idempotencyKey)
}

export async function listEmails (limit = 20, offset = 0): Promise<{ data: Email[]; total: number }> {
  const database = getDatabase()
  const [data, [countResult]] = await Promise.all([
    database.select().from(emails).orderBy(desc(emails.receivedAt)).limit(limit).offset(offset),
    database.select({ total: count() }).from(emails)
  ])
  return { data, total: countResult?.total ?? 0 }
}

export async function getEmailWithAttachments (
  id: string
): Promise<{ email: Email; attachments: EmailAttachment[] } | null> {
  const database = getDatabase()
  const [email] = await database.select().from(emails).where(eq(emails.id, id)).limit(1)
  if (!email) return null
  const attachments = await database
    .select()
    .from(emailAttachments)
    .where(eq(emailAttachments.emailId, id))
  return { email, attachments }
}

export async function getRawMimeEmail (id: string): Promise<Email | null> {
  const [email] = await getDatabase().select().from(emails).where(eq(emails.id, id)).limit(1)
  return email ?? null
}

export async function getAttachment (id: string): Promise<EmailAttachment | null> {
  const [attachment] = await getDatabase()
    .select()
    .from(emailAttachments)
    .where(eq(emailAttachments.id, id))
    .limit(1)
  return attachment ?? null
}

export async function purgeEmailsOlderThan (retentionDays: number): Promise<{ deleted: number }> {
  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000)
  const database = getDatabase()
  const expired = await database.select().from(emails).where(lt(emails.receivedAt, cutoff))
  const storage = getObjectStorage()

  for (const email of expired) {
    const attachments = await database
      .select()
      .from(emailAttachments)
      .where(eq(emailAttachments.emailId, email.id))
    await Promise.all([
      storage.remove(email.rawMimeStorageKey),
      ...attachments.map((attachment) => storage.remove(attachment.storageKey))
    ])
  }

  if (expired.length === 0) return { deleted: 0 }
  await database.delete(emails).where(lt(emails.receivedAt, cutoff))
  return { deleted: expired.length }
}
