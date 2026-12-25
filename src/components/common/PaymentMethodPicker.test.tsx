// @vitest-environment jsdom
import { useRef, useState } from 'react'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PaymentMethodPicker from './PaymentMethodPicker'
import { setActiveCurrency } from '@/lib/utils'
import { getMfsProviders, getBankAccounts, setBankAccounts } from '@/lib/paymentMethodPrefs'

function PickerHarness({
  initialMethod,
  initialAccount,
  direction,
  onChange,
}: {
  initialMethod?: string
  initialAccount?: string
  direction?: 'in' | 'out'
  onChange: (next: { method: string | undefined; account: string | undefined }) => void
}) {
  const [method, setMethod] = useState<string | undefined>(initialMethod)
  const [account, setAccount] = useState<string | undefined>(initialAccount)
  const latest = useRef({ method: initialMethod, account: initialAccount })

  return (
    <PaymentMethodPicker
      method={method}
      account={account}
      direction={direction}
      onMethodChange={(m) => {
        latest.current = { ...latest.current, method: m }
        setMethod(m)
        onChange(latest.current)
      }}
      onAccountChange={(a) => {
        latest.current = { ...latest.current, account: a }
        setAccount(a)
        onChange(latest.current)
      }}
    />
  )
}

describe('PaymentMethodPicker', () => {
  beforeEach(() => {
    localStorage.clear()
    setActiveCurrency('BDT')
  })

  const chip = (name: string) => screen.getByRole('button', { name })

  it('picks cash, a wallet or a bank in one tap and fills both fields', async () => {
    const user = userEvent.setup()
    const spy = vi.fn()
    render(<PickerHarness onChange={spy} />)

    await user.click(chip('Cash'))
    expect(spy).toHaveBeenLastCalledWith({ method: 'Cash', account: 'Cash' })

    await user.click(chip('Nagad'))
    expect(spy).toHaveBeenLastCalledWith({ method: 'MFS - Nagad', account: 'Nagad' })
    expect(chip('Nagad')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('group', { name: 'Card or transfer' })).not.toBeInTheDocument()

    await user.click(chip('Prime Bank'))
    expect(spy).toHaveBeenLastCalledWith({ method: 'Card', account: 'Prime Bank' })

    await user.click(chip('None'))
    expect(spy).toHaveBeenLastCalledWith({ method: undefined, account: undefined })
    await waitFor(() => {
      expect(screen.queryByRole('group', { name: 'Card or transfer' })).not.toBeInTheDocument()
    })
  })

  it('remembers Card or Transfer for the next bank payment', async () => {
    const user = userEvent.setup()
    const spy = vi.fn()
    const { unmount } = render(<PickerHarness onChange={spy} />)

    await user.click(chip('Prime Bank'))
    await user.click(chip('Transfer'))
    expect(spy).toHaveBeenLastCalledWith({ method: 'Bank Transfer', account: 'Prime Bank' })
    unmount()

    render(<PickerHarness onChange={spy} />)
    await user.click(chip('Islami Bank'))
    expect(spy).toHaveBeenLastCalledWith({ method: 'Bank Transfer', account: 'Islami Bank' })
  })

  it('says "Received in" and starts on Transfer for money in', async () => {
    const user = userEvent.setup()
    const spy = vi.fn()
    render(<PickerHarness direction="in" onChange={spy} />)

    expect(screen.getByRole('group', { name: 'Received in' })).toBeInTheDocument()
    await user.click(chip('Prime Bank'))
    expect(spy).toHaveBeenLastCalledWith({ method: 'Bank Transfer', account: 'Prime Bank' })
  })

  it('shows an old entry as it was saved, without changing it', async () => {
    const user = userEvent.setup()
    const spy = vi.fn()
    const { unmount } = render(<PickerHarness initialMethod="MFS - Upay" initialAccount="Upay" onChange={spy} />)
    expect(chip('Upay')).toHaveAttribute('aria-pressed', 'true')

    // Still there to go back to after trying another option
    await user.click(chip('Cash'))
    await user.click(chip('Upay'))
    expect(spy).toHaveBeenLastCalledWith({ method: 'MFS - Upay', account: 'Upay' })
    unmount()
    spy.mockClear()

    // A transfer with no bank keeps Transfer when the bank is filled in
    render(<PickerHarness initialMethod="Bank Transfer" onChange={spy} />)
    expect(chip('Bank not set')).toHaveAttribute('aria-pressed', 'true')
    expect(spy).not.toHaveBeenCalled()
    await user.click(chip('Prime Bank'))
    expect(spy).toHaveBeenLastCalledWith({ method: 'Bank Transfer', account: 'Prime Bank' })
  })

  it('adds a wallet or a bank, and Enter does not submit the form around it', async () => {
    const user = userEvent.setup()
    const spy = vi.fn()
    const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault())
    render(<form onSubmit={onSubmit}><PickerHarness onChange={spy} /></form>)

    await user.click(chip('Add'))
    await user.type(screen.getByRole('textbox', { name: 'MFS provider name' }), 'Upay{Enter}')
    expect(spy).toHaveBeenLastCalledWith({ method: 'MFS - Upay', account: 'Upay' })
    expect(getMfsProviders()).toContain('MFS - Upay')

    await user.click(chip('Add'))
    await user.click(within(screen.getByRole('group', { name: 'What to add' })).getByRole('button', { name: 'Bank' }))
    await user.type(screen.getByRole('textbox', { name: 'Bank account name' }), 'City Bank Amex')
    await user.click(chip('Save'))
    expect(spy).toHaveBeenLastCalledWith({ method: 'Card', account: 'City Bank Amex' })
    expect(getBankAccounts()).toContain('City Bank Amex')

    // A name that is already listed is selected, not added twice
    await user.click(chip('Add'))
    await user.type(screen.getByRole('textbox', { name: 'MFS provider name' }), 'bkash{Enter}')
    expect(spy).toHaveBeenLastCalledWith({ method: 'MFS - bKash', account: 'bKash' })
    expect(getMfsProviders().filter((m) => m.toLowerCase() === 'mfs - bkash')).toHaveLength(1)
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('folds a long list but always shows the selected option', async () => {
    const user = userEvent.setup()
    setBankAccounts(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'])
    render(<PickerHarness initialMethod="Card" initialAccount="H" onChange={vi.fn()} />)

    expect(chip('H')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('button', { name: 'G' })).not.toBeInTheDocument()
    await user.click(chip('3 more'))
    expect(chip('G')).toBeInTheDocument()
  })
})
