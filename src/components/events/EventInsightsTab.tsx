import { useMemo } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AXIS_TICK, GRID_STROKE, TOOLTIP_STYLE } from '@/lib/chartTheme'
import { buildEventSpendSeries, type EventBurnMetrics, type EventSummary } from '@/lib/events'
import { formatCurrency, getActiveCurrencySymbol } from '@/lib/utils'
import type { FinEvent } from '@/types/event.types'
import EventCategoryBars from './EventCategoryBars'

interface EventInsightsTabProps {
  event: FinEvent
  summary: EventSummary
  burn: EventBurnMetrics
  eventColor: string
  onOpenCategory: (name: string) => void
  onManageCategories: () => void
}

const UNIT_LABEL = { day: 'Spending by day', week: 'Spending by week', month: 'Spending by month' }

function formatTick(value: number): string {
  const symbol = getActiveCurrencySymbol()
  return value >= 1000 ? `${symbol}${(value / 1000).toFixed(value >= 10000 ? 0 : 1)}k` : `${symbol}${value}`
}

export default function EventInsightsTab({
  event, summary, burn, eventColor, onOpenCategory, onManageCategories,
}: EventInsightsTabProps) {
  const series = useMemo(() => buildEventSpendSeries(burn.dailyPoints), [burn.dailyPoints])
  const budget = event.budget != null ? Number(event.budget) : null
  const overBy = budget && burn.projectedTotal != null ? burn.projectedTotal - budget : 0

  const facts: Array<{ label: string; value: string; detail: string }> = []
  if (burn.elapsedDays > 0) {
    facts.push({
      label: 'Average per day',
      value: formatCurrency(burn.avgPerDay),
      detail: `${formatCurrency(burn.spentDuring)} over ${burn.elapsedDays} ${burn.elapsedDays === 1 ? 'day' : 'days'}`,
    })
  }
  if (burn.projectedTotal != null) {
    facts.push({
      label: 'Likely total',
      value: formatCurrency(burn.projectedTotal),
      detail: overBy > 0 ? `${formatCurrency(overBy)} over budget at this pace` : 'If you keep this pace',
    })
  }
  if (burn.safeDailyBudget != null) {
    facts.push({
      label: 'You can spend',
      value: `${formatCurrency(burn.safeDailyBudget)} a day`,
      detail: 'To stay in budget',
    })
  }
  if (burn.spentBefore > 0) {
    facts.push({ label: 'Before it started', value: formatCurrency(burn.spentBefore), detail: 'Early payments and bookings' })
  }
  if (burn.spentAfter > 0) {
    facts.push(
      burn.phase === 'running' || burn.phase === 'upcoming'
        ? { label: 'Dated ahead', value: formatCurrency(burn.spentAfter), detail: 'Entered for later days' }
        : { label: 'After it ended', value: formatCurrency(burn.spentAfter), detail: 'Late payments' },
    )
  }

  return (
    <div className="edp-stack">
      <section className="edp-card">
        <h2 className="edp-card-title">Daily pace</h2>
        <div className="edp-facts">
          {facts.map((fact) => (
            <div key={fact.label}>
              <div className="edp-label">{fact.label}</div>
              <div className="edp-tile-value">{fact.value}</div>
              <div className="edp-detail">{fact.detail}</div>
            </div>
          ))}
        </div>
        {series.points.length > 1 && (
          <>
            <h3 className="edp-chart-title">{UNIT_LABEL[series.unit]}</h3>
            <div className="edp-chart">
              <ResponsiveContainer width="100%" height={180}>
                <BarChart data={series.points} margin={{ top: 6, right: 4, bottom: 0, left: 0 }} maxBarSize={24}>
                  <CartesianGrid stroke={GRID_STROKE} vertical={false} />
                  <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} minTickGap={12} />
                  <YAxis tickFormatter={formatTick} tick={AXIS_TICK} axisLine={false} tickLine={false} width={52} />
                  <Tooltip
                    {...TOOLTIP_STYLE}
                    cursor={{ fill: 'var(--bg-hover)' }}
                    labelFormatter={(label) => (series.unit === 'week' ? `Week from ${label}` : label)}
                    formatter={(v) => formatCurrency(Number(v ?? 0))}
                  />
                  <Bar dataKey="amount" name="Spent" fill={eventColor} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </>
        )}
      </section>

      <div className="edp-two">
        <section className="edp-card">
          <div className="edp-card-head">
            <h2 className="edp-card-title">By category</h2>
            <button type="button" className="edp-link" onClick={onManageCategories}>Manage</button>
          </div>
          <EventCategoryBars slices={summary.categoryBreakdown} onSelect={onOpenCategory} />
        </section>

        <section className="edp-card">
          <div className="edp-card-head">
            <h2 className="edp-card-title">By payment method</h2>
          </div>
          <div className="edp-bars">
            {burn.methodBreakdown.map((m) => (
              <div key={m.method} className="edp-bar-row edp-bar-static">
                <span className="edp-bar-text">
                  <span className="edp-truncate">{m.method}</span>
                  <span className="edp-bar-num">
                    {formatCurrency(m.amount)} <span className="edp-detail">{m.pct}%</span>
                  </span>
                </span>
                <span className="edp-bar-track">
                  <span className="edp-bar-fill" style={{ width: `${m.pct}%`, backgroundColor: 'var(--accent-gold)' }} />
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  )
}
