import { useQuery, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { supabase, fetchAllRows } from '@/lib/supabase'
import { useAuthStore } from '@/stores/authStore'
import { useDemoStore } from '@/stores/demoStore'
import { useUIStore } from '@/stores/uiStore'
import { useDemoGuard, DemoBlockedError } from '@/hooks/useDemoGuard'
import { DEMO_MEMBER_ID } from '@/lib/demoHousehold'
import { computeBalances, isHouseholdAdminRole, type UnkeptExtra } from '@/lib/household'
import { countMoneyActions } from '@/lib/householdPending'
import { normalizeInviteCode } from '@/lib/householdInvite'
import type {
  EditRequestStatus,
  ExpenseEditRequest,
  ExpenseSplit,
  Household,
  HouseholdActivity,
  HouseholdCategory,
  HouseholdDetail,
  HouseholdHubSummary,
  HouseholdMember,
  HouseholdPaymentMethod,
  HouseholdRecurringBill,
  HouseholdRecurringBillInput,
  HouseholdRole,
  HouseholdSettlement,
  HouseholdStatus,
  PaymentRequest,
  SharedExpense,
  SharedExpenseInput,
  WhoCanLogForOthers,
} from '@/types/household.types'

// Demo mode households run in memory via useDemoStore; invite joining still
// requires a signed-in account.

export function useHouseholds() {
  const userId = useAuthStore((s) => s.user?.id)
  const isDemo = useDemoStore((s) => s.isDemo)

  return useQuery({
    queryKey: ['households', userId, isDemo],
    enabled: isDemo || !!userId,
    queryFn: async (): Promise<Household[]> => {
      if (isDemo) {
        return Object.values(useDemoStore.getState().households)
          .map((d) => d.household)
          .sort((a, b) => a.created_at.localeCompare(b.created_at))
      }
      const { data, error } = await supabase.from('households').select('*').order('created_at')
      if (error) throw error
      return (data ?? []).map((h) => ({
        ...(h as Household),
        monthly_budget: h.monthly_budget != null ? Number(h.monthly_budget) : null,
      }))
    },
  })
}

export function useHouseholdHubSummaries() {
  const userId = useAuthStore((s) => s.user?.id)
  const isDemo = useDemoStore((s) => s.isDemo)

  return useQuery({
    queryKey: ['household-hub-summaries', userId, isDemo],
    enabled: isDemo || !!userId,
    queryFn: async (): Promise<HouseholdHubSummary[]> => {
      if (isDemo) {
        const details = Object.values(useDemoStore.getState().households)
          .sort((a, b) => a.household.created_at.localeCompare(b.household.created_at))
        return details.map((d) => buildHubSummary(d, 'demo'))
      }

      const { data: hhData, error: hhErr } = await supabase
        .from('households')
        .select('*')
        .order('created_at')
      if (hhErr) throw hhErr
      const households = (hhData ?? []).map((h) => ({
        ...(h as Household),
        monthly_budget: h.monthly_budget != null ? Number(h.monthly_budget) : null,
      }))
      if (households.length === 0) return []

      const ids = households.map((h) => h.id)
      const [membersRes, expensesRes, settlementsRes, reqsRes, editReqsRes] = await Promise.all([
        supabase.from('household_members').select('*').in('household_id', ids).order('created_at'),
        fetchAllRows<Pick<SharedExpense, 'id' | 'household_id' | 'paid_by' | 'amount' | 'splits'>>((f, t) =>
          supabase
            .from('shared_expenses')
            .select('id, household_id, paid_by, amount, splits:shared_expense_splits(member_id, share)')
            .in('household_id', ids)
            .order('id')
            .range(f, t),
        ),
        fetchAllRows<HouseholdSettlement>((f, t) =>
          supabase
            .from('household_settlements')
            .select('*') // naming extra_kept would fail before migration 040 is applied
            .in('household_id', ids)
            .order('id')
            .range(f, t),
        ),
        supabase
          .from('household_payment_requests')
          .select('id, household_id, from_member, to_member, status, created_at')
          .in('household_id', ids)
          .eq('status', 'open'),
        supabase
          .from('household_expense_edit_requests')
          .select('id, household_id, status')
          .in('household_id', ids)
          .eq('status', 'pending'),
      ])
      if (membersRes.error) throw membersRes.error

      const allMembers = (membersRes.data ?? []) as HouseholdMember[]
      const openReqs = (reqsRes.data ?? []) as Array<Pick<PaymentRequest, 'id' | 'household_id' | 'from_member' | 'to_member' | 'status' | 'created_at'>>
      const pendingEdits = (editReqsRes.data ?? []) as Array<Pick<ExpenseEditRequest, 'id' | 'household_id' | 'status'>>

      return households.map((h) => {
        const members = allMembers.filter((m) => m.household_id === h.id)
        const activeMembers = members.filter((m) => m.status === 'active')
        const me = activeMembers.find((m) => m.user_id === userId)
        const myId = me?.id ?? null
        const myRole: HouseholdRole = me?.role ?? 'member'
        const hhExpenses = expensesRes
          .filter((e) => e.household_id === h.id)
          .map((e) => ({
            ...e,
            amount: Number(e.amount),
            splits: (e.splits ?? []).map((s) => ({ member_id: s.member_id, share: Number(s.share) })),
          }))
        const hhSettlements = settlementsRes
          .filter((s) => s.household_id === h.id)
          .map((s) => ({ ...s, amount: Number(s.amount), extra_kept: Number(s.extra_kept ?? 0) }))
        const balances = computeBalances(
          members.map((m) => m.id),
          hhExpenses,
          hhSettlements,
        )
        const myBalance = myId ? (balances.get(myId) ?? 0) : 0

        let pendingActionCount = 0
        if (myId && h.status === 'active') {
          const hhRequests = openReqs.filter((r) => r.household_id === h.id)
          pendingActionCount += countMoneyActions(hhSettlements, hhRequests, members, myId, myRole)
          if (isHouseholdAdminRole(myRole)) {
            pendingActionCount += pendingEdits.filter((er) => er.household_id === h.id).length
          }
        }

        return {
          household: h,
          myMemberId: myId,
          myRole,
          myBalance,
          activeMembers,
          expenseCount: hhExpenses.length,
          pendingActionCount,
        }
      })
    },
  })
}

function buildHubSummary(detail: HouseholdDetail, userId: string): HouseholdHubSummary {
  const activeMembers = detail.members.filter((m) => m.status === 'active')
  const me = activeMembers.find((m) => m.user_id === userId)
  const myId = me?.id ?? null
  const myRole: HouseholdRole = me?.role ?? 'member'
  const balances = computeBalances(
    detail.members.map((m) => m.id),
    detail.expenses,
    detail.settlements,
  )
  let pendingActionCount = 0
  if (myId && detail.household.status === 'active') {
    pendingActionCount += countMoneyActions(detail.settlements, detail.paymentRequests, detail.members, myId, myRole)
    if (isHouseholdAdminRole(myRole)) {
      pendingActionCount += detail.editRequests.filter((er) => er.status === 'pending').length
    }
  }
  return {
    household: detail.household,
    myMemberId: myId,
    myRole,
    myBalance: myId ? (balances.get(myId) ?? 0) : 0,
    activeMembers,
    expenseCount: detail.expenses.length,
    pendingActionCount,
  }
}

export function useHouseholdDetail(householdId: string | null) {
  const userId = useAuthStore((s) => s.user?.id)
  const isDemo = useDemoStore((s) => s.isDemo)

  return useQuery({
    queryKey: ['household', userId, isDemo, householdId],
    enabled: !!householdId && (isDemo || !!userId),
    queryFn: async (): Promise<HouseholdDetail | null> => {
      if (isDemo) return useDemoStore.getState().households[householdId!] ?? null

      const id = householdId!
      const [
        household,
        members,
        expenses,
        settlements,
        categories,
        paymentMethods,
        paymentRequests,
        editRequests,
        activity,
        recurringBills,
      ] = await Promise.all([
        supabase.from('households').select('*').eq('id', id).single(),
        supabase.from('household_members').select('*').eq('household_id', id).order('created_at'),
        fetchAllRows<SharedExpense>((f, t) =>
          supabase
            .from('shared_expenses')
            .select('*, splits:shared_expense_splits(member_id, share)')
            .eq('household_id', id)
            .order('expense_date', { ascending: false })
            .order('created_at', { ascending: false })
            .order('id')
            .range(f, t),
        ),
        fetchAllRows<HouseholdSettlement>((f, t) =>
          supabase
            .from('household_settlements')
            .select('*')
            .eq('household_id', id)
            .order('settled_on', { ascending: false })
            .order('created_at', { ascending: false })
            .order('id')
            .range(f, t),
        ),
        supabase.from('household_categories').select('*').eq('household_id', id).order('is_default', { ascending: false }).order('name'),
        supabase.from('household_payment_methods').select('*').eq('household_id', id).order('is_default', { ascending: false }).order('name'),
        supabase.from('household_payment_requests').select('*').eq('household_id', id).order('created_at', { ascending: false }),
        supabase.from('household_expense_edit_requests').select('*').eq('household_id', id).order('created_at', { ascending: false }),
        supabase.from('household_activity_log').select('*').eq('household_id', id).order('created_at', { ascending: false }).limit(150),
        supabase.from('household_recurring_bills').select('*').eq('household_id', id).order('created_at'),
      ])
      if (household.error) throw household.error
      if (members.error) throw members.error

      const hh = household.data as Household
      return {
        household: {
          ...hh,
          monthly_budget: hh.monthly_budget != null ? Number(hh.monthly_budget) : null,
        },
        members: (members.data ?? []).map((m) => ({
          ...(m as HouseholdMember),
          default_split_weight: Number((m as HouseholdMember).default_split_weight ?? 1),
        })),
        expenses: expenses.map((e) => ({
          ...e,
          amount: Number(e.amount),
          splits: (e.splits ?? []).map((s) => ({ member_id: s.member_id, share: Number(s.share) })),
        })),
        settlements: settlements.map((s) => ({ ...s, amount: Number(s.amount), extra_kept: Number(s.extra_kept ?? 0) })),
        categories: (categories.data ?? []) as HouseholdCategory[],
        paymentMethods: (paymentMethods.data ?? []) as HouseholdPaymentMethod[],
        paymentRequests: (paymentRequests.data ?? []).map((r) => ({
          ...(r as PaymentRequest),
          amount: Number(r.amount),
        })),
        editRequests: (editRequests.data ?? []) as ExpenseEditRequest[],
        activity: (activity.data ?? []) as HouseholdActivity[],
        recurringBills: ((recurringBills.data ?? []) as HouseholdRecurringBill[]).map((b) => ({
          ...b,
          amount: Number(b.amount),
          custom_splits: Array.isArray(b.custom_splits)
            ? (b.custom_splits as ExpenseSplit[]).map((s) => ({
                member_id: s.member_id,
                share: Number(s.share),
              }))
            : null,
        })),
      }
    },
  })
}

// The active member row that is the signed-in user, if any.
export function useMyMemberId(members: HouseholdMember[] | undefined): string | null {
  const userId = useAuthStore((s) => s.user?.id)
  const isDemo = useDemoStore((s) => s.isDemo)
  if (isDemo) {
    if (!members) return DEMO_MEMBER_ID
    return members.find((m) => m.user_id === 'demo' && m.status === 'active')?.id
      ?? members.find((m) => m.user_id === 'demo')?.id
      ?? DEMO_MEMBER_ID
  }
  return members?.find((m) => m.user_id === userId && m.status === 'active')?.id
    ?? members?.find((m) => m.user_id === userId)?.id
    ?? null
}

export function useMyMembership(members: HouseholdMember[] | undefined, household: Household | undefined) {
  const memberId = useMyMemberId(members)
  const member = members?.find((m) => m.id === memberId) ?? null
  const role: HouseholdRole = member?.role ?? 'member'
  const isOwner = role === 'owner'
  const isAdmin = isHouseholdAdminRole(role)
  const isDisabled = household?.status === 'disabled'
  return { member, memberId, role, isOwner, isAdmin, isDisabled }
}

// True when the tables don't exist yet — a self-hosted instance that hasn't
// run migration 012/024.
export function isHouseholdSchemaMissing(error: unknown): boolean {
  const msg = (error as { message?: string } | null)?.message ?? ''
  return /households|household_members|schema cache/i.test(msg) && /could not find|does not exist|schema cache/i.test(msg)
}

function refresh(qc: QueryClient) {
  qc.invalidateQueries({ queryKey: ['households'] })
  qc.invalidateQueries({ queryKey: ['household-hub-summaries'] })
  return qc.invalidateQueries({ queryKey: ['household'] })
}

function friendly(err: { message?: string; code?: string }): string {
  if (err.code === '23503') return 'That person appears in existing expenses or payments, so they can’t be removed.'
  return err.message ?? 'Something went wrong'
}

function useMutationBase<TVars, TResult = unknown>(
  fn: (vars: TVars, ctx: { userId: string | undefined }) => Promise<TResult>,
  success: string | null,
  demoFn?: (vars: TVars) => Promise<TResult> | TResult,
  // Stay pending until the page shows the result, so a form can't close onto a button that still looks unused
  { waitForRefresh = false } = {},
) {
  const qc = useQueryClient()
  const userId = useAuthStore((s) => s.user?.id)
  const addToast = useUIStore((s) => s.addToast)
  const guardDemo = useDemoGuard()

  return useMutation({
    mutationFn: async (vars: TVars) => {
      if (useDemoStore.getState().isDemo) {
        if (demoFn) return await demoFn(vars)
        guardDemo()
      }
      return fn(vars, { userId })
    },
    onSuccess: async () => {
      const refreshed = refresh(qc)
      if (waitForRefresh) await refreshed
      if (success) addToast({ type: 'success', message: success })
    },
    onError: (err: Error & { code?: string }) => {
      // The usual cause is something that changed elsewhere, so show what is true now
      if (waitForRefresh) refresh(qc)
      if (err instanceof DemoBlockedError) return
      addToast({ type: 'error', message: friendly(err) })
    },
  })
}

export function useCreateHousehold() {
  return useMutationBase(
    async (v: {
      name: string
      currency: string
      description?: string | null
      color_hex?: string
      invite_code?: string | null
    }) => {
      const { data, error } = await supabase.rpc('create_household', {
        p_name: v.name,
        p_currency: v.currency,
        p_description: v.description ?? null,
        p_color_hex: v.color_hex ?? '#4FA981',
        p_invite_code: v.invite_code ?? null,
      })
      if (error) throw error
      return data as string
    },
    'Household created',
    (v) => useDemoStore.getState().createHousehold(v),
  )
}

// Since migration 030 a wrong code comes back as { error } instead of an
// exception, because raising would undo the server's record of the attempt.
// join_household answered with a bare id before that.
function readInviteResult<T>(data: unknown, key: keyof T & string): T {
  if (typeof data === 'string') return { [key]: data } as T
  const result = data as (T & { error?: string }) | null
  if (!result || result.error) throw new Error(result?.error ?? 'That invite code is not valid')
  return result
}

export function useJoinHousehold() {
  return useMutationBase(
    async (v: { code: string; memberId?: string | null }) => {
      const { data, error } = await supabase.rpc('join_household', {
        p_invite_code: normalizeInviteCode(v.code),
        p_member_id: v.memberId ?? null,
      })
      if (error) throw error
      return readInviteResult<{ household_id: string }>(data, 'household_id').household_id
    },
    'Joined household',
  )
}

export interface InviteLookupResult {
  name: string
  color_hex?: string
  currency?: string
  /** Names nobody has claimed yet */
  members: Array<{ id: string; name: string; color_hex?: string }>
  /** Members who use their own account. Missing on databases without migration 038. */
  joined?: Array<{ name: string; color_hex?: string }>
  /** Set when the signed-in user is already a member */
  my_household_id?: string | null
}

export async function lookupInvite(code: string): Promise<InviteLookupResult> {
  const { data, error } = await supabase.rpc('household_claimables', {
    p_invite_code: normalizeInviteCode(code),
  })
  if (error) throw error
  return readInviteResult<InviteLookupResult>(data, 'name')
}

export interface HouseholdInviteDetails {
  invite_code: string
  invite_enabled: boolean
  members_can_invite: boolean
}

export async function getHouseholdInvite(householdId: string): Promise<HouseholdInviteDetails> {
  if (useDemoStore.getState().isDemo) {
    const h = useDemoStore.getState().households[householdId]?.household
    if (!h) throw new Error('Household not found')
    return {
      invite_code: h.invite_code,
      invite_enabled: h.invite_enabled,
      members_can_invite: h.members_can_invite,
    }
  }
  const { data, error } = await supabase.rpc('get_household_invite', {
    p_household_id: householdId,
  })
  if (error) throw error
  return data as HouseholdInviteDetails
}

export function useSetInviteCode() {
  return useMutationBase(
    async (v: { household_id: string; invite_code?: string | null }) => {
      const { data, error } = await supabase.rpc('set_household_invite_code', {
        p_household_id: v.household_id,
        p_invite_code: v.invite_code ? normalizeInviteCode(v.invite_code) : null,
      })
      if (error) throw error
      return data as string
    },
    'Invite code updated',
    (v) => useDemoStore.getState().setHouseholdInviteCode({ householdId: v.household_id, inviteCode: v.invite_code }),
  )
}

export function useRotateInviteCode() {
  return useMutationBase(
    async (v: { household_id: string }) => {
      const { data, error } = await supabase.rpc('set_household_invite_code', {
        p_household_id: v.household_id,
        p_invite_code: null,
      })
      if (error) throw error
      return data as string
    },
    'Invite code replaced. The old one no longer works.',
    (v) => useDemoStore.getState().rotateHouseholdInviteCode(v.household_id),
  )
}

export function useUpdateHouseholdSettings() {
  return useMutationBase(
    async (v: {
      household_id: string
      name?: string
      description?: string | null
      color_hex?: string
      monthly_budget?: number | null
      clear_monthly_budget?: boolean
      invite_enabled?: boolean
      members_can_invite?: boolean
      who_can_log_for_others?: WhoCanLogForOthers
    }) => {
      const { error } = await supabase.rpc('update_household_settings', {
        p_household_id: v.household_id,
        p_name: v.name ?? null,
        p_description: v.description === undefined ? null : (v.description ?? ''),
        p_color_hex: v.color_hex ?? null,
        p_monthly_budget: v.monthly_budget ?? null,
        p_clear_monthly_budget: v.clear_monthly_budget ?? false,
        p_invite_enabled: v.invite_enabled ?? null,
        p_members_can_invite: v.members_can_invite ?? null,
        p_who_can_log_for_others: v.who_can_log_for_others ?? null,
      })
      if (error) throw error
    },
    'Household settings saved',
    (v) => useDemoStore.getState().updateHouseholdSettings({
      householdId: v.household_id,
      name: v.name,
      description: v.description,
      color_hex: v.color_hex,
      monthly_budget: v.monthly_budget,
      clear_monthly_budget: v.clear_monthly_budget,
      invite_enabled: v.invite_enabled,
      members_can_invite: v.members_can_invite,
      who_can_log_for_others: v.who_can_log_for_others,
    }),
  )
}

export function useSetHouseholdStatus() {
  return useMutationBase(
    async (v: { household_id: string; status: HouseholdStatus }) => {
      const { error } = await supabase.rpc('set_household_status', {
        p_household_id: v.household_id,
        p_status: v.status,
      })
      if (error) throw error
    },
    null,
    (v) => useDemoStore.getState().setHouseholdStatus({ householdId: v.household_id, status: v.status }),
  )
}

export function useTransferOwnership() {
  return useMutationBase(
    async (v: { household_id: string; new_owner_member_id: string }) => {
      const { error } = await supabase.rpc('transfer_household_ownership', {
        p_household_id: v.household_id,
        p_new_owner_member_id: v.new_owner_member_id,
      })
      if (error) throw error
    },
    'Ownership transferred',
    (v) => useDemoStore.getState().transferHouseholdOwnership({
      householdId: v.household_id,
      newOwnerMemberId: v.new_owner_member_id,
    }),
  )
}

export function useSetMemberRole() {
  return useMutationBase(
    async (v: { household_id: string; member_id: string; role: 'admin' | 'member' }) => {
      const { error } = await supabase.rpc('set_member_role', {
        p_household_id: v.household_id,
        p_member_id: v.member_id,
        p_role: v.role,
      })
      if (error) throw error
    },
    'Member role updated',
    (v) => useDemoStore.getState().setHouseholdMemberRole({
      householdId: v.household_id,
      memberId: v.member_id,
      role: v.role,
    }),
  )
}

export function useUpdateMyMemberProfile() {
  return useMutationBase(
    async (v: { household_id: string; name?: string; color_hex?: string; payout_info?: string | null }) => {
      const { error } = await supabase.rpc('update_my_member_profile', {
        p_household_id: v.household_id,
        p_name: v.name ?? null,
        p_color_hex: v.color_hex ?? null,
        p_payout_info: v.payout_info === undefined ? null : (v.payout_info ?? ''),
      })
      if (error) throw error
    },
    'Profile updated',
    (v) => useDemoStore.getState().updateMyHouseholdProfile({
      householdId: v.household_id,
      name: v.name,
      color_hex: v.color_hex,
      payout_info: v.payout_info,
    }),
  )
}

export function useLeaveHousehold() {
  return useMutationBase(
    async (v: { household_id: string }) => {
      const { error } = await supabase.rpc('leave_household', { p_household_id: v.household_id })
      if (error) throw error
    },
    'Left household',
    (v) => useDemoStore.getState().leaveHousehold(v.household_id),
  )
}

export function useUnlinkPlaceholder() {
  return useMutationBase(
    async (v: { household_id: string; member_id: string }) => {
      const { error } = await supabase.rpc('unlink_placeholder_member', {
        p_household_id: v.household_id,
        p_member_id: v.member_id,
      })
      if (error) throw error
    },
    'Account unlinked from placeholder',
    (v) => useDemoStore.getState().unlinkPlaceholderMember({ householdId: v.household_id, memberId: v.member_id }),
  )
}

export function useAddHouseholdCategory() {
  return useMutationBase(
    async (v: { household_id: string; name: string }, { userId }) => {
      const { data, error } = await supabase
        .from('household_categories')
        .insert({ household_id: v.household_id, name: v.name.trim(), is_default: false, created_by: userId })
        .select('*')
        .single()
      if (error) throw error
      return data as HouseholdCategory
    },
    'Category added',
    (v) => useDemoStore.getState().addHouseholdCategory({ householdId: v.household_id, name: v.name }),
  )
}

export function useDeleteHouseholdCategory() {
  return useMutationBase(
    async (v: { household_id: string; id: string }) => {
      const { error } = await supabase.from('household_categories').delete().eq('id', v.id)
      if (error) throw error
    },
    'Category removed',
    (v) => useDemoStore.getState().deleteHouseholdCategory({ householdId: v.household_id, id: v.id }),
  )
}

export function useAddHouseholdPaymentMethod() {
  return useMutationBase(
    async (v: { household_id: string; name: string }, { userId }) => {
      const { data, error } = await supabase
        .from('household_payment_methods')
        .insert({ household_id: v.household_id, name: v.name.trim(), is_default: false, created_by: userId })
        .select('*')
        .single()
      if (error) throw error
      return data as HouseholdPaymentMethod
    },
    'Payment method added',
    (v) => useDemoStore.getState().addHouseholdPaymentMethod({ householdId: v.household_id, name: v.name }),
  )
}

export function useDeleteHouseholdPaymentMethod() {
  return useMutationBase(
    async (v: { household_id: string; id: string }) => {
      const { error } = await supabase.from('household_payment_methods').delete().eq('id', v.id)
      if (error) throw error
    },
    'Payment method removed',
    (v) => useDemoStore.getState().deleteHouseholdPaymentMethod({ householdId: v.household_id, id: v.id }),
  )
}

export function useSaveSharedExpense() {
  return useMutationBase(
    async (v: SharedExpenseInput) => {
      const { data, error } = await supabase.rpc('save_shared_expense', {
        p_expense_id: v.id ?? null,
        p_household_id: v.household_id,
        p_paid_by: v.paid_by,
        p_amount: v.amount,
        p_description: v.description,
        p_category: v.category,
        p_date: v.expense_date,
        p_notes: v.notes,
        p_splits: v.splits,
        p_payment_method: v.payment_method ?? null,
        p_receipt_path: v.receipt_path ?? null,
        p_clear_receipt: v.clear_receipt ?? false,
      })
      if (error) throw error
      return data as string
    },
    'Expense saved',
    (v) => useDemoStore.getState().saveSharedExpense(v),
  )
}

export function useDeleteSharedExpense() {
  return useMutationBase(
    async (v: { id: string; household_id: string }) => {
      const { error } = await supabase.rpc('delete_shared_expense', { p_expense_id: v.id })
      if (error) throw error
    },
    'Expense deleted',
    (v) => useDemoStore.getState().deleteSharedExpense({ id: v.id, householdId: v.household_id }),
  )
}

export function useRequestExpenseEdit() {
  return useMutationBase(
    async (v: { household_id: string; expense_id: string; reason: string }) => {
      const { data, error } = await supabase.rpc('request_expense_edit', {
        p_expense_id: v.expense_id,
        p_reason: v.reason,
      })
      if (error) throw error
      return data as string
    },
    'Edit request sent to admins',
    (v) => useDemoStore.getState().requestExpenseEdit({
      householdId: v.household_id,
      expenseId: v.expense_id,
      reason: v.reason,
    }),
  )
}

export function useRespondExpenseEditRequest() {
  return useMutationBase(
    async (v: {
      household_id: string
      request_id: string
      decision: Extract<EditRequestStatus, 'approved' | 'declined'>
      note?: string | null
    }) => {
      const { error } = await supabase.rpc('respond_expense_edit_request', {
        p_request_id: v.request_id,
        p_decision: v.decision,
        p_note: v.note ?? null,
      })
      if (error) throw error
    },
    'Edit request updated',
    (v) => useDemoStore.getState().respondExpenseEditRequest({
      householdId: v.household_id,
      requestId: v.request_id,
      decision: v.decision,
      note: v.note,
    }),
  )
}

export function useSubmitSettlement() {
  return useMutationBase(
    async (v: {
      household_id: string
      from_member: string
      to_member: string
      amount: number
      settled_on: string
      payment_method?: string | null
      reference_code?: string | null
      note?: string | null
      receipt_path?: string | null
      request_id?: string | null
      extra_kept?: number
    }) => {
      const { data, error } = await supabase.rpc('submit_settlement', {
        p_household_id: v.household_id,
        p_from_member: v.from_member,
        p_to_member: v.to_member,
        p_amount: v.amount,
        p_settled_on: v.settled_on,
        p_payment_method: v.payment_method ?? null,
        p_reference_code: v.reference_code ?? null,
        p_note: v.note ?? null,
        p_receipt_path: v.receipt_path ?? null,
        p_request_id: v.request_id ?? null,
        // Sent only when used, so normal payments work before migration 040
        ...(v.extra_kept ? { p_extra_kept: v.extra_kept } : {}),
      })
      if (error) throw error
      return data as string
    },
    'Payment submitted for verification',
    (v) => useDemoStore.getState().submitSettlement(v),
    { waitForRefresh: true },
  )
}

// Replaces a payment nobody has confirmed yet, in one step (042)
export function useChangeSettlement() {
  return useMutationBase(
    async (v: {
      id: string
      household_id: string
      to_member: string
      amount: number
      settled_on: string
      payment_method: string | null
      reference_code: string | null
      note: string | null
      receipt_path: string | null
      extra_kept: number
    }) => {
      const { data, error } = await supabase.rpc('change_settlement', {
        p_settlement_id: v.id,
        p_to_member: v.to_member,
        p_amount: v.amount,
        p_settled_on: v.settled_on,
        p_payment_method: v.payment_method,
        p_reference_code: v.reference_code,
        p_note: v.note,
        p_receipt_path: v.receipt_path,
        p_extra_kept: v.extra_kept,
      })
      if (error) throw error
      return data as string
    },
    'Payment changed',
    (v) => useDemoStore.getState().changeSettlement(v),
    { waitForRefresh: true },
  )
}

// Backwards-compatible wrapper used by SettleForm until Phase 2 rewrites it.
export function useAddSettlement() {
  return useMutationBase(
    async (v: {
      id?: string
      household_id: string
      from_member: string
      to_member: string
      amount: number
      settled_on: string
      note: string | null
      payment_method?: string | null
      reference_code?: string | null
      receipt_path?: string | null
      request_id?: string | null
    }) => {
      const { data, error } = await supabase.rpc('submit_settlement', {
        p_household_id: v.household_id,
        p_from_member: v.from_member,
        p_to_member: v.to_member,
        p_amount: v.amount,
        p_settled_on: v.settled_on,
        p_payment_method: v.payment_method ?? null,
        p_reference_code: v.reference_code ?? null,
        p_note: v.note ?? null,
        p_receipt_path: v.receipt_path ?? null,
        p_request_id: v.request_id ?? null,
      })
      if (error) throw error
      return data as string
    },
    'Payment submitted for verification',
    (v) => useDemoStore.getState().submitSettlement(v),
  )
}

export function useCancelSettlement() {
  return useMutationBase(
    async (v: { id: string; household_id: string }) => {
      const { error } = await supabase.rpc('cancel_settlement', { p_settlement_id: v.id })
      if (error) throw error
    },
    'Payment cancelled',
    (v) => useDemoStore.getState().cancelSettlement({ id: v.id, householdId: v.household_id }),
    { waitForRefresh: true },
  )
}

export function useDeleteSettlement() {
  return useCancelSettlement()
}

export function useVerifySettlement() {
  return useMutationBase(
    async (v: { id: string; household_id: string; keep_extra?: boolean }) => {
      const { error } = await supabase.rpc('verify_settlement', {
        p_settlement_id: v.id,
        ...(v.keep_extra === false ? { p_keep_extra: false } : {}),
      })
      if (error) throw error
    },
    'Payment verified',
    (v) => useDemoStore.getState().verifySettlement({ id: v.id, householdId: v.household_id, keepExtra: v.keep_extra }),
  )
}

// The payer lets the receiver keep an overpayment that was already verified
export function useKeepSettlementExtra() {
  return useMutationBase(
    async (v: { household_id: string; extras: UnkeptExtra[] }) => {
      for (const x of v.extras) {
        const { error } = await supabase.rpc('keep_settlement_extra', { p_settlement_id: x.settlementId, p_extra: x.amount })
        if (error) throw error
      }
    },
    'Extra settled',
    (v) => {
      for (const x of v.extras) {
        useDemoStore.getState().keepSettlementExtra({ id: x.settlementId, householdId: v.household_id, extra: x.amount })
      }
    },
  )
}

export function useRejectSettlement() {
  return useMutationBase(
    async (v: { id: string; household_id: string; reason: string }) => {
      const { error } = await supabase.rpc('reject_settlement', { p_settlement_id: v.id, p_reason: v.reason })
      if (error) throw error
    },
    'Payment rejected',
    (v) => useDemoStore.getState().rejectSettlement({ id: v.id, householdId: v.household_id, reason: v.reason }),
  )
}

export function useVoidSettlement() {
  return useMutationBase(
    async (v: { id: string; household_id: string; reason: string }) => {
      const { error } = await supabase.rpc('void_settlement', { p_settlement_id: v.id, p_reason: v.reason })
      if (error) throw error
    },
    'Payment voided',
    (v) => useDemoStore.getState().voidSettlement({ id: v.id, householdId: v.household_id, reason: v.reason }),
  )
}

export function useCreatePaymentRequest() {
  return useMutationBase(
    async (v: { household_id: string; from_member: string; amount: number; note?: string | null }) => {
      const { data, error } = await supabase.rpc('create_payment_request', {
        p_household_id: v.household_id,
        p_from_member: v.from_member,
        p_amount: v.amount,
        p_note: v.note ?? null,
      })
      if (error) throw error
      return data as string
    },
    'Payment request sent',
    (v) => useDemoStore.getState().createPaymentRequest({
      householdId: v.household_id,
      fromMember: v.from_member,
      amount: v.amount,
      note: v.note,
    }),
    { waitForRefresh: true },
  )
}

export function useCancelPaymentRequest() {
  return useMutationBase(
    async (v: { id: string; household_id: string }) => {
      const { error } = await supabase.rpc('cancel_payment_request', { p_request_id: v.id })
      if (error) throw error
    },
    'Payment request cancelled',
    (v) => useDemoStore.getState().cancelPaymentRequest({ id: v.id, householdId: v.household_id }),
    { waitForRefresh: true },
  )
}

// Asks again without a second request: the same notification comes back on top (042)
export function useRemindPaymentRequest() {
  return useMutationBase(
    async (v: { id: string; household_id: string }) => {
      const { error } = await supabase.rpc('remind_payment_request', { p_request_id: v.id })
      if (error) throw error
    },
    'Reminder sent',
    (v) => useDemoStore.getState().remindPaymentRequest({ id: v.id, householdId: v.household_id }),
    { waitForRefresh: true },
  )
}

export function useDeclinePaymentRequest() {
  return useMutationBase(
    async (v: { id: string; household_id: string; note?: string | null }) => {
      const { error } = await supabase.rpc('decline_payment_request', {
        p_request_id: v.id,
        p_note: v.note ?? null,
      })
      if (error) throw error
    },
    'Payment request declined',
    (v) => useDemoStore.getState().declinePaymentRequest({
      id: v.id,
      householdId: v.household_id,
      note: v.note,
    }),
  )
}

export function useAddMember() {
  return useMutationBase(
    async (v: { household_id: string; name: string }) => {
      const { error } = await supabase
        .from('household_members')
        .insert({ household_id: v.household_id, name: v.name.trim() })
      if (error) throw error
    },
    'Member added',
    (v) => useDemoStore.getState().addHouseholdMember({ householdId: v.household_id, name: v.name }),
  )
}

export function useRemoveMember() {
  return useMutationBase(
    async (v: { id: string; household_id: string }) => {
      const { error } = await supabase.rpc('remove_household_member', {
        p_household_id: v.household_id,
        p_member_id: v.id,
      })
      if (error) throw error
    },
    'Member removed',
    (v) => useDemoStore.getState().removeHouseholdMember({ id: v.id, householdId: v.household_id }),
  )
}

export function useDeleteHousehold() {
  return useMutationBase(
    async (v: { household_id: string }) => {
      const { error } = await supabase.from('households').delete().eq('id', v.household_id)
      if (error) throw error
    },
    'Household deleted',
    (v) => useDemoStore.getState().deleteHousehold(v.household_id),
  )
}

export function useSetMemberSplitWeight() {
  return useMutationBase(
    async (v: { household_id: string; member_id: string; weight: number }) => {
      const { error } = await supabase.rpc('set_member_split_weight', {
        p_household_id: v.household_id,
        p_member_id: v.member_id,
        p_weight: v.weight,
      })
      if (error) throw error
    },
    'Split weight updated',
    (v) => useDemoStore.getState().setHouseholdMemberWeight({
      householdId: v.household_id,
      memberId: v.member_id,
      weight: v.weight,
    }),
  )
}

export function useSaveHouseholdRecurringBill() {
  return useMutationBase(
    async (v: HouseholdRecurringBillInput) => {
      const { data, error } = await supabase.rpc('save_household_recurring_bill', {
        p_bill_id: v.id ?? null,
        p_household_id: v.household_id,
        p_paid_by: v.paid_by,
        p_amount: v.amount,
        p_description: v.description,
        p_category: v.category,
        p_payment_method: v.payment_method,
        p_notes: v.notes,
        p_cadence: v.cadence,
        p_start_date: v.start_date,
        p_end_date: v.end_date,
        p_split_mode: v.split_mode,
        p_custom_splits: v.split_mode === 'custom' ? v.custom_splits : null,
        p_is_active: v.is_active,
      })
      if (error) throw error
      return data as string
    },
    'Recurring bill saved',
    (v) => useDemoStore.getState().saveHouseholdRecurringBill(v),
  )
}

export function useDeleteHouseholdRecurringBill() {
  return useMutationBase(
    async (v: { id: string; household_id: string }) => {
      const { error } = await supabase.rpc('delete_household_recurring_bill', {
        p_bill_id: v.id,
      })
      if (error) throw error
    },
    'Recurring bill deleted',
    (v) => useDemoStore.getState().deleteHouseholdRecurringBill({
      id: v.id,
      householdId: v.household_id,
    }),
  )
}

export function useMaterializeHouseholdRecurringBills() {
  const qc = useQueryClient()
  const addToast = useUIStore((s) => s.addToast)
  const guardDemo = useDemoGuard()

  return useMutation({
    mutationFn: async (v: { household_id: string }) => {
      if (useDemoStore.getState().isDemo) {
        return useDemoStore.getState().materializeHouseholdRecurringBills({
          householdId: v.household_id,
        })
      }
      if (!useAuthStore.getState().user?.id) guardDemo()
      const { data, error } = await supabase.rpc('materialize_household_recurring_bills', {
        p_household_id: v.household_id,
      })
      if (error) throw error
      return Number(data ?? 0)
    },
    onSuccess: (count) => {
      refresh(qc)
      addToast({
        type: count > 0 ? 'success' : 'info',
        message: count > 0
          ? `Logged ${count} recurring bill${count === 1 ? '' : 's'}`
          : 'No recurring bills due',
      })
    },
    onError: (err: Error & { code?: string }) => {
      if (err instanceof DemoBlockedError) return
      addToast({ type: 'error', message: friendly(err) })
    },
  })
}
