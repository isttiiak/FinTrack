// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import FinancialAdvisorChat from './FinancialAdvisorChat'
import { ADVISOR_SESSIONS_KEY } from '@/lib/advisorSessions'
import { grantAIConsent, hasAIConsent } from '@/lib/aiPrivacy'
import { groqChatStream, groqToolCall } from '@/lib/groq'
import { useAdvisorStore } from '@/stores/advisorStore'
import { useAuthStore } from '@/stores/authStore'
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
    groqChatStream: vi.fn(),
    groqToolCall: vi.fn(),
  }
})

function renderAdvisor(variant: 'page' | 'tab' | 'drawer' = 'tab') {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={qc}>
      <FinancialAdvisorChat variant={variant} selectedMonth="2026-12" excludeEvents={false} />
    </QueryClientProvider>,
  )
}

describe('FinancialAdvisorChat', () => {
  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    localStorage.setItem('groq_api_key', 'gsk_test')
    useAdvisorStore.getState().resetAll()
    setActiveCurrency('BDT')
    useDemoStore.getState().enterDemo()
    useAuthStore.setState({
      user: { id: 'secret-uid-42', email: 'private@example.com' } as never,
      profile: {
        id: 'secret-uid-42',
        email: 'private@example.com',
        full_name: 'Private User Name',
        currency: 'BDT',
        transaction_mode: 'both',
      } as never,
    })
    vi.clearAllMocks()
    Element.prototype.scrollIntoView = vi.fn()
    vi.stubGlobal('innerWidth', 1280)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    useDemoStore.getState().exitDemo()
    useAuthStore.setState({ user: null, profile: null })
    localStorage.clear()
    sessionStorage.clear()
    useAdvisorStore.getState().resetAll()
  })

  it('shows the consent gate until explicitly accepted, then unlocks chat', async () => {
    const user = userEvent.setup()
    renderAdvisor('page')

    expect(screen.getByText(/Review AI data sharing before activating/i)).toBeInTheDocument()
    const enableBtn = screen.getByRole('button', { name: /Enable AI Advisor/i })
    expect(enableBtn).toBeDisabled()

    await user.click(screen.getByRole('checkbox', { name: /I consent to sending/i }))
    expect(enableBtn).toBeEnabled()
    await user.click(enableBtn)

    expect(hasAIConsent()).toBe(true)
    expect(await screen.findByText('AI Financial Advisor')).toBeInTheDocument()
    expect(screen.getAllByText('No Profile Data').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByLabelText('Chat history')).toBeInTheDocument()
  })

  it('starts with the history list closed on a phone, and it can be opened and closed', async () => {
    vi.stubGlobal('innerWidth', 375)
    grantAIConsent()
    const user = userEvent.setup()
    renderAdvisor('page')

    expect(screen.queryByRole('complementary', { name: 'Chat history' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Show chat history' }))
    expect(screen.getByRole('complementary', { name: 'Chat history' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Close chat history' }))
    expect(screen.queryByRole('complementary', { name: 'Chat history' })).not.toBeInTheDocument()
  })

  it('supports persistent multi-session history, scope/focus pills, Inspect data, regenerate & zero PII leaks', async () => {
    grantAIConsent()
    vi.mocked(groqChatStream)
      .mockImplementationOnce(async (_sys, _usr, onDelta) => {
        onDelta('Your all-time picture looks solid.')
        return 'Your all-time picture looks solid.'
      })
      .mockImplementationOnce(async (_sys, _usr, onDelta) => {
        onDelta('Regenerated fresh take.')
        return 'Regenerated fresh take.'
      })

    const user = userEvent.setup()
    renderAdvisor('tab')

    await screen.findByText('AI Financial Advisor')

    // Inspect data drawer shows sanitized context and NO profile identifiers
    await user.click(screen.getByRole('button', { name: /Inspect data/i }))
    const pre = document.querySelector('.fac-inspector-pre') as HTMLElement
    expect(pre.textContent).toContain('LIFETIME & YEAR-BY-YEAR SUMMARY')
    expect(pre.textContent).not.toContain('Private User Name')
    expect(pre.textContent).not.toContain('private@example.com')
    expect(pre.textContent).not.toContain('secret-uid-42')

    // Switch scope & focus
    await user.click(screen.getByRole('button', { name: 'This Year' }))
    await user.click(screen.getByRole('button', { name: 'Wealth & Invest' }))
    await waitFor(() => {
      expect(pre.textContent).toContain('Active scope: Year 2026')
    })

    vi.mocked(groqToolCall).mockResolvedValue({ queries: [{ records: 'spending', group_by: 'category' }] })

    // Send via multiline textarea Enter
    const textarea = screen.getByLabelText('Ask AI Financial Advisor')
    await user.type(textarea, 'How are my finances overall?{Enter}')
    expect(await screen.findByText('Your all-time picture looks solid.')).toBeInTheDocument()

    // The answer is written from the looked-up records, which the user can open
    expect(vi.mocked(groqChatStream).mock.calls[0][1]).toContain('Lookup 1: spending')
    expect(screen.getByRole('button', { name: /^Matched \d+ records?$/ })).toBeInTheDocument()

    // Persisted under localStorage key with auto-derived title
    const stored = JSON.parse(localStorage.getItem(ADVISOR_SESSIONS_KEY) ?? '[]')
    expect(stored[0].title).toContain('How are my finances overall?')
    expect(stored[0].focus).toBe('wealth')

    // Regenerate latest reply
    await user.click(screen.getByRole('button', { name: 'Regenerate response' }))
    expect(await screen.findByText('Regenerated fresh take.')).toBeInTheDocument()

    // Start a second conversation via history rail
    await user.click(screen.getByRole('button', { name: /New chat/i }))
    expect(screen.getByText('Your Personal Financial Advisor')).toBeInTheDocument()

    // Search history finds first thread
    await user.type(screen.getByLabelText('Search chat history'), 'finances overall')
    expect(screen.getByText('How are my finances overall?')).toBeInTheDocument()
  })
})
