// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import DeleteButton from './DeleteButton'
import ConfirmDialog from './ConfirmDialog'
import { useConfirmStore } from '@/stores/confirmStore'

describe('DeleteButton + ConfirmDialog', () => {
  beforeEach(() => {
    useConfirmStore.setState({ open: false, step: 1, config: null, _resolve: null })
  })

  it('uses custom title and runs onConfirm once after a single 2-step confirmation', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()

    render(
      <>
        <DeleteButton
          title="Remove Alice?"
          description="This removes the person and all their ledger entries permanently."
          itemName="Alice"
          onConfirm={onConfirm}
        />
        <ConfirmDialog />
      </>,
    )

    await user.click(screen.getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText('Remove Alice?')).toBeInTheDocument()
    expect(screen.getByText('Alice')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Delete →' }))
    expect(await screen.findByText('Are you absolutely sure?')).toBeInTheDocument()
    expect(screen.getByText(/cannot be undone/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Yes, permanently delete' }))
    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1))
  })

  it('shows undoable copy on step 2 when undoable is true', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()

    render(
      <>
        <DeleteButton undoable onConfirm={onConfirm} />
        <ConfirmDialog />
      </>,
    )

    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await user.click(await screen.findByRole('button', { name: 'Delete →' }))
    expect(await screen.findByText(/undo it for a few seconds/i)).toBeInTheDocument()
    expect(screen.queryByText(/cannot be undone/i)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Yes, permanently delete' }))
    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1))
  })
})
