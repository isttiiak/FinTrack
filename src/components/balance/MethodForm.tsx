import { useState } from 'react'
import { motion } from 'framer-motion'
import PaymentMethodPicker from '@/components/common/PaymentMethodPicker'
import SmartAmountInput from '@/components/common/SmartAmountInput'
import { useSetMethodAmount } from '@/hooks/useBalance'
import type { MethodAmount } from '@/lib/balance'
import { formatCurrency, getActiveCurrencySymbol, round2 } from '@/lib/utils'
import BalanceModal from './BalanceModal'

const MAX_AMOUNT = 9999999999.99

interface MethodFormProps {
  /** The method to update, or null to pick a new one */
  current: MethodAmount | null
  onClose: () => void
  onStop: (method: MethodAmount) => void
}

/** Says how much of the total one method holds. The total itself never changes here. */
export default function MethodForm({ current, onClose, onStop }: MethodFormProps) {
  const [method, setMethod] = useState<string | undefined>(current?.option.method)
  const [account, setAccount] = useState<string | undefined>(current?.option.account)
  const [amount, setAmount] = useState<number | undefined>()
  const [error, setError] = useState<{ method?: string; amount?: string }>({})
  const { mutateAsync: save, isPending } = useSetMethodAmount()

  const difference = current && amount !== undefined ? round2(amount - current.amount) : null

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const next = {
      method: method ? undefined : 'Choose a method',
      amount: amount === undefined ? 'Enter a valid amount'
        : amount < 0 ? 'The amount cannot be below zero'
        : amount > MAX_AMOUNT ? 'Amount exceeds maximum limit' : undefined,
    }
    setError(next)
    if (!method || amount === undefined || next.amount) return
    try {
      await save({ method, account, amount: round2(amount) })
      onClose()
    } catch {
      // useSetMethodAmount shows the error; keep the form open to retry
    }
  }

  return (
    <BalanceModal
      title={current ? current.option.label : 'Add a method'}
      sub="Enter what it holds right now. Your total stays the same."
      onClose={onClose}
    >
      <form onSubmit={submit} className="balf-form" noValidate>
        {!current && (
          <div className="balf-field">
            <PaymentMethodPicker
              label="Method"
              placeOnly
              method={method}
              account={account}
              onMethodChange={setMethod}
              onAccountChange={setAccount}
            />
            {error.method && <p className="balf-error">{error.method}</p>}
          </div>
        )}
        <div className="balf-field">
          <label className="balf-label" htmlFor="balf-method-amount">What it has now ({getActiveCurrencySymbol()})</label>
          <SmartAmountInput
            id="balf-method-amount"
            value={amount}
            onChange={setAmount}
            placeholder="0.00"
            className={`balf-input balf-amount${error.amount ? ' balf-input-error' : ''}`}
            autoFocus={!!current}
          />
          {error.amount && <p className="balf-error">{error.amount}</p>}
          {current && difference !== null && (
            <p className="balf-hint">
              {difference === 0
                ? 'Same as the app has.'
                : `${formatCurrency(Math.abs(difference))} ${difference > 0 ? 'more' : 'less'} than the ${formatCurrency(current.amount)} in the app.`}
            </p>
          )}
        </div>
        <div className="balf-actions">
          {current && (
            <button type="button" className="balf-stop" onClick={() => onStop(current)}>Remove</button>
          )}
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <motion.button type="submit" className="btn-primary balf-submit" disabled={isPending} whileTap={{ scale: 0.97 }}>
            {isPending ? <span className="balf-spinner" aria-label="Saving" /> : 'Save amount'}
          </motion.button>
        </div>
      </form>
    </BalanceModal>
  )
}
