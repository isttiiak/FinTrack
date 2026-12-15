// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import ExpenseForm from './ExpenseForm'
import { useDemoStore } from '@/stores/demoStore'
import { useUIStore } from '@/stores/uiStore'
import { setActiveCurrency } from '@/lib/utils'

function renderForm(props: Partial<React.ComponentProps<typeof ExpenseForm>> = {}) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const onClose = props.onClose ?? vi.fn()
  const utils = render(
    <QueryClientProvider client={qc}>
      <ExpenseForm onClose={onClose} {...props} />
    </QueryClientProvider>,
  )
  return { ...utils, onClose }
}

describe('ExpenseForm', () => {
  beforeEach(() => {
    localStorage.clear()
    setActiveCurrency('BDT')
    useDemoStore.getState().enterDemo()
    useUIStore.setState({ toasts: [] })
  })

  afterEach(() => {
    useDemoStore.getState().exitDemo()
    useUIStore.setState({ toasts: [] })
    localStorage.clear()
  })

  it('requires a category when no event is selected and submits a valid expense payload', async () => {
    const user = userEvent.setup()
    const { onClose } = renderForm()

    const amountInput = screen.getByPlaceholderText('0.00')
    await user.clear(amountInput)
    await user.type(amountInput, '150*2')

    // Submitting without a category or event shows validation error
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Select a category')).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()

    // Select a regular category and enter a description
    await user.click(screen.getByRole('button', { name: /Select category/i }))
    await user.click(await screen.findByRole('button', { name: 'Food' }))
    await waitFor(() => {
      expect(screen.queryByPlaceholderText('Search categories…')).not.toBeInTheDocument()
    })
    await user.type(screen.getByPlaceholderText('e.g. Lunch at office'), 'Team lunch')

    await user.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1)
    })

    const newest = useDemoStore.getState().transactions[0]
    expect(newest).toMatchObject({
      type: 'Expense',
      amount: 300,
      category_id: 'c1',
      description: 'Team lunch',
      event_id: null,
      payment_method: 'Cash',
      account: 'Cash',
    })
  })

  it('allows omitting category when an event is chosen and clears event-only categories if event is deselected', async () => {
    const user = userEvent.setup()
    const { onClose } = renderForm()

    const amountInput = screen.getByPlaceholderText('0.00')
    await user.type(amountInput, '500')

    // Selecting an active event makes Category optional
    await user.click(screen.getByRole('button', { name: /Cox's Bazar Trip/i }))
    expect(screen.getByText(/optional — uses Cox's Bazar Trip/i)).toBeInTheDocument()

    // Pick an event-scoped category ('Hotel', id 'evc1')
    await user.click(screen.getByRole('button', { name: /Optional — defaults to Cox's Bazar Trip/i }))
    await user.click(await screen.findByRole('button', { name: 'Hotel' }))
    await waitFor(() => {
      expect(screen.queryByPlaceholderText('Search categories…')).not.toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: /Cox's Bazar Trip \/ Hotel/i })).toBeInTheDocument()

    // Deselecting the event clears the event-scoped category so it cannot leak
    const eventChips = document.querySelector('.ef-event-chips') as HTMLElement
    await user.click(within(eventChips).getByRole('button', { name: 'None' }))
    expect(screen.getByRole('button', { name: /Select category/i })).toBeInTheDocument()

    // Re-select event only (no category) and submit successfully
    await user.click(screen.getByRole('button', { name: /Cox's Bazar Trip/i }))
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1)
    })

    const newest = useDemoStore.getState().transactions[0]
    expect(newest).toMatchObject({
      type: 'Expense',
      amount: 500,
      event_id: 'ev1',
      category_id: null,
    })
  })
})
