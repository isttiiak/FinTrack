// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import EventForm from './EventForm'
import { useDemoStore } from '@/stores/demoStore'
import { useUIStore } from '@/stores/uiStore'
import { setActiveCurrency } from '@/lib/utils'

function renderForm(props: Partial<React.ComponentProps<typeof EventForm>> = {}) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const onClose = props.onClose ?? vi.fn()
  const onCreated = props.onCreated ?? vi.fn()
  const utils = render(
    <QueryClientProvider client={qc}>
      <EventForm onClose={onClose} onCreated={onCreated} {...props} />
    </QueryClientProvider>,
  )
  return { ...utils, onClose, onCreated }
}

describe('EventForm', () => {
  beforeEach(() => {
    setActiveCurrency('BDT')
    useDemoStore.getState().enterDemo()
    useUIStore.setState({ toasts: [] })
  })

  afterEach(() => {
    useDemoStore.getState().exitDemo()
    useUIStore.setState({ toasts: [] })
  })

  it('rejects end_date before start_date and creates a valid event in demo mode', async () => {
    const user = userEvent.setup()
    const { onClose, onCreated } = renderForm()

    await user.type(screen.getByPlaceholderText(/Cox's Bazar Trip/i), 'Sylhet Weekend')
    const startInput = screen.getByLabelText('Start date')
    const endInput = screen.getByLabelText('End date')

    await user.clear(startInput)
    await user.type(startInput, '2026-12-20')
    await user.type(endInput, '2026-12-18')

    await user.click(screen.getByRole('button', { name: 'Create event' }))
    expect(await screen.findByText('End date must be on or after start date')).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()

    await user.clear(endInput)
    await user.type(endInput, '2026-12-22')
    await user.type(screen.getByPlaceholderText(/Leave empty or set a target/i), '8000')
    await user.click(screen.getByRole('button', { name: 'Create event' }))

    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1)
    })
    expect(onCreated).toHaveBeenCalledTimes(1)

    const created = useDemoStore.getState().events[0]
    expect(created).toMatchObject({
      name: 'Sylhet Weekend',
      start_date: '2026-12-20',
      end_date: '2026-12-22',
      budget: 8000,
      status: 'active',
    })
  })

  it('blocks descriptions longer than 500 characters via validation', async () => {
    const user = userEvent.setup()
    const { onClose } = renderForm()

    await user.type(screen.getByPlaceholderText(/Cox's Bazar Trip/i), 'Long Notes Event')
    const notesInput = screen.getByPlaceholderText(/Hotel, tickets, group dinner/i)
    notesInput.removeAttribute('maxlength')
    // Pasted, not typed: 501 separate keystrokes time out on slower machines
    await user.click(notesInput)
    await user.paste('a'.repeat(501))
    expect(notesInput).toHaveValue('a'.repeat(501))

    await user.click(screen.getByRole('button', { name: 'Create event' }))
    expect(await screen.findByText('Notes must be 500 characters or less')).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
  })
})
