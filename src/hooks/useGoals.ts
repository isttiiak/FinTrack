import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase, fetchAllRows } from '@/lib/supabase'
import { summarizeGoals } from '@/lib/goals'
import type { GoalProgress } from '@/lib/goals'
import { toastWithUndo } from '@/lib/undo'
import { toISODateString } from '@/lib/utils'
import { useAuthStore } from '@/stores/authStore'
import { useDemoStore } from '@/stores/demoStore'
import { useUIStore } from '@/stores/uiStore'
import type { SavingsGoal, SavingsGoalEntry, SavingsGoalInput } from '@/types/goal.types'

// True on a database that hasn't run 036: goals are then hidden, not an error
function isGoalSchemaMissing(error: unknown): boolean {
  const msg = (error as { message?: string } | null)?.message ?? ''
  return /savings_goal/i.test(msg) && /could not find|does not exist|schema cache/i.test(msg)
}

interface GoalRows {
  goals: SavingsGoal[]
  entries: SavingsGoalEntry[]
}

/** `summary` is null while loading, after an error, and on databases without 036. */
export function useGoals(options?: { enabled?: boolean }) {
  const userId = useAuthStore((s) => s.user?.id)
  const isDemo = useDemoStore((s) => s.isDemo)
  const today = toISODateString(new Date())

  const query = useQuery({
    queryKey: ['goals', userId, isDemo],
    enabled: (isDemo || !!userId) && (options?.enabled ?? true),
    queryFn: async (): Promise<GoalRows | null> => {
      if (isDemo) {
        const { savingsGoals, savingsGoalEntries } = useDemoStore.getState()
        return { goals: savingsGoals, entries: savingsGoalEntries }
      }
      try {
        const [goals, entries] = await Promise.all([
          fetchAllRows<SavingsGoal>((f, t) =>
            supabase.from('savings_goals').select('*').eq('user_id', userId!).order('created_at').order('id').range(f, t)),
          fetchAllRows<SavingsGoalEntry>((f, t) =>
            supabase.from('savings_goal_entries').select('*').eq('user_id', userId!).order('created_at').order('id').range(f, t)),
        ])
        return { goals, entries }
      } catch (error) {
        if (isGoalSchemaMissing(error)) return null
        throw error
      }
    },
  })
  const { data } = query
  const summary = useMemo(() => (data ? summarizeGoals(data.goals, data.entries, today) : null), [data, today])
  return { summary, rows: data ?? null, isError: query.isError, refetch: query.refetch }
}

function useGoalContext() {
  const qc = useQueryClient()
  const userId = useAuthStore((s) => s.user?.id)
  const addToast = useUIStore((s) => s.addToast)
  return {
    userId,
    addToast,
    refresh: () => qc.invalidateQueries({ queryKey: ['goals'] }),
    onError: (err: Error) => addToast({ type: 'error', message: err.message }),
  }
}

/** Adds a goal, or changes the one with `id`. */
export function useSaveGoal() {
  const { userId, addToast, refresh, onError } = useGoalContext()

  return useMutation({
    mutationFn: async ({ id, ...input }: SavingsGoalInput & { id?: string }) => {
      const demo = useDemoStore.getState()
      if (demo.isDemo) {
        demo.setSavings({
          savingsGoals: id
            ? demo.savingsGoals.map((g) => (g.id === id ? { ...g, ...input } : g))
            : [...demo.savingsGoals, {
                ...input, id: `demo-goal-${crypto.randomUUID()}`, user_id: 'demo', completed_at: null, created_at: new Date().toISOString(),
              }],
        })
        return
      }
      if (!userId) throw new Error('You must be signed in')
      const { error } = id
        ? await supabase.from('savings_goals').update(input).eq('id', id).eq('user_id', userId)
        : await supabase.from('savings_goals').insert({ ...input, user_id: userId })
      if (error) throw error
    },
    onSuccess: async (_data, { id }) => {
      await refresh()
      addToast({ type: 'success', message: id ? 'Goal saved' : 'Goal added' })
    },
    onError,
  })
}

/** Sets money aside for a goal, or takes it out when `amount` is below zero. */
export function useAddToGoal() {
  const { userId, addToast, refresh, onError } = useGoalContext()

  return useMutation({
    mutationFn: async ({ goalId, amount }: { goalId: string; amount: number }): Promise<string> => {
      const row = { goal_id: goalId, amount, entry_date: toISODateString(new Date()) }
      const demo = useDemoStore.getState()
      if (demo.isDemo) {
        const id = `demo-goale-${crypto.randomUUID()}`
        demo.setSavings({
          savingsGoalEntries: [...demo.savingsGoalEntries, { ...row, id, user_id: 'demo', created_at: new Date().toISOString() }],
        })
        return id
      }
      if (!userId) throw new Error('You must be signed in')
      const { data, error } = await supabase.from('savings_goal_entries').insert({ ...row, user_id: userId }).select('id').single()
      if (error) throw error
      return data.id as string
    },
    onSuccess: async (id, { amount }) => {
      await refresh()
      toastWithUndo(addToast, amount > 0 ? 'Money set aside' : 'Money taken out', async () => {
        const demo = useDemoStore.getState()
        if (demo.isDemo) {
          demo.setSavings({ savingsGoalEntries: demo.savingsGoalEntries.filter((e) => e.id !== id) })
        } else {
          const { error } = await supabase.from('savings_goal_entries').delete().eq('id', id).eq('user_id', userId!)
          if (error) throw error
        }
        await refresh()
      })
    },
    onError,
  })
}

async function setCompletedAt(id: string, completed_at: string | null, userId: string | undefined) {
  const demo = useDemoStore.getState()
  if (demo.isDemo) {
    demo.setSavings({ savingsGoals: demo.savingsGoals.map((g) => (g.id === id ? { ...g, completed_at } : g)) })
    return
  }
  if (!userId) throw new Error('You must be signed in')
  const { error } = await supabase.from('savings_goals').update({ completed_at }).eq('id', id).eq('user_id', userId)
  if (error) throw error
}

/** Finishes a goal, which stops it setting money aside, or opens it again. */
export function useFinishGoal() {
  const { userId, addToast, refresh, onError } = useGoalContext()

  return useMutation({
    mutationFn: ({ goal, done }: { goal: SavingsGoal; done: boolean }) =>
      setCompletedAt(goal.id, done ? new Date().toISOString() : null, userId),
    onSuccess: async (_data, { goal, done }) => {
      await refresh()
      toastWithUndo(addToast, done ? 'Goal finished' : 'Goal opened again', async () => {
        await setCompletedAt(goal.id, goal.completed_at, userId)
        await refresh()
      })
    },
    onError,
  })
}

/** Removes a goal with its history. Undo puts both back as they were. */
export function useDeleteGoal() {
  const { userId, addToast, refresh, onError } = useGoalContext()

  return useMutation({
    mutationFn: async ({ goal }: GoalProgress) => {
      const demo = useDemoStore.getState()
      if (demo.isDemo) {
        demo.setSavings({
          savingsGoals: demo.savingsGoals.filter((g) => g.id !== goal.id),
          savingsGoalEntries: demo.savingsGoalEntries.filter((e) => e.goal_id !== goal.id),
        })
        return
      }
      if (!userId) throw new Error('You must be signed in')
      // Its entries go with it (ON DELETE CASCADE)
      const { error } = await supabase.from('savings_goals').delete().eq('id', goal.id).eq('user_id', userId)
      if (error) throw error
    },
    onSuccess: async (_data, { goal, entries }) => {
      await refresh()
      toastWithUndo(addToast, 'Goal deleted', async () => {
        const demo = useDemoStore.getState()
        if (demo.isDemo) {
          demo.setSavings({ savingsGoals: [...demo.savingsGoals, goal], savingsGoalEntries: [...demo.savingsGoalEntries, ...entries] })
        } else {
          const { error } = await supabase.from('savings_goals').insert(goal)
          if (error) throw error
          if (entries.length > 0) {
            const { error: entriesError } = await supabase.from('savings_goal_entries').insert(entries)
            if (entriesError) throw entriesError
          }
        }
        await refresh()
      })
    },
    onError,
  })
}
