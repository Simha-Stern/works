import { createHash } from 'node:crypto'
import { simpleParser } from 'mailparser'
import { eq, or } from 'drizzle-orm'
import { AppError } from '../../services/http/app-error'
import { writeToDatabase } from '../../services/db/write.service'
import { getObjectStorage } from '../../services/storage/object-storage.service'
import { scanAttachment } from '../../services/storage/malware-scan.service'
import {
  emailAttachments,
  emails,
  emailSources,
  type EmailAttachment,
  type Email
} from './email-ingestion.schema'

export type EmailAttachmentInput = {
  fileName: string
  mimeType?: string | null
  base64: string
}

export type EmailIngestInput = {
  sourceId?: string
  sourceName?: string
  messageId: string
  fromAddress?: string | null
  forwardedAddress?: string | null
  subject?: string | null
  receivedAt: string
  originalReceivedAt?: string | null
  threadIds?: string[]
  headers?: Record<string, string | string[]>
  rawMimeBase64: string
  attachments?: EmailAttachmentInput[]
}

export type IngestedEmail = { email: Email; attachments: EmailAttachment[] }

function sha256 (data: Buffer): string {
  return createHash('sha256').update(data).digest('hex')
}

function decodeBase64 (value: string, field: string): Buffer {
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid base64 content', [
      { field, message: 'Must contain valid base64 data' }
    ])
  }
  return Buffer.from(value, 'base64')
}

export function detectMimeType (data: Buffer, declaredMimeType?: string | null): string | null {
  if (data.subarray(0, 4).equals(Buffer.from([0x25, 0x50, 0x44, 0x46]))) return 'application/pdf'
  if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))) return 'image/png'
  if (data.subarray(0, 3).equals(Buffer.from([0xFF, 0xD8, 0xFF]))) return 'image/jpeg'
  if (/^GIF87a|^GIF89a/.test(data.subarray(0, 6).toString('ascii'))) return 'image/gif'
  return declaredMimeType ?? null
}

export type ParsedEmail = {
  plainText: string | null
  htmlText: string | null
  parsingError: string | null
  attachments: Array<{
    fileName: string
    mimeType: string
    data: Buffer
    isInline: boolean
    contentId: string | null
  }>
}

export async function parseMime (rawMime: Buffer): Promise<ParsedEmail> {
  try {
    const parsed = await simpleParser(rawMime)
    const html = typeof parsed.html === 'string' ? parsed.html : null
    return {
      plainText: parsed.text ?? null,
      htmlText: html,
      parsingError: null,
      attachments: (parsed.attachments ?? []).map((attachment, index) => ({
        fileName: attachment.filename ?? `attachment-${index + 1}`,
        mimeType: attachment.contentType,
        data: Buffer.isBuffer(attachment.content) ? attachment.content : Buffer.from(attachment.content),
        isInline: Boolean((attachment as { related?: boolean }).related),
        contentId: attachment.cid ?? null
      }))
    }
  } catch (error) {
    return {
      plainText: null,
      htmlText: null,
      parsingError: error instanceof Error ? error.message : 'MIME parsing failed',
      attachments: []
    }
  }
}

function allowedMimeTypes(): Set<string> {
  const configured = process.env.EMAIL_ALLOWED_MIME_TYPES
  const values = configured
    ? configured.split(',').map((value) => value.trim().toLowerCase()).filter(Boolean)
    : ['application/pdf', 'image/png', 'image/jpeg', 'image/gif']
  return new Set(values)
}

function senderDetails(input: EmailIngestInput): { method: string; confidence: string } {
  if (input.sourceId) return { method: 'configured_source_id', confidence: 'high' }
  if (input.sourceName) return { method: 'configured_source_name', confidence: 'medium' }
  if (input.forwardedAddress) return { method: 'forwarded_header', confidence: 'medium' }
  if (input.fromAddress) return { method: 'from_header', confidence: 'medium' }
  return { method: 'unverified', confidence: 'unknown' }
}

export async function ingestEmail (input: EmailIngestInput, idempotencyKey: string): Promise<IngestedEmail> {
  const rawMime = decodeBase64(input.rawMimeBase64, 'rawMimeBase64')
  if (rawMime.length === 0) {
    throw new AppError(400, 'VALIDATION_ERROR', 'The MIME message cannot be empty', [
      { field: 'rawMimeBase64', message: 'Must decode to non-empty content' }
    ])
  }
  const maxMimeSize = Number(process.env.EMAIL_MAX_MIME_BYTES ?? 25 * 1024 * 1024)
  if (rawMime.length > maxMimeSize) {
    throw new AppError(413, 'PAYLOAD_TOO_LARGE', 'The MIME message exceeds the configured size limit')
  }
  const parsed = await parseMime(rawMime)
  const sender = senderDetails(input)

  const providedAttachments = (input.attachments ?? []).map((attachment) => ({
    fileName: attachment.fileName,
    mimeType: attachment.mimeType ?? null,
    data: decodeBase64(attachment.base64, `attachments.${attachment.fileName}`),
    isInline: false,
    contentId: null
  }))
  const mimeAttachments = parsed.attachments
  const combinedAttachments = [...providedAttachments, ...mimeAttachments]
  const seenHashes = new Set<string>()

  const attachments = await Promise.all(combinedAttachments.map(async (attachment) => {
    const data = attachment.data
    const attachmentHash = sha256(data)
    if (seenHashes.has(attachmentHash)) return null
    seenHashes.add(attachmentHash)
    const maxAttachmentSize = Number(process.env.EMAIL_MAX_ATTACHMENT_BYTES ?? 10 * 1024 * 1024)
    if (data.length > maxAttachmentSize) {
      throw new AppError(413, 'PAYLOAD_TOO_LARGE', `Attachment ${attachment.fileName} exceeds the configured size limit`)
    }
    const detectedMimeType = detectMimeType(data, attachment.mimeType)
    if (!detectedMimeType || !allowedMimeTypes().has(detectedMimeType.toLowerCase())) {
      throw new AppError(415, 'ATTACHMENT_TYPE_NOT_ALLOWED',
        `Attachment ${attachment.fileName} is not an allowed file type`)
    }
    const malwareStatus = await scanAttachment(attachment.fileName, data)
    if (malwareStatus === 'infected') {
      throw new AppError(422, 'MALWARE_DETECTED',
        `Attachment ${attachment.fileName} was rejected by the malware scanner`)
    }
    return { ...attachment, data, detectedMimeType, malwareStatus }
  }))
  const uniqueAttachments = attachments.filter((attachment): attachment is NonNullable<typeof attachment> => attachment !== null)

  const storage = getObjectStorage()

  return writeToDatabase(async (transaction) => {
    const [existingByMessage] = await transaction
      .select()
      .from(emails)
      .where(or(eq(emails.messageId, input.messageId), eq(emails.idempotencyKey, idempotencyKey)))
      .limit(1)

    if (existingByMessage) {
      if (
        existingByMessage.idempotencyKey !== idempotencyKey ||
        existingByMessage.messageId !== input.messageId
      ) {
        throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'Idempotency-Key was used for a different message')
      }
      const existingAttachments = await transaction
        .select()
        .from(emailAttachments)
        .where(eq(emailAttachments.emailId, existingByMessage.id))
      return { email: existingByMessage, attachments: existingAttachments }
    }

    let sourceId = input.sourceId
    if (!sourceId && input.sourceName) {
      const [source] = await transaction.insert(emailSources).values({
        name: input.sourceName,
        aliases: input.fromAddress ? [input.fromAddress] : []
      }).returning()
      sourceId = source?.id
    }

    const rawMimeHash = sha256(rawMime)
    const rawMimeStorageKey = await storage.put('mime', rawMime, rawMimeHash)
    const storedAttachments: Array<{
      fileName: string
      mimeType: string | null
      detectedMimeType: string | null
      sizeBytes: number
      sha256: string
      storageKey: string
      isInline: boolean
      contentId: string | null
    }> = []

    try {
      for (const attachment of uniqueAttachments) {
        const attachmentHash = sha256(attachment.data)
        const storageKey = await storage.put('attachments', attachment.data, attachmentHash)
        storedAttachments.push({
          fileName: attachment.fileName,
          mimeType: attachment.mimeType ?? null,
          detectedMimeType: attachment.detectedMimeType,
          sizeBytes: attachment.data.length,
          sha256: attachmentHash,
          storageKey,
          isInline: attachment.isInline,
          contentId: attachment.contentId
        })
      }

      const [email] = await transaction.insert(emails).values({
        sourceId,
        idempotencyKey,
        messageId: input.messageId,
        fromAddress: input.fromAddress ?? null,
        forwardedAddress: input.forwardedAddress ?? null,
        subject: input.subject ?? null,
        receivedAt: new Date(input.receivedAt),
        originalReceivedAt: input.originalReceivedAt ? new Date(input.originalReceivedAt) : null,
        threadIds: input.threadIds ?? [],
        headers: input.headers ?? {},
        plainText: parsed.plainText,
        htmlText: parsed.htmlText,
        parsingError: parsed.parsingError,
        senderDetectionMethod: sender.method,
        senderConfidence: sender.confidence,
        rawMimeSha256: rawMimeHash,
        rawMimeSize: rawMime.length,
        rawMimeStorageKey
      }).onConflictDoNothing().returning()

      if (!email) {
        const [existing] = await transaction
          .select()
          .from(emails)
          .where(or(eq(emails.messageId, input.messageId), eq(emails.idempotencyKey, idempotencyKey)))
          .limit(1)
        if (!existing) throw new Error('Email insert conflict did not return a row')
        if (existing.idempotencyKey !== idempotencyKey || existing.messageId !== input.messageId) {
          throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'Idempotency-Key was used for a different message')
        }
        await storage.remove(rawMimeStorageKey)
        await Promise.all(storedAttachments.map((attachment) => storage.remove(attachment.storageKey)))
        const existingAttachments = await transaction
          .select()
          .from(emailAttachments)
          .where(eq(emailAttachments.emailId, existing.id))
        return { email: existing, attachments: existingAttachments }
      }

      const insertedAttachments = storedAttachments.length
        ? await transaction.insert(emailAttachments).values(
          storedAttachments.map((attachment) => ({ ...attachment, emailId: email.id }))
        ).returning()
        : []

      return { email, attachments: insertedAttachments }
    } catch (error) {
      await storage.remove(rawMimeStorageKey)
      await Promise.all(storedAttachments.map((attachment) => storage.remove(attachment.storageKey)))
      throw error
    }
  })
}
