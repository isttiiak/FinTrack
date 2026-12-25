import { motion } from 'framer-motion'
import { AlertTriangle, ArrowRight, CheckCircle2 } from 'lucide-react'
import AnimatedNumber from '@/components/common/AnimatedNumber'
import {
  describeEventTimeline,
  formatBudgetPct,
  getEventBudgetAlertLevel,
  type EventBurnMetrics,
  type EventSummary,
} from '@/lib/events'
import { formatCurrency, formatDate, formatDateShort } from '@/lib/utils'
import { staggerContainer, staggerItem } from '@/lib/animations'
import type { FinEvent } from '@/types/event.types'
import type { Transaction } from '@/types/expense.types'
import EventCategoryBars from './EventCategoryBars'

interface EventOverviewTabProps {
  event: FinEvent
  summary: EventSummary
  burn: EventBurnMetrics
  transactions: Transaction[]
  eventColor: string
  todayIso: string
  onSetBudget: () => void
  onMarkPast: () => void
  onEditTxn: (txn: Transaction) => void
  onOpenCategory: (name: string) => void
  onSeeTransactions: () => void
  onSeeInsights: () => void
  onSeeContributions: () => void
}

interface Tile { label: string; value: string; detail: string }

function buildTiles(event: FinEvent, summary: EventSummary, burn: EventBurnMetrics, txns: Transaction[], todayIso: string): Tile[] {
  const timeline = describeEventTimeline(event, todayIso)
  const tiles: Tile[] = [{ label: 'Timeline', value: timeline.value, detail: timeline.detail }]

  if (burn.phase === 'upcoming') {
    tiles.push({ label: 'Paid in advance', value: formatCurrency(summary.totalSpent), detail: 'Before the event starts' })
  } else {
    tiles.push({
      label: 'Average per day',
      value: formatCurrency(burn.avgPerDay),
      detail: burn.spentBefore > 0
        ? 'Early payments left out'
        : `Over ${burn.elapsedDays} ${burn.elapsedDays === 1 ? 'day' : 'days'}`,
    })
  }

  if (burn.safeDailyBudget != null) {
    tiles.push({
      label: 'You can spend',
      value: `${formatCurrency(burn.safeDailyBudget)} a day`,
      detail: burn.phase === 'upcoming' ? 'To stay in budget' : `For the ${burn.remainingDays} ${burn.remainingDays === 1 ? 'day' : 'days'} left`,
    })
  } else {
    const biggest = txns
      .filter((t) => t.type === 'Expense')
      .reduce<Transaction | null>((max, t) => (!max || Number(t.amount) > Number(max.amount) ? t : max), null)
    if (biggest) {
      tiles.push({
        label: 'Biggest expense',
        value: formatCurrency(Number(biggest.amount)),
        detail: biggest.description || biggest.category?.name || formatDate(biggest.txn_date),
      })
    }
  }
  return tiles
}

export default function EventOverviewTab({
  event, summary, burn, transactions, eventColor, todayIso,
  onSetBudget, onMarkPast, onEditTxn, onOpenCategory, onSeeTransactions, onSeeInsights, onSeeContributions,
}: EventOverviewTabProps) {
  const level = getEventBudgetAlertLevel(summary)
  const left = summary.budgetRemaining
  const tiles = buildTiles(event, summary, burn, transactions, todayIso)
  const latest = [...transactions]
    .sort((a, b) => b.txn_date.localeCompare(a.txn_date) || b.created_at.localeCompare(a.created_at))
    .slice(0, 5)

  return (
    <motion.div className="edp-stack" variants={staggerContainer} initial="initial" animate="animate">
      {burn.phase === 'overdue' && event.end_date && (
        <motion.div className="edp-notice" variants={staggerItem}>
          <span>This event ended on {formatDate(event.end_date)} but is still marked as ongoing.</span>
          <button type="button" className="edp-btn" onClick={onMarkPast}>
            <CheckCircle2 size={14} /> Mark as past
          </button>
        </motion.div>
      )}

      <motion.section className="edp-card" variants={staggerItem} aria-label="Budget">
        <div className="edp-money-top">
          <div>
            <div className="edp-label">Total spent</div>
            <AnimatedNumber value={summary.totalSpent} className="edp-hero-amount" />
            <div className="edp-detail">
              {summary.expenseCount} {summary.expenseCount === 1 ? 'expense' : 'expenses'}
              {summary.expenseCount > 1 ? `, ${formatCurrency(summary.avgExpense)} on average` : ''}
            </div>
          </div>
          {left != null ? (
            <div className="edp-money-side">
              <div className="edp-label">Budget</div>
              <div className="edp-side-amount">{formatCurrency(Number(event.budget))}</div>
            </div>
          ) : (
            <button type="button" className="edp-btn" onClick={onSetBudget}>Set a budget</button>
          )}
        </div>

        {left != null && (
          <>
            <div
              className="edp-meter"
              role="progressbar"
              aria-label="Budget used"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.min(100, Math.floor(summary.budgetUsedPct ?? 0))}
              aria-valuetext={`${formatBudgetPct(summary)} used`}
            >
              <div
                className="edp-meter-fill"
                style={{
                  width: `${Math.min(100, summary.budgetUsedPct ?? 0)}%`,
                  backgroundColor: summary.isOverBudget ? 'var(--accent-coral)' : level === 'ok' ? eventColor : 'var(--accent-gold)',
                }}
              />
            </div>
            <div className="edp-meter-row">
              <span className={`edp-meter-status edp-meter-${summary.isOverBudget ? 'over' : level}`}>
                {level !== 'ok' && <AlertTriangle size={14} />}
                {summary.isOverBudget
                  ? `Over budget by ${formatCurrency(Math.abs(left))}`
                  : level === 'exceeded'
                    ? 'The whole budget is used'
                    : level === 'warning'
                      ? `Close to the budget, ${formatCurrency(left)} left`
                      : `${formatCurrency(left)} left`}
              </span>
              <span className="edp-detail">{formatBudgetPct(summary)} used</span>
            </div>
          </>
        )}

        {summary.totalIncome > 0 && (
          <button type="button" className="edp-cost-line" onClick={onSeeContributions}>
            <span>
              {formatCurrency(summary.totalIncome)} contributed.{' '}
              <strong>
                {summary.netSpent < 0
                  ? `${formatCurrency(Math.abs(summary.netSpent))} left over`
                  : `Your cost is ${formatCurrency(summary.netSpent)}`}
              </strong>
            </span>
            <ArrowRight size={14} />
          </button>
        )}
      </motion.section>

      <motion.div className="edp-tiles" variants={staggerItem}>
        {tiles.map((tile) => (
          <div key={tile.label} className="edp-tile">
            <div className="edp-label">{tile.label}</div>
            <div className="edp-tile-value">{tile.value}</div>
            <div className="edp-detail edp-truncate" title={tile.detail}>{tile.detail}</div>
          </div>
        ))}
      </motion.div>

      <div className="edp-two">
        {summary.categoryBreakdown.length > 0 && (
          <motion.section className="edp-card" variants={staggerItem}>
            <div className="edp-card-head">
              <h2 className="edp-card-title">Where it went</h2>
              <button type="button" className="edp-link" onClick={onSeeInsights}>Insights <ArrowRight size={13} /></button>
            </div>
            <EventCategoryBars slices={summary.categoryBreakdown} limit={5} onSelect={onOpenCategory} />
          </motion.section>
        )}

        <motion.section className="edp-card" variants={staggerItem}>
          <div className="edp-card-head">
            <h2 className="edp-card-title">Latest</h2>
            <button type="button" className="edp-link" onClick={onSeeTransactions}>See all <ArrowRight size={13} /></button>
          </div>
          <div className="edp-latest">
            {latest.map((t) => (
              <button key={t.id} type="button" className="edp-latest-row" onClick={() => onEditTxn(t)}>
                <span className="edp-latest-text">
                  <span className="edp-truncate">{t.description || t.category?.name || (t.type === 'Income' ? 'Contribution' : 'General')}</span>
                  <span className="edp-detail">{formatDateShort(t.txn_date)}</span>
                </span>
                <span className={t.type === 'Income' ? 'edp-amount-in' : 'edp-amount-out'}>
                  {t.type === 'Income' ? '+' : '-'}{formatCurrency(Number(t.amount))}
                </span>
              </button>
            ))}
          </div>
        </motion.section>
      </div>
    </motion.div>
  )
}
