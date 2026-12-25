import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase, fetchAllRows } from '@/lib/supabase'
import { balanceStart, buildMovements, computeBalance, computeMethodSplit } from '@/lib/balance'
import type { PaymentOption, PaymentSource } from '@/lib/paymentSource'
import { toastWithUndo } from '@/lib/undo'
import { getActiveCurrency, toISODateString } from '@/lib/utils'
import { useAuthStore } from '@/stores/authStore'
import { useDemoStore } from '@/stores/demoStore'
import { useUIStore } from '@/stores/uiStore'
import { useCategories } from '@/hooks/useCategories'
import { useExpenses } from '@/hooks/useExpenses'
import { useInvestments } from '@/hooks/useInvestments'
import { usePersons } from '@/hooks/useLedger'
import type {
  BalanceEntry, BalanceEntryInput, BalanceMethodEntry, BalanceMethodInput, BalanceSettings, HouseholdCash,
} from '@/types/balance.types'
import type { UserProfile } from '@/types/database.types'
import type { Category, Transaction } from '@/types/expense.types'

// True on a database that hasn't run 034 (the balance) or 035 (amounts per
// method) yet: that part is then hidden rather than shown as an error.
export function isBalanceSchemaMissing(error: unknown): boolean {
  const msg = (error as { message?: string } | null)?.message ?? ''
  return /balance_entries|balance_method_entries|get_my_household_cash/i.test(msg) && /could not find|does not exist|schema cache/i.test(msg)
}

const NO_ENTRIES: BalanceEntry[] = []
const NO_METHOD_ENTRIES: BalanceMethodEntry[] = []

/** The user's own entries. null = not available on this database yet. */
export function useBalanceEntries() {
  const userId = useAuthStore((s) => s.user?.id)
  const isDemo = useDemoStore((s) => s.isDemo)

  return useQuery({
    queryKey: ['balance', 'entries', userId, isDemo],
    enabled: isDemo || !!userId,
    queryFn: async (): Promise<BalanceEntry[] | null> => {
      if (isDemo) return useDemoStore.getState().balanceEntries
      try {
        return await fetchAllRows<BalanceEntry>((f, t) =>
          supabase.from('balance_entries').select('*').eq('user_id', userId!)
            .order('entry_date').order('created_at').order('id').range(f, t),
        )
      } catch (error) {
        if (isBalanceSchemaMissing(error)) return null
        throw error
      }
    },
  })
}

/** Amounts per method and moves between them. null = not available on this database yet. */
export function useBalanceMethodEntries(options?: { enabled?: boolean }) {
  const userId = useAuthStore((s) => s.user?.id)
  const isDemo = useDemoStore((s) => s.isDemo)

  return useQuery({
    queryKey: ['balance', 'methods', userId, isDemo],
    enabled: (isDemo || !!userId) && (options?.enabled ?? true),
    queryFn: async (): Promise<BalanceMethodEntry[] | null> => {
      if (isDemo) return useDemoStore.getState().balanceMethodEntries
      try {
        return await fetchAllRows<BalanceMethodEntry>((f, t) =>
          supabase.from('balance_method_entries').select('*').eq('user_id', userId!)
            .order('entry_date').order('created_at').order('id').range(f, t),
        )
      } catch (error) {
        if (isBalanceSchemaMissing(error)) return null
        throw error
      }
    },
  })
}

// Under 'household-hub-summaries' so every household change refreshes it
function useHouseholdCash(from: string | null) {
  const userId = useAuthStore((s) => s.user?.id)
  const isDemo = useDemoStore((s) => s.isDemo)

  return useQuery({
    queryKey: ['household-hub-summaries', 'my-cash', userId, isDemo, from],
    enabled: (isDemo || !!userId) && from !== null,
    staleTime: 0,
    queryFn: async (): Promise<HouseholdCash[]> => {
      if (isDemo) return demoHouseholdCash(from!)
      return fetchAllRows<HouseholdCash>((f, t) =>
        supabase.rpc('get_my_household_cash', { p_from: from! })
          .order('moved_on').order('id').range(f, t),
      )
    },
  })
}

function demoHouseholdCash(from: string): HouseholdCash[] {
  return Object.values(useDemoStore.getState().households).flatMap((d) => {
    const mine = new Set(d.members.filter((m) => m.user_id === 'demo').map((m) => m.id))
    const base = { household_name: d.household.name, currency: d.household.currency }
    return [
      ...d.expenses.filter((e) => mine.has(e.paid_by)).map((e) => ({
        ...base, id: e.id, kind: 'expense' as const, amount: -e.amount, moved_on: e.expense_date, label: e.description, created_at: e.created_at, payment_method: e.payment_method,
      })),
      ...d.settlements
        .filter((s) => s.status === 'verified' && (mine.has(s.from_member) || mine.has(s.to_member)))
        .map((s) => ({
          ...base, id: s.id, kind: 'settlement' as const, amount: mine.has(s.from_member) ? -s.amount : s.amount, moved_on: s.settled_on, label: null, created_at: s.created_at, payment_method: s.payment_method,
        })),
    ].filter((c) => c.moved_on >= from)
  })
}

export function useBalanceSettings(): BalanceSettings {
  const isDemo = useDemoStore((s) => s.isDemo)
  const demo = useDemoStore((s) => s.balanceSettings)
  const ledger = useAuthStore((s) => s.profile?.balance_include_ledger)
  const investments = useAuthStore((s) => s.profile?.balance_include_investments)
  return useMemo(
    () => (isDemo ? demo : { includeLedger: ledger ?? true, includeInvestments: investments ?? false }),
    [isDemo, demo, ledger, investments],
  )
}

/**
 * The total balance and its history. `summary` is null until the user sets one.
 * `loadAll` also loads what is switched off, so `preview` can say what the total
 * would become, and the amounts per method.
 */
export function useBalance({ loadAll = false }: { loadAll?: boolean } = {}) {
  const settings = useBalanceSettings()
  const entriesQ = useBalanceEntries()
  const entries = entriesQ.data
  const methodsQ = useBalanceMethodEntries({ enabled: loadAll })
  const methodEntries = methodsQ.data ?? NO_METHOD_ENTRIES
  const from = entries ? balanceStart(entries) : null
  const tracking = from !== null
  const today = toISODateString(new Date())

  // Same filters as the Dashboard's all-time query, so the two share a cache
  const txnsQ = useExpenses({ from: '2000-01-01', to: today }, { enabled: tracking })
  const personsQ = usePersons({ enabled: tracking && (loadAll || settings.includeLedger) })
  const investmentsQ = useInvestments({ enabled: tracking && (loadAll || settings.includeInvestments) })
  const householdQ = useHouseholdCash(from)

  const queries = [entriesQ, methodsQ, txnsQ, personsQ, investmentsQ, householdQ]
  const isError = queries.some((q) => q.isError)
  // isLoading is false for a query that is switched off
  const isLoading = queries.some((q) => q.isLoading)
  const ready = !isError && !isLoading

  const { data: transactions } = txnsQ
  const { data: persons } = personsQ
  const { data: investments } = investmentsQ
  const { data: household } = householdQ
  const currency = getActiveCurrency()

  const movementsFor = useMemo(
    () => (s: BalanceSettings) => buildMovements({ transactions, persons, investments, household, currency }, s),
    [transactions, persons, investments, household, currency],
  )
  const preview = useMemo(
    () => (s: BalanceSettings) =>
      ready && entries ? computeBalance(entries, movementsFor(s), today, methodEntries) : null,
    [ready, entries, movementsFor, today, methodEntries],
  )
  const summary = useMemo(() => preview(settings), [preview, settings])
  const split = useMemo(
    () => (summary && entries && methodsQ.data
      ? computeMethodSplit(summary.balance, methodsQ.data, entries, movementsFor(settings), today)
      : null),
    [summary, entries, methodsQ.data, movementsFor, settings, today],
  )

  return {
    /** Never a partial total: null while loading or after an error */
    summary,
    /** Amounts per method; null until loaded, and on databases without 035 */
    split,
    entries: entries ?? NO_ENTRIES,
    methodEntries,
    preview,
    settings,
    tracking,
    /** False when the database hasn't run migration 034 */
    available: entries !== null,
    isLoading,
    isError,
    refetch: () => queries.forEach((q) => { if (q.isError) void q.refetch() }),
  }
}

export function useCreateBalanceEntry() {
  const qc = useQueryClient()
  const userId = useAuthStore((s) => s.user?.id)
  const addToast = useUIStore((s) => s.addToast)

  return useMutation({
    mutationFn: async (input: BalanceEntryInput) => {
      if (useDemoStore.getState().isDemo) {
        useDemoStore.getState().addBalanceEntries([{
          ...input, id: `demo-bal-${crypto.randomUUID()}`, user_id: 'demo', created_at: new Date().toISOString(),
        }])
        return
      }
      if (!userId) throw new Error('You must be signed in')
      const { error } = await supabase.from('balance_entries').insert({ ...input, user_id: userId })
      if (error) throw error
    },
    onSuccess: async (_data, input) => {
      await qc.invalidateQueries({ queryKey: ['balance'] })
      addToast({ type: 'success', message: input.kind === 'add' ? 'Money added' : 'Balance saved' })
    },
    onError: (err: Error) => addToast({ type: 'error', message: err.message }),
  })
}

async function insertMethodEntries(rows: BalanceMethodInput[], userId: string | undefined): Promise<BalanceMethodEntry[]> {
  if (useDemoStore.getState().isDemo) {
    const created = rows.map((row) => ({
      ...row, id: `demo-balm-${crypto.randomUUID()}`, user_id: 'demo', created_at: new Date().toISOString(),
    }))
    useDemoStore.getState().addBalanceMethodEntries(created)
    return created
  }
  if (!userId) throw new Error('You must be signed in')
  const { data, error } = await supabase
    .from('balance_method_entries').insert(rows.map((row) => ({ ...row, user_id: userId }))).select()
  if (error) throw error
  return data as BalanceMethodEntry[]
}

/** Says what one method has now. */
export function useSetMethodAmount() {
  const qc = useQueryClient()
  const userId = useAuthStore((s) => s.user?.id)
  const addToast = useUIStore((s) => s.addToast)

  return useMutation({
    mutationFn: ({ method, account, amount }: PaymentSource & { method: string; amount: number }) =>
      insertMethodEntries([{
        kind: 'set', payment_method: method, account: account ?? null, to_payment_method: null, to_account: null,
        amount, entry_date: toISODateString(new Date()), note: null,
      }], userId),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['balance'] })
      addToast({ type: 'success', message: 'Amount saved' })
    },
    onError: (err: Error) => addToast({ type: 'error', message: err.message }),
  })
}

interface MoveInput {
  from: PaymentOption
  to: PaymentOption
  amount: number
  fee: number
  date: string
  note: string | null
}

// "Cashout Charge" and "Bank & Transfer Fees" are the seeded names
function feeCategory(categories: Category[]) {
  const match = (re: RegExp) => categories.find((c) => c.type === 'Expense' && !c.event_id && re.test(c.name))
  return match(/cash ?-?out|transfer fee/i) ?? match(/\b(fees?|charges?)\b/i) ?? match(/^others?$/i) ?? null
}

/** Moves money between two methods. The fee, if any, is saved as an expense in the same step. */
export function useMoveMoney() {
  const qc = useQueryClient()
  const userId = useAuthStore((s) => s.user?.id)
  const addToast = useUIStore((s) => s.addToast)
  const { data: categories = [] } = useCategories('Expense')

  async function removeFee(id: string) {
    if (useDemoStore.getState().isDemo) {
      useDemoStore.getState().removeTransaction(id)
      return
    }
    const { error } = await supabase.from('transactions').delete().eq('id', id).eq('user_id', userId!)
    if (error) throw error
  }

  const refresh = () => Promise.all([
    qc.invalidateQueries({ queryKey: ['balance'] }),
    qc.invalidateQueries({ queryKey: ['expenses'] }),
  ])

  return useMutation({
    mutationFn: async ({ from, to, amount, fee, date, note }: MoveInput) => {
      let feeId: string | null = null
      if (fee > 0) {
        const category = feeCategory(categories)
        const row = {
          type: 'Expense' as const, amount: fee, txn_date: date, category_id: category?.id ?? null, event_id: null,
          description: `Fee: ${from.label} to ${to.label}`,
          payment_method: from.method ?? null, account: from.account ?? null,
        }
        if (useDemoStore.getState().isDemo) {
          feeId = `demo-${crypto.randomUUID()}`
          useDemoStore.getState().addTransaction({
            ...row, id: feeId, user_id: 'demo', created_at: new Date().toISOString(), category, event: null,
          } as Transaction)
        } else {
          if (!userId) throw new Error('You must be signed in')
          const { data, error } = await supabase.from('transactions').insert({ ...row, user_id: userId }).select('id').single()
          if (error) throw error
          feeId = data.id as string
        }
      }
      try {
        const [move] = await insertMethodEntries([{
          kind: 'move', payment_method: from.method!, account: from.account ?? null,
          to_payment_method: to.method!, to_account: to.account ?? null, amount, entry_date: date, note,
        }], userId)
        return { moveId: move.id, feeId }
      } catch (error) {
        // Never leave a fee behind for a move that didn't happen
        if (feeId) await removeFee(feeId)
        throw error
      }
    },
    onSuccess: async ({ moveId, feeId }, { fee }) => {
      await refresh()
      toastWithUndo(addToast, fee > 0 ? 'Money moved, fee saved as an expense' : 'Money moved', async () => {
        await deleteRows('balance_method_entries', [moveId], userId)
        if (feeId) await removeFee(feeId)
        await refresh()
      })
    },
    onError: (err: Error) => addToast({ type: 'error', message: err.message }),
  })
}

async function deleteRows(table: 'balance_entries' | 'balance_method_entries', ids: string[], userId: string | undefined) {
  if (useDemoStore.getState().isDemo) {
    const demo = useDemoStore.getState()
    if (table === 'balance_entries') demo.removeBalanceEntries(ids)
    else demo.removeBalanceMethodEntries(ids)
    return
  }
  if (!userId) throw new Error('You must be signed in')
  // Ids go in the URL, so a long list is sent in batches
  for (let i = 0; i < ids.length; i += 100) {
    const { error } = await supabase.from(table).delete().in('id', ids.slice(i, i + 100)).eq('user_id', userId)
    if (error) throw error
  }
}

interface DeleteInput {
  entries?: BalanceEntry[]
  methodEntries?: BalanceMethodEntry[]
  message: string
}

/** Removes some entries, or all of them to stop tracking. Undo puts them back as they were. */
export function useDeleteBalanceEntries() {
  const qc = useQueryClient()
  const userId = useAuthStore((s) => s.user?.id)
  const addToast = useUIStore((s) => s.addToast)

  return useMutation({
    mutationFn: async ({ entries = [], methodEntries = [] }: DeleteInput) => {
      await deleteRows('balance_method_entries', methodEntries.map((e) => e.id), userId)
      await deleteRows('balance_entries', entries.map((e) => e.id), userId)
    },
    onSuccess: (_data, { entries = [], methodEntries = [], message }) => {
      toastWithUndo(addToast, message, async () => {
        if (useDemoStore.getState().isDemo) {
          useDemoStore.getState().addBalanceEntries(entries)
          useDemoStore.getState().addBalanceMethodEntries(methodEntries)
        } else {
          for (const [table, rows] of [['balance_entries', entries], ['balance_method_entries', methodEntries]] as const) {
            if (rows.length === 0) continue
            const { error } = await supabase.from(table).insert([...rows])
            if (error) throw error
          }
        }
        await qc.invalidateQueries({ queryKey: ['balance'] })
      })
    },
    onError: (err: Error) => addToast({ type: 'error', message: err.message }),
    onSettled: () => qc.invalidateQueries({ queryKey: ['balance'] }),
  })
}

export function useSaveBalanceSettings() {
  const userId = useAuthStore((s) => s.user?.id)
  const addToast = useUIStore((s) => s.addToast)

  return useMutation({
    mutationFn: async (next: BalanceSettings) => {
      if (useDemoStore.getState().isDemo) {
        useDemoStore.getState().setBalanceSettings(next)
        return
      }
      if (!userId) throw new Error('You must be signed in')
      const { data, error } = await supabase
        .from('profiles')
        .update({ balance_include_ledger: next.includeLedger, balance_include_investments: next.includeInvestments })
        .eq('id', userId)
        .select()
        .single()
      if (error) throw error
      useAuthStore.getState().setProfile(data as UserProfile)
    },
    onError: (err: Error) => addToast({ type: 'error', message: err.message }),
  })
}
