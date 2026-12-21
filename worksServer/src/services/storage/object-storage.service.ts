import { mkdir, readFile, unlink, writeFile, chmod } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'
import { randomUUID, createCipheriv, createDecipheriv } from 'node:crypto'

export interface ObjectStorage {
  put: (category: 'mime' | 'attachments', data: Buffer, sha256: string) => Promise<string>
  read: (storageKey: string) => Promise<Buffer>
  remove: (storageKey: string) => Promise<void>
}

function storageRoot (): string {
  return resolve(process.env.EMAIL_STORAGE_DIR ?? join(process.cwd(), 'storage', 'emails'))
}

function encryptionKey (): Buffer | null {
  const configured = process.env.EMAIL_STORAGE_ENCRYPTION_KEY
  if (!configured) return null
  if (!/^[a-fA-F0-9]{64}$/.test(configured)) {
    throw new Error('EMAIL_STORAGE_ENCRYPTION_KEY must be 32 bytes encoded as 64 hexadecimal characters')
  }
  return Buffer.from(configured, 'hex')
}

function encrypt (data: Buffer): Buffer {
  const key = encryptionKey()
  if (!key) return data
  const iv = randomUUID().replace(/-/g, '').slice(0, 24)
  const ivBuffer = Buffer.from(iv, 'hex')
  const cipher = createCipheriv('aes-256-gcm', key, ivBuffer)
  const encrypted = Buffer.concat([cipher.update(data), cipher.final()])
  return Buffer.concat([
    Buffer.from('WORKSENC1'),
    ivBuffer,
    cipher.getAuthTag(),
    encrypted
  ])
}

function decrypt (data: Buffer): Buffer {
  if (!data.subarray(0, 9).equals(Buffer.from('WORKSENC1'))) return data
  const key = encryptionKey()
  if (!key) throw new Error('Encrypted email storage requires EMAIL_STORAGE_ENCRYPTION_KEY')
  const iv = data.subarray(9, 21)
  const authTag = data.subarray(21, 37)
  const encrypted = data.subarray(37)
  const decipher = createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(authTag)
  return Buffer.concat([decipher.update(encrypted), decipher.final()])
}

function safeKey (category: 'mime' | 'attachments', sha256: string): string {
  const key = `${category}/${sha256.slice(0, 2)}/${sha256.slice(2, 4)}/${sha256}-${randomUUID()}`
  return key
}

export function getObjectStorage (): ObjectStorage {
  const root = storageRoot()

  return {
    async put (category, data, sha256) {
      const key = safeKey(category, sha256)
      const absolutePath = resolve(root, key)
      if (absolutePath !== root && !absolutePath.startsWith(`${root}${sep}`)) {
        throw new Error('Invalid storage key')
      }
      await mkdir(dirname(absolutePath), { recursive: true })
      await writeFile(absolutePath, encrypt(data), { flag: 'wx', mode: 0o600 })
      await chmod(absolutePath, 0o600).catch(() => undefined)
      return key
    },
    async read (storageKey) {
      const absolutePath = resolve(root, storageKey)
      if (!absolutePath.startsWith(`${root}${sep}`)) throw new Error('Invalid storage key')
      return decrypt(await readFile(absolutePath))
    },
    async remove (storageKey) {
      const absolutePath = resolve(root, storageKey)
      if (!absolutePath.startsWith(`${root}${sep}`)) throw new Error('Invalid storage key')
      await unlink(absolutePath).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error
      })
    }
  }
}
