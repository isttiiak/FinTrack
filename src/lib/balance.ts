import { isCurrencyCompatible } from '@/lib/householdBridge'
import { round2 } from '@/lib/utils'
import type { BalanceEntry, BalanceSettings, HouseholdCash } from '@/types/balance.types'
import type { Transaction } from '@/types/expense.types'
import type { Investment } from '@/types/investment.types'
import type { PersonWithLedgers } from '@/types/ledger.types'

// The total balance is never stored. The user says what they have ('set'), and
// it is worked out from every entry after that, so edits, deletes and undo
// always correct it. The rule: the balance moves when real money enters or
// leaves the user's pocket.

export type MovementSource = 'expense' | 'income' | 'household' | 'ledger' | 'investment'

export interface Movement {
  key: string
  date: string        // YYYY-MM-DD
  createdAt: string
  amount: number      // signed: negative = money out
  source: MovementSource
  label: string
}

export interface BalanceRow {
  key: string
  date: string
  kind: 'start' | 'set' | 'add' | MovementSource
  label: string
  change: number      // for 'set', the difference it corrected
  after: number
  entry?: BalanceEntry
}

export interface BalanceSummary {
  balance: number
  startedOn: string
  setOn: string       // when the user last said what they have
  moneyIn: number     // since then
  moneyOut: number
  history: BalanceRow[] // newest first
}

export interface MovementSources {
  transactions?: Transaction[]
  persons?: PersonWithLedgers[]
  investments?: Investment[]
  household?: HouseholdCash[]
  currency: string
}

export function buildMovements(sources: MovementSources, settings: BalanceSettings): Movement[] {
  const { transactions = [], persons = [], investments = [], household = [], currency } = sources
  const out: Movement[] = []

  for (const t of transactions) {
    // Copies of household entries hold the user's share, not what they paid.
    // The real payment comes from `household` below.
    if (t.shared_expense_id || t.settlement_id) continue
    const income = t.type === 'Income'
    out.push({
      key: `txn-${t.id}`,
      date: t.txn_date,
      createdAt: t.created_at,
      amount: income ? t.amount : -t.amount,
      source: income ? 'income' : 'expense',
      label: t.description || t.category?.name || t.event?.name || (income ? 'Income' : 'Expense'),
    })
  }

  for (const h of household) {
    if (!isCurrencyCompatible(h.currency, currency)) continue
    const what = h.kind === 'settlement'
      ? (h.amount < 0 ? 'Settlement paid' : 'Settlement received')
      : h.label || 'Shared expense'
    out.push({
      key: `hh-${h.kind}-${h.id}-${h.amount < 0 ? 'out' : 'in'}`,
      date: h.moved_on,
      createdAt: h.created_at,
      amount: h.amount,
      source: 'household',
      label: `${what} (${h.household_name})`,
    })
  }

  if (settings.includeLedger) {
    for (const p of persons) {
      for (const l of p.ledgers) {
        const lent = l.ledger_type === 'Lent'
        out.push({
          key: `led-${l.id}`,
          date: l.start_date,
          createdAt: l.created_at,
          amount: lent ? -l.total_amount : l.total_amount,
          source: 'ledger',
          label: lent ? `Lent to ${p.name}` : `Borrowed from ${p.name}`,
        })
      }
      for (const pay of p.payments) {
        const lent = pay.ledger_type === 'Lent'
        out.push({
          key: `pay-${pay.id}`,
          date: pay.payment_date,
          createdAt: pay.created_at,
          amount: lent ? pay.amount : -pay.amount,
          source: 'ledger',
          label: lent ? `${p.name} paid you back` : `Paid back ${p.name}`,
        })
      }
    }
  }

  if (settings.includeInvestments) {
    for (const inv of investments) {
      const payments = inv.payments ?? []
      for (const pay of payments) {
        out.push({
          key: `inp-${pay.id}`,
          date: pay.payment_date,
          createdAt: pay.created_at,
          amount: -pay.amount,
          source: 'investment',
          label: `Invested in ${inv.name}`,
        })
      }
      // Same stand-in as investmentCashflows(): with no installments logged,
      // the committed amount was paid on the start date
      if (payments.length === 0 && inv.committed_amount && inv.start_date) {
        out.push({
          key: `inv-${inv.id}`,
          date: inv.start_date,
          createdAt: inv.created_at,
          amount: -inv.committed_amount,
          source: 'investment',
          label: `Invested in ${inv.name}`,
        })
      }
      for (const r of inv.returns ?? []) {
        out.push({
          key: `inr-${r.id}`,
          date: r.return_date,
          createdAt: r.created_at,
          amount: r.amount,
          source: 'investment',
          label: `${r.return_type ?? 'Return'} from ${inv.name}`,
        })
      }
    }
  }

  return out
}

type TimelineItem =
  | { date: string; at: number; entry: BalanceEntry }
  | { date: string; at: number; movement: Movement }

const timeOf = (iso: string) => {
  const ms = Date.parse(iso)
  return Number.isNaN(ms) ? 0 : ms
}

/**
 * Replays the user's entries and movements in order. Each 'set' overrides
 * whatever came before it, so an older entry that is added, edited or deleted
 * later can't change a balance the user has already checked.
 *
 * Several things can share a date with a 'set'. There, only what was entered
 * after it counts: the user had already seen the rest go.
 *
 * Returns null until the user has set a balance.
 */
export function computeBalance(entries: BalanceEntry[], movements: Movement[], today: string): BalanceSummary | null {
  const timeline = ([
    ...entries.map((entry) => ({ date: entry.entry_date, at: timeOf(entry.created_at), entry })),
    ...movements
      .filter((m) => m.date <= today)
      .map((movement) => ({ date: movement.date, at: timeOf(movement.createdAt), movement })),
  ] as TimelineItem[])
    .sort((a, b) => a.date.localeCompare(b.date) || a.at - b.at)

  let balance = 0
  let startedOn: string | null = null
  let setOn = ''
  let moneyIn = 0
  let moneyOut = 0
  const history: BalanceRow[] = []

  for (const item of timeline) {
    const entry = 'entry' in item ? item.entry : null
    if (entry?.kind === 'set') {
      const first = startedOn === null
      const change = first ? entry.amount : round2(entry.amount - balance)
      balance = entry.amount
      startedOn ??= entry.entry_date
      setOn = entry.entry_date
      moneyIn = 0
      moneyOut = 0
      history.push({
        key: `set-${entry.id}`, date: item.date, kind: first ? 'start' : 'set', change, after: balance, entry,
        label: entry.note || (first ? 'Starting balance' : 'Balance updated'),
      })
      continue
    }
    if (startedOn === null) continue

    const change = entry ? entry.amount : (item as { movement: Movement }).movement.amount
    balance = round2(balance + change)
    if (change >= 0) moneyIn = round2(moneyIn + change)
    else moneyOut = round2(moneyOut - change)

    if (entry) {
      history.push({
        key: `add-${entry.id}`, date: item.date, kind: 'add', label: entry.note || 'Money added', change, after: balance, entry,
      })
    } else {
      const { key, source, label } = (item as { movement: Movement }).movement
      history.push({ key, date: item.date, kind: source, label, change, after: balance })
    }
  }

  if (startedOn === null) return null
  return { balance, startedOn, setOn, moneyIn, moneyOut, history: history.reverse() }
}

/** The first date that can matter, so older household entries needn't be fetched. */
export function balanceStart(entries: BalanceEntry[]): string | null {
  const sets = entries.filter((e) => e.kind === 'set').map((e) => e.entry_date)
  return sets.length > 0 ? sets.sort()[0] : null
}
