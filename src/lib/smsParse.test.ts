import { describe, expect, it } from 'vitest'
import { parsePaymentSms, type SmsContext } from '@/lib/smsParse'

const ctx: SmsContext = {
  today: '2026-12-25',
  currency: 'BDT',
  dateOrder: 'DMY',
  wallets: ['MFS - bKash', 'MFS - Nagad', 'MFS - Rocket'],
  bankAccounts: ['BRAC Bank Savings', 'Islami Bank', 'Other'],
}
const draftOf = (text: string, over: Partial<SmsContext> = {}) => {
  const r = parsePaymentSms(text, { ...ctx, ...over })
  if (r?.kind !== 'draft') throw new Error(`expected a draft, got ${JSON.stringify(r)}`)
  return r
}

describe('parsePaymentSms', () => {
  it('reads a bKash merchant payment', () => {
    const { draft, notes } = draftOf('Payment Tk 1,450.50 to SHWAPNO-Banani successful. Ref 12. Fee Tk 0.00. Balance Tk 3,210.00. TrxID BLP7X at 24/12/2026 18:05')
    expect(draft).toEqual({
      type: 'Expense', amount: 1450.5, txn_date: '2026-12-24', description: 'SHWAPNO-Banani',
      payment_method: 'MFS - bKash', account: 'bKash',
    })
    expect(notes).toEqual([])
  })

  it('adds the fee to money sent and shortens the phone number', () => {
    const { draft, notes } = draftOf('Send Money Tk 500.00 to 01712345678 successful. Ref . Fee Tk 5.00. Balance Tk 900.00. TrxID AB12 at 03/12/2026 09:10')
    expect(draft).toMatchObject({ type: 'Expense', amount: 505, txn_date: '2026-12-03', description: 'To …5678' })
    expect(notes).toEqual(['Includes a fee of 5.'])
  })

  it('reads money received as income', () => {
    const { draft } = draftOf('You have received Tk 2,000.00 from 01812345678. Ref rent. Fee Tk 0.00. Balance Tk 2,900.00. TrxID CD34 at 01/12/2026 20:00')
    expect(draft).toMatchObject({ type: 'Income', amount: 2000, description: 'From …5678' })
  })

  it('reads a Nagad message over several lines or pasted onto one', () => {
    const lines = 'Payment Successful.\nAmount: Tk 230.00\nMerchant: Meena Bazar\nTxnID: 72XY\nBalance: Tk 100.00\n22/12/2026 14:30'
    for (const text of [lines, lines.replace(/\n/g, ' ')]) {
      expect(draftOf(text).draft).toMatchObject({
        type: 'Expense', amount: 230, txn_date: '2026-12-22', description: 'Meena Bazar', payment_method: 'MFS - Nagad', account: 'Nagad',
      })
    }
  })

  it('logs only the fee of a cash out, and nothing for a cash in', () => {
    const out = draftOf('Cash Out Tk 1,000.00 to 01612345678 successful. Fee Tk 18.50. Balance Tk 50.00. TrxID EF56 at 20/12/2026 11:00')
    expect(out).toMatchObject({ cashoutFee: true, draft: { type: 'Expense', amount: 18.5, description: 'Cash out fee' } })
    expect(parsePaymentSms('Cash In Tk 2,000.00 from 01612345678 successful. Fee Tk 0.00. Balance Tk 2,050.00. TrxID GH78 at 20/12/2026 12:00', ctx)?.kind).toBe('transfer')
  })

  it('reads bank debits and credits', () => {
    expect(draftOf('Dear Customer, your BRAC Bank A/C ***1234 has been debited by BDT 2,500.00 on 23-DEC-26. Avl balance BDT 10,000.00').draft)
      .toMatchObject({ type: 'Expense', amount: 2500, txn_date: '2026-12-23', payment_method: 'Bank Transfer', account: 'BRAC Bank Savings' })
    expect(draftOf('Your A/C ***1234 is credited with BDT 50,000.00 on 01-DEC-26. Balance BDT 60,000.00').draft)
      .toMatchObject({ type: 'Income', amount: 50000 })
  })

  it('leaves the amount empty when the currency is different', () => {
    const { draft, notes } = draftOf('Payment Tk 450.00 to KFC successful. Balance Tk 10.00. TrxID ZZ at 24/12/2026 18:05', { currency: 'USD' })
    expect(draft.amount).toBeUndefined()
    expect(notes[0]).toMatch(/BDT/)
  })

  it('ignores ordinary notes and one-time codes', () => {
    expect(parsePaymentSms('Spent 450 on Uber', ctx)).toBeNull()
    expect(parsePaymentSms('Your OTP is 123456 for Tk 500.00 payment. Balance will change.', ctx)).toBeNull()
  })
})
