import { describe, expect, it } from 'vitest'
import { prepareCsvImport } from '@/lib/csvImport'
import type { FinEvent } from '@/types/event.types'
import type { Category } from '@/types/expense.types'

const categories: Category[] = [
  { id: 'c-food', user_id: 'u1', name: 'Food', main_group: 'Food', type: 'Expense', color_hex: null, is_default: true, event_id: null, created_at: '' },
  { id: 'c-others', user_id: 'u1', name: 'Others', main_group: 'Others', type: 'Expense', color_hex: null, is_default: true, event_id: null, created_at: '' },
  { id: 'evc-hotel', user_id: 'u1', name: 'Hotel', main_group: 'Event', type: 'Expense', color_hex: '#0EA5E9', is_default: false, event_id: 'ev-1', created_at: '' },
]

const events: FinEvent[] = [
  { id: 'ev-1', user_id: 'u1', name: "Cox's Bazar Trip", description: null, color_hex: '#0EA5E9', start_date: '2026-11-01', end_date: null, budget: null, status: 'active', created_at: '' },
]

describe('prepareCsvImport', () => {
  it('matches existing events, creates missing events, preserves uncategorised event rows, and matches event categories', () => {
    const result = prepareCsvImport({
      userId: 'u1',
      categories,
      events,
      existingTxns: [{ txn_date: '2026-11-01', amount: 100, description: 'Duplicate tea' }],
      skipDuplicates: true,
      rows: [
        // Matches existing event case-insensitively + event-scoped category
        { Date: '2026-11-02', Type: 'Expense', Amount: '4000', Category: 'hotel', Description: 'Resort room', 'Payment Method': 'Cash', Account: 'Cash', Event: "cox's bazar trip" },
        // Matches existing event with blank Category -> keeps category_id null
        { Date: '2026-11-03', Type: 'Expense', Amount: '500', Category: '', Description: 'Beach snacks', 'Payment Method': 'Cash', Account: 'Cash', Event: "Cox's Bazar Trip" },
        // Missing event -> queued in eventsToCreate using earliest row date
        { Date: '2026-12-10', Type: 'Expense', Amount: '1200', Category: 'Food', Description: 'Dinner', 'Payment Method': 'Cash', Account: 'Cash', Event: 'Sylhet Tour' },
        { Date: '2026-12-08', Type: 'Expense', Amount: '800', Category: '', Description: 'Bus ticket', 'Payment Method': 'Cash', Account: 'Cash', Event: 'Sylhet Tour' },
        // Regular row with unmatched category falls back to Others
        { Date: '2026-11-04', Type: 'Expense', Amount: '250', Category: 'Random', Description: 'Misc item', 'Payment Method': 'Cash', Account: 'Cash', Event: '' },
        // Duplicate skipped
        { Date: '2026-11-01', Type: 'Expense', Amount: '100', Category: 'Food', Description: 'Duplicate tea', 'Payment Method': 'Cash', Account: 'Cash', Event: '' },
        // Invalid date & amount skipped
        { Date: 'not-a-date', Type: 'Expense', Amount: '200', Category: 'Food', Description: 'Bad date', 'Payment Method': 'Cash', Account: 'Cash', Event: '' },
        { Date: '2026-11-05', Type: 'Expense', Amount: '0', Category: 'Food', Description: 'Zero amount', 'Payment Method': 'Cash', Account: 'Cash', Event: '' },
      ],
    })

    expect(result.skippedDates).toBe(1)
    expect(result.skippedAmounts).toBe(1)
    expect(result.skippedDuplicates).toBe(1)
    expect(result.eventsToCreate).toHaveLength(1)
    expect(result.eventsToCreate[0]).toMatchObject({
      name: 'Sylhet Tour',
      start_date: '2026-12-08',
    })
    expect(result.validRows).toHaveLength(5)
    expect(result.validRows[0]).toMatchObject({ event_id: 'ev-1', category_id: 'evc-hotel' })
    expect(result.validRows[1]).toMatchObject({ event_id: 'ev-1', category_id: null })
    expect(result.validRows[2]).toMatchObject({ event_id: null, pending_event_name: 'Sylhet Tour', category_id: 'c-food' })
    expect(result.validRows[3]).toMatchObject({ event_id: null, pending_event_name: 'Sylhet Tour', category_id: null })
    expect(result.validRows[4]).toMatchObject({ event_id: null, category_id: 'c-others' })
  })
})
