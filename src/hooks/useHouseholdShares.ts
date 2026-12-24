import { useQuery } from '@tanstack/react-query'
import { supabase, fetchAllRows } from '@/lib/supabase'
import { useAuthStore } from '@/stores/authStore'
import { useDemoStore } from '@/stores/demoStore'
import { isHouseholdSchemaMissing } from '@/hooks/useHousehold'
import type { HouseholdShareData } from '@/lib/aiHouseholdShare'

const EMPTY: HouseholdShareData = { households: [], shares: [], linkedExpenseIds: [], settlementIds: [] }

interface ShareRow {
  id: string
  household_id: string
  description: string
  category: string | null
  expense_date: string
  shared_expense_splits: Array<{ share: number | string }>
}

// The signed-in user's own share of every household expense, for the AI
// features. Only their split is fetched, never what other members owe.
// The key sits under 'household-hub-summaries' so every household change
// refreshes it; staleTime 0 also picks up links added from personal expenses.
export function useHouseholdShares(options?: { enabled?: boolean }) {
  const userId = useAuthStore((s) => s.user?.id)
  const isDemo = useDemoStore((s) => s.isDemo)

  return useQuery({
    queryKey: ['household-hub-summaries', 'my-shares', userId, isDemo],
    enabled: (isDemo || !!userId) && (options?.enabled ?? true),
    staleTime: 0,
    queryFn: async (): Promise<HouseholdShareData> => {
      if (isDemo) return demoShares()

      const { data: hhData, error: hhErr } = await supabase
        .from('households').select('id, name, currency').order('created_at')
      if (hhErr) {
        if (isHouseholdSchemaMissing(hhErr)) return EMPTY
        throw hhErr
      }
      const households = (hhData ?? []) as HouseholdShareData['households']
      if (households.length === 0) return EMPTY

      const { data: mine, error: memErr } = await supabase
        .from('household_members').select('id').eq('user_id', userId!)
      if (memErr) throw memErr
      const memberIds = (mine ?? []).map((m) => m.id as string)
      if (memberIds.length === 0) return { ...EMPTY, households }

      const ids = households.map((h) => h.id)
      const [expenses, settlements, linked] = await Promise.all([
        fetchAllRows<ShareRow>((f, t) =>
          supabase
            .from('shared_expenses')
            .select('id, household_id, description, category, expense_date, shared_expense_splits!inner(share)')
            .in('household_id', ids)
            .in('shared_expense_splits.member_id', memberIds)
            .order('id')
            .range(f, t),
        ),
        fetchAllRows<{ id: string }>((f, t) =>
          supabase.from('household_settlements').select('id').in('household_id', ids).order('id').range(f, t),
        ),
        fetchAllRows<{ shared_expense_id: string }>((f, t) =>
          supabase
            .from('transactions')
            .select('shared_expense_id')
            .eq('user_id', userId!)
            .not('shared_expense_id', 'is', null)
            .order('id')
            .range(f, t),
        ),
      ])

      return {
        households,
        shares: expenses.map((e) => ({
          expenseId: e.id,
          householdId: e.household_id,
          date: e.expense_date,
          description: e.description,
          category: e.category,
          share: e.shared_expense_splits.reduce((sum, s) => sum + Number(s.share), 0),
        })),
        linkedExpenseIds: linked.map((t) => t.shared_expense_id),
        settlementIds: settlements.map((s) => s.id),
      }
    },
  })
}

function demoShares(): HouseholdShareData {
  const { households, transactions } = useDemoStore.getState()
  const details = Object.values(households)
    .sort((a, b) => a.household.created_at.localeCompare(b.household.created_at))
  return {
    households: details.map(({ household: h }) => ({ id: h.id, name: h.name, currency: h.currency })),
    shares: details.flatMap((d) => {
      const mine = new Set(d.members.filter((m) => m.user_id === 'demo').map((m) => m.id))
      return d.expenses.map((e) => ({
        expenseId: e.id,
        householdId: d.household.id,
        date: e.expense_date,
        description: e.description,
        category: e.category,
        share: e.splits.filter((s) => mine.has(s.member_id)).reduce((sum, s) => sum + s.share, 0),
      }))
    }),
    linkedExpenseIds: transactions.flatMap((t) => (t.shared_expense_id ? [t.shared_expense_id] : [])),
    settlementIds: details.flatMap((d) => d.settlements.map((s) => s.id)),
  }
}
