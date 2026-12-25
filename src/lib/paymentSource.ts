import { getMethodGroup } from '@/lib/constants'
import { formatPaymentMethod, formatPaymentMeta } from '@/lib/region'
import { getMfsProviders } from '@/lib/paymentMethodPrefs'

// Where money was paid from or received in. The picker shows one list (Cash,
// each wallet, each bank), but entries still store two fields:
//   Cash    → payment_method 'Cash',                   account 'Cash'
//   Wallet  → payment_method 'MFS - bKash',            account 'bKash'
//   Bank    → payment_method 'Card' | 'Bank Transfer', account = the bank
// so filters, exports and older entries keep working.

export type MoneyDirection = 'out' | 'in'
export type BankMethod = 'Card' | 'Bank Transfer'
export type SourceKind = 'cash' | 'wallet' | 'bank' | 'other'

export const SOURCE_ICONS: Record<SourceKind, string> = { cash: '💵', wallet: '📱', bank: '🏦', other: '💳' }

export interface PaymentSource {
  method?: string
  account?: string
}

export interface PaymentOption extends PaymentSource {
  key: string
  kind: SourceKind
  label: string
}

const LS_METHOD = 'pencekeep_last_method'
const LS_ACCOUNT = 'pencekeep_last_account'
const LS_BANK_METHOD = 'pencekeep_bank_method' // { out: BankMethod, in: BankMethod }

const norm = (v: string | undefined) => (v ?? '').trim().toLowerCase()

/** Identifies an entry's option in the list, or null when nothing is set. */
export function sourceKey({ method, account }: PaymentSource): string | null {
  if (!method && !account) return null
  const group = getMethodGroup(method)
  if (group === 'Cash') return 'cash'
  if (group === 'MFS') return `wallet:${norm(method)}`
  if (group) return `bank:${norm(account)}`
  return `other:${norm(method)}|${norm(account)}`
}

export function toPaymentOption(source: PaymentSource): PaymentOption | null {
  const key = sourceKey(source)
  if (!key) return null
  const { method, account } = source
  const group = getMethodGroup(method)
  if (group === 'Cash') return { key, kind: 'cash', label: 'Cash', method: 'Cash', account: 'Cash' }
  if (group === 'MFS') {
    const name = formatPaymentMethod(method!)
    return { key, kind: 'wallet', label: name, method, account: name }
  }
  if (group) {
    const label = !account ? 'Bank not set' : norm(account) === 'other' ? 'Other bank' : account
    return { key, kind: 'bank', label, method, account }
  }
  // Payment methods are free text, so imported entries can hold anything
  return { key, kind: 'other', label: formatPaymentMeta(method, account)!, method, account }
}

/**
 * Cash, then the user's wallets, then their banks. `keep` lists sources that must
 * stay selectable even if they are no longer in the user's lists, such as the
 * one on the entry being edited.
 */
export function buildPaymentOptions(wallets: string[], banks: string[], keep: PaymentSource[] = []): PaymentOption[] {
  const options = new Map<string, PaymentOption>()
  const sources: PaymentSource[] = [
    { method: 'Cash', account: 'Cash' },
    ...wallets.map((method) => ({ method })),
    ...banks.map((account) => ({ method: 'Bank Transfer', account })),
    ...keep,
  ]
  for (const source of sources) {
    const option = toPaymentOption(source)
    if (option && !options.has(option.key)) options.set(option.key, option)
  }
  return [...options.values()]
}

// ── Remembered choices ────────────────────────────────────────────────────

/** The source used last time, for prefilling a new entry. Defaults to Cash. */
export function getLastPaymentSource(): { method: string; account: string } {
  const method = localStorage.getItem(LS_METHOD) ?? 'Cash'
  const group = getMethodGroup(method)
  if (group === 'Cash') return { method, account: 'Cash' }
  if (group === 'MFS') return { method, account: formatPaymentMethod(method) }
  const account = localStorage.getItem(LS_ACCOUNT) ?? ''
  // The two keys used to be saved separately, so a bank payment could be left
  // paired with "Cash" or a wallet from an earlier entry.
  const notABank = ['cash', ...getMfsProviders().map((m) => norm(formatPaymentMethod(m)))]
  return { method, account: notABank.includes(norm(account)) ? '' : account }
}

export function saveLastPaymentSource(method: string | undefined, account: string | undefined) {
  if (!method) return
  localStorage.setItem(LS_METHOD, method)
  if (account) localStorage.setItem(LS_ACCOUNT, account)
  else localStorage.removeItem(LS_ACCOUNT)
}

function readBankMethods(): Partial<Record<MoneyDirection, BankMethod>> {
  try { return JSON.parse(localStorage.getItem(LS_BANK_METHOD) ?? '{}') ?? {} } catch { return {} }
}

/** Card or Bank Transfer, as last chosen. Kept apart for money in, which rarely arrives by card. */
export function getBankMethod(direction: MoneyDirection): BankMethod {
  const saved = readBankMethods()[direction]
  if (saved === 'Card' || saved === 'Bank Transfer') return saved
  return direction === 'in' ? 'Bank Transfer' : 'Card'
}

export function setBankMethod(direction: MoneyDirection, method: BankMethod) {
  localStorage.setItem(LS_BANK_METHOD, JSON.stringify({ ...readBankMethods(), [direction]: method }))
}
