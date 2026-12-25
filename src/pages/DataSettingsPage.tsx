import { useState, useMemo } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { motion, AnimatePresence } from 'framer-motion'
import {
  ArrowLeft, Plus, Edit2, Check, X, Trash2, ChevronDown, ChevronUp, ChevronRight,
} from 'lucide-react'
import {
  useCategories, useCreateCategory, useUpdateCategory,
  useDeleteCategory, useRenameMainGroup, useDeleteMainGroup,
} from '@/hooks/useCategories'
import { useConfirmStore } from '@/stores/confirmStore'
import {
  getMfsProviders, setMfsProviders, resetMfsProviders,
  getBankAccounts, setBankAccounts, resetBankAccounts,
} from '@/lib/paymentMethodPrefs'
import { supabase } from '@/lib/supabase'
import ErrorBanner from '@/components/common/ErrorBanner'
import SelectDropdown from '@/components/common/SelectDropdown'
import { fadeUp } from '@/lib/animations'
import { DemoBlockedError } from '@/hooks/useDemoGuard'
import { REGION_PRESETS, regionForCurrency, formatPaymentMethod, WALLET_PREFIX, type Region } from '@/lib/region'
import { getActiveCurrency } from '@/lib/utils'
import { useIsExpensesOnly } from '@/hooks/useTrackingMode'
import type { Category } from '@/types/expense.types'
import './DataSettingsPage.css'

type DSTab = 'categories' | 'methods'
type TypeFilter = 'All' | 'Expense' | 'Income'

// ── Categories tab — unified tree view ───────────────────────────────────────
function CategoriesTab({ categories }: { categories: Category[] }) {
  const isExpensesOnly = useIsExpensesOnly()
  const { mutateAsync: updateCat }  = useUpdateCategory()
  const { mutateAsync: deleteCat }  = useDeleteCategory()
  const { mutateAsync: createCat }  = useCreateCategory()
  const { mutateAsync: renameGroup }= useRenameMainGroup()
  const { mutateAsync: deleteGroup }= useDeleteMainGroup()
  const confirm = useConfirmStore((s) => s.confirm)

  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [editingGroupName, setEditingGroupName] = useState<{ old: string; val: string } | null>(null)
  const [editingSubcat, setEditingSubcat] = useState<{ id: string; name: string; group: string } | null>(null)
  const [addingSubTo, setAddingSubTo] = useState<string | null>(null)
  const [newSubName, setNewSubName] = useState('')
  const [addingGroup, setAddingGroup] = useState(false)
  const [newGroupName, setNewGroupName] = useState('')
  const [newGroupType, setNewGroupType] = useState<'Expense' | 'Income'>('Expense')
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('All')

  const grouped = useMemo(() => {
    const map: Record<string, Category[]> = {}
    for (const c of categories) {
      if (!map[c.main_group]) map[c.main_group] = []
      map[c.main_group].push(c)
    }
    return Object.entries(map).sort(([a], [b]) => a.localeCompare(b))
  }, [categories])

  const visibleGrouped = useMemo(() => {
    if (typeFilter === 'All') return grouped
    return grouped.filter(([, cats]) => cats[0]?.type === typeFilter)
  }, [grouped, typeFilter])

  function toggleExpand(group: string) {
    setExpanded((prev) => {
      const n = new Set(prev)
      if (n.has(group)) n.delete(group)
      else n.add(group)
      return n
    })
  }

  async function saveGroupRename() {
    if (!editingGroupName) return
    const name = editingGroupName.val.trim()
    try {
      if (name && name !== editingGroupName.old) await renameGroup({ oldName: editingGroupName.old, newName: name })
      setEditingGroupName(null)
    } catch (err) {
      if (err instanceof DemoBlockedError) setEditingGroupName(null)
    }
  }

  async function handleDeleteGroup(group: string, count: number) {
    const ok = await confirm({ title: `Delete "${group}"?`, description: `All ${count} sub-categories will be permanently deleted.`, itemName: group })
    if (!ok) return
    try {
      await deleteGroup(group)
    } catch { /* DemoBlockedError already toasted; nothing else to undo here */ }
  }

  async function saveSubEdit() {
    if (!editingSubcat) return
    try {
      await updateCat({ id: editingSubcat.id, name: editingSubcat.name.trim(), main_group: editingSubcat.group.trim() })
      setEditingSubcat(null)
    } catch (err) {
      if (err instanceof DemoBlockedError) setEditingSubcat(null)
    }
  }

  async function handleDeleteSubcat(cat: Category) {
    // category_id is ON DELETE SET NULL — transactions aren't deleted, but they
    // do lose their category, so the confirm copy must say so accurately.
    const { count } = await supabase
      .from('transactions')
      .select('id', { count: 'exact', head: true })
      .eq('category_id', cat.id)
    const affected = count ?? 0
    const description = affected > 0
      ? `${affected} transaction${affected !== 1 ? 's' : ''} using this category will become Uncategorized.`
      : 'No transactions currently use this category.'
    const ok = await confirm({ title: 'Delete sub-category?', description, itemName: `${cat.main_group} › ${cat.name}` })
    if (!ok) return
    try {
      await deleteCat(cat.id)
    } catch { /* DemoBlockedError already toasted; nothing else to undo here */ }
  }

  async function saveNewSub(group: string) {
    const name = newSubName.trim()
    if (!name) return
    // Type is always inherited from the parent group — a sub-category can't
    // be a different type than the group it lives under.
    const groupCats = grouped.find(([g]) => g === group)?.[1] ?? []
    const type = groupCats[0]?.type ?? 'Expense'
    try {
      await createCat({ name, main_group: group, type, color_hex: null, is_default: false })
      setAddingSubTo(null); setNewSubName('')
    } catch (err) {
      if (err instanceof DemoBlockedError) { setAddingSubTo(null); setNewSubName('') }
    }
  }

  async function saveNewGroup() {
    const name = newGroupName.trim()
    if (!name) return
    try {
      // Create a placeholder sub-category to establish the group
      await createCat({ name: `${name} (general)`, main_group: name, type: newGroupType, color_hex: null, is_default: false })
      setAddingGroup(false); setNewGroupName('')
      setExpanded((prev) => new Set([...prev, name]))
    } catch (err) {
      if (err instanceof DemoBlockedError) { setAddingGroup(false); setNewGroupName('') }
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {/* Add new main group + type filter */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'stretch' }}>
        <AnimatePresence>
          {addingGroup ? (
            <motion.div className="dsc-add-group-form" style={{ flex: 1 }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <Plus size={14} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} />
              <input
                className="dsc-inline-input" style={{ flex: 1 }}
                placeholder="New main category name…" value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && saveNewGroup()} autoFocus
              />
              <select aria-label="Category type" className="dsc-type-select" value={newGroupType}
                onChange={(e) => setNewGroupType(e.target.value as 'Expense' | 'Income')}>
                <option value="Expense">Expense</option>
                {!isExpensesOnly && <option value="Income">Income</option>}
              </select>
              <button className="dsc-icon-btn dsc-ok" aria-label="Save main category" onClick={saveNewGroup} disabled={!newGroupName.trim()}><Check size={13} /></button>
              <button className="dsc-icon-btn" aria-label="Cancel adding main category" onClick={() => setAddingGroup(false)}><X size={13} /></button>
            </motion.div>
          ) : (
            <button className="dsc-add-group-btn" style={{ flex: 1 }} onClick={() => setAddingGroup(true)}>
              <Plus size={14} /> Add main category
            </button>
          )}
        </AnimatePresence>

        <SelectDropdown
          ariaLabel="Filter by type"
          className="dsc-type-trigger"
          value={typeFilter}
          onChange={(v) => setTypeFilter(v as TypeFilter)}
          options={[
            { value: 'All', label: 'All types' },
            { value: 'Expense', label: 'Expense only' },
            ...(!isExpensesOnly ? [{ value: 'Income', label: 'Income only' }] : []),
          ]}
        />
      </div>

      {visibleGrouped.map(([group, cats]) => {
        const isOpen = expanded.has(group)
        const isEditingGroup = editingGroupName?.old === group
        const isAddingSub = addingSubTo === group
        const groupType = cats[0]?.type ?? 'Expense'

        return (
          <div key={group} className="dsc-group-card">
            {/* Group header */}
            <div className="dsc-group-header">
              <button type="button" className="dsc-expand-btn" onClick={() => toggleExpand(group)}
                aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${group}`} aria-expanded={isOpen}>
                {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              </button>

              {isEditingGroup ? (
                <input
                  className="dsc-inline-input dsc-group-input"
                  value={editingGroupName.val}
                  onChange={(e) => setEditingGroupName({ old: group, val: e.target.value })}
                  onKeyDown={(e) => e.key === 'Enter' && saveGroupRename()}
                  autoFocus
                />
              ) : (
                <span className="dsc-group-name">{group}</span>
              )}

              <span className={`dsc-group-type-tag dsc-type-tag-${groupType.toLowerCase()}`}>{groupType}</span>
              <span className="dsc-group-count">{cats.length}</span>

              <div className="dsc-group-actions">
                {isEditingGroup ? (
                  <>
                    <button className="dsc-icon-btn dsc-ok" aria-label="Save group name" onClick={saveGroupRename}><Check size={13} /></button>
                    <button className="dsc-icon-btn" aria-label="Cancel group rename" onClick={() => setEditingGroupName(null)}><X size={13} /></button>
                  </>
                ) : (
                  <>
                    <button className="dsc-icon-btn" title="Rename group" aria-label={`Rename ${group}`}
                      onClick={() => { setEditingGroupName({ old: group, val: group }); setExpanded((p) => new Set([...p, group])) }}>
                      <Edit2 size={13} />
                    </button>
                    <button className="dsc-icon-btn dsc-add-sub" title="Add sub-category" aria-label={`Add sub-category to ${group}`}
                      onClick={() => { setAddingSubTo(isAddingSub ? null : group); setNewSubName(''); setExpanded((p) => new Set([...p, group])) }}>
                      <Plus size={13} />
                    </button>
                    <button className="dsc-icon-btn dsc-del" title="Delete entire group" aria-label={`Delete ${group}`}
                      onClick={() => handleDeleteGroup(group, cats.length)}>
                      <Trash2 size={13} />
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Sub-categories */}
            <AnimatePresence>
              {isOpen && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.18 }}
                  style={{ overflow: 'hidden' }}
                >
                  <div className="dsc-sub-list">
                    {cats.map((cat) => {
                      const isEditingSub = editingSubcat?.id === cat.id
                      return (
                        <div key={cat.id} className="dsc-sub-row">
                          <span className={`dsc-type-dot dsc-type-${cat.type.toLowerCase()}`} title={cat.type} />

                          {isEditingSub ? (
                            <div style={{ flex: 1, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              <input
                                className="dsc-inline-input"
                                style={{ flex: 1, minWidth: 100 }}
                                value={editingSubcat.name}
                                onChange={(e) => setEditingSubcat({ ...editingSubcat, name: e.target.value })}
                                onKeyDown={(e) => e.key === 'Enter' && saveSubEdit()}
                                placeholder="Name" autoFocus
                              />
                              <input
                                className="dsc-inline-input"
                                style={{ flex: 1, minWidth: 100 }}
                                value={editingSubcat.group}
                                onChange={(e) => setEditingSubcat({ ...editingSubcat, group: e.target.value })}
                                onKeyDown={(e) => e.key === 'Enter' && saveSubEdit()}
                                placeholder="Group"
                              />
                            </div>
                          ) : (
                            <span className="dsc-sub-name">{cat.name}</span>
                          )}

                          <div className="dsc-sub-actions">
                            {isEditingSub ? (
                              <>
                                <button className="dsc-icon-btn dsc-ok" aria-label="Save category" onClick={saveSubEdit}><Check size={12} /></button>
                                <button className="dsc-icon-btn" aria-label="Cancel category edit" onClick={() => setEditingSubcat(null)}><X size={12} /></button>
                              </>
                            ) : (
                              <>
                                <button className="dsc-icon-btn" aria-label={`Edit ${cat.name}`} onClick={() => setEditingSubcat({ id: cat.id, name: cat.name, group: cat.main_group })} title="Edit">
                                  <Edit2 size={12} />
                                </button>
                                <button className="dsc-icon-btn dsc-del" aria-label={`Delete ${cat.name}`} onClick={() => handleDeleteSubcat(cat)} title="Delete">
                                  <Trash2 size={12} />
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      )
                    })}

                    {/* Add sub-category inline — type is inherited from the group, no selector needed */}
                    <AnimatePresence>
                      {isAddingSub && (
                        <motion.div
                          className="dsc-add-sub-form"
                          initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                          <input
                            className="dsc-inline-input" style={{ flex: 1 }}
                            placeholder="Sub-category name…" value={newSubName}
                            onChange={(e) => setNewSubName(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && saveNewSub(group)} autoFocus
                          />
                          <span className={`dsc-group-type-tag dsc-type-tag-${groupType.toLowerCase()}`}>{groupType}</span>
                          <button className="dsc-icon-btn dsc-ok" aria-label="Save sub-category" onClick={() => saveNewSub(group)}
                            disabled={!newSubName.trim()}><Check size={12} /></button>
                          <button className="dsc-icon-btn" aria-label="Cancel adding sub-category" onClick={() => setAddingSubTo(null)}><X size={12} /></button>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )
      })}

    </div>
  )
}

// ── Payment Methods tab ──────────────────────────────────────────────────────
// Cash is fixed (the picker never lets it vary). MFS providers and bank
// accounts are both fully user-customizable: reorder, rename, remove, add,
// or reset to defaults — built-ins aren't a protected subset, they're just
// the starting list. Card and Bank Transfer share ONE bank-accounts list
// (see lib/paymentMethodPrefs.ts) since they were previously two separate
// but identical account lists — merging removes duplicate upkeep without
// losing the Card-vs-Bank-Transfer distinction itself (that's a different
// field, `payment_method`, unaffected by this).

interface EditableListProps {
  items: string[]
  onChange: (items: string[]) => void
  onReset: () => void
  placeholder: string
  toDisplay?: (raw: string) => string
  toStored?: (display: string) => string
}

function EditableList({ items, onChange, onReset, placeholder, toDisplay = (v) => v, toStored = (v) => v }: EditableListProps) {
  const [adding, setAdding] = useState(false)
  const [newVal, setNewVal] = useState('')
  const [editingIdx, setEditingIdx] = useState<number | null>(null)
  const [editVal, setEditVal] = useState('')

  function move(i: number, dir: -1 | 1) {
    const j = i + dir
    if (j < 0 || j >= items.length) return
    const next = [...items]
    ;[next[i], next[j]] = [next[j], next[i]]
    onChange(next)
  }
  function removeAt(i: number) {
    onChange(items.filter((_, idx) => idx !== i))
  }
  function startEdit(i: number) {
    setEditingIdx(i); setEditVal(toDisplay(items[i]))
  }
  function saveEdit() {
    if (editingIdx == null) return
    const val = editVal.trim()
    if (!val) { setEditingIdx(null); return }
    const next = [...items]
    next[editingIdx] = toStored(val)
    onChange(next); setEditingIdx(null)
  }
  function addItem() {
    const val = newVal.trim(); if (!val) return
    const stored = toStored(val)
    if (!items.some((x) => x.toLowerCase() === stored.toLowerCase())) {
      onChange([...items, stored])
    }
    setAdding(false); setNewVal('')
  }

  return (
    <>
      <div className="dsc-pm-list">
        {items.map((item, i) => {
          const isEditingThis = editingIdx === i
          return (
            <div key={`${item}-${i}`} className="dsc-sub-row">
              <div className="dsc-reorder-btns">
                <button className="dsc-reorder-btn" disabled={i === 0} onClick={() => move(i, -1)} title="Move up" aria-label={`Move ${toDisplay(item)} up`}><ChevronUp size={12} /></button>
                <button className="dsc-reorder-btn" disabled={i === items.length - 1} onClick={() => move(i, 1)} title="Move down" aria-label={`Move ${toDisplay(item)} down`}><ChevronDown size={12} /></button>
              </div>
              {isEditingThis ? (
                <input
                  className="dsc-inline-input" style={{ flex: 1 }}
                  value={editVal}
                  onChange={(e) => setEditVal(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && saveEdit()}
                  autoFocus
                />
              ) : (
                <span className="dsc-sub-name">{toDisplay(item)}</span>
              )}
              <div className="dsc-sub-actions">
                {isEditingThis ? (
                  <>
                    <button className="dsc-icon-btn dsc-ok" aria-label="Save item" onClick={saveEdit}><Check size={12} /></button>
                    <button className="dsc-icon-btn" aria-label="Cancel item edit" onClick={() => setEditingIdx(null)}><X size={12} /></button>
                  </>
                ) : (
                  <>
                    <button className="dsc-icon-btn" title="Edit" aria-label={`Edit ${toDisplay(item)}`} onClick={() => startEdit(i)}><Edit2 size={12} /></button>
                    <button className="dsc-icon-btn dsc-del" title="Remove" aria-label={`Remove ${toDisplay(item)}`} onClick={() => removeAt(i)}><Trash2 size={12} /></button>
                  </>
                )}
              </div>
            </div>
          )
        })}
        {items.length === 0 && (
          <p style={{ fontSize: 12, color: 'var(--text-muted)', padding: '10px 12px', margin: 0 }}>
            Nothing here yet. Add one below, or reset to defaults.
          </p>
        )}
        <AnimatePresence>
          {adding && (
            <motion.div className="dsc-add-sub-form" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
              <input
                className="dsc-inline-input" style={{ flex: 1 }}
                placeholder={placeholder}
                value={newVal}
                onChange={(e) => setNewVal(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addItem()} autoFocus
              />
              <button className="dsc-icon-btn dsc-ok" aria-label="Save item" onClick={addItem} disabled={!newVal.trim()}><Check size={12} /></button>
              <button className="dsc-icon-btn" aria-label="Cancel adding item" onClick={() => setAdding(false)}><X size={12} /></button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <div className="dsc-pm-footer">
        <button className="dsc-tag-add" onClick={() => { setAdding((v) => !v); setNewVal('') }}><Plus size={11} /> Add</button>
        <button className="dsc-reset-link" onClick={onReset}>Reset to defaults</button>
      </div>
    </>
  )
}

function PaymentMethodsTab() {
  const [mfsProviders, setMfsProvidersState] = useState<string[]>(getMfsProviders)
  const [bankAccounts, setBankAccountsState] = useState<string[]>(getBankAccounts)

  function updateMfs(list: string[]) { setMfsProvidersState(list); setMfsProviders(list) }
  function updateBank(list: string[]) { setBankAccountsState(list); setBankAccounts(list) }
  function handleResetMfs() { resetMfsProviders(); setMfsProvidersState(getMfsProviders()) }
  function handleResetBank() { resetBankAccounts(); setBankAccountsState(getBankAccounts()) }
  // Defaults follow the currency, but e.g. a Bangladeshi student abroad on USD
  // may still pay home through bKash — so either preset can be loaded by hand.
  function loadPreset(region: Region) {
    updateMfs([...REGION_PRESETS[region].wallets])
    updateBank([...REGION_PRESETS[region].bankAccounts])
  }
  const preset = REGION_PRESETS[regionForCurrency(getActiveCurrency())]

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="dsc-tag-card" style={{ padding: '10px 12px', display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        <span style={{ fontSize: 12, color: 'var(--text-secondary)', flex: '1 1 220px' }}>
          Start from a preset. This replaces both lists below, and you can edit freely afterwards.
        </span>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn-ghost" onClick={() => loadPreset('bd')}>🇧🇩 Bangladesh (bKash, Nagad…)</button>
          <button type="button" className="btn-ghost" onClick={() => loadPreset('global')}>🌍 Global (PayPal, Wise…)</button>
        </div>
      </div>

      {/* Cash — fixed */}
      <div className="dsc-tag-card">
        <div className="dsc-pm-header">
          <div className="dsc-pm-icon" style={{ background: '#4FA9811c', color: '#4FA981' }}>💵</div>
          <div style={{ flex: 1 }}>
            <div className="dsc-pm-title">Cash</div>
            <div className="dsc-pm-sub">Fixed</div>
          </div>
        </div>
        <div className="dsc-pm-list">
          <div className="dsc-sub-row"><span className="dsc-sub-name">Cash</span></div>
        </div>
        <p style={{ fontSize: 11, color: 'var(--text-muted)', padding: '6px 12px 10px', margin: 0 }}>
          Cash is always a single fixed entry, so there&apos;s nothing to customize here.
        </p>
      </div>

      {/* MFS providers */}
      <div className="dsc-tag-card">
        <div className="dsc-pm-header">
          <div className="dsc-pm-icon" style={{ background: '#4FA9811c', color: '#4FA981' }}>📱</div>
          <div style={{ flex: 1 }}>
            <div className="dsc-pm-title">{preset.walletLabel}</div>
            <div className="dsc-pm-sub">Providers: reorder, rename, or remove any of them</div>
          </div>
        </div>
        <EditableList
          items={mfsProviders}
          onChange={updateMfs}
          onReset={handleResetMfs}
          placeholder="Provider name…"
          toDisplay={formatPaymentMethod}
          toStored={(v) => (v.startsWith(WALLET_PREFIX) ? v : `${WALLET_PREFIX}${v}`)}
        />
      </div>

      {/* Bank accounts — shared by Card + Bank Transfer */}
      <div className="dsc-tag-card">
        <div className="dsc-pm-header">
          <div className="dsc-pm-icon" style={{ background: '#C2A24E1c', color: '#C2A24E' }}>🏦</div>
          <div style={{ flex: 1 }}>
            <div className="dsc-pm-title">Bank Accounts</div>
            <div className="dsc-pm-sub">Shared by both Card and Bank Transfer payments</div>
          </div>
        </div>
        <EditableList
          items={bankAccounts}
          onChange={updateBank}
          onReset={handleResetBank}
          placeholder="Account name…"
        />
      </div>
    </div>
  )
}

// ── Root ──────────────────────────────────────────────────────────────────────
export default function DataSettingsPage() {
  const navigate = useNavigate()
  const categoriesQ = useCategories()
  const { data: categories = [] } = categoriesQ
  const [tab, setTab] = useState<DSTab>('categories')

  const TABS: { id: DSTab; label: string }[] = [
    { id: 'categories', label: '🏷️ Categories' },
    { id: 'methods',    label: '💳 Payment Methods' },
  ]

  return (
    <motion.div className="dsp-page" variants={fadeUp} initial="initial" animate="animate">
      <button className="dsp-back-btn" onClick={() => navigate({ to: '/settings' })}>
        <ArrowLeft size={16} /> Back to Settings
      </button>
      <h1 className="dsp-title">Data Preferences</h1>
      <p className="dsp-sub">Categories and payment methods</p>

      {categoriesQ.isError && <ErrorBanner onRetry={() => categoriesQ.refetch()} />}

      <div className="dsp-tabs">
        {TABS.map((t) => (
          <button key={t.id} aria-pressed={tab === t.id} className={`dsp-tab ${tab === t.id ? 'dsp-tab-active' : ''}`}
            onClick={() => setTab(t.id)}>{t.label}</button>
        ))}
      </div>

      <div className="dsp-content">
        <AnimatePresence mode="wait">
          <motion.div key={tab}
            initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.15 }}>
            {tab === 'categories' && <CategoriesTab categories={categories} />}
            {tab === 'methods'    && <PaymentMethodsTab />}
          </motion.div>
        </AnimatePresence>
      </div>

    </motion.div>
  )
}

