export const RECEIPT_BUCKET = 'receipts'
export const MAX_RECEIPT_BYTES = 5 * 1024 * 1024 // 5 MB

export const ALLOWED_RECEIPT_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const

export type AllowedReceiptMime = (typeof ALLOWED_RECEIPT_MIMES)[number]
export type ReceiptEntity = 'transactions' | 'ledger' | 'investments'
export type HouseholdReceiptEntity = 'expenses' | 'settlements'

export const RECEIPT_ACCEPT_ATTR = ALLOWED_RECEIPT_MIMES.join(',')

const MIME_TO_EXT: Record<AllowedReceiptMime, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
}

export interface ReceiptBucketClient {
  upload: (
    path: string,
    file: File | Blob,
    options: { contentType: string; upsert: boolean },
  ) => Promise<{ data: { path: string } | null; error: { message: string } | null }>
  createSignedUrl: (
    path: string,
    expiresIn: number,
  ) => Promise<{ data: { signedUrl: string } | null; error: { message: string } | null }>
  remove: (
    paths: string[],
  ) => Promise<{ error: { message: string } | null }>
}

export interface ReceiptStorageClient {
  storage: {
    from: (bucket: string) => ReceiptBucketClient
  }
}

async function getBucket(client?: ReceiptStorageClient): Promise<ReceiptBucketClient> {
  if (client) return client.storage.from(RECEIPT_BUCKET)
  // Dynamic import keeps pure utility imports safe in Vitest/CI where
  // VITE_SUPABASE_URL may be unset.
  const { supabase } = await import('@/lib/supabase')
  return supabase.storage.from(RECEIPT_BUCKET)
}

export function isAllowedReceiptMime(mime: string): mime is AllowedReceiptMime {
  return (ALLOWED_RECEIPT_MIMES as readonly string[]).includes(mime)
}

export function mimeToExtension(mime: string): string {
  if (!isAllowedReceiptMime(mime)) {
    throw new Error('Unsupported file type. Upload a JPG, PNG, WebP, or PDF.')
  }
  return MIME_TO_EXT[mime]
}

export function validateReceiptFile(file: { size: number; type: string }): string | null {
  if (file.size <= 0) {
    return 'Selected file is empty.'
  }
  if (file.size > MAX_RECEIPT_BYTES) {
    return 'File is too large. Maximum size is 5 MB.'
  }
  if (!isAllowedReceiptMime(file.type)) {
    return 'Unsupported file type. Upload a JPG, PNG, WebP, or PDF.'
  }
  return null
}

export function buildReceiptPath(
  userId: string,
  entity: ReceiptEntity,
  mime: string,
  id: string = crypto.randomUUID(),
): string {
  const cleanUser = userId.trim()
  if (!cleanUser || cleanUser.includes('/') || cleanUser.includes('..')) {
    throw new Error('Invalid user id for receipt path.')
  }
  const cleanId = id.trim()
  if (!cleanId || cleanId.includes('/') || cleanId.includes('..')) {
    throw new Error('Invalid receipt id.')
  }
  const ext = mimeToExtension(mime)
  return `${cleanUser}/${entity}/${cleanId}.${ext}`
}

export function buildHouseholdReceiptPath(
  householdId: string,
  entity: HouseholdReceiptEntity,
  mime: string,
  id: string = crypto.randomUUID(),
): string {
  const cleanHid = householdId.trim()
  if (!cleanHid || cleanHid.includes('/') || cleanHid.includes('..')) {
    throw new Error('Invalid household id for receipt path.')
  }
  const cleanId = id.trim()
  if (!cleanId || cleanId.includes('/') || cleanId.includes('..')) {
    throw new Error('Invalid receipt id.')
  }
  const ext = mimeToExtension(mime)
  return `households/${cleanHid}/${entity}/${cleanId}.${ext}`
}

export function isPdfReceiptPath(path: string | null | undefined): boolean {
  return Boolean(path && path.toLowerCase().endsWith('.pdf'))
}

export function receiptFileName(path: string | null | undefined): string {
  if (!path) return ''
  const parts = path.split('/')
  return parts[parts.length - 1] ?? path
}

export async function uploadReceipt(
  file: File,
  userId: string,
  entity: ReceiptEntity,
  client?: ReceiptStorageClient,
): Promise<string> {
  const validationError = validateReceiptFile(file)
  if (validationError) throw new Error(validationError)

  const path = buildReceiptPath(userId, entity, file.type)
  const bucket = await getBucket(client)
  const { data, error } = await bucket.upload(path, file, {
    contentType: file.type,
    upsert: false,
  })
  if (error) {
    if (/bucket not found/i.test(error.message)) {
      throw new Error('Receipts storage bucket not found. Run migration 023_receipt_storage.sql first.')
    }
    throw new Error(error.message)
  }
  return data?.path ?? path
}

export async function uploadHouseholdReceipt(
  file: File,
  householdId: string,
  entity: HouseholdReceiptEntity,
  client?: ReceiptStorageClient,
): Promise<string> {
  const validationError = validateReceiptFile(file)
  if (validationError) throw new Error(validationError)

  const path = buildHouseholdReceiptPath(householdId, entity, file.type)
  const bucket = await getBucket(client)
  const { data, error } = await bucket.upload(path, file, {
    contentType: file.type,
    upsert: false,
  })
  if (error) {
    if (/bucket not found|row-level security/i.test(error.message)) {
      throw new Error('Household receipts storage is not configured. Run migration 026_household_automations.sql first.')
    }
    throw new Error(error.message)
  }
  return data?.path ?? path
}

export async function getReceiptSignedUrl(
  path: string,
  expiresInSeconds = 3600,
  client?: ReceiptStorageClient,
): Promise<string> {
  const bucket = await getBucket(client)
  const { data, error } = await bucket.createSignedUrl(path, expiresInSeconds)
  if (error || !data?.signedUrl) {
    throw new Error(error?.message ?? 'Could not create signed URL for receipt.')
  }
  return data.signedUrl
}

export async function deleteReceipt(
  path: string,
  client?: ReceiptStorageClient,
): Promise<void> {
  if (!path) return
  const bucket = await getBucket(client)
  const { error } = await bucket.remove([path])
  if (error) throw new Error(error.message)
}
