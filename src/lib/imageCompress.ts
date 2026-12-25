// Long edge in pixels: enough to read a printed receipt when zoomed in
const MAX_EDGE = 1600
const QUALITY = 0.8
// Small files gain nothing from another lossy pass
const SKIP_BELOW_BYTES = 300 * 1024
// Refuse to decode anything that could exhaust a phone's memory
const MAX_INPUT_BYTES = 30 * 1024 * 1024

const COMPRESSIBLE = ['image/jpeg', 'image/png', 'image/webp']

export function fitWithin(width: number, height: number, maxEdge = MAX_EDGE): { width: number; height: number } {
  const scale = Math.min(1, maxEdge / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

function toBlob(canvas: HTMLCanvasElement, type: string): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, QUALITY))
}

// Shrinks a photo before upload. Never fails: anything it can't improve (a PDF,
// a small file, an image the browser can't decode) comes back unchanged.
export async function compressReceiptImage(file: File): Promise<File> {
  if (!COMPRESSIBLE.includes(file.type) || file.size <= SKIP_BELOW_BYTES || file.size > MAX_INPUT_BYTES) return file
  let bitmap: ImageBitmap | null = null
  try {
    // from-image applies the camera's rotation, which the new file won't carry
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const canvas = document.createElement('canvas')
    Object.assign(canvas, fitWithin(bitmap.width, bitmap.height))
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    ctx.fillStyle = '#fff' // transparent areas would turn black as JPEG
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)

    // Safari can't write WebP and quietly returns a PNG instead
    let blob = await toBlob(canvas, 'image/webp')
    if (blob?.type !== 'image/webp') blob = await toBlob(canvas, 'image/jpeg')
    if (!blob || !COMPRESSIBLE.includes(blob.type) || blob.size >= file.size) return file

    const ext = blob.type === 'image/webp' ? 'webp' : 'jpg'
    return new File([blob], `${file.name.replace(/\.[^.]+$/, '')}.${ext}`, { type: blob.type })
  } catch {
    return file
  } finally {
    bitmap?.close()
  }
}

// For the AI: always redrawn, so the location and camera details stored in the
// file are never sent. Unlike the upload above, a photo it can't redraw is refused.
export async function photoForAI(file: File): Promise<string> {
  if (file.size > MAX_INPUT_BYTES) throw new Error('This photo is too large. Choose one under 30 MB.')
  let bitmap: ImageBitmap | null = null
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const canvas = document.createElement('canvas')
    Object.assign(canvas, fitWithin(bitmap.width, bitmap.height))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('No canvas')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.85)
  } catch (err) {
    throw new Error("This photo couldn't be opened. Choose a JPG, PNG or WebP picture.", { cause: err })
  } finally {
    bitmap?.close()
  }
}
