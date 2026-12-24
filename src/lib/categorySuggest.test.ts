import { describe, expect, it } from 'vitest'
import { buildCategoryIndex, descriptionWords, suggestCategory } from '@/lib/categorySuggest'

const categories = [
  { id: 'food', name: 'Food', type: 'Expense' as const },
  { id: 'coffee', name: 'Coffee', type: 'Expense' as const },
  { id: 'ride', name: 'Uber/Pathao', type: 'Expense' as const },
  { id: 'others', name: 'Others', type: 'Expense' as const },
  { id: 'salary', name: 'Salary', type: 'Income' as const },
]
const txn = (description: string, category_id: string | null, type: 'Expense' | 'Income' = 'Expense') => ({ description, category_id, type })
const guess = (text: string, history: ReturnType<typeof txn>[], type: 'Expense' | 'Income' = 'Expense') =>
  suggestCategory(text, type, categories, buildCategoryIndex(history))

describe('suggestCategory', () => {
  it('reuses the category of the same description, ignoring case and spacing', () => {
    expect(guess('  lunch  AT office', [txn('Lunch at office', 'food')])).toBe('food')
  })

  it('learns from words once they appear in two entries', () => {
    expect(guess('Pathao to Banani', [txn('Pathao home', 'ride')])).toBeNull()
    expect(guess('Pathao to Banani', [txn('Pathao home', 'ride'), txn('Pathao office', 'ride')])).toBe('ride')
  })

  it('stays quiet when past entries disagree', () => {
    expect(guess('Shwapno', [txn('Shwapno', 'food'), txn('Shwapno', 'others')])).toBeNull()
  })

  it('works with Bengali text', () => {
    expect(descriptionWords('দুপুরের খাবার 250')).toEqual(['দুপুরের', 'খাবার'])
    expect(guess('রাতের খাবার', [txn('দুপুরের খাবার', 'food'), txn('সকালের খাবার', 'food')])).toBe('food')
  })

  it('falls back to a category named in the text', () => {
    expect(guess('coffee with Rahim', [])).toBe('coffee')
    expect(guess('others', [])).toBeNull()
  })

  it('never crosses types or suggests a category that is gone', () => {
    expect(guess('Bonus', [txn('Bonus', 'salary', 'Income')])).toBeNull()
    expect(guess('Bonus', [txn('Bonus', 'salary', 'Income')], 'Income')).toBe('salary')
    expect(guess('Netflix', [txn('Netflix', 'deleted')])).toBeNull()
  })
})
