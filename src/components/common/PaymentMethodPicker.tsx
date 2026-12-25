import { useId, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Plus, Check, X } from 'lucide-react'
import { getMethodGroup } from '@/lib/constants'
import type { PaymentMethod, Account } from '@/lib/constants'
import { getMfsProviders, setMfsProviders, getBankAccounts, setBankAccounts } from '@/lib/paymentMethodPrefs'
import {
  buildPaymentOptions, getBankMethod, setBankMethod, SOURCE_ICONS, sourceKey, toPaymentOption,
} from '@/lib/paymentSource'
import type { BankMethod, MoneyDirection, PaymentOption } from '@/lib/paymentSource'
import { REGION_PRESETS, regionForCurrency, WALLET_PREFIX } from '@/lib/region'
import { getActiveCurrency } from '@/lib/utils'
import './PaymentMethodPicker.css'

interface PaymentMethodPickerProps {
  method: PaymentMethod | string | undefined
  account: Account | string | undefined
  onMethodChange: (m: string | undefined) => void
  onAccountChange: (a: string | undefined) => void
  /** 'in' for money the user receives: changes the label and the remembered Card/Transfer choice */
  direction?: MoneyDirection
  label?: string
  /** Only asks where the money is: no "None", and no Card or Transfer */
  placeOnly?: boolean
}

const BANK_METHODS: { value: BankMethod; label: string }[] = [
  { value: 'Card', label: 'Card' },
  { value: 'Bank Transfer', label: 'Transfer' },
]
// Long lists fold after this many, but never to hide a single option
const FOLD_AT = 8

const reveal = {
  initial: { opacity: 0, height: 0 },
  animate: { opacity: 1, height: 'auto' },
  exit: { opacity: 0, height: 0 },
  transition: { duration: 0.15 },
  style: { overflow: 'hidden' },
}

export default function PaymentMethodPicker({
  method, account, onMethodChange, onAccountChange, direction = 'out', label, placeOnly = false,
}: PaymentMethodPickerProps) {
  const labelId = useId()
  const preset = REGION_PRESETS[regionForCurrency(getActiveCurrency())]
  const [wallets, setWallets] = useState<string[]>(getMfsProviders)
  const [banks, setBanks] = useState<string[]>(getBankAccounts)
  const [initial] = useState({ method, account })
  const [showAll, setShowAll] = useState(false)
  const [adding, setAdding] = useState(false)
  const [newKind, setNewKind] = useState<'wallet' | 'bank'>('wallet')
  const [newName, setNewName] = useState('')

  const selected = sourceKey({ method, account })
  const options = buildPaymentOptions(wallets, banks, [initial, { method, account }])
  const folded = !showAll && options.length > FOLD_AT + 1
  // The entry's original source stays in view too, so it is easy to go back to
  const pinned = [selected, sourceKey(initial)]
  const visible = folded ? options.filter((o, i) => i < FOLD_AT || pinned.includes(o.key)) : options

  const group = getMethodGroup(method)
  const bankMethod = group === 'Card' || group === 'Bank Transfer' ? group : null

  function pick(option: PaymentOption) {
    if (option.key === selected) return
    // Moving from one bank to another keeps Card or Transfer as it is
    onMethodChange(option.kind === 'bank' ? bankMethod ?? getBankMethod(direction) : option.method)
    onAccountChange(option.account)
  }

  function pickBankMethod(next: BankMethod) {
    setBankMethod(direction, next)
    onMethodChange(next)
  }

  function saveNew() {
    const name = newName.trim()
    if (!name) return
    const source = newKind === 'wallet'
      ? { method: `${WALLET_PREFIX}${name}` }
      : { method: 'Bank Transfer', account: name }
    const option = toPaymentOption(source)!
    const existing = options.find((o) => o.key === option.key)
    if (!existing) {
      if (newKind === 'wallet') {
        const next = [...wallets, source.method]
        setWallets(next); setMfsProviders(next)
      } else {
        const next = [...banks, name]
        setBanks(next); setBankAccounts(next)
      }
    }
    pick(existing ?? option)
    closeAdd()
  }

  function closeAdd() {
    setAdding(false); setNewName(''); setNewKind('wallet')
  }

  return (
    <div className="pmp-root">
      <div role="group" aria-labelledby={labelId}>
        <span id={labelId} className="pmp-label">{label ?? (direction === 'in' ? 'Received in' : 'Paid from')}</span>
        <div className="pmp-group-row">
          {!placeOnly && (
            <button type="button" aria-pressed={!selected}
              className={`pmp-chip pmp-chip-none ${selected ? '' : 'pmp-chip-none-active'}`}
              onClick={() => { onMethodChange(undefined); onAccountChange(undefined) }}>
              None
            </button>
          )}
          {visible.map((o) => (
            <button key={o.key} type="button" aria-pressed={o.key === selected}
              className={`pmp-chip ${o.key === selected ? 'pmp-chip-active' : ''}`}
              onClick={() => pick(o)}>
              <span aria-hidden="true">{SOURCE_ICONS[o.kind]}</span>
              <span className="pmp-chip-text">{o.label}</span>
            </button>
          ))}
          {folded && (
            <button type="button" className="pmp-add-trigger" onClick={() => setShowAll(true)}>
              {options.length - visible.length} more
            </button>
          )}
          <button type="button" className="pmp-add-trigger" aria-expanded={adding}
            onClick={() => (adding ? closeAdd() : setAdding(true))}>
            <Plus size={12} /> Add
          </button>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {bankMethod && !adding && !placeOnly && (
          <motion.div key="bank-method" {...reveal}>
            <div className="pmp-switch" role="group" aria-label="Card or transfer">
              {BANK_METHODS.map(({ value, label }) => (
                <button key={value} type="button" aria-pressed={bankMethod === value}
                  className={`pmp-switch-btn ${bankMethod === value ? 'pmp-switch-active' : ''}`}
                  onClick={() => pickBankMethod(value)}>
                  {label}
                </button>
              ))}
            </div>
          </motion.div>
        )}
        {adding && (
          <motion.div key="add" {...reveal}>
            <div className="pmp-add-form">
              <div className="pmp-switch" role="group" aria-label="What to add">
                {([['wallet', preset.walletLabel], ['bank', 'Bank']] as const).map(([kind, label]) => (
                  <button key={kind} type="button" aria-pressed={newKind === kind}
                    className={`pmp-switch-btn ${newKind === kind ? 'pmp-switch-active' : ''}`}
                    onClick={() => setNewKind(kind)}>
                    {label}
                  </button>
                ))}
              </div>
              <input className="pmp-add-input" autoFocus maxLength={40} value={newName}
                aria-label={newKind === 'wallet' ? `${preset.walletProviderLabel} name` : 'Bank account name'}
                placeholder={newKind === 'wallet' ? `${preset.walletProviderLabel} name…` : 'Bank account name…'}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return
                  e.preventDefault() // the picker sits inside a form
                  saveNew()
                }} />
              <button type="button" className="pmp-add-save" onClick={saveNew} disabled={!newName.trim()}>
                <Check size={13} /> Save
              </button>
              <button type="button" className="pmp-add-cancel" aria-label="Cancel adding" onClick={closeAdd}>
                <X size={13} />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
