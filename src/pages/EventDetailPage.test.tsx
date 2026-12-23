// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import EventDetailPage from './EventDetailPage'
import ConfirmDialog from '@/components/common/ConfirmDialog'
import ToastContainer from '@/components/common/ToastContainer'
import { useDemoStore } from '@/stores/demoStore'
import { useConfirmStore } from '@/stores/confirmStore'
import { useUIStore } from '@/stores/uiStore'
import { setActiveCurrency } from '@/lib/utils'

const mockNavigate = vi.fn()
let mockEventId = 'ev1'

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mockNavigate,
  useParams: () => ({ eventId: mockEventId }),
}))

function renderPage(eventId: string) {
  mockEventId = eventId
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={qc}>
      <EventDetailPage />
      <ConfirmDialog />
      <ToastContainer />
    </QueryClientProvider>,
  )
}

describe('EventDetailPage', () => {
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

  it('shows Event not found for an invalid eventId without rendering an error banner', async () => {
    renderPage('not-a-valid-uuid')
    expect(await screen.findByText('Event not found')).toBeInTheDocument()
    expect(screen.queryByText(/Couldn't load this event/i)).not.toBeInTheDocument()
  })

  it('displays Completed instead of Ongoing in the Timeline KPI for a completed open-ended event', async () => {
    useDemoStore.getState().updateEvent('ev1', { status: 'completed', end_date: null })
    renderPage('ev1')

    expect(await screen.findByText("Cox's Bazar Trip")).toBeInTheDocument()
    expect(screen.getByText('Completed')).toBeInTheDocument()
    expect(screen.queryByText('Ongoing')).not.toBeInTheDocument()
  })

  it('requires confirmation before deleting an event category and shows affected transaction count', async () => {
    const user = userEvent.setup()
    renderPage('ev1')

    expect(await screen.findByText("Cox's Bazar Trip")).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: 'Delete Hotel' }))

    expect(await screen.findByText('Delete event category?')).toBeInTheDocument()
    expect(screen.getByText(/1 transaction using this category will become uncategorised/i)).toBeInTheDocument()
    expect(useDemoStore.getState().categories.some((c) => c.id === 'evc1')).toBe(true)

    await user.click(screen.getByRole('button', { name: /Delete →/i }))
    await user.click(await screen.findByRole('button', { name: /Yes, permanently delete/i }))

    await waitFor(() => {
      expect(useDemoStore.getState().categories.some((c) => c.id === 'evc1')).toBe(false)
    })
  })

  it('promotes an Income event category into the Income group and blocks duplicate main category names', async () => {
    const user = userEvent.setup()
    useDemoStore.getState().addCategory({
      id: 'evc-inc',
      user_id: 'demo',
      name: 'Trip Refund',
      main_group: 'Event',
      type: 'Income',
      color_hex: '#4FA981',
      is_default: false,
      event_id: 'ev1',
      created_at: '',
    })
    useDemoStore.getState().addCategory({
      id: 'evc-dup',
      user_id: 'demo',
      name: 'food',
      main_group: 'Event',
      type: 'Expense',
      color_hex: '#C2A24E',
      is_default: false,
      event_id: 'ev1',
      created_at: '',
    })

    renderPage('ev1')
    expect(await screen.findByText("Cox's Bazar Trip")).toBeInTheDocument()

    // Promoting a duplicate name shows an error and leaves the category event-scoped
    await user.click(await screen.findByRole('button', { name: 'Promote food to main categories' }))
    expect(await screen.findByText('Main category "food" already exists')).toBeInTheDocument()
    expect(useDemoStore.getState().categories.find((c) => c.id === 'evc-dup')?.event_id).toBe('ev1')

    // Promoting an Income event category places it in main_group 'Income'
    await user.click(screen.getByRole('button', { name: 'Promote Trip Refund to main categories' }))
    await waitFor(() => {
      const promoted = useDemoStore.getState().categories.find((c) => c.id === 'evc-inc')
      expect(promoted?.event_id).toBeNull()
      expect(promoted?.main_group).toBe('Income')
    })
  })

  it('shows budget threshold warning banner at 80%+ and exceeded banner over 100%', async () => {
    useDemoStore.getState().updateEvent('ev1', { budget: 9000 })
    const { unmount } = renderPage('ev1')
    expect(await screen.findByText(/Approaching budget/i)).toBeInTheDocument()
    unmount()

    useDemoStore.getState().updateEvent('ev1', { budget: 5000 })
    renderPage('ev1')
    expect(await screen.findByText(/Over budget by/i)).toBeInTheDocument()
  })

  it('prompts for an end date when marking an open-ended event as past', async () => {
    const user = userEvent.setup()
    renderPage('ev1')

    expect(await screen.findByText("Cox's Bazar Trip")).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Mark Past' }))

    const dialog = await screen.findByRole('dialog', { name: 'Mark event as past' })
    expect(dialog).toBeInTheDocument()

    const dateInput = dialog.querySelector('input[type="date"]') as HTMLInputElement
    await user.clear(dateInput)
    await user.type(dateInput, '2026-12-25')

    const confirmBtn = dialog.querySelector('.edp-modal-submit') as HTMLButtonElement
    await user.click(confirmBtn)

    await waitFor(() => {
      const updated = useDemoStore.getState().events.find((e) => e.id === 'ev1')
      expect(updated?.status).toBe('completed')
      expect(updated?.end_date).toBe('2026-12-25')
    })
  })

  it('filters event transactions by search query and category chips', async () => {
    const user = userEvent.setup()
    renderPage('ev1')

    expect(await screen.findByText('Sea view hotel room')).toBeInTheDocument()
    expect(screen.getByText('Seafood dinner by beach')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Hotel' }))
    expect(screen.getByText('Sea view hotel room')).toBeInTheDocument()
    expect(screen.queryByText('Seafood dinner by beach')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'All categories' }))
    await user.click(screen.getByRole('button', { name: /Search/i }))
    await user.type(await screen.findByPlaceholderText('Search event transactions…'), 'snacks')
    expect(screen.getByText('Beach snacks & water')).toBeInTheDocument()
    expect(screen.queryByText('Sea view hotel room')).not.toBeInTheDocument()
  })

  it('links an existing regular transaction into the event and duplicates event categories', async () => {
    const user = userEvent.setup()
    renderPage('ev1')

    expect(await screen.findByText("Cox's Bazar Trip")).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Link existing/i }))
    const linkDialog = await screen.findByRole('dialog', { name: 'Link existing transactions' })
    expect(linkDialog).toBeInTheDocument()

    // Select 'Lunch at office' (id t2) and link it
    const lunchRow = await screen.findByText('Lunch at office')
    await user.click(lunchRow)
    await user.click(screen.getByRole('button', { name: /Link 1 transaction/i }))

    await waitFor(() => {
      expect(useDemoStore.getState().transactions.find((t) => t.id === 't2')?.event_id).toBe('ev1')
    })

    // Duplicate event copies its event-scoped categories
    await user.click(screen.getByRole('button', { name: 'Duplicate' }))
    await waitFor(() => {
      const copy = useDemoStore.getState().events.find((e) => e.name === "Cox's Bazar Trip (Copy)")
      expect(copy).toBeDefined()
      const copyCats = useDemoStore.getState().categories.filter((c) => c.event_id === copy!.id)
      expect(copyCats.map((c) => c.name).sort()).toEqual(['Boat & Sightseeing', 'Hotel'])
    })
  })
})
