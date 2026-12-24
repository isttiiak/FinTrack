import { useState, useRef, useEffect, useMemo } from 'react'
import { Link } from '@tanstack/react-router'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Sparkles,
  AlertCircle,
  RefreshCw,
  Settings,
  Copy,
  Check,
  ChevronUp,
} from 'lucide-react'
import {
  isGroqConfigured,
  getGroqModel,
} from '@/lib/groq'
import { getMaskContacts, hasAIConsent } from '@/lib/aiPrivacy'
import { getIncludeHousehold, mergeHouseholdShares, setIncludeHousehold } from '@/lib/aiHouseholdShare'
import { useAISettingsVersion } from '@/lib/aiKeySync'
import { askFinanceAI } from '@/lib/aiMoney'
import { useHouseholdShares } from '@/hooks/useHouseholdShares'
import {
  buildMonthlyContext,
  buildDebtContext,
  buildInvestmentsContext,
  buildInvestmentDeepContext,
  buildEventsContext,
  buildEventDeepContext,
  buildRecurringContext,
  buildRecurringAuditContext,
  buildAnomalySummary,
  buildBudgetRecommendationsSummary,
  buildGoalBaseline,
  catBreakdown,
  monthlyAgg,
} from '@/lib/aiContext'
import { computeFinancialHealth } from '@/lib/financialHealth'
import { useExpenses } from '@/hooks/useExpenses'
import { useBudgets } from '@/hooks/useBudgets'
import { usePersons } from '@/hooks/useLedger'
import { useInvestments } from '@/hooks/useInvestments'
import { useEvents } from '@/hooks/useEvents'
import { useRecurringRules } from '@/hooks/useRecurring'
import {
  formatCurrency,
  getActiveCurrency,
  getActiveCurrencySymbol,
  toISODateString,
} from '@/lib/utils'
import { detectTimezone } from '@/lib/region'
import { fadeUp } from '@/lib/animations'
import type { Transaction } from '@/types/expense.types'
import ErrorBanner from '@/components/common/ErrorBanner'
import { useIsExpensesOnly } from '@/hooks/useTrackingMode'
import AIConsentCard from './AIConsentCard'
import HouseholdShareToggle from './HouseholdShareToggle'
import { formatAIResult, groqModelLabel } from './aiFormatting'
import { ModelFooter } from './ModelFooter'
import './AIHub.css'

const VALID_MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/
function parseMonthSafe(ym: string): [number, number] {
  if (VALID_MONTH_RE.test(ym)) {
    const [y, m] = ym.split('-').map(Number)
    return [y, m]
  }
  const n = new Date()
  return [n.getFullYear(), n.getMonth() + 1]
}

// ── Individual feature row — collapsed by default, expands once run ──────────
interface FeatureCardProps {
  icon: string
  title: string
  desc: string
  resetKey: string
  disabled?: boolean
  onRun: (signal: AbortSignal) => Promise<string>
  children?: React.ReactNode
  accent?: string
}

function FeatureCard({
  icon,
  title,
  desc,
  resetKey,
  disabled = false,
  onRun,
  children,
  accent = '#8A968C',
}: FeatureCardProps) {
  const [result, setResult] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [usedModel, setUsedModel] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const abortRef = useRef<AbortController | null>(null)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const prevKeyRef = useRef(resetKey)

  useEffect(() => {
    if (prevKeyRef.current === resetKey) return
    prevKeyRef.current = resetKey
    abortRef.current?.abort()
    abortRef.current = null
    setLoading(false)
    setResult(null)
    setError(null)
    setUsedModel(null)
    setCopied(false)
  }, [resetKey])

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    }
  }, [])

  async function run() {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setLoading(true)
    setError(null)
    setResult(null)
    setCopied(false)
    const model = getGroqModel()
    try {
      const text = await onRun(controller.signal)
      if (controller.signal.aborted) return
      setResult(text)
      setUsedModel(model)
    } catch (e: unknown) {
      if (controller.signal.aborted) return
      setError(e instanceof Error ? e.message : 'Unknown error')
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

  function handleCollapse() {
    abortRef.current?.abort()
    abortRef.current = null
    setLoading(false)
    setResult(null)
    setError(null)
    setUsedModel(null)
  }

  const expanded = !!children || !!error || !!result || loading

  return (
    <div className={`aih-row ${expanded ? 'aih-row-expanded' : ''}`}>
      <div className="aih-row-header">
        <div className="aih-row-icon" style={{ background: `${accent}18`, color: accent }}>
          {icon}
        </div>
        <div className="aih-row-meta">
          <div className="aih-row-title">{title}</div>
          <div className="aih-row-desc">{desc}</div>
        </div>
        <div className="aih-row-actions">
          {result && !loading && (
            <>
              <button
                type="button"
                className="aih-action-icon-btn"
                onClick={handleCopy}
                aria-label={`Copy ${title}`}
                title={copied ? 'Copied' : 'Copy result'}
              >
                {copied ? <Check size={13} /> : <Copy size={13} />}
              </button>
              <button
                type="button"
                className="aih-action-icon-btn"
                onClick={handleCollapse}
                aria-label={`Collapse ${title}`}
                title="Collapse"
              >
                <ChevronUp size={14} />
              </button>
            </>
          )}
          <button
            type="button"
            className="aih-run-btn"
            onClick={run}
            disabled={loading || disabled}
            style={{ borderColor: `${accent}44`, color: accent }}
          >
            {loading ? (
              <span className="aih-spinner" />
            ) : (
              <>
                <RefreshCw size={12} /> Run
              </>
            )}
          </button>
        </div>
      </div>

      {children}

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
        {result && !loading && (
          <motion.div
            className="aih-result"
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

// ── Health score ring SVG ────────────────────────────────────────────────────
function HealthScoreRing({ score, tone }: { score: number; tone: 'teal' | 'gold' | 'coral' }) {
  const radius = 32
  const circumference = 2 * Math.PI * radius
  const dashOffset = circumference * (1 - Math.max(0, Math.min(100, score)) / 100)
  const strokeColor =
    tone === 'teal' ? '#4FA981' : tone === 'gold' ? '#C2A24E' : '#C25B55'

  return (
    <div className="aih-score-ring-wrap" role="img" aria-label={`Financial health score ${score} out of 100`}>
      <svg viewBox="0 0 80 80" className="aih-score-ring">
        <circle cx="40" cy="40" r={radius} className="aih-score-ring-bg" />
        <circle
          cx="40"
          cy="40"
          r={radius}
          className="aih-score-ring-fg"
          style={{
            stroke: strokeColor,
            strokeDasharray: circumference,
            strokeDashoffset: dashOffset,
          }}
        />
      </svg>
      <div className="aih-score-ring-label">
        <span className="aih-score-num">{score}</span>
        <span className="aih-score-den">/100</span>
      </div>
    </div>
  )
}

// ── Main hub ──────────────────────────────────────────────────────────────────
export default function AIHub({
  selectedMonth,
  excludeEvents = false,
  onOpenAdvisorTab,
}: {
  selectedMonth: string
  excludeEvents?: boolean
  onOpenAdvisorTab?: () => void
}) {
  const settingsVersion = useAISettingsVersion()
  const configured = isGroqConfigured()
  const [includeHousehold, setIncludeHouseholdState] = useState(() => getIncludeHousehold())
  const [consented, setConsented] = useState(() => hasAIConsent())
  const isExpensesOnly = useIsExpensesOnly()

  useEffect(() => {
    setConsented(hasAIConsent())
  }, [settingsVersion])

  const { selectedMonthEnd, twelveAgo, sevenDaysAgo, todayIso } = useMemo(() => {
    const [selYear, selMon] = parseMonthSafe(selectedMonth)
    const now = new Date()
    const seven = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6)
    return {
      selectedMonthEnd: toISODateString(new Date(selYear, selMon, 0)),
      twelveAgo: toISODateString(new Date(selYear, selMon - 1 - 11, 1)),
      sevenDaysAgo: toISODateString(seven),
      todayIso: toISODateString(now),
    }
  }, [selectedMonth])

  const allTxnsQ = useExpenses({ from: twelveAgo, to: selectedMonthEnd }, { enabled: configured && consented })
  const thisTxnsQ = useExpenses({ from: `${selectedMonth}-01`, to: selectedMonthEnd }, { enabled: configured && consented })
  const last7DaysQ = useExpenses({ from: sevenDaysAgo, to: todayIso }, { enabled: configured && consented })
  const { data: rawAllTxns = [] } = allTxnsQ
  const { data: rawThisTxns = [] } = thisTxnsQ
  const { data: rawLast7DaysTxns = [] } = last7DaysQ

  const sharesQ = useHouseholdShares({ enabled: configured && consented && includeHousehold })
  const shares = includeHousehold ? sharesQ.data : undefined
  const currency = getActiveCurrency()
  const maskContacts = getMaskContacts()

  const { allTxns, thisTxns, last7DaysTxns } = useMemo(() => {
    const prepare = (txns: Transaction[], from: string, to: string) => {
      const merged = mergeHouseholdShares(txns, shares, { currency, from, to, maskContacts })
      return excludeEvents ? merged.filter((t) => !t.event_id) : merged
    }
    return {
      allTxns: prepare(rawAllTxns, twelveAgo, selectedMonthEnd),
      thisTxns: prepare(rawThisTxns, `${selectedMonth}-01`, selectedMonthEnd),
      last7DaysTxns: prepare(rawLast7DaysTxns, sevenDaysAgo, todayIso),
    }
  }, [
    rawAllTxns, rawThisTxns, rawLast7DaysTxns, shares, excludeEvents, currency, maskContacts,
    selectedMonth, selectedMonthEnd, twelveAgo, sevenDaysAgo, todayIso,
  ])

  const budgetsQ = useBudgets(selectedMonth)
  const { data: budgetRows = [] } = budgetsQ
  const budgets = useMemo(
    () => budgetRows.map((b) => ({ ...b, monthly_limit: b.effective_limit })),
    [budgetRows],
  )
  const personsQ = usePersons()
  const investmentsQ = useInvestments()
  const eventsQ = useEvents()
  const recurringRulesQ = useRecurringRules()
  const { data: persons = [] } = personsQ
  const { data: investments = [] } = investmentsQ
  const { data: events = [] } = eventsQ
  const { data: recurringRules = [] } = recurringRulesQ
  const { data: allEventTxns = [] } = useExpenses(
    { from: null, to: null, event_filter: 'Events' },
    { enabled: configured && consented && !excludeEvents },
  )

  const isDataLoading = allTxnsQ.isLoading || thisTxnsQ.isLoading || last7DaysQ.isLoading || sharesQ.isLoading
  const isHealthLoading =
    isDataLoading ||
    budgetsQ.isLoading ||
    personsQ.isLoading ||
    investmentsQ.isLoading ||
    recurringRulesQ.isLoading
  const hasError = allTxnsQ.isError || thisTxnsQ.isError || last7DaysQ.isError || (includeHousehold && sharesQ.isError)
  const retryAll = () => {
    allTxnsQ.refetch()
    thisTxnsQ.refetch()
    last7DaysQ.refetch()
    if (includeHousehold) sharesQ.refetch()
  }

  const resetKey = `${selectedMonth}:${excludeEvents}:${includeHousehold}`

  const ctx = useMemo(
    () =>
      buildMonthlyContext(thisTxns, allTxns, budgets, selectedMonth, {
        expensesOnly: isExpensesOnly,
      }),
    [thisTxns, allTxns, budgets, selectedMonth, isExpensesOnly],
  )

  const extraContext = useMemo(() => {
    const sections: string[] = []
    const investmentsCtx = buildInvestmentsContext(investments)
    if (investmentsCtx) sections.push(`Investments portfolio:\n${investmentsCtx}`)
    const eventsCtx = excludeEvents ? '' : buildEventsContext(events, allEventTxns)
    if (eventsCtx) sections.push(`Active events:\n${eventsCtx}`)
    const recurringCtx = buildRecurringContext(recurringRules, {
      expensesOnly: isExpensesOnly,
    })
    if (recurringCtx) sections.push(`Recurring commitments:\n${recurringCtx}`)
    return sections.join('\n\n')
  }, [investments, events, allEventTxns, recurringRules, excludeEvents, isExpensesOnly])

  const fullCtx = extraContext ? `${ctx}\n\n${extraContext}` : ctx

  const health = useMemo(
    () =>
      computeFinancialHealth({
        thisTxns,
        allTxns,
        budgets,
        persons,
        investments,
        recurringRules,
        selectedMonth,
        expensesOnly: isExpensesOnly,
      }),
    [thisTxns, allTxns, budgets, persons, investments, recurringRules, selectedMonth, isExpensesOnly],
  )

  // Executive brief state
  const [briefResult, setBriefResult] = useState<string | null>(null)
  const [briefLoading, setBriefLoading] = useState(false)
  const [briefError, setBriefError] = useState<string | null>(null)
  const [briefModel, setBriefModel] = useState<string | null>(null)
  const [briefCopied, setBriefCopied] = useState(false)
  const briefAbortRef = useRef<AbortController | null>(null)
  const briefCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Goal planner state
  const [goalAmount, setGoalAmount] = useState('')
  const [goalMonths, setGoalMonths] = useState('6')
  const [goalResult, setGoalResult] = useState<string | null>(null)
  const [goalLoading, setGoalLoading] = useState(false)
  const [goalError, setGoalError] = useState<string | null>(null)
  const [goalModel, setGoalModel] = useState<string | null>(null)
  const goalAbortRef = useRef<AbortController | null>(null)
  const prevResetKeyRef = useRef(resetKey)

  useEffect(() => {
    if (prevResetKeyRef.current === resetKey) return
    prevResetKeyRef.current = resetKey

    briefAbortRef.current?.abort()
    briefAbortRef.current = null
    setBriefLoading(false)
    setBriefResult(null)
    setBriefError(null)
    setBriefModel(null)
    setBriefCopied(false)

    goalAbortRef.current?.abort()
    goalAbortRef.current = null
    setGoalLoading(false)
    setGoalResult(null)
    setGoalError(null)
    setGoalModel(null)
  }, [resetKey])

  useEffect(() => {
    return () => {
      briefAbortRef.current?.abort()
      goalAbortRef.current?.abort()
      if (briefCopyTimerRef.current) clearTimeout(briefCopyTimerRef.current)
    }
  }, [])

  if (!configured) {
    return (
      <motion.div className="aih-setup" variants={fadeUp} initial="initial" animate="animate">
        <div className="aih-setup-icon">✨</div>
        <h3 className="aih-setup-title">Set up AI Insights</h3>
        <p className="aih-setup-desc">
          Get smart spending analysis powered by Groq (free, no credit card needed).
          <br />Add your free API key in <strong>Settings → AI Insights</strong>.
        </p>
        <Link to="/settings" className="aih-setup-link">
          <Settings size={14} /> Go to Settings
        </Link>
      </motion.div>
    )
  }

  if (!consented) {
    return (
      <motion.div variants={fadeUp} initial="initial" animate="animate">
        <AIConsentCard onConsentGranted={() => setConsented(true)} />
      </motion.div>
    )
  }

  // ── Executive Brief ─────────────────────────────────────────────────────────
  async function handleRunBrief() {
    briefAbortRef.current?.abort()
    const controller = new AbortController()
    briefAbortRef.current = controller
    setBriefLoading(true)
    setBriefError(null)
    setBriefCopied(false)
    const model = getGroqModel()
    try {
      const text = await askFinanceAI(
        'You are an executive personal finance advisor. Write a crisp monthly financial health briefing: 1) headline assessment referencing the score, 2) top 2 wins, 3) top 2 risks or action items for this month. Keep under 160 words. Use bullet points, never a markdown table.',
        `${health.summaryForAI}\n\n${fullCtx}`,
        { maxTokens: 1100, signal: controller.signal },
      )
      if (controller.signal.aborted) return
      setBriefResult(text)
      setBriefModel(model)
    } catch (e: unknown) {
      if (controller.signal.aborted) return
      setBriefError(e instanceof Error ? e.message : 'Unknown error')
    } finally {
      if (briefAbortRef.current === controller) {
        briefAbortRef.current = null
        setBriefLoading(false)
      }
    }
  }

  async function handleCopyBrief() {
    if (!briefResult) return
    try {
      await navigator.clipboard.writeText(briefResult)
      setBriefCopied(true)
      if (briefCopyTimerRef.current) clearTimeout(briefCopyTimerRef.current)
      briefCopyTimerRef.current = setTimeout(() => setBriefCopied(false), 1800)
    } catch {
      // Clipboard unavailable
    }
  }

  // ── Feature prompt builders ─────────────────────────────────────────────────

  async function runAnomalyDetection(signal: AbortSignal) {
    const summary = buildAnomalySummary(thisTxns, allTxns, selectedMonth)
    if (!summary.hasExpenses) {
      return `No expenses logged for ${selectedMonth} yet. Add transactions to run anomaly detection.`
    }
    if (!summary.hasBaseline) {
      return `Need at least 1 prior month of spending history before ${selectedMonth} to compare against a baseline.`
    }
    return askFinanceAI(
      'You are a financial anomaly detector. Identify unusual spending: spikes over 40% above a category\'s average, AND brand-new categories (marked NEW) with a meaningfully large amount. Be concise and specific. Use bullet points, never a markdown table. Flag top 3 anomalies only. If nothing looks unusual, say so plainly instead of forcing three.',
      `Category spending vs ${summary.baselineMonths.length}-month average (${summary.baselineMonths.join(', ')}):\n${summary.lines}\n\nFull context:\n${ctx}`,
      { maxTokens: 900, signal },
    )
  }

  async function runWeeklyDigest(signal: AbortSignal) {
    const weekTxns = last7DaysTxns
    const weekExpenseTxns = weekTxns.filter((t) => t.type === 'Expense')
    const weekMap = catBreakdown(weekTxns)
    const weekTotal = Object.values(weekMap).reduce((s, v) => s + v, 0)
    const weekIncome = isExpensesOnly
      ? 0
      : weekTxns.filter((t) => t.type === 'Income').reduce((s, t) => s + t.amount, 0)
    if (weekExpenseTxns.length === 0 && weekIncome === 0) {
      return `No transactions logged in the last 7 days (${sevenDaysAgo} to ${todayIso}).`
    }
    const top = Object.entries(weekMap)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 5)
      .map(([k, v]) => `  ${k}: ${formatCurrency(v)}`)
      .join('\n')
    const incomeLine = isExpensesOnly
      ? ''
      : `\nIncome received this week: ${formatCurrency(weekIncome)}`
    return askFinanceAI(
      'Generate a brief, friendly weekly spending digest. Include 2-3 highlights, 1 concern, and 1 motivational tip. Use emojis. Keep under 180 words. Use bullet points, never a markdown table.',
      `Week summary (${sevenDaysAgo} to ${todayIso}):\nTotal spent: ${formatCurrency(weekTotal)}\nExpense transaction count: ${weekExpenseTxns.length}${incomeLine}\nTop categories:\n${top || '  None'}\n\nMonth context:\n${fullCtx}`,
      { maxTokens: 900, signal },
    )
  }

  async function runBudgetAnalysis(signal: AbortSignal) {
    if (budgets.length === 0) {
      return 'No budget limits set. Add budgets in Settings → Budget Limits to use this feature.'
    }
    const catMap = catBreakdown(thisTxns)
    const lines = budgets
      .filter((b) => b.category)
      .map((b) => {
        const spent = catMap[b.category!.name] ?? 0
        const pct = b.monthly_limit > 0 ? Math.round((spent / b.monthly_limit) * 100) : 0
        const status = pct > 100 ? '🔴 OVER' : pct > 80 ? '🟡 NEAR' : '🟢 OK'
        const rolled =
          b.carryover > 0
            ? ` (incl. ${formatCurrency(b.carryover)} rolled over from last month)`
            : ''
        return `  ${b.category!.name}: budget ${formatCurrency(b.monthly_limit)}${rolled}, spent ${formatCurrency(spent)} (${pct}%) ${status}`
      })
      .join('\n')
    return askFinanceAI(
      'Analyze budget vs actual spending. Explain WHY over-budget categories are high, suggest specific actions to bring them in line. Be concise and use bullet points, never a markdown table.',
      `Budget performance for ${selectedMonth}:\n${lines}\n\nContext:\n${ctx}`,
      { maxTokens: 900, signal },
    )
  }

  async function runSpendingPatterns(signal: AbortSignal) {
    const catMap = catBreakdown(allTxns)
    const monthly = monthlyAgg(allTxns)
    const months = Object.keys(monthly).sort()
    if (months.length === 0 || Object.keys(catMap).length === 0) {
      return 'Not enough expense history yet to identify spending patterns.'
    }
    const trendLines = months
      .slice(-6)
      .map((m) => `  ${m}: ${formatCurrency(monthly[m].expense)}`)
      .join('\n')
    // Shares are worked out here, and each list names its own period, because the
    // model otherwise divides these totals by the shorter trend above them
    const totalAll = Object.values(catMap).reduce((s, v) => s + v, 0)
    const topAll = Object.entries(catMap)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 8)
      .map(([k, v]) => `  ${k}: ${formatCurrency(v)} (${Math.round((v / totalAll) * 100)}%, avg ${formatCurrency(Math.round(v / months.length))}/month)`)
      .join('\n')
    const period = `${months[0]} to ${months[months.length - 1]}, ${months.length} month${months.length === 1 ? '' : 's'} with records`
    return askFinanceAI(
      'Identify recurring spending patterns and habits. Look for expensive habits, daily/weekly patterns, and optimization opportunities. Suggest 3-5 concrete ways to save money. Use bullet points, never a markdown table.',
      `Recent monthly totals:\n${trendLines}\n\nCategory totals for ${period} (total ${formatCurrency(totalAll)}):\n${topAll}\n\nCurrent month:\n${fullCtx}`,
      { maxTokens: 1000, signal },
    )
  }

  async function runBudgetRecommendations(signal: AbortSignal) {
    const rec = buildBudgetRecommendationsSummary(allTxns, selectedMonth)
    if (!rec.hasData) {
      return 'No expense history found yet. Log some expenses first to generate budget recommendations.'
    }
    return askFinanceAI(
      'Based on the user\'s actual spending patterns, suggest realistic monthly budget targets for each category. Aim for 10-20% reductions where possible. Show the recommended budget amount and expected savings. Use bullet points, never a markdown table.',
      `Monthly average spending (${rec.monthsUsed.length}-month avg: ${rec.monthsUsed.join(', ')}):\n${rec.lines}\n\nContext:\n${ctx}`,
      { maxTokens: 1000, signal },
    )
  }

  async function runRecurringAudit(signal: AbortSignal) {
    const auditCtx = buildRecurringAuditContext(recurringRules, allTxns, todayIso, {
      expensesOnly: isExpensesOnly,
    })
    if (!auditCtx) {
      return 'No active recurring rules or repeated expense patterns found yet.'
    }
    return askFinanceAI(
      'Audit the user\'s fixed recurring costs and unscheduled repeated expenses. Highlight the biggest fixed burn drivers, flag any repeated patterns worth scheduling or reviewing for cancellation/downgrade, and estimate potential annual savings. Use concise bullet points, never a markdown table.',
      `${auditCtx}\n\nCurrent month context:\n${ctx}`,
      { maxTokens: 1000, signal },
    )
  }

  async function runInvestmentReview(signal: AbortSignal) {
    const invCtx = buildInvestmentDeepContext(investments, todayIso)
    if (!invCtx) {
      return 'No investments recorded yet. Add holdings on the Investments page to unlock portfolio reviews.'
    }
    return askFinanceAI(
      'You are an objective portfolio analyst (not giving licensed financial advice). Review concentration risk by category, holdings valued at cost vs market value, realized returns & XIRR/ROI where available, and upcoming maturities. Give 3-4 concrete, plain-language observations. Use bullet points, never a markdown table.',
      `${invCtx}\n\nAdd a short closing note that this is informational, not licensed financial advice.`,
      { maxTokens: 1100, signal },
    )
  }

  async function runEventReview(signal: AbortSignal) {
    if (excludeEvents) {
      return 'Events are currently excluded by the "Exclude event expenses" toggle in the header. Turn it off to review event budgets and spend.'
    }
    const evCtx = buildEventDeepContext(events, allEventTxns, todayIso)
    if (!evCtx) {
      return 'No active or recent events found. Create an event on the Events page to analyze its budget and burn rate.'
    }
    return askFinanceAI(
      'Review the user\'s active and recent events. Compare gross spend vs budget, note any contributions/reimbursements reducing net cost, flag high daily burn rates or over-budget risks, and suggest 2-3 practical adjustments. Use bullet points, never a markdown table.',
      `${evCtx}\n\nCurrent month context:\n${ctx}`,
      { maxTokens: 1000, signal },
    )
  }

  async function runGoalPlan(signal: AbortSignal) {
    const amount = Number(goalAmount)
    const months = Number(goalMonths)
    if (!Number.isFinite(amount) || amount <= 0) {
      setGoalError('Enter a savings goal amount greater than 0.')
      return ''
    }
    if (!Number.isFinite(months) || months < 1 || months > 60) {
      setGoalError('Enter a timeframe between 1 and 60 months.')
      return ''
    }
    const baseline = buildGoalBaseline(allTxns, selectedMonth)
    if (!baseline) {
      setGoalError('Log some income and expenses first so the planner has a baseline.')
      return ''
    }

    const neededPerMonth = Math.ceil(amount / months)
    const catMap = catBreakdown(thisTxns)
    const spendingList = Object.entries(catMap)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 8)
      .map(([k, v]) => `  ${k}: ${formatCurrency(v)}`)
      .join('\n')
    const alreadyCovered = baseline.avgIncome - baseline.avgExpense >= neededPerMonth

    return askFinanceAI(
      `Create a specific, achievable monthly savings plan to meet the user's financial goal.
The category breakdown below is a different, partial-month figure than the monthly averages above it. That's expected, so they won't sum to match. Use the averages for the savings math and the categories only for realistic examples of what to trim.
${
  alreadyCovered
    ? "The user's average monthly savings already covers the amount needed for this goal. Say that plainly up front, and frame the rest as optional guidance (e.g. how to reach it faster, or a buffer), not mandatory cuts."
    : 'Show exactly which categories to cut and by how much to close the gap.'
}
Be realistic and encouraging. Use bullet points and show before/after amounts, never a markdown table.`,
      `Goal: Save ${formatCurrency(amount)} in ${months} months (${formatCurrency(neededPerMonth)}/month needed)\nTypical monthly income (${baseline.monthLabel}): ${formatCurrency(baseline.avgIncome)}\nTypical monthly spending (${baseline.monthLabel}): ${formatCurrency(baseline.avgExpense)}\nTypical monthly savings: ${formatCurrency(baseline.avgIncome - baseline.avgExpense)}\n\nMost recent category breakdown (${selectedMonth}, partial month, for examples only):\n${spendingList || '  No expenses yet'}${extraContext ? `\n\nAdditional context (for feasibility awareness; do not double-count against the monthly averages above):\n${extraContext}` : ''}`,
      { maxTokens: 1400, signal },
    )
  }

  async function runBenchmarking(signal: AbortSignal) {
    const catMap = catBreakdown(thisTxns)
    const total = Object.values(catMap).reduce((s, v) => s + v, 0)
    if (total === 0) {
      return `No expenses logged for ${selectedMonth} yet to compare.`
    }
    const spendingList = Object.entries(catMap)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 8)
      .map(([k, v]) => `  ${k}: ${formatCurrency(v)}`)
      .join('\n')
    return askFinanceAI(
      `Give the user a rough, general impression of how their spending compares to a typical household where they live (their currency is ${getActiveCurrency()} and timezone ${detectTimezone()}; infer the country from these, and if unclear, say so and compare generally), using your general knowledge. You do NOT have a real benchmark dataset, so do not invent precise percentages or cite specific statistics as if they were verified. Say plainly this is a general estimate, not verified data. Be encouraging for areas that look reasonable and specific about areas that look high. Use a simple bullet format, never a markdown table. Write in plain language and avoid em-dashes.`,
      `User monthly spending:\n${spendingList}\n\nTotal: ${formatCurrency(total)}\n\nContext:\n${ctx}`,
      { maxTokens: 1100, signal },
    )
  }

  async function runDebtStrategy(signal: AbortSignal) {
    const debtCtx = buildDebtContext(persons, getMaskContacts())
    if (debtCtx.includes('No outstanding')) {
      return 'No outstanding debts or lent amounts found in your Lent & Debt records.'
    }
    return askFinanceAI(
      'Analyze the debts/loans and recommend optimal payoff strategies. Compare Snowball vs Avalanche approaches. Estimate time to payoff. Be specific with monthly payment recommendations. Use bullet points, never a markdown table, since this app cannot render tables. Write in plain language and avoid em-dashes.',
      `Outstanding debts and lent amounts:\n${debtCtx}\n\nFinancial context:\n${ctx}`,
      { maxTokens: 1100, signal },
    )
  }

  // ── Goal planner runner ─────────────────────────────────────────────────────
  async function handleRunGoal() {
    goalAbortRef.current?.abort()
    const controller = new AbortController()
    goalAbortRef.current = controller
    setGoalLoading(true)
    setGoalError(null)
    setGoalResult(null)
    const model = getGroqModel()
    try {
      const result = await runGoalPlan(controller.signal)
      if (controller.signal.aborted) return
      if (result) {
        setGoalResult(result)
        setGoalModel(model)
      }
    } catch (e: unknown) {
      if (controller.signal.aborted) return
      setGoalError(e instanceof Error ? e.message : 'Error')
    } finally {
      if (goalAbortRef.current === controller) {
        goalAbortRef.current = null
        setGoalLoading(false)
      }
    }
  }

  return (
    <motion.div className="aih-root" variants={fadeUp} initial="initial" animate="animate">
      {/* Header */}
      <div className="aih-header">
        <div className="aih-header-left">
          <Sparkles size={16} style={{ color: '#3E9B72' }} />
          <span className="aih-header-title">AI Insights</span>
          <span className="aih-provider-badge">Groq · {groqModelLabel(getGroqModel())}</span>
          {excludeEvents && <span className="aih-provider-badge">Events excluded</span>}
        </div>
        <HouseholdShareToggle
          included={includeHousehold}
          onChange={(next) => {
            setIncludeHousehold(next)
            setIncludeHouseholdState(next)
          }}
        />
        <span className="aih-header-sub">
          {isDataLoading ? 'Loading your financial data…' : 'Powered by Groq free tier · Full-history advisor + quick analyses'}
        </span>
      </div>

      {hasError && <ErrorBanner onRetry={retryAll} />}

      {/* Financial Health Score & Executive Brief */}
      <div className="aih-card aih-health-card">
        <div className="aih-health-top">
          {isHealthLoading ? (
            <>
              <div className="aih-score-ring-wrap" role="status" aria-label="Loading financial health score">
                <svg viewBox="0 0 80 80" className="aih-score-ring">
                  <circle cx="40" cy="40" r={32} className="aih-score-ring-bg" />
                </svg>
                <div className="aih-score-ring-label">
                  <span className="aih-score-num">-</span>
                  <span className="aih-score-den">/100</span>
                </div>
              </div>
              <div className="aih-health-info">
                <div className="aih-health-title-row">
                  <span className="aih-card-title" style={{ margin: 0 }}>Financial Health Score</span>
                  <span className="aih-provider-badge">Calculating…</span>
                </div>
                <span className="aih-header-sub">Loading your financial health metrics…</span>
              </div>
            </>
          ) : (
            <>
              <HealthScoreRing score={health.score} tone={health.tone} />
              <div className="aih-health-info">
                <div className="aih-health-title-row">
                  <span className="aih-card-title" style={{ margin: 0 }}>Financial Health Score</span>
                  <span className={`aih-grade-badge aih-grade-${health.tone}`}>{health.grade}</span>
                </div>
                <div className="aih-health-pills">
                  {health.metrics.map((m) => (
                    <div key={m.id} className={`aih-metric-pill aih-metric-${m.tone}`} title={m.detail}>
                      <span className="aih-metric-name">{m.label}</span>
                      <span className="aih-metric-score">{m.score}</span>
                      <span className="aih-metric-detail">{m.detail}</span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
          <div className="aih-row-actions" style={{ alignSelf: 'flex-start' }}>
            {briefResult && !briefLoading && (
              <>
                <button
                  type="button"
                  className="aih-action-icon-btn"
                  onClick={handleCopyBrief}
                  aria-label="Copy executive brief"
                  title={briefCopied ? 'Copied' : 'Copy brief'}
                >
                  {briefCopied ? <Check size={13} /> : <Copy size={13} />}
                </button>
                <button
                  type="button"
                  className="aih-action-icon-btn"
                  onClick={() => {
                    setBriefResult(null)
                    setBriefError(null)
                    setBriefModel(null)
                  }}
                  aria-label="Collapse executive brief"
                  title="Collapse"
                >
                  <ChevronUp size={14} />
                </button>
              </>
            )}
            <button
              type="button"
              className="aih-run-btn"
              onClick={handleRunBrief}
              disabled={briefLoading || isHealthLoading}
              style={{ borderColor: '#4FA98155', color: '#4FA981' }}
            >
              {briefLoading ? (
                <span className="aih-spinner" />
              ) : (
                <>
                  <Sparkles size={12} /> Executive Brief
                </>
              )}
            </button>
          </div>
        </div>
        <AnimatePresence>
          {briefError && (
            <motion.div className="aih-error" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <AlertCircle size={13} /> {briefError}
            </motion.div>
          )}
          {briefResult && !briefLoading && (
            <motion.div className="aih-result" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
              {formatAIResult(briefResult)}
              {briefModel && <ModelFooter model={briefModel} />}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Dedicated Financial Advisor Callout */}
      <div className="aih-card aih-advisor-callout">
        <div className="aih-advisor-callout-left">
          <div className="aih-card-icon" style={{ background: 'rgba(79, 169, 129, 0.14)', color: '#4FA981' }}>
            💬
          </div>
          <div>
            <div className="aih-card-title">All-Time AI Financial Advisor</div>
            <div className="aih-card-desc">
              Open the dedicated full-view chat with saved multi-session history, focus modes, and zero profile data sent.
            </div>
          </div>
        </div>
        {onOpenAdvisorTab ? (
          <button
            type="button"
            className="btn-primary aih-advisor-cta"
            onClick={onOpenAdvisorTab}
          >
            Open AI Advisor →
          </button>
        ) : (
          <Link to="/advisor" className="aih-setup-link" style={{ marginTop: 0 }}>
            Open AI Advisor →
          </Link>
        )}
      </div>

      {/* Spending Analysis */}
      <div className="aih-section">
        <div className="aih-section-title">Quick Spending Analyses</div>
        <div className="aih-row-list">
          <FeatureCard
            icon="🚨"
            title="Anomaly Detection"
            accent="#C25B55"
            desc="Flags spikes and brand-new categories vs your prior 3-month average."
            resetKey={resetKey}
            disabled={isDataLoading}
            onRun={runAnomalyDetection}
          />
          <FeatureCard
            icon="📋"
            title="Weekly Digest"
            accent="#4FA981"
            desc="Summary of the last 7 days: highlights, concerns, and a tip."
            resetKey={resetKey}
            disabled={isDataLoading}
            onRun={runWeeklyDigest}
          />
          <FeatureCard
            icon="⚖️"
            title="Budget vs Actual Analysis"
            accent="#C2A24E"
            desc="Explains why categories are over or near budget and how to adjust."
            resetKey={resetKey}
            disabled={isDataLoading}
            onRun={runBudgetAnalysis}
          />
          <FeatureCard
            icon="🔄"
            title="Spending Patterns"
            accent="#3E9B72"
            desc="Identifies expensive habits and trends across the last 12 months."
            resetKey={resetKey}
            disabled={isDataLoading}
            onRun={runSpendingPatterns}
          />
          <FeatureCard
            icon="🔁"
            title="Recurring & Subscriptions Audit"
            accent="#5B8FB9"
            desc="Audits scheduled bills plus unscheduled repeated expenses in history."
            resetKey={resetKey}
            disabled={isDataLoading}
            onRun={runRecurringAudit}
          />
          <FeatureCard
            icon="📊"
            title="Benchmarking"
            accent="#B4923F"
            desc="Rough AI estimate vs typical households where you live (not verified stats)."
            resetKey={resetKey}
            disabled={isDataLoading}
            onRun={runBenchmarking}
          />
          <FeatureCard
            icon="🏦"
            title="Debt Payoff Strategy"
            accent="#C9736E"
            desc="Compares Snowball vs Avalanche using your Lent & Debt records."
            resetKey={resetKey}
            disabled={isDataLoading}
            onRun={runDebtStrategy}
          />
        </div>
      </div>

      {/* Portfolio & Events */}
      <div className="aih-section">
        <div className="aih-section-title">Portfolio &amp; Events</div>
        <div className="aih-row-list">
          <FeatureCard
            icon="📈"
            title="Investment Portfolio Review"
            accent="#C2A24E"
            desc="Reviews allocation concentration, XIRR/ROI, cost-basis holdings & maturities."
            resetKey={resetKey}
            disabled={isDataLoading}
            onRun={runInvestmentReview}
          />
          <FeatureCard
            icon="🎉"
            title="Event Spending Review"
            accent="#4FA981"
            desc="Evaluates active event budgets, burn rates, contributions & net costs."
            resetKey={resetKey}
            disabled={isDataLoading}
            onRun={runEventReview}
          />
        </div>
      </div>

      {/* Planning */}
      <div className="aih-section">
        <div className="aih-section-title">Planning</div>
        <div className="aih-row-list">
          <FeatureCard
            icon="💡"
            title="Budget Recommendations"
            accent="#8A968C"
            desc="Suggests realistic monthly budget targets based on your spending averages."
            resetKey={resetKey}
            disabled={isDataLoading}
            onRun={runBudgetRecommendations}
          />
        </div>
      </div>

      {/* Goal Planner */}
      <div className="aih-card">
        <div className="aih-card-header">
          <div className="aih-card-icon" style={{ background: '#4FA98118', color: '#4FA981' }}>
            🎯
          </div>
          <div style={{ flex: 1 }}>
            <div className="aih-card-title">Goal-Based Spending Plan</div>
            <div className="aih-card-desc">
              Enter a savings goal and get a personalized month-by-month spending plan.
            </div>
          </div>
        </div>
        {isExpensesOnly ? (
          <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: 0 }}>
            This plan is built from income minus spending, so it needs income tracking on. Please
            switch back to &quot;Both income &amp; expenses&quot; in Settings to use it.
          </p>
        ) : (
          <>
            <div className="aih-goal-inputs">
              <div className="aih-goal-field">
                <label className="aih-goal-label" htmlFor="aih-goal-amount">
                  Save amount ({getActiveCurrencySymbol()})
                </label>
                <input
                  id="aih-goal-amount"
                  className="aih-input"
                  type="number"
                  min="1"
                  placeholder="e.g. 50000"
                  value={goalAmount}
                  onChange={(e) => setGoalAmount(e.target.value)}
                />
              </div>
              <div className="aih-goal-field">
                <label className="aih-goal-label" htmlFor="aih-goal-months">
                  In how many months?
                </label>
                <input
                  id="aih-goal-months"
                  className="aih-input"
                  type="number"
                  placeholder="e.g. 6"
                  value={goalMonths}
                  onChange={(e) => setGoalMonths(e.target.value)}
                  min="1"
                  max="60"
                />
              </div>
              <button
                type="button"
                className="aih-run-btn"
                style={{ alignSelf: 'flex-end', borderColor: '#4FA98144', color: '#4FA981' }}
                onClick={handleRunGoal}
                disabled={goalLoading || isDataLoading || !goalAmount}
              >
                {goalLoading ? (
                  <span className="aih-spinner" />
                ) : (
                  <>
                    <RefreshCw size={12} /> Plan
                  </>
                )}
              </button>
            </div>
            <AnimatePresence>
              {goalError && (
                <motion.div
                  className="aih-error"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                >
                  <AlertCircle size={13} /> {goalError}
                </motion.div>
              )}
              {goalResult && (
                <motion.div
                  className="aih-result"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                >
                  {formatAIResult(goalResult)}
                  {goalModel && <ModelFooter model={goalModel} />}
                </motion.div>
              )}
            </AnimatePresence>
          </>
        )}
      </div>
    </motion.div>
  )
}
