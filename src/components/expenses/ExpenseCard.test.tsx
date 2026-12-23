// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import ExpenseCard from './ExpenseCard'
import ConfirmDialog from '@/components/common/ConfirmDialog'
import ToastContainer from '@/components/common/ToastContainer'
import { useDemoStore } from '@/stores/demoStore'
import { useConfirmStore } from '@/stores/confirmStore'
import { useUIStore } from '@/stores/uiStore'
import { setActiveCurrency } from '@/lib/utils'

const mockNavigate = vi.fn()

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mockNavigate,
}))

describe('ExpenseCard', () => {
  beforeEach(() => {
    mockNavigate.mockReset()
    setActiveCurrency('BDT')
    useDemoStore.getState().enterDemo()
    useUIStore.setState({ toasts: [] })
    useConfirmStore.setState({ open: false, step: 1, config: null, _resolve: null })
  })

  afterEach(() => {
    useDemoStore.getState().exitDemo()
    useUIStore.setState({ toasts: [] })
    useConfirmStore.setState({ open: false, step: 1, config: null, _resolve: null })
  })

  it('triggers onEdit and supports 2-step delete with Undo toast restoration', async () => {
    const user = userEvent.setup()
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const txn = useDemoStore.getState().transactions.find((t) => t.id === 't2')!
    const onEdit = vi.fn()

    const { container } = render(
      <QueryClientProvider client={qc}>
        <ExpenseCard txn={txn} onEdit={onEdit} />
        <ConfirmDialog />
        <ToastContainer />
      </QueryClientProvider>,
    )

    expect(screen.getByText('Lunch at office')).toBeInTheDocument()

    // Reveal action buttons via touchStart (works deterministically in jsdom)
    const card = container.querySelector('.expense-card')!
    fireEvent.touchStart(card)

    const editBtn = await screen.findByRole('button', { name: /Edit/i })
    await user.click(editBtn)
    expect(onEdit).toHaveBeenCalledWith(txn)

    // Delete → 2-step ConfirmDialog → Toast with Undo
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText('Delete this entry?')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Delete →/i }))

    expect(await screen.findByText('Are you absolutely sure?')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Yes, permanently delete/i }))

    await waitFor(() => {
      expect(useDemoStore.getState().transactions.some((t) => t.id === txn.id)).toBe(false)
    })
    expect(await screen.findByText('Transaction deleted')).toBeInTheDocument()

    // Clicking Undo restores the deleted transaction
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => {
      expect(useDemoStore.getState().transactions.some((t) => t.id === txn.id)).toBe(true)
    })
    expect(await screen.findByText('Transaction restored')).toBeInTheDocument()
  })

  it('supports 1-click assigning an untagged expense to an open event', async () => {
    const user = userEvent.setup()
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const txn = useDemoStore.getState().transactions.find((t) => t.id === 't2')!
    const openEvents = useDemoStore.getState().events.filter((e) => e.status === 'active')

    const { container } = render(
      <QueryClientProvider client={qc}>
        <ExpenseCard txn={txn} onEdit={vi.fn()} activeEvents={openEvents} />
        <ToastContainer />
      </QueryClientProvider>,
    )

    const card = container.querySelector('.expense-card')!
    fireEvent.touchStart(card)

    await user.click(await screen.findByRole('button', { name: /Event/i }))
    await user.click(await screen.findByRole('menuitem', { name: /Cox's Bazar Trip/i }))

    await waitFor(() => {
      const updated = useDemoStore.getState().transactions.find((t) => t.id === txn.id)
      expect(updated?.event_id).toBe('ev1')
    })
  })
})
