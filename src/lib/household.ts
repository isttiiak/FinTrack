import type {
  ExpenseEditRequest,
  ExpenseSplit,
  HouseholdMember,
  HouseholdRole,
  HouseholdSettlement,
  SharedExpense,
  WhoCanLogForOthers,
} from '@/types/household.types'

// Like formatCurrency, but shows two decimals whenever the amount has cents —
// splits routinely produce values like 64.5 or 33.34, and "£64.5" reads wrong.
export function formatMoney(amount: number, currency: string): string {
  const digits = Number.isInteger(amount) ? 0 : 2
  if (currency === 'BDT') {
    return `৳${amount.toLocaleString('en-BD', { minimumFractionDigits: digits, maximumFractionDigits: 2 })}`
  }
  return new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: 2 }).format(amount)
}

// All arithmetic is done in integer cents so shares always add up exactly and
// balances across many expenses never drift by a fraction.
const toCents = (n: number) => Math.round(n * 100)
const fromCents = (c: number) => c / 100

// Splits `amount` equally across `count` people. Any leftover cents go to the
// first people (one each), so the shares always sum to exactly `amount` —
// 100 across 3 is 33.34 / 33.33 / 33.33, not three 33.33s that lose a cent.
export function splitEqual(amount: number, count: number): number[] {
  if (count <= 0) return []
  const total = toCents(amount)
  const base = Math.floor(total / count)
  const extra = total - base * count
  return Array.from({ length: count }, (_, i) => fromCents(base + (i < extra ? 1 : 0)))
}

// Distributes integer cents proportionally using the Largest Remainder Method
// (tie-break by input order), guaranteeing shares sum to exactly `amount`.
function distributeProportional(
  amount: number,
  entries: Array<{ member_id: string; value: number }>,
): ExpenseSplit[] {
  const positive = entries.filter((e) => Number.isFinite(e.value) && e.value > 0)
  if (positive.length === 0 || !Number.isFinite(amount) || amount <= 0) return []

  const totalCents = toCents(amount)
  const totalValue = positive.reduce((sum, e) => sum + e.value, 0)
  if (totalValue <= 0) return []

  const raw = positive.map((e, idx) => {
    const exact = (totalCents * e.value) / totalValue
    const base = Math.floor(exact)
    return {
      member_id: e.member_id,
      idx,
      cents: base,
      frac: exact - base,
    }
  })

  const assigned = raw.reduce((sum, r) => sum + r.cents, 0)
  const leftover = totalCents - assigned

  const byRemainder = [...raw].sort((a, b) => {
    if (Math.abs(b.frac - a.frac) > 1e-12) return b.frac - a.frac
    return a.idx - b.idx
  })
  for (let i = 0; i < leftover; i++) {
    byRemainder[i % byRemainder.length].cents += 1
  }

  return raw
    .filter((r) => r.cents > 0)
    .map((r) => ({ member_id: r.member_id, share: fromCents(r.cents) }))
}

export function splitByWeights(
  amount: number,
  weights: Array<{ member_id: string; weight: number }>,
): ExpenseSplit[] {
  return distributeProportional(
    amount,
    weights.map((w) => ({ member_id: w.member_id, value: w.weight })),
  )
}

export function splitByPercentages(
  amount: number,
  percentages: Array<{ member_id: string; percent: number }>,
): ExpenseSplit[] {
  return distributeProportional(
    amount,
    percentages.map((p) => ({ member_id: p.member_id, value: p.percent })),
  )
}

// Net position per member id. Positive = the group owes them; negative = they
// owe the group. Everyone's balances sum to zero.
// Security invariant: ONLY verified settlements affect balances; pending,
// rejected, cancelled, and voided rows are excluded.
export function computeBalances(
  memberIds: string[],
  expenses: Pick<SharedExpense, 'paid_by' | 'amount' | 'splits'>[],
  settlements: Array<Pick<HouseholdSettlement, 'from_member' | 'to_member' | 'amount'> & Partial<Pick<HouseholdSettlement, 'status'>>>,
): Map<string, number> {
  const cents = new Map<string, number>(memberIds.map((id) => [id, 0]))
  const add = (id: string, c: number) => cents.set(id, (cents.get(id) ?? 0) + c)

  for (const e of expenses) {
    add(e.paid_by, toCents(e.amount))
    for (const s of e.splits) add(s.member_id, -toCents(s.share))
  }
  for (const s of settlements) {
    if ((s.status ?? 'verified') !== 'verified') continue
    add(s.from_member, toCents(s.amount))
    add(s.to_member, -toCents(s.amount))
  }
  return new Map([...cents].map(([id, c]) => [id, fromCents(c)]))
}

export interface PendingSettlementTotals {
  incomingPending: number
  outgoingPending: number
  pendingCountForMe: number
  totalPendingCount: number
}

export function computePendingTotals(
  settlements: Pick<HouseholdSettlement, 'from_member' | 'to_member' | 'amount' | 'status'>[],
  meId: string | null,
): PendingSettlementTotals {
  let incomingCents = 0
  let outgoingCents = 0
  let pendingCountForMe = 0
  let totalPendingCount = 0

  for (const s of settlements) {
    if (s.status !== 'pending') continue
    totalPendingCount++
    if (!meId) continue
    if (s.to_member === meId) {
      incomingCents += toCents(s.amount)
      pendingCountForMe++
    } else if (s.from_member === meId) {
      outgoingCents += toCents(s.amount)
    }
  }

  return {
    incomingPending: fromCents(incomingCents),
    outgoingPending: fromCents(outgoingCents),
    pendingCountForMe,
    totalPendingCount,
  }
}

export interface SuggestedTransfer {
  from: string
  to: string
  amount: number
}

// The fewest payments that clear everyone: repeatedly match the biggest
// debtor with the biggest creditor. Not always the mathematical minimum, but
// at household scale it is, and it's easy to explain.
export function suggestSettlements(balances: Map<string, number>): SuggestedTransfer[] {
  const debtors: { id: string; c: number }[] = []
  const creditors: { id: string; c: number }[] = []
  for (const [id, b] of balances) {
    const c = toCents(b)
    if (c < 0) debtors.push({ id, c: -c })
    else if (c > 0) creditors.push({ id, c })
  }
  const byBiggest = (a: { c: number }, b: { c: number }) => b.c - a.c
  debtors.sort(byBiggest)
  creditors.sort(byBiggest)

  const out: SuggestedTransfer[] = []
  let d = 0
  let c = 0
  while (d < debtors.length && c < creditors.length) {
    const pay = Math.min(debtors[d].c, creditors[c].c)
    out.push({ from: debtors[d].id, to: creditors[c].id, amount: fromCents(pay) })
    debtors[d].c -= pay
    creditors[c].c -= pay
    if (debtors[d].c === 0) d++
    if (creditors[c].c === 0) c++
  }
  return out
}

export type MyPosition =
  | { kind: 'lent'; amount: number }      // I paid; others owe me this much
  | { kind: 'borrowed'; amount: number }  // someone else paid; I owe this much
  | { kind: 'none' }                      // I'm not involved / paid only for myself

// What one expense means for me, in one line: the whole point of the list view
// is that nobody has to read a full split table to know where they stand.
export function positionOn(
  expense: Pick<SharedExpense, 'paid_by' | 'amount' | 'splits'>,
  meId: string | null,
): MyPosition {
  if (!meId) return { kind: 'none' }
  const myShare = toCents(expense.splits.find((s) => s.member_id === meId)?.share ?? 0)
  if (expense.paid_by === meId) {
    const others = toCents(expense.amount) - myShare
    return others > 0 ? { kind: 'lent', amount: fromCents(others) } : { kind: 'none' }
  }
  return myShare > 0 ? { kind: 'borrowed', amount: fromCents(myShare) } : { kind: 'none' }
}

// ── Role & Governance Helpers ─────────────────────────────────

export function isHouseholdAdminRole(role: HouseholdRole | null | undefined): boolean {
  return role === 'owner' || role === 'admin'
}

export function canManageHouseholdRoles(actorRole: HouseholdRole | null | undefined): boolean {
  return actorRole === 'owner'
}

export function canShareHouseholdInvite(
  actorRole: HouseholdRole | null | undefined,
  membersCanInvite: boolean,
): boolean {
  return isHouseholdAdminRole(actorRole) || membersCanInvite
}

export function canRemoveHouseholdMember(
  actorRole: HouseholdRole | null | undefined,
  actorMemberId: string | null,
  target: Pick<HouseholdMember, 'id' | 'role' | 'status'>,
): boolean {
  if (target.status !== 'active') return false
  if (!actorMemberId || target.id === actorMemberId) return false
  if (target.role === 'owner') return false
  if (actorRole === 'owner') return true
  if (actorRole === 'admin') return target.role === 'member'
  return false
}

export function canLogExpenseForOthers(
  actorRole: HouseholdRole | null | undefined,
  whoCanLog: WhoCanLogForOthers,
): boolean {
  return isHouseholdAdminRole(actorRole) || whoCanLog === 'everyone'
}

/**
 * Exact amount `fromId` owes `toId` based on suggested minimal transfers,
 * falling back to pairwise debtor/creditor capacity when both stand on opposite
 * sides of zero in a multi-person household.
 */
export function computePairwiseOwed(
  fromId: string,
  toId: string,
  balances: Map<string, number>,
  suggestions: SuggestedTransfer[],
): number {
  if (!fromId || !toId || fromId === toId) return 0
  const direct = suggestions.find((t) => t.from === fromId && t.to === toId)
  if (direct) return direct.amount
  const fromC = toCents(balances.get(fromId) ?? 0)
  const toC = toCents(balances.get(toId) ?? 0)
  if (fromC < 0 && toC > 0) {
    return fromCents(Math.min(-fromC, toC))
  }
  return 0
}

// ── 7-Minute Grace & Edit-Request Governance ──────────────────

export function getExpenseGraceRemainingMs(
  graceUntil: string | null | undefined,
  nowMs: number = Date.now(),
): number {
  if (!graceUntil) return 0
  const parsed = Date.parse(graceUntil)
  if (Number.isNaN(parsed)) return 0
  return Math.max(0, parsed - nowMs)
}

export function formatGraceRemaining(remainingMs: number): string {
  if (remainingMs <= 0) return '0m left'
  const mins = Math.ceil(remainingMs / 60000)
  return `${mins}m left`
}

export type ExpenseEditAccess =
  | { kind: 'locked_disabled' }
  | { kind: 'admin' }
  | { kind: 'grace'; remainingMs: number }
  | { kind: 'approved' }
  | { kind: 'pending_request' }
  | { kind: 'request_needed' }

export function getExpenseEditAccess(params: {
  expense: Pick<SharedExpense, 'id' | 'created_by' | 'grace_until'>
  userId: string | null | undefined
  myMemberId: string | null
  myRole: HouseholdRole | null | undefined
  isDisabled: boolean
  editRequests: Pick<ExpenseEditRequest, 'expense_id' | 'requested_by_member' | 'status'>[]
  nowMs?: number
}): ExpenseEditAccess {
  if (params.isDisabled) return { kind: 'locked_disabled' }
  if (isHouseholdAdminRole(params.myRole)) return { kind: 'admin' }

  const now = params.nowMs ?? Date.now()
  if (params.userId && params.expense.created_by === params.userId) {
    const rem = getExpenseGraceRemainingMs(params.expense.grace_until, now)
    if (rem > 0) return { kind: 'grace', remainingMs: rem }
  }

  if (params.myMemberId) {
    const myReqs = params.editRequests.filter(
      (r) => r.expense_id === params.expense.id && r.requested_by_member === params.myMemberId,
    )
    if (myReqs.some((r) => r.status === 'approved')) return { kind: 'approved' }
    if (myReqs.some((r) => r.status === 'pending')) return { kind: 'pending_request' }
  }

  return { kind: 'request_needed' }
}
