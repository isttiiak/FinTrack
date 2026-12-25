import { isCurrencyCompatible } from '@/lib/householdBridge'
import { sourceKey, toPaymentOption } from '@/lib/paymentSource'
import type { PaymentOption } from '@/lib/paymentSource'
import { WALLET_PREFIX } from '@/lib/region'
import { round2 } from '@/lib/utils'
import type { BalanceEntry, BalanceMethodEntry, BalanceSettings, HouseholdCash } from '@/types/balance.types'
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
  /** sourceKey()s this may belong to, best match first. Empty = not known. */
  methods: string[]
}

export interface BalanceRow {
  key: string
  date: string
  kind: 'start' | 'set' | 'add' | 'move' | MovementSource
  label: string
  change: number      // for 'set', the difference it corrected
  after: number
  entry?: BalanceEntry
  move?: BalanceMethodEntry // money moved between methods; the total stays the same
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

type Paid = { payment_method?: string | null; account?: string | null }

function methodsOf({ payment_method, account }: Paid): string[] {
  const key = sourceKey({ method: payment_method ?? undefined, account: account ?? undefined })
  return key ? [key] : []
}

// A household has its own list of plain names ("bKash", "Cash"), so a name can
// be a wallet or a bank. "Bank Transfer" doesn't say which bank.
function householdMethods(name: string | null | undefined): string[] {
  const n = name?.trim().toLowerCase()
  if (!n) return []
  if (n === 'cash') return ['cash']
  const wallet = WALLET_PREFIX.toLowerCase()
  return [`wallet:${n.startsWith(wallet) ? n : wallet + n}`, `bank:${n}`]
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
      methods: methodsOf(t),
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
      methods: householdMethods(h.payment_method),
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
          methods: methodsOf(l),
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
          methods: methodsOf(pay),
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
          methods: methodsOf(pay),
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
          methods: [],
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
          methods: methodsOf(r),
        })
      }
    }
  }

  return out
}

interface TimelineItem {
  date: string
  at: number
  entry?: BalanceEntry
  movement?: Movement
  method?: BalanceMethodEntry
}

const timeOf = (iso: string) => {
  const ms = Date.parse(iso)
  return Number.isNaN(ms) ? 0 : ms
}

// The user's own entries always count, whatever the date says: someone who
// travels west can be a day "behind" an entry they just made
function buildTimeline(entries: BalanceEntry[], movements: Movement[], methodEntries: BalanceMethodEntry[], today: string): TimelineItem[] {
  return [
    ...entries.map((entry): TimelineItem => ({ date: entry.entry_date, at: timeOf(entry.created_at), entry })),
    ...methodEntries.map((method): TimelineItem => ({ date: method.entry_date, at: timeOf(method.created_at), method })),
    ...movements
      .filter((m) => m.date <= today)
      .map((movement): TimelineItem => ({ date: movement.date, at: timeOf(movement.createdAt), movement })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.at - b.at)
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
export function computeBalance(
  entries: BalanceEntry[], movements: Movement[], today: string, methodEntries: BalanceMethodEntry[] = [],
): BalanceSummary | null {
  const timeline = buildTimeline(entries, movements, methodEntries.filter((m) => m.kind === 'move'), today)

  let balance = 0
  let startedOn: string | null = null
  let setOn = ''
  let moneyIn = 0
  let moneyOut = 0
  const history: BalanceRow[] = []

  for (const { date, entry, movement, method } of timeline) {
    if (entry?.kind === 'set') {
      const first = startedOn === null
      const change = first ? entry.amount : round2(entry.amount - balance)
      balance = entry.amount
      startedOn ??= entry.entry_date
      setOn = entry.entry_date
      moneyIn = 0
      moneyOut = 0
      history.push({
        key: `set-${entry.id}`, date, kind: first ? 'start' : 'set', change, after: balance, entry,
        label: entry.note || (first ? 'Starting balance' : 'Balance updated'),
      })
      continue
    }
    if (startedOn === null) continue

    if (method) {
      history.push({ key: `move-${method.id}`, date, kind: 'move', label: moveLabel(method), change: 0, after: balance, move: method })
      continue
    }

    const change = entry?.amount ?? movement!.amount
    balance = round2(balance + change)
    if (change >= 0) moneyIn = round2(moneyIn + change)
    else moneyOut = round2(moneyOut - change)

    if (entry) {
      history.push({ key: `add-${entry.id}`, date, kind: 'add', label: entry.note || 'Money added', change, after: balance, entry })
    } else {
      history.push({ key: movement!.key, date, kind: movement!.source, label: movement!.label, change, after: balance })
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

// ── Amounts per method ────────────────────────────────────────────────────

const fromOf = (e: BalanceMethodEntry) => toPaymentOption({ method: e.payment_method, account: e.account ?? undefined })!
const toOf = (e: BalanceMethodEntry) => toPaymentOption({ method: e.to_payment_method ?? undefined, account: e.to_account ?? undefined })

export function moveLabel(e: BalanceMethodEntry): string {
  return e.note || `${fromOf(e).label} to ${toOf(e)?.label ?? 'another method'}`
}

export interface MethodAmount {
  option: PaymentOption
  amount: number
  setOn: string       // when the user last said what it has
}

export interface MethodSplit {
  methods: MethodAmount[]
  /** The part of the total no method accounts for. Below zero when the methods add up to more than the total. */
  unassigned: number
}

/**
 * What each method the user follows has now. Works like the total: the latest
 * 'set' for a method, then every later entry paid from or received in it.
 * Entries for a method that isn't followed only change the unassigned part.
 */
export function computeMethodSplit(
  total: number, methodEntries: BalanceMethodEntry[], entries: BalanceEntry[], movements: Movement[], today: string,
): MethodSplit {
  const followed = new Set(methodEntries.filter((e) => e.kind === 'set').map((e) => fromOf(e).key))
  const state = new Map<string, MethodAmount>()

  // Nothing before its first 'set' counts for a method
  const apply = (keys: string[], amount: number) => {
    const method = state.get(keys.find((k) => followed.has(k)) ?? '')
    if (method) method.amount = round2(method.amount + amount)
  }

  for (const { date, entry, movement, method } of buildTimeline(entries, movements, methodEntries, today)) {
    if (method?.kind === 'set') {
      const option = fromOf(method)
      state.set(option.key, { option, amount: method.amount, setOn: date })
    } else if (method) {
      apply([fromOf(method).key], -method.amount)
      const to = toOf(method)
      if (to) apply([to.key], method.amount)
    } else if (movement) {
      apply(movement.methods, movement.amount)
    } else if (entry?.kind === 'add') {
      apply(methodsOf(entry), entry.amount)
    }
  }

  const order = { cash: 0, wallet: 1, bank: 2, other: 3 }
  const methods = [...state.values()].sort(
    (a, b) => order[a.option.kind] - order[b.option.kind] || a.option.label.localeCompare(b.option.label),
  )
  return { methods, unassigned: round2(total - methods.reduce((s, m) => s + m.amount, 0)) }
}

/** The rows that make the app follow one method: removing them returns its money to the unassigned part. */
export function methodSets(methodEntries: BalanceMethodEntry[], key: string): BalanceMethodEntry[] {
  return methodEntries.filter((e) => e.kind === 'set' && fromOf(e).key === key)
}
