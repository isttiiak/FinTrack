import { describe, it, expect, vi } from 'vitest'
import {
  MAX_RECEIPT_BYTES,
  buildReceiptPath,
  deleteReceipt,
  getReceiptSignedUrl,
  isPdfReceiptPath,
  mimeToExtension,
  receiptFileName,
  uploadReceipt,
  validateReceiptFile,
  type ReceiptStorageClient,
} from '@/lib/receipts'

describe('validateReceiptFile', () => {
  it('accepts valid images and PDFs up to 5 MB', () => {
    expect(validateReceiptFile({ size: 1024, type: 'image/jpeg' })).toBeNull()
    expect(validateReceiptFile({ size: 2048, type: 'image/png' })).toBeNull()
    expect(validateReceiptFile({ size: 4096, type: 'image/webp' })).toBeNull()
    expect(validateReceiptFile({ size: MAX_RECEIPT_BYTES, type: 'application/pdf' })).toBeNull()
  })

  it('rejects empty, oversized, and unsupported files', () => {
    expect(validateReceiptFile({ size: 0, type: 'image/png' })).toMatch(/empty/i)
    expect(validateReceiptFile({ size: MAX_RECEIPT_BYTES + 1, type: 'image/png' })).toMatch(/5 MB/i)
    expect(validateReceiptFile({ size: 1024, type: 'image/gif' })).toMatch(/unsupported/i)
    expect(validateReceiptFile({ size: 1024, type: 'text/plain' })).toMatch(/unsupported/i)
  })
})

describe('buildReceiptPath & helpers', () => {
  it('builds <userId>/<entity>/<id>.<ext> paths', () => {
    expect(buildReceiptPath('user-1', 'transactions', 'image/jpeg', 'abc')).toBe('user-1/transactions/abc.jpg')
    expect(buildReceiptPath('user-1', 'ledger', 'image/png', 'def')).toBe('user-1/ledger/def.png')
    expect(buildReceiptPath('user-1', 'investments', 'application/pdf', 'ghi')).toBe('user-1/investments/ghi.pdf')
  })

  it('rejects traversal or empty segments and unsupported mime types', () => {
    expect(() => buildReceiptPath('', 'transactions', 'image/png', 'abc')).toThrow()
    expect(() => buildReceiptPath('../evil', 'transactions', 'image/png', 'abc')).toThrow()
    expect(() => buildReceiptPath('user-1', 'transactions', 'image/png', 'a/b')).toThrow()
    expect(() => mimeToExtension('application/zip')).toThrow()
  })

  it('detects PDF paths and extracts filenames', () => {
    expect(isPdfReceiptPath('u1/transactions/doc.PDF')).toBe(true)
    expect(isPdfReceiptPath('u1/transactions/img.webp')).toBe(false)
    expect(isPdfReceiptPath(null)).toBe(false)
    expect(receiptFileName('u1/ledger/123.pdf')).toBe('123.pdf')
    expect(receiptFileName('')).toBe('')
  })
})

describe('storage operations with mock client', () => {
  function makeMockClient() {
    const upload = vi.fn().mockResolvedValue({ data: { path: 'u1/transactions/mock.png' }, error: null })
    const createSignedUrl = vi.fn().mockResolvedValue({ data: { signedUrl: 'https://signed.example/mock.png' }, error: null })
    const remove = vi.fn().mockResolvedValue({ error: null })
    const client: ReceiptStorageClient = {
      storage: {
        from: () => ({ upload, createSignedUrl, remove }),
      },
    }
    return { client, upload, createSignedUrl, remove }
  }

  it('uploads valid files and returns the stored path', async () => {
    const { client, upload } = makeMockClient()
    const file = { size: 512, type: 'image/png', name: 'receipt.png' } as unknown as File
    const path = await uploadReceipt(file, 'u1', 'transactions', client)
    expect(path).toBe('u1/transactions/mock.png')
    expect(upload).toHaveBeenCalledTimes(1)
  })

  it('surfaces a helpful migration hint when the receipts bucket does not exist', async () => {
    const client: ReceiptStorageClient = {
      storage: {
        from: () => ({
          upload: vi.fn().mockResolvedValue({ data: null, error: { message: 'Bucket not found' } }),
          createSignedUrl: vi.fn(),
          remove: vi.fn(),
        }),
      },
    }
    const file = { size: 512, type: 'image/png', name: 'receipt.png' } as unknown as File
    await expect(uploadReceipt(file, 'u1', 'transactions', client)).rejects.toThrow(/023_receipt_storage\.sql/)
  })

  it('fetches signed URLs and deletes receipts', async () => {
    const { client, createSignedUrl, remove } = makeMockClient()
    const url = await getReceiptSignedUrl('u1/ledger/abc.pdf', 1800, client)
    expect(url).toBe('https://signed.example/mock.png')
    expect(createSignedUrl).toHaveBeenCalledWith('u1/ledger/abc.pdf', 1800)

    await deleteReceipt('u1/ledger/abc.pdf', client)
    expect(remove).toHaveBeenCalledWith(['u1/ledger/abc.pdf'])
  })
})
