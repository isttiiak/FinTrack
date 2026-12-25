import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { AnimatePresence, motion } from 'framer-motion'
import {
  CalendarDays,
  Check,
  Copy,
  Download,
  Edit2,
  Eye,
  EyeOff,
  Maximize2,
  MessageSquarePlus,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  PinOff,
  RotateCcw,
  ReceiptText,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react'
import {
  buildChatHistory,
  buildFollowUpSuggestions,
  createAdvisorMessage,
  filterAdvisorSessions,
  formatSessionMarkdown,
  type AdvisorFocus,
  type AdvisorMessage,
} from '@/lib/advisorSessions'
import {
  buildAdvisorDossier,
  DOSSIER_WITH_RECORDS_CHAR_CAP,
  buildAdvisorStarterPrompts,
  buildAdvisorSystemPrompt,
  getAdvisorTransactions,
  retrieveQuestionEvidence,
  type AdvisorDataInput,
  type AdvisorScope,
} from '@/lib/aiAdvisorContext'
import {
  getMaskContacts,
  grantPhotoConsent,
  hasAIConsent,
  hasPhotoConsent,
  setMaskContacts as persistMaskContacts,
  type ProfileRedactionTokens,
} from '@/lib/aiPrivacy'
import { getIncludeHousehold, setIncludeHousehold } from '@/lib/aiHouseholdShare'
import { pushAIPreferences, useAISettingsVersion } from '@/lib/aiKeySync'
import { lookUpRecords } from '@/lib/aiLookup'
import { normalizeCurrencySymbols } from '@/lib/aiMoney'
import { editReceipt, readReceipt, receiptCategories, receiptText, sampleReceipt, type ReceiptDraft } from '@/lib/aiReceipt'
import { computeFinancialHealth } from '@/lib/financialHealth'
import {
  getGroqModel,
  groqChatStream,
  isAIEnabled,
  isGroqConfigured,
  type GroqMessage,
} from '@/lib/groq'
import { photoForAI } from '@/lib/imageCompress'
import { useBudgets } from '@/hooks/useBudgets'
import { useCategories } from '@/hooks/useCategories'
import { useEvents } from '@/hooks/useEvents'
import { useExpenses } from '@/hooks/useExpenses'
import { useHouseholdHubSummaries } from '@/hooks/useHousehold'
import { useHouseholdShares } from '@/hooks/useHouseholdShares'
import { useInvestments } from '@/hooks/useInvestments'
import { usePersons } from '@/hooks/useLedger'
import { useRecurringRules } from '@/hooks/useRecurring'
import { useIsExpensesOnly } from '@/hooks/useTrackingMode'
import { useAdvisorStore } from '@/stores/advisorStore'
import { useAuthStore } from '@/stores/authStore'
import { useDemoStore } from '@/stores/demoStore'
import { GROQ_VISION_MODEL } from '@/lib/constants'
import { getActiveCurrency, relativeTime, toISODateString } from '@/lib/utils'
import { useKeyboardInset } from '@/hooks/useKeyboardInset'
import ErrorBanner from '@/components/common/ErrorBanner'
import AIConsentCard from './AIConsentCard'
import HouseholdShareToggle from './HouseholdShareToggle'
import { formatAIResult, groqModelLabel } from './aiFormatting'
import { ModelFooter } from './ModelFooter'
import ReceiptCard from './ReceiptCard'
import './AIHub.css'
import './FinancialAdvisorChat.css'

const SCOPE_OPTIONS: Array<{ id: AdvisorScope; label: string }> = [
  { id: 'all_time', label: 'All-Time' },
  { id: 'this_year', label: 'This Year' },
  { id: 'selected_month', label: 'Selected Month' },
]

const FOCUS_OPTIONS: Array<{ id: AdvisorFocus; label: string }> = [
  { id: 'general', label: 'General' },
  { id: 'budget', label: 'Budget & Cut' },
  { id: 'wealth', label: 'Wealth & Invest' },
  { id: 'debt', label: 'Debt & Cashflow' },
]

/** Below this the history list would leave too little room for the chat beside it. */
const HISTORY_OPEN_MIN_WIDTH = 1180

export interface FinancialAdvisorChatProps {
  variant: 'page' | 'tab' | 'drawer'
  selectedMonth?: string
  excludeEvents?: boolean
  onClose?: () => void
  onExpand?: () => void
  onConsentGranted?: () => void
}

function formatMessageTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  } catch {
    return ''
  }
}

export default function FinancialAdvisorChat({
  variant,
  selectedMonth,
  excludeEvents: excludeEventsProp,
  onClose,
  onExpand,
  onConsentGranted,
}: FinancialAdvisorChatProps) {
  const settingsVersion = useAISettingsVersion()
  const [eventsHidden, setEventsHidden] = useState(false)
  const excludeEvents = excludeEventsProp ?? eventsHidden
  const [includeHousehold, setIncludeHouseholdState] = useState(() => getIncludeHousehold())
  const aiEnabled = isAIEnabled()
  const configured = isGroqConfigured()
  const [consented, setConsented] = useState(() => hasAIConsent())
  const [maskContacts, setMaskContactsState] = useState(() => getMaskContacts())
  const [inspectOpen, setInspectOpen] = useState(false)
  // On narrow screens the list covers the chat, so it starts closed there
  const [historyOpen, setHistoryOpen] = useState(
    () => variant !== 'drawer' && window.innerWidth >= HISTORY_OPEN_MIN_WIDTH,
  )
  const railRef = useRef<HTMLElement>(null)
  useKeyboardInset()
  const [historyQuery, setHistoryQuery] = useState('')
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [expandedEvidenceIds, setExpandedEvidenceIds] = useState<Record<string, boolean>>({})

  const {
    sessions,
    activeSessionId,
    ensureInitialized,
    newSession,
    selectSession,
    renameSession,
    togglePinSession,
    deleteSession,
    clearSessionMessages,
    updateSessionMeta,
    appendMessage,
    updateLastAiMessage,
    updateMessage,
    removeMessagesFrom,
  } = useAdvisorStore()

  useEffect(() => {
    ensureInitialized()
  }, [ensureInitialized])

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? sessions[0],
    [sessions, activeSessionId],
  )
  const scope: AdvisorScope = activeSession?.scope ?? 'all_time'
  const focus: AdvisorFocus = activeSession?.focus ?? 'general'
  const msgs = useMemo(() => activeSession?.messages ?? [], [activeSession?.messages])

  const filteredSessions = useMemo(
    () => filterAdvisorSessions(sessions, historyQuery),
    [sessions, historyQuery],
  )

  const defaultMonth = useMemo(() => toISODateString(new Date()).slice(0, 7), [])
  const activeMonth = selectedMonth ?? defaultMonth
  const isExpensesOnly = useIsExpensesOnly()

  // Profile fields are read ONLY for local redaction — NEVER sent to Groq.
  const user = useAuthStore((s) => s.user)
  const profile = useAuthStore((s) => s.profile)
  const redact = useMemo<ProfileRedactionTokens>(
    () => ({
      fullName: profile?.full_name ?? null,
      email: profile?.email ?? user?.email ?? null,
      userId: user?.id ?? null,
    }),
    [profile?.full_name, profile?.email, user?.email, user?.id],
  )

  const dataReady = aiEnabled && configured && consented

  // All-time full data (never bounded to 12 months!)
  const allTxnsQ = useExpenses({ from: null, to: null }, { enabled: dataReady })
  const budgetsQ = useBudgets(activeMonth)
  const personsQ = usePersons()
  const investmentsQ = useInvestments()
  const eventsQ = useEvents()
  const recurringQ = useRecurringRules()
  const householdsQ = useHouseholdHubSummaries()
  const sharesQ = useHouseholdShares({ enabled: dataReady && includeHousehold })
  const currency = getActiveCurrency()

  // Asking before everything has loaded would get answers about missing data
  const dataLoading =
    allTxnsQ.isLoading || budgetsQ.isLoading || personsQ.isLoading || investmentsQ.isLoading ||
    eventsQ.isLoading || recurringQ.isLoading || householdsQ.isLoading || sharesQ.isLoading
  const failedQueries = [
    allTxnsQ, budgetsQ, personsQ, investmentsQ, eventsQ, recurringQ, householdsQ,
    ...(includeHousehold ? [sharesQ] : []),
  ].filter((q) => q.isError)

  const budgets = useMemo(
    () => (budgetsQ.data ?? []).map((b) => ({ ...b, monthly_limit: b.effective_limit })),
    [budgetsQ.data],
  )

  const advisorInput = useMemo<AdvisorDataInput>(
    () => ({
      allTransactions: allTxnsQ.data ?? [],
      budgets,
      persons: personsQ.data ?? [],
      investments: investmentsQ.data ?? [],
      events: eventsQ.data ?? [],
      recurringRules: recurringQ.data ?? [],
      households: householdsQ.data ?? [],
      householdShares: includeHousehold ? sharesQ.data : undefined,
      scope,
      selectedMonth: activeMonth,
      excludeEvents,
      expensesOnly: isExpensesOnly,
      maskContacts,
      redact,
    }),
    [
      allTxnsQ.data,
      budgets,
      personsQ.data,
      investmentsQ.data,
      eventsQ.data,
      recurringQ.data,
      householdsQ.data,
      sharesQ.data,
      includeHousehold,
      scope,
      activeMonth,
      excludeEvents,
      isExpensesOnly,
      maskContacts,
      redact,
    ],
  )

  // Amounts are formatted in the active currency, so a currency change rebuilds both
  const bundle = useMemo(
    () => (dataReady && currency ? buildAdvisorDossier(advisorInput) : null),
    [dataReady, advisorInput, currency],
  )

  const health = useMemo(() => {
    if (!dataReady || !currency) return null
    const txns = getAdvisorTransactions(advisorInput)
    return computeFinancialHealth({
      thisTxns: txns.filter((t) => t.txn_date.startsWith(activeMonth)),
      allTxns: txns,
      budgets: advisorInput.budgets,
      persons: advisorInput.persons,
      investments: advisorInput.investments,
      recurringRules: advisorInput.recurringRules,
      selectedMonth: activeMonth,
      expensesOnly: isExpensesOnly,
    })
  }, [dataReady, advisorInput, activeMonth, isExpensesOnly, currency])

  const starterPrompts = useMemo(
    () => (dataReady ? buildAdvisorStarterPrompts(advisorInput) : []),
    [dataReady, advisorInput],
  )

  const followUps = useMemo(() => {
    if (msgs.length < 2) return []
    const last = msgs[msgs.length - 1]
    if (last.role !== 'ai' || last.isError || last.receipt) return []
    const prevUser = [...msgs].reverse().find((m) => m.role === 'user')
    if (!prevUser) return []
    return buildFollowUpSuggestions(prevUser.text, last.text, { expensesOnly: isExpensesOnly })
  }, [msgs, isExpensesOnly])

  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [streaming, setStreaming] = useState(false)
  const [lookingUp, setLookingUp] = useState(false)
  const [waitSeconds, setWaitSeconds] = useState(0)
  const [receiptStep, setReceiptStep] = useState<'reading' | 'changing' | null>(null)
  const [askPhoto, setAskPhoto] = useState(false)
  const [sample, setSample] = useState<ReceiptDraft | null>(null)
  const isDemo = useDemoStore((s) => s.isDemo)
  const { data: ownCategories } = useCategories('Expense')
  const categories = useMemo(() => receiptCategories(ownCategories ?? []), [ownCategories])
  const photoInputRef = useRef<HTMLInputElement>(null)
  // By message id, only while the page is open: photos are never saved with the chat
  const photosRef = useRef(new Map<string, File>())
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const endRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    setConsented(hasAIConsent())
    setMaskContactsState(getMaskContacts())
  }, [settingsVersion])

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
    }
  }, [])

  useEffect(() => {
    const body = bodyRef.current
    if (!body) return
    if (msgs.length === 0) {
      body.scrollTop = 0 // a new chat starts at its welcome text, not the last prompt
      return
    }
    // Scroll only the internal thread container so ancestor page headers stay pinned
    if (typeof body.scrollTo === 'function') {
      body.scrollTo({ top: body.scrollHeight, behavior: streaming ? 'auto' : 'smooth' })
    } else {
      body.scrollTop = body.scrollHeight
    }
  }, [msgs, streaming])

  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 150)}px`
  }, [input])

  function handleConsentAccepted() {
    setConsented(true)
    setMaskContactsState(getMaskContacts())
    onConsentGranted?.()
  }

  function handleToggleMask(next: boolean) {
    setMaskContactsState(next)
    persistMaskContacts(next)
    void pushAIPreferences()
  }

  function handleStop() {
    abortRef.current?.abort()
    abortRef.current = null
    setLoading(false)
    setStreaming(false)
    setReceiptStep(null)
  }

  /** Close the history list where it lies over the chat; leave it when it sits beside it. */
  function closeHistoryOverlay() {
    if (railRef.current && getComputedStyle(railRef.current).position === 'absolute') setHistoryOpen(false)
  }

  function handleNewChat() {
    closeHistoryOverlay()
    handleStop()
    newSession({ scope, focus })
    setExpandedEvidenceIds({})
    setInput('')
    textareaRef.current?.focus()
  }

  function handleSelectSession(id: string) {
    closeHistoryOverlay()
    if (id === activeSessionId) return
    handleStop()
    selectSession(id)
    setExpandedEvidenceIds({})
  }

  function handleDeleteSession(id: string) {
    if (id === activeSessionId) handleStop()
    deleteSession(id)
  }

  function handleClearThread() {
    if (!activeSession) return
    handleStop()
    clearSessionMessages(activeSession.id)
    setExpandedEvidenceIds({})
  }

  function startRename(id: string, currentTitle: string) {
    setRenamingId(id)
    setRenameDraft(currentTitle)
  }

  function commitRename() {
    if (renamingId && renameDraft.trim()) {
      renameSession(renamingId, renameDraft)
    }
    setRenamingId(null)
    setRenameDraft('')
  }

  async function handleCopyMsg(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedId(id)
      setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500)
    } catch {
      // Clipboard unavailable
    }
  }

  function handleExportMarkdown() {
    if (!activeSession || activeSession.messages.length === 0) return
    const md = formatSessionMarkdown(activeSession)
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `pencekeep-advisor-${toISODateString(new Date())}.md`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    setTimeout(() => URL.revokeObjectURL(url), 0)
  }

  async function runTurn(questionText: string, baseMsgs: AdvisorMessage[], appendUser: boolean) {
    const q = questionText.trim()
    if (!q || loading || dataLoading || !bundle || !activeSession) return
    const sessionId = activeSession.id

    const history: GroqMessage[] = buildChatHistory(baseMsgs)

    const systemPrompt = buildAdvisorSystemPrompt({
      currency,
      expensesOnly: isExpensesOnly,
      scope,
      focus,
    })
    if (appendUser) {
      appendMessage(sessionId, createAdvisorMessage({ role: 'user', text: q, scope, focus }))
    }
    setLoading(true)
    setStreaming(false)
    const model = getGroqModel()
    const controller = new AbortController()
    abortRef.current = controller
    let started = false
    let raw = ''

    setLookingUp(true)
    setWaitSeconds(0)
    const waiting = {
      signal: controller.signal,
      maxWaitMs: 60_000,
      onWait: (ms: number) => {
        if (!controller.signal.aborted) setWaitSeconds(Math.ceil(ms / 1000))
      },
    }
    const recentQuestions = baseMsgs.filter((m) => m.role === 'user').map((m) => m.text)
    const found = await lookUpRecords(q, recentQuestions, advisorInput, waiting)
    const evidence = found ?? retrieveQuestionEvidence(q, advisorInput)
    const dossier = found ? buildAdvisorDossier(advisorInput, DOSSIER_WITH_RECORDS_CHAR_CAP).dossier : bundle.dossier
    // Stopped, or another question took over: leave the newer turn's state alone
    if (controller.signal.aborted) return
    setLookingUp(false)

    const userPayload = [
      `Today is ${toISODateString(new Date())}.\nUser question:\n<user_input>${q}</user_input>`,
      `ALL-TIME FINANCIAL DOSSIER (profile data excluded):\n${dossier}`,
      ...(evidence.text ? [`RETRIEVED RECORDS FOR THIS QUESTION:\n${evidence.text}`] : []),
    ].join('\n\n')
    const currencySource = [userPayload, ...history.filter((m) => m.role === 'user').map((m) => m.content)].join('\n')
    const fixCurrency = (text: string) => normalizeCurrencySymbols(text, currencySource, currency)

    try {
      const finalAnswer = await groqChatStream(
        systemPrompt,
        userPayload,
        (chunk) => {
          if (controller.signal.aborted) return
          raw += chunk
          const text = fixCurrency(raw)
          if (!started) {
            started = true
            setStreaming(true)
            appendMessage(
              sessionId,
              createAdvisorMessage({
                role: 'ai',
                text,
                model,
                matchedCount: evidence.matchedTxnsCount,
                evidencePreview: evidence.text || undefined,
                scope,
                focus,
              }),
            )
          } else {
            updateLastAiMessage(
              sessionId,
              (prev) => ({ ...prev, text }),
              { persist: false },
            )
          }
        },
        // Not "low": in live tests it attached percentages to the wrong total
        { ...waiting, maxTokens: 1400, history, reasoningEffort: 'medium' },
      )
      if (controller.signal.aborted) return
      if (started) {
        updateLastAiMessage(sessionId, (prev) => ({ ...prev, text: fixCurrency(finalAnswer) }), { persist: true })
      } else {
        appendMessage(
          sessionId,
          createAdvisorMessage({
            role: 'ai',
            text: fixCurrency(finalAnswer),
            model,
            matchedCount: evidence.matchedTxnsCount,
            evidencePreview: evidence.text || undefined,
            scope,
            focus,
          }),
        )
      }
    } catch (e: unknown) {
      if (controller.signal.aborted) return
      const errText = `Error: ${e instanceof Error ? e.message : 'Unknown error'}`
      if (started) {
        updateLastAiMessage(
          sessionId,
          (prev) => ({ ...prev, text: errText, isError: true }),
          { persist: false },
        )
      } else {
        appendMessage(sessionId, createAdvisorMessage({ role: 'ai', text: errText, isError: true }))
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
        setLoading(false)
        setStreaming(false)
      }
    }
  }

  function handleSend(overrideText?: string) {
    const q = (overrideText ?? input).trim()
    if (!q || loading || dataLoading) return
    if (!overrideText) setInput('')
    if (openReceipt?.receipt) {
      void runReceiptEdit(q, openReceipt.id, openReceipt.receipt)
      return
    }
    runTurn(q, msgs, true)
  }

  // While a receipt waits to be added, messages are taken as changes to it
  const openReceipt = msgs.at(-1)?.receipt && !msgs.at(-1)?.receipt?.saved ? msgs.at(-1) : undefined

  function showReceipt(sessionId: string, receipt: ReceiptDraft, model?: string): string {
    const msg = createAdvisorMessage({ role: 'ai', text: receiptText(receipt, categories), receipt, model })
    appendMessage(sessionId, msg)
    return msg.id
  }

  function changeReceipt(sessionId: string, messageId: string, receipt: ReceiptDraft) {
    updateMessage(sessionId, messageId, { receipt, text: receiptText(receipt, categories) })
  }

  /** Runs one receipt request with the same Stop button, waiting and errors as a question. */
  async function runReceiptStep(
    step: 'reading' | 'changing',
    sessionId: string,
    work: (opts: { signal: AbortSignal; maxWaitMs: number; onWait: (ms: number) => void }) => Promise<void>,
  ) {
    const controller = new AbortController()
    abortRef.current = controller
    setLoading(true)
    setStreaming(false)
    setWaitSeconds(0)
    setReceiptStep(step)
    try {
      await work({
        signal: controller.signal,
        maxWaitMs: 60_000,
        onWait: (ms) => {
          if (!controller.signal.aborted) setWaitSeconds(Math.ceil(ms / 1000))
        },
      })
    } catch (e: unknown) {
      if (controller.signal.aborted) return
      appendMessage(sessionId, createAdvisorMessage({
        role: 'ai',
        text: e instanceof Error ? e.message : 'Something went wrong. Try again.',
        isError: true,
      }))
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
        setLoading(false)
        setReceiptStep(null)
      }
    }
  }

  async function handlePhoto(file: File) {
    if (!activeSession || loading) return
    const sessionId = activeSession.id
    appendMessage(sessionId, createAdvisorMessage({ role: 'user', text: 'Receipt photo', photo: true }))
    await runReceiptStep('reading', sessionId, async (opts) => {
      const image = await photoForAI(file)
      const draft = await readReceipt(image, categories, allTxnsQ.data, opts)
      if (opts.signal.aborted) return
      photosRef.current.set(showReceipt(sessionId, draft, GROQ_VISION_MODEL), file)
    })
  }

  async function runReceiptEdit(q: string, messageId: string, receipt: ReceiptDraft) {
    if (!activeSession) return
    const sessionId = activeSession.id
    const before = msgs
    appendMessage(sessionId, createAdvisorMessage({ role: 'user', text: q, scope, focus }))
    let otherQuestion = false
    await runReceiptStep('changing', sessionId, async (opts) => {
      const next = await editReceipt(receipt, q, categories, opts)
      if (opts.signal.aborted) return
      if (!next) {
        otherQuestion = true
        return
      }
      // The changed card moves to the bottom, and the old one can't be added as well
      updateMessage(sessionId, messageId, { receipt: undefined, text: 'Receipt, changed below.' })
      const id = showReceipt(sessionId, next, getGroqModel())
      const photo = photosRef.current.get(messageId)
      if (photo) photosRef.current.set(id, photo)
    })
    if (otherQuestion) await runTurn(q, before, false)
  }

  function startPhoto() {
    if (isDemo) {
      const draft = sampleReceipt(categories)
      if (!activeSession || !draft) return
      appendMessage(activeSession.id, createAdvisorMessage({ role: 'user', text: 'Example receipt', photo: true }))
      showReceipt(activeSession.id, draft)
    } else if (hasPhotoConsent()) {
      photoInputRef.current?.click()
    } else {
      setAskPhoto(true)
    }
  }

  function handleRegenerate(aiMsgId: string) {
    if (!activeSession || loading) return
    const aiIdx = msgs.findIndex((m) => m.id === aiMsgId)
    if (aiIdx <= 0) return
    const prevUser = msgs[aiIdx - 1]
    if (!prevUser || prevUser.role !== 'user') return
    const priorHistory = msgs.slice(0, aiIdx - 1)
    removeMessagesFrom(activeSession.id, aiMsgId)
    runTurn(prevUser.text, priorHistory, false)
  }

  // Disabled / unconfigured / consent gate states
  if (!aiEnabled) {
    return (
      <div className={`fac-shell fac-${variant} fac-gate`}>
        {variant === 'drawer' && onClose && (
          <button type="button" className="fac-close-float" onClick={onClose} aria-label="Close AI Advisor">
            <X size={16} />
          </button>
        )}
        <Sparkles size={28} style={{ color: 'var(--accent-primary)' }} />
        <h3 className="fac-gate-title">AI Financial Advisor is turned off</h3>
        <p className="fac-gate-desc">Enable AI Insights in Settings to chat across your full financial history.</p>
        <Link to="/settings" className="aih-setup-link" onClick={onClose}>
          <Settings size={14} /> Go to Settings
        </Link>
      </div>
    )
  }

  if (!configured) {
    return (
      <div className={`fac-shell fac-${variant} fac-gate`}>
        {variant === 'drawer' && onClose && (
          <button type="button" className="fac-close-float" onClick={onClose} aria-label="Close AI Advisor">
            <X size={16} />
          </button>
        )}
        <Sparkles size={28} style={{ color: 'var(--accent-primary)' }} />
        <h3 className="fac-gate-title">Connect your free Groq key</h3>
        <p className="fac-gate-desc">Add your free Groq API key in Settings → AI Insights (runs directly in your browser).</p>
        <Link to="/settings" className="aih-setup-link" onClick={onClose}>
          <Settings size={14} /> Go to Settings
        </Link>
        {isDemo && (sample ? (
          <div className="fac-sample">
            <ReceiptCard draft={sample} onChange={setSample} />
          </div>
        ) : (
          <button type="button" className="btn-ghost" onClick={() => setSample(sampleReceipt(categories))}>
            <ReceiptText size={14} /> See an example receipt
          </button>
        ))}
      </div>
    )
  }

  if (!consented) {
    return (
      <div className={`fac-consent-wrap fac-${variant}`}>
        {variant === 'drawer' && onClose && (
          <div className="fac-drawer-topbar">
            <span className="fac-title"><Sparkles size={15} /> AI Financial Advisor</span>
            <button type="button" className="aih-action-icon-btn" onClick={onClose} aria-label="Close AI Advisor">
              <X size={15} />
            </button>
          </div>
        )}
        <AIConsentCard compact={variant === 'drawer'} onConsentGranted={handleConsentAccepted} />
      </div>
    )
  }

  const stats = bundle?.stats
  const showSidebarRail = variant !== 'drawer' && historyOpen
  const coverageText = dataLoading
    ? 'Loading full financial history…'
    : stats && stats.totalTxns > 0
      ? `${stats.yearsCovered} yr${stats.yearsCovered === 1 ? '' : 's'} · ${stats.totalTxns.toLocaleString()} txns · ${stats.modulesIncluded.join(', ')}`
      : 'No transactions yet. General finance coaching is ready.'

  return (
    <div className={`fac-shell fac-${variant}`} role="region" aria-label="AI Financial Advisor">
      {/* Persistent Chat History Sidebar (page & tab variants) */}
      {showSidebarRail && (
        <>
        <div className="fac-rail-backdrop" aria-hidden="true" onClick={() => setHistoryOpen(false)} />
        <aside
          className="fac-rail"
          aria-label="Chat history"
          ref={railRef}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !renamingId) closeHistoryOverlay()
          }}
        >
          <div className="fac-rail-head">
            <span>Chat history</span>
            <button
              type="button"
              className="aih-action-icon-btn"
              onClick={() => setHistoryOpen(false)}
              aria-label="Close chat history"
            >
              <X size={16} />
            </button>
          </div>
          <div className="fac-rail-top">
            <button type="button" className="fac-new-chat-btn" onClick={handleNewChat}>
              <MessageSquarePlus size={14} /> New chat
            </button>
          </div>

          <div className="fac-rail-search">
            <Search size={13} className="fac-rail-search-icon" />
            <input
              type="text"
              className="fac-rail-search-input"
              placeholder="Search chats…"
              aria-label="Search chat history"
              value={historyQuery}
              onChange={(e) => setHistoryQuery(e.target.value)}
            />
          </div>

          <div className="fac-rail-list">
            {filteredSessions.length === 0 ? (
              <div className="fac-rail-empty">No matching conversations.</div>
            ) : (
              filteredSessions.map((s) => {
                const isActive = s.id === activeSession?.id
                const isRenaming = renamingId === s.id
                return (
                  <div
                    key={s.id}
                    className={`fac-session-item${isActive ? ' fac-session-item-active' : ''}`}
                  >
                    {isRenaming ? (
                      <input
                        className="fac-session-rename"
                        autoFocus
                        value={renameDraft}
                        aria-label="Rename conversation"
                        onChange={(e) => setRenameDraft(e.target.value)}
                        onBlur={commitRename}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitRename()
                          if (e.key === 'Escape') {
                            setRenamingId(null)
                            setRenameDraft('')
                          }
                        }}
                      />
                    ) : (
                      <button
                        type="button"
                        className="fac-session-select"
                        onClick={() => handleSelectSession(s.id)}
                      >
                        <div className="fac-session-title">
                          {s.pinned && <Pin size={10} className="fac-session-pin-icon" />}
                          <span>{s.title}</span>
                        </div>
                        <div className="fac-session-meta">
                          <span>{relativeTime(s.updatedAt)}</span>
                          <span>·</span>
                          <span>{s.messages.length} msg{s.messages.length === 1 ? '' : 's'}</span>
                        </div>
                      </button>
                    )}

                    {!isRenaming && (
                      <div className="fac-session-actions">
                        <button
                          type="button"
                          className="fac-session-act-btn"
                          aria-label={s.pinned ? 'Unpin conversation' : 'Pin conversation'}
                          title={s.pinned ? 'Unpin' : 'Pin'}
                          onClick={() => togglePinSession(s.id)}
                        >
                          {s.pinned ? <PinOff size={11} /> : <Pin size={11} />}
                        </button>
                        <button
                          type="button"
                          className="fac-session-act-btn"
                          aria-label="Rename conversation"
                          title="Rename"
                          onClick={() => startRename(s.id, s.title)}
                        >
                          <Edit2 size={11} />
                        </button>
                        <button
                          type="button"
                          className="fac-session-act-btn fac-session-act-del"
                          aria-label="Delete conversation"
                          title="Delete"
                          onClick={() => handleDeleteSession(s.id)}
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    )}
                  </div>
                )
              })
            )}
          </div>
        </aside>
        </>
      )}

      {/* Main Chat Workspace */}
      <div className="fac-main">
        {/* Header */}
        <div className="fac-header">
          <div className="fac-header-left">
            {variant !== 'drawer' && (
              <button
                type="button"
                className="aih-action-icon-btn fac-history-btn"
                onClick={() => setHistoryOpen((v) => !v)}
                aria-label={historyOpen ? 'Hide chat history' : 'Show chat history'}
                title={historyOpen ? 'Hide chat history' : 'Show chat history'}
              >
                {historyOpen ? <PanelLeftClose size={14} /> : <PanelLeftOpen size={14} />}
                <span className="fac-history-btn-label">Chats</span>
              </button>
            )}
            <div className="fac-avatar">
              <Sparkles size={16} />
            </div>
            <div className="fac-title-group">
              <div className="fac-title-row">
                <span className="fac-title">AI Financial Advisor</span>
                <span className="aih-provider-badge">{groqModelLabel(getGroqModel())}</span>
                <span
                  className="fac-privacy-badge"
                  title="Profile name, email, avatar, IDs, phones & notes are never sent. A receipt photo you choose is sent as it is."
                >
                  <ShieldCheck size={11} /> No Profile Data
                </span>
              </div>
              <div className="fac-coverage">{coverageText}</div>
            </div>
          </div>

          <div className="fac-header-actions">
            {variant === 'drawer' && (
              <button
                type="button"
                className="aih-action-icon-btn"
                onClick={handleNewChat}
                aria-label="New chat"
                title="New chat"
              >
                <MessageSquarePlus size={13} />
              </button>
            )}
            {msgs.some((m) => !m.isError) && (
              <button
                type="button"
                className="aih-action-icon-btn"
                onClick={handleExportMarkdown}
                aria-label="Export chat as Markdown"
                title="Export chat (.md)"
              >
                <Download size={13} />
              </button>
            )}
            {msgs.length > 0 && (
              <button
                type="button"
                className="aih-action-icon-btn fac-clear-btn"
                onClick={handleClearThread}
                aria-label="Clear advisor chat"
                title="Clear conversation"
              >
                <Trash2 size={13} />
              </button>
            )}
            {variant === 'drawer' && onExpand && (
              <button
                type="button"
                className="aih-action-icon-btn fac-expand-btn"
                onClick={onExpand}
                aria-label="Open the full AI Advisor page"
                title="Open the full page, with your saved chats"
              >
                <Maximize2 size={13} />
              </button>
            )}
            {variant === 'drawer' && onClose && (
              <button
                type="button"
                className="aih-action-icon-btn"
                onClick={onClose}
                aria-label="Close AI Advisor"
                title="Close"
              >
                <X size={15} />
              </button>
            )}
          </div>
        </div>

        {/* Scope & Advisory Focus Toolbar */}
        <div className="fac-toolbar">
          <div className="fac-toolbar-group">
            <div className="fac-scopes" role="group" aria-label="Advisor data scope">
              {SCOPE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`fac-scope-pill${scope === opt.id ? ' fac-scope-pill-active' : ''}`}
                  aria-pressed={scope === opt.id}
                  onClick={() => activeSession && updateSessionMeta(activeSession.id, { scope: opt.id })}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {variant !== 'drawer' && (
              <div className="fac-focuses" role="group" aria-label="Advisory focus">
                {FOCUS_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`fac-focus-pill${focus === opt.id ? ' fac-focus-pill-active' : ''}`}
                    aria-pressed={focus === opt.id}
                    onClick={() => activeSession && updateSessionMeta(activeSession.id, { focus: opt.id })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
            <HouseholdShareToggle
              included={includeHousehold}
              onChange={(next) => {
                setIncludeHousehold(next)
                setIncludeHouseholdState(next)
              }}
            />
            {excludeEventsProp === undefined && (
              <button
                type="button"
                className={`aih-source-toggle${eventsHidden ? '' : ' aih-source-toggle-active'}`}
                aria-pressed={!eventsHidden}
                title="Count event expenses as your spending"
                onClick={() => setEventsHidden((v) => !v)}
              >
                <CalendarDays size={12} /> Events
              </button>
            )}
          </div>
          <button
            type="button"
            className={`fac-inspect-btn${inspectOpen ? ' fac-inspect-btn-active' : ''}`}
            aria-expanded={inspectOpen}
            onClick={() => setInspectOpen((v) => !v)}
          >
            {inspectOpen ? <EyeOff size={12} /> : <Eye size={12} />}
            <span>Inspect data</span>
          </button>
        </div>

        {failedQueries.length > 0 && (
          <ErrorBanner onRetry={() => failedQueries.forEach((q) => void q.refetch())} />
        )}

        {/* Collapsible payload inspector */}
        <AnimatePresence>
          {inspectOpen && bundle && (
            <motion.div
              className="fac-inspector"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
            >
              <div className="fac-inspector-head">
                <span>
                  ~{bundle.estimatedTokens.toLocaleString()} tokens · Exact sanitized dossier sent with questions
                </span>
                <label className="fac-mask-toggle">
                  <input
                    type="checkbox"
                    checked={maskContacts}
                    onChange={(e) => handleToggleMask(e.target.checked)}
                  />
                  Mask contact &amp; household names
                </label>
              </div>
              <pre className="fac-inspector-pre" tabIndex={0}>
                {bundle.dossier}
              </pre>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Thread canvas */}
        <div className="fac-body" ref={bodyRef}>
          {msgs.length === 0 ? (
            <div className="fac-empty">
              <div className="fac-welcome-head">
                <h2 className="fac-welcome-title">Your Personal Financial Advisor</h2>
                <p className="fac-empty-text">
                  Ask anything across your <strong>entire financial history</strong>: multi-year trends, budgets, investments, lent &amp; debt, households, specific purchases, or general financial advice.
                </p>
              </div>

              {variant !== 'drawer' && stats && (
                <div className="fac-snapshot-row">
                  <div className="fac-snap-pill">
                    <span className="fac-snap-label">History</span>
                    <span className="fac-snap-val">
                      {stats.totalTxns > 0 ? `${stats.yearsCovered} yr${stats.yearsCovered === 1 ? '' : 's'} · ${stats.totalTxns} txns` : 'Empty'}
                    </span>
                  </div>
                  {health && (
                    <div className="fac-snap-pill">
                      <span className="fac-snap-label">Health Score</span>
                      <span className={`fac-snap-val fac-tone-${health.tone}`}>
                        {health.score}/100 ({health.grade})
                      </span>
                    </div>
                  )}
                  <div className="fac-snap-pill">
                    <span className="fac-snap-label">Scope</span>
                    <span className="fac-snap-val">
                      {SCOPE_OPTIONS.find((s) => s.id === scope)?.label}
                    </span>
                  </div>
                  <div className="fac-snap-pill">
                    <span className="fac-snap-label">Privacy</span>
                    <span className="fac-snap-val fac-tone-teal">No Profile Data</span>
                  </div>
                </div>
              )}

              <div className="fac-starters">
                <button
                  type="button"
                  className="fac-starter-chip"
                  disabled={loading || !ownCategories?.length}
                  onClick={startPhoto}
                >
                  <span className="fac-starter-label">Add a receipt photo (beta)</span>
                  {variant !== 'drawer' && (
                    <span className="fac-starter-preview">Turn it into expenses you check before saving.</span>
                  )}
                </button>
                {starterPrompts.map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    className="fac-starter-chip"
                    disabled={loading || dataLoading}
                    onClick={() => handleSend(s.prompt)}
                  >
                    <span className="fac-starter-label">{s.label}</span>
                    {variant !== 'drawer' && (
                      <span className="fac-starter-preview">{s.prompt}</span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="fac-messages">
              {msgs.map((m, i) => {
                const isLatestAi = m.role === 'ai' && i === msgs.length - 1
                const showEvidence = Boolean(expandedEvidenceIds[m.id])
                return (
                  <div
                    key={m.id}
                    className={`fac-msg-wrap ${m.role === 'user' ? 'fac-msg-wrap-user' : 'fac-msg-wrap-ai'}`}
                  >
                    <div className="fac-msg-byline">
                      <span>{m.role === 'user' ? 'You' : 'AI Advisor'}</span>
                      <span className="fac-msg-time">{formatMessageTime(m.createdAt)}</span>
                    </div>
                    {m.receipt ? (
                      <div className="fac-msg-receipt">
                        <ReceiptCard
                          draft={m.receipt}
                          photo={photosRef.current.get(m.id)}
                          disabled={loading}
                          onChange={(next) => activeSession && changeReceipt(activeSession.id, m.id, next)}
                        />
                      </div>
                    ) : (
                    <div
                      className={`aih-msg ${
                        m.role === 'user'
                          ? 'aih-msg-user'
                          : m.isError
                            ? 'aih-msg-ai aih-msg-error'
                            : 'aih-msg-ai'
                      }`}
                    >
                      {m.role === 'ai' ? (
                        <>
                          {formatAIResult(m.text)}
                          {showEvidence && m.evidencePreview && (
                            <pre className="fac-evidence-pre">{m.evidencePreview}</pre>
                          )}
                          <div className="aih-msg-footer">
                            <div className="fac-msg-meta">
                              {m.model && <ModelFooter model={m.model} />}
                              {!m.isError && m.matchedCount && m.matchedCount > 0 ? (
                                <button
                                  type="button"
                                  className="fac-match-badge"
                                  aria-expanded={showEvidence}
                                  onClick={() =>
                                    setExpandedEvidenceIds((prev) => ({
                                      ...prev,
                                      [m.id]: !prev[m.id],
                                    }))
                                  }
                                >
                                  Matched {m.matchedCount} record{m.matchedCount === 1 ? '' : 's'}
                                </button>
                              ) : null}
                            </div>
                            <div className="fac-msg-actions">
                              {isLatestAi && !loading && !msgs[i - 1]?.photo && (
                                <button
                                  type="button"
                                  className="aih-msg-copy-btn"
                                  onClick={() => handleRegenerate(m.id)}
                                  aria-label={m.isError ? 'Retry response' : 'Regenerate response'}
                                  title={m.isError ? 'Retry' : 'Regenerate'}
                                >
                                  <RotateCcw size={11} />
                                </button>
                              )}
                              {!m.isError && m.text.trim() && (
                                <button
                                  type="button"
                                  className="aih-msg-copy-btn"
                                  onClick={() => handleCopyMsg(m.id, m.text)}
                                  aria-label="Copy response"
                                  title={copiedId === m.id ? 'Copied' : 'Copy'}
                                >
                                  {copiedId === m.id ? <Check size={11} /> : <Copy size={11} />}
                                </button>
                              )}
                            </div>
                          </div>
                        </>
                      ) : (
                        <div className="fac-user-text">{m.text}</div>
                      )}
                    </div>
                    )}
                  </div>
                )
              })}

              {!loading && followUps.length > 0 && (
                <div className="fac-followups" aria-label="Suggested follow-ups">
                  {followUps.map((f) => (
                    <button
                      key={f}
                      type="button"
                      className="fac-followup-chip"
                      onClick={() => handleSend(f)}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              )}

              {loading && !streaming && (
                <div className="aih-msg aih-msg-ai fac-thinking">
                  <span className="aih-spinner" />
                  <span>{waitSeconds > 0
                  ? `Groq's free limit reached. Continuing in about ${waitSeconds} seconds…`
                  : receiptStep ? (receiptStep === 'reading' ? 'Reading your receipt…' : 'Changing the receipt…')
                  : lookingUp ? 'Looking up your records…' : 'Writing your answer…'}</span>
                </div>
              )}
              <div ref={endRef} />
            </div>
          )}
        </div>

        {/* Multiline Composer */}
        <div className="fac-composer">
          {askPhoto && (
            <div className="fac-photo-ask" role="group" aria-label="Before you send a photo">
              <p>
                <strong>The photo goes to Groq as it is.</strong> Names, phone numbers or card digits on it can&apos;t
                be hidden, so cover anything private first. Its location details are removed. Groq says it doesn&apos;t
                keep requests by default, but may log them for up to 30 days to deal with faults or abuse.
              </p>
              <div className="fac-photo-ask-actions">
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => {
                    grantPhotoConsent()
                    setAskPhoto(false)
                    photoInputRef.current?.click()
                  }}
                >
                  Agree and choose a photo
                </button>
                <button type="button" className="btn-ghost" onClick={() => setAskPhoto(false)}>Not now</button>
              </div>
            </div>
          )}
          <input
            ref={photoInputRef}
            type="file"
            accept="image/*"
            hidden
            aria-label="Receipt photo"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void handlePhoto(file)
            }}
          />
          <div className="fac-composer-row">
            <button
              type="button"
              className="fac-photo-btn"
              onClick={startPhoto}
              disabled={loading || !ownCategories?.length}
              aria-label="Read a receipt photo (beta)"
              title="Read a receipt photo (beta)"
            >
              <ReceiptText size={17} />
            </button>
            <textarea
              ref={textareaRef}
              rows={1}
              className="fac-textarea"
              placeholder={openReceipt ? 'Change it, or ask…' : 'Ask your advisor…'}
              aria-label="Ask AI Financial Advisor"
              enterKeyHint="send"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  handleSend()
                }
              }}
              disabled={loading}
            />
            {loading ? (
              <button
                type="button"
                className="aih-chat-send aih-chat-stop"
                onClick={handleStop}
                aria-label="Stop response"
                title="Stop generating"
              >
                <Square size={14} />
              </button>
            ) : (
              <button
                type="button"
                className="aih-chat-send"
                onClick={() => handleSend()}
                disabled={!input.trim() || dataLoading}
                aria-label="Send message"
              >
                <Send size={15} />
              </button>
            )}
          </div>
          <div className="fac-composer-foot">
            <span className="fac-composer-hint">Enter to send · Shift+Enter for new line</span>
            {bundle && <span>~{bundle.estimatedTokens.toLocaleString()} context tokens</span>}
          </div>
        </div>
      </div>
    </div>
  )
}
