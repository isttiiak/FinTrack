import { useState, useRef, useEffect, useMemo } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Search, Check, ChevronDown, X, Settings2, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useCreateCategory } from '@/hooks/useCategories'
import { useUIStore } from '@/stores/uiStore'
import { pickNextEventCategoryColor, safeEventColor } from '@/lib/events'
import CategoryManagerModal from './CategoryManagerModal'
import type { Category } from '@/types/expense.types'
import type { FinEvent } from '@/types/event.types'
import type { TxnType } from '@/lib/constants'
import './CategoryCombobox.css'

interface CategoryComboboxProps {
  value: string               // category_id (empty string = none)
  onChange: (id: string) => void
  categories: Category[]
  eventCategories?: Category[]
  selectedEvent?: FinEvent | null
  optional?: boolean
  txnType: TxnType
  error?: boolean
}

export default function CategoryCombobox({
  value,
  onChange,
  categories,
  eventCategories = [],
  selectedEvent = null,
  optional = false,
  txnType,
  error,
}: CategoryComboboxProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [managerOpen, setManagerOpen] = useState(false)
  const [quickAddOpen, setQuickAddOpen] = useState(false)
  const [newCatName, setNewCatName] = useState('')
  const [alsoAddToMain, setAlsoAddToMain] = useState(false)

  const { mutateAsync: createCategory, isPending: creatingCat } = useCreateCategory()

  const containerRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const newCatInputRef = useRef<HTMLInputElement>(null)

  const allChoices = useMemo(
    () => [...eventCategories, ...categories],
    [eventCategories, categories],
  )
  const selected = allChoices.find((c) => c.id === value)

  const filteredEventCats = useMemo(() => {
    if (!selectedEvent) return []
    if (!query.trim()) return eventCategories
    const q = query.toLowerCase()
    return eventCategories.filter((c) => c.name.toLowerCase().includes(q))
  }, [selectedEvent, eventCategories, query])

  const filtered = useMemo(() => {
    if (!query.trim()) return categories
    const q = query.toLowerCase()
    return categories.filter(
      (c) => c.name.toLowerCase().includes(q) || c.main_group.toLowerCase().includes(q),
    )
  }, [categories, query])

  const grouped = useMemo(() => {
    const map: Record<string, Category[]> = {}
    for (const c of filtered) {
      if (!map[c.main_group]) map[c.main_group] = []
      map[c.main_group].push(c)
    }
    return map
  }, [filtered])

  // Close on outside click
  useEffect(() => {
    function handler(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
        setQuickAddOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  // Auto-focus search when opening
  useEffect(() => {
    if (!open) return
    setTimeout(() => searchRef.current?.focus(), 50)
  }, [open])

  // Auto-focus quick-add input when opened
  useEffect(() => {
    if (!quickAddOpen) return
    setTimeout(() => newCatInputRef.current?.focus(), 30)
  }, [quickAddOpen])

  function handleSelect(cat: Category) {
    onChange(cat.id)
    setOpen(false)
    setQuery('')
    setQuickAddOpen(false)
  }

  function handleClear() {
    onChange('')
    setOpen(false)
    setQuery('')
    setQuickAddOpen(false)
  }

  function handleCategoryCreated(id: string) {
    onChange(id)
    setOpen(false)
    setQuery('')
    setQuickAddOpen(false)
  }

  async function handleQuickCreate() {
    const trimmed = newCatName.trim()
    if (!trimmed || !selectedEvent || creatingCat) return
    const needle = trimmed.toLowerCase()
    const pool = alsoAddToMain ? categories : eventCategories
    const existing = pool.find((c) => c.name.trim().toLowerCase() === needle)
    if (existing) {
      useUIStore.getState().addToast({
        type: 'info',
        message: `Selected existing "${existing.name}" category`,
      })
      handleSelect(existing)
      return
    }
    const eventColor = safeEventColor(selectedEvent.color_hex)
    try {
      const created = await createCategory({
        name: trimmed,
        type: txnType,
        event_id: alsoAddToMain ? null : selectedEvent.id,
        main_group: alsoAddToMain ? (txnType === 'Income' ? 'Income' : 'Others') : 'Event',
        color_hex: alsoAddToMain ? null : pickNextEventCategoryColor(eventCategories, eventColor),
        is_default: false,
      })
      setNewCatName('')
      setAlsoAddToMain(false)
      setQuickAddOpen(false)
      handleCategoryCreated(created.id)
    } catch {
      // useCreateCategory already surfaces toast errors
    }
  }

  const placeholderText = selectedEvent
    ? `Optional — defaults to ${selectedEvent.name}`
    : 'Select category…'

  const hasExactMatch = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return false
    return allChoices.some((c) => c.name.toLowerCase() === q)
  }, [allChoices, query])

  return (
    <div ref={containerRef} className="catcb-wrap">
      {/* Trigger button */}
      <button
        type="button"
        className={cn('catcb-trigger', error && 'catcb-trigger-error', open && 'catcb-trigger-open')}
        onClick={() => setOpen((v) => !v)}
      >
        {selected ? (
          <span className="catcb-selected-label">
            <span className="catcb-selected-group">
              {selected.event_id ? (selectedEvent?.name ?? 'Event') : selected.main_group} /
            </span>{' '}
            {selected.name}
          </span>
        ) : (
          <span className="catcb-placeholder">{placeholderText}</span>
        )}
        <ChevronDown size={14} className={cn('catcb-chevron', open && 'catcb-chevron-open')} />
      </button>

      {/* Dropdown */}
      <AnimatePresence>
        {open && (
          <motion.div
            className="catcb-dropdown"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.12 }}
          >
            {/* Search */}
            <div className="catcb-search-row">
              <Search size={13} className="catcb-search-icon" />
              <input
                ref={searchRef}
                type="text"
                className="catcb-search"
                placeholder="Search categories…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {query && (
                <button type="button" className="catcb-search-clear" onClick={() => setQuery('')}>
                  <X size={12} />
                </button>
              )}
            </div>

            {/* Category list */}
            <div className="catcb-list">
              {optional && value && (
                <button
                  type="button"
                  className="catcb-item catcb-item-clear"
                  onMouseDown={(e) => { e.preventDefault(); handleClear() }}
                >
                  <X size={13} /> Clear category (use {selectedEvent?.name ?? 'event default'})
                </button>
              )}

              {selectedEvent && filteredEventCats.length > 0 && (
                <div>
                  <div className="catcb-group-label catcb-group-event">
                    <span className="catcb-event-dot" style={{ backgroundColor: selectedEvent.color_hex }} />
                    {selectedEvent.name} categories
                  </div>
                  {filteredEventCats.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      className={cn('catcb-item', cat.id === value && 'catcb-item-selected')}
                      onMouseDown={(e) => { e.preventDefault(); handleSelect(cat) }}
                    >
                      {cat.id === value && <Check size={13} className="catcb-check" />}
                      {cat.name}
                    </button>
                  ))}
                </div>
              )}

              {filteredEventCats.length === 0 && Object.keys(grouped).length === 0 ? (
                <div className="catcb-empty">No categories match "{query}"</div>
              ) : (
                Object.entries(grouped).map(([group, cats]) => (
                  <div key={group}>
                    <div className="catcb-group-label">{group}</div>
                    {cats.map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        className={cn('catcb-item', cat.id === value && 'catcb-item-selected')}
                        onMouseDown={(e) => { e.preventDefault(); handleSelect(cat) }}
                      >
                        {cat.id === value && <Check size={13} className="catcb-check" />}
                        {cat.name}
                      </button>
                    ))}
                  </div>
                ))
              )}
            </div>

            {/* Footer */}
            <div className="catcb-footer">
              {selectedEvent && quickAddOpen ? (
                <div className="catcb-quick-add">
                  <div className="catcb-quick-add-row">
                    <input
                      ref={newCatInputRef}
                      type="text"
                      maxLength={60}
                      className="catcb-quick-input"
                      placeholder="New category name…"
                      value={newCatName}
                      onChange={(e) => setNewCatName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          e.stopPropagation()
                          handleQuickCreate()
                        } else if (e.key === 'Escape') {
                          e.stopPropagation()
                          setQuickAddOpen(false)
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="catcb-quick-submit"
                      disabled={!newCatName.trim() || creatingCat}
                      onClick={handleQuickCreate}
                    >
                      {creatingCat ? '…' : 'Add'}
                    </button>
                    <button
                      type="button"
                      className="catcb-quick-cancel"
                      onClick={() => setQuickAddOpen(false)}
                      aria-label="Cancel new category"
                    >
                      <X size={13} />
                    </button>
                  </div>
                  <label className="catcb-quick-check">
                    <input
                      type="checkbox"
                      checked={alsoAddToMain}
                      onChange={(e) => setAlsoAddToMain(e.target.checked)}
                    />
                    <span>Also add to main categories</span>
                  </label>
                </div>
              ) : (
                <div className="catcb-footer-actions">
                  {selectedEvent && (
                    <button
                      type="button"
                      className="catcb-manage-btn catcb-add-event-cat-btn"
                      onMouseDown={(e) => {
                        e.preventDefault()
                        setNewCatName(hasExactMatch ? '' : query.trim())
                        setAlsoAddToMain(false)
                        setQuickAddOpen(true)
                      }}
                    >
                      <Plus size={13} />{' '}
                      {query.trim() && !hasExactMatch
                        ? `Add "${query.trim()}"`
                        : 'Add event category'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="catcb-manage-btn"
                    onMouseDown={(e) => {
                      e.preventDefault()
                      setOpen(false)
                      setManagerOpen(true)
                    }}
                  >
                    <Settings2 size={13} /> Manage categories
                  </button>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Category manager modal — rendered outside the dropdown */}
      <CategoryManagerModal
        open={managerOpen}
        onClose={() => setManagerOpen(false)}
        txnType={txnType}
        onCategoryCreated={handleCategoryCreated}
      />

    </div>
  )
}
