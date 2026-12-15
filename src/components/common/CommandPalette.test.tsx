// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import CommandPalette from './CommandPalette'
import { useDemoStore } from '@/stores/demoStore'
import { useUIStore } from '@/stores/uiStore'

const mockNavigate = vi.fn()

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mockNavigate,
}))

function renderPalette() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <CommandPalette />
    </QueryClientProvider>,
  )
}

describe('CommandPalette', () => {
  beforeEach(() => {
    mockNavigate.mockReset()
    useDemoStore.getState().enterDemo()
    useUIStore.setState({ paletteOpen: false })
  })

  afterEach(() => {
    useDemoStore.getState().exitDemo()
    useUIStore.setState({ paletteOpen: false })
  })

  it('opens on Ctrl+K, closes on Escape, filters results, and navigates to matched events', async () => {
    const user = userEvent.setup()
    renderPalette()

    expect(screen.queryByRole('dialog', { name: 'Search and commands' })).not.toBeInTheDocument()

    // Open with Ctrl+K
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    expect(await screen.findByRole('dialog', { name: 'Search and commands' })).toBeInTheDocument()
    expect(screen.getByText('Go to Dashboard')).toBeInTheDocument()

    // Close on Escape
    const input = screen.getByRole('combobox')
    await user.type(input, '{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Search and commands' })).not.toBeInTheDocument()
    })

    // Re-open with Ctrl+K, test empty filter state, then match an event
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    const reopenedInput = await screen.findByRole('combobox')
    await user.type(reopenedInput, 'zzzznotfound')
    expect(screen.getByText(/No matches for “zzzznotfound”/i)).toBeInTheDocument()

    await user.clear(reopenedInput)
    await user.type(reopenedInput, "Cox's Bazar")

    const eventOption = await screen.findByRole('option', { name: /Cox's Bazar Trip/i })
    expect(screen.getByText('Events')).toBeInTheDocument()

    await user.click(eventOption)
    expect(mockNavigate).toHaveBeenCalledWith({
      to: '/events/$eventId',
      params: { eventId: 'ev1' },
    })
    await waitFor(() => {
      expect(useUIStore.getState().paletteOpen).toBe(false)
    })
  })
})
