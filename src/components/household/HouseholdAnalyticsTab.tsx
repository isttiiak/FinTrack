import { useMemo, useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Copy, Download, FileText, MessageCircle } from 'lucide-react'
import { AXIS_TICK, GRID_STROKE, TOOLTIP_STYLE } from '@/lib/chartTheme'
import { formatMoney } from '@/lib/household'
import {
  buildHouseholdAnalytics,
  resolveHouseholdPeriod,
  type HouseholdPeriodPreset,
} from '@/lib/householdAnalytics'
import {
  buildHouseholdSummaryText,
  buildWhatsAppUrl,
  getHouseholdShareUrl,
} from '@/lib/householdShareText'
import { buildHouseholdAnalyticsContext } from '@/lib/aiContext'
import { askFinanceAI } from '@/lib/aiMoney'
import { getMaskContacts } from '@/lib/aiPrivacy'
import InlineAIInsightCard from '@/components/ai/InlineAIInsightCard'
import { useUIStore } from '@/stores/uiStore'
import { cn, getActiveCurrencySymbol, toISODateString } from '@/lib/utils'
import type { HouseholdDetail } from '@/types/household.types'

interface HouseholdAnalyticsTabProps {
  detail: HouseholdDetail
  onOpenReport: () => void
  onExportCsv: () => void
}

const PRESETS: Array<[HouseholdPeriodPreset, string]> = [
  ['this_month', 'This Month'],
  ['last_month', 'Last Month'],
  ['last_3_months', 'Last 3 Months'],
  ['all_time', 'All Time'],
  ['custom', 'Custom Range'],
]

function formatCompactAxis(value: number, currency: string): string {
  const sym = getActiveCurrencySymbol(currency)
  if (value >= 100000) return `${sym}${Math.round(value / 1000)}k`
  if (value >= 1000) return `${sym}${(value / 1000).toFixed(1)}k`
  return `${sym}${value}`
}

export default function HouseholdAnalyticsTab({
  detail,
  onOpenReport,
  onExportCsv,
}: HouseholdAnalyticsTabProps) {
  const [preset, setPreset] = useState<HouseholdPeriodPreset>(() => {
    const thisMonth = resolveHouseholdPeriod('this_month')
    const hasThisMonth = detail.expenses.some(
      (e) =>
        (!thisMonth.from || e.expense_date >= thisMonth.from) &&
        (!thisMonth.to || e.expense_date <= thisMonth.to),
    )
    return hasThisMonth || detail.expenses.length === 0 ? 'this_month' : 'all_time'
  })

  const [customFrom, setCustomFrom] = useState(() => {
    const d = new Date()
    d.setDate(1)
    return toISODateString(d)
  })
  const [customTo, setCustomTo] = useState(() => toISODateString(new Date()))

  const period = useMemo(
    () => resolveHouseholdPeriod(preset, { from: customFrom || null, to: customTo || null }),
    [preset, customFrom, customTo],
  )

  const report = useMemo(
    () => buildHouseholdAnalytics(detail, period),
    [detail, period],
  )

  const addToast = useUIStore((s) => s.addToast)
  const currency = detail.household.currency
  const fmt = (n: number) => formatMoney(n, currency)
  const accent = detail.household.color_hex || '#4FA981'
  const summaryText = useMemo(
    () => buildHouseholdSummaryText(report, getHouseholdShareUrl(detail.household.id)),
    [report, detail.household.id],
  )

  async function handleCopySummary() {
    try {
      await navigator.clipboard.writeText(summaryText)
      addToast({ type: 'success', message: 'Summary copied for sharing' })
    } catch {
      addToast({ type: 'info', message: 'Could not copy automatically' })
    }
  }

  const tooltipMoney = (value: number | string | ReadonlyArray<number | string> | undefined) => {
    const raw = Array.isArray(value) ? value[0] : value
    return fmt(Number(raw ?? 0))
  }

  const budgetPct = report.kpis.budgetUtilizationPct
  const budgetOver = budgetPct !== null && budgetPct > 100

  return (
    <div className="hh-analytics">
      <div className="hh-analytics-toolbar">
        <div className="hh-period-pills" role="group" aria-label="Analytics period">
          {PRESETS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={preset === key} className={cn('hh-tab', preset === key && 'hh-tab-active')}
              style={{ padding: '5px 12px', fontSize: 12 }}
              onClick={() => setPreset(key)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="hh-inline hh-inline-wrap">
          <a
            href={buildWhatsAppUrl(summaryText)}
            target="_blank"
            rel="noopener noreferrer"
            className="hh-ghost-btn hh-whatsapp-btn"
          >
            <MessageCircle size={14} /> WhatsApp
          </a>
          <button type="button" className="hh-ghost-btn" onClick={handleCopySummary}>
            <Copy size={14} /> Copy summary
          </button>
          <button type="button" className="hh-ghost-btn" onClick={onExportCsv}>
            <Download size={14} /> Export CSV
          </button>
          <button
            type="button"
            className="btn-primary"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 12px', fontSize: 13 }}
            onClick={onOpenReport}
          >
            <FileText size={14} /> PDF Report
          </button>
        </div>
      </div>

      {preset === 'custom' && (
        <div className="hh-custom-range">
          <label className="hh-label" htmlFor="hh-range-from">From</label>
          <input
            id="hh-range-from"
            type="date"
            className="hh-input"
            value={customFrom}
            onChange={(e) => setCustomFrom(e.target.value)}
          />
          <label className="hh-label" htmlFor="hh-range-to">To</label>
          <input
            id="hh-range-to"
            type="date"
            className="hh-input"
            value={customTo}
            onChange={(e) => setCustomTo(e.target.value)}
          />
        </div>
      )}

      {/* Executive KPIs */}
      <div className="hh-kpi-grid">
        <div className="hh-kpi-card">
          <span className="hh-kpi-label">Total Spend</span>
          <span className="hh-kpi-value">{fmt(report.kpis.totalSpend)}</span>
          <span className="hh-kpi-sub">{period.label}</span>
        </div>

        <div className="hh-kpi-card">
          <span className="hh-kpi-label">Avg / Month</span>
          <span className="hh-kpi-value">{fmt(report.kpis.avgMonthlySpend)}</span>
          <span className="hh-kpi-sub">
            {report.kpis.activeMonths} active month{report.kpis.activeMonths === 1 ? '' : 's'}
          </span>
        </div>

        <div className="hh-kpi-card">
          <span className="hh-kpi-label">Expenses</span>
          <span className="hh-kpi-value">{report.kpis.expenseCount}</span>
          <span className="hh-kpi-sub">Shared entries</span>
        </div>

        <div className="hh-kpi-card">
          <span className="hh-kpi-label">Verified Settled</span>
          <span className="hh-kpi-value hh-pos">{fmt(report.kpis.verifiedSettledVolume)}</span>
          <span className="hh-kpi-sub">
            {report.kpis.verifiedSettlementCount} verified payment{report.kpis.verifiedSettlementCount === 1 ? '' : 's'}
          </span>
        </div>

        <div className="hh-kpi-card">
          <span className="hh-kpi-label">Outstanding Debt</span>
          <span className={`hh-kpi-value ${report.kpis.outstandingDebt > 0 ? 'hh-neg' : 'hh-pos'}`}>
            {fmt(report.kpis.outstandingDebt)}
          </span>
          <span className="hh-kpi-sub">All-time verified</span>
        </div>

        {report.kpis.monthlyBudget !== null && budgetPct !== null && (
          <div className="hh-kpi-card">
            <span className="hh-kpi-label">Monthly Budget</span>
            <span className={`hh-kpi-value ${budgetOver ? 'hh-neg' : ''}`}>{budgetPct}%</span>
            <span className="hh-kpi-sub">of {fmt(report.kpis.monthlyBudget)}</span>
            <div className="hh-budget-track">
              <div
                className="hh-budget-fill"
                style={{
                  width: `${Math.min(100, Math.max(0, budgetPct))}%`,
                  background: budgetOver ? 'var(--accent-red)' : accent,
                }}
              />
            </div>
          </div>
        )}
      </div>

      {report.kpis.expenseCount > 0 && (
        <InlineAIInsightCard
          title="AI Household Insights"
          subtitle={`Spending fairness, budget pacing & category drivers (${period.label})`}
          accent={accent}
          resetKey={`${detail.household.id}:${period.label}:${report.kpis.totalSpend}`}
          onRun={(signal) =>
            askFinanceAI(
              'Analyze this shared household report concisely in 3-4 bullet points: top spending drivers, budget status if set, member contribution fairness, and one practical tip. Never use a markdown table.',
              buildHouseholdAnalyticsContext(report, currency, getMaskContacts()),
              { maxTokens: 900, signal, currency },
            )
          }
        />
      )}

      {report.kpis.expenseCount === 0 && report.monthlyTrend.length === 0 ? (
        <div className="hh-panel" style={{ alignItems: 'center', textAlign: 'center', padding: '28px 18px' }}>
          <strong style={{ color: 'var(--text-primary)' }}>No shared expenses in {period.label}</strong>
          <p className="hh-note">
            {detail.expenses.length > 0
              ? 'Try switching to All Time or adjusting your custom date range.'
              : 'Add shared expenses to unlock spending trends, category charts, and member fairness comparisons.'}
          </p>
          {detail.expenses.length > 0 && preset !== 'all_time' && (
            <button type="button" className="hh-ghost-btn" onClick={() => setPreset('all_time')}>
              View All Time
            </button>
          )}
        </div>
      ) : (
        <div className="hh-charts-grid">
          {/* 1. Monthly Trend */}
          <div className="hh-chart-card">
            <div className="hh-chart-head">
              <h3 className="hh-chart-title">Monthly Trend</h3>
              <span className="hh-note">Spend vs. Verified Settled</span>
            </div>
            <div style={{ width: '100%', height: 220 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={report.monthlyTrend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
                  <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} />
                  <YAxis
                    tick={AXIS_TICK}
                    axisLine={false}
                    tickLine={false}
                    width={52}
                    tickFormatter={(v) => formatCompactAxis(Number(v), currency)}
                  />
                  <Tooltip {...TOOLTIP_STYLE} formatter={tooltipMoney} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="totalSpend" name="Total Spend" fill={accent} radius={[6, 6, 0, 0]} maxBarSize={36} />
                  <Bar dataKey="verifiedSettled" name="Verified Settled" fill="#6B8CAE" radius={[6, 6, 0, 0]} maxBarSize={36} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* 2. Category Breakdown */}
          <div className="hh-chart-card">
            <div className="hh-chart-head">
              <h3 className="hh-chart-title">Category Breakdown</h3>
              <span className="hh-note">{report.categories.length} categories</span>
            </div>
            {report.categories.length === 0 ? (
              <div className="hh-empty" style={{ padding: '24px 8px' }}>No categorized expenses in this period.</div>
            ) : (
              <div className="hh-donut-wrap">
                <div style={{ width: '100%', height: 190 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={report.categories}
                        dataKey="amount"
                        nameKey="name"
                        innerRadius={50}
                        outerRadius={78}
                        paddingAngle={2}
                      >
                        {report.categories.map((slice) => (
                          <Cell key={slice.name} fill={slice.color} />
                        ))}
                      </Pie>
                      <Tooltip {...TOOLTIP_STYLE} formatter={tooltipMoney} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="hh-legend-list">
                  {report.categories.slice(0, 7).map((slice) => (
                    <div key={slice.name} className="hh-legend-row">
                      <span className="hh-legend-left">
                        <span className="hh-member-dot" style={{ background: slice.color }} />
                        <span className="hh-legend-name">{slice.name}</span>
                      </span>
                      <span className="hh-legend-meta">{fmt(slice.amount)} ({slice.pct}%)</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* 3. Member Paid vs. Fair Share */}
          <div className="hh-chart-card">
            <div className="hh-chart-head">
              <h3 className="hh-chart-title">Member Paid vs. Fair Share</h3>
              <span className="hh-note">{period.label}</span>
            </div>
            <div style={{ width: '100%', height: 220 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={report.members} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
                  <XAxis dataKey="name" tick={AXIS_TICK} axisLine={false} tickLine={false} />
                  <YAxis
                    tick={AXIS_TICK}
                    axisLine={false}
                    tickLine={false}
                    width={52}
                    tickFormatter={(v) => formatCompactAxis(Number(v), currency)}
                  />
                  <Tooltip {...TOOLTIP_STYLE} formatter={tooltipMoney} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="paid" name="Paid" radius={[6, 6, 0, 0]} maxBarSize={32}>
                    {report.members.map((m) => (
                      <Cell key={m.memberId} fill={m.colorHex} />
                    ))}
                  </Bar>
                  <Bar dataKey="fairShare" name="Fair Share" fill="#8A968C" radius={[6, 6, 0, 0]} maxBarSize={32} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="hh-member-stats">
              {report.members.map((m) => (
                <span key={m.memberId} className="hh-person">
                  <span className="hh-member-dot" style={{ background: m.colorHex }} />
                  <strong>{m.name}</strong>
                  <span className={m.netInPeriod > 0 ? 'hh-pos' : m.netInPeriod < 0 ? 'hh-neg' : ''}>
                    {m.netInPeriod > 0
                      ? `+${fmt(m.netInPeriod)}`
                      : m.netInPeriod < 0
                        ? `-${fmt(-m.netInPeriod)}`
                        : 'even'}
                  </span>
                </span>
              ))}
            </div>
          </div>

          {/* 4. Payment Methods */}
          <div className="hh-chart-card">
            <div className="hh-chart-head">
              <h3 className="hh-chart-title">Payment Methods</h3>
              <span className="hh-note">By spend volume</span>
            </div>
            {report.paymentMethods.length === 0 ? (
              <div className="hh-empty" style={{ padding: '24px 8px' }}>No expenses in this period.</div>
            ) : (
              <div className="hh-prop-list">
                {report.paymentMethods.map((pm) => (
                  <div key={pm.name} className="hh-prop-row">
                    <div className="hh-prop-top">
                      <span className="hh-legend-left">
                        <span className="hh-member-dot" style={{ background: pm.color }} />
                        <span>{pm.name}</span>
                        <span className="hh-note">({pm.count})</span>
                      </span>
                      <span className="hh-legend-meta">
                        <strong>{fmt(pm.amount)}</strong> · {pm.pct}%
                      </span>
                    </div>
                    <div className="hh-prop-track">
                      <div
                        className="hh-prop-fill"
                        style={{ width: `${Math.min(100, Math.max(0, pm.pct))}%`, background: pm.color }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
