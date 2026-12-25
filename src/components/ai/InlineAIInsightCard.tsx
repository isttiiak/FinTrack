import { useEffect, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { AlertCircle, Check, ChevronDown, ChevronUp, Copy, RefreshCw, Sparkles } from 'lucide-react'
import { getGroqModel, isAIReady } from '@/lib/groq'
import { useAISettingsVersion } from '@/lib/aiKeySync'
import { formatAIResult } from './aiFormatting'
import { ModelFooter } from './ModelFooter'
import './AIHub.css'
import './InlineAIInsightCard.css'

interface InlineAIInsightCardProps {
  title: string
  subtitle: string
  resetKey: string
  accent?: string
  buttonLabel?: string
  className?: string
  onRun: (signal: AbortSignal) => Promise<string>
}

export default function InlineAIInsightCard({
  title,
  subtitle,
  resetKey,
  accent = '#4FA981',
  buttonLabel = 'Analyze',
  className,
  onRun,
}: InlineAIInsightCardProps) {
  useAISettingsVersion() // re-render when AI settings arrive from the account
  const ready = isAIReady()
  const [result, setResult] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [usedModel, setUsedModel] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const abortRef = useRef<AbortController | null>(null)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const prevKeyRef = useRef(resetKey)

  useEffect(() => {
    if (prevKeyRef.current === resetKey) return
    prevKeyRef.current = resetKey
    abortRef.current?.abort()
    abortRef.current = null
    setResult(null)
    setError(null)
    setUsedModel(null)
    setLoading(false)
    setCopied(false)
    setCollapsed(false)
  }, [resetKey])

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    }
  }, [])

  if (!ready) return null

  async function run() {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setLoading(true)
    setError(null)
    setCopied(false)
    setCollapsed(false)
    const model = getGroqModel()
    try {
      const text = await onRun(controller.signal)
      if (controller.signal.aborted) return
      setResult(text)
      setUsedModel(model)
    } catch (e: unknown) {
      if (controller.signal.aborted) return
      setError(e instanceof Error ? e.message : 'Analysis failed. Try again.')
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
        setLoading(false)
      }
    }
  }

  async function handleCopy() {
    if (!result) return
    try {
      await navigator.clipboard.writeText(result)
      setCopied(true)
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
      copyTimerRef.current = setTimeout(() => setCopied(false), 1800)
    } catch {
      // Clipboard unavailable
    }
  }

  return (
    <div className={`iaic-card${className ? ` ${className}` : ''}`}>
      <div className="iaic-header">
        <div className="iaic-icon" style={{ background: `${accent}1A`, color: accent }}>
          <Sparkles size={15} />
        </div>
        <div className="iaic-title-wrap">
          <div className="iaic-title">{title}</div>
          <div className="iaic-sub">{subtitle}</div>
        </div>
        <div className="iaic-actions">
          {result && !loading && (
            <>
              <button
                type="button"
                className="aih-action-icon-btn"
                onClick={handleCopy}
                aria-label="Copy insight"
                title={copied ? 'Copied' : 'Copy insight'}
              >
                {copied ? <Check size={13} /> : <Copy size={13} />}
              </button>
              <button
                type="button"
                className="aih-action-icon-btn"
                onClick={() => setCollapsed((v) => !v)}
                aria-expanded={!collapsed}
                aria-label={collapsed ? 'Show insight' : 'Hide insight'}
                title={collapsed ? 'Show' : 'Hide'}
              >
                {collapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
              </button>
            </>
          )}
          <button
            type="button"
            className="aih-run-btn"
            onClick={run}
            disabled={loading}
            style={{ borderColor: `${accent}44`, color: accent }}
          >
            {loading ? (
              <span className="aih-spinner" />
            ) : (
              <>
                <RefreshCw size={12} /> {result ? 'Refresh' : buttonLabel}
              </>
            )}
          </button>
        </div>
      </div>

      <AnimatePresence>
        {error && (
          <motion.div
            className="aih-error"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <AlertCircle size={13} /> {error}
          </motion.div>
        )}
        {result && !loading && !collapsed && (
          <motion.div
            className="aih-result iaic-result"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
          >
            {formatAIResult(result)}
            {usedModel && <ModelFooter model={usedModel} />}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
