import { useState, useRef, useMemo } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { motion, AnimatePresence } from 'framer-motion'
import { useForm, Controller } from 'react-hook-form'
import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import Papa from 'papaparse'
import { useQueryClient } from '@tanstack/react-query'
import {
  DollarSign, Plus, Download, AlertTriangle,
  ChevronDown, Check, X, Upload, Sparkles, Eye, EyeOff,
  Power, Trash2, Lock, Unlock, Bell, Edit2, TrendingUp,
} from 'lucide-react'
import DeleteButton from '@/components/common/DeleteButton'
import SmartAmountInput from '@/components/common/SmartAmountInput'
import { useCategories } from '@/hooks/useCategories'
import { useBudgets, useUpsertBudget, useDeleteBudget } from '@/hooks/useBudgets'
import { useExpenses } from '@/hooks/useExpenses'
import { useEvents } from '@/hooks/useEvents'
import { useRecurringRules } from '@/hooks/useRecurring'
import { usePersons } from '@/hooks/useLedger'
import { useBalanceEntries, useBalanceMethodEntries } from '@/hooks/useBalance'
import { useGoals } from '@/hooks/useGoals'
import { useInvestments } from '@/hooks/useInvestments'
import { useConfirmStore } from '@/stores/confirmStore'
import { useUIStore } from '@/stores/uiStore'
import { useAuthStore } from '@/stores/authStore'
import { useDemoStore } from '@/stores/demoStore'
import { supabase } from '@/lib/supabase'
import { exportTransactionsExcel, exportTransactionsCSV, exportFullExcel } from '@/lib/export'
import { suggestBudgetsFromHistory } from '@/lib/budgetSuggestions'
import { isValidIsoDate, prepareCsvImport, txnKey } from '@/lib/csvImport'
import {
  CSV_HEADERS,
  guessMapping,
  hasSignedAmounts,
  isTemplateFile,
  mappingProblem,
  normalizeCsvRows,
  tableFromCells,
  type CsvMapping,
  type CsvRow,
} from '@/lib/csvMapping'
import { buildCategoryIndex, suggestCategory } from '@/lib/categorySuggest'
import { defaultDateOrder } from '@/lib/flexibleDate'
import CsvMappingPanel from '@/components/expenses/CsvMappingPanel'
import {
  isAIKeySynced,
  pushAIPreferences,
  removeKeyFromAccount,
  saveKeyToAccount,
  useAISettingsVersion,
} from '@/lib/aiKeySync'
import { clearLocalUserData, getCurrentMonthRange, toISODateString } from '@/lib/utils'
import ErrorBanner from '@/components/common/ErrorBanner'
import { formatCurrency, getActiveCurrency, getActiveCurrencySymbol } from '@/lib/utils'
import { fadeUp, staggerContainer, staggerItem } from '@/lib/animations'
import { cn } from '@/lib/utils'
import {
  clearGroqKey,
  getGroqKey,
  getGroqModel,
  isAIEnabled,
  setGroqModel,
  testGroqConnection,
} from '@/lib/groq'
import {
  getAIConsentDate,
  getMaskContacts,
  hasAIConsent,
  revokeAIConsent,
  setMaskContacts as persistMaskContacts,
} from '@/lib/aiPrivacy'
import AIConsentCard from '@/components/ai/AIConsentCard'
import { GROQ_MODELS } from '@/lib/constants'
import './SettingsPage.css'

// ── Budget Limit Row ──────────────────────────────────────────────────────────

const budgetSchema = z.object({
  category_id:   z.string().min(1, 'Pick a category'),
  monthly_limit: z.number({ error: 'Enter an amount' }).positive('Must be > 0').max(9999999999.99, 'Amount exceeds maximum limit'),
  rollover:      z.boolean(),
})
type BudgetForm = z.infer<typeof budgetSchema>

function BudgetSection() {
  const { data: categories = [] } = useCategories('Expense')
  const budgetsQ = useBudgets()
  const { data: budgets = [], isLoading } = budgetsQ
  const { data: allTxns = [] } = useExpenses({ from: '2000-01-01', to: toISODateString(new Date()) })
  const addToast = useUIStore((s) => s.addToast)
  const { mutate: upsert, mutateAsync: upsertAsync, isPending: upserting } = useUpsertBudget()
  const { mutate: deleteBudget } = useDeleteBudget()
  const [addOpen, setAddOpen] = useState(false)
  // Editing an existing limit reuses the add form with its category fixed —
  // there was previously no way to change a budget's amount at all
  const [editingId, setEditingId] = useState<string | null>(null)
  const [suggestOpen, setSuggestOpen] = useState(false)
  const [excludeEvents, setExcludeEvents] = useState(true)
  const [includeExisting, setIncludeExisting] = useState(false)
  const [cushionPct, setCushionPct] = useState(10)
  const [applyingCatId, setApplyingCatId] = useState<string | null>(null)
  const [applyingAll, setApplyingAll] = useState(false)

  const { register, control, handleSubmit, reset, formState: { errors } } = useForm<BudgetForm>({
    resolver: zodResolver(budgetSchema),
    defaultValues: { category_id: '', rollover: false },
  })

  const existingCatIds = new Set(budgets.map((b) => b.category_id))
  const editing = budgets.find((b) => b.id === editingId) ?? null
  const availableCategories = categories.filter((c) => !existingCatIds.has(c.id) || c.id === editing?.category_id)

  const suggestions = useMemo(
    () =>
      suggestBudgetsFromHistory(allTxns, budgets, {
        months: 3,
        cushionPct,
        excludeEvents,
        includeExisting,
        categories,
      }),
    [allTxns, budgets, cushionPct, excludeEvents, includeExisting, categories],
  )
  const missingSuggestions = useMemo(
    () => suggestions.filter((s) => s.existingLimit === null),
    [suggestions],
  )

  async function applySuggestion(categoryId: string, categoryName: string, limit: number) {
    setApplyingCatId(categoryId)
    try {
      await upsertAsync({ category_id: categoryId, monthly_limit: limit })
      addToast({ type: 'success', message: `Budget set for ${categoryName}` })
    } finally {
      setApplyingCatId(null)
    }
  }

  async function applyAllMissing() {
    if (missingSuggestions.length === 0) return
    setApplyingAll(true)
    try {
      for (const s of missingSuggestions) {
        await upsertAsync({ category_id: s.category_id, monthly_limit: s.suggestedLimit })
      }
      addToast({
        type: 'success',
        message: `Applied ${missingSuggestions.length} budget limit${missingSuggestions.length === 1 ? '' : 's'}`,
      })
    } finally {
      setApplyingAll(false)
    }
  }

  function closeForm() {
    reset({ category_id: '', rollover: false })
    setAddOpen(false)
    setEditingId(null)
  }

  function startEdit(id: string) {
    const b = budgets.find((x) => x.id === id)
    if (!b) return
    setEditingId(id)
    reset({ category_id: b.category_id, monthly_limit: b.monthly_limit, rollover: !!b.rollover })
    setAddOpen(true)
  }

  function onSubmit(values: BudgetForm) {
    // Only send rollover when it's on or being changed, so a plain budget
    // still saves on a database without 017_budget_rollover.sql
    const changesRollover = values.rollover || !!editing?.rollover
    upsert(
      { category_id: values.category_id, monthly_limit: values.monthly_limit, ...(changesRollover && { rollover: values.rollover }) },
      { onSuccess: closeForm },
    )
  }

  function toggleRollover(b: { category_id: string; monthly_limit: number; rollover?: boolean }) {
    upsert({ category_id: b.category_id, monthly_limit: b.monthly_limit, rollover: !b.rollover })
  }

  return (
    <section className="settingspage-settings-section">
      <div className="settings-section-header">
        <div>
          <h2 className="settings-section-title"><DollarSign size={16} /> Budget Limits</h2>
          <p className="settings-section-desc">Set monthly spending caps per category. A warning shows at 80%, alert at 100%.</p>
        </div>
        <div className="budget-header-actions">
          <button
            type="button"
            className={cn('settings-add-btn budget-suggest-toggle', suggestOpen && 'budget-suggest-toggle-active')}
            onClick={() => setSuggestOpen((v) => !v)}
            aria-expanded={suggestOpen}
          >
            <TrendingUp size={14} /> Suggest from history
          </button>
          <button className="settings-add-btn" onClick={() => (addOpen ? closeForm() : setAddOpen(true))}>
            <Plus size={14} /> Add limit
          </button>
        </div>
      </div>

      {budgetsQ.isError && <ErrorBanner onRetry={() => budgetsQ.refetch()} />}

      <AnimatePresence>
        {suggestOpen && (
          <motion.div
            className="budget-suggest-panel"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
          >
            <div className="budget-suggest-inner">
              <div className="budget-suggest-controls">
                <label className="budget-suggest-check">
                  <input
                    type="checkbox"
                    checked={excludeEvents}
                    onChange={(e) => setExcludeEvents(e.target.checked)}
                  />
                  Exclude event expenses
                </label>
                <label className="budget-suggest-check">
                  <input
                    type="checkbox"
                    checked={includeExisting}
                    onChange={(e) => setIncludeExisting(e.target.checked)}
                  />
                  Include already budgeted
                </label>
                <label className="budget-suggest-cushion">
                  <span>Cushion</span>
                  <select
                    aria-label="Budget cushion percentage"
                    className="budget-suggest-select"
                    value={cushionPct}
                    onChange={(e) => setCushionPct(Number(e.target.value))}
                  >
                    <option value={0}>0% (exact avg)</option>
                    <option value={10}>+10%</option>
                    <option value={15}>+15%</option>
                    <option value={20}>+20%</option>
                  </select>
                </label>
                {missingSuggestions.length > 0 && (
                  <button
                    type="button"
                    className="btn-primary budget-suggest-apply-all"
                    onClick={applyAllMissing}
                    disabled={applyingAll || applyingCatId !== null}
                  >
                    {applyingAll ? 'Applying…' : `Apply all missing (${missingSuggestions.length})`}
                  </button>
                )}
              </div>

              {suggestions.length === 0 ? (
                <p className="budget-suggest-empty">
                  {allTxns.length === 0 || budgets.length === 0 || includeExisting
                    ? 'Not enough completed-month spending history from the last 3 months yet.'
                    : 'All active categories from the last 3 completed months already have budget limits.'}
                </p>
              ) : (
                <div className="budget-suggest-list">
                  {suggestions.map((s) => {
                    const isApplying = applyingCatId === s.category_id || applyingAll
                    return (
                      <div key={s.category_id} className="budget-suggest-row">
                        <div className="budget-suggest-info">
                          <div className="budget-suggest-title">
                            <span className="budget-row-name">{s.category_name}</span>
                            <span className="budget-row-group">{s.main_group}</span>
                          </div>
                          <div className="budget-suggest-meta">
                            Avg {formatCurrency(s.averageMonthly)}/mo · {s.monthsConsidered} mo
                            {s.existingLimit !== null && ` · Current: ${formatCurrency(s.existingLimit)}/mo`}
                          </div>
                        </div>
                        <div className="budget-suggest-right">
                          <span className="budget-row-amount">{formatCurrency(s.suggestedLimit)}/mo</span>
                          <button
                            type="button"
                            className="budget-suggest-apply-btn"
                            onClick={() => applySuggestion(s.category_id, s.category_name, s.suggestedLimit)}
                            disabled={isApplying}
                          >
                            {applyingCatId === s.category_id
                              ? 'Saving…'
                              : s.existingLimit !== null
                                ? 'Update'
                                : 'Apply'}
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {addOpen && (
          <motion.form
            className="budget-add-form"
            onSubmit={handleSubmit(onSubmit)}
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
          >
            <div className="budget-add-inner">
              <div className="settingspage-pf-field" style={{ flex: 1 }}>
                <label className="settingspage-pf-label">Category</label>
                {editing ? (
                  // Category is fixed while editing; react-hook-form keeps the value
                  <div className="budget-edit-category">{editing.category?.main_group} › {editing.category?.name}</div>
                ) : (
                <div style={{ position: 'relative' }}>
                  <select {...register('category_id')} aria-label="Category" className="settingspage-pf-select">
                    <option value="">Select…</option>
                    {availableCategories.map((c) => (
                      <option key={c.id} value={c.id}>{c.main_group} › {c.name}</option>
                    ))}
                  </select>
                  <ChevronDown size={14} style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }} />
                </div>
                )}
                {errors.category_id && <p className="settingspage-pf-error">{errors.category_id.message}</p>}
              </div>

              <div className="settingspage-pf-field" style={{ width: 160 }}>
                <label className="settingspage-pf-label">Monthly limit ({getActiveCurrencySymbol()})</label>
                <Controller
                  control={control}
                  name="monthly_limit"
                  render={({ field }) => (
                    <SmartAmountInput
                      value={field.value}
                      onChange={field.onChange}
                      placeholder="e.g. 5000"
                      className={cn('settingspage-pf-input', errors.monthly_limit && 'settingspage-pf-input-error')}
                      error={!!errors.monthly_limit}
                    />
                  )}
                />
                {errors.monthly_limit && <p className="settingspage-pf-error">{errors.monthly_limit.message}</p>}
              </div>

              <label className="budget-rollover-check">
                <input type="checkbox" {...register('rollover')} />
                Roll unspent over
                <span className="budget-rollover-hint">Last month&apos;s leftover is added to this month (one month only)</span>
              </label>

              <div style={{ display: 'flex', gap: 8, alignSelf: 'flex-end' }}>
                <button type="button" className="btn-ghost" onClick={closeForm} aria-label="Cancel"><X size={14} /></button>
                <button type="submit" className="btn-primary" style={{ padding: '9px 16px', minWidth: 80, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }} disabled={upserting}>
                  {upserting ? <span className="settingspage-auth-spinner" /> : <><Check size={14} /> Save</>}
                </button>
              </div>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      <div className="budget-list">
        {isLoading ? (
          <div style={{ color: 'var(--text-muted)', fontSize: 13, padding: '12px 0' }}>Loading…</div>
        ) : budgets.length === 0 ? (
          <div style={{ color: 'var(--text-muted)', fontSize: 13, padding: '12px 0' }}>No budget limits set.</div>
        ) : (
          budgets.map((b) => (
            <motion.div
              key={b.id}
              className="budget-row"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, x: -40 }}
            >
              <div>
                <span className="budget-row-name">{b.category?.name ?? 'Unknown'}</span>
                <span className="budget-row-group">{b.category?.main_group}</span>
              </div>
              <div className="budget-row-right">
                <span className="budget-row-amount">
                  {formatCurrency(b.monthly_limit)}/mo
                  {b.carryover > 0 && <span className="budget-row-carry"> + {formatCurrency(b.carryover)} rolled over</span>}
                </span>
                <button
                  type="button"
                  className={cn('budget-rollover-chip', b.rollover && 'budget-rollover-chip-on')}
                  aria-pressed={!!b.rollover}
                  onClick={() => toggleRollover(b)}
                  title="Carry last month's unspent amount into this month"
                >
                  Rollover {b.rollover ? 'on' : 'off'}
                </button>
                <button type="button" className="budget-edit-btn" onClick={() => startEdit(b.id)} aria-label={`Edit ${b.category?.name ?? ''} budget`}>
                  <Edit2 size={13} />
                </button>
                <DeleteButton
                  onConfirm={() => deleteBudget(b.id)}
                  className="budget-delete-btn"
                  iconSize={14}
                />
              </div>
            </motion.div>
          ))
        )}
      </div>
    </section>
  )
}

// ── Export Section ────────────────────────────────────────────────────────────

function ExportSection() {
  const isDemo = useDemoStore((s) => s.isDemo)
  const demoLedgers = useDemoStore((s) => s.ledgers)
  const demoPayments = useDemoStore((s) => s.payments)
  const demoPersons = useDemoStore((s) => s.persons)

  // Current month
  const transactionsQ = useExpenses()
  const { data: transactions = [] } = transactionsQ
  // All-time (including future-dated event bookings)
  const { data: allTransactions = [] } = useExpenses({ from: null, to: null })
  // Persons with nested ledgers + payments
  const personsQ = usePersons()
  const { data: persons = [] } = personsQ
  // Investments with nested returns + payments
  const investmentsQ = useInvestments()
  const { data: investments = [] } = investmentsQ
  const eventsQ = useEvents()
  const { data: events = [] } = eventsQ
  const budgetsQ = useBudgets()
  const { data: budgets = [] } = budgetsQ
  const recurringRulesQ = useRecurringRules()
  const { data: recurringRules = [] } = recurringRulesQ
  const balanceEntriesQ = useBalanceEntries()
  const { data: balanceEntries } = balanceEntriesQ
  const balanceMethodsQ = useBalanceMethodEntries()
  const { data: balanceMethods } = balanceMethodsQ
  const goalsQ = useGoals()
  const savings = goalsQ.rows
  const hasError = goalsQ.isError || balanceEntriesQ.isError || balanceMethodsQ.isError || transactionsQ.isError || personsQ.isError || investmentsQ.isError || eventsQ.isError || budgetsQ.isError || recurringRulesQ.isError
  const retryAll = () => {
    transactionsQ.refetch()
    personsQ.refetch()
    investmentsQ.refetch()
    eventsQ.refetch()
    budgetsQ.refetch()
    recurringRulesQ.refetch()
    balanceEntriesQ.refetch()
    balanceMethodsQ.refetch()
    goalsQ.refetch()
  }

  // Reuses the same range useExpenses() already defaults to internally above —
  // was previously hand-rolled here via `.toISOString().split('T')[0]`, which
  // shifts the end-of-month date back a day in any UTC+ timezone (e.g. Asia/Dhaka).
  const { from, to } = getCurrentMonthRange()

  const thisMonthTxns = transactions.filter((t) => t.txn_date >= from && t.txn_date <= to)
  const thisMonthLabel = from.slice(0, 7) // "YYYY-MM", used in export filenames below

  const exportPersons  = isDemo ? demoPersons  : persons
  const exportLedgers  = isDemo ? demoLedgers  : persons.flatMap((p) => p.ledgers ?? [])
  const exportPayments = isDemo ? demoPayments : persons.flatMap((p) => p.payments ?? [])

  return (
    <section className="settingspage-settings-section">
      <div className="settings-section-header">
        <div>
          <h2 className="settings-section-title"><Download size={16} /> Data Export</h2>
          <p className="settings-section-desc">Download your data as Excel (.xlsx) or CSV. Your data, always yours.</p>
        </div>
      </div>

      {hasError && <ErrorBanner onRetry={retryAll} />}

      <div className="export-grid">
        <div className="export-card">
          <div className="export-card-title">This month</div>
          <div className="export-card-sub">{thisMonthTxns.length} transactions</div>
          <div className="export-card-actions">
            <button className="export-btn" onClick={() => exportTransactionsExcel(thisMonthTxns, `pencekeep-${thisMonthLabel}`)}>
              Excel
            </button>
            <button className="export-btn export-btn-secondary" onClick={() => exportTransactionsCSV(thisMonthTxns, `pencekeep-${thisMonthLabel}`)}>
              CSV
            </button>
          </div>
        </div>

        <div className="export-card">
          <div className="export-card-title">All transactions</div>
          <div className="export-card-sub">{allTransactions.length} total</div>
          <div className="export-card-actions">
            <button className="export-btn" onClick={() => exportTransactionsExcel(allTransactions, 'pencekeep-all-transactions')}>
              Excel
            </button>
            <button className="export-btn export-btn-secondary" onClick={() => exportTransactionsCSV(allTransactions, 'pencekeep-all-transactions')}>
              CSV
            </button>
          </div>
        </div>

        <div className="export-card export-card-full">
          <div className="export-card-title">Full export</div>
          <div className="export-card-sub">Transactions, Events, Budgets, Recurring Rules, Ledger, Persons, Investments, Balance, and Savings Goals (all sheets in one Excel file)</div>
          <div className="export-card-actions">
            <button
              className="export-btn"
              onClick={() => exportFullExcel(
                allTransactions,
                exportPersons,
                exportLedgers,
                exportPayments,
                investments,
                'pencekeep-full-export',
                events,
                budgets,
                recurringRules,
                balanceEntries ?? [],
                balanceMethods ?? [],
                savings,
              )}
            >
              Download Full Excel
            </button>
          </div>
        </div>
      </div>
    </section>
  )
}

// ── Import Section ────────────────────────────────────────────────────────────

const TEMPLATE_CSV = [
  [...CSV_HEADERS, 'Event'].join(','),
  '2026-04-01,Expense,500,Food,Lunch at restaurant,Cash,Cash,',
  "2026-04-02,Expense,1500,,Hotel advance,MFS - bKash,bKash,Cox's Bazar Trip",
  '2026-04-02,Income,15000,Income,Monthly salary,Bank Transfer,BRAC Bank Savings,',
].join('\n')

function ImportSection() {
  const { data: allCategories = [] } = useCategories()
  const { data: events = [] } = useEvents()
  const qc = useQueryClient()
  const userId = useAuthStore((s) => s.user?.id)
  const isDemo = useDemoStore((s) => s.isDemo)
  const addToast = useUIStore((s) => s.addToast)
  // Existing transactions to check incoming rows against for likely
  // duplicates. Same all-time query shape ExportSection uses, so it shares
  // that cache entry rather than issuing a second fetch.
  const { data: existingTxns = [] } = useExpenses({ from: null, to: null })

  const fileRef = useRef<HTMLInputElement>(null)
  const [table, setTable] = useState<{ headers: string[]; rows: CsvRow[] } | null>(null)
  // Only for files that aren't in the template's format
  const [mapping, setMapping] = useState<CsvMapping | null>(null)
  const [fileName, setFileName] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [importing, setImporting] = useState(false)
  const [imported, setImported] = useState<number | null>(null)
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(null)
  const [skipDuplicates, setSkipDuplicates] = useState(true)

  function downloadTemplate() {
    const blob = new Blob([TEMPLATE_CSV], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = 'pencekeep-import-template.csv'
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    setTimeout(() => URL.revokeObjectURL(url), 0)
  }

  function handleFile(file: File) {
    setError(null); setImported(null); setTable(null); setMapping(null); setSkipDuplicates(true)
    setFileName(file.name)
    Papa.parse<string[]>(file, {
      skipEmptyLines: 'greedy',
      complete: (results) => {
        const parsed = tableFromCells(results.data)
        if (parsed.rows.length === 0) { setError('No data rows found in the file.'); return }
        setTable(parsed)
        if (!isTemplateFile(parsed.headers)) {
          setMapping(guessMapping(parsed.headers, parsed.rows, defaultDateOrder(getActiveCurrency())))
        }
      },
      error: () => setError('Could not read this file. Make sure it is a CSV.'),
    })
  }

  // Rows in the template's format, whichever kind of file they came from
  const rows = useMemo(() => {
    if (!table) return []
    if (!mapping) return table.rows
    if (mappingProblem(mapping)) return []
    const index = buildCategoryIndex(existingTxns)
    return normalizeCsvRows(table.rows, mapping, (description, type) => {
      const id = suggestCategory(description, type, allCategories, index)
      return allCategories.find((c) => c.id === id)?.name ?? null
    })
  }, [table, mapping, existingTxns, allCategories])
  const preview = rows.slice(0, 5)
  const hasEventColumn = Boolean(!mapping && table?.headers.includes('Event'))

  // Likely duplicates of existing entries; the checkbox decides whether
  // handleImport actually skips them.
  const duplicateInfo = useMemo(() => {
    const existingKeys = new Set(existingTxns.map((t) => txnKey(t.txn_date, t.amount, t.description)))
    let total = 0
    let duplicates = 0
    for (const r of rows) {
      const txn_date = r['Date']?.trim() ?? ''
      const amount = parseFloat(r['Amount']?.replace(/,/g, '') ?? '0') || 0
      if (!isValidIsoDate(txn_date) || amount <= 0) continue
      total++
      if (existingKeys.has(txnKey(txn_date, amount, r['Description']?.trim() || null))) duplicates++
    }
    return duplicates > 0 ? { duplicates, total } : null
  }, [rows, existingTxns])

  async function handleImport() {
    if (!userId || isDemo || rows.length === 0) return
    setImporting(true); setError(null)
    try {
      // Fetch all user categories (including event-scoped ones) so CSV imports
      // exported from Pencekeep preserve event category mappings accurately.
      const { data: dbCategories } = await supabase
        .from('categories')
        .select('*')
        .eq('user_id', userId)
      const categoriesForImport = (dbCategories && dbCategories.length > 0 ? dbCategories : allCategories) as typeof allCategories

      const {
        validRows,
        eventsToCreate,
        skippedDates,
        skippedAmounts,
        skippedDuplicates,
      } = prepareCsvImport({
        rows,
        categories: categoriesForImport,
        events,
        existingTxns,
        skipDuplicates,
        userId,
      })

      if (validRows.length === 0) {
        setError(
          skippedDates > 0 ? 'No valid rows: the dates could not be read. Check the date column and its order.'
          : skippedAmounts > 0 ? 'No valid rows: amounts must be greater than zero.'
          : skippedDuplicates > 0 ? 'No valid rows: every row already exists in your data.'
          : 'No valid rows to import.',
        )
        setImporting(false)
        return
      }

      const createdEventIdByName = new Map<string, string>()
      const createdEventIds: string[] = []
      for (const ev of eventsToCreate) {
        const { data: createdEv, error: evErr } = await supabase
          .from('events')
          .insert({
            user_id: userId,
            name: ev.name,
            start_date: ev.start_date,
            end_date: null,
            color_hex: ev.color_hex,
            budget: null,
            status: 'active',
            description: null,
          })
          .select('id')
          .single()
        if (evErr) throw evErr
        if (createdEv?.id) {
          createdEventIdByName.set(ev.name.toLowerCase(), createdEv.id)
          createdEventIds.push(createdEv.id)
        }
      }

      const txns = validRows.map(({ pending_event_name, ...row }) => ({
        ...row,
        event_id: row.event_id ?? (pending_event_name ? (createdEventIdByName.get(pending_event_name.toLowerCase()) ?? null) : null),
      }))

      // Batch so a large file can't time out or get rejected as one huge
      // insert — and so a mid-file failure still keeps whatever landed
      // before it instead of losing the whole import. select('id') so a
      // successful import can be undone in one click.
      const CHUNK_SIZE = 500
      let insertedCount = 0
      let dbErrorMessage: string | null = null
      const insertedIds: string[] = []
      for (let i = 0; i < txns.length; i += CHUNK_SIZE) {
        const chunk = txns.slice(i, i + CHUNK_SIZE)
        setImportProgress({ done: insertedCount, total: txns.length })
        const { data: inserted, error: dbErr } = await supabase.from('transactions').insert(chunk).select('id')
        if (dbErr) { dbErrorMessage = dbErr.message; break }
        insertedCount += chunk.length
        if (inserted) insertedIds.push(...inserted.map((row: { id: string }) => row.id))
      }
      setImportProgress(null)

      if (insertedCount > 0 || createdEventIds.length > 0) {
        await qc.invalidateQueries({ queryKey: ['expenses'] })
        await qc.invalidateQueries({ queryKey: ['events'] })
        if (insertedCount > 0) setImported(insertedCount)
        if (insertedIds.length > 0 || createdEventIds.length > 0) {
          const eventNote = createdEventIds.length > 0
            ? ` and created ${createdEventIds.length} event${createdEventIds.length !== 1 ? 's' : ''}`
            : ''
          addToast({
            type: 'success',
            message: `${insertedCount} transaction${insertedCount !== 1 ? 's' : ''} imported${eventNote}`,
            duration: 8000,
            action: {
              label: 'Undo',
              onClick: async () => {
                if (insertedIds.length > 0) {
                  await supabase.from('transactions').delete().in('id', insertedIds)
                }
                if (createdEventIds.length > 0) {
                  await supabase.from('events').delete().in('id', createdEventIds)
                }
                qc.invalidateQueries({ queryKey: ['expenses'] })
                qc.invalidateQueries({ queryKey: ['events'] })
              },
            },
          })
        }
      }

      const messages: string[] = []
      if (dbErrorMessage) {
        messages.push(insertedCount > 0
          ? `Import stopped after ${insertedCount} of ${txns.length} rows: ${dbErrorMessage}`
          : `Import failed: ${dbErrorMessage}`)
      }
      if (skippedDates > 0) messages.push(`${skippedDates} row${skippedDates !== 1 ? 's' : ''} skipped: the date could not be read.`)
      if (skippedAmounts > 0) messages.push(`${skippedAmounts} row${skippedAmounts !== 1 ? 's' : ''} skipped: no amount.`)
      if (skippedDuplicates > 0) messages.push(`${skippedDuplicates} row${skippedDuplicates !== 1 ? 's' : ''} skipped: already in your data.`)
      setError(messages.length > 0 ? messages.join(' ') : null)

      if (!dbErrorMessage) {
        setTable(null)
        setMapping(null)
        setFileName(null)
      }
    } catch (err) {
      setImportProgress(null)
      setError(err instanceof Error ? `Import failed: ${err.message}` : 'Import failed. Check your data and try again.')
    } finally {
      setImporting(false)
    }
  }

  return (
    <section className="settingspage-settings-section">
      <div className="settings-section-header">
        <div>
          <h2 className="settings-section-title"><Upload size={16} /> Import Expenses</h2>
          <p className="settings-section-desc">
            Import a CSV file from your bank or another app.{' '}
            <button className="import-template-link" onClick={downloadTemplate}>Download template</button>{' '}
            if you are typing the rows yourself.
          </p>
        </div>
      </div>

      {isDemo && (
        <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 0 }}>
          Import is disabled in demo mode.
        </p>
      )}

      {!isDemo && (
        <>
          <div
            className="import-drop-zone"
            onClick={() => fileRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) handleFile(f) }}
          >
            <Upload size={20} style={{ color: 'var(--text-muted)' }} />
            <span className="import-drop-text">
              {fileName ? fileName : 'Click or drag a CSV file here'}
            </span>
            <input
              ref={fileRef}
              type="file"
              accept=".csv"
              style={{ display: 'none' }}
              onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); e.target.value = '' }}
            />
          </div>

          {error && <p className="import-error">{error}</p>}

          {imported !== null && (
            <motion.div
              className="import-success"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
            >
              <Check size={14} /> Successfully imported {imported} transaction{imported !== 1 ? 's' : ''}!
            </motion.div>
          )}

          {table && mapping && (
            <CsvMappingPanel
              headers={table.headers}
              mapping={mapping}
              showSign={hasSignedAmounts(table.rows, mapping)}
              onChange={setMapping}
            />
          )}
          {mapping && mappingProblem(mapping) && <p className="import-error">{mappingProblem(mapping)}</p>}

          {preview.length > 0 && (
            <div className="import-preview">
              <div className="import-preview-title">Preview (first {preview.length} of {rows.length} rows)</div>
              <div className="import-preview-table-wrap">
                <table className="import-preview-table">
                  <thead>
                    <tr>
                      {(hasEventColumn ? [...CSV_HEADERS, 'Event'] : CSV_HEADERS).map((h) => <th key={h}>{h}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {preview.map((row, i) => (
                      <tr key={i}>
                        {(hasEventColumn ? [...CSV_HEADERS, 'Event'] : CSV_HEADERS).map((h) => <td key={h}>{row[h] ?? ''}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {duplicateInfo && (
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--text-secondary)', marginTop: 12 }}>
                  <input
                    type="checkbox"
                    checked={skipDuplicates}
                    onChange={(e) => setSkipDuplicates(e.target.checked)}
                  />
                  {duplicateInfo.duplicates} of {duplicateInfo.total} row{duplicateInfo.total !== 1 ? 's' : ''} look{duplicateInfo.total === 1 ? 's' : ''} like duplicate{duplicateInfo.duplicates !== 1 ? 's' : ''} already in your data. Skip {duplicateInfo.duplicates !== 1 ? 'them' : 'it'}?
                </label>
              )}

              <button
                className="btn-primary"
                style={{ marginTop: 12, display: 'inline-flex', alignItems: 'center', gap: 8 }}
                onClick={handleImport}
                disabled={importing}
              >
                {importing
                  ? <><span className="settingspage-auth-spinner" /> {importProgress ? `${importProgress.done} / ${importProgress.total}` : null}</>
                  : <><Upload size={14} /> Import transactions</>}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  )
}

function accountKeyError(e: unknown, saving: boolean): string {
  const message = (e as { message?: string } | null)?.message ?? ''
  if (/Groq API key/.test(message)) return 'That does not look like a Groq API key, so it was kept on this device only.'
  return saving
    ? 'Your account could not be reached, so the key was saved on this device only.'
    : 'Your account could not be reached, so the key was not removed. Try again.'
}

// ── AI Analytics Section (Groq only) ─────────────────────────────────────────

// Remounts when settings arrive from the account, so the form shows them.
function AISection() {
  return <AISectionForm key={useAISettingsVersion()} />
}

function AISectionForm() {
  const isDemo = useDemoStore((s) => s.isDemo)
  const addToast = useUIStore((s) => s.addToast)
  const [synced, setSynced]       = useState(() => isAIKeySynced())
  const [keepInAccount, setKeepInAccount] = useState(() => isAIKeySynced() || !getGroqKey())
  const [busy, setBusy]           = useState(false)
  const [savedKey, setSavedKey]   = useState(() => getGroqKey() ?? '')
  const [apiKey, setApiKey]       = useState(() => getGroqKey() ?? '')
  const [showKey, setShowKey]     = useState(false)
  const [saved, setSaved]         = useState(false)
  const [testing, setTesting]     = useState(false)
  const [testStatus, setTestStatus] = useState<{ ok: boolean; text: string } | null>(null)
  const [aiEnabled, setAiEnabled] = useState(() => isAIEnabled())
  const [consented, setConsented] = useState(() => hasAIConsent())
  const [consentDate, setConsentDate] = useState(() => getAIConsentDate())
  const [maskContacts, setMaskContacts] = useState(() => getMaskContacts())
  const [model, setModel]         = useState(() => getGroqModel())

  async function handleSaveKey() {
    const trimmed = apiKey.trim()
    if (!trimmed || busy) return
    if (!isDemo && (keepInAccount || synced)) {
      setBusy(true)
      try {
        if (keepInAccount) await saveKeyToAccount(trimmed)
        else await removeKeyFromAccount()
        setSynced(keepInAccount)
      } catch (e: unknown) {
        addToast({ type: 'error', message: accountKeyError(e, keepInAccount) })
        // Turning sync off must not look done while the account still has the key
        if (!keepInAccount) return
        setKeepInAccount(synced)
      } finally {
        setBusy(false)
      }
    }
    localStorage.setItem('groq_api_key', trimmed)
    setSavedKey(trimmed)
    setApiKey(trimmed)
    setTestStatus(null)
    setSaved(true)
    setTimeout(() => setSaved(false), 2500)
  }

  async function handleClearKey() {
    if (busy) return
    if (synced && !isDemo) {
      setBusy(true)
      try {
        await removeKeyFromAccount()
        setSynced(false)
      } catch (e: unknown) {
        addToast({ type: 'error', message: accountKeyError(e, false) })
        return
      } finally {
        setBusy(false)
      }
    }
    clearGroqKey()
    setApiKey('')
    setSavedKey('')
    setSaved(false)
    setTestStatus(null)
  }

  async function handleTestKey() {
    const keyToTest = apiKey.trim()
    if (!keyToTest || testing) return
    setTesting(true)
    setTestStatus(null)
    try {
      const { model: usedModel, latencyMs } = await testGroqConnection(keyToTest)
      const label = GROQ_MODELS.find((m) => m.id === usedModel)?.label ?? usedModel
      setTestStatus({ ok: true, text: `Connected · ${label} (${latencyMs}ms)` })
    } catch (e: unknown) {
      setTestStatus({ ok: false, text: e instanceof Error ? e.message : 'Connection test failed.' })
    } finally {
      setTesting(false)
    }
  }

  function handleModelChange(id: string) {
    setModel(id)
    setGroqModel(id)
    void pushAIPreferences()
    setTestStatus(null)
  }

  function toggleAI() {
    const next = !aiEnabled
    setAiEnabled(next)
    localStorage.setItem('pencekeep_ai_enabled', String(next))
    void pushAIPreferences()
  }

  const configured = !!savedKey
  const hasUnsavedKeyChanges = apiKey.trim() !== savedKey || (configured && !isDemo && keepInAccount !== synced)

  return (
    <section className={`settingspage-settings-section ai-section ${aiEnabled ? 'ai-section-on' : 'ai-section-off'}`}>
      <div className="settings-section-header">
        <div style={{ flex: 1 }}>
          <h2 className="settings-section-title"><Sparkles size={16} /> AI Insights</h2>
          <p className="settings-section-desc">
            Powered by <strong style={{ color: 'var(--accent-teal)' }}>Groq</strong> (free tier, no credit card).
            Smart analysis, anomaly detection, goal planning, quick fill, and chat across the app.
          </p>
        </div>
        <button aria-pressed={Boolean(aiEnabled)} className={`ai-power-btn ${aiEnabled ? 'ai-power-on' : 'ai-power-off'}`} onClick={toggleAI}>
          <Power size={14} />
          <span>{aiEnabled ? 'ON' : 'OFF'}</span>
        </button>
      </div>

      <AnimatePresence mode="wait">
        {aiEnabled ? (
          <motion.div
            key="enabled"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2 }}
            style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
              <label className="settingspage-pf-label" htmlFor="groq-api-key-input">Groq API Key</label>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                {configured && (
                  <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 20, background: 'rgba(79, 169, 129,0.12)', color: 'var(--accent-teal)', fontWeight: 600 }}>
                    {hasUnsavedKeyChanges ? 'Unsaved changes' : '✓ Connected'}
                  </span>
                )}
                <span className={`ai-consent-pill ${consented ? 'ai-consent-pill-on' : 'ai-consent-pill-off'}`}>
                  {consented ? 'Consent granted' : 'Consent needed'}
                </span>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <div style={{ position: 'relative', flex: 1, minWidth: 200 }}>
                <input
                  id="groq-api-key-input"
                  type={showKey ? 'text' : 'password'}
                  className="settingspage-pf-input"
                  placeholder="gsk_…"
                  value={apiKey}
                  onChange={(e) => {
                    setApiKey(e.target.value)
                    if (testStatus) setTestStatus(null)
                  }}
                  style={{ paddingRight: 40 }}
                />
                <button type="button" aria-label={showKey ? 'Hide API key' : 'Show API key'} onClick={() => setShowKey((v) => !v)}
                  style={{ position: 'absolute', right: 2, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex', padding: 10 }}>
                  {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
              <button className="btn-primary"
                style={{ padding: '9px 16px', display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}
                onClick={() => void handleSaveKey()} disabled={busy || !apiKey.trim()}>
                {saved ? <><Check size={14} /> Saved!</> : 'Save key'}
              </button>
              <button
                type="button"
                className="btn-ghost ai-key-action-btn"
                onClick={handleTestKey}
                disabled={testing || !apiKey.trim()}
              >
                {testing ? <><span className="settingspage-auth-spinner" /> Testing…</> : 'Test key'}
              </button>
              {configured && (
                <button
                  type="button"
                  className="btn-ghost ai-key-action-btn ai-key-clear-btn"
                  onClick={() => void handleClearKey()}
                  disabled={busy}
                >
                  Clear key
                </button>
              )}
            </div>
            {testStatus && (
              <p className={`ai-test-status ${testStatus.ok ? 'ai-test-status-ok' : 'ai-test-status-err'}`} role="status">
                {testStatus.text}
              </p>
            )}
            <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: 0 }}>
              Free key at <strong>console.groq.com</strong> → API Keys → Create API key. Never share it with anyone.
            </p>
            {!isDemo && (
              <label className="ai-privacy-mask ai-key-sync">
                <input
                  type="checkbox"
                  checked={keepInAccount}
                  disabled={busy}
                  onChange={(e) => setKeepInAccount(e.target.checked)}
                />
                <span>
                  <strong>Keep this key in my account</strong> so AI works on every device you sign in to.
                  It is stored encrypted, and only your sign-in can read it back through the app. Your model,
                  consent and name masking choices come along. Turn it off to keep the key in this browser only.
                  {keepInAccount !== synced && configured ? ' Press "Save key" to apply.' : ''}
                </span>
              </label>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginTop: 4 }}>
              <label className="settingspage-pf-label">AI model</label>
              <select aria-label="AI model" className="settingspage-pf-select" value={model} onChange={(e) => handleModelChange(e.target.value)}>
                {GROQ_MODELS.map((m) => (
                  <option key={m.id} value={m.id}>{m.label}</option>
                ))}
              </select>
              <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: 0 }}>
                {GROQ_MODELS.find((m) => m.id === model)?.description}
                {' '}Groq occasionally retires free-tier models. If a feature starts erroring, try switching here.
              </p>
            </div>

            {!consented ? (
              <div style={{ marginTop: 6 }}>
                <AIConsentCard
                  compact
                  onConsentGranted={() => {
                    setConsented(true)
                    setConsentDate(getAIConsentDate())
                    setMaskContacts(getMaskContacts())
                  }}
                />
              </div>
            ) : (
              <div className="ai-privacy-footer">
                <div className="ai-privacy-footer-left">
                  <span className="ai-privacy-note">
                    Profile data (name, email, avatar, IDs) is never sent to Groq.
                    {consentDate ? ` Consented ${new Date(consentDate).toLocaleDateString('en-GB')}.` : ''}
                  </span>
                  <label className="ai-privacy-mask">
                    <input
                      type="checkbox"
                      checked={maskContacts}
                      onChange={(e) => {
                        setMaskContacts(e.target.checked)
                        persistMaskContacts(e.target.checked)
                        void pushAIPreferences()
                      }}
                    />
                    Mask contact &amp; household names
                  </label>
                </div>
                <button
                  type="button"
                  className="btn-ghost ai-key-action-btn ai-key-clear-btn"
                  onClick={() => {
                    revokeAIConsent()
                    void pushAIPreferences()
                    setConsented(false)
                    setConsentDate(null)
                  }}
                >
                  Revoke consent
                </button>
              </div>
            )}
          </motion.div>
        ) : (
          <motion.div
            key="disabled"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            style={{ padding: '16px', borderRadius: 10, background: 'var(--bg-card)', border: '1px solid var(--border)', textAlign: 'center' }}
          >
            <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: 0 }}>
              Turn on AI Insights to access smart spending analysis and the chat assistant on the Analytics page.
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  )
}

// ── Notifications ────────────────────────────────────────────────────────────
type NotifyKey = 'notify_budget_alerts' | 'notify_weekly_digest' | 'notify_monthly_digest' | 'notify_year_end' | 'email_hide_amounts'
const NOTIFY_ROWS: { key: NotifyKey; label: string; desc: string }[] = [
  { key: 'notify_budget_alerts',  label: 'Budget exceeded',  desc: 'Email when a category goes over its monthly budget.' },
  { key: 'notify_weekly_digest',  label: 'Weekly summary',   desc: 'Mondays, only after a week with enough entries. Skipped when a monthly or year-end summary is close.' },
  { key: 'notify_monthly_digest', label: 'Monthly summary',  desc: 'On the 2nd: totals, top categories and budgets for the month before.' },
  { key: 'notify_year_end',       label: 'Year-end summary', desc: 'On 3 January: your whole year, with December included.' },
  { key: 'email_hide_amounts',    label: 'Hide amounts',     desc: 'Emails show percentages and category names, but no money amounts.' },
]

function NotificationsSection() {
  const { profile, setProfile } = useAuthStore()
  const isDemo = useDemoStore((s) => s.isDemo)
  const addToast = useUIStore((s) => s.addToast)
  const [saving, setSaving] = useState<NotifyKey | null>(null)
  // The last two are missing on databases without migration 039
  const isOn = (key: NotifyKey) => profile?.[key] ?? key !== 'email_hide_amounts'

  async function toggle(key: NotifyKey) {
    if (isDemo || !profile) return
    setSaving(key)
    const { data, error } = await supabase
      .from('profiles')
      .update({ [key]: !isOn(key) })
      .eq('id', profile.id)
      .select()
      .single()
    setSaving(null)
    if (error) {
      addToast({ type: 'error', message: error.message })
    } else {
      setProfile(data)
    }
  }

  return (
    // Emails link to /settings#emails
    <section className="settingspage-settings-section settingspage-emails" id="emails">
      <h2 className="settings-section-title"><Bell size={16} /> Emails</h2>
      <p className="settings-section-desc">Sent to your account email.</p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 14 }}>
        {NOTIFY_ROWS.map((row) => {
          const enabled = isOn(row.key)
          return (
            <div key={row.key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{row.label}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{row.desc}</div>
              </div>
              <button
                aria-label={row.label}
                aria-pressed={enabled}
                className={`ai-power-btn ${enabled ? 'ai-power-on' : 'ai-power-off'}`}
                onClick={() => toggle(row.key)}
                disabled={saving === row.key || isDemo}
              >
                <Power size={14} />
                <span>{enabled ? 'ON' : 'OFF'}</span>
              </button>
            </div>
          )
        })}
      </div>
    </section>
  )
}

// ── Transaction Tracking Mode ───────────────────────────────────────────────
const TRACKING_MODES: { value: 'both' | 'expenses_only'; label: string; desc: string }[] = [
  { value: 'both',          label: 'Both income & expenses', desc: 'Track money coming in and going out (the default).' },
  { value: 'expenses_only', label: 'Expenses only',          desc: 'No income to track? Hide income entry, summaries and charts app-wide.' },
]

function TrackingModeSection() {
  const { profile, setProfile } = useAuthStore()
  const isDemo = useDemoStore((s) => s.isDemo)
  const addToast = useUIStore((s) => s.addToast)
  const [saving, setSaving] = useState(false)
  const [pendingSwitch, setPendingSwitch] = useState(false)
  // All-time, not the filtered/current-month view — this is checking whether
  // *any* income exists anywhere in the account, not just this month's.
  const { data: transactions = [] } = useExpenses({ from: '2000-01-01', to: toISODateString(new Date()) })

  const currentMode = profile?.transaction_mode ?? 'both'
  const incomeCount = transactions.filter((t) => t.type === 'Income').length

  async function applyMode(mode: 'both' | 'expenses_only') {
    if (isDemo || !profile) return
    setSaving(true)
    const { data, error } = await supabase
      .from('profiles')
      .update({ transaction_mode: mode })
      .eq('id', profile.id)
      .select()
      .single()
    setSaving(false)
    setPendingSwitch(false)
    if (error) {
      addToast({ type: 'error', message: error.message })
    } else {
      setProfile(data)
      addToast({ type: 'success', message: mode === 'expenses_only' ? 'Now tracking expenses only.' : 'Now tracking income & expenses.' })
    }
  }

  function handlePick(mode: 'both' | 'expenses_only') {
    if (mode === currentMode || saving) return
    // Existing income data is never hidden or deleted by switching — just
    // warn, since summaries/charts will stop showing it going forward.
    if (mode === 'expenses_only' && incomeCount > 0) {
      setPendingSwitch(true)
      return
    }
    applyMode(mode)
  }

  return (
    <section className="settingspage-settings-section">
      <h2 className="settings-section-title">📊 Transaction tracking</h2>
      <p className="settings-section-desc">Students or anyone with no income to log can hide income entirely.</p>

      <div className="tracking-mode-toggle">
        {TRACKING_MODES.map((m) => (
          <button
            key={m.value}
            type="button"
            aria-pressed={currentMode === m.value} className={cn('tracking-mode-btn', currentMode === m.value && 'tracking-mode-btn-active')}
            onClick={() => handlePick(m.value)}
            disabled={saving || isDemo}
          >
            <span className="tracking-mode-label">{m.label}</span>
            <span className="tracking-mode-desc">{m.desc}</span>
          </button>
        ))}
      </div>

      <AnimatePresence>
        {pendingSwitch && (
          <motion.div
            className="tracking-mode-warn"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
          >
            <p className="tracking-mode-warn-text">
              You have <strong>{incomeCount}</strong> income transaction{incomeCount !== 1 ? 's' : ''}, and
              they&apos;ll stay in your data but won&apos;t appear in summaries or charts. Switch anyway?
            </p>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn-ghost" onClick={() => setPendingSwitch(false)}>Never mind</button>
              <button
                type="button"
                className="btn-primary"
                style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 110, justifyContent: 'center' }}
                onClick={() => applyMode('expenses_only')}
                disabled={saving}
              >
                {saving ? <span className="settingspage-auth-spinner" /> : 'Switch anyway'}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  )
}

// ── Danger Zone ───────────────────────────────────────────────────────────────

function DangerSection() {
  const [unlocked, setUnlocked]     = useState(false)
  const [step, setStep]             = useState<'idle' | 'confirm' | 'typing'>('idle')
  const [confirmText, setConfirmText] = useState('')
  const [deleting, setDeleting]     = useState(false)
  const [activeOp, setActiveOp]     = useState<string | null>(null)
  const { profile }                 = useAuthStore()
  const userId                      = useAuthStore((s) => s.user?.id)
  const { data: transactions = [] } = useExpenses({ from: null, to: null })   // all-time for export count (incl. future-dated event bookings)
  const { data: persons = [] } = usePersons()
  const { data: investments = [] } = useInvestments()
  const { data: events = [] } = useEvents()
  const { data: budgets = [] } = useBudgets()
  const { data: recurringRules = [] } = useRecurringRules()
  const { data: balanceEntries } = useBalanceEntries()
  const { data: balanceMethods } = useBalanceMethodEntries()
  const { rows: savings } = useGoals()
  const confirm                     = useConfirmStore((s) => s.confirm)
  const addToast                    = useUIStore((s) => s.addToast)
  const qc                          = useQueryClient()

  async function handleDeleteLogs(type: 'expenses' | 'lent' | 'debt' | 'investments') {
    const labels = {
      expenses:    'Delete all expense logs',
      lent:        'Delete all lent entries',
      debt:        'Delete all debt entries',
      investments: 'Delete all investment data',
    }
    const ok = await confirm({
      title: labels[type],
      description: 'This will permanently delete the selected data. This action cannot be undone.',
      itemName: labels[type],
    })
    if (!ok) return

    setActiveOp(type)
    try {
      if (type === 'expenses') {
        const { error } = await supabase.from('transactions').delete().eq('user_id', userId!)
        if (error) throw error
        await qc.invalidateQueries({ queryKey: ['expenses'] })
      } else if (type === 'lent') {
        const { error: payErr } = await supabase.from('ledger_payments').delete().eq('user_id', userId!).eq('ledger_type', 'Lent')
        if (payErr) throw payErr
        const { error } = await supabase.from('person_ledger').delete().eq('user_id', userId!).eq('ledger_type', 'Lent')
        if (error) throw error
        await qc.invalidateQueries({ queryKey: ['persons'] })
        await qc.invalidateQueries({ queryKey: ['person'] })
      } else if (type === 'debt') {
        const { error: payErr } = await supabase.from('ledger_payments').delete().eq('user_id', userId!).eq('ledger_type', 'Debt')
        if (payErr) throw payErr
        const { error } = await supabase.from('person_ledger').delete().eq('user_id', userId!).eq('ledger_type', 'Debt')
        if (error) throw error
        await qc.invalidateQueries({ queryKey: ['persons'] })
        await qc.invalidateQueries({ queryKey: ['person'] })
      } else if (type === 'investments') {
        const { error } = await supabase.from('investments').delete().eq('user_id', userId!)
        if (error) throw error
        await qc.invalidateQueries({ queryKey: ['investments'] })
      }
      addToast({ type: 'success', message: 'Data deleted successfully.' })
    } catch {
      addToast({ type: 'error', message: 'Delete failed. Please try again.' })
    } finally {
      setActiveOp(null)
      setUnlocked(false)
    }
  }

  async function handleDeleteAccount() {
    if (confirmText !== 'DELETE') return
    setDeleting(true)
    try {
      const { error } = await supabase
        .from('profiles')
        .update({ deleted_at: new Date().toISOString() })
        .eq('id', profile!.id)
      if (error) throw error
      // Don't keep the AI key through the 30-day window. The purge removes it if this fails.
      if (isAIKeySynced()) await removeKeyFromAccount().catch(() => {})
      clearLocalUserData()
      qc.clear()
      addToast({ type: 'info', message: 'Account scheduled for deletion. Sign in within 30 days to restore it, or to delete it right away.', duration: 12000 })
      await supabase.auth.signOut()
    } catch {
      addToast({ type: 'error', message: 'Account deletion failed. Please try again.' })
      setDeleting(false)
    }
  }

  const DATA_ACTIONS = [
    { key: 'expenses',    label: 'Delete expense logs',    desc: 'All transactions' },
    { key: 'lent',        label: 'Delete lent entries',    desc: 'Money you gave out' },
    { key: 'debt',        label: 'Delete debt entries',    desc: 'Money you owe' },
    { key: 'investments', label: 'Delete investment data', desc: 'Portfolio + payments + returns' },
  ] as const

  return (
    <section className={`settingspage-settings-section settings-danger-section ${unlocked ? 'danger-unlocked' : ''}`}>
      {/* Header with unlock toggle */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, flexWrap: 'wrap', gap: 12 }}>
        {/* Red icon, primary text: --accent-red text is 4.25:1 on the card (AA needs 4.5) */}
        <h2 className="settings-section-title" style={{ margin: 0 }}>
          <AlertTriangle size={16} style={{ color: 'var(--accent-red)' }} /> Danger Zone
        </h2>
        <button
          aria-pressed={Boolean(unlocked)} className={`danger-unlock-btn ${unlocked ? 'danger-unlock-on' : 'danger-unlock-off'}`}
          onClick={() => setUnlocked((v) => !v)}
        >
          {unlocked ? <><Unlock size={13} /> Unlocked</> : <><Lock size={13} /> Locked</>}
        </button>
      </div>

      {!unlocked && (
        <p className="settings-section-desc" style={{ marginBottom: 16 }}>
          Toggle the lock to enable data deletion. Each action asks for confirmation twice.
        </p>
      )}

      {/* Data deletion buttons */}
      <div className="danger-actions-grid">
        {DATA_ACTIONS.map(({ key, label, desc }) => (
          <button
            key={key}
            className="danger-data-btn"
            disabled={!unlocked || activeOp !== null}
            onClick={() => handleDeleteLogs(key)}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {activeOp === key ? <span className="settingspage-auth-spinner" style={{ borderTopColor: 'var(--accent-red)', borderColor: 'rgba(194, 91, 85,0.3)' }} /> : <Trash2 size={14} />}
              <span style={{ fontWeight: 600, fontSize: 13 }}>{label}</span>
            </div>
            <span style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>{desc}</span>
          </button>
        ))}
      </div>

      <div className="danger-section-divider" />

      {/* Account deletion */}
      <AnimatePresence mode="wait">
        {step === 'idle' && (
          <motion.div key="idle" variants={fadeUp} initial="initial" animate="animate">
            <p className="settings-section-desc" style={{ marginBottom: 12 }}>
              Your account is kept for 30 days in case you change your mind, then everything is removed. To delete it right away, sign in again afterwards and choose Delete permanently now.
            </p>
            <button
              className="danger-btn"
              onClick={() => setStep('confirm')}
              disabled={!unlocked}
              style={{ opacity: unlocked ? 1 : 0.4, cursor: unlocked ? 'pointer' : 'not-allowed' }}
            >
              Delete my account
            </button>
            {!unlocked && (
              <p style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 6 }}>
                Unlock the toggle above to enable account deletion.
              </p>
            )}
          </motion.div>
        )}

        {step === 'confirm' && (
          <motion.div key="confirm" className="danger-confirm-card" variants={fadeUp} initial="initial" animate="animate">
            <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginBottom: 16 }}>
              Before you go: you have <strong style={{ color: 'var(--text-primary)' }}>{transactions.length} transactions</strong>. Export your data first?
            </p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
              <button
                className="export-btn"
                onClick={() => exportFullExcel(
                  transactions,
                  persons,
                  persons.flatMap((p) => p.ledgers ?? []),
                  persons.flatMap((p) => p.payments ?? []),
                  investments,
                  'pencekeep-full-export',
                  events,
                  budgets,
                  recurringRules,
                  balanceEntries ?? [],
                  balanceMethods ?? [],
                  savings,
                )}
              >
                <Download size={13} /> Export Full Backup (Excel)
              </button>
              <button className="export-btn export-btn-secondary" onClick={() => exportTransactionsCSV(transactions)}>
                <Download size={13} /> Export CSV
              </button>
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button className="danger-btn" onClick={() => setStep('typing')}>Continue to delete</button>
              <button className="btn-ghost" onClick={() => setStep('idle')}>Cancel</button>
            </div>
          </motion.div>
        )}

        {step === 'typing' && (
          <motion.div key="typing" className="danger-confirm-card" variants={fadeUp} initial="initial" animate="animate">
            <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginBottom: 12 }}>
              Type <strong style={{ color: 'var(--accent-red)' }}>DELETE</strong> to confirm account deletion.
            </p>
            <input
              type="text"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder="Type DELETE"
              className="settingspage-pf-input"
              style={{ marginBottom: 12 }}
              autoFocus
            />
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                className="danger-btn"
                disabled={confirmText !== 'DELETE' || deleting}
                onClick={handleDeleteAccount}
                style={{ opacity: confirmText !== 'DELETE' ? 0.4 : 1 }}
              >
                {deleting ? <span className="settingspage-auth-spinner" /> : 'Delete account'}
              </button>
              <button className="btn-ghost" onClick={() => { setStep('idle'); setConfirmText('') }}>Cancel</button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  )
}

// ── Main Settings Page ────────────────────────────────────────────────────────

export default function SettingsPage() {
  const isDemo = useDemoStore((s) => s.isDemo)
  const navigate = useNavigate()

  return (
    <motion.div
      variants={staggerContainer}
      initial="initial"
      animate="animate"
      className="settings-page"
    >
      <motion.div variants={staggerItem} style={{ marginBottom: 28 }}>
        <h1 className="page-title">Settings</h1>
        <p className="settingspage-page-subtitle">Budget limits, data export, and account management</p>
      </motion.div>

      {isDemo && (
        <motion.div className="settingspage-demo-notice" variants={staggerItem}>
          Settings are read-only in demo mode.
        </motion.div>
      )}

      {/* Data Preferences card */}
      <motion.div variants={staggerItem}>
        <section className="settingspage-settings-section" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 260px', minWidth: 0 }}>
            <h2 className="settings-section-title">⚙️ Data Preferences</h2>
            <p className="settings-section-desc">
              Manage your categories (main groups & sub-categories), payment methods, and bank accounts.
            </p>
          </div>
          <button
            className="btn-ghost"
            style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}
            onClick={() => navigate({ to: '/settings/data' })}
          >
            Manage →
          </button>
        </section>
      </motion.div>

      {/* Recurring transactions card */}
      <motion.div variants={staggerItem}>
        <section className="settingspage-settings-section" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 260px', minWidth: 0 }}>
            <h2 className="settings-section-title">🔁 Recurring transactions</h2>
            <p className="settings-section-desc">
              Bills and income that repeat on a schedule (rent, subscriptions, salary).
            </p>
          </div>
          <button
            className="btn-ghost"
            style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}
            onClick={() => navigate({ to: '/settings/recurring' })}
          >
            Manage →
          </button>
        </section>
      </motion.div>

      <motion.div variants={staggerItem}><TrackingModeSection /></motion.div>
      <motion.div variants={staggerItem}><BudgetSection /></motion.div>
      <motion.div variants={staggerItem}><AISection /></motion.div>
      <motion.div variants={staggerItem}><NotificationsSection /></motion.div>
      <motion.div variants={staggerItem}><ExportSection /></motion.div>
      <motion.div variants={staggerItem}><ImportSection /></motion.div>
      {!isDemo && (
        <>
          <motion.div variants={staggerItem}>
            <hr className="settings-divider" />
          </motion.div>
          <motion.div variants={staggerItem}><DangerSection /></motion.div>
        </>
      )}

    </motion.div>
  )
}

