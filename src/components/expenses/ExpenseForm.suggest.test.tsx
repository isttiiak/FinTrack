// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import ExpenseForm from './ExpenseForm'
import { useDemoStore } from '@/stores/demoStore'
import { setActiveCurrency } from '@/lib/utils'
import { grantAIConsent } from '@/lib/aiPrivacy'
import { groqChat } from '@/lib/groq'

vi.mock('@/lib/groq', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/groq')>()),
  groqChat: vi.fn(),
}))

function renderForm() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><ExpenseForm onClose={vi.fn()} /></QueryClientProvider>)
}

describe('ExpenseForm category suggestions', () => {
  beforeEach(() => {
    localStorage.clear()
    setActiveCurrency('BDT')
    useDemoStore.getState().enterDemo()
    vi.mocked(groqChat).mockReset().mockResolvedValue('Food')
  })
  afterEach(() => {
    useDemoStore.getState().exitDemo()
    localStorage.clear()
  })

  it('asks Groq once per description, not again on every render', async () => {
    localStorage.setItem('groq_api_key', 'gsk_test')
    localStorage.setItem('pencekeep_ai_enabled', 'true')
    grantAIConsent()
    renderForm()
    await userEvent.type(screen.getByPlaceholderText('e.g. Lunch at office'), 'zzqx')
    await act(() => new Promise((r) => setTimeout(r, 3500)))
    expect(groqChat).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: /Food › Food/ })).toBeInTheDocument()
  }, 10_000)

  it('suggests from past entries without AI and applies it', async () => {
    const user = userEvent.setup()
    renderForm()
    await user.type(screen.getByPlaceholderText('e.g. Lunch at office'), 'pharmacy')
    expect(await screen.findByText('Suggested:')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Medical/ }))
    await waitFor(() => expect(screen.queryByText('Suggested:')).not.toBeInTheDocument())
    expect(screen.queryByRole('button', { name: /Select category/i })).not.toBeInTheDocument()
    expect(groqChat).not.toHaveBeenCalled()
  })

  it('fills the form from a pasted payment message without AI', async () => {
    const user = userEvent.setup()
    renderForm()
    await user.click(screen.getByRole('button', { name: 'Paste a payment SMS' }))
    await user.click(screen.getByLabelText('Payment message'))
    await user.paste('Payment Tk 450.00 to KFC Gulshan successful. Fee Tk 0.00. Balance Tk 10.00. TrxID ZZ9 at 24/12/2026 18:05')
    await user.click(screen.getByRole('button', { name: 'Fill' }))
    expect(screen.getByPlaceholderText('0.00')).toHaveValue('450')
    expect(screen.getByPlaceholderText('e.g. Lunch at office')).toHaveValue('KFC Gulshan')
    expect(screen.getByLabelText('Date')).toHaveValue('2026-12-24')
    expect(groqChat).not.toHaveBeenCalled()
  })

  it('repeats an entry dated today, without its finished event or receipt', () => {
    const done = { ...useDemoStore.getState().events[0], status: 'completed' as const }
    const source = {
      ...useDemoStore.getState().transactions.find((t) => t.id === 't11')!,
      event: done, receipt_path: 'u/transactions/x.jpg', txn_date: '2026-01-01',
    }
    const qc = new QueryClient()
    render(<QueryClientProvider client={qc}><ExpenseForm repeatOf={source} onClose={vi.fn()} /></QueryClientProvider>)
    expect(screen.getByText('Repeat transaction')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('0.00')).toHaveValue('4200')
    expect(screen.getByLabelText('Date')).not.toHaveValue('2026-01-01')
    expect(screen.getByRole('button', { name: /Select category/i })).toBeInTheDocument()
  })
})
