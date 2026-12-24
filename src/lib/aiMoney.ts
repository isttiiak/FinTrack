import { groqChat, type GroqRequestOpts } from './groq'
import { sanitizeBlockForAI, type ProfileRedactionTokens } from './aiPrivacy'
import { formatCurrency, getActiveCurrency, getActiveCurrencySymbol } from './utils'
import { useAuthStore } from '@/stores/authStore'

// Every prompt that can produce an amount carries this rule. Without it the
// models guess a symbol (often $ or ₹) even though the data has the right one.
export function currencyRule(currency = getActiveCurrency()): string {
  return `Currency: the user's currency is ${currency}. Write every amount the way the data does, for example ${formatCurrency(1250, currency)}. Never switch to another currency symbol and never convert amounts. Only keep a different symbol where the data itself shows one, such as a shared household kept in another currency.`
}

const SYMBOL_BEFORE_NUMBER = /(?<![A-Za-z])((?:[A-Z]{1,3})?[$¥]|[₹₨€£₩৳]|Rs\.?)(\s?)(?=\d)/g
const RUPEE_CURRENCIES = new Set(['INR', 'PKR', 'NPR', 'LKR'])

// Safety net behind currencyRule(): replaces a symbol the model made up. A
// symbol that appears in `source` (the data or the question) is legitimate,
// so it is left alone.
export function normalizeCurrencySymbols(
  answer: string,
  source: string,
  currency = getActiveCurrency(),
): string {
  const symbol = getActiveCurrencySymbol(currency)
  const known = new Set([...source.matchAll(SYMBOL_BEFORE_NUMBER)].map((m) => m[1]))
  return answer.replace(SYMBOL_BEFORE_NUMBER, (match, found: string) => {
    if (found === symbol || known.has(found)) return match
    if (found.startsWith('Rs') && RUPEE_CURRENCIES.has(currency)) return match
    // Letter codes ("AED 50") need a space before the number, symbols don't
    return /[A-Za-z]$/.test(symbol) ? `${symbol} ` : symbol
  })
}

export function getProfileRedaction(): ProfileRedactionTokens {
  const { user, profile } = useAuthStore.getState()
  return {
    fullName: profile?.full_name ?? null,
    email: profile?.email ?? user?.email ?? null,
    userId: user?.id ?? null,
  }
}

// groqChat for one-shot analyses: adds the currency rule, redacts personal
// details from the payload and corrects invented currency symbols.
export async function askFinanceAI(
  system: string,
  data: string,
  opts: GroqRequestOpts & { currency?: string } = {},
): Promise<string> {
  const { currency = getActiveCurrency(), ...groqOpts } = opts
  const payload = sanitizeBlockForAI(data, getProfileRedaction())
  const answer = await groqChat(`${system}\n\n${currencyRule(currency)}`, payload, groqOpts)
  return normalizeCurrencySymbols(answer, payload, currency)
}
