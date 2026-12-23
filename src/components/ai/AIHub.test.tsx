// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import AIHub from './AIHub'
import { formatAIResult } from './aiFormatting'
import { grantAIConsent } from '@/lib/aiPrivacy'
import { groqChat } from '@/lib/groq'
import { useDemoStore } from '@/stores/demoStore'
import { setActiveCurrency } from '@/lib/utils'

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, className }: { children: React.ReactNode; to: string; className?: string }) => (
    <a href={to} className={className}>{children}</a>
  ),
}))

vi.mock('@/lib/groq', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/groq')>()
  return {
    ...actual,
    groqChat: vi.fn(),
  }
})

function renderHub(props: { selectedMonth?: string; excludeEvents?: boolean } = {}) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={qc}>
      <AIHub selectedMonth={props.selectedMonth ?? '2026-11'} excludeEvents={props.excludeEvents ?? false} />
    </QueryClientProvider>,
  )
}

describe('formatAIResult', () => {
  it('renders markdown tables, numbered lists, nested bullets, and single-span bold headings', () => {
    const sample = [
      '**Summary**',
      'Compare **A** and **B** carefully',
      '1. First item',
      '  - Nested detail',
      '| Category | Spent |',
      '| --- | --- |',
      '| Food | ৳500 |',
    ].join('\n')

    const { container } = render(<div>{formatAIResult(sample)}</div>)
    expect(container.querySelector('.aih-result-heading')?.textContent).toBe('Summary')
    // Two bold spans on one line must remain a normal paragraph, not a heading
    expect(container.querySelectorAll('.aih-result-heading')).toHaveLength(1)
    expect(container.querySelector('.aih-result-bullet-num')?.textContent).toBe('1.')
    expect(container.querySelector('.aih-result-bullet-nested')).toBeInTheDocument()
    expect(container.querySelector('table.aih-table')).toBeInTheDocument()
    expect(container.querySelector('th')?.textContent).toBe('Category')
    expect(container.querySelector('td')?.textContent).toBe('Food')
  })
})

describe('AIHub', () => {
  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    setActiveCurrency('BDT')
    useDemoStore.getState().enterDemo()
    vi.clearAllMocks()
    // jsdom does not implement scrollIntoView
    Element.prototype.scrollIntoView = vi.fn()
  })

  afterEach(() => {
    useDemoStore.getState().exitDemo()
    localStorage.clear()
    sessionStorage.clear()
  })

  it('shows setup screen when Groq API key is missing and consent gate before activating', () => {
    const { unmount } = renderHub()
    expect(screen.getByText('Set up AI Insights')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Go to Settings/i })).toHaveAttribute('href', '/settings')
    unmount()

    localStorage.setItem('groq_api_key', 'gsk_test')
    renderHub()
    expect(screen.getByText(/Review AI data sharing before activating/i)).toBeInTheDocument()
  })

  it('renders Financial Health Score, new AI features, and resets FeatureCard on month change', async () => {
    localStorage.setItem('groq_api_key', 'gsk_test')
    grantAIConsent()
    vi.mocked(groqChat).mockResolvedValue('All good — budget is on track.')

    const user = userEvent.setup()
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <AIHub selectedMonth="2026-11" excludeEvents={false} />
      </QueryClientProvider>,
    )

    expect(await screen.findByText('Financial Health Score')).toBeInTheDocument()
    expect(screen.getByText('Recurring & Subscriptions Audit')).toBeInTheDocument()
    expect(screen.getByText('Investment Portfolio Review')).toBeInTheDocument()
    expect(screen.getByText('Event Spending Review')).toBeInTheDocument()

    const invRow = screen.getByText('Investment Portfolio Review').closest('.aih-row') as HTMLElement
    await user.click(invRow.querySelector('button.aih-run-btn')!)
    expect(await screen.findByText('All good — budget is on track.')).toBeInTheDocument()

    // Changing selectedMonth clears stale result
    rerender(
      <QueryClientProvider client={qc}>
        <AIHub selectedMonth="2026-10" excludeEvents={false} />
      </QueryClientProvider>,
    )
    await waitFor(() => {
      expect(screen.queryByText('All good — budget is on track.')).not.toBeInTheDocument()
    })
  })

  it('validates Goal Planner inputs and renders the dedicated AI Advisor callout without duplicating chat', async () => {
    localStorage.setItem('groq_api_key', 'gsk_test')
    grantAIConsent()
    const onOpenAdvisorTab = vi.fn()

    const user = userEvent.setup()
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <AIHub selectedMonth="2026-11" excludeEvents={false} onOpenAdvisorTab={onOpenAdvisorTab} />
      </QueryClientProvider>,
    )

    // Goal planner rejects invalid months
    await user.type(screen.getByLabelText(/Save amount/i), '50000')
    const monthsInput = screen.getByLabelText(/In how many months/i)
    await user.clear(monthsInput)
    await user.type(monthsInput, '99')
    await user.click(screen.getByRole('button', { name: 'Plan' }))
    expect(await screen.findByText(/between 1 and 60 months/i)).toBeInTheDocument()

    // Callout triggers switching to the dedicated Advisor tab
    expect(screen.queryByLabelText('Ask AI Financial Advisor')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Open AI Advisor/i }))
    expect(onOpenAdvisorTab).toHaveBeenCalledTimes(1)
  })
})
