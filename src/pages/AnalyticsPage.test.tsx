// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import AnalyticsPage from './AnalyticsPage'
import { useDemoStore } from '@/stores/demoStore'
import { setActiveCurrency, toISODateString } from '@/lib/utils'

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children, className }: { to: string; children: React.ReactNode; className?: string }) => (
    <a href={to} className={className}>{children}</a>
  ),
}))

describe('AnalyticsPage No-Spend Calendar', () => {
  beforeEach(() => {
    setActiveCurrency('BDT')
    useDemoStore.getState().enterDemo()
  })

  afterEach(() => {
    useDemoStore.getState().exitDemo()
  })

  it('marks future days in the current month as upcoming instead of achieved no-spend', async () => {
    const now = new Date()
    const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
    const tomorrow = now.getDate() + 1
    // Only assert future cell if today isn't the very last day of the month
    if (tomorrow > daysInMonth) return

    const user = userEvent.setup()
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })

    render(
      <QueryClientProvider client={qc}>
        <AnalyticsPage />
      </QueryClientProvider>,
    )

    await user.click(screen.getByRole('button', { name: /Habits & Budget/i }))

    const tomorrowStr = toISODateString(new Date(now.getFullYear(), now.getMonth(), tomorrow))
    const hasSpendTomorrow = useDemoStore
      .getState()
      .transactions.some((t) => t.type === 'Expense' && t.txn_date === tomorrowStr)

    if (!hasSpendTomorrow) {
      const futureCell = await screen.findByRole('img', { name: `Day ${tomorrow}: upcoming` })
      expect(futureCell).toHaveClass('nsc-future')
      expect(futureCell).not.toHaveClass('nsc-no-spend')
      expect(futureCell.querySelector('.nsc-day-mark')?.textContent).toBe('')
    }
  })

  it('renders the dedicated AI Advisor tab', async () => {
    const user = userEvent.setup()
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <AnalyticsPage />
      </QueryClientProvider>,
    )

    await user.click(screen.getByRole('button', { name: /AI Advisor/i }))
    expect(await screen.findByText(/Connect your free Groq key/i)).toBeInTheDocument()
  })
})
