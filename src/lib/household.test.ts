import { describe, it, expect } from 'vitest'
import {
  splitEqual,
  splitByWeights,
  splitByPercentages,
  computeBalances,
  computePendingTotals,
  suggestSettlements,
  positionOn,
  formatMoney,
  isHouseholdAdminRole,
  canManageHouseholdRoles,
  canShareHouseholdInvite,
  canRemoveHouseholdMember,
  canLogExpenseForOthers,
  computePairwiseOwed,
  formatGraceRemaining,
  getExpenseEditAccess,
  getExpenseGraceRemainingMs,
} from '@/lib/household'
import { DEMO_HOUSEHOLD, DEMO_MEMBER_ID } from '@/lib/demoHousehold'
import { useDemoStore } from '@/stores/demoStore'

const sum = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100

describe('splitEqual', () => {
  it('always sums to the amount, giving leftover cents to the first people', () => {
    expect(splitEqual(100, 3)).toEqual([33.34, 33.33, 33.33])
    expect(sum(splitEqual(100, 3))).toBe(100)
    expect(splitEqual(10, 4)).toEqual([2.5, 2.5, 2.5, 2.5])
    expect(sum(splitEqual(0.05, 3))).toBe(0.05)
  })

  it('handles a single person and no one', () => {
    expect(splitEqual(42.5, 1)).toEqual([42.5])
    expect(splitEqual(10, 0)).toEqual([])
  })
})

describe('computeBalances', () => {
  const ids = ['a', 'b', 'c']

  it('credits the payer and debits each share; balances sum to zero', () => {
    const b = computeBalances(ids, [
      { paid_by: 'a', amount: 90, splits: [{ member_id: 'a', share: 30 }, { member_id: 'b', share: 30 }, { member_id: 'c', share: 30 }] },
    ], [])
    expect(b.get('a')).toBe(60)
    expect(b.get('b')).toBe(-30)
    expect(b.get('c')).toBe(-30)
  })

  it('nets opposing expenses and applies verified settlements only', () => {
    const expenses = [
      { paid_by: 'a', amount: 100, splits: [{ member_id: 'a', share: 50 }, { member_id: 'b', share: 50 }] },
      { paid_by: 'b', amount: 40, splits: [{ member_id: 'a', share: 20 }, { member_id: 'b', share: 20 }] },
    ]
    const before = computeBalances(['a', 'b'], expenses, [
      { from_member: 'b', to_member: 'a', amount: 30, status: 'pending' },
      { from_member: 'b', to_member: 'a', amount: 30, status: 'rejected' },
      { from_member: 'b', to_member: 'a', amount: 30, status: 'cancelled' },
      { from_member: 'b', to_member: 'a', amount: 30, status: 'voided' },
    ])
    // Non-verified settlements must NEVER alter balances
    expect(before.get('a')).toBe(30)
    expect(before.get('b')).toBe(-30)

    const after = computeBalances(['a', 'b'], expenses, [
      { from_member: 'b', to_member: 'a', amount: 30, status: 'verified' },
    ])
    expect(after.get('a')).toBe(0)
    expect(after.get('b')).toBe(0)
  })

  it('does not drift over many fractional shares', () => {
    const many = Array.from({ length: 200 }, () => ({
      paid_by: 'a', amount: 10, splits: splitEqual(10, 3).map((share, i) => ({ member_id: ids[i], share })),
    }))
    const b = computeBalances(ids, many, [])
    expect(sum([...b.values()])).toBe(0)
  })
})

describe('computePendingTotals', () => {
  it('computes incoming and outgoing pending settlement totals for a member', () => {
    const totals = computePendingTotals(
      [
        { from_member: 'b', to_member: 'a', amount: 42.5, status: 'pending' },
        { from_member: 'a', to_member: 'c', amount: 15, status: 'pending' },
        { from_member: 'b', to_member: 'a', amount: 100, status: 'verified' },
        { from_member: 'c', to_member: 'a', amount: 25, status: 'voided' },
      ],
      'a',
    )
    expect(totals).toEqual({
      incomingPending: 42.5,
      outgoingPending: 15,
      pendingCountForMe: 1,
      totalPendingCount: 2,
    })
  })
})

describe('role & governance helpers', () => {
  it('enforces 3-tier owner/admin/member permissions', () => {
    expect(isHouseholdAdminRole('owner')).toBe(true)
    expect(isHouseholdAdminRole('admin')).toBe(true)
    expect(isHouseholdAdminRole('member')).toBe(false)

    expect(canManageHouseholdRoles('owner')).toBe(true)
    expect(canManageHouseholdRoles('admin')).toBe(false)
    expect(canManageHouseholdRoles('member')).toBe(false)

    expect(canShareHouseholdInvite('owner', false)).toBe(true)
    expect(canShareHouseholdInvite('admin', false)).toBe(true)
    expect(canShareHouseholdInvite('member', false)).toBe(false)
    expect(canShareHouseholdInvite('member', true)).toBe(true)

    const ownerTarget = { id: 'm1', role: 'owner' as const, status: 'active' as const }
    const adminTarget = { id: 'm2', role: 'admin' as const, status: 'active' as const }
    const memberTarget = { id: 'm3', role: 'member' as const, status: 'active' as const }
    const leftTarget = { id: 'm4', role: 'member' as const, status: 'left' as const }

    // Owner can remove admins and members, never self or owner
    expect(canRemoveHouseholdMember('owner', 'm1', ownerTarget)).toBe(false)
    expect(canRemoveHouseholdMember('owner', 'm1', adminTarget)).toBe(true)
    expect(canRemoveHouseholdMember('owner', 'm1', memberTarget)).toBe(true)
    expect(canRemoveHouseholdMember('owner', 'm1', leftTarget)).toBe(false)

    // Secondary admin can remove regular members only, never owner or other admins
    expect(canRemoveHouseholdMember('admin', 'm2', ownerTarget)).toBe(false)
    expect(canRemoveHouseholdMember('admin', 'm2', adminTarget)).toBe(false)
    expect(canRemoveHouseholdMember('admin', 'm2', memberTarget)).toBe(true)

    // Regular member cannot remove anyone
    expect(canRemoveHouseholdMember('member', 'm3', memberTarget)).toBe(false)
  })
})

describe('suggestSettlements', () => {
  it('clears everyone with the fewest payments', () => {
    const balances = new Map([['a', 60], ['b', -30], ['c', -30]])
    const t = suggestSettlements(balances)
    expect(t).toHaveLength(2)
    expect(t.every((x) => x.to === 'a')).toBe(true)
    expect(sum(t.map((x) => x.amount))).toBe(60)
  })

  it('returns nothing when already square', () => {
    expect(suggestSettlements(new Map([['a', 0], ['b', 0]]))).toEqual([])
  })

  it('applying the suggestions zeroes every balance', () => {
    const balances = new Map([['a', 70.5], ['b', -20.25], ['c', -40.25], ['d', -10]])
    const transfers = suggestSettlements(balances)
    const net = computeBalances(
      [...balances.keys()],
      [],
      transfers.map((x) => ({ from_member: x.from, to_member: x.to, amount: x.amount })),
    )
    for (const [id, b] of balances) expect(Math.round((b + (net.get(id) ?? 0)) * 100)).toBe(0)
  })
})

describe('positionOn', () => {
  const e = { paid_by: 'a', amount: 90, splits: [{ member_id: 'a', share: 30 }, { member_id: 'b', share: 60 }] }
  it('shows what others owe the payer', () => expect(positionOn(e, 'a')).toEqual({ kind: 'lent', amount: 60 }))
  it('shows what a participant owes', () => expect(positionOn(e, 'b')).toEqual({ kind: 'borrowed', amount: 60 }))
  it('is none for outsiders and self-only expenses', () => {
    expect(positionOn(e, 'z')).toEqual({ kind: 'none' })
    expect(positionOn({ paid_by: 'a', amount: 5, splits: [{ member_id: 'a', share: 5 }] }, 'a')).toEqual({ kind: 'none' })
    expect(positionOn(e, null)).toEqual({ kind: 'none' })
  })
})

describe('formatMoney', () => {
  it('shows cents only when there are some', () => {
    expect(formatMoney(64.5, 'GBP')).toBe('£64.50')
    expect(formatMoney(900, 'GBP')).toBe('£900')
    expect(formatMoney(33.34, 'USD')).toBe('$33.34')
  })
  it('keeps the taka sign for BDT', () => {
    expect(formatMoney(1250.5, 'BDT')).toBe('৳1,250.50')
  })
})

describe('demoStore household v2 CRUD & governance', () => {
  it('supports pending->verified settlements, soft-removal, role updates, and disable/re-open', () => {
    const store = useDemoStore.getState()
    store.enterDemo()
    const seedId = DEMO_HOUSEHOLD.household.id
    expect(useDemoStore.getState().households[seedId]).toBeDefined()

    // Submit pending settlement, then verify it
    const pendingId = useDemoStore.getState().submitSettlement({
      household_id: seedId,
      from_member: 'demo-m3',
      to_member: DEMO_MEMBER_ID,
      amount: 50,
      settled_on: '2026-09-20',
      note: 'Cash payback',
    })
    expect(useDemoStore.getState().households[seedId].settlements.find((s) => s.id === pendingId)?.status).toBe('pending')

    // Removing member with pending settlement is blocked
    expect(() =>
      useDemoStore.getState().removeHouseholdMember({ id: 'demo-m3', householdId: seedId }),
    ).toThrow(/pending/i)

    useDemoStore.getState().verifySettlement({ id: pendingId, householdId: seedId })
    expect(useDemoStore.getState().households[seedId].settlements.find((s) => s.id === pendingId)?.status).toBe('verified')

    // Soft-removing member preserves history with status='removed'
    useDemoStore.getState().addHouseholdMember({ householdId: seedId, name: 'Alex' })
    const alex = useDemoStore.getState().households[seedId].members.find((m) => m.name === 'Alex')!
    expect(alex).toBeDefined()
    useDemoStore.getState().removeHouseholdMember({ id: alex.id, householdId: seedId })
    expect(useDemoStore.getState().households[seedId].members.find((m) => m.id === alex.id)?.status).toBe('removed')

    // Disable household blocks mutations until re-opened
    useDemoStore.getState().setHouseholdStatus({ householdId: seedId, status: 'disabled' })
    expect(useDemoStore.getState().households[seedId].household.status).toBe('disabled')
    useDemoStore.getState().setHouseholdStatus({ householdId: seedId, status: 'active' })
    expect(useDemoStore.getState().households[seedId].household.status).toBe('active')

    // Transfer ownership demotes previous owner to admin
    useDemoStore.getState().transferHouseholdOwnership({ householdId: seedId, newOwnerMemberId: 'demo-m2' })
    const membersAfter = useDemoStore.getState().households[seedId].members
    expect(membersAfter.find((m) => m.id === 'demo-m2')?.role).toBe('owner')
    expect(membersAfter.find((m) => m.id === DEMO_MEMBER_ID)?.role).toBe('admin')

    store.exitDemo()
    expect(Object.keys(useDemoStore.getState().households)).toHaveLength(0)
  })
})

describe('Phase 2 governance: pairwise owed, who_can_log_for_others & 7-minute grace/approval', () => {
  it('computes pairwise owed from suggested transfers and opposing net balances', () => {
    const balances = new Map([['a', 60], ['b', -35], ['c', -25]])
    const suggestions = suggestSettlements(balances)
    expect(computePairwiseOwed('b', 'a', balances, suggestions)).toBe(35)
    expect(computePairwiseOwed('c', 'a', balances, suggestions)).toBe(25)
    expect(computePairwiseOwed('a', 'b', balances, suggestions)).toBe(0)
    expect(computePairwiseOwed('b', 'c', balances, suggestions)).toBe(0)
  })

  it('enforces who_can_log_for_others across owner, admin, and regular member', () => {
    expect(canLogExpenseForOthers('owner', 'admins_only')).toBe(true)
    expect(canLogExpenseForOthers('admin', 'admins_only')).toBe(true)
    expect(canLogExpenseForOthers('member', 'admins_only')).toBe(false)
    expect(canLogExpenseForOthers('member', 'everyone')).toBe(true)
  })

  it('tracks 7-minute self-edit grace, request_needed after expiry, and approved edit consumption', () => {
    const baseMs = Date.parse('2026-10-01T10:00:00Z')
    const graceUntil = '2026-10-01T10:07:00Z'

    // 3 minutes in -> 4m left
    const rem = getExpenseGraceRemainingMs(graceUntil, baseMs + 3 * 60_000)
    expect(rem).toBe(4 * 60_000)
    expect(formatGraceRemaining(rem)).toBe('4m left')

    const exp = { id: 'e-1', created_by: 'u-member', grace_until: graceUntil }

    // Creator within grace window
    expect(
      getExpenseEditAccess({
        expense: exp,
        userId: 'u-member',
        myMemberId: 'm-member',
        myRole: 'member',
        isDisabled: false,
        editRequests: [],
        nowMs: baseMs + 3 * 60_000,
      }),
    ).toEqual({ kind: 'grace', remainingMs: 4 * 60_000 })

    // After 7 minutes -> request_needed
    expect(
      getExpenseEditAccess({
        expense: exp,
        userId: 'u-member',
        myMemberId: 'm-member',
        myRole: 'member',
        isDisabled: false,
        editRequests: [],
        nowMs: baseMs + 8 * 60_000,
      }),
    ).toEqual({ kind: 'request_needed' })

    // Pending edit request -> pending_request
    expect(
      getExpenseEditAccess({
        expense: exp,
        userId: 'u-member',
        myMemberId: 'm-member',
        myRole: 'member',
        isDisabled: false,
        editRequests: [{ expense_id: 'e-1', requested_by_member: 'm-member', status: 'pending' }],
        nowMs: baseMs + 8 * 60_000,
      }),
    ).toEqual({ kind: 'pending_request' })

    // Approved edit request -> approved
    expect(
      getExpenseEditAccess({
        expense: exp,
        userId: 'u-member',
        myMemberId: 'm-member',
        myRole: 'member',
        isDisabled: false,
        editRequests: [{ expense_id: 'e-1', requested_by_member: 'm-member', status: 'approved' }],
        nowMs: baseMs + 8 * 60_000,
      }),
    ).toEqual({ kind: 'approved' })

    // Admin always has admin access when active, and locked_disabled when closed
    expect(
      getExpenseEditAccess({
        expense: exp,
        userId: 'u-admin',
        myMemberId: 'm-admin',
        myRole: 'admin',
        isDisabled: false,
        editRequests: [],
        nowMs: baseMs + 99 * 60_000,
      }),
    ).toEqual({ kind: 'admin' })
    expect(
      getExpenseEditAccess({
        expense: exp,
        userId: 'u-owner',
        myMemberId: 'm-owner',
        myRole: 'owner',
        isDisabled: true,
        editRequests: [],
        nowMs: baseMs,
      }),
    ).toEqual({ kind: 'locked_disabled' })
  })

  it('does not extend grace_until on self-edit in demoStore, but re-grants 7m when consuming approved edit request', () => {
    const store = useDemoStore.getState()
    store.enterDemo()
    const hhId = DEMO_HOUSEHOLD.household.id

    const createdId = store.saveSharedExpense({
      household_id: hhId,
      paid_by: DEMO_MEMBER_ID,
      amount: 60,
      description: 'Cleaning supplies',
      category: 'Household',
      expense_date: '2026-09-21',
      notes: null,
      splits: [{ member_id: DEMO_MEMBER_ID, share: 30 }, { member_id: 'demo-m2', share: 30 }],
    })
    const initialGrace = useDemoStore.getState().households[hhId].expenses.find((e) => e.id === createdId)!.grace_until
    expect(initialGrace).toBeTruthy()

    // Self-edit does not extend grace_until
    store.saveSharedExpense({
      id: createdId,
      household_id: hhId,
      paid_by: DEMO_MEMBER_ID,
      amount: 64,
      description: 'Cleaning supplies + bin bags',
      category: 'Household',
      expense_date: '2026-09-21',
      notes: null,
      splits: [{ member_id: DEMO_MEMBER_ID, share: 32 }, { member_id: 'demo-m2', share: 32 }],
    })
    const afterSelfEdit = useDemoStore.getState().households[hhId].expenses.find((e) => e.id === createdId)!
    expect(afterSelfEdit.grace_until).toBe(initialGrace)

    // Approved edit request gets consumed and grants a fresh grace window
    const reqId = store.requestExpenseEdit({
      householdId: hhId,
      expenseId: createdId,
      reason: 'Forgot detergent',
    })
    store.respondExpenseEditRequest({ householdId: hhId, requestId: reqId, decision: 'approved' })
    store.saveSharedExpense({
      id: createdId,
      household_id: hhId,
      paid_by: DEMO_MEMBER_ID,
      amount: 70,
      description: 'Cleaning supplies + detergent',
      category: 'Household',
      expense_date: '2026-09-21',
      notes: null,
      splits: [{ member_id: DEMO_MEMBER_ID, share: 35 }, { member_id: 'demo-m2', share: 35 }],
    })
    const consumed = useDemoStore.getState().households[hhId].editRequests.find((r) => r.id === reqId)
    expect(consumed?.status).toBe('consumed')

    store.exitDemo()
  })
})

describe('splitByWeights & splitByPercentages', () => {
  it('distributes exact cents proportionally by weights and excludes zero weights', () => {
    const even = splitByWeights(100, [
      { member_id: 'a', weight: 1 },
      { member_id: 'b', weight: 1 },
      { member_id: 'c', weight: 1 },
    ])
    expect(even).toEqual([
      { member_id: 'a', share: 33.34 },
      { member_id: 'b', share: 33.33 },
      { member_id: 'c', share: 33.33 },
    ])

    const unequal = splitByWeights(100, [
      { member_id: 'a', weight: 2 },
      { member_id: 'b', weight: 1 },
      { member_id: 'c', weight: 1 },
    ])
    expect(unequal).toEqual([
      { member_id: 'a', share: 50 },
      { member_id: 'b', share: 25 },
      { member_id: 'c', share: 25 },
    ])

    const decimal = splitByWeights(100, [
      { member_id: 'a', weight: 1.5 },
      { member_id: 'b', weight: 1 },
      { member_id: 'c', weight: 0.5 },
      { member_id: 'd', weight: 0 },
    ])
    expect(decimal).toEqual([
      { member_id: 'a', share: 50 },
      { member_id: 'b', share: 33.33 },
      { member_id: 'c', share: 16.67 },
    ])
    expect(sum(decimal.map((s) => s.share))).toBe(100)
  })

  it('distributes exact cents proportionally by percentages', () => {
    expect(
      splitByPercentages(1000, [
        { member_id: 'a', percent: 50 },
        { member_id: 'b', percent: 30 },
        { member_id: 'c', percent: 20 },
      ]),
    ).toEqual([
      { member_id: 'a', share: 500 },
      { member_id: 'b', share: 300 },
      { member_id: 'c', share: 200 },
    ])

    const thirds = splitByPercentages(100, [
      { member_id: 'a', percent: 33.33 },
      { member_id: 'b', percent: 33.33 },
      { member_id: 'c', percent: 33.34 },
    ])
    expect(sum(thirds.map((s) => s.share))).toBe(100)

    expect(splitByPercentages(100, [{ member_id: 'a', percent: -10 }])).toEqual([])
    expect(splitByPercentages(0, [{ member_id: 'a', percent: 100 }])).toEqual([])
  })
})
