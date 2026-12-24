import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { askFinanceAI, currencyRule, normalizeCurrencySymbols } from './aiMoney'
import { groqChat } from './groq'
import { setActiveCurrency } from './utils'

vi.mock('./groq', () => ({ groqChat: vi.fn() }))

describe('normalizeCurrencySymbols', () => {
  it('replaces invented symbols with the user currency', () => {
    expect(normalizeCurrencySymbols('Spent $1,200, ₹50, Rs. 30 and US$ 5', 'Total: ৳1,200', 'BDT'))
      .toBe('Spent ৳1,200, ৳50, ৳30 and ৳5')
    expect(normalizeCurrencySymbols('Spent $40', 'AED 40', 'AED')).toBe('Spent AED 40')
  })

  it('keeps the right symbol and any symbol found in the data or question', () => {
    expect(normalizeCurrencySymbols('৳500 and £20', 'London: £20, food ৳500', 'BDT')).toBe('৳500 and £20')
    expect(normalizeCurrencySymbols('CA$5 and $6', 'CA$5', 'CAD')).toBe('CA$5 and CA$6')
    expect(normalizeCurrencySymbols('Rs 500', 'PKR 500', 'PKR')).toBe('Rs 500')
  })

  it('leaves text without amounts alone', () => {
    expect(normalizeCurrencySymbols('Use $ wisely in 2026', '', 'BDT')).toBe('Use $ wisely in 2026')
  })
})

describe('askFinanceAI', () => {
  beforeEach(() => setActiveCurrency('BDT'))
  afterEach(() => vi.clearAllMocks())

  it('adds the currency rule, redacts contact details and corrects the answer', async () => {
    vi.mocked(groqChat).mockResolvedValue('You spent $900')
    const answer = await askFinanceAI('Review.', '  Food: ৳900 for a@b.com', { maxTokens: 10 })
    const [system, data, opts] = vi.mocked(groqChat).mock.calls[0]
    expect(system).toContain(currencyRule('BDT'))
    expect(system).toContain('৳1,250')
    expect(data).toBe('  Food: ৳900 for [redacted-email]')
    expect(opts).toEqual({ maxTokens: 10 })
    expect(answer).toBe('You spent ৳900')
  })

  it('uses the given currency for a household kept in another one', async () => {
    vi.mocked(groqChat).mockResolvedValue('Total £10')
    expect(await askFinanceAI('Review.', 'Total £10', { currency: 'GBP' })).toBe('Total £10')
  })
})
