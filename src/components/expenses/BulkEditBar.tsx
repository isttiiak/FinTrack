import { useMemo } from 'react'
import { createPortal } from 'react-dom'
import { motion } from 'framer-motion'
import { Trash2, X } from 'lucide-react'
import { useBulkDeleteExpenses, useBulkSetCategory } from '@/hooks/useExpenses'
import { useConfirmStore } from '@/stores/confirmStore'
import type { Category, Transaction } from '@/types/expense.types'
import './BulkEditBar.css'

interface BulkEditBarProps {
  selected: Transaction[]
  total: number
  categories: Category[]
  onSelectAll: () => void
  onClose: () => void
}

export default function BulkEditBar({ selected, total, categories, onSelectAll, onClose }: BulkEditBarProps) {
  const { mutateAsync: setCategory, isPending: saving } = useBulkSetCategory()
  const { mutateAsync: deleteAll, isPending: deleting } = useBulkDeleteExpenses()
  const confirm = useConfirmStore((s) => s.confirm)
  const busy = saving || deleting

  // A category belongs to expenses or to income, so a mixed selection has none to offer
  const type = selected.length > 0 && selected.every((t) => t.type === selected[0].type) ? selected[0].type : null
  const groups = useMemo(() => {
    const map = new Map<string, Category[]>()
    for (const c of categories) {
      if (c.type !== type || c.event_id) continue
      map.set(c.main_group, [...(map.get(c.main_group) ?? []), c])
    }
    return [...map]
  }, [categories, type])

  async function handleCategory(categoryId: string) {
    if (!categoryId) return
    try {
      await setCategory({ txns: selected, categoryId })
      onClose()
    } catch {
      // The toast has the reason; keep the selection so it can be retried
    }
  }

  async function handleDelete() {
    const ok = await confirm({
      title: `Delete ${selected.length} transaction${selected.length === 1 ? '' : 's'}?`,
      description: 'They will be removed from your records.',
      undoable: true,
    })
    if (!ok) return
    try {
      await deleteAll(selected)
      onClose()
    } catch {
      // Same as above
    }
  }

  return (
    <>
    {/* Room to scroll the last card clear of the bar */}
    <div className="bulkbar-spacer" />
    {createPortal(
    <motion.div
      className="bulkbar"
      role="toolbar"
      aria-label="Edit selected transactions"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
    >
      <span className="bulkbar-count" aria-live="polite">{selected.length} selected</span>
      {selected.length < total && (
        <button type="button" className="bulkbar-link" onClick={onSelectAll}>Select all {total}</button>
      )}
      <select
        className="bulkbar-select"
        aria-label="Change category"
        value=""
        disabled={busy || !type}
        onChange={(e) => handleCategory(e.target.value)}
      >
        <option value="">{selected.length > 0 && !type ? 'Mixed income and expenses' : 'Change category…'}</option>
        {groups.map(([group, cats]) => (
          <optgroup key={group} label={group}>
            {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </optgroup>
        ))}
      </select>
      <button type="button" className="bulkbar-delete" disabled={busy || selected.length === 0} onClick={handleDelete}>
        <Trash2 size={14} /> Delete
      </button>
      <button type="button" className="bulkbar-close" onClick={onClose} aria-label="Stop selecting">
        <X size={16} />
      </button>
    </motion.div>,
    document.body,
    )}
    </>
  )
}
