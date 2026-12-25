import { useState } from 'react'
import { ArrowRightLeft, ChevronRight, Plus } from 'lucide-react'
import { useCreateBalanceEntry, useDeleteBalanceEntries } from '@/hooks/useBalance'
import { methodSets } from '@/lib/balance'
import type { MethodAmount, MethodSplit } from '@/lib/balance'
import { SOURCE_ICONS } from '@/lib/paymentSource'
import { cn, formatCurrency, round2, toISODateString } from '@/lib/utils'
import type { BalanceMethodEntry } from '@/types/balance.types'
import MethodForm from './MethodForm'
import MoveForm from './MoveForm'
import './MethodSplitCard.css'

interface MethodSplitCardProps {
  split: MethodSplit
  methodEntries: BalanceMethodEntry[]
}

/** How the total is spread over cash, wallets and banks. */
export default function MethodSplitCard({ split, methodEntries }: MethodSplitCardProps) {
  const [form, setForm] = useState<{ current: MethodAmount | null } | null>(null)
  const [moving, setMoving] = useState(false)
  const { mutate: remove } = useDeleteBalanceEntries()
  const { mutate: createEntry, isPending } = useCreateBalanceEntry()
  const { methods, unassigned } = split
  const sum = round2(methods.reduce((s, m) => s + m.amount, 0))

  function stop(method: MethodAmount) {
    setForm(null)
    remove({
      methodEntries: methodSets(methodEntries, method.option.key),
      message: `${method.option.label} removed. Its money is now not assigned`,
    })
  }

  return (
    <section className="bal-card" aria-labelledby="balm-title">
      <h2 id="balm-title" className="bal-card-title">Where it is</h2>
      {methods.length === 0 ? (
        <p className="bal-card-desc">Optional: say how much is in cash, a wallet or a bank, and each amount follows your entries too.</p>
      ) : (
        <>
          <ul className="balm-list">
            {methods.map((m) => (
              <li key={m.option.key}>
                <button type="button" className="balm-row" onClick={() => setForm({ current: m })}>
                  <span className="balm-icon" aria-hidden="true">{SOURCE_ICONS[m.option.kind]}</span>
                  <span className="balm-name">{m.option.label}</span>
                  <span className={cn('balm-amount', m.amount < 0 && 'bal-negative')}>{formatCurrency(m.amount)}</span>
                  <ChevronRight size={14} className="balm-chevron" aria-hidden="true" />
                </button>
              </li>
            ))}
            <li className="balm-row balm-rest">
              <span className="balm-icon" aria-hidden="true">❔</span>
              <span className="balm-name">Not assigned</span>
              <span className={cn('balm-amount', unassigned < 0 && 'bal-negative')}>{formatCurrency(unassigned)}</span>
            </li>
          </ul>
          {unassigned < 0 && sum >= 0 && (
            <div className="bal-preview">
              <p>Your methods add up to <strong>{formatCurrency(sum)}</strong>, which is more than your total.</p>
              <div className="bal-preview-actions">
                <button
                  type="button"
                  className="btn-primary"
                  disabled={isPending}
                  onClick={() => createEntry({ kind: 'set', amount: sum, entry_date: toISODateString(new Date()), note: null })}
                >
                  Set total to {formatCurrency(sum)}
                </button>
              </div>
            </div>
          )}
        </>
      )}
      <div className="balm-actions">
        <button type="button" className="btn-ghost" onClick={() => setForm({ current: null })}><Plus size={14} /> Add a method</button>
        {methods.length > 0 && (
          <button type="button" className="btn-ghost" onClick={() => setMoving(true)}><ArrowRightLeft size={14} /> Move money</button>
        )}
      </div>

      {form && <MethodForm current={form.current} onClose={() => setForm(null)} onStop={stop} />}
      {moving && <MoveForm methods={methods} onClose={() => setMoving(false)} />}
    </section>
  )
}
