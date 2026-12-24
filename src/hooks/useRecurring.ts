import { useCallback, useEffect, useRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/stores/authStore'
import { useDemoStore } from '@/stores/demoStore'
import { useUIStore } from '@/stores/uiStore'
import { getDueOccurrences } from '@/lib/recurring'
import { toISODateString } from '@/lib/utils'
import type { RecurringRule, RecurringRuleFormData } from '@/types/recurring.types'

export function useRecurringRules() {
  const userId = useAuthStore((s) => s.user?.id)
  const isDemo = useDemoStore((s) => s.isDemo)

  return useQuery({
    queryKey: ['recurring_rules', userId],
    enabled: isDemo || !!userId,
    queryFn: async (): Promise<RecurringRule[]> => {
      if (isDemo) return useDemoStore.getState().recurringRules

      const { data, error } = await supabase
        .from('recurring_rules')
        .select('*, category:categories(*)')
        .eq('user_id', userId!)
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as RecurringRule[]
    },
  })
}

export function useCreateRecurringRule() {
  const qc = useQueryClient()
  const userId = useAuthStore((s) => s.user?.id)
  const addToast = useUIStore((s) => s.addToast)

  return useMutation({
    // last_materialized_date defaults to null (never materialized) unless the
    // caller already knows the first occurrence exists as a transaction —
    // see ExpenseForm's "Make recurring" toggle, which passes the just-saved
    // transaction's own date so it isn't immediately re-materialized.
    mutationFn: async (data: RecurringRuleFormData & { last_materialized_date?: string | null }) => {
      const { last_materialized_date, ...rule } = data
      if (useDemoStore.getState().isDemo) {
        const categories = useDemoStore.getState().categories
        const created: RecurringRule = {
          id: `demo-rec-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          user_id: 'demo',
          category_id: rule.category_id,
          type: rule.type,
          amount: rule.amount,
          description: rule.description ?? null,
          cadence: rule.cadence,
          start_date: rule.start_date,
          end_date: rule.end_date ?? null,
          payment_method: rule.payment_method ?? null,
          account: rule.account ?? null,
          is_active: true,
          last_materialized_date: last_materialized_date ?? null,
          created_at: new Date().toISOString(),
          category: categories.find((c) => c.id === rule.category_id) ?? null,
        }
        useDemoStore.getState().addRecurringRule(created)
        return created
      }
      const { data: row, error } = await supabase
        .from('recurring_rules')
        .insert({
          ...rule,
          description: rule.description ?? null,
          end_date: rule.end_date ?? null,
          payment_method: rule.payment_method ?? null,
          account: rule.account ?? null,
          last_materialized_date: last_materialized_date ?? null,
          user_id: userId!,
        })
        .select('*, category:categories(*)')
        .single()
      if (error) throw error
      return row
    },
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: ['recurring_rules'] })
      // "Make recurring" on ExpenseForm creates the rule silently alongside
      // the transaction's own save toast — a second toast would be noise.
      if (!variables.last_materialized_date) {
        addToast({ type: 'success', message: 'Recurring rule added' })
      }
    },
    onError: (err: Error) => {
      addToast({ type: 'error', message: err.message })
    },
  })
}

export function useUpdateRecurringRule() {
  const qc = useQueryClient()
  const userId = useAuthStore((s) => s.user?.id)
  const addToast = useUIStore((s) => s.addToast)

  return useMutation({
    mutationFn: async ({ id, ...data }: Partial<RecurringRule> & { id: string }) => {
      if (useDemoStore.getState().isDemo) {
        const updated = useDemoStore.getState().updateRecurringRule(id, data)
        if (!updated) throw new Error('Recurring rule not found')
        return updated
      }
      const { data: row, error } = await supabase
        .from('recurring_rules')
        .update(data)
        .eq('id', id)
        .eq('user_id', userId!)
        .select('*, category:categories(*)')
        .single()
      if (error) throw error
      return row
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['recurring_rules'] })
    },
    onError: (err: Error) => {
      addToast({ type: 'error', message: err.message })
    },
  })
}

export function useDeleteRecurringRule() {
  const qc = useQueryClient()
  const userId = useAuthStore((s) => s.user?.id)
  const addToast = useUIStore((s) => s.addToast)

  return useMutation({
    mutationFn: async (id: string) => {
      if (useDemoStore.getState().isDemo) {
        useDemoStore.getState().removeRecurringRule(id)
        return
      }
      const { error } = await supabase
        .from('recurring_rules')
        .delete()
        .eq('id', id)
        .eq('user_id', userId!)
      if (error) throw error
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['recurring_rules'] })
      addToast({ type: 'success', message: 'Recurring rule deleted' })
    },
    onError: (err: Error) => {
      addToast({ type: 'error', message: err.message })
    },
  })
}

interface MaterializeResult {
  count: number
  undo: () => Promise<void>
}

// Not a useMutation — this runs on app open (useAutoMaterializeRecurring), not
// from a form, and hands back its own "undo". Both reject on failure; nothing is
// half-saved, so the next app open simply tries again.
export function useMaterializeRecurring() {
  const qc = useQueryClient()
  const userId = useAuthStore((s) => s.user?.id)
  const isDemo = useDemoStore((s) => s.isDemo)

  // Memoized so callers (the app-open effect below) can safely list it
  // as a dependency without the effect re-running on every render — this
  // function is otherwise recreated fresh each render like any other
  // closure, since it isn't a useMutation.
  const materialize = useCallback(async (): Promise<MaterializeResult | null> => {
    // Demo mode's recurring rules are static seed data with no real table to
    // write to — every other mutation in demo mode is already read-only via
    // useDemoGuard, materialization is the same story, just triggered
    // automatically instead of from a button.
    if (isDemo || !userId) return null

    const { data: rules, error: rulesErr } = await supabase
      .from('recurring_rules')
      .select('*')
      .eq('user_id', userId)
      .eq('is_active', true)
    if (rulesErr || !rules?.length) return null

    const today = new Date()
    const items = (rules as RecurringRule[])
      .map((rule) => ({
        rule_id: rule.id,
        last_date: rule.last_materialized_date,
        dates: getDueOccurrences(rule, today),
      }))
      .filter((item) => item.dates.length > 0)
    if (items.length === 0) return null

    // One RPC (migration 029) creates the transactions and advances the rules
    // together, and skips any rule another device has already advanced.
    const { data, error } = await supabase.rpc('materialize_recurring_rules', { p_items: items })
    if (error) throw error
    const createdIds = (data ?? []) as string[]
    if (createdIds.length === 0) return null

    qc.invalidateQueries({ queryKey: ['expenses'] })
    qc.invalidateQueries({ queryKey: ['recurring_rules'] })

    return {
      count: createdIds.length,
      // Leaves last_materialized_date where it is: rolling it back would make
      // the same entries due again the next time the app opens.
      undo: async () => {
        const { error: undoErr } = await supabase.from('transactions').delete().in('id', createdIds)
        if (undoErr) throw undoErr
        qc.invalidateQueries({ queryKey: ['expenses'] })
      },
    }
  }, [qc, userId, isDemo])

  return { materialize }
}

// Mounted once in AppShell: adds due entries when the app opens on any page,
// and again on a new day if an installed app was only left in the background.
export function useAutoMaterializeRecurring() {
  const { materialize } = useMaterializeRecurring()
  const userId = useAuthStore((s) => s.user?.id)
  const addToast = useUIStore((s) => s.addToast)
  const lastRun = useRef('')

  useEffect(() => {
    if (!userId) return

    function run() {
      const key = `${userId}|${toISODateString(new Date())}`
      if (document.visibilityState === 'hidden' || lastRun.current === key) return
      lastRun.current = key
      materialize().then((result) => {
        if (!result) return
        addToast({
          type: 'success',
          message: `${result.count} recurring transaction${result.count !== 1 ? 's' : ''} added`,
          duration: 6000,
          action: {
            label: 'Undo',
            onClick: () => {
              result.undo().catch(() => addToast({ type: 'error', message: "Couldn't undo. Delete the entries from Expenses instead." }))
            },
          },
        })
      }).catch(() => {
        addToast({ type: 'error', message: "Couldn't add your due recurring transactions. We'll try again next time you open the app." })
      })
    }

    run()
    document.addEventListener('visibilitychange', run)
    return () => document.removeEventListener('visibilitychange', run)
  }, [userId, materialize, addToast])
}
