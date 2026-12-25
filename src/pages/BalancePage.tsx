import { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import {
  ArrowDownLeft, ArrowRightLeft, ArrowUpRight, Flag, Home, PiggyBank, Plus, RefreshCw, TrendingUp, Users, Wallet,
} from 'lucide-react'
import AnimatedNumber from '@/components/common/AnimatedNumber'
import BalanceForm, { type BalanceFormMode } from '@/components/balance/BalanceForm'
import GoalsCard from '@/components/balance/GoalsCard'
import MethodSplitCard from '@/components/balance/MethodSplitCard'
import NetWorthCard from '@/components/balance/NetWorthCard'
import DeleteButton from '@/components/common/DeleteButton'
import EmptyState from '@/components/common/EmptyState'
import ErrorBanner from '@/components/common/ErrorBanner'
import ExpenseForm from '@/components/expenses/ExpenseForm'
import { useBalance, useDeleteBalanceEntries, useSaveBalanceSettings } from '@/hooks/useBalance'
import { useGoals } from '@/hooks/useGoals'
import { fadeUp } from '@/lib/animations'
import type { BalanceRow } from '@/lib/balance'
import { cn, formatCurrency, formatDate, formatDateLabel, round2 } from '@/lib/utils'
import { useConfirmStore } from '@/stores/confirmStore'
import type { BalanceSettings } from '@/types/balance.types'
import './BalancePage.css'

const PAGE_SIZE = 30

const ICONS: Record<BalanceRow['kind'], typeof Wallet> = {
  start: Flag, set: RefreshCw, add: PiggyBank, move: ArrowRightLeft, expense: ArrowUpRight, income: ArrowDownLeft,
  household: Home, ledger: Users, investment: TrendingUp,
}

const SWITCHES: { key: keyof BalanceSettings; label: string; desc: string }[] = [
  { key: 'includeLedger', label: 'Lent and debt', desc: 'Money you lend or borrow, and what is paid back.' },
  { key: 'includeInvestments', label: 'Investments', desc: 'Money you invest, and the returns.' },
]

function signed(amount: number) {
  if (amount === 0) return formatCurrency(0)
  return `${amount > 0 ? '+' : '−'}${formatCurrency(Math.abs(amount))}`
}

export default function BalancePage() {
  const { summary, split, entries, methodEntries, preview, settings, tracking, available, isLoading, isError, refetch } = useBalance({ loadAll: true })
  const goalsQ = useGoals()
  const goals = goalsQ.summary
  const setAside = goals?.setAside ?? 0
  const free = summary ? round2(summary.balance - setAside) : null
  const { mutate: remove } = useDeleteBalanceEntries()
  const { mutateAsync: saveSettings, isPending: savingSettings } = useSaveBalanceSettings()
  const confirm = useConfirmStore((s) => s.confirm)

  const [form, setForm] = useState<BalanceFormMode | null>(null)
  const [incomeOpen, setIncomeOpen] = useState(false)
  const [ownOnly, setOwnOnly] = useState(false)
  const [limit, setLimit] = useState(PAGE_SIZE)
  const [pending, setPending] = useState<keyof BalanceSettings | null>(null)

  const rows = useMemo(
    () => (summary?.history ?? []).filter((r) => !ownOnly || r.entry || r.move),
    [summary, ownOnly],
  )
  const nextSettings = pending ? { ...settings, [pending]: !settings[pending] } : null
  const nextTotal = nextSettings ? preview(nextSettings)?.balance ?? null : null

  async function applySwitch() {
    if (!nextSettings) return
    try {
      await saveSettings(nextSettings)
      setPending(null)
    } catch {
      // useSaveBalanceSettings shows the error
    }
  }

  async function stopTracking() {
    const ok = await confirm({
      title: 'Stop tracking your balance?',
      description: 'This removes your balance, the money you added, your updates and the amounts per method. Expenses, income, goals and everything else stay as they are.',
      confirmLabel: 'Stop tracking',
      undoable: true,
    })
    if (ok) remove({ entries, methodEntries, message: 'Balance tracking stopped' })
  }

  const setsCount = entries.filter((e) => e.kind === 'set').length

  return (
    <motion.div variants={fadeUp} initial="initial" animate="animate" className="bal-page">
      <div className="bal-header">
        <h1 className="page-title">Balance</h1>
        <p className="page-subtitle">What you have right now, worked out from your entries</p>
      </div>

      {(isError || goalsQ.isError) && <ErrorBanner onRetry={() => { refetch(); if (goalsQ.isError) void goalsQ.refetch() }} />}
      {isLoading && <div className="bal-skeleton" role="status" aria-label="Loading your balance" />}

      {!isLoading && !isError && !available && (
        <EmptyState
          icon={<Wallet size={40} />}
          title="Not available yet"
          description="This feature needs a database update (migration 034)."
        />
      )}

      {!isLoading && !isError && available && !tracking && (
        <EmptyState
          icon={<Wallet size={40} />}
          title="See what you have left"
          description="Enter what you have today. Every expense and income after that updates it for you."
          action={
            <button type="button" className="btn-primary" onClick={() => setForm('start')}>Set your balance</button>
          }
        />
      )}

      {summary && (
        <>
          <section className="bal-hero">
            <p className="bal-hero-label">Total balance</p>
            <p className={cn('bal-hero-value', summary.balance < 0 && 'bal-negative')}>
              <AnimatedNumber value={summary.balance} />
            </p>
            <p className="bal-hero-sub">
              Since {formatDate(summary.setOn)}: {formatCurrency(summary.moneyIn)} in, {formatCurrency(summary.moneyOut)} out
            </p>
            {summary.balance < 0 && (
              <p className="bal-hero-sub">Below zero usually means some money was not entered. Update your balance to correct it.</p>
            )}
            {setAside > 0 && free !== null && (
              <p className="bal-free">
                {free < 0
                  ? <>Your goals hold <strong className="bal-negative">{formatCurrency(-free)}</strong> more than you have.</>
                  : <>Free to spend: <strong>{formatCurrency(free)}</strong> <span>({formatCurrency(setAside)} set aside for goals)</span></>}
              </p>
            )}
            <div className="bal-hero-actions">
              <button type="button" className="btn-primary" onClick={() => setForm('add')}><Plus size={15} /> Add money</button>
              <button type="button" className="btn-ghost" onClick={() => setForm('set')}><RefreshCw size={14} /> Update balance</button>
            </div>
          </section>

          {split && <MethodSplitCard split={split} methodEntries={methodEntries} />}
          {goals && <GoalsCard goals={goals} free={free} />}
          <NetWorthCard balance={summary.balance} settings={settings} />

          <section className="bal-card">
            <h2 className="bal-card-title">What counts</h2>
            <p className="bal-card-desc">
              Expenses, income and what you pay in a household always count. Turn these off if that money comes from savings you do not track here.
            </p>
            {SWITCHES.map(({ key, label, desc }) => (
              <div key={key} className="bal-switch-row">
                <div>
                  <p className="bal-switch-label" id={`bal-switch-${key}`}>{label}</p>
                  <p className="bal-switch-desc">{desc}</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings[key]}
                  aria-labelledby={`bal-switch-${key}`}
                  className={cn('bal-switch', settings[key] && 'bal-switch-on')}
                  disabled={savingSettings}
                  onClick={() => setPending(pending === key ? null : key)}
                >
                  <span className="bal-switch-knob" />
                </button>
                {pending === key && nextTotal !== null && (
                  <motion.div className="bal-preview" variants={fadeUp} initial="initial" animate="animate">
                    <p>
                      {nextTotal === summary.balance
                        ? <>Your total stays at <strong>{formatCurrency(nextTotal)}</strong>.</>
                        : <>Your total changes from <strong>{formatCurrency(summary.balance)}</strong> to <strong>{formatCurrency(nextTotal)}</strong>.</>}
                    </p>
                    <div className="bal-preview-actions">
                      <button type="button" className="btn-ghost" onClick={() => setPending(null)}>Cancel</button>
                      <button type="button" className="btn-primary" disabled={savingSettings} onClick={applySwitch}>
                        Turn {settings[key] ? 'off' : 'on'}
                      </button>
                    </div>
                  </motion.div>
                )}
              </div>
            ))}
          </section>

          <section className="bal-card">
            <div className="bal-history-head">
              <h2 className="bal-card-title">History</h2>
              <div className="bal-filter" role="group" aria-label="Filter history">
                {[false, true].map((own) => (
                  <button
                    key={String(own)}
                    type="button"
                    aria-pressed={ownOnly === own}
                    className={cn('bal-filter-btn', ownOnly === own && 'bal-filter-btn-active')}
                    onClick={() => { setOwnOnly(own); setLimit(PAGE_SIZE) }}
                  >
                    {own ? 'Added and updated' : 'Everything'}
                  </button>
                ))}
              </div>
            </div>
            <ul className="bal-list">
              {rows.slice(0, limit).map((r) => {
                const Icon = ICONS[r.kind]
                // The only starting point can't be deleted on its own; that is "Stop tracking"
                const canDelete = r.entry && (r.entry.kind === 'add' || setsCount > 1)
                return (
                  <li key={r.key} className="bal-row">
                    <span className="bal-row-icon"><Icon size={15} /></span>
                    <span className="bal-row-main">
                      <span className="bal-row-label">{r.label}</span>
                      <span className="bal-row-date">{formatDateLabel(r.date)}</span>
                    </span>
                    <span className="bal-row-nums">
                      <span className={cn('bal-row-change', r.kind !== 'start' && r.change > 0 && 'bal-positive', r.change < 0 && 'bal-negative')}>
                        {r.kind === 'start' ? formatCurrency(r.change) : r.move ? formatCurrency(r.move.amount) : signed(r.change)}
                      </span>
                      <span className="bal-row-after">{formatCurrency(r.after)}</span>
                    </span>
                    {canDelete && (
                      <DeleteButton
                        title={r.kind === 'add' ? 'Remove this money?' : 'Remove this update?'}
                        description="Your balance will be worked out again without it."
                        itemName={`${r.label}, ${formatCurrency(r.entry!.amount)}`}
                        undoable
                        onConfirm={() => remove({ entries: [r.entry!], message: 'Entry removed' })}
                      />
                    )}
                    {r.move && (
                      <DeleteButton
                        title="Remove this move?"
                        description="The money goes back to where it was. If you saved a fee, it stays in your expenses."
                        itemName={`${r.label}, ${formatCurrency(r.move.amount)}`}
                        undoable
                        onConfirm={() => remove({ methodEntries: [r.move!], message: 'Move removed' })}
                      />
                    )}
                  </li>
                )
              })}
            </ul>
            {rows.length > limit && (
              <button type="button" className="btn-ghost bal-more" onClick={() => setLimit(limit + PAGE_SIZE)}>
                Show more ({rows.length - limit} left)
              </button>
            )}
          </section>

          <button type="button" className="bal-stop" onClick={stopTracking}>Stop tracking my balance</button>
        </>
      )}

      {/* Goals work without a balance too, only without "Free to spend" */}
      {!isLoading && !summary && goals && <GoalsCard goals={goals} free={null} />}

      {form && (
        <BalanceForm
          mode={form}
          summary={summary}
          askMethod={!!split && split.methods.length > 0}
          onClose={() => setForm(null)}
          onIncome={() => { setForm(null); setIncomeOpen(true) }}
        />
      )}
      {incomeOpen && <ExpenseForm defaultType="Income" onClose={() => setIncomeOpen(false)} />}
    </motion.div>
  )
}
