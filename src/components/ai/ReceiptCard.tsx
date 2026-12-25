import { useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { AlertTriangle, Check, ChevronDown, ReceiptText } from 'lucide-react'
import SelectDropdown from '@/components/common/SelectDropdown'
import { useCategories } from '@/hooks/useCategories'
import { useCreateExpenses } from '@/hooks/useExpenses'
import {
  isNewCategory, receiptAmount, receiptCategories, receiptExpenses, receiptGroups, toAmount, type ReceiptDraft,
} from '@/lib/aiReceipt'
import { fadeUp } from '@/lib/animations'
import { getBankAccounts, getMfsProviders } from '@/lib/paymentMethodPrefs'
import { buildPaymentOptions, getBankMethod, saveLastPaymentSource, sourceKey } from '@/lib/paymentSource'
import { formatCurrency, getActiveCurrency, round2, toISODateString } from '@/lib/utils'
import './ReceiptCard.css'

interface ReceiptCardProps {
  draft: ReceiptDraft
  onChange: (next: ReceiptDraft) => void
  /** The photo, while it is still in memory, so it can be kept with the expense */
  photo?: File
  disabled?: boolean
}

export default function ReceiptCard({ draft, onChange, photo, disabled = false }: ReceiptCardProps) {
  const { data: saved } = useCategories('Expense')
  const categories = useMemo(() => receiptCategories(saved ?? []), [saved])
  const create = useCreateExpenses()
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [keepPhoto, setKeepPhoto] = useState(true)
  const [totalText, setTotalText] = useState(String(draft.total))

  const today = toISODateString(new Date())
  const groups = useMemo(() => receiptGroups(draft), [draft])
  const rows = useMemo(() => receiptExpenses(draft), [draft])
  const split = draft.mode === 'split' && draft.checked
  const amount = receiptAmount(draft)
  const difference = round2(draft.total - draft.itemsTotal)
  const known = (id: string | null) => categories.some((c) => c.id === id)
  const missingCategory = rows.some((r) => !known(r.category_id))
  const newOnes = categories.filter((c) => isNewCategory(c.id) && rows.some((r) => r.category_id === c.id))
  const badTotal = !draft.checked && toAmount(totalText) !== draft.total

  const categoryOptions = useMemo(() => {
    const names = categories.map((c) => c.name)
    return categories.map((c) => ({
      value: c.id,
      label: isNewCategory(c.id)
        ? `${c.name} (new)`
        : names.indexOf(c.name) === names.lastIndexOf(c.name) ? c.name : `${c.name} (${c.main_group})`,
    }))
  }, [categories])
  const options = (id: string | null) =>
    known(id) ? categoryOptions : [{ value: id ?? '', label: 'Choose a category' }, ...categoryOptions]

  const payments = buildPaymentOptions(getMfsProviders(), getBankAccounts(), [
    { method: draft.payment_method, account: draft.account },
  ])

  const setItems = (change: (index: number) => Partial<ReceiptDraft['items'][number]> | null) =>
    onChange({ ...draft, items: draft.items.map((item, i) => ({ ...item, ...change(i) })) })

  function pickPayment(key: string) {
    const option = payments.find((p) => p.key === key)
    if (!option) return
    const bank = ['Card', 'Bank Transfer'].includes(draft.payment_method) ? draft.payment_method : getBankMethod('out')
    onChange({
      ...draft,
      payment_method: (option.kind === 'bank' ? bank : option.method) ?? '',
      account: option.account ?? '',
    })
  }

  function editTotal(text: string) {
    setTotalText(text)
    const total = toAmount(text)
    if (total && total > 0) onChange({ ...draft, total })
  }

  async function add() {
    if (create.isPending || rows.length === 0 || missingCategory || badTotal) return
    try {
      await create.mutateAsync({
        rows,
        newCategories: newOnes,
        photo: keepPhoto ? photo : undefined,
        onUndone: () => onChange({ ...draft, saved: undefined }),
      })
      saveLastPaymentSource(draft.payment_method, draft.account)
      onChange({ ...draft, saved: rows.length })
    } catch {
      // The hook shows the error; the card stays open to try again
    }
  }

  if (draft.saved) {
    return (
      <motion.div className="rcard rcard-saved" variants={fadeUp} initial="initial" animate="animate">
        <Check size={15} aria-hidden="true" />
        <span>
          Added {draft.saved === 1 ? '1 expense' : `${draft.saved} expenses`}{draft.shop && ` from ${draft.shop}`},{' '}
          <strong>{formatCurrency(amount)}</strong>
        </span>
      </motion.div>
    )
  }

  const busy = disabled || create.isPending

  return (
    <motion.fieldset
      className="rcard"
      disabled={busy}
      aria-label={`Receipt${draft.shop ? ` from ${draft.shop}` : ''}`}
      variants={fadeUp}
      initial="initial"
      animate="animate"
    >
      <div className="rcard-head">
        <ReceiptText size={16} aria-hidden="true" />
        <span className="rcard-shop">{draft.shop || 'Receipt'} <span className="rcard-beta">Beta</span></span>
        <span className="rcard-total">{formatCurrency(amount)}</span>
      </div>

      {draft.note && <p className="rcard-note" role="status">{draft.note}</p>}

      {!draft.checked && (
        <p className="rcard-warn">
          <AlertTriangle size={14} aria-hidden="true" />
          <span>
            {draft.items.length === 0
              ? 'Only the total could be read. Please check it.'
              : difference === 0
                ? "I couldn't see the total, so this is all the items added up. Please check it."
                : `The items I read add up to ${formatCurrency(draft.itemsTotal)}, not the total, so I left them out. Check the total, or try a clearer photo.`}
          </span>
        </p>
      )}
      {draft.otherCurrency && (
        <p className="rcard-warn">
          <AlertTriangle size={14} aria-hidden="true" />
          <span>This receipt looks like it is in {draft.otherCurrency}. It will be saved in {getActiveCurrency()} without converting.</span>
        </p>
      )}

      <div className="rcard-fields">
        <label className="rcard-field">
          <span>Date{draft.dateFound ? '' : ' (not on the photo)'}</span>
          <input
            type="date"
            className="rcard-input"
            value={draft.date}
            max={today}
            onChange={(e) => e.target.value && onChange({ ...draft, date: e.target.value, dateFound: true })}
          />
        </label>
        <div className="rcard-field">
          <span>Paid with</span>
          <SelectDropdown
            className="rcard-select"
            ariaLabel="Paid with"
            value={sourceKey({ method: draft.payment_method, account: draft.account }) ?? ''}
            onChange={pickPayment}
            options={payments.map((p) => ({ value: p.key, label: p.label }))}
          />
        </div>
        {!draft.checked && (
          <label className="rcard-field">
            <span>Total paid</span>
            <input
              className="rcard-input"
              inputMode="decimal"
              value={totalText}
              aria-invalid={badTotal}
              onChange={(e) => editTotal(e.target.value)}
            />
          </label>
        )}
        {!split && (
          <div className="rcard-field">
            <span>Category</span>
            <SelectDropdown
              className="rcard-select"
              ariaLabel="Category"
              value={draft.single_category_id ?? ''}
              onChange={(id) => onChange({ ...draft, single_category_id: id || null })}
              options={options(draft.single_category_id)}
            />
          </div>
        )}
      </div>

      {draft.checked && draft.items.length > 1 && (
        <div className="rcard-modes" role="group" aria-label="How to save it">
          {([['split', 'Split by category'], ['single', 'One expense']] as const).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              className={`rcard-mode${draft.mode === mode ? ' rcard-mode-active' : ''}`}
              aria-pressed={draft.mode === mode}
              onClick={() => onChange({ ...draft, mode })}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {draft.checked && (
        <ul className="rcard-groups">
          {groups.map((g) => {
            const key = g.category_id ?? 'none'
            const expanded = open[key] ?? false
            const name = categories.find((c) => c.id === g.category_id)?.name ?? 'No category'
            return (
              <li key={key} className="rcard-group">
                <button
                  type="button"
                  className="rcard-group-row"
                  aria-expanded={expanded}
                  onClick={() => setOpen((o) => ({ ...o, [key]: !expanded }))}
                >
                  <ChevronDown size={14} className={expanded ? 'rcard-chevron rcard-chevron-open' : 'rcard-chevron'} aria-hidden="true" />
                  <span className="rcard-group-name">
                    {name} {isNewCategory(g.category_id) && <span className="rcard-new">New</span>}{' '}
                    <span className="rcard-count">{g.items.length} {g.items.length === 1 ? 'item' : 'items'}</span>
                  </span>
                  <span className="rcard-amount">{formatCurrency(g.amount)}</span>
                </button>
                <AnimatePresence initial={false}>
                  {expanded && (
                    <motion.ul
                      className="rcard-items"
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.18 }}
                    >
                      {g.items.map(({ item, index }) => (
                        <li key={index} className={`rcard-item${item.included ? '' : ' rcard-item-out'}`}>
                          <label className="rcard-item-main">
                            <input
                              type="checkbox"
                              checked={item.included}
                              onChange={(e) => setItems((i) => (i === index ? { included: e.target.checked } : null))}
                            />
                            <span className="rcard-item-name">{item.name}</span>
                            <span className="rcard-amount">{formatCurrency(item.amount)}</span>
                          </label>
                          <SelectDropdown
                            className="rcard-item-cat"
                            ariaLabel={`Category for ${item.name}`}
                            value={item.category_id ?? ''}
                            onChange={(id) => setItems((i) => (i === index ? { category_id: id || null } : null))}
                            options={options(item.category_id)}
                          />
                        </li>
                      ))}
                    </motion.ul>
                  )}
                </AnimatePresence>
              </li>
            )
          })}
        </ul>
      )}

      {draft.checked && Math.abs(difference) >= 0.01 && (
        <p className="rcard-hint">
          {difference < 0
            ? `The ${formatCurrency(-difference)} discount is shared across the items.`
            : `The ${formatCurrency(difference)} added charge is shared across the items.`}
        </p>
      )}

      {newOnes.length > 0 && (
        <p className="rcard-hint">
          You have no category for some items, so Add also creates {newOnes.map((c) => c.name).join(' and ')}. Open a group to
          choose your own instead.
        </p>
      )}

      {photo && (
        <label className="rcard-keep">
          <input type="checkbox" checked={keepPhoto} onChange={(e) => setKeepPhoto(e.target.checked)} />
          <span>Keep the photo with {rows.length > 1 ? 'the largest expense' : 'the expense'}</span>
        </label>
      )}

      <button
        type="button"
        className="btn-primary rcard-add"
        disabled={busy || rows.length === 0 || missingCategory || badTotal}
        onClick={() => void add()}
      >
        {create.isPending
          ? 'Adding…'
          : missingCategory
            ? 'Choose a category first'
            : rows.length === 0
              ? 'Nothing ticked'
              : `Add ${rows.length === 1 ? 'expense' : `${rows.length} expenses`} · ${formatCurrency(amount)}`}
      </button>
    </motion.fieldset>
  )
}
