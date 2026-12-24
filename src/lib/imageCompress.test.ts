// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { compressReceiptImage, fitWithin } from '@/lib/imageCompress'

const file = (bytes: number, type = 'image/jpeg', name = 'IMG_1.jpeg') => new File([new Uint8Array(bytes)], name, { type })

function stubCanvas(outputs: Record<string, { type: string; bytes: number }>) {
  const close = vi.fn()
  vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 4000, height: 3000, close }))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ fillRect: vi.fn(), drawImage: vi.fn() } as never)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb, type) => {
    const out = outputs[type!]
    cb(new Blob([new Uint8Array(out.bytes)], { type: out.type }))
  })
  return close
}

describe('compressReceiptImage', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

  it('fits the long edge and never enlarges', () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 1600, height: 1200 })
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 })
  })

  it('returns a smaller WebP with a matching name', async () => {
    const close = stubCanvas({ 'image/webp': { type: 'image/webp', bytes: 1000 } })
    const out = await compressReceiptImage(file(2_000_000))
    expect([out.name, out.type, out.size]).toEqual(['IMG_1.webp', 'image/webp', 1000])
    expect(close).toHaveBeenCalled()
  })

  it('falls back to JPEG where WebP is not supported', async () => {
    stubCanvas({ 'image/webp': { type: 'image/png', bytes: 1000 }, 'image/jpeg': { type: 'image/jpeg', bytes: 1000 } })
    expect((await compressReceiptImage(file(2_000_000))).type).toBe('image/jpeg')
  })

  it('keeps the original when it is small, a PDF, not improved or unreadable', async () => {
    stubCanvas({ 'image/webp': { type: 'image/webp', bytes: 3_000_000 } })
    for (const f of [file(1000), file(2_000_000, 'application/pdf'), file(2_000_000)]) {
      expect(await compressReceiptImage(f)).toBe(f)
    }
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('bad image')))
    const broken = file(2_000_000)
    expect(await compressReceiptImage(broken)).toBe(broken)
  })
})
