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
  uploadReceipt,
  validateReceiptFile,
  type ReceiptEntity,
} from '@/lib/receipts'
import { cn } from '@/lib/utils'
import './ReceiptUploader.css'

interface ReceiptUploaderProps {
  entity: ReceiptEntity
  value: string | null | undefined
  onChange: (nextPath: string | null) => void
  disabled?: boolean
  label?: string
}

export default function ReceiptUploader({
  entity,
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

  async function processFile(file: File) {
    if (disabled || uploading) return
    if (isDemo || !userId) {
      handleDemoAttempt()
      return
    }
    const validationErr = validateReceiptFile(file)
    if (validationErr) {
      setError(validationErr)
      return
    }

    setError(null)
    setUploading(true)
    try {
      const previous = value ?? null
      const uploadedPath = await uploadReceipt(file, userId, entity)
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
          <span>Receipt upload is disabled in Demo Mode — sign in to attach files.</span>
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
