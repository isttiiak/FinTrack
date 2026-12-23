import { getDueOccurrences } from '@/lib/recurring'
import { splitByWeights, splitEqual } from '@/lib/household'
import { round2 } from '@/lib/utils'
import type {
  ExpenseSplit,
  HouseholdMember,
  HouseholdRecurringBill,
} from '@/types/household.types'

export interface DueHouseholdBillItem {
  bill: HouseholdRecurringBill
  dueDates: string[]
}

export interface DueHouseholdBillsSummary {
  totalDueCount: number
  items: DueHouseholdBillItem[]
}

export function getDueHouseholdBills(
  bills: HouseholdRecurringBill[],
  activeMemberIds: Set<string>,
  today: Date = new Date(),
): DueHouseholdBillsSummary {
  const items: DueHouseholdBillItem[] = []
  let totalDueCount = 0

  for (const bill of bills) {
    if (!bill.is_active) continue
    if (!activeMemberIds.has(bill.paid_by)) continue
    const dueDates = getDueOccurrences(bill, today)
    if (dueDates.length > 0) {
      items.push({ bill, dueDates })
      totalDueCount += dueDates.length
    }
  }

  return { totalDueCount, items }
}

export function computeRecurringBillSplits(
  bill: Pick<HouseholdRecurringBill, 'amount' | 'split_mode' | 'custom_splits'>,
  activeMembers: HouseholdMember[],
): ExpenseSplit[] {
  if (activeMembers.length === 0) return []

  if (bill.split_mode === 'custom' && bill.custom_splits && bill.custom_splits.length > 0) {
    const clean = bill.custom_splits
      .map((s) => ({ member_id: s.member_id, share: round2(Number(s.share) || 0) }))
      .filter((s) => s.share > 0)
    const sum = round2(clean.reduce((acc, s) => acc + s.share, 0))
    if (sum === round2(bill.amount)) {
      return clean
    }
  }

  if (bill.split_mode === 'weights') {
    const weighted = splitByWeights(
      bill.amount,
      activeMembers.map((m) => ({
        member_id: m.id,
        weight: Number(m.default_split_weight ?? 1),
      })),
    )
    if (weighted.length > 0) return weighted
  }

  const shares = splitEqual(bill.amount, activeMembers.length)
  return activeMembers
    .map((m, i) => ({ member_id: m.id, share: shares[i] }))
    .filter((s) => s.share > 0)
}
