// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import SmartAmountInput from './SmartAmountInput'

describe('SmartAmountInput', () => {
  it('evaluates arithmetic expressions live and collapses to the rounded result on blur', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()

    render(<SmartAmountInput value={undefined} onChange={onChange} placeholder="0.00" />)
    const input = screen.getByPlaceholderText('0.00') as HTMLInputElement

    await user.click(input)
    // Operator chips appear while focused
    expect(screen.getByRole('button', { name: '+' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '×' })).toBeInTheDocument()

    await user.type(input, '60*4')
    expect(onChange).toHaveBeenLastCalledWith(240)
    expect(screen.getByText('= 240')).toBeInTheDocument()

    // Clicking an operator chip inserts its character and keeps evaluating
    await user.click(screen.getByRole('button', { name: '+' }))
    await user.type(input, '10')
    expect(onChange).toHaveBeenLastCalledWith(250)
    expect(screen.getByText('= 250')).toBeInTheDocument()

    // Blur collapses the expression into its evaluated number
    await user.tab()
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: '+' })).not.toBeInTheDocument()
    })
    expect(input.value).toBe('250')
  })

  it('emits NaN on trailing-operator or division-by-zero expressions and shows blur feedback', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()

    render(<SmartAmountInput value={undefined} onChange={onChange} placeholder="0.00" />)
    const input = screen.getByPlaceholderText('0.00') as HTMLInputElement

    await user.click(input)
    await user.type(input, '100+')
    expect(Number.isNaN(onChange.mock.calls.at(-1)?.[0])).toBe(true)
    expect(screen.getByText('keep typing…')).toBeInTheDocument()

    await user.tab()
    await waitFor(() => {
      expect(screen.getByText('Invalid expression — finish typing or clear')).toBeInTheDocument()
    })

    await user.clear(input)
    await user.type(input, '500/0')
    expect(Number.isNaN(onChange.mock.calls.at(-1)?.[0])).toBe(true)
    expect(screen.getByText("can't divide by zero")).toBeInTheDocument()
  })

  it('emits null when cleared instead of reverting to initial value, and syncs external resets', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()

    const { rerender } = render(
      <SmartAmountInput value={350} onChange={onChange} placeholder="0.00" />,
    )
    const input = screen.getByPlaceholderText('0.00') as HTMLInputElement
    expect(input.value).toBe('350')

    await user.clear(input)
    expect(onChange).toHaveBeenLastCalledWith(null)
    expect(input.value).toBe('')

    rerender(<SmartAmountInput value={999} onChange={onChange} placeholder="0.00" />)
    expect(input.value).toBe('999')
  })
})
