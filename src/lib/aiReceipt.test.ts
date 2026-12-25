// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  applyReceiptEdit, buildReceiptDraft, matchPayment, parseReceiptAnswer, readReceipt, receiptAmount,
  receiptCategories, receiptExpenses, receiptGroups, sampleReceipt, sanitizeReceiptDraft, toAmount, type ReceiptDraft,
} from './aiReceipt'
import { GROQ_VISION_MODEL } from './constants'
import { setActiveCurrency } from './utils'
import type { Category, Transaction } from '@/types/expense.types'

const cat = (id: string, name: string): Category => ({
  id, name, user_id: 'u', main_group: name, type: 'Expense', color_hex: null, is_default: false, created_at: '',
})
const categories = [cat('g', 'Groceries'), cat('t', 'Treats'), cat('p', 'Personal Care'), cat('s', 'Shopping'), cat('o', 'Others')]
const ctx = { categories, today: '2026-12-26' }

// What the model really answered for a 17-item supermarket receipt
const real = {
  shop: 'Unimart Limited', date: null, currency: 'BDT', discount: 10.5, total_paid: 2102.5, payment: 'Card',
  items: [
    ['Sunday Bath Ball Soft', 153, 'Personal Care'], ['Diamond Naphthalene', 135, 'Others'],
    ['MISWAK KHAIBER', 30, 'Personal Care'], ['Surf Excel Detergent', 130, 'Others'],
    ['ODONIL AIR FRESHENER', 80, 'Others'], ['Savlon Hand Wash', 80, 'Personal Care'],
    ['Vaseline Blueseal Jelly', 295, 'Personal Care'], ['SE Cotton Jute Bag', 23, 'Shopping'],
    ['FRESH HAND TOWEL', 100, 'Others'], ['Paragon Butter', 160, 'Groceries'], ['Aarong Yoghurt', 125, 'Groceries'],
    ['Vaseline Lip Therapy', 225, 'Personal Care'], ['H2B Counter Tasbih', 152, 'Others'],
    ['GH Chola Boot', 180, 'Groceries'], ['Aarong UHT Milk', 120, 'Groceries'], ['Paragon UHT Milk', 60, 'Groceries'],
    ['Nestle Kitkat', 65, 'Treats'],
  ],
}
// And for a blurry copy: invented items, right total
const blurry = {
  ...real, discount: 8.5,
  items: [
    '133.20', '125.00', '30.00', '120.00', '80.00', '80.00', '80.00', '295.00', '295.00', '2.50',
    '100.00', '280.00', '125.00', '225.00', '152.00', '180.00', '120.00', '80.00',
  ].map((a, i) => [`Thing ${i}`, a, 'Groceries']),
}
const total = (d: ReceiptDraft) => Math.round(receiptExpenses(d).reduce((s, e) => s + e.amount, 0) * 100) / 100
const draftOf = (raw: Record<string, unknown>) => buildReceiptDraft(raw, ctx)!

beforeEach(() => {
  localStorage.clear()
  setActiveCurrency('BDT')
})

describe('toAmount', () => {
  it.each([
    ['2,102.50', 2102.5], ['1.234,56', 1234.56], ['12,50', 12.5], ['1,250', 1250], ['1,00,000', 100000],
    ['৳ ১২০.৫০', 120.5], ['Tk. 45', 45], ['-10', -10], [12.345, 12.35], ['none', null], [null, null], [Infinity, null],
  ])('%s → %s', (raw, expected) => expect(toAmount(raw)).toBe(expected))
})

describe('reading a receipt', () => {
  it('splits by category and saves exactly what was paid', () => {
    const d = draftOf(real)
    expect(d).toMatchObject({ checked: true, mode: 'split', date: '2026-12-26', dateFound: false, payment_method: 'Card' })
    expect(receiptExpenses(d)).toHaveLength(5)
    expect(total(d)).toBe(2102.5)
  })

  it('never offers items that do not add up, but keeps the total', () => {
    const d = draftOf(blurry)
    expect(d).toMatchObject({ checked: false, mode: 'single', total: 2102.5, itemsTotal: 2502.7 })
    expect(receiptExpenses({ ...d, mode: 'split' })).toEqual([
      expect.objectContaining({ amount: 2102.5, description: 'Unimart Limited' }),
    ])
  })

  it('accepts tax on top, prices that include it, and rounding on bigger totals only', () => {
    const items = [['Pizza', 400, 'Treats'], ['Tea', 60, 'Groceries']]
    expect(draftOf({ items, added_charges: 46, total_paid: 506 }).checked).toBe(true)
    expect(draftOf({ items, added_charges: 46, total_paid: 460 }).checked).toBe(true)
    expect(draftOf({ items, total_paid: 459.5 }).checked).toBe(true)
    expect(draftOf({ items: [['Tea', 4.5, 'Groceries']], total_paid: 5 }).checked).toBe(false)
  })

  it('shares odd cents without losing any', () => {
    const d = draftOf({ items: [['A', 1, 'Groceries'], ['B', 1, 'Treats'], ['C', 1, 'Shopping']], discount: 1, total_paid: 2 })
    expect(receiptGroups(d).map((g) => g.amount).sort()).toEqual([0.66, 0.67, 0.67])
    expect(total(d)).toBe(2)
  })

  it('takes away an unticked item with its share of the discount', () => {
    const d = draftOf({ items: [['A', 60, 'Groceries'], ['B', 40, 'Treats']], discount: 10, total_paid: 90 })
    d.items[1].included = false
    expect(receiptExpenses(d)).toEqual([expect.objectContaining({ amount: 54, category_id: 'g' })])
    expect(receiptAmount({ ...d, mode: 'single' })).toBe(54)
  })

  it('counts a discount printed as a negative line', () => {
    const d = draftOf({ items: [['A', 60, 'Groceries'], ['Offer', -10, 'Others'], ['B', 40, 'Treats']], total_paid: 90 })
    expect(d.checked).toBe(true)
    expect(d.items).toHaveLength(2)
    expect(total(d)).toBe(90)
  })

  it('handles a payment screenshot, an unknown total, and a photo with nothing in it', () => {
    expect(draftOf({ items: [], total_paid: 500, payment: 'bKash' })).toMatchObject({
      checked: false, total: 500, payment_method: 'MFS - bKash', account: 'bKash',
    })
    expect(draftOf({ items: [['A', 60, 'Groceries']], total_paid: null })).toMatchObject({ checked: false, total: 60, itemsTotal: 60 })
    expect(buildReceiptDraft({ items: [], total_paid: null }, ctx)).toBeNull()
  })

  it('ignores dates that are impossible or in the future, and unknown categories', () => {
    expect(draftOf({ items: [], total_paid: 5, date: '2026-12-20' })).toMatchObject({ date: '2026-12-20', dateFound: true })
    for (const date of ['2027-01-05', '2026-02-31', '20/12/2026']) {
      expect(draftOf({ items: [], total_paid: 5, date })).toMatchObject({ date: '2026-12-26', dateFound: false })
    }
    expect(draftOf({ items: [['A', 5, 'Hacked']], total_paid: 5 }).items[0].category_id).toBe('s')
  })

  it('warns about another currency only when a real code differs', () => {
    expect(draftOf({ items: [], total_paid: 5, currency: 'USD' }).otherCurrency).toBe('USD')
    expect(draftOf({ items: [], total_paid: 5, currency: 'Taka' }).otherCurrency).toBeUndefined()
  })
})

describe('parseReceiptAnswer', () => {
  it('keeps the total and finished items of a cut-off answer', () => {
    const cut = '{"shop":"X","total_paid":90,"items":[["A",60,"Groceries"],["B",4'
    expect(parseReceiptAnswer(cut)).toEqual({ shop: 'X', total_paid: 90, items: [['A', 60, 'Groceries']] })
    expect(parseReceiptAnswer('{"total_paid":90,"items":[')).toEqual({ total_paid: 90, items: [] })
    expect(parseReceiptAnswer('Sorry, no receipt here')).toBeNull()
  })
})

describe('matchPayment', () => {
  it('uses the last bank for a card and never reads cashback as cash', () => {
    localStorage.setItem('pencekeep_last_method', 'Card')
    localStorage.setItem('pencekeep_last_account', 'Prime Bank')
    expect(matchPayment('City Amex')).toEqual({ method: 'Card', account: 'Prime Bank' })
    expect(matchPayment('CASH')).toEqual({ method: 'Cash', account: 'Cash' })
    expect(matchPayment('cashback offer')).toBeNull()
  })
})

describe('changing it by chat', () => {
  it('applies known changes and says what it did', () => {
    const next = applyReceiptEdit(draftOf(real), {
      about_receipt: true,
      changes: [{ item: 13, category: 'Treats' }, { item: 17, include: false }, { item: 99, include: false }, { item: 1, category: 'Nope' }],
      payment: 'cash',
    }, ctx)!
    expect(next.items[12].category_id).toBe('t')
    expect(next.items[16].included).toBe(false)
    expect(next.payment_method).toBe('Cash')
    expect(next.note).toBe('H2B Counter Tasbih is now under Treats. Nestle Kitkat is left out. Paid with Cash.')
  })

  it('leaves the receipt alone for other questions or no match', () => {
    const d = draftOf(real)
    expect(applyReceiptEdit(d, { about_receipt: false }, ctx)).toBeNull()
    expect(applyReceiptEdit(d, { about_receipt: true, changes: 'x' }, ctx)).toMatchObject({ items: d.items, note: expect.stringContaining("couldn't") })
  })

  it('cannot bring back items that were not trusted', () => {
    expect(applyReceiptEdit(draftOf(blurry), { about_receipt: true, one_expense: false }, ctx)!.mode).toBe('single')
  })
})

describe('stored cards and the example', () => {
  it('restores a good card and drops a broken one', () => {
    const d = { ...draftOf(real), saved: 5 }
    expect(sanitizeReceiptDraft(JSON.parse(JSON.stringify(d)))).toEqual(d)
    expect(sanitizeReceiptDraft({ ...d, total: 'x' })).toBeUndefined()
    expect(sanitizeReceiptDraft({ ...d, items: [{ name: 1 }] })).toBeUndefined()
    expect(sanitizeReceiptDraft(null)).toBeUndefined()
  })

  it('has an example that adds up', () => {
    const d = sampleReceipt([cat('f', 'Food'), cat('c', 'Coffee'), cat('s', 'Shopping'), cat('m', 'Medical')])!
    expect(d.checked).toBe(true)
    expect(total(d)).toBe(1090)
  })
})

describe('suggested categories', () => {
  const names = (own: Category[]) => receiptCategories(own).filter((c) => c.id.startsWith('new:')).map((c) => c.name)

  it('fills only the gaps', () => {
    expect(names([cat('f', 'Food'), cat('o', 'Others')])).toEqual(['Household', 'Personal Care'])
    expect(names([cat('r', 'Restaurants')])).toEqual(['Groceries', 'Household', 'Personal Care'])
    expect(names([cat('g', 'Groceries'), cat('h', 'Home'), cat('p', 'Personal Care')])).toEqual([])
  })
})

describe('readReceipt', () => {
  const lines = { ...real, items: real.items.map(([name, amount]) => [name, amount]) }
  const own = [cat('f', 'Food'), cat('o', 'Others')]
  type Body = { model: string; max_tokens: number; messages: { content: unknown }[] }

  function groq(...answers: unknown[]) {
    const bodies: Body[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(init.body as string))
      const next = answers.shift()
      return next
        ? Response.json({ choices: [{ message: { content: JSON.stringify(next) } }] })
        : Response.json({ error: { message: 'No' } }, { status: 401 })
    }))
    return bodies
  }

  beforeEach(() => localStorage.setItem('groq_api_key', 'gsk_test'))
  afterEach(() => vi.unstubAllGlobals())

  it('copies the photo with one model and sorts the names with the other', async () => {
    const picks = lines.items.map((_, i) => (i < 9 ? 'Household' : 'food'))
    const bodies = groq(lines, { categories: picks })
    const history = [{ category_id: 'f', type: 'Expense', description: 'Milk, call 01712345678' } as Transaction]
    const d = await readReceipt('data:image/jpeg;base64,AAAA', receiptCategories(own), history)
    expect(d).toMatchObject({ checked: true, mode: 'split' })
    expect(receiptGroups(d).map((g) => g.category_id)).toEqual(['new:Household', 'f'])

    expect(bodies[0]).toMatchObject({ model: GROQ_VISION_MODEL, reasoning_effort: 'none', response_format: { type: 'json_object' } })
    expect(bodies[0].max_tokens).toBeLessThan(1000)
    expect(bodies[0].messages).toHaveLength(1)
    expect((bodies[0].messages[0].content as unknown[])[1]).toEqual({ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAAA' } })
    expect(bodies[1].model).not.toBe(GROQ_VISION_MODEL)
    expect(bodies[1].messages[0].content).toContain('Food (such as Milk, call [redacted-phone])')
  })

  it('keeps the receipt when the categories fail or come back incomplete', async () => {
    for (const second of [undefined, { categories: ['Food'] }]) {
      groq(lines, second)
      const d = await readReceipt('data:image/jpeg;base64,AAAA', receiptCategories(own))
      expect(d).toMatchObject({ checked: true, mode: 'single', single_category_id: 'o', note: expect.stringContaining('check them') })
    }
  })

  it('uses the shop name when only the total can be trusted', async () => {
    const bodies = groq({ shop: 'Pizza Place', total_paid: 500, items: [] }, { categories: ['Food'] })
    const d = await readReceipt('data:image/jpeg;base64,AAAA', receiptCategories(own))
    expect(bodies[1].messages[1].content).toBe('1. Pizza Place')
    expect(receiptExpenses(d)).toEqual([expect.objectContaining({ amount: 500, category_id: 'f' })])
  })
})
