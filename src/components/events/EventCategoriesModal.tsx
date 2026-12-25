import { useState } from 'react'
import { motion } from 'framer-motion'
import { ArrowUpRight, Trash2, X } from 'lucide-react'
import ModalPortal from '@/components/common/ModalPortal'
import {
  useCategories,
  useCreateCategory,
  useDeleteCategory,
  useEventCategories,
  usePromoteEventCategory,
} from '@/hooks/useCategories'
import { useModalA11y } from '@/hooks/useModalA11y'
import { pickNextEventCategoryColor, safeEventColor } from '@/lib/events'
import { scaleIn } from '@/lib/animations'
import { useConfirmStore } from '@/stores/confirmStore'
import { useUIStore } from '@/stores/uiStore'
import type { FinEvent } from '@/types/event.types'
import type { Transaction } from '@/types/expense.types'

interface EventCategoriesModalProps {
  event: FinEvent
  transactions: Transaction[]
  onClose: () => void
}

export default function EventCategoriesModal({ event, transactions, onClose }: EventCategoriesModalProps) {
  useModalA11y(onClose)
  const { data: mainCategories = [] } = useCategories('Expense')
  const { data: eventCategories = [], isError } = useEventCategories(event.id)
  const { mutateAsync: createCategory, isPending: creating } = useCreateCategory()
  const { mutateAsync: deleteCategory, isPending: deleting } = useDeleteCategory()
  const { mutate: promoteCategory, isPending: promoting } = usePromoteEventCategory()
  const confirm = useConfirmStore((s) => s.confirm)
  const addToast = useUIStore((s) => s.addToast)
  const [name, setName] = useState('')
  const [forEverything, setForEverything] = useState(false)

  const eventColor = safeEventColor(event.color_hex)
  const usesOf = (id: string) => transactions.filter((t) => t.category_id === id).length

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed || creating) return
    const pool = forEverything ? mainCategories : eventCategories
    if (pool.some((c) => c.name.trim().toLowerCase() === trimmed.toLowerCase())) {
      addToast({ type: 'error', message: `${forEverything ? 'Main' : 'Event'} category "${trimmed}" already exists` })
      return
    }
    try {
      await createCategory({
        name: trimmed,
        type: 'Expense',
        event_id: forEverything ? null : event.id,
        main_group: forEverything ? 'Others' : 'Event',
        color_hex: forEverything ? null : pickNextEventCategoryColor(eventCategories, eventColor),
        is_default: false,
      })
      addToast({
        type: 'success',
        message: forEverything ? `Added "${trimmed}" to main categories` : `Added event category "${trimmed}"`,
      })
      setName('')
      setForEverything(false)
    } catch {
      // useCreateCategory already surfaces error toast
    }
  }

  async function handleDelete(cat: { id: string; name: string }) {
    const affected = usesOf(cat.id)
    const ok = await confirm({
      title: 'Delete event category?',
      description: affected > 0
        ? `${affected} transaction${affected !== 1 ? 's' : ''} using this category will become uncategorised (shown under General).`
        : 'No transactions currently use this category.',
      itemName: cat.name,
    })
    if (!ok) return
    try {
      await deleteCategory(cat.id)
    } catch {
      // useDeleteCategory already surfaces error toast
    }
  }

  return (
    <ModalPortal>
      <div className="edp-modal-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edp-cats-title"
          className="edp-modal-panel"
          variants={scaleIn}
          initial="initial"
          animate="animate"
          exit="exit"
        >
          <div className="edp-modal-header">
            <h2 id="edp-cats-title" className="edp-modal-title">Event categories</h2>
            <button type="button" aria-label="Close" className="edp-modal-close" onClick={onClose}>
              <X size={16} />
            </button>
          </div>
          <p className="edp-modal-sub">
            These only show up for this event. Your main categories work here too.
          </p>

          <form className="edp-modal-field" onSubmit={handleAdd}>
            <div className="edp-cat-add">
              <input
                type="text"
                maxLength={60}
                aria-label="New category name"
                className="edp-input"
                placeholder="e.g. Stage, Catering, Boat ride"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <button type="submit" className="btn-primary edp-modal-submit" disabled={!name.trim() || creating}>
                {creating ? 'Adding…' : 'Add'}
              </button>
            </div>
            <label className="edp-check">
              <input type="checkbox" checked={forEverything} onChange={(e) => setForEverything(e.target.checked)} />
              <span>Add to my main categories instead</span>
            </label>
          </form>

          {isError ? (
            <p className="edp-detail">Could not load the categories. Close this and try again.</p>
          ) : eventCategories.length === 0 ? (
            <p className="edp-detail">No event categories yet. Expenses without a category show as General.</p>
          ) : (
            <ul className="edp-cat-list">
              {eventCategories.map((cat) => {
                const uses = usesOf(cat.id)
                return (
                  <li key={cat.id} className="edp-cat-row">
                    <span className="edp-dot" style={{ backgroundColor: cat.color_hex ?? eventColor }} />
                    <span className="edp-cat-name">
                      <span className="edp-truncate">{cat.name}</span>
                      <span className="edp-detail">{uses === 0 ? 'Not used yet' : `${uses} ${uses === 1 ? 'transaction' : 'transactions'}`}</span>
                    </span>
                    <button
                      type="button"
                      className="edp-btn"
                      disabled={promoting || deleting}
                      onClick={() => promoteCategory(cat)}
                      title="Use this category outside the event too"
                      aria-label={`Move ${cat.name} to main categories`}
                    >
                      <ArrowUpRight size={13} /> Move to main
                    </button>
                    <button
                      type="button"
                      className="edp-btn edp-btn-danger"
                      disabled={promoting || deleting}
                      onClick={() => handleDelete(cat)}
                      title="Delete category"
                      aria-label={`Delete ${cat.name}`}
                    >
                      <Trash2 size={13} />
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </motion.div>
      </div>
    </ModalPortal>
  )
}
