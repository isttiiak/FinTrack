// @vitest-environment jsdom
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import NotificationBell from './NotificationBell'
import { useDemoStore } from '@/stores/demoStore'
import { setActiveCurrency } from '@/lib/utils'

const navigate = vi.fn()
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }))

describe('NotificationBell reminders', () => {
  beforeEach(() => {
    localStorage.clear()
    setActiveCurrency('BDT')
    useDemoStore.getState().enterDemo()
    useDemoStore.setState({ notifications: [], recurringRules: [] })
  })
  afterEach(() => useDemoStore.getState().exitDemo())

  it('counts new reminders until the bell is opened, and opens the person', async () => {
    const user = userEvent.setup()
    render(<QueryClientProvider client={new QueryClient()}><NotificationBell /></QueryClientProvider>)
    await user.click(await screen.findByRole('button', { name: 'Notifications (2 unread)' }))
    expect(screen.getByRole('button', { name: 'Notifications' })).toBeInTheDocument()
    expect(screen.getByText(/Overdue by 4 days/)).toBeInTheDocument()
    expect(screen.queryByText('No notifications yet.')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Overdue by 4 days/ }))
    expect(navigate).toHaveBeenCalledWith({ to: '/ledger/$personId', params: { personId: 'p2' } })
  })
})
