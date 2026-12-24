// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import BulkEditBar from './BulkEditBar'
import ConfirmDialog from '@/components/common/ConfirmDialog'
import ToastContainer from '@/components/common/ToastContainer'
import { useDemoStore } from '@/stores/demoStore'
import { useUIStore } from '@/stores/uiStore'

const pick = (...ids: string[]) => ids.map((id) => useDemoStore.getState().transactions.find((t) => t.id === id)!)

function renderBar(ids: string[]) {
  const onClose = vi.fn()
  render(
    <QueryClientProvider client={new QueryClient()}>
      <BulkEditBar selected={pick(...ids)} total={9} categories={useDemoStore.getState().categories} onSelectAll={vi.fn()} onClose={onClose} />
      <ConfirmDialog />
      <ToastContainer />
    </QueryClientProvider>,
  )
  return onClose
}

describe('BulkEditBar', () => {
  beforeEach(() => {
    useDemoStore.getState().enterDemo()
    useUIStore.setState({ toasts: [] })
  })
  afterEach(() => useDemoStore.getState().exitDemo())

  it('changes the category of every selected entry, and Undo restores each original', async () => {
    const user = userEvent.setup()
    const onClose = renderBar(['t2', 't3'])
    await user.selectOptions(screen.getByLabelText('Change category'), 'c6')
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(pick('t2', 't3').map((t) => t.category_id)).toEqual(['c6', 'c6'])
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(pick('t2', 't3').map((t) => t.category_id)).toEqual(['c1', 'c2']))
  })

  it('deletes after confirming, and Undo brings them back', async () => {
    const user = userEvent.setup()
    renderBar(['t2', 't3'])
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await user.click(await screen.findByRole('button', { name: /Delete →/i }))
    await user.click(await screen.findByRole('button', { name: /Yes, permanently delete/i }))
    await waitFor(() => expect(pick('t2', 't3')).toEqual([undefined, undefined]))
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(pick('t2', 't3').every(Boolean)).toBe(true))
  })

  it('offers no category for a mix of income and expenses', () => {
    renderBar(['t1', 't2'])
    expect(screen.getByLabelText('Change category')).toBeDisabled()
  })
})
