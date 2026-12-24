import type { ParsedTransactionDraft } from '@/lib/aiParseTransaction'
import { parseFlexibleDate, type DateOrder } from '@/lib/flexibleDate'
import { formatPaymentMethod } from '@/lib/region'
import { round2 } from '@/lib/utils'

export interface SmsContext {
  today: string
  currency: string
  dateOrder: DateOrder
  wallets: string[]
  bankAccounts: string[]
}

export type SmsResult =
  // Fill the form. `notes` says what the user should know before saving.
  | { kind: 'draft'; draft: ParsedTransactionDraft; notes: string[]; cashoutFee?: boolean }
  // A payment message, but nothing was spent or earned
  | { kind: 'transfer'; message: string }

const MONEY = String.raw`(tk\.?|bdt|৳|usd|us\$|\$|gbp|£|eur|€|inr|₹|rs\.?)\s*([\d,]+(?:\.\d{1,2})?)`
const MONEY_AFTER = String.raw`([\d,]+(?:\.\d{1,2})?)\s*(tk\b|taka\b|bdt\b|৳|usd\b|gbp\b|eur\b|inr\b)`

// null = the symbol is shared by several currencies, so it proves nothing
function currencyOf(symbol: string): string | null {
  const s = symbol.toLowerCase().replace('.', '')
  if (['tk', 'taka', 'bdt', '৳'].includes(s)) return 'BDT'
  if (s === 'usd' || s === 'us$') return 'USD'
  if (s === 'gbp' || s === '£') return 'GBP'
  if (s === 'eur' || s === '€') return 'EUR'
  if (s === 'inr' || s === '₹') return 'INR'
  return null
}

interface Money { value: number; currency: string | null; index: number }

function allMoney(text: string): Money[] {
  const found: Money[] = []
  const push = (raw: string, symbol: string, index: number) => {
    const value = Number(raw.replace(/,/g, ''))
    if (Number.isFinite(value) && value > 0) found.push({ value, currency: currencyOf(symbol), index })
  }
  for (const m of text.matchAll(new RegExp(MONEY, 'gi'))) push(m[2], m[1], m.index)
  if (found.length === 0) {
    for (const m of text.matchAll(new RegExp(MONEY_AFTER, 'gi'))) push(m[1], m[2], m.index)
  }
  return found
}

// Amounts that aren't the payment itself
const SIDE_AMOUNT = /(balance|bal|fee|charge|commission|limit|cashback|vat|available|avl)[\s.:]*(is|of|now)?[\s.:]*$/i

function findFee(text: string): number {
  const m = new RegExp(String.raw`\b(?:fee|charge)\b[\s.:]*(?:of\s*)?` + MONEY, 'i').exec(text)
  const value = m ? Number(m[2].replace(/,/g, '')) : 0
  return Number.isFinite(value) ? value : 0
}

function findDate(text: string, order: DateOrder): string | null {
  const candidates = text.match(/\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}[-\s][a-z]{3,9}[-\s,]+\d{2,4}/gi) ?? []
  for (const c of candidates) {
    const date = parseFlexibleDate(c, order)
    if (date) return date
  }
  return null
}

function findWallet(text: string, wallets: string[]): string | undefined {
  const byName = wallets.find((w) => text.toLowerCase().includes(formatPaymentMethod(w).toLowerCase()))
  if (byName) return byName
  // The message body often doesn't name its sender, but the id label does
  const named = (name: string) => wallets.find((w) => formatPaymentMethod(w).toLowerCase() === name)
  if (/\btrxid\b/i.test(text)) return named('bkash')
  if (/\btxnid\b\s*:/i.test(text) && /\bamount\s*:/i.test(text)) return named('nagad')
  return undefined
}

function findBankAccount(text: string, accounts: string[]): string | undefined {
  const lower = text.toLowerCase()
  return accounts.find((a) => {
    const name = a.toLowerCase().replace(/\b(bank|savings|current|account|main|other)\b/g, ' ').replace(/\s+/g, ' ').trim()
    return name.length >= 3 && lower.includes(name)
  })
}

// "01712345678" → "…5678": enough to recognise, without storing the number
function shortenNumbers(s: string): string {
  return s.replace(/\+?\d[\d*xX-]{6,}\d/g, (n) => `…${n.slice(-4)}`)
}

const PARTY_END = String.raw`(?=\s*(?:\b(?:is\s+)?successful|\bon\b\s*\d|\bat\b\s*\d|\bref\b|\bfee\b|\bcharge\b|\bbalance\b|\bavl\b|\btrxid\b|\btxnid\b|\bcounter\b|\bamount\b|\bcomm\b|\bcustomer\b|[;,\n]|\.(?:\s|$)|$))`

function findParty(text: string): string | null {
  const patterns = [
    String.raw`\b(?:merchant|receiver|sender|biller|uddokta)\s*:\s*(.{2,60}?)`,
    String.raw`\b(?:to|from)\s+(?!your\b|a\/c)(.{2,60}?)`,
    String.raw`\bat\s+(?!\d)(.{2,60}?)`,
  ]
  for (const p of patterns) {
    const m = new RegExp(p + PARTY_END, 'i').exec(text)
    const party = m?.[1].trim()
    if (party) return shortenNumbers(party)
  }
  return null
}

// Reads a bKash, Nagad, Rocket or bank payment message on the device. Returns
// null when the text doesn't look like one, so the caller can try something else.
export function parsePaymentSms(raw: string, ctx: SmsContext): SmsResult | null {
  const text = raw.replace(/\r/g, '').trim()
  const looksLikeSms =
    /\b(trxid|txnid|trx id|txn id|transaction id|balance|bal|a\/c|acct?|debited|credited|cash ?out|cash ?in|card ending)\b/i.test(text)
  if (!looksLikeSms || /\b(otp|verification code|one[- ]time)\b/i.test(text)) return null

  const main = allMoney(text).find((m) => !SIDE_AMOUNT.test(text.slice(0, m.index)))
  if (!main) return null

  const fee = findFee(text)
  const wallet = findWallet(text, ctx.wallets)
  const isCashOut = /\bcash ?out\b/i.test(text)

  if (/\b(cash ?in|add(?:ed)? money|money added)\b/i.test(text)) {
    return { kind: 'transfer', message: 'This moves your own money into your wallet, so there is nothing to log as spent.' }
  }
  if (isCashOut && fee === 0) {
    return { kind: 'transfer', message: 'A cash out moves your own money into cash. Log what you spend the cash on instead.' }
  }

  const notes: string[] = []
  const draft: ParsedTransactionDraft = { txn_date: findDate(text, ctx.dateOrder) ?? ctx.today }
  const isIncome = !isCashOut && /\b(received|credited|refund(?:ed)?|deposited)\b/i.test(text) && !/\bdebited\b/i.test(text)
  draft.type = isIncome ? 'Income' : 'Expense'

  let amount = main.value
  if (isCashOut) {
    amount = fee
    notes.push('Only the cash out fee is filled in, because the rest is still your money.')
  } else if (!isIncome && fee > 0) {
    amount = main.value + fee
    notes.push(`Includes a fee of ${fee}.`)
  }
  if (main.currency && main.currency !== ctx.currency) {
    notes.push(`This message is in ${main.currency} and your account uses ${ctx.currency}, so enter the converted amount.`)
  } else {
    draft.amount = round2(amount)
  }

  if (isCashOut) draft.description = 'Cash out fee'
  else {
    const party = findParty(text)
    if (/\brecharge\b/i.test(text)) draft.description = party ? `Mobile recharge ${party}` : 'Mobile recharge'
    else if (party) draft.description = /^…/.test(party) ? `${isIncome ? 'From' : 'To'} ${party}` : party
  }

  if (wallet) {
    draft.payment_method = wallet
    draft.account = formatPaymentMethod(wallet)
  } else if (/\bcard\b/i.test(text) || /\b(a\/c|acct?|account|bank)\b/i.test(text)) {
    draft.payment_method = /\bcard\b/i.test(text) ? 'Card' : 'Bank Transfer'
    draft.account = findBankAccount(text, ctx.bankAccounts)
  }

  return { kind: 'draft', draft, notes, ...(isCashOut && { cashoutFee: true }) }
}
