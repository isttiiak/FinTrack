import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase, fetchAllRows } from '@/lib/supabase'
import { balanceStart, buildMovements, computeBalance } from '@/lib/balance'
import { toastWithUndo } from '@/lib/undo'
import { getActiveCurrency, toISODateString } from '@/lib/utils'
import { useAuthStore } from '@/stores/authStore'
import { useDemoStore } from '@/stores/demoStore'
import { useUIStore } from '@/stores/uiStore'
import { useExpenses } from '@/hooks/useExpenses'
import { useInvestments } from '@/hooks/useInvestments'
import { usePersons } from '@/hooks/useLedger'
import type { BalanceEntry, BalanceEntryInput, BalanceSettings, HouseholdCash } from '@/types/balance.types'
import type { UserProfile } from '@/types/database.types'

// True on a database that hasn't run 034 yet: the balance is then hidden
// rather than shown as an error.
export function isBalanceSchemaMissing(error: unknown): boolean {
  const msg = (error as { message?: string } | null)?.message ?? ''
  return /balance_entries|get_my_household_cash/i.test(msg) && /could not find|does not exist|schema cache/i.test(msg)
}

const NO_ENTRIES: BalanceEntry[] = []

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
        ...base, id: e.id, kind: 'expense' as const, amount: -e.amount, moved_on: e.expense_date, label: e.description, created_at: e.created_at,
      })),
      ...d.settlements
        .filter((s) => s.status === 'verified' && (mine.has(s.from_member) || mine.has(s.to_member)))
        .map((s) => ({
          ...base, id: s.id, kind: 'settlement' as const, amount: mine.has(s.from_member) ? -s.amount : s.amount, moved_on: s.settled_on, label: null, created_at: s.created_at,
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
 * would become.
 */
export function useBalance({ loadAll = false }: { loadAll?: boolean } = {}) {
  const settings = useBalanceSettings()
  const entriesQ = useBalanceEntries()
  const entries = entriesQ.data
  const from = entries ? balanceStart(entries) : null
  const tracking = from !== null
  const today = toISODateString(new Date())

  // Same filters as the Dashboard's all-time query, so the two share a cache
  const txnsQ = useExpenses({ from: '2000-01-01', to: today }, { enabled: tracking })
  const personsQ = usePersons({ enabled: tracking && (loadAll || settings.includeLedger) })
  const investmentsQ = useInvestments({ enabled: tracking && (loadAll || settings.includeInvestments) })
  const householdQ = useHouseholdCash(from)

  const queries = [entriesQ, txnsQ, personsQ, investmentsQ, householdQ]
  const isError = queries.some((q) => q.isError)
  // isLoading is false for a query that is switched off
  const isLoading = queries.some((q) => q.isLoading)
  const ready = !isError && !isLoading

  const { data: transactions } = txnsQ
  const { data: persons } = personsQ
  const { data: investments } = investmentsQ
  const { data: household } = householdQ
  const currency = getActiveCurrency()

  const preview = useMemo(
    () => (s: BalanceSettings) =>
      ready && entries
        ? computeBalance(entries, buildMovements({ transactions, persons, investments, household, currency }, s), today)
        : null,
    [ready, entries, transactions, persons, investments, household, currency, today],
  )
  const summary = useMemo(() => preview(settings), [preview, settings])

  return {
    /** Never a partial total: null while loading or after an error */
    summary,
    entries: entries ?? NO_ENTRIES,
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

/** Removes one entry, or all of them to stop tracking. Undo puts them back as they were. */
export function useDeleteBalanceEntries() {
  const qc = useQueryClient()
  const userId = useAuthStore((s) => s.user?.id)
  const addToast = useUIStore((s) => s.addToast)

  return useMutation({
    mutationFn: async ({ entries }: { entries: BalanceEntry[]; message: string }) => {
      const ids = entries.map((e) => e.id)
      if (useDemoStore.getState().isDemo) {
        useDemoStore.getState().removeBalanceEntries(ids)
        return
      }
      if (!userId) throw new Error('You must be signed in')
      // Ids go in the URL, so a long list is sent in batches
      for (let i = 0; i < ids.length; i += 100) {
        const { error } = await supabase.from('balance_entries').delete().in('id', ids.slice(i, i + 100)).eq('user_id', userId)
        if (error) throw error
      }
    },
    onSuccess: (_data, { entries, message }) => {
      toastWithUndo(addToast, message, async () => {
        if (useDemoStore.getState().isDemo) {
          useDemoStore.getState().addBalanceEntries(entries)
        } else {
          const { error } = await supabase.from('balance_entries').insert(entries)
          if (error) throw error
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
