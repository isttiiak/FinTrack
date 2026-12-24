import { useEffect, useRef, useState } from 'react'
import { ExternalLink, FileText, Paperclip, RefreshCw, Trash2, Upload } from 'lucide-react'
import { useAuthStore } from '@/stores/authStore'
import { useDemoStore } from '@/stores/demoStore'
import { useUIStore } from '@/stores/uiStore'
import {
  RECEIPT_ACCEPT_ATTR,
  deleteReceipt,
  getReceiptSignedUrl,
  isPdfReceiptPath,
  receiptFileName,
  uploadHouseholdReceipt,
  uploadReceipt,
  validateReceiptFile,
  type HouseholdReceiptEntity,
  type ReceiptEntity,
} from '@/lib/receipts'
import { compressReceiptImage } from '@/lib/imageCompress'
import { cn } from '@/lib/utils'
import './ReceiptUploader.css'

interface ReceiptUploaderProps {
  entity: ReceiptEntity | HouseholdReceiptEntity
  householdId?: string
  value: string | null | undefined
  onChange: (nextPath: string | null) => void
  disabled?: boolean
  label?: string
}

export default function ReceiptUploader({
  entity,
  householdId,
  value,
  onChange,
  disabled = false,
  label = 'Receipt / attachment',
}: ReceiptUploaderProps) {
  const userId = useAuthStore((s) => s.user?.id)
  const isDemo = useDemoStore((s) => s.isDemo)
  const addToast = useUIStore((s) => s.addToast)

  const inputRef = useRef<HTMLInputElement>(null)
  const initialPathRef = useRef<string | null>(value ?? null)
  const sessionUploadsRef = useRef<Set<string>>(new Set())

  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [signedUrl, setSignedUrl] = useState<string | null>(null)
  const [loadingUrl, setLoadingUrl] = useState(false)
  const [dragOver, setDragOver] = useState(false)

  useEffect(() => {
    let active = true
    if (!value || isDemo) {
      setSignedUrl(null)
      setLoadingUrl(false)
      return () => {
        active = false
      }
    }
    setLoadingUrl(true)
    getReceiptSignedUrl(value)
      .then((url) => {
        if (active) setSignedUrl(url)
      })
      .catch(() => {
        if (active) setSignedUrl(null)
      })
      .finally(() => {
        if (active) setLoadingUrl(false)
      })

    return () => {
      active = false
    }
  }, [value, isDemo])

  function handleDemoAttempt() {
    addToast({
      type: 'info',
      message: 'Receipt uploads require a signed-in account (disabled in Demo Mode).',
    })
  }

  async function processFile(original: File) {
    if (disabled || uploading) return
    if (isDemo || !userId) {
      handleDemoAttempt()
      return
    }
    setError(null)
    setUploading(true)
    try {
      // Before the size check, so a large camera photo is shrunk, not refused
      const file = await compressReceiptImage(original)
      const validationErr = validateReceiptFile(file)
      if (validationErr) {
        setError(validationErr)
        return
      }
      const previous = value ?? null
      const uploadedPath = householdId
        ? await uploadHouseholdReceipt(file, householdId, entity as HouseholdReceiptEntity)
        : await uploadReceipt(file, userId, entity as ReceiptEntity)
      sessionUploadsRef.current.add(uploadedPath)
      onChange(uploadedPath)

      // Clean up any unsaved upload from earlier in this form session; leave
      // initialPathRef untouched until the parent form actually saves.
      if (previous && previous !== initialPathRef.current && sessionUploadsRef.current.has(previous)) {
        sessionUploadsRef.current.delete(previous)
        deleteReceipt(previous).catch(() => {})
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Receipt upload failed.')
    } finally {
      setUploading(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  function handleRemove() {
    if (disabled || uploading || !value) return
    const current = value
    setError(null)
    onChange(null)
    if (current !== initialPathRef.current && sessionUploadsRef.current.has(current)) {
      sessionUploadsRef.current.delete(current)
      deleteReceipt(current).catch(() => {})
    }
  }

  function triggerPicker() {
    if (disabled || uploading) return
    if (isDemo || !userId) {
      handleDemoAttempt()
      return
    }
    inputRef.current?.click()
  }

  const isPdf = isPdfReceiptPath(value)

  return (
    <div className="ru-wrap">
      <label className="ru-label">
        {label} <span className="ru-optional">(optional · JPG, PNG, WebP, PDF · max 5 MB)</span>
      </label>

      <input
        ref={inputRef}
        type="file"
        accept={RECEIPT_ACCEPT_ATTR}
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void processFile(f)
        }}
      />

      {isDemo ? (
        <button
          type="button"
          className="ru-demo-guard"
          onClick={handleDemoAttempt}
          aria-disabled="true"
        >
          <Paperclip size={15} />
          <span>Receipt upload is disabled in Demo Mode. Sign in to attach files.</span>
        </button>
      ) : value ? (
        <div className="ru-preview-card">
          <div className="ru-preview-media">
            {isPdf ? (
              <div className="ru-pdf-box">
                <FileText size={20} />
              </div>
            ) : signedUrl ? (
              <a
                href={signedUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="ru-thumb-link"
                title="Open full receipt"
              >
                <img src={signedUrl} alt="Receipt preview" className="ru-thumb" />
              </a>
            ) : (
              <div className="ru-pdf-box">
                <Paperclip size={18} />
              </div>
            )}

            <div className="ru-preview-meta">
              <div className="ru-filename" title={receiptFileName(value)}>
                {receiptFileName(value)}
              </div>
              {loadingUrl ? (
                <span className="ru-status">Loading preview…</span>
              ) : signedUrl ? (
                <a
                  href={signedUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ru-open-link"
                >
                  <ExternalLink size={12} /> {isPdf ? 'Open PDF' : 'View full size'}
                </a>
              ) : (
                <span className="ru-status">Attached</span>
              )}
            </div>
          </div>

          <div className="ru-preview-actions">
            <button
              type="button"
              className="ru-action-btn"
              onClick={triggerPicker}
              disabled={disabled || uploading}
              title="Replace receipt"
            >
              <RefreshCw size={13} /> {uploading ? 'Uploading…' : 'Replace'}
            </button>
            <button
              type="button"
              className="ru-action-btn ru-action-remove"
              onClick={handleRemove}
              disabled={disabled || uploading}
              title="Remove receipt"
            >
              <Trash2 size={13} /> Remove
            </button>
          </div>
        </div>
      ) : (
        <div
          role="button"
          tabIndex={0}
          className={cn('ru-dropzone', dragOver && 'ru-dropzone-active', (disabled || uploading) && 'ru-dropzone-disabled')}
          onClick={triggerPicker}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              triggerPicker()
            }
          }}
          onDragOver={(e) => {
            e.preventDefault()
            if (!disabled && !uploading) setDragOver(true)
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragOver(false)
            const f = e.dataTransfer.files[0]
            if (f) void processFile(f)
          }}
        >
          <Upload size={16} />
          <span>{uploading ? 'Uploading receipt…' : 'Click or drop receipt image / PDF'}</span>
        </div>
      )}

      {error && <p className="ru-error">{error}</p>}
    </div>
  )
}

export function ReceiptBadge({ path, className }: { path: string; className?: string }) {
  const isDemo = useDemoStore((s) => s.isDemo)
  const addToast = useUIStore((s) => s.addToast)
  const [opening, setOpening] = useState(false)

  async function handleOpen(e: React.MouseEvent) {
    e.stopPropagation()
    if (isDemo) {
      addToast({ type: 'info', message: 'Receipt previews are unavailable in Demo Mode.' })
      return
    }
    if (opening) return
    setOpening(true)
    try {
      const url = await getReceiptSignedUrl(path)
      window.open(url, '_blank', 'noopener,noreferrer')
    } catch (err) {
      addToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Could not open receipt.',
      })
    } finally {
      setOpening(false)
    }
  }

  return (
    <button
      type="button"
      className={cn('ru-badge-btn', className)}
      onClick={handleOpen}
      disabled={opening}
      title={receiptFileName(path)}
    >
      <Paperclip size={11} /> {opening ? 'Opening…' : 'Receipt'}
    </button>
  )
}

export function ReceiptPreviewThumb({
  path,
  compact = false,
  label = 'Receipt',
}: {
  path: string
  compact?: boolean
  label?: string
}) {
  const isDemo = useDemoStore((s) => s.isDemo)
  const addToast = useUIStore((s) => s.addToast)
  const isPdf = isPdfReceiptPath(path)
  const [urlState, setUrlState] = useState<{ path: string; url: string | null } | null>(null)
  const [opening, setOpening] = useState(false)

  useEffect(() => {
    if (isDemo || isPdf) return
    let active = true
    getReceiptSignedUrl(path)
      .then((url) => {
        if (active) setUrlState({ path, url })
      })
      .catch(() => {
        if (active) setUrlState({ path, url: null })
      })
    return () => {
      active = false
    }
  }, [path, isDemo, isPdf])

  const signedUrl = urlState?.path === path ? urlState.url : null

  async function handleOpen(e: React.MouseEvent) {
    e.stopPropagation()
    if (isDemo) {
      addToast({ type: 'info', message: 'Receipt previews are unavailable in Demo Mode.' })
      return
    }
    if (signedUrl) {
      window.open(signedUrl, '_blank', 'noopener,noreferrer')
      return
    }
    if (opening) return
    setOpening(true)
    try {
      const url = await getReceiptSignedUrl(path)
      setUrlState({ path, url })
      window.open(url, '_blank', 'noopener,noreferrer')
    } catch (err) {
      addToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Could not open receipt.',
      })
    } finally {
      setOpening(false)
    }
  }

  return (
    <button
      type="button"
      className={cn('ru-inline-thumb-btn', compact && 'ru-inline-thumb-compact')}
      onClick={handleOpen}
      disabled={opening}
      title={`Open ${label}: ${receiptFileName(path)}`}
    >
      {isPdf ? (
        <span className="ru-inline-pdf">
          <FileText size={compact ? 14 : 16} />
        </span>
      ) : signedUrl ? (
        <img src={signedUrl} alt={label} className={cn('ru-inline-img', compact && 'ru-inline-img-compact')} />
      ) : (
        <span className="ru-inline-pdf">
          <Paperclip size={compact ? 13 : 15} />
        </span>
      )}
      <span className="ru-inline-thumb-meta">
        <span>{label}</span>
        <ExternalLink size={11} />
      </span>
    </button>
  )
}
