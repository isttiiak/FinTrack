import TrendArrow from '@/components/common/TrendArrow'
import { useState } from 'react'
import { useParams, useNavigate } from '@tanstack/react-router'
import { motion, AnimatePresence } from 'framer-motion'
import {
  ArrowLeft, Edit2, Wallet, TrendingUp, BarChart3,
  CreditCard, PlusCircle, ExternalLink, ArrowUpRight, ArrowDownRight,
  Trash2, SearchX,
} from 'lucide-react'
import DeleteButton from '@/components/common/DeleteButton'
import { ReceiptBadge } from '@/components/common/ReceiptUploader'
import EmptyState from '@/components/common/EmptyState'
import ErrorBanner from '@/components/common/ErrorBanner'
import { fadeUp, staggerContainer, staggerItem } from '@/lib/animations'
import { formatCurrency, formatDate, formatDateShort, isSafeHttpUrl, toISODateString } from '@/lib/utils'
import { formatPaymentMeta } from '@/lib/region'
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from 'recharts'
import { TOOLTIP_STYLE, AXIS_TICK, GRID_STROKE } from '@/lib/chartTheme'
import { cumulativeSeries, returnSummary } from '@/lib/investmentAnalytics'
import { useInvestments, useDeleteReturn, useDeleteInvestmentPayment, useDeleteInvestment } from '@/hooks/useInvestments'
import { DemoBlockedError } from '@/hooks/useDemoGuard'
import { useConfirmStore } from '@/stores/confirmStore'
import InvestmentForm from '@/components/investments/InvestmentForm'
import ReturnForm from '@/components/investments/ReturnForm'
import InvestmentPaymentForm from '@/components/investments/InvestmentPaymentForm'
import type { Investment, InvestmentReturn, InvestmentPayment } from '@/types/investment.types'
import './InvestmentDetailPage.css'

const RETURN_TYPE_COLORS: Record<string, string> = {
  Profit: 'var(--accent-teal)', 'Capital Return': 'var(--accent-primary)',
  Dividend: '#C2A24E', Rent: '#3E9B72', Other: 'var(--text-muted)',
}

type DetailTab = 'payments' | 'returns'

export default function InvestmentDetailPage() {
  const { investmentId } = useParams({ strict: false }) as { investmentId: string }
  const navigate = useNavigate()
  const { data: investments = [], isLoading, isError, refetch } = useInvestments()
  const { mutate: deleteReturn } = useDeleteReturn()
  const { mutate: deletePayment } = useDeleteInvestmentPayment()
  const { mutateAsync: deleteInvestment } = useDeleteInvestment()
  const confirm = useConfirmStore((s) => s.confirm)

  const [tab, setTab] = useState<DetailTab>('payments')
  const [editingInv, setEditingInv] = useState<Investment | null>(null)
  const [loggingPayment, setLoggingPayment] = useState(false)
  const [loggingReturn, setLoggingReturn] = useState(false)
  const [editingPayment, setEditingPayment] = useState<InvestmentPayment | null>(null)
  const [editingReturn, setEditingReturn] = useState<InvestmentReturn | null>(null)

  const inv = investments.find((i) => i.id === investmentId)

  if (isLoading) {
    return (
      <div className="idp-page">
        <button className="idp-back" onClick={() => navigate({ to: '/investments' })}>
          <ArrowLeft size={15} /> Back
        </button>
        <div className="idp-skeleton-hero" />
      </div>
    )
  }

  if (isError) {
    return (
      <div className="idp-page">
        <button className="idp-back" onClick={() => navigate({ to: '/investments' })}>
          <ArrowLeft size={15} /> Back to Investments
        </button>
        <ErrorBanner message="Couldn't load this investment — your connection or session may have hiccuped." onRetry={refetch} />
      </div>
    )
  }

  if (!inv) {
    return (
      <div className="idp-page">
        <button className="idp-back" onClick={() => navigate({ to: '/investments' })}>
          <ArrowLeft size={15} /> Back to Investments
        </button>
        <EmptyState
          icon={<SearchX size={32} />}
          title="Investment not found"
          description="It may have been deleted, or the link is incorrect."
        />
      </div>
    )
  }

  const hasCommitment = inv.committed_amount != null && inv.committed_amount > 0
  const committed     = hasCommitment ? inv.committed_amount! : 0
  const totalPaid     = inv.total_paid ?? 0
  const totalReturned = inv.total_returned ?? 0
  const remainingToPay = hasCommitment ? Math.max(0, committed - totalPaid) : 0
  // P&L/ROI (returned + current value − invested) are computed once in
  // useInvestments.ts via investmentPosition, so every page agrees.
  const profitLoss   = inv.profit_loss
  const roi          = inv.roi_percent
  const currentValue = inv.current_value ?? 0
  const paymentProgress = hasCommitment ? Math.min(100, (totalPaid / committed) * 100) : 0

  const series = cumulativeSeries(inv)
  const summary = returnSummary(inv, toISODateString(new Date()))
  const fmtPct = (r: number) => `${r >= 0 ? '+' : ''}${(r * 100).toFixed(1)}%`

  const payments  = (inv.payments  ?? []) as InvestmentPayment[]
  const returns   = (inv.returns   ?? []) as InvestmentReturn[]

  return (
    <motion.div className="idp-page" variants={fadeUp} initial="initial" animate="animate">
      <button className="idp-back" onClick={() => navigate({ to: '/investments' })}>
        <ArrowLeft size={15} /> Back to Investments
      </button>

      {/* Hero */}
      <div className="idp-hero">
        <div className="idp-hero-left">
          <div className="idp-hero-icon">{inv.category === 'Real Estate' ? '🏢' : inv.category === 'Stocks' ? '📈' : inv.category === 'Crypto' ? '₿' : '💼'}</div>
          <div>
            <h1 className="idp-hero-name">{inv.name}</h1>
            <div className="idp-hero-meta">
              {inv.category && <span className="idp-hero-cat">{inv.category}</span>}
              {inv.company_name && <span className="idp-hero-company">{inv.company_name}</span>}
              {inv.start_date && <span className="idp-hero-date">Since {formatDate(inv.start_date)}</span>}
              {inv.end_date && <span className="idp-hero-date">→ {formatDate(inv.end_date)}</span>}
              {inv.doc_link && isSafeHttpUrl(inv.doc_link) && (
                <a href={inv.doc_link} target="_blank" rel="noopener noreferrer" className="idp-doc-link">
                  <ExternalLink size={12} /> Document
                </a>
              )}
              {inv.receipt_path && <ReceiptBadge path={inv.receipt_path} />}
            </div>
          </div>
        </div>
        <div className="idp-hero-actions">
          <button className="idp-action-btn idp-action-pay" onClick={() => setLoggingPayment(true)}>
            <CreditCard size={14} /> Pay
          </button>
          <button className="idp-action-btn idp-action-return" onClick={() => setLoggingReturn(true)}>
            <PlusCircle size={14} /> Return
          </button>
          <button className="idp-action-btn idp-action-edit edit-btn-purple" onClick={() => setEditingInv(inv)}>
            <Edit2 size={14} /> Edit
          </button>
          <button
            className="idp-action-btn idp-action-delete"
            onClick={async () => {
              const ok = await confirm({
                title: 'Delete investment?',
                description: 'This will permanently delete this investment and all its payments and returns.',
                itemName: inv.name,
              })
              if (!ok) return
              try {
                await deleteInvestment(inv.id)
                navigate({ to: '/investments' })
              } catch (err) {
                if (!(err instanceof DemoBlockedError)) throw err
              }
            }}
          >
            <Trash2 size={14} /> Delete
          </button>
        </div>
      </div>

      {/* KPI cards */}
      <motion.div className="idp-kpis" variants={staggerContainer} initial="initial" animate="animate">
        <motion.div className="idp-kpi idp-kpi-amber" variants={staggerItem}>
          <div className="idp-kpi-icon"><Wallet size={16} /></div>
          <div className="idp-kpi-label">Committed</div>
          <div className="idp-kpi-value">{hasCommitment ? formatCurrency(committed) : '—'}</div>
          <div className="idp-kpi-sub">{hasCommitment ? 'Total agreed amount' : 'Open-ended investment'}</div>
        </motion.div>

        <motion.div className="idp-kpi idp-kpi-coral" variants={staggerItem}>
          <div className="idp-kpi-icon"><ArrowUpRight size={16} /></div>
          <div className="idp-kpi-label">Paid in</div>
          <div className="idp-kpi-value">{formatCurrency(totalPaid)}</div>
          {hasCommitment && remainingToPay > 0 && (
            <div className="idp-kpi-sub" style={{ color: '#C2A24E' }}>{formatCurrency(remainingToPay)} still due</div>
          )}
          {hasCommitment && remainingToPay === 0 && (
            <div className="idp-kpi-sub" style={{ color: 'var(--accent-teal)' }}>Fully paid ✓</div>
          )}
          {/* Progress bar */}
          {hasCommitment && (
            <div className="idp-progress-wrap">
              <div className="idp-progress-bar" style={{ width: `${paymentProgress}%` }} />
            </div>
          )}
        </motion.div>

        <motion.div className="idp-kpi idp-kpi-teal" variants={staggerItem}>
          <div className="idp-kpi-icon"><ArrowDownRight size={16} /></div>
          <div className="idp-kpi-label">Returned</div>
          <div className="idp-kpi-value">{formatCurrency(totalReturned)}</div>
          <div className="idp-kpi-sub">{returns.length} return{returns.length !== 1 ? 's' : ''} logged</div>
        </motion.div>

        <motion.div className={`idp-kpi ${(profitLoss ?? 0) >= 0 ? 'idp-kpi-teal' : 'idp-kpi-coral'}`} variants={staggerItem}>
          <div className="idp-kpi-icon"><BarChart3 size={16} /></div>
          <div className="idp-kpi-label">Net P&amp;L</div>
          <div className="idp-kpi-value" style={{ color: (profitLoss ?? 0) >= 0 ? 'var(--accent-teal)' : 'var(--accent-coral)' }}>
            {profitLoss !== undefined ? <><TrendArrow positive={profitLoss >= 0} />{`${profitLoss >= 0 ? '+' : ''}${formatCurrency(profitLoss)}`}</> : '—'}
          </div>
          <div className="idp-kpi-sub">
            {roi !== undefined ? `${roi >= 0 ? '+' : ''}${roi.toFixed(1)}% ROI` : '—'}
            {summary.annual != null && ` · ${fmtPct(summary.annual)}/yr`}
          </div>
        </motion.div>

        <motion.div className="idp-kpi idp-kpi-purple" variants={staggerItem}>
          <div className="idp-kpi-icon"><TrendingUp size={16} /></div>
          <div className="idp-kpi-label">Current value</div>
          <div className="idp-kpi-value">{formatCurrency(currentValue)}</div>
          <div className="idp-kpi-sub">{inv.value_is_estimate ? 'At cost — edit to add a market value' : 'Market value'}</div>
        </motion.div>
      </motion.div>

      {/* Money in vs money back, over time */}
      {series.length >= 2 && (
        <div className="idp-chart-card">
          <h2 className="idp-chart-title">Paid in vs returned over time</h2>
          <ResponsiveContainer width="100%" height={200}>
            <LineChart data={series} margin={{ top: 4, right: 12, bottom: 0, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
              <XAxis dataKey="date" tickFormatter={(d) => formatDateShort(d)} tick={AXIS_TICK} axisLine={false} tickLine={false} minTickGap={24} />
              <YAxis tickFormatter={(v) => formatCurrency(Number(v))} tick={AXIS_TICK} axisLine={false} tickLine={false} width={72} />
              <Tooltip {...TOOLTIP_STYLE} labelFormatter={(d) => formatDate(String(d))} formatter={(v) => formatCurrency(Number(v ?? 0))} />
              <Legend wrapperStyle={{ fontSize: 12, color: '#8A968C' }} />
              <Line type="stepAfter" dataKey="paid" name="Paid in" stroke="#C9736E" strokeWidth={2} dot={false} />
              <Line type="stepAfter" dataKey="returned" name="Returned" stroke="#4FA981" strokeWidth={2} strokeDasharray="5 3" dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}

      {inv.notes && (
        <div className="idp-notes-card">
          <span className="idp-notes-label">Notes</span>
          <span className="idp-notes-text">{inv.notes}</span>
        </div>
      )}

      {/* Detail tabs */}
      <div className="idp-tabs">
        <button className={`idp-tab ${tab === 'payments' ? 'idp-tab-active' : ''}`} onClick={() => setTab('payments')}>
          💸 Payments out ({payments.length})
        </button>
        <button className={`idp-tab ${tab === 'returns' ? 'idp-tab-active' : ''}`} onClick={() => setTab('returns')}>
          ↩ Returns received ({returns.length})
        </button>
      </div>

      {tab === 'payments' && (
        <div className="idp-list">
          {payments.length === 0 ? (
            <div className="idp-empty">
              <p style={{ color: 'var(--text-secondary)', margin: 0 }}>No payments logged yet</p>
              <button className="btn-primary" style={{ marginTop: 12, display: 'flex', alignItems: 'center', gap: 7, fontSize: 13 }} onClick={() => setLoggingPayment(true)}>
                <CreditCard size={14} /> Log first payment
              </button>
            </div>
          ) : (
            (() => {
              const chronological = payments
                .map((pay, seq) => ({ pay, seq }))
                .sort((a, b) => a.pay.payment_date.localeCompare(b.pay.payment_date) || a.seq - b.seq)
              let paidSoFar = 0
              const rows = chronological.map(({ pay }) => {
                paidSoFar += pay.amount
                const remaining = hasCommitment ? Math.max(0, committed - paidSoFar) : null
                return { pay, remaining }
              }).reverse()
              return rows.map(({ pay, remaining }) => {
                const methodMeta = formatPaymentMeta(pay.payment_method, pay.account)
                return (
                  <div key={pay.id} className="idp-row" style={{ flexWrap: 'wrap' }}>
                    <div className="idp-row-dot" style={{ background: 'var(--accent-coral)' }} />
                    <div className="idp-row-info">
                      <span className="idp-row-amount idp-amount-out">−{formatCurrency(pay.amount)}</span>
                      <span className="idp-row-date">{formatDate(pay.payment_date)}</span>
                      <span className="idp-row-chip idp-chip-out">Payment out</span>
                      {methodMeta && <span className="idp-row-notes">{methodMeta}</span>}
                      {pay.notes && <span className="idp-row-notes">{pay.notes}</span>}
                    </div>
                    <div className="idp-row-remaining">
                      {remaining === null ? (
                        <span className="idp-remaining-label">—</span>
                      ) : remaining > 0 ? (
                        <>
                          <span className="idp-remaining-label">Remaining</span>
                          <span className="idp-remaining-val">{formatCurrency(remaining)}</span>
                        </>
                      ) : (
                        <span className="idp-fully-paid">Fully paid ✓</span>
                      )}
                    </div>
                    <button className="idp-row-edit-btn edit-btn-purple" onClick={() => setEditingPayment(pay)}>
                      <Edit2 size={12} /> Edit
                    </button>
                    <DeleteButton onConfirm={() => deletePayment(pay.id)} className="idp-del-btn" iconSize={12} />
                  </div>
                )
              })
            })()
          )}
        </div>
      )}

      {tab === 'returns' && (
        <div className="idp-list">
          {returns.length === 0 ? (
            <div className="idp-empty">
              <p style={{ color: 'var(--text-secondary)', margin: 0 }}>No returns logged yet</p>
              <button className="btn-primary" style={{ marginTop: 12, display: 'flex', alignItems: 'center', gap: 7, fontSize: 13 }} onClick={() => setLoggingReturn(true)}>
                <PlusCircle size={14} /> Log first return
              </button>
            </div>
          ) : (
            returns
              .map((ret, seq) => ({ ret, seq }))
              .sort((a, b) => b.ret.return_date.localeCompare(a.ret.return_date) || b.seq - a.seq)
              .map(({ ret }) => {
                const color = RETURN_TYPE_COLORS[ret.return_type ?? ''] ?? 'var(--text-muted)'
                const methodMeta = formatPaymentMeta(ret.payment_method, ret.account)
                return (
                  <div key={ret.id} className="idp-row" style={{ flexWrap: 'wrap' }}>
                    <div className="idp-row-dot" style={{ background: color }} />
                    <div className="idp-row-info">
                      <span className="idp-row-amount idp-amount-in">+{formatCurrency(ret.amount)}</span>
                      <span className="idp-row-date">{formatDate(ret.return_date)}</span>
                      {ret.return_type && (
                        <span className="idp-row-chip" style={{ color, background: `${color}22` }}>{ret.return_type}</span>
                      )}
                      {methodMeta && <span className="idp-row-notes">{methodMeta}</span>}
                      {ret.notes && <span className="idp-row-notes">{ret.notes}</span>}
                    </div>
                    <div className="idp-row-remaining" />
                    <button className="idp-row-edit-btn edit-btn-purple" onClick={() => setEditingReturn(ret)}>
                      <Edit2 size={12} /> Edit
                    </button>
                    <DeleteButton onConfirm={() => deleteReturn(ret.id)} className="idp-del-btn" iconSize={12} />
                  </div>
                )
              })
          )}
        </div>
      )}

      {/* Modals */}
      <AnimatePresence>
        {editingInv && <InvestmentForm editing={editingInv} onClose={() => setEditingInv(null)} />}
        {loggingPayment && <InvestmentPaymentForm investment={inv} onClose={() => setLoggingPayment(false)} />}
        {loggingReturn && <ReturnForm investment={inv} onClose={() => setLoggingReturn(false)} />}
        {editingPayment && <InvestmentPaymentForm investment={inv} editing={editingPayment} onClose={() => setEditingPayment(null)} />}
        {editingReturn && <ReturnForm investment={inv} editing={editingReturn} onClose={() => setEditingReturn(null)} />}
      </AnimatePresence>

    </motion.div>
  )
}

