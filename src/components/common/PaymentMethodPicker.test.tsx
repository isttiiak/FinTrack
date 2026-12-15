// @vitest-environment jsdom
import { useRef, useState } from 'react'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PaymentMethodPicker from './PaymentMethodPicker'
import { setActiveCurrency } from '@/lib/utils'
import { getMfsProviders, getBankAccounts } from '@/lib/paymentMethodPrefs'

function PickerHarness({
  initialMethod,
  initialAccount,
  onChange,
}: {
  initialMethod?: string
  initialAccount?: string
  onChange: (next: { method: string | undefined; account: string | undefined }) => void
}) {
  const [method, setMethod] = useState<string | undefined>(initialMethod)
  const [account, setAccount] = useState<string | undefined>(initialAccount)
  const latest = useRef({ method: initialMethod, account: initialAccount })

  return (
    <PaymentMethodPicker
      method={method}
      account={account}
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

  it('switches between None, Cash, MFS, Card, and Bank Transfer groups', async () => {
    const user = userEvent.setup()
    const spy = vi.fn()

    render(<PickerHarness onChange={spy} />)

    // Cash
    await user.click(screen.getByRole('button', { name: /Cash/i }))
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ account: 'Cash' }))
    expect(screen.getByText('auto')).toBeInTheDocument()

    // MFS auto-selects the first provider (bKash) and allows switching sub-chips
    await user.click(screen.getByRole('button', { name: /MFS/i }))
    expect(screen.getByRole('button', { name: 'bKash' })).toHaveClass('pmp-sub-active')
    await user.click(screen.getByRole('button', { name: 'Nagad' }))
    expect(screen.getByRole('button', { name: 'Nagad' })).toHaveClass('pmp-sub-active')
    expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ account: 'Nagad' }))

    // Card shows bank account dropdown
    await user.click(screen.getByRole('button', { name: /Card/i }))
    const select = screen.getByLabelText('Account / Bank') as HTMLSelectElement
    await user.selectOptions(select, 'BRAC Bank Savings')
    expect(select.value).toBe('BRAC Bank Savings')
    expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ account: 'BRAC Bank Savings' }))

    // Bank Transfer also offers bank account dropdown
    await user.click(screen.getByRole('button', { name: /Bank Transfer/i }))
    expect(screen.getByLabelText('Account / Bank')).toBeInTheDocument()

    // None clears both method and account
    await user.click(screen.getByRole('button', { name: 'None' }))
    expect(spy).toHaveBeenLastCalledWith({ method: undefined, account: undefined })
    await waitFor(() => {
      expect(screen.queryByLabelText('Account / Bank')).not.toBeInTheDocument()
    })
  })

  it('supports adding custom MFS providers and custom bank accounts', async () => {
    const user = userEvent.setup()
    const spy = vi.fn()

    render(<PickerHarness onChange={spy} />)

    // Custom MFS provider
    await user.click(screen.getByRole('button', { name: /MFS/i }))
    await user.click(screen.getByRole('button', { name: /Add provider/i }))
    await user.type(screen.getByPlaceholderText(/provider name/i), 'Upay')
    await user.click(screen.getByRole('button', { name: /Save/i }))

    expect(screen.getByRole('button', { name: 'Upay' })).toHaveClass('pmp-sub-active')
    expect(getMfsProviders()).toContain('MFS - Upay')

    // Custom bank account under Card
    await user.click(screen.getByRole('button', { name: /Card/i }))
    await user.click(screen.getByRole('button', { name: /Custom/i }))
    await user.type(screen.getByPlaceholderText(/Enter account name/i), 'City Bank Amex')
    await user.click(screen.getByRole('button', { name: 'Save custom account' }))

    expect((screen.getByLabelText('Account / Bank') as HTMLSelectElement).value).toBe('City Bank Amex')
    expect(getBankAccounts()).toContain('City Bank Amex')
  })
})
