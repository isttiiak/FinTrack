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

// What a payment takes off the debt. An extra the receiver keeps with the payer's consent settles nothing.
const settledCents = (s: { amount: number; extra_kept?: number | null }) => toCents(s.amount) - toCents(s.extra_kept ?? 0)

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
  settlements: Array<Pick<HouseholdSettlement, 'from_member' | 'to_member' | 'amount'> & Partial<Pick<HouseholdSettlement, 'status' | 'extra_kept'>>>,
): Map<string, number> {
  const cents = new Map<string, number>(memberIds.map((id) => [id, 0]))
  const add = (id: string, c: number) => cents.set(id, (cents.get(id) ?? 0) + c)

  for (const e of expenses) {
    add(e.paid_by, toCents(e.amount))
    for (const s of e.splits) add(s.member_id, -toCents(s.share))
  }
  for (const s of settlements) {
    if ((s.status ?? 'verified') !== 'verified') continue
    add(s.from_member, settledCents(s))
    add(s.to_member, -settledCents(s))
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

// Money paid above a debt that the receiver did not keep, so `from` (who got it) owes it back to `to` (who paid it).
export interface UnkeptExtra {
  settlementId: string
  from: string
  to: string
  amount: number
}

export interface SuggestedTransfer {
  from: string
  to: string
  amount: number
  // Set when this transfer returns an overpayment
  extras?: UnkeptExtra[]
}

// The most `from` can owe `to`: their whole debt, but no more than `to` is due.
// private.settlement_owed() in the database uses the same rule.
const capacityCents = (fromC: number, toC: number) => Math.min(Math.max(-fromC, 0), Math.max(toC, 0))

// Replays the household in the order things were recorded to find overpayments that are still open, so that settling
// up returns them to the person who overpaid instead of handing them to someone else. This only decides who pays
// whom: balances never depend on it.
export function findUnkeptExtras(
  expenses: Pick<SharedExpense, 'paid_by' | 'amount' | 'splits' | 'created_at'>[],
  settlements: Pick<HouseholdSettlement, 'id' | 'from_member' | 'to_member' | 'amount' | 'extra_kept' | 'status' | 'verified_at' | 'created_at'>[],
): UnkeptExtra[] {
  const cents = new Map<string, number>()
  const get = (id: string) => cents.get(id) ?? 0
  const add = (id: string, c: number) => cents.set(id, get(id) + c)
  let open: { settlementId: string; from: string; to: string; c: number }[] = []

  const events = [
    ...expenses.map((e) => ({
      at: Date.parse(e.created_at) || 0,
      run: () => {
        add(e.paid_by, toCents(e.amount))
        for (const s of e.splits) add(s.member_id, -toCents(s.share))
      },
    })),
    ...settlements.filter((s) => s.status === 'verified').map((s) => ({
      at: Date.parse(s.verified_at ?? s.created_at) || 0,
      run: () => {
        let left = settledCents(s)
        const move = (c: number) => { add(s.from_member, c); add(s.to_member, -c); left -= c }
        // Paying back an earlier extra comes first
        for (const x of open) {
          if (x.from !== s.from_member || x.to !== s.to_member) continue
          const back = Math.min(x.c, left)
          x.c -= back
          move(back)
        }
        const extra = left - capacityCents(get(s.from_member), get(s.to_member))
        move(left)
        if (extra > 0) open.push({ settlementId: s.id, from: s.to_member, to: s.from_member, c: extra })
      },
    })),
  ].sort((a, b) => a.at - b.at)

  for (const event of events) {
    event.run()
    // Later expenses use an extra up: it is gone once the payer has no credit and the receiver no debt
    for (const x of open) x.c = Math.min(x.c, Math.max(get(x.to), -get(x.from), 0))
    open = open.filter((x) => x.c > 0)
  }
  return open.map(({ c, ...x }) => ({ ...x, amount: fromCents(c) }))
}

// The fewest payments that clear everyone: repeatedly match the biggest
// debtor with the biggest creditor. Not always the mathematical minimum, but
// at household scale it is, and it's easy to explain. Open overpayments (see
// findUnkeptExtras) go back to the person who overpaid first.
export function suggestSettlements(balances: Map<string, number>, extras: UnkeptExtra[] = []): SuggestedTransfer[] {
  const left = new Map([...balances].map(([id, b]) => [id, toCents(b)]))
  const out: SuggestedTransfer[] = []
  const push = (from: string, to: string, c: number, extra?: UnkeptExtra) => {
    // Two people never pay each other: opposite transfers cancel out
    const opposite = out.find((t) => t.from === to && t.to === from)
    if (opposite) {
      const cancel = Math.min(toCents(opposite.amount), c)
      opposite.amount = fromCents(toCents(opposite.amount) - cancel)
      let room = toCents(opposite.amount)
      opposite.extras = opposite.extras?.flatMap((x) => {
        const keep = Math.min(toCents(x.amount), room)
        room -= keep
        return keep > 0 ? [{ ...x, amount: fromCents(keep) }] : []
      })
      if (opposite.amount === 0) out.splice(out.indexOf(opposite), 1)
      c -= cancel
      if (c === 0) return
    }
    let row = out.find((t) => t.from === from && t.to === to)
    if (!row) {
      row = { from, to, amount: 0 }
      out.push(row)
    }
    row.amount = fromCents(toCents(row.amount) + c)
    if (extra) row.extras = [...(row.extras ?? []), { ...extra, amount: fromCents(c) }]
  }

  for (const x of extras) {
    const fromC = left.get(x.from) ?? 0
    const toC = left.get(x.to) ?? 0
    const c = Math.min(toCents(x.amount), Math.max(toC, -fromC, 0))
    if (c <= 0) continue
    left.set(x.from, fromC + c)
    left.set(x.to, toC - c)
    push(x.from, x.to, c, x)
  }

  const debtors: { id: string; c: number }[] = []
  const creditors: { id: string; c: number }[] = []
  for (const [id, c] of left) {
    if (c < 0) debtors.push({ id, c: -c })
    else if (c > 0) creditors.push({ id, c })
  }
  const byBiggest = (a: { c: number }, b: { c: number }) => b.c - a.c
  debtors.sort(byBiggest)
  creditors.sort(byBiggest)

  let d = 0
  let c = 0
  while (d < debtors.length && c < creditors.length) {
    const pay = Math.min(debtors[d].c, creditors[c].c)
    push(debtors[d].id, creditors[c].id, pay)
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
  return fromCents(capacityCents(toCents(balances.get(fromId) ?? 0), toCents(balances.get(toId) ?? 0)))
}

/**
 * How much of a payment is above everything `fromId` could owe `toId`. This can be less than the amount above the
 * suggested transfer: someone who owes 50 in all and is told to pay 20 here and 30 there may pay 50 here, and
 * none of it is extra.
 */
export function computeExtra(
  amount: number,
  fromId: string,
  toId: string,
  balances: Map<string, number>,
  suggestions: SuggestedTransfer[],
): number {
  const suggested = toCents(suggestions.find((t) => t.from === fromId && t.to === toId)?.amount ?? 0)
  const capacity = capacityCents(toCents(balances.get(fromId) ?? 0), toCents(balances.get(toId) ?? 0))
  return fromCents(Math.max(toCents(amount) - Math.max(suggested, capacity), 0))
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
